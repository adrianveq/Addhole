import { describe, expect, it, vi } from "vitest"
import * as THREE from "three"
import Module from "manifold-3d"
import path from "node:path"
import { DEFAULT_CUT_CONNECTOR, type CutConnectorConfig } from "../types/editor"
import {
  applyCutPiecesToInstances,
  cutPlaneQuaternion,
  splitObjectByPlanePiecesAsync,
} from "./cutPlaneOps"
import { extractPlaneSection2D } from "./planeCutSection2d"
import { signedMeshVolume } from "./organicCutOps"
import {
  applyPlaneCutConnectorsToPieces,
  buildPlaneCutConnectorPreviews,
  computePlaneCutFrameWorld,
} from "./planeCutConnectors"

async function makeManifoldOps() {
  const wasmPath = path.resolve(process.cwd(), "node_modules/manifold-3d/manifold.wasm")
  const api = await Module({ locateFile: () => wasmPath })
  api.setup()
  const { Manifold, Mesh } = api
  const toManifold = (geom: THREE.BufferGeometry) => {
    const g = geom.index ? geom.toNonIndexed() : geom.clone()
    const pos = g.getAttribute("position") as THREE.BufferAttribute
    const verts: number[] = []
    const tris: number[] = []
    const map = new Map<string, number>()
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
      const k = `${x.toFixed(4)}_${y.toFixed(4)}_${z.toFixed(4)}`
      let idx = map.get(k)
      if (idx === undefined) {
        idx = verts.length / 3
        map.set(k, idx)
        verts.push(x, y, z)
      }
      tris.push(idx)
    }
    g.dispose()
    return new Manifold(new Mesh({ numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(tris) }))
  }
  const fromManifold = (m: InstanceType<typeof Manifold>) => {
    const mesh = m.getMesh()
    const geom = new THREE.BufferGeometry()
    geom.setAttribute("position", new THREE.BufferAttribute(mesh.vertProperties, 3))
    geom.setIndex(new THREE.BufferAttribute(mesh.triVerts, 1))
    geom.computeVertexNormals()
    geom.computeBoundingBox()
    return geom
  }
  return {
    subtractFn: async (a: THREE.BufferGeometry, b: THREE.BufferGeometry) => {
      const ma = toManifold(a), mb = toManifold(b)
      const res = Manifold.difference(ma, mb)
      const g = fromManifold(res)
      ma.delete(); mb.delete(); res.delete()
      return g
    },
    unionFn: async (a: THREE.BufferGeometry, b: THREE.BufferGeometry) => {
      const ma = toManifold(a), mb = toManifold(b)
      const res = Manifold.union(ma, mb)
      const g = fromManifold(res)
      ma.delete(); mb.delete(); res.delete()
      return g
    },
    intersectFn: async (a: THREE.BufferGeometry, b: THREE.BufferGeometry) => {
      const ma = toManifold(a), mb = toManifold(b)
      const res = Manifold.intersection(ma, mb)
      const g = fromManifold(res)
      ma.delete(); mb.delete(); res.delete()
      return g
    },
  }
}

describe("planeCutConnectors", () => {
  it("preserves exact inverted plane normal without canonicalizing", () => {
    const qNormal = cutPlaneQuaternion({ x: 0, y: 0, z: 0 })
    const qFlipped = cutPlaneQuaternion({ x: 180, y: 0, z: 0 })
    const f1 = computePlaneCutFrameWorld(new THREE.Vector3(0, 0, 5), qNormal, 4, -2)
    const f2 = computePlaneCutFrameWorld(new THREE.Vector3(0, 0, 5), qFlipped, 4, -2)
    expect(f1.normal.z).toBeCloseTo(1, 5)
    expect(f2.normal.z).toBeCloseTo(-1, 5)
    expect(f1.origin.x).toBeCloseTo(4, 5)
    expect(f1.origin.y).toBeCloseTo(-2, 5)
  })

  it("flags invalid previews for placements outside cross-section or overlapping", () => {
    const geom = new THREE.BoxGeometry(40, 20, 10)
    const origin = new THREE.Vector3(0, 0, 0)
    const quat = new THREE.Quaternion()
    const section = extractPlaneSection2D(geom, new THREE.Matrix4(), origin, quat)
    const cfg: CutConnectorConfig = { ...DEFAULT_CUT_CONNECTOR, type: "key", sizeMm: 6, heightMm: 4 }
    const placements = [
      { id: "ok1", u: -10, v: 0 },
      { id: "ok2", u: 10, v: 0 },
      { id: "bad", u: 19, v: 0 },
    ]
    const previews = buildPlaneCutConnectorPreviews(origin, quat, cfg, placements, 6, 4, section, true)
    expect(previews.map((p) => p.valid)).toEqual([true, true, false])
    for (const item of previews) {
      for (const g of item.preview.previewGeometries) g.dispose()
      for (const g of item.preview.toleranceGeometries) g.dispose()
    }
    geom.dispose()
  })

  it("batches multiple key connectors into 1 intersect, 1 union, and 1 subtract", async () => {
    const upper = new THREE.BoxGeometry(40, 20, 10)
    upper.translate(0, 0, 5)
    const lower = new THREE.BoxGeometry(40, 20, 10)
    lower.translate(0, 0, -5)
    const orig = new THREE.BoxGeometry(40, 20, 20)

    const subtractFn = vi.fn(async (s: THREE.BufferGeometry) => s.clone())
    const unionFn = vi.fn(async (s: THREE.BufferGeometry) => s.clone())
    const intersectFn = vi.fn(async (s: THREE.BufferGeometry) => s.clone())

    const pieces = [
      { geometry: upper, localOffsetMm: new THREE.Vector3(0, 0, 0), suffix: "" },
      { geometry: lower, localOffsetMm: new THREE.Vector3(0, 0, 0), suffix: "2" },
    ]
    await applyPlaneCutConnectorsToPieces(
      pieces,
      [true, false],
      { pos: { x: 0, y: 0, z: 0 }, rot: { x: 0, y: 0, z: 0 } },
      { ...DEFAULT_CUT_CONNECTOR, type: "key", sizeMm: 6, heightMm: 4 },
      [
        { id: "p1", u: -10, v: 0 },
        { id: "p2", u: 0, v: 0 },
        { id: "p3", u: 10, v: 0 },
      ],
      6,
      4,
      new THREE.Matrix4(),
      orig,
      subtractFn,
      unionFn,
      intersectFn
    )
    expect(intersectFn).toHaveBeenCalledTimes(1)
    expect(unionFn).toHaveBeenCalledTimes(1)
    expect(subtractFn).toHaveBeenCalledTimes(1)
    for (const p of pieces) p.geometry.dispose()
    orig.dispose()
  })

  it("merges multiple dowels into a single separate Dowels piece", async () => {
    const upper = new THREE.BoxGeometry(40, 20, 10)
    upper.translate(0, 0, 5)
    const lower = new THREE.BoxGeometry(40, 20, 10)
    lower.translate(0, 0, -5)
    const orig = new THREE.BoxGeometry(40, 20, 20)

    const subtractFn = vi.fn(async (s: THREE.BufferGeometry) => s.clone())
    const unionFn = vi.fn(async (s: THREE.BufferGeometry) => s.clone())

    const pieces = [
      { geometry: upper, localOffsetMm: new THREE.Vector3(0, 0, 0), suffix: "" },
      { geometry: lower, localOffsetMm: new THREE.Vector3(0, 0, 0), suffix: "2" },
    ]
    await applyPlaneCutConnectorsToPieces(
      pieces,
      [true, false],
      { pos: { x: 0, y: 0, z: 0 }, rot: { x: 0, y: 0, z: 0 } },
      { ...DEFAULT_CUT_CONNECTOR, type: "dowel", sizeMm: 5, heightMm: 4 },
      [
        { id: "d1", u: -8, v: 0 },
        { id: "d2", u: 8, v: 0 },
      ],
      5,
      4,
      new THREE.Matrix4(),
      orig,
      subtractFn,
      unionFn
    )
    expect(unionFn).toHaveBeenCalledTimes(0)
    expect(subtractFn).toHaveBeenCalledTimes(2)
    expect(pieces.length).toBe(3)
    expect(pieces[2].suffix).toBe(" Dowels")
    // Dowels must rest at the lowest piece's minZ (-10), not float at the upper half's minZ (0).
    expect(pieces[2].localOffsetMm.z).toBeCloseTo(-10, 4)
    for (const p of pieces) p.geometry.dispose()
    orig.dispose()
  })

  it("dowel holes include radial and top/bottom axial tolerance", async () => {
    const ops = await makeManifoldOps()
    const g = new THREE.BoxGeometry(40, 20, 20)
    g.translate(0, 0, 10)
    g.computeBoundingBox()
    const box = {
      id: "box",
      name: "box",
      color: "#cbd5e1",
      opacity: 1,
      isHole: false,
      visible: true,
      parentId: null,
      partCount: 1,
      geometry: g,
      baseDim: { x: 4, y: 2, z: 2 },
      scale: { sx: 1, sy: 1, sz: 1 },
      pos: { x: 0, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
    }
    const tol = 0.3
    const sizeMm = 6
    const heightMm = 4
    const res = await splitObjectByPlanePiecesAsync(
      box,
      { pos: { x: 0, y: 0, z: 1 }, rot: { x: 0, y: 0, z: 0 } },
      ops.subtractFn,
      "both",
      undefined,
      {
        config: { ...DEFAULT_CUT_CONNECTOR, type: "dowel", sizeMm, heightMm, toleranceMm: tol },
        placements: [{ id: "d1", u: 0, v: 0 }],
        autoSizeMm: sizeMm,
        autoHeightMm: heightMm,
        unionFn: ops.unionFn,
      }
    )
    expect(res).toHaveLength(3)
    const [upper, lower, dowel] = res!
    expect(dowel.localOffsetMm.z).toBeCloseTo(0, 3)
    dowel.geometry.computeBoundingBox()
    const dBox = dowel.geometry.boundingBox!
    expect(dBox.max.z - dBox.min.z).toBeCloseTo(heightMm * 2, 3)
    expect((dBox.max.x - dBox.min.x) * 0.5).toBeCloseTo(sizeMm * 0.5, 3)
    // Both ends have lead-in chamfers, so volume is strictly less than a raw cylinder.
    const cylVol = Math.PI * Math.pow(sizeMm * 0.5, 2) * (heightMm * 2)
    const dowelVol = signedMeshVolume(dowel.geometry)
    expect(dowelVol).toBeGreaterThan(cylVol * 0.85)
    expect(dowelVol).toBeLessThan(cylVol)
    const expectedHoleVol = Math.PI * Math.pow(sizeMm * 0.5 + tol, 2) * (heightMm + tol)
    expect(8000 - signedMeshVolume(upper.geometry)).toBeCloseTo(expectedHoleVol, -1)
    expect(8000 - signedMeshVolume(lower.geometry)).toBeCloseTo(expectedHoleVol, -1)
  })

  it("Delete Cut (keepSide: B) adds key peg, subtracts flipped key socket, and subtracts magnet/dowel holes", async () => {
    const ops = await makeManifoldOps()
    const makeBox = () => {
      const g = new THREE.BoxGeometry(40, 20, 20)
      g.translate(0, 0, 10)
      g.computeBoundingBox()
      return {
        id: "box",
        name: "box",
        color: "#cbd5e1",
        opacity: 1,
        isHole: false,
        visible: true,
        parentId: null,
        partCount: 1,
        geometry: g,
        baseDim: { x: 4, y: 2, z: 2 },
        scale: { sx: 1, sy: 1, sz: 1 },
        pos: { x: 0, y: 0, z: 0 },
        rot: { x: 0, y: 0, z: 0 },
      }
    }
    const baseVol = 40 * 20 * 10 // 8000 mm^3

    const cutState = { pos: { x: 0, y: 0, z: 1 }, rot: { x: 0, y: 0, z: 0 } }
    const pin = [{ id: "p1", u: 0, v: 0 }]

    // key default (peg on kept lower half -> volume increases!)
    const keyRes = await splitObjectByPlanePiecesAsync(makeBox(), cutState, ops.subtractFn, "B", undefined, {
      config: { ...DEFAULT_CUT_CONNECTOR, type: "key", sizeMm: 6, heightMm: 4 },
      placements: pin,
      autoSizeMm: 6,
      autoHeightMm: 4,
      unionFn: ops.unionFn,
      intersectFn: ops.intersectFn,
    })
    expect(keyRes).toHaveLength(1)
    expect(signedMeshVolume(keyRes![0].geometry)).toBeGreaterThan(baseVol + 50)

    // key flipped (socket cut into kept lower half -> volume decreases!)
    const flipRes = await splitObjectByPlanePiecesAsync(makeBox(), cutState, ops.subtractFn, "B", undefined, {
      config: { ...DEFAULT_CUT_CONNECTOR, type: "key", sizeMm: 6, heightMm: 4, flipSide: true },
      placements: pin,
      autoSizeMm: 6,
      autoHeightMm: 4,
      unionFn: ops.unionFn,
      intersectFn: ops.intersectFn,
    })
    expect(flipRes).toHaveLength(1)
    expect(signedMeshVolume(flipRes![0].geometry)).toBeLessThan(baseVol - 50)

    // magnet (pocket cut into kept lower half -> volume decreases!)
    const magRes = await splitObjectByPlanePiecesAsync(makeBox(), cutState, ops.subtractFn, "B", undefined, {
      config: { ...DEFAULT_CUT_CONNECTOR, type: "magnet", sizeMm: 6, heightMm: 2 },
      placements: pin,
      autoSizeMm: 6,
      autoHeightMm: 2,
      unionFn: ops.unionFn,
      intersectFn: ops.intersectFn,
    })
    expect(magRes).toHaveLength(1)
    expect(signedMeshVolume(magRes![0].geometry)).toBeLessThan(baseVol - 30)

    // dowel (hole cut into kept lower half -> volume decreases!)
    const dowRes = await splitObjectByPlanePiecesAsync(makeBox(), cutState, ops.subtractFn, "B", undefined, {
      config: { ...DEFAULT_CUT_CONNECTOR, type: "dowel", sizeMm: 6, heightMm: 4 },
      placements: pin,
      autoSizeMm: 6,
      autoHeightMm: 4,
      unionFn: ops.unionFn,
      intersectFn: ops.intersectFn,
    })
    expect(dowRes).toHaveLength(1)
    expect(signedMeshVolume(dowRes![0].geometry)).toBeLessThan(baseVol - 50)
  })

  it("names dowel pieces with suffix and resets scale/rotation for non-uniformly scaled rotated objects", async () => {
    const ops = await makeManifoldOps()
    const makeGeom = () => {
      const g = new THREE.BoxGeometry(20, 20, 20)
      g.translate(0, 0, 10)
      g.computeBoundingBox()
      return g
    }
    const source = {
      id: "src",
      name: "Box",
      color: "#cbd5e1",
      opacity: 1,
      isHole: false,
      visible: true,
      parentId: null,
      partCount: 1,
      geometry: makeGeom(),
      baseDim: { x: 2, y: 2, z: 2 },
      scale: { sx: 3, sy: 1, sz: 1 },
      pos: { x: 0, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 30 },
    }
    const pieces = await splitObjectByPlanePiecesAsync(
      source,
      { pos: { x: 0, y: 0, z: 1 }, rot: { x: 0, y: 0, z: 0 } },
      ops.subtractFn,
      "both",
      undefined,
      {
        config: { ...DEFAULT_CUT_CONNECTOR, type: "dowel", sizeMm: 6, heightMm: 4 },
        placements: [
          { id: "d1", u: -8, v: 0 },
          { id: "d2", u: 8, v: 0 },
        ],
        autoSizeMm: 6,
        autoHeightMm: 4,
        unionFn: ops.unionFn,
      }
    )
    expect(pieces).toHaveLength(3)
    expect(pieces![2].unscaledPart).toBe(true)

    let nextId = 1
    const { nextObjects } = applyCutPiecesToInstances(
      [source],
      source,
      pieces!,
      (p) => `${p}_${nextId++}`
    )
    expect(nextObjects).toHaveLength(3)
    const dowels = nextObjects[2]
    expect(dowels.name).toBe("Box Dowels")
    expect(dowels.scale).toEqual({ sx: 1, sy: 1, sz: 1 })
    expect(dowels.rot).toEqual({ x: 0, y: 0, z: 0 })
    expect(dowels.pos.z).toBeCloseTo(0, 3)

    // Single dowel naming ("Box Dowel")
    const singlePieces = [pieces![0], pieces![1], { ...pieces![2], suffix: " Dowel" }]
    const singleRes = applyCutPiecesToInstances(
      [source],
      source,
      singlePieces,
      (p) => `${p}_${nextId++}`
    )
    expect(singleRes.nextObjects[2].name).toBe("Box Dowel")
  })
})
