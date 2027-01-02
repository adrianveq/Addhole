import * as THREE from "three"
import { describe, expect, it } from "vitest"
import { createPrimitiveGeometry } from "./primitives"
import { EdgeBevelPrimitiveKind, PrimitiveKind } from "../types/editor"

function analyzeTopology(geom: THREE.BufferGeometry) {
  const pos = geom.getAttribute("position")
  const idx = geom.getIndex()
  const triCount = idx ? idx.count / 3 : pos.count / 3
  const edgeCounts = new Map<string, number>()
  const edgeDirs = new Map<string, number>()
  let degenerateTriangles = 0
  let signedVolume = 0

  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const cross = new THREE.Vector3()

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2

    a.fromBufferAttribute(pos, i0)
    b.fromBufferAttribute(pos, i1)
    c.fromBufferAttribute(pos, i2)
    e1.subVectors(b, a)
    e2.subVectors(c, a)
    cross.crossVectors(e1, e2)
    if (cross.length() < 1e-8) {
      degenerateTriangles++
    }
    signedVolume += a.dot(e1.copy(b).cross(c)) / 6

    const pairs: [number, number][] = [
      [i0, i1],
      [i1, i2],
      [i2, i0],
    ]
    for (const [p, q] of pairs) {
      const key = p < q ? `${p}:${q}` : `${q}:${p}`
      edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1)
      edgeDirs.set(key, (edgeDirs.get(key) ?? 0) + (p < q ? 1 : -1))
    }
  }

  let boundaryEdges = 0
  let nonManifoldEdges = 0
  let inconsistentWindingEdges = 0
  for (const [key, count] of edgeCounts) {
    if (count === 1) boundaryEdges++
    else if (count > 2) nonManifoldEdges++
    else if (edgeDirs.get(key) !== 0) inconsistentWindingEdges++
  }

  return {
    degenerateTriangles,
    boundaryEdges,
    nonManifoldEdges,
    inconsistentWindingEdges,
    signedVolume,
  }
}

describe("createPrimitiveGeometry manifoldness", () => {
  const plainKinds: PrimitiveKind[] = [
    "box",
    "roundedBox",
    "cylinder",
    "sphere",
    "hemisphere",
    "cone",
    "pyramid",
    "prism",
    "torus",
    "pipe",
    "arch",
    "wedge",
  ]

  for (const kind of plainKinds) {
    it(`${kind} (default) is closed, manifold, and has no degenerate triangles`, () => {
      const geom = createPrimitiveGeometry(kind)
      const stats = analyzeTopology(geom)
      geom.dispose()
      expect(stats.degenerateTriangles).toBe(0)
      expect(stats.boundaryEdges).toBe(0)
      expect(stats.nonManifoldEdges).toBe(0)
      expect(stats.inconsistentWindingEdges).toBe(0)
      expect(stats.signedVolume).toBeGreaterThan(0)
    })
  }

  const bevelKinds: EdgeBevelPrimitiveKind[] = [
    "box",
    "cylinder",
    "cone",
    "pyramid",
    "prism",
    "arch",
    "wedge",
  ]

  for (const kind of bevelKinds) {
    for (const mode of ["chamfer", "fillet"] as const) {
      for (const sizeMm of [0, 0.05, 2.5]) {
        it(`${kind} (${mode}, size=${sizeMm}) is closed, manifold, and has no degenerate triangles`, () => {
          const geom = createPrimitiveGeometry(kind, {
            dimMm: { x: 20, y: 20, z: 20 },
            sizeMm,
            mode,
          })
          const stats = analyzeTopology(geom)
          geom.dispose()
          expect(stats.degenerateTriangles).toBe(0)
          expect(stats.boundaryEdges).toBe(0)
          expect(stats.nonManifoldEdges).toBe(0)
          expect(stats.inconsistentWindingEdges).toBe(0)
          expect(stats.signedVolume).toBeGreaterThan(0)
        })
      }
    }
  }

  const paramCases: Array<{
    name: string
    kind: PrimitiveKind
    opts: Parameters<typeof createPrimitiveGeometry>[1]
  }> = [
    { name: "cylinder 3 sides", kind: "cylinder", opts: { primitiveParams: { sides: 3 } } },
    { name: "cylinder 64 sides fillet", kind: "cylinder", opts: { sizeMm: 2, mode: "fillet", primitiveParams: { sides: 64 } } },
    { name: "cone frustum 50% (12 sides)", kind: "cone", opts: { primitiveParams: { sides: 12, topRatio: 0.5 } } },
    { name: "cone frustum 100% chamfer", kind: "cone", opts: { sizeMm: 1.5, mode: "chamfer", primitiveParams: { sides: 24, topRatio: 1 } } },
    { name: "pyramid 3 sides sharp", kind: "pyramid", opts: { primitiveParams: { sides: 3, topRatio: 0 } } },
    { name: "pyramid 6 sides frustum fillet", kind: "pyramid", opts: { sizeMm: 1.5, mode: "fillet", primitiveParams: { sides: 6, topRatio: 0.4 } } },
    { name: "prism 32 walls", kind: "prism", opts: { prismWalls: 32 } },
    { name: "sphere 6 segments", kind: "sphere", opts: { primitiveParams: { segments: 6 } } },
    { name: "sphere 48 segments", kind: "sphere", opts: { primitiveParams: { segments: 48 } } },
    { name: "hemisphere 6 segments", kind: "hemisphere", opts: { primitiveParams: { segments: 6 } } },
    { name: "hemisphere 48 segments", kind: "hemisphere", opts: { primitiveParams: { segments: 48 } } },
    { name: "torus 6x4", kind: "torus", opts: { primitiveParams: { sides: 6, tubeSegments: 4 } } },
    { name: "torus 48x24", kind: "torus", opts: { primitiveParams: { sides: 48, tubeSegments: 24 } } },
    { name: "pipe 3 sides", kind: "pipe", opts: { primitiveParams: { sides: 3 } } },
    { name: "pipe 64 sides", kind: "pipe", opts: { primitiveParams: { sides: 64 } } },
    { name: "arch narrow 20% 4 segs", kind: "arch", opts: { primitiveParams: { segments: 4, archRatio: 0.2 } } },
    { name: "arch wide 85% chamfer", kind: "arch", opts: { sizeMm: 1.5, mode: "chamfer", primitiveParams: { segments: 32, archRatio: 0.85 } } },
    { name: "box fillet", kind: "box", opts: { sizeMm: 2, mode: "fillet" } },
  ]

  for (const tc of paramCases) {
    it(`parametric ${tc.name} is closed, manifold, and has no degenerate triangles`, () => {
      const geom = createPrimitiveGeometry(tc.kind, tc.opts)
      const stats = analyzeTopology(geom)
      geom.dispose()
      expect(stats.degenerateTriangles).toBe(0)
      expect(stats.boundaryEdges).toBe(0)
      expect(stats.nonManifoldEdges).toBe(0)
      expect(stats.inconsistentWindingEdges).toBe(0)
      expect(stats.signedVolume).toBeGreaterThan(0)
    })
  }

  function maxRadialXY(geom: THREE.BufferGeometry): number {
    const pos = geom.getAttribute("position")
    // Measure from the unique XY vertex mean (since normalizeBottomCenter shifts
    // odd-sided polygons like triangles off the circumcenter).
    const seen = new Set<string>()
    let cx = 0
    let cy = 0
    let count = 0
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const y = pos.getY(i)
      const key = `${Math.round(x * 1e4)}:${Math.round(y * 1e4)}`
      if (seen.has(key)) continue
      seen.add(key)
      cx += x
      cy += y
      count++
    }
    cx /= count
    cy /= count
    let maxR = 0
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(pos.getX(i) - cx, pos.getY(i) - cy)
      if (r > maxR) maxR = r
    }
    return maxR
  }

  function heightZ(geom: THREE.BufferGeometry): number {
    geom.computeBoundingBox()
    const bb = geom.boundingBox!
    return bb.max.z - bb.min.z
  }

  it("keeps outer radius and height stable when sweeping sides/segments/ratios on all primitives", () => {
    const dimMm = { x: 20, y: 20, z: 20 }

    // Cylinder, cone, pyramid, prism: circumradius and height stay constant
    for (const kind of ["cylinder", "cone", "prism"] as const) {
      for (const count of [3, 6, 12, 36, 64]) {
        const opts =
          kind === "prism"
            ? { dimMm, prismWalls: Math.min(32, count) }
            : { dimMm, primitiveParams: { sides: count, topRatio: kind === "cone" ? 0.5 : 0 } }
        const g = createPrimitiveGeometry(kind, opts)
        expect(maxRadialXY(g)).toBeCloseTo(10, 3)
        expect(heightZ(g)).toBeCloseTo(20, 3)
        g.dispose()
      }
    }

    for (const sides of [3, 4, 8, 24]) {
      const g = createPrimitiveGeometry("pyramid", {
        dimMm: { x: 24, y: 24, z: 20 },
        primitiveParams: { sides, topRatio: 0.4 },
      })
      expect(maxRadialXY(g)).toBeCloseTo(12, 3)
      expect(heightZ(g)).toBeCloseTo(20, 3)
      g.dispose()
    }

    // Sphere & hemisphere: radius and height stay constant
    for (const segments of [6, 12, 32, 48]) {
      const gs = createPrimitiveGeometry("sphere", { primitiveParams: { segments } })
      expect(maxRadialXY(gs)).toBeCloseTo(10, 3)
      expect(heightZ(gs)).toBeCloseTo(20, 3)
      gs.dispose()

      const gh = createPrimitiveGeometry("hemisphere", { primitiveParams: { segments } })
      expect(maxRadialXY(gh)).toBeCloseTo(10, 3)
      expect(heightZ(gh)).toBeCloseTo(10, 3)
      gh.dispose()
    }

    // Pipe & torus: outer radius stays constant
    for (const sides of [3, 12, 48, 64]) {
      const gp = createPrimitiveGeometry("pipe", { primitiveParams: { sides } })
      expect(maxRadialXY(gp)).toBeCloseTo(10, 3)
      expect(heightZ(gp)).toBeCloseTo(5, 3)
      gp.dispose()
    }
    for (const [sides, tubeSegments] of [[6, 4], [18, 12], [48, 24]] as const) {
      const gt = createPrimitiveGeometry("torus", { primitiveParams: { sides, tubeSegments } })
      expect(maxRadialXY(gt)).toBeCloseTo(10, 3)
      expect(heightZ(gt)).toBeCloseTo(5, 3)
      gt.dispose()
    }

    // Arch: bounding box stays constant across segments and opening ratio
    for (const [segments, archRatio] of [[4, 0.2], [24, 0.52], [36, 0.85]] as const) {
      const ga = createPrimitiveGeometry("arch", {
        dimMm: { x: 20, y: 16, z: 12 },
        primitiveParams: { segments, archRatio },
      })
      ga.computeBoundingBox()
      const bb = ga.boundingBox!
      expect(bb.max.x - bb.min.x).toBeCloseTo(20, 3)
      expect(bb.max.y - bb.min.y).toBeCloseTo(16, 3)
      expect(bb.max.z - bb.min.z).toBeCloseTo(12, 3)
      ga.dispose()
    }

    // Box fillet: bounding box stays constant
    const gb = createPrimitiveGeometry("box", {
      dimMm,
      sizeMm: 2,
      mode: "fillet",
    })
    gb.computeBoundingBox()
    const bb = gb.boundingBox!
    expect(bb.max.x - bb.min.x).toBeCloseTo(20, 3)
    expect(bb.max.y - bb.min.y).toBeCloseTo(20, 3)
    expect(bb.max.z - bb.min.z).toBeCloseTo(20, 3)
    gb.dispose()
  })
})
