import { beforeAll, describe, expect, it } from "vitest"
import * as path from "node:path"
import * as THREE from "three"
import Module from "manifold-3d"
import { signedVolumeAndCentroid } from "./geometryOps"
import {
  chainToDescriptor,
  extractBevelTopology,
  resolveEdgeDescriptor,
} from "./bevelTopology"
import {
  applyBevelToGeometry,
  buildBevelPreviewGeometries,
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
})
