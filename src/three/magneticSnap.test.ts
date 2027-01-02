import { describe, expect, it } from "vitest"
import * as THREE from "three"
import {
  captureMagneticSnapContext,
  collectDraggedFamilyIds,
  getAllowedWorldAxes,
  MagneticSnapContext,
  resolveMagneticSnap,
} from "./magneticSnap"
import { DEFAULT_TEXT_SHAPE_DATA, SceneObject } from "../types/editor"

function makeBoxContext(
  moving: [number, number, number, number, number, number],
  targets: Array<{ id: string; box: [number, number, number, number, number, number] }>
): MagneticSnapContext {
  const movingBox = new THREE.Box3(
    new THREE.Vector3(moving[0], moving[1], moving[2]),
    new THREE.Vector3(moving[3], moving[4], moving[5])
  )
  return {
    movingBox,
    movingPoints: [],
    targets: targets.map((t) => ({
      id: t.id,
      box: new THREE.Box3(
        new THREE.Vector3(t.box[0], t.box[1], t.box[2]),
        new THREE.Vector3(t.box[3], t.box[4], t.box[5])
      ),
      points: [],
    })),
    excludeIds: new Set(),
  }
}

describe("magneticSnap", () => {
  it("snaps two cubes flush face-to-face within threshold", () => {
    // Target cube: X [0, 20], Y [0, 20], Z [0, 20]
    // Moving cube: X [30, 50], Y [0, 20], Z [0, 20]
    // Drag moving cube by dx = -8.7 mm -> min.x = 21.3 (1.3 mm away from 20)
    const ctx = makeBoxContext([30, 0, 0, 50, 20, 20], [
      { id: "a", box: [0, 0, 0, 20, 20, 20] },
    ])
    const res = resolveMagneticSnap(ctx, { x: -8.7, y: 0, z: 0 }, ["x"], 2.0)
    expect(res.snappedAxes.x).toBe(true)
    expect(res.deltaMm.x).toBeCloseTo(-10.0, 5)
    expect(res.guides).toHaveLength(1)
    expect(res.guides[0].kind).toBe("face")
    expect(res.guides[0].positionMm).toBe(20)
  })

  it("does not snap when outside the subtle threshold", () => {
    const ctx = makeBoxContext([30, 0, 0, 50, 20, 20], [
      { id: "a", box: [0, 0, 0, 20, 20, 20] },
    ])
    // Drag by dx = -7.2 mm -> min.x = 22.8 (2.8 mm away from 20 > 2.0 mm threshold)
    const res = resolveMagneticSnap(ctx, { x: -7.2, y: 0, z: 0 }, ["x"], 2.0)
    expect(res.snappedAxes.x).toBeUndefined()
    expect(res.deltaMm.x).toBeCloseTo(-7.2, 5)
    expect(res.guides).toHaveLength(0)
  })

  it("snaps flush on X without silently snapping non-touching coplanar Y edges", () => {
    const ctx = makeBoxContext([30, 1.2, 0, 50, 21.2, 20], [
      { id: "a", box: [0, 0, 0, 20, 20, 20] },
    ])
    const res = resolveMagneticSnap(ctx, { x: -9.2, y: 0.1, z: 0 }, ["x", "y"], 2.0)
    expect(res.snappedAxes.x).toBe(true)
    expect(res.deltaMm.x).toBeCloseTo(-10.0, 5)
    expect(res.snappedAxes.y).toBeUndefined()
    expect(res.deltaMm.y).toBeCloseTo(0.1, 5)
    expect(res.guides).toHaveLength(1)
    expect(res.guides[0].kind).toBe("face")
  })

  it("respects allowedAxes and never snaps locked axes", () => {
    const ctx = makeBoxContext([30, 0.5, 0, 50, 20.5, 20], [
      { id: "a", box: [0, 0, 0, 20, 20, 20] },
    ])
    const res = resolveMagneticSnap(ctx, { x: -9.5, y: 0, z: 0 }, ["x"], 2.0)
    expect(res.snappedAxes.x).toBe(true)
    expect(res.snappedAxes.y).toBeUndefined()
    expect(res.deltaMm.y).toBe(0)
  })

  it("snaps Z min flush to build plate Z=0", () => {
    const ctx = makeBoxContext([0, 0, 5, 20, 20, 25], [])
    const res = resolveMagneticSnap(ctx, { x: 0, y: 0, z: -4.2 }, ["z"], 2.0)
    expect(res.snappedAxes.z).toBe(true)
    expect(res.deltaMm.z).toBeCloseTo(-5.0, 5)
    expect(res.guides[0].kind).toBe("plate")
  })

  it("collects dragged group descendants so groups never snap to themselves", () => {
    const family = collectDraggedFamilyIds(
      [
        { id: "g", parentId: null },
        { id: "c1", parentId: "g" },
        { id: "c2", parentId: "c1" },
        { id: "other", parentId: null },
      ],
      ["g"]
    )
    expect(family.has("g")).toBe(true)
    expect(family.has("c1")).toBe(true)
    expect(family.has("c2")).toBe(true)
    expect(family.has("other")).toBe(false)
  })

  it("detects allowed world axes from unit vectors", () => {
    expect(getAllowedWorldAxes([new THREE.Vector3(1, 0, 0)])).toEqual(["x"])
    expect(
      getAllowedWorldAxes([
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(0, 1, 0),
      ])
    ).toEqual(["x", "y"])
  })

  it("does not trigger invisible center alignment for distant objects", () => {
    const ctx = makeBoxContext([0, 30, 0, 10, 40, 10], [
      { id: "wide", box: [-10, 0, 0, 20, 20, 10] }, // center X = 5, separated in Y
    ])
    const res = resolveMagneticSnap(ctx, { x: 0.8, y: 0, z: 0 }, ["x"], 2.0)
    expect(res.snappedAxes.x).toBeUndefined()
    expect(res.deltaMm.x).toBeCloseTo(0.8, 5)
    expect(res.guides).toHaveLength(0)
  })

  it("emits only the horizontal contact plane when stacking a cube on top", () => {
    // Bottom cube: [0,0,0]..[20,20,20], Top cube: [5,5,21]..[25,25,41]
    const ctx = makeBoxContext([5, 5, 21, 25, 25, 41], [
      { id: "bottom", box: [0, 0, 0, 20, 20, 20] },
    ])
    const res = resolveMagneticSnap(ctx, { x: 0, y: 0, z: -0.5 }, ["z"], 2.0)
    expect(res.snappedAxes.z).toBe(true)
    expect(res.deltaMm.z).toBeCloseTo(-1.0, 5)
    expect(res.guides).toHaveLength(1)
    expect(res.guides[0].contactRect).toEqual({
      axis: "z",
      posMm: 20,
      min1: 5,
      max1: 20,
      min2: 5,
      max2: 20,
    })
  })

  it("does not snap non-overlapping separated cubes", () => {
    // Two cubes separated in Y, only X min edges aligned
    const ctx = makeBoxContext([0.8, 40, 0, 20.8, 60, 20], [
      { id: "a", box: [0, 0, 0, 20, 20, 20] },
    ])
    const res = resolveMagneticSnap(ctx, { x: 0, y: 0, z: 0 }, ["x", "y"], 2.0)
    expect(res.snappedAxes.x).toBeUndefined()
    expect(res.guides).toHaveLength(0)
  })

  it("clips overhanging coplanar faces to only their true intersection area", () => {
    // Horizontal bar: X [0, 60], Y [0, 20], Z [0, 20]
    const barMesh = new THREE.Mesh(new THREE.BoxGeometry(60, 20, 20))
    barMesh.position.set(30, 10, 10)
    barMesh.updateMatrixWorld(true)

    // Tall pillar overhanging front edge (Y [-10, 10] overlaps bar Y [0, 20] only on [0, 10])
    const pillarMesh = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 50))
    pillarMesh.position.set(30, 0, 45)
    pillarMesh.updateMatrixWorld(true)

    const ctx: MagneticSnapContext = {
      movingBox: new THREE.Box3(new THREE.Vector3(20, -10, 20), new THREE.Vector3(40, 10, 70)),
      movingPoints: [],
      movingMeshes: [{ mesh: pillarMesh, startWorldMatrix: pillarMesh.matrixWorld.clone() }],
      targets: [
        {
          id: "bar",
          box: new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(60, 20, 20)),
          points: [],
          meshes: [{ mesh: barMesh, startWorldMatrix: barMesh.matrixWorld.clone() }],
        },
      ],
      excludeIds: new Set(),
    }

    const res = resolveMagneticSnap(ctx, { x: 0, y: 0, z: 0 }, ["x", "y"], 2.0)
    const zGuide = res.guides.find((g) => g.axis === "z" && g.positionMm === 20)
    expect(zGuide).toBeDefined()
    expect(zGuide!.contactTris && zGuide!.contactTris.length).toBeGreaterThan(0)

    // Verify NO highlighted vertex overhangs Y < 0 (must stay strictly in [0, 10])
    const tris = zGuide!.contactTris!
    for (let i = 0; i < tris.length; i += 3) {
      expect(tris[i]).toBeGreaterThanOrEqual(20 - 1e-3)
      expect(tris[i]).toBeLessThanOrEqual(40 + 1e-3)
      expect(tris[i + 1]).toBeGreaterThanOrEqual(0 - 1e-3)
      expect(tris[i + 1]).toBeLessThanOrEqual(10 + 1e-3)
      expect(tris[i + 2]).toBeCloseTo(20, 3)
    }
  })

  it("omits internal diagonal and T-junction edges on subdivided coplanar contact faces", () => {
    // Target: tall simple box face at Y = 0, X [0, 20], Z [0, 40] (2 triangles)
    const simpleMesh = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 40))
    simpleMesh.position.set(10, -10, 20)
    simpleMesh.updateMatrixWorld(true)

    // Moving: subdivided flat box face at Y = 0, X [0, 20], Z [0, 20] (many triangles & T-junctions)
    const subdividedGeo = new THREE.BoxGeometry(20, 10, 20, 4, 1, 5)
    const subdividedMesh = new THREE.Mesh(subdividedGeo)
    subdividedMesh.position.set(10, 5, 10)
    subdividedMesh.updateMatrixWorld(true)

    const ctx: MagneticSnapContext = {
      movingBox: new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(20, 10, 20)),
      movingPoints: [],
      movingMeshes: [{ mesh: subdividedMesh, startWorldMatrix: subdividedMesh.matrixWorld.clone() }],
      targets: [
        {
          id: "wall",
          box: new THREE.Box3(new THREE.Vector3(0, -20, 0), new THREE.Vector3(20, 0, 40)),
          points: [],
          meshes: [{ mesh: simpleMesh, startWorldMatrix: simpleMesh.matrixWorld.clone() }],
        },
      ],
      excludeIds: new Set(),
    }

    const res = resolveMagneticSnap(ctx, { x: 0, y: 0, z: 0 }, ["x", "z"], 2.0)
    const yGuide = res.guides.find((g) => g.axis === "y" && g.positionMm === 0)
    expect(yGuide).toBeDefined()
    const edges = yGuide!.contactEdges ?? []
    expect(edges.length).toBeGreaterThan(0)

    // Every emitted outline segment must lie strictly on the outer rectangle boundary:
    // X == 0, X == 20, Z == 0, or Z == 20 (NO internal diagonals or subdivision lines).
    for (let i = 0; i < edges.length; i += 6) {
      const ax = edges[i], ay = edges[i + 1], az = edges[i + 2]
      const bx = edges[i + 3], by = edges[i + 4], bz = edges[i + 5]
      expect(ay).toBeCloseTo(0, 3)
      expect(by).toBeCloseTo(0, 3)
      const onLeft = Math.abs(ax) < 0.01 && Math.abs(bx) < 0.01
      const onRight = Math.abs(ax - 20) < 0.01 && Math.abs(bx - 20) < 0.01
      const onBottom = Math.abs(az) < 0.01 && Math.abs(bz) < 0.01
      const onTop = Math.abs(az - 20) < 0.01 && Math.abs(bz - 20) < 0.01
      expect(onLeft || onRight || onBottom || onTop).toBe(true)
    }
  })

  it("emits only true outer and hole boundary edges for a triangulated ring on a subdivided top face", () => {
    // Target: subdivided horizontal plate top at Z = 0 covering X [-30, 30], Y [-30, 30]
    const plateGeo = new THREE.BoxGeometry(60, 60, 10, 6, 6, 1)
    const plateMesh = new THREE.Mesh(plateGeo)
    plateMesh.position.set(0, 0, -5)
    plateMesh.updateMatrixWorld(true)

    // Moving: extruded ring (letter-like shape with inner hole) resting flat on Z = 0
    const outerR = 12
    const innerR = 6
    const outer = new THREE.Shape()
    outer.absarc(0, 0, outerR, 0, Math.PI * 2, false)
    const hole = new THREE.Path()
    hole.absarc(0, 0, innerR, 0, Math.PI * 2, true)
    outer.holes.push(hole)
    const ringGeo = new THREE.ExtrudeGeometry(outer, {
      depth: 4,
      bevelEnabled: false,
      curveSegments: 16,
    })
    const ringMesh = new THREE.Mesh(ringGeo)
    ringMesh.updateMatrixWorld(true)

    const ctx: MagneticSnapContext = {
      movingBox: new THREE.Box3(
        new THREE.Vector3(-outerR, -outerR, 0),
        new THREE.Vector3(outerR, outerR, 4)
      ),
      movingPoints: [],
      movingMeshes: [{ mesh: ringMesh, startWorldMatrix: ringMesh.matrixWorld.clone() }],
      targets: [
        {
          id: "plate",
          box: new THREE.Box3(
            new THREE.Vector3(-30, -30, -10),
            new THREE.Vector3(30, 30, 0)
          ),
          points: [],
          meshes: [{ mesh: plateMesh, startWorldMatrix: plateMesh.matrixWorld.clone() }],
        },
      ],
      excludeIds: new Set(),
    }

    const res = resolveMagneticSnap(ctx, { x: 0, y: 0, z: 0 }, ["x", "y"], 2.0)
    const zGuide = res.guides.find((g) => g.axis === "z" && g.positionMm === 0)
    expect(zGuide).toBeDefined()
    const edges = zGuide!.contactEdges ?? []
    expect(edges.length).toBeGreaterThan(0)

    // Every boundary edge endpoint must sit on either the outer circle (r = 12)
    // or the inner hole circle (r = 6), never inside the ring body (internal chords).
    for (let i = 0; i < edges.length; i += 6) {
      const ra = Math.hypot(edges[i], edges[i + 1])
      const rb = Math.hypot(edges[i + 3], edges[i + 4])
      const rMid = Math.hypot(
        (edges[i] + edges[i + 3]) * 0.5,
        (edges[i + 1] + edges[i + 4]) * 0.5
      )
      const onOuter = Math.abs(ra - outerR) < 0.2 && Math.abs(rb - outerR) < 0.2 && Math.abs(rMid - outerR) < 0.4
      const onInner = Math.abs(ra - innerR) < 0.2 && Math.abs(rb - innerR) < 0.2 && Math.abs(rMid - innerR) < 0.4
      expect(onOuter || onInner).toBe(true)
    }

    plateGeo.dispose()
    ringGeo.dispose()
  })

  it("leaves movingPoints empty for text objects in captureMagneticSnapContext", () => {
    const geom = new THREE.BoxGeometry(20, 10, 4)
    const mesh = new THREE.Mesh(geom)
    mesh.updateMatrixWorld(true)
    const textObj: SceneObject = {
      id: "txt-1",
      name: "Text",
      geometry: geom,
      color: "#38bdf8",
      visible: true,
      pos: { x: 0, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
      scale: { sx: 1, sy: 1, sz: 1 },
      baseDim: { x: 2, y: 1, z: 0.4 },
      isHole: false,
      partCount: 1,
      textData: { ...DEFAULT_TEXT_SHAPE_DATA },
    }
    const objectMap = new Map<string, THREE.Object3D>([[textObj.id, mesh]])
    const meshMap = new Map<string, THREE.Mesh>([[textObj.id, mesh]])

    const ctx = captureMagneticSnapContext([textObj.id], [textObj], objectMap, meshMap)
    expect(ctx).not.toBeNull()
    expect(ctx!.movingBox.isEmpty()).toBe(false)
    expect(ctx!.movingPoints).toEqual([])

    geom.dispose()
  })

  it("applies release hysteresis to prevent jitter on the snap boundary", () => {
    // Target cube X [0, 20], moving cube X [30, 50] -> flush at dx = -10.0
    const ctx = makeBoxContext([30, 0, 0, 50, 20, 20], [
      { id: "a", box: [0, 0, 0, 20, 20, 20] },
    ])
    // Enter default 1.0 mm threshold (error = -0.8 mm)
    const snapped = resolveMagneticSnap(ctx, { x: -9.2, y: 0, z: 0 }, ["x"])
    expect(snapped.snappedAxes.x).toBe(true)
    expect(snapped.deltaMm.x).toBeCloseTo(-10.0, 5)

    // Pull back to 1.2 mm error (within 1.0 + 0.35 hysteresis) -> stays locked
    const held = resolveMagneticSnap(ctx, { x: -8.8, y: 0, z: 0 }, ["x"])
    expect(held.snappedAxes.x).toBe(true)
    expect(held.deltaMm.x).toBeCloseTo(-10.0, 5)

    // Pull further to 1.5 mm error (> 1.35 mm) -> releases cleanly
    const released = resolveMagneticSnap(ctx, { x: -8.5, y: 0, z: 0 }, ["x"])
    expect(released.snappedAxes.x).toBeUndefined()
    expect(released.deltaMm.x).toBeCloseTo(-8.5, 5)
  })

  it("does not face-snap cubes without perpendicular overlap", () => {
    // Target X [0, 20], Y [0, 20]; moving X [20.5, 40.5], Y [25, 45] (0.5 mm gap on X, separated on Y)
    const ctx = makeBoxContext([20.5, 25, 0, 40.5, 45, 20], [
      { id: "a", box: [0, 0, 0, 20, 20, 20] },
    ])
    const res = resolveMagneticSnap(ctx, { x: 0, y: 0, z: 0 }, ["x"])
    expect(res.snappedAxes.x).toBeUndefined()
    expect(res.guides).toHaveLength(0)
  })

  it("reuses cached contact guides for identical quantized snapped deltas", () => {
    const ctx = makeBoxContext([30, 0, 0, 50, 20, 20], [
      { id: "a", box: [0, 0, 0, 20, 20, 20] },
    ])
    const first = resolveMagneticSnap(ctx, { x: -9.4, y: 0, z: 0 }, ["x"])
    const second = resolveMagneticSnap(ctx, { x: -9.3, y: 0, z: 0 }, ["x"])
    expect(first.guides).toHaveLength(1)
    expect(second.guides).toBe(first.guides)
  })

  it("re-aligns a cut half resting flush on top of its mate along X and Y", () => {
    // Bottom half: [-10, -10, 0]..[10, 10, 10]
    // Top half resting flush on Z=10, offset by (+0.8, +0.6) mm
    const ctx = makeBoxContext([-9.2, -9.4, 10, 10.8, 10.6, 20], [
      { id: "bottom", box: [-10, -10, 0, 10, 10, 10] },
    ])
    const res = resolveMagneticSnap(ctx, { x: 0, y: 0, z: 0 }, ["x", "y"])
    expect(res.snappedAxes.x).toBe(true)
    expect(res.snappedAxes.y).toBe(true)
    expect(res.deltaMm.x).toBeCloseTo(-0.8, 5)
    expect(res.deltaMm.y).toBeCloseTo(-0.6, 5)
  })
})
