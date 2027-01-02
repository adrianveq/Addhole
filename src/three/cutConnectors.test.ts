import { describe, expect, it } from "vitest"
import * as THREE from "three"
import path from "node:path"
import Module from "manifold-3d"
import {
  buildCutConnectorGeometries,
  buildCutConnectorPreview,
  buildLineCutConnectorGeometries,
  buildLineCutConnectorPreview,
  computeAutoConnectorSizeMm,
  disposeCutConnectorGeometries,
} from "./cutConnectors"
import {
  buildOrganicCutterGeometry,
  signedMeshVolume,
} from "./organicCutOps"
import type { OrganicCutPoint } from "../types/editor"

function makeCircleLoop(radius: number, z: number, count = 12): OrganicCutPoint[] {
  const pts: OrganicCutPoint[] = []
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    pts.push({
      pos: { x: Math.cos(a) * radius, y: Math.sin(a) * radius, z },
      normal: { x: Math.cos(a), y: Math.sin(a), z: 0 },
    })
  }
  return pts
}

function countUnpairedDirectedEdges(geom: THREE.BufferGeometry): number {
  const idx = geom.index!
  const counts = new Map<string, number>()
  for (let t = 0; t < idx.count; t += 3) {
    const tri = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)]
    for (let e = 0; e < 3; e++) {
      const k = `${tri[e]}_${tri[(e + 1) % 3]}`
      counts.set(k, (counts.get(k) ?? 0) + 1)
    }
  }
  let unpaired = 0
  for (const [k, c] of counts) {
    const [a, b] = k.split("_")
    if ((counts.get(`${b}_${a}`) ?? 0) !== c) unpaired++
  }
  return unpaired
}

describe("cutConnectors", () => {
  it("auto-sizes square key width safely within loop inscribed diameter", () => {
    const loop = makeCircleLoop(10, 20, 16)
    const size = computeAutoConnectorSizeMm(loop)
    expect(size).toBeGreaterThanOrEqual(3)
    expect(size).toBeLessThan(14.1) // square diagonal stays strictly inside r=10
    expect(size).toBeCloseTo(5, 5)
  })

  it("builds watertight positive-volume peg, socket, and preview meshes for both sides", () => {
    const loop = makeCircleLoop(12, 15, 16)
    for (const flipSide of [false, true]) {
      const built = buildCutConnectorGeometries(loop, {
        type: "key",
        sizeMm: 0,
        heightMm: 4,
        taperDeg: 15,
        toleranceMm: 0.2,
        flipSide,
      })
      expect(built).not.toBeNull()
      for (const geom of [
        built!.addToPegSide!,
        built!.cutFromSocketSide!,
        built!.previewGeometry,
      ]) {
        expect(countUnpairedDirectedEdges(geom)).toBe(0)
        expect(signedMeshVolume(geom)).toBeGreaterThan(0)
      }
      disposeCutConnectorGeometries(built!)
    }
  })

  it("builds watertight magnet pockets and dowel + separate printable pin for both Curve and Line cut", () => {
    const loop = makeCircleLoop(12, 15, 16)
    for (const type of ["magnet", "dowel"] as const) {
      const conn = buildCutConnectorGeometries(loop, {
        type,
        sizeMm: 6,
        heightMm: 4,
        taperDeg: 22,
        toleranceMm: 0.2,
        flipSide: false,
      })
      expect(conn).not.toBeNull()
      expect(conn!.cutFromPegSide).not.toBeNull()
      expect(conn!.cutFromSocketSide).not.toBeNull()
      expect(countUnpairedDirectedEdges(conn!.cutFromPegSide!)).toBe(0)
      expect(signedMeshVolume(conn!.cutFromPegSide!)).toBeGreaterThan(0)
      expect(countUnpairedDirectedEdges(conn!.cutFromSocketSide!)).toBe(0)
      expect(signedMeshVolume(conn!.cutFromSocketSide!)).toBeGreaterThan(0)
      if (type === "dowel") {
        expect(conn!.separatePart).not.toBeNull()
        expect(countUnpairedDirectedEdges(conn!.separatePart!)).toBe(0)
        expect(signedMeshVolume(conn!.separatePart!)).toBeGreaterThan(0)
      } else {
        expect(conn!.separatePart).toBeNull()
      }
      disposeCutConnectorGeometries(conn!)
    }

    const lineConn = buildLineCutConnectorGeometries(
      {
        frontA: { x: -20, y: 0, z: 20 },
        frontB: { x: 20, y: 0, z: 20 },
        backA: { x: -20, y: 0, z: -20 },
        backB: { x: 20, y: 0, z: -20 },
        marginMm: 2,
        kerfMm: 0.04,
      },
      {
        type: "dowel",
        sizeMm: 0,
        heightMm: 0,
        taperDeg: 22,
        toleranceMm: 0.2,
        flipSide: false,
      }
    )
    expect(lineConn).not.toBeNull()
    expect(lineConn!.frame.origin.x).toBeCloseTo(0, 4)
    expect(lineConn!.frame.origin.y).toBeCloseTo(0, 4)
    expect(lineConn!.frame.origin.z).toBeCloseTo(0, 4)
    expect(lineConn!.separatePart).not.toBeNull()
    expect(countUnpairedDirectedEdges(lineConn!.separatePart!)).toBe(0)
    disposeCutConnectorGeometries(lineConn!)
  })

  it("never changes auto height when user overrides sizeMm, and builds lightweight previews", () => {
    const loop = makeCircleLoop(12, 15, 16)
    const lineState = {
      frontA: { x: -20, y: 0, z: 20 },
      frontB: { x: 20, y: 0, z: 20 },
      backA: { x: -20, y: 0, z: -20 },
      backB: { x: 20, y: 0, z: -20 },
      marginMm: 2,
      kerfMm: 0.04,
    }
    for (const type of ["key", "snap", "magnet", "dowel"] as const) {
      const cSmall = buildCutConnectorGeometries(loop, {
        type,
        sizeMm: 4,
        heightMm: 0,
        taperDeg: 22,
        toleranceMm: 0.2,
        flipSide: false,
      })!
      const cLarge = buildCutConnectorGeometries(loop, {
        type,
        sizeMm: 14,
        heightMm: 0,
        taperDeg: 22,
        toleranceMm: 0.2,
        flipSide: false,
      })!
      expect(cSmall.effectiveHeightMm).toBe(cLarge.effectiveHeightMm)
      disposeCutConnectorGeometries(cSmall)
      disposeCutConnectorGeometries(cLarge)

      const lSmall = buildLineCutConnectorGeometries(lineState, {
        type,
        sizeMm: 4,
        heightMm: 0,
        taperDeg: 22,
        toleranceMm: 0.2,
        flipSide: false,
      })!
      const lLarge = buildLineCutConnectorGeometries(lineState, {
        type,
        sizeMm: 14,
        heightMm: 0,
        taperDeg: 22,
        toleranceMm: 0.2,
        flipSide: false,
      })!
      expect(lSmall.effectiveHeightMm).toBe(lLarge.effectiveHeightMm)
      disposeCutConnectorGeometries(lSmall)
      disposeCutConnectorGeometries(lLarge)

      const cp = buildCutConnectorPreview(
        loop,
        {
          type,
          sizeMm: 6,
          heightMm: 3,
          taperDeg: 22,
          toleranceMm: 0.2,
          flipSide: false,
        },
        true
      )!
      expect(cp.previewGeometries.length).toBeGreaterThanOrEqual(1)
      expect(cp.toleranceGeometries.length).toBeGreaterThanOrEqual(1)
      for (const g of [...cp.previewGeometries, ...cp.toleranceGeometries]) g.dispose()

      const lp = buildLineCutConnectorPreview(lineState, {
        type,
        sizeMm: 6,
        heightMm: 3,
        taperDeg: 22,
        toleranceMm: 0,
        flipSide: false,
      })!
      expect(lp.previewGeometries.length).toBeGreaterThanOrEqual(1)
      expect(lp.toleranceGeometries.length).toBe(0)
      for (const g of lp.previewGeometries) g.dispose()
    }
  })

  it("applies key connector cleanly via applyCutConnectorToPieces", async () => {
    const { applyCutConnectorToPieces } = await import("./cutConnectors")
    const wasmPath = path.resolve(process.cwd(), "node_modules/manifold-3d/manifold.wasm")
    const api = await Module({ locateFile: () => wasmPath })
    api.setup()
    const { Manifold, Mesh } = api

    const toM = (g: THREE.BufferGeometry) => {
      const idx = g.index
        ? Uint32Array.from(g.index.array as ArrayLike<number>)
        : Uint32Array.from({ length: g.getAttribute("position").count }, (_, i) => i)
      const m = new Mesh({
        numProp: 3,
        vertProperties: Float32Array.from(g.getAttribute("position").array as ArrayLike<number>),
        triVerts: idx,
      })
      m.merge()
      return new Manifold(m)
    }
    const fromM = (m: any) => {
      const raw = m.getMesh()
      const g = new THREE.BufferGeometry()
      g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(raw.vertProperties), 3))
      g.setIndex(new THREE.BufferAttribute(Uint32Array.from(raw.triVerts), 1))
      g.computeBoundingBox()
      return g
    }

    const boxA = new THREE.BoxGeometry(20, 20, 20)
    boxA.translate(0, 0, 10)
    boxA.computeBoundingBox()
    const boxB = new THREE.BoxGeometry(20, 20, 20)
    boxB.translate(0, 0, 10)
    boxB.computeBoundingBox()

    const pieces = [
      { geometry: boxA, localOffsetMm: new THREE.Vector3(0, 0, 0), suffix: "" },
      { geometry: boxB, localOffsetMm: new THREE.Vector3(0, 0, 20), suffix: "2" },
    ]
    const loop = makeCircleLoop(12, 20, 16)
    const conn = buildCutConnectorGeometries(loop, {
      type: "key",
      sizeMm: 6,
      heightMm: 4,
      taperDeg: 22,
      toleranceMm: 0.2,
      flipSide: false,
    })!

    let unions = 0
    let subs = 0
    await applyCutConnectorToPieces(
      pieces,
      conn,
      async (s, h) => {
        subs++
        const sm = toM(s), hm = toM(h)
        const r = sm.subtract(hm)
        const out = fromM(r)
        sm.delete(); hm.delete(); r.delete()
        return out
      },
      async (a, b) => {
        unions++
        const am = toM(a), bm = toM(b)
        const r = am.add(bm)
        const out = fromM(r)
        am.delete(); bm.delete(); r.delete()
        return out
      }
    )
    expect(unions).toBe(1)
    expect(subs).toBe(1)
    expect(pieces[0].geometry.boundingBox!.getSize(new THREE.Vector3()).z).toBeCloseTo(24, 1)
    disposeCutConnectorGeometries(conn)
    for (const p of pieces) p.geometry.dispose()
  })

  it("unions peg onto peg half and subtracts socket from socket half in Manifold WASM", async () => {
    const wasmPath = path.resolve(process.cwd(), "node_modules/manifold-3d/manifold.wasm")
    const api = await Module({ locateFile: () => wasmPath })
    api.setup()
    const { Manifold, Mesh } = api

    const toManifold = (geom: THREE.BufferGeometry) => {
      const m = new Mesh({
        numProp: 3,
        vertProperties: Float32Array.from(geom.getAttribute("position").array as ArrayLike<number>),
        triVerts: Uint32Array.from(geom.index!.array as ArrayLike<number>),
      })
      m.merge()
      return new Manifold(m)
    }

    const cylGeom = new THREE.CylinderGeometry(12, 12, 40, 24)
    cylGeom.rotateX(Math.PI / 2)
    cylGeom.translate(0, 0, 20)
    const cylM = toManifold(cylGeom)
    cylGeom.dispose()

    const loop = makeCircleLoop(12, 20, 16)
    const cutter = buildOrganicCutterGeometry(loop, {
      marginMm: 4,
      flatnessPct: 100,
      kerfMm: 0.04,
      edgeBendMm: 0,
    })!
    const cutterM = toManifold(cutter.geometry)
    cutter.geometry.dispose()

    const splitM = cylM.subtract(cutterM)
    const parts = splitM.decompose()
    expect(parts.length).toBe(2)

    const conn = buildCutConnectorGeometries(loop, {
      type: "key",
      sizeMm: 10,
      heightMm: 4,
      taperDeg: 15,
      toleranceMm: 0.2,
      flipSide: false,
    })!
    const pegM = toManifold(conn.addToPegSide!)
    const sockM = toManifold(conn.cutFromSocketSide!)
    expect(pegM.status()).toBe("NoError")
    expect(sockM.status()).toBe("NoError")

    // Classify parts by bbox center along conn.frame.normal
    const zCenter = (m: any) => {
      const b = m.boundingBox()
      return (b.min[2] + b.max[2]) * 0.5
    }
    const zHeight = (m: any) => {
      const b = m.boundingBox()
      return b.max[2] - b.min[2]
    }
    const sorted = [...parts].sort((a, b) => zCenter(a) - zCenter(b))
    const lowHalf = sorted[0]
    const highHalf = sorted[1]
    const lowCenterVec = new THREE.Vector3(0, 0, zCenter(lowHalf))
    const lowIsPeg =
      lowCenterVec.sub(conn.frame.origin).dot(conn.frame.normal) * conn.pegDir < 0

    const pegHalf = lowIsPeg ? lowHalf : highHalf
    const sockHalf = lowIsPeg ? highHalf : lowHalf
    const beforePegH = zHeight(pegHalf)

    const pegResult = Manifold.union(pegHalf, pegM)
    const sockResult = Manifold.difference(sockHalf, sockM)

    expect(pegResult.status()).toBe("NoError")
    expect(sockResult.status()).toBe("NoError")
    expect(pegResult.decompose().length).toBe(1)
    expect(sockResult.decompose().length).toBe(1)
    expect(zHeight(pegResult)).toBeGreaterThan(beforePegH + 3)

    disposeCutConnectorGeometries(conn)
    pegResult.delete()
    sockResult.delete()
    pegM.delete()
    sockM.delete()
    for (const p of parts) p.delete()
    splitM.delete()
    cutterM.delete()
    cylM.delete()
  })

  it("conforms key connector to curved line cuts and clips peg to original solid on thin parts", async () => {
    const { applyCutConnectorToPieces } = await import("./cutConnectors")
    const wasmPath = path.resolve(process.cwd(), "node_modules/manifold-3d/manifold.wasm")
    const api = await Module({ locateFile: () => wasmPath })
    api.setup()
    const { Manifold, Mesh } = api

    const toM = (g: THREE.BufferGeometry) => {
      const pos = g.getAttribute("position") as THREE.BufferAttribute
      const idx = g.getIndex()
      const triVerts = idx
        ? Uint32Array.from(idx.array as Uint16Array | Uint32Array)
        : Uint32Array.from({ length: pos.count }, (_, i) => i)
      const mesh = new Mesh({
        numProp: 3,
        vertProperties: new Float32Array(pos.array as Float32Array),
        triVerts,
      })
      mesh.merge()
      return new Manifold(mesh)
    }
    const fromM = (m: any) => {
      const out = m.getMesh()
      const g = new THREE.BufferGeometry()
      const pos = new Float32Array(out.numVert * 3)
      for (let i = 0; i < out.numVert; i++) {
        pos[i * 3] = out.vertProperties[i * out.numProp]
        pos[i * 3 + 1] = out.vertProperties[i * out.numProp + 1]
        pos[i * 3 + 2] = out.vertProperties[i * out.numProp + 2]
      }
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3))
      g.setIndex(new THREE.BufferAttribute(new Uint32Array(out.triVerts), 1))
      g.computeVertexNormals()
      g.computeBoundingBox()
      return g
    }

    // 1. Curved V-shaped LineCut preview & CSG are watertight positive-volume meshes
    const curvedState = {
      frontA: { x: -12, y: -12, z: 6 },
      backA: { x: -12, y: 12, z: 6 },
      frontB: { x: 12, y: -12, z: 6 },
      backB: { x: 12, y: 12, z: 6 },
      points: [
        { front: { x: -12, y: -12, z: 6 }, back: { x: -12, y: 12, z: 6 } },
        { front: { x: 0, y: -12, z: 1.5 }, back: { x: 0, y: 12, z: 1.5 } },
        { front: { x: 12, y: -12, z: 6 }, back: { x: 12, y: 12, z: 6 } },
      ],
      marginMm: 2,
      kerfMm: 0.04,
      invertDeleteSide: false,
    }
    const keyCfg = {
      type: "key" as const,
      sizeMm: 8,
      heightMm: 4,
      taperDeg: 22,
      toleranceMm: 0.2,
      flipSide: false,
    }
    const prev = buildLineCutConnectorPreview(curvedState, keyCfg, true)!
    expect(countUnpairedDirectedEdges(prev.previewGeometries[0])).toBe(0)
    expect(signedMeshVolume(prev.previewGeometries[0])).toBeGreaterThan(0)
    expect(countUnpairedDirectedEdges(prev.toleranceGeometries[0])).toBe(0)
    for (const g of [...prev.previewGeometries, ...prev.toleranceGeometries]) g.dispose()

    const csg = buildLineCutConnectorGeometries(curvedState, keyCfg)!
    expect(countUnpairedDirectedEdges(csg.addToPegSide!)).toBe(0)
    expect(signedMeshVolume(csg.addToPegSide!)).toBeGreaterThan(0)
    expect(countUnpairedDirectedEdges(csg.cutFromSocketSide!)).toBe(0)
    expect(signedMeshVolume(csg.cutFromSocketSide!)).toBeGreaterThan(0)
    disposeCutConnectorGeometries(csg)

    // 2. Thin bottom slice (0.5 mm thick, z in [0, 0.5]) must NOT protrude below z = 0
    // when clipped against original box (z in [0, 20]), and knownIsPositive forces union
    // even when passing a single piece (Delete Cut mode).
    const origBox = new THREE.BoxGeometry(24, 24, 20)
    origBox.translate(0, 0, 10)
    const thinSlice = new THREE.BoxGeometry(24, 24, 0.5)
    thinSlice.translate(0, 0, 0.25)

    const flatState = {
      frontA: { x: -12, y: -12, z: 0.52 },
      backA: { x: -12, y: 12, z: 0.52 },
      frontB: { x: 12, y: -12, z: 0.52 },
      backB: { x: 12, y: 12, z: 0.52 },
      marginMm: 2,
      kerfMm: 0.04,
      invertDeleteSide: false,
    }
    const flatConn = buildLineCutConnectorGeometries(flatState, keyCfg)!
    const pieces = [{ geometry: thinSlice, localOffsetMm: new THREE.Vector3(), suffix: "" }]
    let unions = 0
    let subs = 0
    await applyCutConnectorToPieces(
      pieces,
      flatConn,
      async (s, h) => {
        subs++
        const sm = toM(s), hm = toM(h)
        const r = sm.subtract(hm)
        const g = fromM(r)
        sm.delete(); hm.delete(); r.delete()
        return g
      },
      async (a, b) => {
        unions++
        const am = toM(a), bm = toM(b)
        const r = am.add(bm)
        const g = fromM(r)
        am.delete(); bm.delete(); r.delete()
        return g
      },
      [false],
      origBox,
      async (s, h) => {
        const sm = toM(s), hm = toM(h)
        const r = sm.intersect(hm)
        const g = fromM(r)
        sm.delete(); hm.delete(); r.delete()
        return g
      }
    )
    expect(unions).toBe(1)
    expect(subs).toBe(0)
    pieces[0].geometry.computeBoundingBox()
    const bb = pieces[0].geometry.boundingBox!
    // world minZ = localOffsetMm.z + bb.min.z; must stay flush at z = 0 (no spike below!)
    expect(pieces[0].localOffsetMm.z + bb.min.z).toBeGreaterThanOrEqual(-0.01)
    expect(pieces[0].localOffsetMm.z + bb.max.z).toBeGreaterThan(3.5)

    pieces[0].geometry.dispose()
    origBox.dispose()
    disposeCutConnectorGeometries(flatConn)
  })

  it("builds watertight positive-volume snap peg & socket for both sides and valid Manifold CSG", async () => {
    const loop = makeCircleLoop(12, 15, 16)
    for (const flipSide of [false, true]) {
      for (const [sizeMm, heightMm] of [[2, 1], [6, 4], [16, 12]]) {
        const built = buildCutConnectorGeometries(loop, {
          type: "snap",
          sizeMm,
          heightMm,
          taperDeg: 22,
          toleranceMm: 0.2,
          flipSide,
        })
        expect(built).not.toBeNull()
        expect(built!.cutFromPegSide).toBeNull()
        expect(built!.separatePart).toBeNull()
        for (const geom of [
          built!.addToPegSide!,
          built!.cutFromSocketSide!,
          built!.previewGeometry,
        ]) {
          expect(countUnpairedDirectedEdges(geom)).toBe(0)
          expect(signedMeshVolume(geom)).toBeGreaterThan(0)
        }
        disposeCutConnectorGeometries(built!)
      }
    }

    const prev = buildCutConnectorPreview(
      loop,
      {
        type: "snap",
        sizeMm: 8,
        heightMm: 5,
        taperDeg: 22,
        toleranceMm: 0.2,
        flipSide: false,
      },
      true
    )!
    expect(prev.twoSided).toBe(false)
    expect(prev.previewGeometries.length).toBe(1)
    expect(prev.toleranceGeometries.length).toBe(1)
    expect(countUnpairedDirectedEdges(prev.previewGeometries[0])).toBe(0)
    expect(countUnpairedDirectedEdges(prev.toleranceGeometries[0])).toBe(0)
    for (const g of [...prev.previewGeometries, ...prev.toleranceGeometries]) g.dispose()

    // Manifold WASM sanity check (peg union & socket subtract)
    const wasmPath = path.resolve(process.cwd(), "node_modules/manifold-3d/manifold.wasm")
    const api = await Module({ locateFile: () => wasmPath })
    api.setup()
    const { Manifold, Mesh } = api
    const toM = (geom: THREE.BufferGeometry) => {
      const m = new Mesh({
        numProp: 3,
        vertProperties: Float32Array.from(geom.getAttribute("position").array as ArrayLike<number>),
        triVerts: Uint32Array.from(geom.index!.array as ArrayLike<number>),
      })
      m.merge()
      return new Manifold(m)
    }

    const cylGeom = new THREE.CylinderGeometry(12, 12, 40, 24)
    cylGeom.rotateX(Math.PI / 2)
    cylGeom.translate(0, 0, 20)
    const cylM = toM(cylGeom)
    cylGeom.dispose()

    const splitLoop = makeCircleLoop(12, 20, 16)
    const cutter = buildOrganicCutterGeometry(splitLoop, {
      marginMm: 4,
      flatnessPct: 100,
      kerfMm: 0.04,
      edgeBendMm: 0,
    })!
    const cutterM = toM(cutter.geometry)
    cutter.geometry.dispose()

    const parts = cylM.subtract(cutterM).decompose()
    expect(parts.length).toBe(2)

    const conn = buildCutConnectorGeometries(splitLoop, {
      type: "snap",
      sizeMm: 8,
      heightMm: 5,
      taperDeg: 22,
      toleranceMm: 0.2,
      flipSide: false,
    })!
    const pegM = toM(conn.addToPegSide!)
    const sockM = toM(conn.cutFromSocketSide!)
    expect(pegM.status()).toBe("NoError")
    expect(sockM.status()).toBe("NoError")

    const zCenter = (m: any) => {
      const b = m.boundingBox()
      return (b.min[2] + b.max[2]) * 0.5
    }
    const sorted = [...parts].sort((a, b) => zCenter(a) - zCenter(b))
    const lowIsPeg =
      new THREE.Vector3(0, 0, zCenter(sorted[0]))
        .sub(conn.frame.origin)
        .dot(conn.frame.normal) * conn.pegDir < 0
    const pegHalf = lowIsPeg ? sorted[0] : sorted[1]
    const sockHalf = lowIsPeg ? sorted[1] : sorted[0]

    const pegResult = Manifold.union(pegHalf, pegM)
    const sockResult = Manifold.difference(sockHalf, sockM)
    expect(pegResult.status()).toBe("NoError")
    expect(sockResult.status()).toBe("NoError")
    expect(pegResult.decompose().length).toBe(1)
    expect(sockResult.decompose().length).toBe(1)

    disposeCutConnectorGeometries(conn)
    pegResult.delete()
    sockResult.delete()
    pegM.delete()
    sockM.delete()
    for (const p of parts) p.delete()
    cutterM.delete()
    cylM.delete()
  })

  it("builds circular world-space dowel sockets under non-uniform object scale and respects flatnessPct on keys", () => {
    const loop = makeCircleLoop(12, 15, 16)
    const scaleMat = new THREE.Matrix4().makeScale(2, 1, 1)
    const conn = buildCutConnectorGeometries(
      loop,
      {
        type: "dowel",
        sizeMm: 6,
        heightMm: 4,
        taperDeg: 22,
        toleranceMm: 0.2,
        flipSide: false,
      },
      0,
      scaleMat
    )
    expect(conn).not.toBeNull()
    // Transform socket back into world space and verify X and Y diameters match (circular)
    const worldSock = conn!.cutFromSocketSide!.clone().applyMatrix4(scaleMat)
    worldSock.computeBoundingBox()
    const size = worldSock.boundingBox!.getSize(new THREE.Vector3())
    expect(Math.abs(size.x - size.y)).toBeLessThan(0.25)
    worldSock.dispose()
    disposeCutConnectorGeometries(conn!)

    // Warped loop with flatnessPct = 100 should build a flat key matching flatnessPct = 100
    const warped = makeCircleLoop(12, 15, 16).map((p, i) => ({
      ...p,
      pos: { ...p.pos, z: p.pos.z + Math.sin((i / 16) * Math.PI * 4) * 3 },
    }))
    const flatKey = buildCutConnectorGeometries(
      warped,
      {
        type: "key",
        sizeMm: 6,
        heightMm: 4,
        taperDeg: 22,
        toleranceMm: 0.2,
        flipSide: false,
      },
      100
    )
    const curvedKey = buildCutConnectorGeometries(
      warped,
      {
        type: "key",
        sizeMm: 6,
        heightMm: 4,
        taperDeg: 22,
        toleranceMm: 0.2,
        flipSide: false,
      },
      0
    )
    expect(flatKey).not.toBeNull()
    expect(curvedKey).not.toBeNull()
    // Flattened key omits TPS base curvature subdivision, so it has fewer vertices
    const flatVerts = flatKey!.addToPegSide!.getAttribute("position").count
    const curvedVerts = curvedKey!.addToPegSide!.getAttribute("position").count
    expect(flatVerts).toBeLessThan(curvedVerts)
    disposeCutConnectorGeometries(flatKey!)
    disposeCutConnectorGeometries(curvedKey!)
  })
})
