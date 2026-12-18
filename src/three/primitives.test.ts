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
      it(`${kind} (${mode}) is closed, manifold, and has no degenerate triangles`, () => {
        const geom = createPrimitiveGeometry(kind, {
          dimMm: { x: 20, y: 20, z: 20 },
          sizeMm: 2.5,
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
})
