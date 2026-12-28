import { describe, expect, it } from "vitest"
import * as THREE from "three"
import {
  collectDraggedFamilyIds,
  getAllowedWorldAxes,
  MagneticSnapContext,
  resolveMagneticSnap,
} from "./magneticSnap"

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

  it("snaps coplanar walls on Y while placing flush on X", () => {
    const ctx = makeBoxContext([30, 1.2, 0, 50, 21.2, 20], [
      { id: "a", box: [0, 0, 0, 20, 20, 20] },
    ])
    const res = resolveMagneticSnap(ctx, { x: -9.2, y: 0.1, z: 0 }, ["x", "y"], 2.0)
    expect(res.snappedAxes.x).toBe(true)
    expect(res.deltaMm.x).toBeCloseTo(-10.0, 5)
    expect(res.snappedAxes.y).toBe(true)
    expect(res.deltaMm.y).toBeCloseTo(-1.2, 5)
    expect(res.guides).toHaveLength(2)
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

  it("prefers center alignment when faces are far away", () => {
    const ctx = makeBoxContext([0, 30, 0, 10, 40, 10], [
      { id: "wide", box: [-10, 0, 0, 20, 20, 10] }, // center X = 5
    ])
    // moving center X = 5, shift by +0.8 -> 5.8 (0.8 mm from 5)
    const res = resolveMagneticSnap(ctx, { x: 0.8, y: 0, z: 0 }, ["x"], 2.0)
    expect(res.snappedAxes.x).toBe(true)
    expect(res.deltaMm.x).toBeCloseTo(0, 5)
    expect(res.guides[0].kind).toBe("center")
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

  it("does not emit contact planes for non-touching edge alignment", () => {
    // Two cubes separated in Y, only X min edges aligned
    const ctx = makeBoxContext([0.8, 40, 0, 20.8, 60, 20], [
      { id: "a", box: [0, 0, 0, 20, 20, 20] },
    ])
    const res = resolveMagneticSnap(ctx, { x: 0, y: 0, z: 0 }, ["x", "y"], 2.0)
    expect(res.snappedAxes.x).toBe(true)
    expect(res.guides[0].kind).toBe("edge")
    expect(res.guides[0].contactRect).toBeUndefined()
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
})
