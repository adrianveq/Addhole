import { beforeAll, describe, expect, it } from "vitest"
import * as path from "node:path"
import * as THREE from "three"
import Module from "manifold-3d"
import { signedVolumeAndCentroid } from "./geometryOps"
import {
  chainToDescriptor,
  extractBevelTopology,
  matchCollinearSegmentDistSq,
  resolveEdgeDescriptor,
  segmentAsChain,
} from "./bevelTopology"
import {
  applyBevelToGeometry,
  buildBevelPreviewGeometries,
  computeFilletSegments,
} from "./bevelGeometry"

let manifoldApi: any = null

function manifoldToGeom(m: any): THREE.BufferGeometry {
  const mesh = m.getMesh()
  const g = new THREE.BufferGeometry()
  g.setAttribute(
    "position",
    new THREE.BufferAttribute(Float32Array.from(mesh.vertProperties), mesh.numProp)
  )
  g.setIndex(new THREE.BufferAttribute(Uint32Array.from(mesh.triVerts), 1))
  const ni = g.toNonIndexed()
  g.dispose()
  ni.computeVertexNormals()
  return ni
}

function makePlateWithHole(): THREE.BufferGeometry {
  const { Manifold } = manifoldApi
  const plate = Manifold.cube([30, 30, 10], true).translate([0, 0, 5])
  const hole = Manifold.cylinder(16, 5, 5, 32, true).translate([0, 0, 5])
  const res = Manifold.difference(plate, hole)
  const g = manifoldToGeom(res)
  plate.delete()
  hole.delete()
  res.delete()
  return g
}

function makeCubeOnPlate(): THREE.BufferGeometry {
  const { Manifold } = manifoldApi
  const plate = Manifold.cube([40, 40, 5], true).translate([0, 0, 2.5])
  const boss = Manifold.cube([16, 16, 15], true).translate([0, 0, 12.5])
  const res = Manifold.union(plate, boss)
  const g = manifoldToGeom(res)
  plate.delete()
  boss.delete()
  res.delete()
  return g
}

function makeCylinderOnPlate(): THREE.BufferGeometry {
  const { Manifold } = manifoldApi
  const plate = Manifold.cube([40, 40, 5], true).translate([0, 0, 2.5])
  const post = Manifold.cylinder(15, 8, 8, 32, true).translate([0, 0, 12.5])
  const res = Manifold.union(plate, post)
  const g = manifoldToGeom(res)
  plate.delete()
  post.delete()
  res.delete()
  return g
}

function geomVolume(geom: THREE.BufferGeometry): number {
  const pos = geom.getAttribute("position") as THREE.BufferAttribute
  return Math.abs(signedVolumeAndCentroid(pos, geom.getIndex()).volume)
}

function makeBoxGeom(w: number, d: number, h: number, zOffset = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, d, h)
  g.translate(0, 0, h / 2 + zOffset)
  return g
}

function makeCylinderGeom(r: number, h: number, segs = 32, zOffset = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r, r, h, segs)
  g.rotateX(Math.PI / 2)
  g.translate(0, 0, h / 2 + zOffset)
  return g
}

describe("bevelTopology & bevelGeometry", () => {
  beforeAll(async () => {
    const wasmPath = path.resolve(process.cwd(), "node_modules/manifold-3d/manifold.wasm")
    const api = await Module({ locateFile: () => wasmPath })
    api.setup()
    manifoldApi = api
  })

  it("extracts 12 convex straight edges on a box and chamfers a single edge accurately", () => {
    const box = makeBoxGeom(20, 20, 20)
    const topo = extractBevelTopology(box)

    expect(topo.tooDense).toBe(false)
    expect(topo.chains).toHaveLength(12)
    expect(topo.chains.every((c) => c.kind === "line" && c.sign === "convex")).toBe(true)

    // Pick one top edge (z = 20)
    const topEdge = topo.chains.find(
      (c) => Math.abs(c.points[0].z - 20) < 0.01 && Math.abs(c.points[1].z - 20) < 0.01
    )!
    expect(topEdge).toBeDefined()

    const desc = chainToDescriptor(topEdge, topo.scale)
    const matched = resolveEdgeDescriptor(topo, desc)
    expect(matched?.target).toBe("chain")

    const s = 2
    const res = applyBevelToGeometry(box, { sx: 1, sy: 1, sz: 1 }, [
      { id: "b1", enabled: true, profile: "chamfer", sizeMm: s, edges: [desc] },
    ], manifoldApi)

    // Exact removed volume for 2mm chamfer along 20mm edge: 0.5 * 2 * 2 * 20 = 40 mm³
    const expectedVol = 20 * 20 * 20 - 0.5 * s * s * 20
    expect(geomVolume(res.geometry)).toBeCloseTo(expectedVol, 0)
    expect(res.appliedChains).toBe(1)
    expect(res.skippedChains).toBe(0)
    box.dispose()
    res.geometry.dispose()
  })

  it("chamfers and fillets a full 4-edge top face loop on a box with mitered corners", () => {
    const box = makeBoxGeom(20, 20, 20)
    const topo = extractBevelTopology(box)
    const topEdge = topo.chains.find(
      (c) => Math.abs(c.points[0].z - 20) < 0.01 && Math.abs(c.points[1].z - 20) < 0.01
    )!
    const loopIds = topo.getFaceLoopChainIds(topEdge.id)
    expect(loopIds).toHaveLength(4)

    const descs = loopIds.map((id) => chainToDescriptor(topo.chainMap.get(id)!, topo.scale))

    const chamferRes = applyBevelToGeometry(box, { sx: 1, sy: 1, sz: 1 }, [
      { id: "c1", enabled: true, profile: "chamfer", sizeMm: 2, edges: descs },
    ], manifoldApi)
    // 4 edges mitered around 20x20 top: top shrinks to 16x16 over height 2
    // Frustum volume = 2/3 * (400 + 256 + 320) = 650.67, bottom 18*400 = 7200 => total 7850.67
    expect(geomVolume(chamferRes.geometry)).toBeCloseTo(7850.67, 0)

    const filletRes = applyBevelToGeometry(box, { sx: 1, sy: 1, sz: 1 }, [
      { id: "f1", enabled: true, profile: "fillet", sizeMm: 2, edges: descs },
    ], manifoldApi)
    // Fillet removes less material than chamfer of the same size
    expect(geomVolume(filletRes.geometry)).toBeGreaterThan(geomVolume(chamferRes.geometry))
    expect(geomVolume(filletRes.geometry)).toBeLessThan(8000)

    box.dispose()
    chamferRes.geometry.dispose()
    filletRes.geometry.dispose()
  })

  it("detects and bevels a full circular cylinder rim (chamfer & fillet)", () => {
    const cyl = makeCylinderGeom(10, 20, 32)
    const topo = extractBevelTopology(cyl)

    // Expect 2 circular rims (top & bottom), no sidewall facets
    const circles = topo.chains.filter((c) => c.kind === "circle")
    expect(circles).toHaveLength(2)
    expect(circles.every((c) => c.closed && c.sign === "convex")).toBe(true)

    const topRim = circles.find((c) => Math.abs(c.points[0].z - 20) < 0.1)!
    const desc = chainToDescriptor(topRim, topo.scale)
    const baseVol = geomVolume(cyl)

    const chamferRes = applyBevelToGeometry(cyl, { sx: 1, sy: 1, sz: 1 }, [
      { id: "c1", enabled: true, profile: "chamfer", sizeMm: 2, edges: [desc] },
    ], manifoldApi)
    expect(geomVolume(chamferRes.geometry)).toBeLessThan(baseVol - 100)
    expect(geomVolume(chamferRes.geometry)).toBeGreaterThan(baseVol - 260)

    const filletRes = applyBevelToGeometry(cyl, { sx: 1, sy: 1, sz: 1 }, [
      { id: "f1", enabled: true, profile: "fillet", sizeMm: 2, edges: [desc] },
    ], manifoldApi)
    expect(geomVolume(filletRes.geometry)).toBeGreaterThan(geomVolume(chamferRes.geometry))
    expect(geomVolume(filletRes.geometry)).toBeLessThan(baseVol - 20)

    cyl.dispose()
    chamferRes.geometry.dispose()
    filletRes.geometry.dispose()
  })

  it("countersinks a circular through-hole rim in a plate", () => {
    const withHole = makePlateWithHole()
    const topo = extractBevelTopology(withHole)

    const holeCircles = topo.chains.filter((c) => c.kind === "circle" && c.sign === "convex")
    expect(holeCircles.length).toBeGreaterThanOrEqual(2)

    const topHole = holeCircles.find((c) => Math.abs(c.points[0].z - 10) < 0.1)!
    expect(topHole).toBeDefined()
    const baseVol = geomVolume(withHole)

    const res = applyBevelToGeometry(withHole, { sx: 1, sy: 1, sz: 1 }, [
      {
        id: "h1",
        enabled: true,
        profile: "chamfer",
        sizeMm: 1.5,
        edges: [chainToDescriptor(topHole, topo.scale)],
      },
    ], manifoldApi)
    expect(geomVolume(res.geometry)).toBeLessThan(baseVol - 20)
    expect(res.appliedChains).toBe(1)

    withHole.dispose()
    res.geometry.dispose()
  })

  it("detects concave union edges on a cube-on-plate and classifies vertical wall-terminated edges", () => {
    const combined = makeCubeOnPlate()
    const topo = extractBevelTopology(combined)

    // 4 horizontal concave edges at z = 5
    const concaveChains = topo.chains.filter((c) => c.sign === "concave")
    expect(concaveChains).toHaveLength(4)

    // 4 vertical convex boss edges from z = 5 to z = 20 should have one "wall" end and one "free" end
    const verticalBossEdges = topo.chains.filter(
      (c) =>
        c.sign === "convex" &&
        c.kind === "line" &&
        Math.abs(Math.abs(c.points[1].z - c.points[0].z) - 15) < 0.1
    )
    expect(verticalBossEdges).toHaveLength(4)
    for (const ve of verticalBossEdges) {
      const ends = [ve.startEndType, ve.endEndType].sort()
      expect(ends).toEqual(["free", "wall"])
    }

    const baseVol = geomVolume(combined)
    const concaveDescs = concaveChains.map((c) => chainToDescriptor(c, topo.scale))
    const vertDescs = verticalBossEdges.map((c) => chainToDescriptor(c, topo.scale))

    // Apply concave union first + convex vertical chamfer second in one pass
    const unionOnly = applyBevelToGeometry(combined, { sx: 1, sy: 1, sz: 1 }, [
      { id: "u1", enabled: true, profile: "chamfer", sizeMm: 2, edges: concaveDescs },
    ], manifoldApi)
    // 4 concave edges of length 16 + 4 mitered outer corners -> adds ~138 mm³
    expect(geomVolume(unionOnly.geometry)).toBeGreaterThan(baseVol + 120)

    const mixed = applyBevelToGeometry(combined, { sx: 1, sy: 1, sz: 1 }, [
      { id: "u1", enabled: true, profile: "chamfer", sizeMm: 2, edges: concaveDescs },
      { id: "s1", enabled: true, profile: "chamfer", sizeMm: 1.5, edges: vertDescs },
    ], manifoldApi)
    expect(mixed.appliedChains).toBeGreaterThanOrEqual(5)
    expect(geomVolume(mixed.geometry)).toBeGreaterThan(baseVol)

    combined.dispose()
    unionOnly.geometry.dispose()
    mixed.geometry.dispose()
  })

  it("detects and reinforces a concave circle where a cylinder stands on a plate", () => {
    const combined = makeCylinderOnPlate()
    const topo = extractBevelTopology(combined)

    const concaveCircle = topo.chains.find((c) => c.sign === "concave" && c.kind === "circle")
    expect(concaveCircle).toBeDefined()

    const baseVol = geomVolume(combined)
    const res = applyBevelToGeometry(combined, { sx: 1, sy: 1, sz: 1 }, [
      {
        id: "uc1",
        enabled: true,
        profile: "fillet",
        sizeMm: 2,
        edges: [chainToDescriptor(concaveCircle!, topo.scale)],
      },
    ], manifoldApi)
    expect(geomVolume(res.geometry)).toBeGreaterThan(baseVol + 30)

    combined.dispose()
    res.geometry.dispose()
  })

  it("clamps oversized bevels on tight circular rims without failing CSG", () => {
    const smallCyl = makeCylinderGeom(2.5, 10, 24)
    const topo = extractBevelTopology(smallCyl)
    const topRim = topo.chains.find(
      (c) => c.kind === "circle" && Math.abs(c.points[0].z - 10) < 0.1
    )!
    expect(topRim).toBeDefined()

    const res = applyBevelToGeometry(smallCyl, { sx: 1, sy: 1, sz: 1 }, [
      {
        id: "tight",
        enabled: true,
        profile: "chamfer",
        sizeMm: 6, // > radius 2.5 mm!
        edges: [chainToDescriptor(topRim, topo.scale)],
      },
    ], manifoldApi)
    expect(res.warnings.length).toBeGreaterThan(0)
    expect(res.warnings[0].appliedMm).toBeLessThan(2.5)
    expect(geomVolume(res.geometry)).toBeGreaterThan(10)

    smallCyl.dispose()
    res.geometry.dispose()
  })

  it("handles non-uniform and negative scales accurately and builds 60 FPS preview ribbons", () => {
    const box = makeBoxGeom(10, 10, 10)
    const scale = { sx: -2, sy: 1, sz: 1 }
    const topo = extractBevelTopology(box, scale)
    const topEdge = topo.chains.find(
      (c) => Math.abs(c.points[0].z - 10) < 0.01 && Math.abs(c.points[1].z - 10) < 0.01
    )!
    const desc = chainToDescriptor(topEdge, topo.scale)

    const preview = buildBevelPreviewGeometries(topo, [
      { id: "p1", enabled: true, profile: "chamfer", sizeMm: 2, edges: [desc] },
    ])
    expect(preview.subtractRibbon.getAttribute("position")?.count).toBeGreaterThan(0)
    expect(preview.subtractOutline.getAttribute("position")?.count).toBeGreaterThan(0)
    expect(preview.unionRibbon.getAttribute("position")).toBeUndefined()

    const res = applyBevelToGeometry(box, scale, [
      { id: "p1", enabled: true, profile: "chamfer", sizeMm: 2, edges: [desc] },
    ], manifoldApi)
    // In unscaled space the box has volume 1000; scaled by 2x along X, edge length is 20 or 10.
    // Volume in unscaled space must strictly shrink and remain positive.
    expect(geomVolume(res.geometry)).toBeLessThan(1000)
    expect(geomVolume(res.geometry)).toBeGreaterThan(900)

    preview.subtractRibbon.dispose()
    preview.unionRibbon.dispose()
    preview.subtractOutline.dispose()
    preview.unionOutline.dispose()
    box.dispose()
    res.geometry.dispose()
  })

  it("blends unequal-size vertical and top chamfers cleanly at a convex 3D corner", () => {
    const box = makeBoxGeom(20, 20, 20)
    const topo = extractBevelTopology(box)
    const topEdges = topo.chains.filter(
      (c) => Math.abs(c.points[0].z - 20) < 0.01 && Math.abs(c.points[1].z - 20) < 0.01
    )
    const vertEdge = topo.chains.find(
      (c) =>
        Math.abs(c.points[0].x - 10) < 0.01 &&
        Math.abs(c.points[0].y + 10) < 0.01 &&
        Math.abs(Math.abs(c.points[1].z - c.points[0].z) - 20) < 0.01
    )!
    expect(topEdges).toHaveLength(4)
    expect(vertEdge).toBeDefined()

    const res = applyBevelToGeometry(
      box,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "top",
          enabled: true,
          profile: "chamfer",
          sizeMm: 4,
          edges: topEdges.map((e) => chainToDescriptor(e, topo.scale)),
        },
        {
          id: "vert",
          enabled: true,
          profile: "chamfer",
          sizeMm: 2,
          edges: [chainToDescriptor(vertEdge, topo.scale)],
        },
      ],
      manifoldApi
    )
    expect(res.appliedChains).toBe(5)
    expect(geomVolume(res.geometry)).toBeGreaterThan(7300)
    expect(geomVolume(res.geometry)).toBeLessThan(7440)
    box.dispose()
    res.geometry.dispose()
  })

  it("chamfers all 4 edges of a square pocket loop with clean mitered corners", () => {
    const { Manifold } = manifoldApi
    const outer = Manifold.cube([20, 20, 20], true)
    const inner = Manifold.cube([10, 10, 10], true).translate([0, 5, 0])
    const baseManifold = Manifold.difference(outer, inner)
    const pocketBox = manifoldToGeom(baseManifold)
    baseManifold.delete()
    outer.delete()
    inner.delete()

    const topo = extractBevelTopology(pocketBox, { sx: 1, sy: 1, sz: 1 })
    const pocketTopEdges = topo.chains.filter(
      (c) =>
        c.sign === "convex" &&
        c.points.every(
          (p) =>
            Math.abs(p.y - 10) < 0.05 &&
            Math.abs(p.x) < 5.5 &&
            Math.abs(p.z) < 5.5
        )
    )
    expect(pocketTopEdges.length).toBe(4)

    const res = applyBevelToGeometry(
      pocketBox,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "pocket",
          enabled: true,
          profile: "chamfer",
          sizeMm: 2,
          edges: pocketTopEdges.map((e) => chainToDescriptor(e, topo.scale)),
        },
      ],
      manifoldApi
    )
    // Base volume 7000 minus exact mitered bevel (4 * 20 + 4 * 8/3 = 90.67) = 6909.33
    expect(geomVolume(res.geometry)).toBeCloseTo(6909.33, 0)
    pocketBox.dispose()
    res.geometry.dispose()
  })

  it("allows chamfer larger than vertical fillet radius without clamping (stacked & baked)", () => {
    const box = new THREE.BoxGeometry(20, 20, 20).toNonIndexed()
    const topo = extractBevelTopology(box, { sx: 1, sy: 1, sz: 1 })

    const vertEdge = topo.chains.find(
      (c) =>
        Math.abs(c.points[0].x - 10) < 0.05 &&
        Math.abs(c.points[0].z - 10) < 0.05 &&
        Math.abs(c.points[0].y - c.points[1].y) > 15
    )!
    const topEdges = topo.chains.filter(
      (c) =>
        Math.abs(c.points[0].y - 10) < 0.05 &&
        Math.abs(c.points[1].y - 10) < 0.05 &&
        (Math.abs(c.points[0].x - 10) < 0.05 || Math.abs(c.points[0].z - 10) < 0.05) &&
        (Math.abs(c.points[1].x - 10) < 0.05 || Math.abs(c.points[1].z - 10) < 0.05)
    )
    expect(vertEdge).toBeDefined()
    expect(topEdges.length).toBe(2)

    // 1. Stacked: Fillet 3.30 mm first, Chamfer 5.30 mm second
    const stackedRes = applyBevelToGeometry(
      box,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "f1",
          enabled: true,
          profile: "fillet",
          sizeMm: 3.3,
          edges: [chainToDescriptor(vertEdge, topo.scale)],
        },
        {
          id: "c1",
          enabled: true,
          profile: "chamfer",
          sizeMm: 5.3,
          edges: topEdges.map((e) => chainToDescriptor(e, topo.scale)),
        },
      ],
      manifoldApi
    )
    expect(stackedRes.warnings.length).toBe(0)
    expect(stackedRes.appliedChains).toBe(2)

    // 2. Baked: Fillet 3.30 mm baked, then Chamfer 4.05 mm on the resulting rounded top chain
    const filletOnly = applyBevelToGeometry(
      box,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "f1",
          enabled: true,
          profile: "fillet",
          sizeMm: 3.3,
          edges: [chainToDescriptor(vertEdge, topo.scale)],
        },
      ],
      manifoldApi
    )
    const bakedTopo = extractBevelTopology(filletOnly.geometry, { sx: 1, sy: 1, sz: 1 })
    const roundedTopChain = bakedTopo.chains.find(
      (c) =>
        c.points.length >= 6 &&
        c.points.every((p) => Math.abs(p.y - 10) < 0.05)
    )!
    expect(roundedTopChain).toBeDefined()
    expect(roundedTopChain.maxSafeSizeMm).toBe(Infinity)

    const bakedChamferRes = applyBevelToGeometry(
      filletOnly.geometry,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "c2",
          enabled: true,
          profile: "chamfer",
          sizeMm: 4.05,
          edges: [chainToDescriptor(roundedTopChain, bakedTopo.scale)],
        },
      ],
      manifoldApi
    )
    expect(bakedChamferRes.warnings.length).toBe(0)
    expect(bakedChamferRes.appliedChains).toBe(1)
    // A 4.05 mm chamfer on the rounded top chain should remove significantly more volume than a clamped 2.97 mm one
    const baseFilletVol = geomVolume(filletOnly.geometry)
    expect(baseFilletVol - geomVolume(bakedChamferRes.geometry)).toBeGreaterThan(250)

    box.dispose()
    stackedRes.geometry.dispose()
    filletOnly.geometry.dispose()
    bakedChamferRes.geometry.dispose()
  })

  it("clips oversized concave fillet on a step flush with the top of the taller block (CSG + preview)", () => {
    const { Manifold } = manifoldApi
    // Tall block: x in [0, 15], y in [-10, 10], z in [0, 15]
    const tall = Manifold.cube([15, 20, 15], true).translate([7.5, 0, 7.5])
    // Lower step: x in [-15, 0], y in [-10, 10], z in [0, 10] (wall height = 5 mm above step)
    const low = Manifold.cube([15, 20, 10], true).translate([-7.5, 0, 5])
    const combinedManifold = Manifold.union(tall, low)
    const stepGeom = manifoldToGeom(combinedManifold)
    tall.delete()
    low.delete()
    combinedManifold.delete()

    const topo = extractBevelTopology(stepGeom, { sx: 1, sy: 1, sz: 1 })
    const concaveEdge = topo.chains.find(
      (c) => c.sign === "concave" && Math.abs(c.points[0].x) < 0.05 && Math.abs(c.points[0].z - 10) < 0.05
    )!
    expect(concaveEdge).toBeDefined()
    expect(concaveEdge.concaveClipPlanes?.length).toBeGreaterThanOrEqual(1)

    const desc = chainToDescriptor(concaveEdge, topo.scale)
    const baseVol = geomVolume(stepGeom)

    // Request fillet size 10 mm on a 5 mm wall!
    const preview = buildBevelPreviewGeometries(topo, [
      { id: "cf1", enabled: true, profile: "fillet", sizeMm: 10, edges: [desc] },
    ])
    preview.unionRibbon.computeBoundingBox()
    expect(preview.unionRibbon.boundingBox!.max.z).toBeLessThanOrEqual(15.05)

    const res = applyBevelToGeometry(
      stepGeom,
      { sx: 1, sy: 1, sz: 1 },
      [{ id: "cf1", enabled: true, profile: "fillet", sizeMm: 10, edges: [desc] }],
      manifoldApi
    )
    res.geometry.computeBoundingBox()
    expect(res.appliedChains).toBe(1)
    expect(res.geometry.boundingBox!.max.z).toBeCloseTo(15, 2)
    expect(geomVolume(res.geometry)).toBeGreaterThan(baseVol + 20)

    preview.subtractRibbon.dispose()
    preview.unionRibbon.dispose()
    preview.subtractOutline.dispose()
    preview.unionOutline.dispose()
    stepGeom.dispose()
    res.geometry.dispose()
  })

  it("clips oversized concave chamfer on a step flush with the lower shelf edge too", () => {
    const { Manifold } = manifoldApi
    // Tall block: x in [0, 15], y in [-10, 10], z in [0, 15]
    const tall = Manifold.cube([15, 20, 15], true).translate([7.5, 0, 7.5])
    // Narrow lower shelf: x in [-6, 0], y in [-10, 10], z in [0, 10] (width = 6 mm, wall height = 5 mm)
    const low = Manifold.cube([6, 20, 10], true).translate([-3, 0, 5])
    const combinedManifold = Manifold.union(tall, low)
    const stepGeom = manifoldToGeom(combinedManifold)
    tall.delete()
    low.delete()
    combinedManifold.delete()

    const topo = extractBevelTopology(stepGeom, { sx: 1, sy: 1, sz: 1 })
    const concaveEdge = topo.chains.find(
      (c) => c.sign === "concave" && Math.abs(c.points[0].x) < 0.05 && Math.abs(c.points[0].z - 10) < 0.05
    )!
    expect(concaveEdge).toBeDefined()

    const desc = chainToDescriptor(concaveEdge, topo.scale)
    const baseVol = geomVolume(stepGeom)

    // Request chamfer size 12 mm (> both 5 mm wall height and 6 mm shelf width)
    const res = applyBevelToGeometry(
      stepGeom,
      { sx: 1, sy: 1, sz: 1 },
      [{ id: "cc1", enabled: true, profile: "chamfer", sizeMm: 12, edges: [desc] }],
      manifoldApi
    )
    res.geometry.computeBoundingBox()
    expect(res.appliedChains).toBe(1)
    expect(res.geometry.boundingBox!.max.z).toBeCloseTo(15, 2)
    expect(res.geometry.boundingBox!.min.x).toBeCloseTo(-6, 2)
    expect(geomVolume(res.geometry)).toBeGreaterThan(baseVol + 50)

    stepGeom.dispose()
    res.geometry.dispose()
  })

  it("does not wrap a lone straight chamfer down an unselected fillet from an earlier stage", () => {
    const box = makeBoxGeom(20, 20, 20)
    const topo = extractBevelTopology(box, { sx: 1, sy: 1, sz: 1 })
    // Front top edge (y = 10, z = 20) gets a 6 mm fillet
    const frontTopEdge = topo.chains.find(
      (c) =>
        Math.abs(c.points[0].y - 10) < 0.05 &&
        Math.abs(c.points[1].y - 10) < 0.05 &&
        Math.abs(c.points[0].z - 20) < 0.05 &&
        Math.abs(c.points[1].z - 20) < 0.05
    )!
    // Left top edge (x = -10, z = 20) gets a 10 mm chamfer (larger than fillet!)
    const leftTopEdge = topo.chains.find(
      (c) =>
        Math.abs(c.points[0].x + 10) < 0.05 &&
        Math.abs(c.points[1].x + 10) < 0.05 &&
        Math.abs(c.points[0].z - 20) < 0.05 &&
        Math.abs(c.points[1].z - 20) < 0.05
    )!
    expect(frontTopEdge).toBeDefined()
    expect(leftTopEdge).toBeDefined()

    const fEntry = {
      id: "f1",
      enabled: true,
      profile: "fillet" as const,
      sizeMm: 6,
      edges: [chainToDescriptor(frontTopEdge, topo.scale)],
    }
    const cEntry = {
      id: "c1",
      enabled: true,
      profile: "chamfer" as const,
      sizeMm: 10,
      edges: [chainToDescriptor(leftTopEdge, topo.scale)],
    }

    const chamferFirst = applyBevelToGeometry(box, { sx: 1, sy: 1, sz: 1 }, [cEntry, fEntry], manifoldApi)
    const filletFirst = applyBevelToGeometry(box, { sx: 1, sy: 1, sz: 1 }, [fEntry, cEntry], manifoldApi)

    expect(filletFirst.appliedChains).toBe(2)
    // Without wrapping down the front fillet, the volumes of both orders should be very close
    // (previously fillet-first carved a huge phantom diagonal wedge out of the front face!)
    const volDiff = Math.abs(geomVolume(chamferFirst.geometry) - geomVolume(filletFirst.geometry))
    expect(volDiff).toBeLessThan(120)

    box.dispose()
    chamferFirst.geometry.dispose()
    filletFirst.geometry.dispose()
  })

  it("allows intentional oversized free-edge chamfer on a cube without clamping or trimming", () => {
    const box = makeBoxGeom(20, 20, 20)
    const topo = extractBevelTopology(box, { sx: 1, sy: 1, sz: 1 })
    const topLeftEdge = topo.chains.find(
      (c) =>
        Math.abs(c.points[0].x + 10) < 0.05 &&
        Math.abs(c.points[1].x + 10) < 0.05 &&
        Math.abs(c.points[0].z - 20) < 0.05 &&
        Math.abs(c.points[1].z - 20) < 0.05
    )!
    expect(topLeftEdge).toBeDefined()

    const res = applyBevelToGeometry(
      box,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "big",
          enabled: true,
          profile: "chamfer",
          sizeMm: 25.6,
          edges: [chainToDescriptor(topLeftEdge, topo.scale)],
        },
      ],
      manifoldApi
    )
    expect(res.warnings).toHaveLength(0)
    expect(res.appliedChains).toBe(1)
    // Exact remaining wedge: right triangle legs 14.4 x 14.4 extruded 20 mm = 2073.6 mm³
    expect(geomVolume(res.geometry)).toBeCloseTo(2073.6, 0)

    box.dispose()
    res.geometry.dispose()
  })

  it("stops convex bevels cleanly at flat and chamfered slot jaws without overshoot notches", () => {
    const { Manifold } = manifoldApi
    const buildDiffBounds = (baseGeom: THREE.BufferGeometry, resGeom: THREE.BufferGeometry) => {
      const toM = (g: THREE.BufferGeometry) => {
        const pos = g.getAttribute("position") as THREE.BufferAttribute
        const count = pos.count
        const vp = Float32Array.from(pos.array as ArrayLike<number>)
        const tv = new Uint32Array(count)
        for (let i = 0; i < count; i++) tv[i] = i
        const mesh = new manifoldApi.Mesh({ numProp: 3, vertProperties: vp, triVerts: tv })
        mesh.merge()
        return new Manifold(mesh)
      }
      const mBase = toM(baseGeom)
      const mRes = toM(resGeom)
      const mDiff = Manifold.difference(mBase, mRes)
      const diffGeom = manifoldToGeom(mDiff)
      diffGeom.computeBoundingBox()
      const bb = diffGeom.boundingBox!.clone()
      diffGeom.dispose()
      mBase.delete()
      mRes.delete()
      mDiff.delete()
      return bb
    }

    // 1. Flat-jaw C-slot
    const block = Manifold.cube([30, 30, 20], true)
    const slot = Manifold.cube([16, 10, 22], true).translate([-8, 0, 0])
    const flatSlottedM = Manifold.difference(block, slot)
    const flatSlotted = manifoldToGeom(flatSlottedM)
    block.delete()
    slot.delete()
    flatSlottedM.delete()

    const flatTopo = extractBevelTopology(flatSlotted, { sx: 1, sy: 1, sz: 1 })
    const flatEdge = flatTopo.chains.find(
      (c) =>
        c.sign === "convex" &&
        c.points.length === 2 &&
        Math.abs(c.points[0].x) < 0.05 &&
        Math.abs(c.points[1].x) < 0.05 &&
        Math.abs(c.points[0].z - 10) < 0.05 &&
        Math.abs(c.points[1].z - 10) < 0.05 &&
        Math.abs(Math.abs(c.points[1].y - c.points[0].y) - 10) < 0.05
    )!
    expect(flatEdge).toBeDefined()
    expect(flatEdge.startEndType).toBe("wall")
    expect(flatEdge.endEndType).toBe("wall")
    expect(flatEdge.startWallProfile).toBeUndefined()
    expect(flatEdge.endWallProfile).toBeUndefined()

    const flatChamfer = applyBevelToGeometry(
      flatSlotted,
      { sx: 1, sy: 1, sz: 1 },
      [{ id: "fc", enabled: true, profile: "chamfer", sizeMm: 1, edges: [chainToDescriptor(flatEdge, flatTopo.scale)] }],
      manifoldApi
    )
    // Exact removed volume for 1 mm chamfer over 10 mm flat-jaw slot = 0.5 * 1 * 1 * 10 = 5 mm³
    expect(geomVolume(flatChamfer.geometry)).toBeCloseTo(15000 - 5, 0)
    const fcDiff = buildDiffBounds(flatSlotted, flatChamfer.geometry)
    expect(fcDiff.min.y).toBeGreaterThanOrEqual(-5.05)
    expect(fcDiff.max.y).toBeLessThanOrEqual(5.05)

    const flatFillet = applyBevelToGeometry(
      flatSlotted,
      { sx: 1, sy: 1, sz: 1 },
      [{ id: "ff", enabled: true, profile: "fillet", sizeMm: 12, edges: [chainToDescriptor(flatEdge, flatTopo.scale)] }],
      manifoldApi
    )
    const ffDiff = buildDiffBounds(flatSlotted, flatFillet.geometry)
    expect(ffDiff.min.y).toBeGreaterThanOrEqual(-5.05)
    expect(ffDiff.max.y).toBeLessThanOrEqual(5.05)

    // 2. Chamfered-jaw C-slot (approximating user's screenshots)
    const jawEdges = flatTopo.chains.filter(
      (c) =>
        c.sign === "convex" &&
        c.points.length === 2 &&
        Math.abs(c.points[0].z - 10) < 0.05 &&
        Math.abs(c.points[1].z - 10) < 0.05 &&
        Math.abs(c.points[0].y - c.points[1].y) < 0.05 &&
        Math.abs(Math.abs(c.points[0].y) - 5) < 0.05
    )
    expect(jawEdges.length).toBe(2)
    const chamferedJawRes = applyBevelToGeometry(
      flatSlotted,
      { sx: 1, sy: 1, sz: 1 },
      [{ id: "jaws", enabled: true, profile: "chamfer", sizeMm: 3, edges: jawEdges.map((e) => chainToDescriptor(e, flatTopo.scale)) }],
      manifoldApi
    )
    const jawTopo = extractBevelTopology(chamferedJawRes.geometry, { sx: 1, sy: 1, sz: 1 })
    const jawVertEdge = jawTopo.chains.find(
      (c) =>
        c.sign === "convex" &&
        c.points.length === 2 &&
        Math.abs(c.points[0].x) < 0.05 &&
        Math.abs(c.points[1].x) < 0.05 &&
        Math.abs(c.points[0].z - 10) < 0.05 &&
        Math.abs(c.points[1].z - 10) < 0.05
    )!
    expect(jawVertEdge).toBeDefined()
    expect(jawVertEdge.startEndType).toBe("wall")
    expect(jawVertEdge.endEndType).toBe("wall")

    const jawFillet = applyBevelToGeometry(
      chamferedJawRes.geometry,
      { sx: 1, sy: 1, sz: 1 },
      [{ id: "jf", enabled: true, profile: "fillet", sizeMm: 12, edges: [chainToDescriptor(jawVertEdge, jawTopo.scale)] }],
      manifoldApi
    )
    const edgeMinY = Math.min(jawVertEdge.points[0].y, jawVertEdge.points[1].y)
    const edgeMaxY = Math.max(jawVertEdge.points[0].y, jawVertEdge.points[1].y)
    const jfDiff = buildDiffBounds(chamferedJawRes.geometry, jawFillet.geometry)
    expect(jfDiff.min.y).toBeGreaterThanOrEqual(edgeMinY - 0.05)
    expect(jfDiff.max.y).toBeLessThanOrEqual(edgeMaxY + 0.05)

    flatSlotted.dispose()
    flatChamfer.geometry.dispose()
    flatFillet.geometry.dispose()
    chamferedJawRes.geometry.dispose()
    jawFillet.geometry.dispose()
  })

  it("prevents oversized convex bevels from undercutting a rising concave wall", () => {
    const { Manifold } = manifoldApi
    const tall = Manifold.cube([15, 20, 15], true).translate([7.5, 0, 7.5])
    const low = Manifold.cube([6, 20, 10], true).translate([-3, 0, 5])
    const combined = Manifold.union(tall, low)
    const stepGeom = manifoldToGeom(combined)
    tall.delete()
    low.delete()
    combined.delete()

    const topo = extractBevelTopology(stepGeom, { sx: 1, sy: 1, sz: 1 })
    const outerEdge = topo.chains.find(
      (c) =>
        c.sign === "convex" &&
        c.points.every((p) => Math.abs(p.x + 6) < 0.05 && Math.abs(p.z - 10) < 0.05)
    )!
    expect(outerEdge).toBeDefined()
    expect(outerEdge.lateralClipPlanes?.length).toBeGreaterThanOrEqual(1)

    const chamferRes = applyBevelToGeometry(
      stepGeom,
      { sx: 1, sy: 1, sz: 1 },
      [{ id: "wc", enabled: true, profile: "chamfer", sizeMm: 10, edges: [chainToDescriptor(outerEdge, topo.scale)] }],
      manifoldApi
    )
    // Base 5700 - trimmed shelf trapezoid (0.5*(10+4)*6*20 = 840) = 4860 mm³ (no undercut into x > 0!)
    expect(geomVolume(chamferRes.geometry)).toBeCloseTo(4860, 0)

    const filletRes = applyBevelToGeometry(
      stepGeom,
      { sx: 1, sy: 1, sz: 1 },
      [{ id: "wf", enabled: true, profile: "fillet", sizeMm: 10, edges: [chainToDescriptor(outerEdge, topo.scale)] }],
      manifoldApi
    )
    const toM = (g: THREE.BufferGeometry) => {
      const pos = g.getAttribute("position") as THREE.BufferAttribute
      const count = pos.count
      const vp = Float32Array.from(pos.array as ArrayLike<number>)
      const tv = new Uint32Array(count)
      for (let i = 0; i < count; i++) tv[i] = i
      const mesh = new manifoldApi.Mesh({ numProp: 3, vertProperties: vp, triVerts: tv })
      mesh.merge()
      return new Manifold(mesh)
    }
    const mBase = toM(stepGeom)
    const mFillet = toM(filletRes.geometry)
    const mDiff = Manifold.difference(mBase, mFillet)
    const diffGeom = manifoldToGeom(mDiff)
    diffGeom.computeBoundingBox()
    expect(diffGeom.boundingBox!.max.x).toBeLessThanOrEqual(0.05)

    diffGeom.dispose()
    mBase.delete()
    mFillet.delete()
    mDiff.delete()
    stepGeom.dispose()
    chamferRes.geometry.dispose()
    filletRes.geometry.dispose()
  })

  it("marks interior vertices of a single segment from a multi-segment curve as wall endpoints", () => {
    const cyl = makeCylinderGeom(10, 20, 32)
    const topo = extractBevelTopology(cyl, { sx: 1, sy: 1, sz: 1 })
    const rimCircle = topo.chains.find((c) => c.kind === "circle")!
    expect(rimCircle).toBeDefined()
    const seg = topo.segmentMap.get(rimCircle.segmentIds[5])!
    expect(seg).toBeDefined()

    const wrapped = segmentAsChain(seg, topo)
    expect(wrapped.startEndType).toBe("wall")
    expect(wrapped.endEndType).toBe("wall")
    cyl.dispose()
  })

  it("preserves both lateral clip planes when stitching concave L-corner edges", () => {
    const { Manifold } = manifoldApi
    const tallCorner = Manifold.cube([15, 15, 15], true).translate([7.5, 7.5, 7.5])
    const baseShelf = Manifold.cube([20, 20, 10], true).translate([5, 5, 5])
    const combined = Manifold.union(tallCorner, baseShelf)
    const geom = manifoldToGeom(combined)
    tallCorner.delete()
    baseShelf.delete()
    combined.delete()

    const topo = extractBevelTopology(geom, { sx: 1, sy: 1, sz: 1 })
    const concaveEdges = topo.chains.filter((c) => c.sign === "concave")
    expect(concaveEdges).toHaveLength(2)

    const chamferRes = applyBevelToGeometry(
      geom,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "lc",
          enabled: true,
          profile: "chamfer",
          sizeMm: 12,
          edges: concaveEdges.map((c) => chainToDescriptor(c, topo.scale)),
        },
      ],
      manifoldApi
    )
    chamferRes.geometry.computeBoundingBox()
    expect(chamferRes.geometry.boundingBox!.min.x).toBeGreaterThanOrEqual(-5.05)
    expect(chamferRes.geometry.boundingBox!.min.y).toBeGreaterThanOrEqual(-5.05)
    expect(chamferRes.geometry.boundingBox!.max.z).toBeLessThanOrEqual(15.05)
    expect(geomVolume(chamferRes.geometry)).toBeGreaterThan(geomVolume(geom) + 100)

    const filletRes = applyBevelToGeometry(
      geom,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "lf",
          enabled: true,
          profile: "fillet",
          sizeMm: 12,
          edges: concaveEdges.map((c) => chainToDescriptor(c, topo.scale)),
        },
      ],
      manifoldApi
    )
    filletRes.geometry.computeBoundingBox()
    expect(filletRes.geometry.boundingBox!.min.x).toBeGreaterThanOrEqual(-5.05)
    expect(filletRes.geometry.boundingBox!.min.y).toBeGreaterThanOrEqual(-5.05)
    expect(filletRes.geometry.boundingBox!.max.z).toBeLessThanOrEqual(15.05)
    expect(geomVolume(filletRes.geometry)).toBeGreaterThan(geomVolume(geom) + 50)

    geom.dispose()
    chamferRes.geometry.dispose()
    filletRes.geometry.dispose()
  })

  it("disambiguates opposite edges on a thin plate (< 0.25 mm) using saved face normals", () => {
    const plate = makeBoxGeom(20, 20, 0.2, 0)
    const topo = extractBevelTopology(plate, { sx: 1, sy: 1, sz: 1 })
    const topEdge = topo.chains.find(
      (c) =>
        Math.abs(c.points[0].y - 10) < 0.01 &&
        Math.abs(c.points[1].y - 10) < 0.01 &&
        Math.abs(c.points[0].z - 0.2) < 0.01
    )!
    const bottomEdge = topo.chains.find(
      (c) =>
        Math.abs(c.points[0].y - 10) < 0.01 &&
        Math.abs(c.points[1].y - 10) < 0.01 &&
        Math.abs(c.points[0].z) < 0.01
    )!
    expect(topEdge).toBeDefined()
    expect(bottomEdge).toBeDefined()

    const topDesc = chainToDescriptor(topEdge, topo.scale)
    const bottomDesc = chainToDescriptor(bottomEdge, topo.scale)
    const resolvedTop = resolveEdgeDescriptor(topo, topDesc)
    const resolvedBottom = resolveEdgeDescriptor(topo, bottomDesc)
    expect(resolvedTop?.target).toBe("chain")
    expect(resolvedBottom?.target).toBe("chain")
    if (resolvedTop?.target === "chain") {
      expect(resolvedTop.chain.points[0].z).toBeCloseTo(0.2, 3)
    }
    if (resolvedBottom?.target === "chain") {
      expect(resolvedBottom.chain.points[0].z).toBeCloseTo(0.0, 3)
    }
    plate.dispose()
  })

  it("keeps a convex chamfer meeting a stage-1 fillet rectangular without endpoint/slanted clip planes", () => {
    const { Manifold } = manifoldApi
    // U-shaped block matching the screenshot: two protruding wings flanking a recessed center
    const full = Manifold.cube([40, 20, 20], true).translate([0, 0, 10])
    const recess = Manifold.cube([16, 10, 22], true).translate([0, -5, 10])
    const uBlockM = Manifold.difference(full, recess)
    const uBlock = manifoldToGeom(uBlockM)
    full.delete()
    recess.delete()
    uBlockM.delete()

    const topo = extractBevelTopology(uBlock, { sx: 1, sy: 1, sz: 1 })
    // Stage 1: fillet the top and bottom front convex edges of the recessed center wall (y = 0)
    const centerEdges = topo.chains.filter(
      (c) =>
        c.sign === "convex" &&
        Math.abs(c.points[0].y) < 0.05 &&
        Math.abs(c.points[1].y) < 0.05 &&
        (Math.abs(c.points[0].z - 20) < 0.05 || Math.abs(c.points[0].z) < 0.05) &&
        Math.abs(Math.abs(c.points[1].x - c.points[0].x) - 16) < 0.1
    )
    expect(centerEdges).toHaveLength(2)

    // Stage 2: chamfer the inner top edge of the left protruding wing (x = -8, y in [-10, 0], z = 20)
    const wingTopEdge = topo.chains.find(
      (c) =>
        c.sign === "convex" &&
        Math.abs(c.points[0].x + 8) < 0.05 &&
        Math.abs(c.points[1].x + 8) < 0.05 &&
        Math.abs(c.points[0].z - 20) < 0.05 &&
        Math.abs(c.points[1].z - 20) < 0.05
    )!
    expect(wingTopEdge).toBeDefined()
    expect(wingTopEdge.startClipPlanes).toBeUndefined()
    expect(wingTopEdge.endClipPlanes).toBeUndefined()

    const stage1 = applyBevelToGeometry(
      uBlock,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "f1",
          enabled: true,
          profile: "fillet",
          sizeMm: 3.25,
          edges: centerEdges.map((e) => chainToDescriptor(e, topo.scale)),
        },
      ],
      manifoldApi
    )
    const stage1Topo = extractBevelTopology(stage1.geometry, { sx: 1, sy: 1, sz: 1 })
    const stage2Wing = stage1Topo.chains.find(
      (c) =>
        c.sign === "convex" &&
        Math.abs(c.points[0].x + 8) < 0.05 &&
        Math.abs(c.points[1].x + 8) < 0.05 &&
        Math.abs(c.points[0].z - 20) < 0.05 &&
        Math.abs(c.points[1].z - 20) < 0.05
    )!
    expect(stage2Wing).toBeDefined()
    expect(stage2Wing.startClipPlanes).toBeUndefined()
    expect(stage2Wing.endClipPlanes).toBeUndefined()
    expect(stage2Wing.lateralClipPlanes).toBeUndefined()
    expect(stage2Wing.startWallProfile).toBeUndefined()
    expect(stage2Wing.endWallProfile).toBeDefined()
    expect(stage2Wing.endWallProfile!.points2D.length).toBeGreaterThanOrEqual(4)

    const guardPreview = buildBevelPreviewGeometries(stage1Topo, [
      {
        id: "c1",
        enabled: true,
        profile: "chamfer",
        sizeMm: 3.6,
        edges: [chainToDescriptor(stage2Wing, stage1Topo.scale)],
      },
    ])
    expect(guardPreview.subtractRibbon.getAttribute("position")?.count).toBeGreaterThan(0)
    guardPreview.subtractRibbon.dispose()
    guardPreview.unionRibbon.dispose()
    guardPreview.subtractOutline.dispose()
    guardPreview.unionOutline.dispose()

    const both = applyBevelToGeometry(
      uBlock,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "f1",
          enabled: true,
          profile: "fillet",
          sizeMm: 3.25,
          edges: centerEdges.map((e) => chainToDescriptor(e, topo.scale)),
        },
        {
          id: "c1",
          enabled: true,
          profile: "chamfer",
          sizeMm: 3.6,
          edges: [chainToDescriptor(wingTopEdge, topo.scale)],
        },
      ],
      manifoldApi
    )
    // Stage 1 keeps full 3.25 mm constant-radius fillet against flat wing walls (stage2Wing length = 13.25).
    // Stage 2 chamfer is trimmed flush against the curved fillet guard (< 85.86 flat cap, > 64.8 truncated).
    const removed = geomVolume(stage1.geometry) - geomVolume(both.geometry)
    expect(stage2Wing.totalLengthMm).toBeCloseTo(13.25, 2)
    expect(removed).toBeGreaterThan(64.8)
    expect(removed).toBeLessThan(85.86)

    uBlock.dispose()
    stage1.geometry.dispose()
    both.geometry.dispose()
  })

  it("trims a convex chamfer and fillet flush against both convex barrel and concave cylinder end walls", () => {
    const { Manifold } = manifoldApi
    const toM = (g: THREE.BufferGeometry) => {
      const pos = g.getAttribute("position") as THREE.BufferAttribute
      const vp = Float32Array.from(pos.array as ArrayLike<number>)
      const tv = new Uint32Array(pos.count)
      for (let i = 0; i < pos.count; i++) tv[i] = i
      const mesh = new manifoldApi.Mesh({ numProp: 3, vertProperties: vp, triVerts: tv })
      mesh.merge()
      return new Manifold(mesh)
    }

    // 1. Convex barrel bowing forward toward -Y (matches user's red drawing!)
    const blockA = Manifold.cube([40, 20, 20], true).translate([0, 0, 10])
    const recessA = Manifold.cube([16, 10, 22], true).translate([0, -5, 10])
    const withRecessA = Manifold.difference(blockA, recessA)
    const barrelRaw = Manifold.cylinder(16, 18, 18, 48, true)
      .rotate([0, 90, 0])
      .translate([0, 15, 10])
    const barrelClip = Manifold.cube([16, 30, 20], true).translate([0, -5, 10])
    const barrel = Manifold.intersection(barrelRaw, barrelClip)
    const barrelModelM = Manifold.union(withRecessA, barrel)
    const barrelModel = manifoldToGeom(barrelModelM)
    blockA.delete()
    recessA.delete()
    withRecessA.delete()
    barrelRaw.delete()
    barrelClip.delete()
    barrel.delete()
    barrelModelM.delete()

    const barrelTopo = extractBevelTopology(barrelModel, { sx: 1, sy: 1, sz: 1 })
    const barrelWingEdge = barrelTopo.chains.find(
      (c) =>
        c.sign === "convex" &&
        c.points.length === 2 &&
        Math.abs(c.points[0].x + 8) < 0.05 &&
        Math.abs(c.points[1].x + 8) < 0.05 &&
        Math.abs(c.points[0].z - 20) < 0.05 &&
        Math.abs(c.points[1].z - 20) < 0.05
    )!
    expect(barrelWingEdge).toBeDefined()
    expect(barrelWingEdge.endEndType).toBe("wall")
    expect(barrelWingEdge.endWallProfile).toBeDefined()
    expect(barrelWingEdge.endWallProfile!.points2D.length).toBeGreaterThanOrEqual(4)
    expect(barrelWingEdge.endWallProfile!.points2D.some(([x2]) => x2 < -0.1)).toBe(true)

    const bL = barrelWingEdge.totalLengthMm
    const bCornerY = Math.max(barrelWingEdge.points[0].y, barrelWingEdge.points[1].y)
    const sizeMm = 4.05
    const bChamfer = applyBevelToGeometry(
      barrelModel,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "bc",
          enabled: true,
          profile: "chamfer",
          sizeMm,
          edges: [chainToDescriptor(barrelWingEdge, barrelTopo.scale)],
        },
      ],
      manifoldApi
    )
    expect(bChamfer.appliedChains).toBe(1)
    expect(bChamfer.skippedChains).toBe(0)
    const flatCapVol = bL * 0.5 * sizeMm * sizeMm
    const bRemoved = geomVolume(barrelModel) - geomVolume(bChamfer.geometry)
    expect(bRemoved).toBeLessThan(flatCapVol)
    expect(bRemoved).toBeGreaterThan(flatCapVol * 0.5)

    const mBarrelBase = toM(barrelModel)
    const mBarrelRes = toM(bChamfer.geometry)
    const mBarrelDiff = Manifold.difference(mBarrelBase, mBarrelRes)
    const bDiffGeom = manifoldToGeom(mBarrelDiff)
    bDiffGeom.computeBoundingBox()
    expect(bDiffGeom.boundingBox!.max.y).toBeLessThanOrEqual(bCornerY + 0.05)

    // Verify clean full-depth 90° corner on the top face (z ≈ 20) reaching x ≈ -8 - sizeMm at y ≈ cornerY
    const dPos = bDiffGeom.getAttribute("position") as THREE.BufferAttribute
    let hitFullCorner = false
    for (let i = 0; i < dPos.count; i++) {
      if (
        dPos.getZ(i) > 19.9 &&
        dPos.getX(i) < -8 - sizeMm + 0.1 &&
        dPos.getY(i) > bCornerY - 0.15
      ) {
        hitFullCorner = true
        break
      }
    }
    expect(hitFullCorner).toBe(true)

    const bFillet = applyBevelToGeometry(
      barrelModel,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "bf",
          enabled: true,
          profile: "fillet",
          sizeMm,
          edges: [chainToDescriptor(barrelWingEdge, barrelTopo.scale)],
        },
      ],
      manifoldApi
    )
    expect(bFillet.appliedChains).toBe(1)
    expect(bFillet.skippedChains).toBe(0)

    bDiffGeom.dispose()
    mBarrelBase.delete()
    mBarrelRes.delete()
    mBarrelDiff.delete()
    barrelModel.dispose()
    bChamfer.geometry.dispose()
    bFillet.geometry.dispose()

    // 2. Concave cylindrical recess curving backward toward +Y
    const blockB = Manifold.cube([40, 20, 20], true).translate([0, 0, 10])
    const cylB = Manifold.cylinder(16, 18, 18, 48, true)
      .rotate([0, 90, 0])
      .translate([0, -15, 10])
    const cutoutB = Manifold.intersection(blockB, cylB)
    const concaveModelM = Manifold.difference(blockB, cutoutB)
    const concaveModel = manifoldToGeom(concaveModelM)
    blockB.delete()
    cylB.delete()
    cutoutB.delete()
    concaveModelM.delete()

    const cTopo = extractBevelTopology(concaveModel, { sx: 1, sy: 1, sz: 1 })
    const cWingEdge = cTopo.chains.find(
      (c) =>
        c.sign === "convex" &&
        c.points.length === 2 &&
        Math.abs(c.points[0].x + 8) < 0.05 &&
        Math.abs(c.points[1].x + 8) < 0.05 &&
        Math.abs(c.points[0].z - 20) < 0.05 &&
        Math.abs(c.points[1].z - 20) < 0.05
    )!
    expect(cWingEdge).toBeDefined()
    expect(cWingEdge.endEndType).toBe("wall")
    expect(cWingEdge.endWallProfile).toBeDefined()
    expect(cWingEdge.endWallProfile!.points2D.some(([x2]) => x2 > 0.1)).toBe(true)

    const cCornerY = Math.max(cWingEdge.points[0].y, cWingEdge.points[1].y)
    let maxRecede = 0
    for (const [x2, y2] of cWingEdge.endWallProfile!.points2D) {
      if (y2 <= sizeMm + 1.5 && x2 > maxRecede) maxRecede = x2
    }

    const cChamfer = applyBevelToGeometry(
      concaveModel,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "cc",
          enabled: true,
          profile: "chamfer",
          sizeMm,
          edges: [chainToDescriptor(cWingEdge, cTopo.scale)],
        },
      ],
      manifoldApi
    )
    expect(cChamfer.appliedChains).toBe(1)
    expect(cChamfer.skippedChains).toBe(0)

    const cFillet = applyBevelToGeometry(
      concaveModel,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "cf",
          enabled: true,
          profile: "fillet",
          sizeMm,
          edges: [chainToDescriptor(cWingEdge, cTopo.scale)],
        },
      ],
      manifoldApi
    )
    expect(cFillet.appliedChains).toBe(1)
    expect(cFillet.skippedChains).toBe(0)

    const mCBase = toM(concaveModel)
    const mCRes = toM(cChamfer.geometry)
    const mCDiff = Manifold.difference(mCBase, mCRes)
    const cDiffGeom = manifoldToGeom(mCDiff)
    cDiffGeom.computeBoundingBox()
    expect(cDiffGeom.boundingBox!.max.y).toBeGreaterThan(cCornerY + 0.5)
    expect(cDiffGeom.boundingBox!.max.y).toBeLessThanOrEqual(cCornerY + maxRecede + 0.05)

    cDiffGeom.dispose()
    mCBase.delete()
    mCRes.delete()
    mCDiff.delete()
    concaveModel.dispose()
    cChamfer.geometry.dispose()
    cFillet.geometry.dispose()
  })

  it("scales fillet subdivisions adaptively by arc spacing and caps dense curves", () => {
    const box = makeBoxGeom(30, 30, 30)
    const boxTopo = extractBevelTopology(box, { sx: 1, sy: 1, sz: 1 })
    const topEdge = boxTopo.chains.find(
      (c) => Math.abs(c.points[0].z - 30) < 0.05 && Math.abs(c.points[1].z - 30) < 0.05
    )!
    expect(topEdge).toBeDefined()

    expect(computeFilletSegments(topEdge, 1, 1)).toBe(5)
    expect(computeFilletSegments(topEdge, 5, 1)).toBe(6)
    expect(computeFilletSegments(topEdge, 12, 1)).toBe(14)
    expect(computeFilletSegments(topEdge, 5, 1, 8)).toBe(8)

    const cyl = makeCylinderGeom(15, 20, 32)
    const cylTopo = extractBevelTopology(cyl, { sx: 1, sy: 1, sz: 1 })
    const rim = cylTopo.chains.find((c) => c.kind === "circle")!
    expect(rim).toBeDefined()
    expect(computeFilletSegments(rim, 10, rim.segNormalsL.length)).toBe(12)

    const desc = chainToDescriptor(topEdge, boxTopo.scale)
    const smallRes = applyBevelToGeometry(
      box,
      { sx: 1, sy: 1, sz: 1 },
      [{ id: "s1", enabled: true, profile: "fillet", sizeMm: 1, edges: [desc] }],
      manifoldApi
    )
    const largeRes = applyBevelToGeometry(
      box,
      { sx: 1, sy: 1, sz: 1 },
      [{ id: "l1", enabled: true, profile: "fillet", sizeMm: 10, edges: [desc] }],
      manifoldApi
    )
    const smallTris = smallRes.geometry.getAttribute("position").count / 3
    const largeTris = largeRes.geometry.getAttribute("position").count / 3
    expect(largeTris).toBeGreaterThan(smallTris)

    // Baked 1 mm fillet should have no phantom longitudinal sharp edges along the arc
    const bakedTopo = extractBevelTopology(smallRes.geometry, { sx: 1, sy: 1, sz: 1 })
    const longitudinal = bakedTopo.segments.filter(
      (s) =>
        s.lengthMm > 25 &&
        Math.abs(s.dir.dot(topEdge.points[1].clone().sub(topEdge.points[0]).normalize())) > 0.99
    )
    expect(longitudinal).toHaveLength(3) // 3 untouched parallel box edges, 0 phantom fillet edges

    box.dispose()
    cyl.dispose()
    smallRes.geometry.dispose()
    largeRes.geometry.dispose()
  })

  it("matches collinear sub-segments, extended super-segments, and partial overlaps", () => {
    const v = (x: number, y = 0, z = 0) => new THREE.Vector3(x, y, z)

    // Shortened sub-segment ([1, 3] vs [0, 10])
    expect(matchCollinearSegmentDistSq(v(1), v(3), v(0), v(10))).toBeCloseTo(0, 8)
    // Extended super-segment ([0, 10.45] vs [0, 3.5])
    expect(matchCollinearSegmentDistSq(v(0), v(10.45), v(0), v(3.5))).toBeCloseTo(0, 8)
    // Reversed orientation extended super-segment
    expect(matchCollinearSegmentDistSq(v(10.45), v(0), v(0), v(3.5))).toBeCloseTo(0, 8)
    // Partially overlapping shifted segment ([1.5, 10.45] vs [0, 3.5])
    expect(matchCollinearSegmentDistSq(v(1.5), v(10.45), v(0), v(3.5))).toBeCloseTo(0, 8)

    // Disjoint collinear segment ([5, 10] vs [0, 3.5])
    expect(matchCollinearSegmentDistSq(v(5), v(10), v(0), v(3.5))).toBeNull()
    // Vertex-touching collinear segment ([3.5, 10] vs [0, 3.5])
    expect(matchCollinearSegmentDistSq(v(3.5), v(10), v(0), v(3.5))).toBeNull()
    // Parallel segment offset by 0.3 mm (> 0.15 mm default)
    expect(matchCollinearSegmentDistSq(v(0, 0.3), v(10.45, 0.3), v(0), v(3.5))).toBeNull()
  })

  it("applies a stage-2 chamfer to a short edge extended by a stage-1 fillet on a recessed bay", () => {
    const { Manifold } = manifoldApi
    const block = Manifold.cube([40, 20, 25], false)
    const recess = Manifold.cube([20, 22, 4.5], false).translate([10, -1, -1])
    const bodyM = Manifold.difference(block, recess)
    const body = manifoldToGeom(bodyM)
    block.delete()
    recess.delete()
    bodyM.delete()

    const topo = extractBevelTopology(body, { sx: 1, sy: 1, sz: 1 })
    const centerTopEdge = topo.chains.find(
      (c) =>
        c.sign === "convex" &&
        c.points.length === 2 &&
        Math.abs(c.points[0].y - 20) < 0.05 &&
        Math.abs(c.points[1].y - 20) < 0.05 &&
        Math.abs(c.points[0].z - 3.5) < 0.05 &&
        Math.abs(c.points[1].z - 3.5) < 0.05 &&
        Math.abs(Math.abs(c.points[1].x - c.points[0].x) - 20) < 0.1
    )!
    const wingTopEdge = topo.chains.find(
      (c) =>
        c.sign === "convex" &&
        c.points.length === 2 &&
        Math.abs(c.points[0].x - 10) < 0.05 &&
        Math.abs(c.points[1].x - 10) < 0.05 &&
        Math.abs(c.points[0].y - 20) < 0.05 &&
        Math.abs(c.points[1].y - 20) < 0.05 &&
        Math.abs(Math.abs(c.points[1].z - c.points[0].z) - 3.5) < 0.1
    )!
    expect(centerTopEdge).toBeDefined()
    expect(wingTopEdge).toBeDefined()

    const entry0 = {
      id: "e0",
      enabled: true,
      profile: "chamfer" as const,
      sizeMm: 0,
      edges: [chainToDescriptor(wingTopEdge, topo.scale)],
    }
    const entry1 = {
      id: "e1",
      enabled: true,
      profile: "fillet" as const,
      sizeMm: 6.95,
      edges: [chainToDescriptor(centerTopEdge, topo.scale)],
    }
    const entry2 = {
      id: "e2",
      enabled: true,
      profile: "chamfer" as const,
      sizeMm: 2.1,
      edges: [chainToDescriptor(wingTopEdge, topo.scale)],
    }

    const baseline = applyBevelToGeometry(
      body,
      { sx: 1, sy: 1, sz: 1 },
      [entry0, entry1],
      manifoldApi
    )
    const withStage2 = applyBevelToGeometry(
      body,
      { sx: 1, sy: 1, sz: 1 },
      [entry0, entry1, entry2],
      manifoldApi
    )

    expect(withStage2.appliedChains).toBe(2)
    expect(withStage2.skippedChains).toBe(0)
    expect(geomVolume(baseline.geometry) - geomVolume(withStage2.geometry)).toBeGreaterThan(10)

    body.dispose()
    baseline.geometry.dispose()
    withStage2.geometry.dispose()
  })

  it("extends and trims a concave fillet flush against a 45° sloped free outer face", () => {
    const { Manifold } = manifoldApi
    const invSqrt2 = 1 / Math.SQRT2
    const base = Manifold.cube([26, 20, 5], false).translate([-6, 0, 0])
    const wall = Manifold.cube([26, 10, 13], false).translate([-6, 10, 5])
    const lBlock = Manifold.union(base, wall)
    const slopedM = lBlock.trimByPlane([invSqrt2, 0, invSqrt2], 5 * invSqrt2)
    const sloped = manifoldToGeom(slopedM)
    base.delete()
    wall.delete()
    lBlock.delete()

    const topo = extractBevelTopology(sloped, { sx: 1, sy: 1, sz: 1 })
    const concaveEdge = topo.chains.find(
      (c) =>
        c.sign === "concave" &&
        c.points.length === 2 &&
        Math.abs(c.points[0].y - 10) < 0.05 &&
        Math.abs(c.points[1].y - 10) < 0.05 &&
        Math.abs(c.points[0].z - 5) < 0.05 &&
        Math.abs(c.points[1].z - 5) < 0.05
    )!
    expect(concaveEdge).toBeDefined()

    const res = applyBevelToGeometry(
      sloped,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "cf-slope",
          enabled: true,
          profile: "fillet",
          sizeMm: 3,
          edges: [chainToDescriptor(concaveEdge, topo.scale)],
        },
      ],
      manifoldApi
    )
    expect(res.appliedChains).toBe(1)
    expect(res.skippedChains).toBe(0)
    expect(geomVolume(res.geometry)).toBeGreaterThan(geomVolume(sloped) + 30)

    const toM = (g: THREE.BufferGeometry) => {
      const pos = g.getAttribute("position") as THREE.BufferAttribute
      const vp = Float32Array.from(pos.array as ArrayLike<number>)
      const tv = new Uint32Array(pos.count)
      for (let i = 0; i < pos.count; i++) tv[i] = i
      const mesh = new manifoldApi.Mesh({ numProp: 3, vertProperties: vp, triVerts: tv })
      mesh.merge()
      return new Manifold(mesh)
    }
    const resM = toM(res.geometry)
    const addedM = Manifold.difference(resM, slopedM)
    const addedGeom = manifoldToGeom(addedM)
    addedGeom.computeBoundingBox()
    // Should extend onto the overhanging sloped face (x < -2.5 at z ≈ 8)
    expect(addedGeom.boundingBox!.min.x).toBeLessThan(-2.5)
    // And stay strictly inside the 45° outer plane: x + z >= 5 (-0.05 tol)
    const pos = addedGeom.getAttribute("position") as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getX(i) + pos.getZ(i)).toBeGreaterThanOrEqual(4.95)
    }

    addedGeom.dispose()
    addedM.delete()
    resM.delete()
    slopedM.delete()
    sloped.dispose()
    res.geometry.dispose()
  })

  it("disambiguates concentric closed loops with identical centroids (pipe inner vs outer rim)", () => {
    const { Manifold } = manifoldApi
    const outer = Manifold.cylinder(20, 15, 15, 32, true).translate([0, 0, 10])
    const inner = Manifold.cylinder(24, 8, 8, 32, true).translate([0, 0, 10])
    const pipeM = Manifold.difference(outer, inner)
    const pipe = manifoldToGeom(pipeM)
    outer.delete()
    inner.delete()
    pipeM.delete()

    const topo = extractBevelTopology(pipe)
    const topClosed = topo.chains.filter(
      (c) =>
        c.closed &&
        c.sign === "convex" &&
        c.points.every((p) => Math.abs(p.z - 20) < 0.05)
    )
    expect(topClosed).toHaveLength(2)

    const radiusOf = (ch: (typeof topClosed)[number]) =>
      Math.hypot(ch.points[0].x, ch.points[0].y)
    const [innerLoop, outerLoop] = [...topClosed].sort(
      (a, b) => radiusOf(a) - radiusOf(b)
    )
    expect(radiusOf(innerLoop)).toBeCloseTo(8, 1)
    expect(radiusOf(outerLoop)).toBeCloseTo(15, 1)

    const resolvedInner = resolveEdgeDescriptor(
      topo,
      chainToDescriptor(innerLoop, topo.scale)
    )
    const resolvedOuter = resolveEdgeDescriptor(
      topo,
      chainToDescriptor(outerLoop, topo.scale)
    )
    expect(resolvedInner?.target).toBe("chain")
    expect(resolvedOuter?.target).toBe("chain")
    if (resolvedInner?.target === "chain") {
      expect(resolvedInner.chain.id).toBe(innerLoop.id)
    }
    if (resolvedOuter?.target === "chain") {
      expect(resolvedOuter.chain.id).toBe(outerLoop.id)
    }

    const baseVol = geomVolume(pipe)
    const chamfered = applyBevelToGeometry(
      pipe,
      { sx: 1, sy: 1, sz: 1 },
      [
        {
          id: "inner_c",
          enabled: true,
          profile: "chamfer",
          sizeMm: 1.5,
          edges: [chainToDescriptor(innerLoop, topo.scale)],
        },
      ],
      manifoldApi
    )
    expect(chamfered.appliedChains).toBe(1)
    // Inner rim (r=8) chamfer volume ≈ π*(9.5^2 - 8^2)*1.5/2 ≈ 61.85 mm^3 (vs outer ≈ 102 mm^3)
    const delta = baseVol - geomVolume(chamfered.geometry)
    expect(delta).toBeGreaterThan(45)
    expect(delta).toBeLessThan(80)

    chamfered.geometry.dispose()
    pipe.dispose()
  })

  it("handles NaN vertex coordinates safely in extractBevelTopology", () => {
    const box = makeBoxGeom(10, 10, 10)
    const pos = box.getAttribute("position") as THREE.BufferAttribute
    pos.setXYZ(0, NaN, NaN, NaN)
    pos.needsUpdate = true

    expect(() => extractBevelTopology(box)).not.toThrow()
    box.dispose()
  })
})
