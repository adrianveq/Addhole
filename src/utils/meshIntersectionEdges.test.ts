import * as THREE from "three"
import { describe, expect, it } from "vitest"
import { extractPartIntersectionSegments } from "./meshIntersectionEdges"

describe("extractPartIntersectionSegments", () => {
  it("extracts horizontal seam segments where a box is sunk into a plate", () => {
    // plate: 40 x 20 x 3 mm, top face at z = 3
    const plate = new THREE.BoxGeometry(40, 20, 3)
    plate.translate(0, 0, 1.5)

    // letter stem: 4 x 10 x 4 mm, sunk 1 mm into plate -> z in [2, 6]
    const stem = new THREE.BoxGeometry(4, 10, 4)
    stem.translate(0, 0, 4)

    const segs = extractPartIntersectionSegments([plate, stem])
    expect(segs.length).toBeGreaterThan(0)
    expect(segs.length % 6).toBe(0)

    // Every emitted vertex should lie on the intersection plane z = 3
    let totalLen = 0
    for (let i = 0; i < segs.length; i += 6) {
      expect(segs[i + 2]).toBeCloseTo(3, 3)
      expect(segs[i + 5]).toBeCloseTo(3, 3)
      totalLen += Math.hypot(
        segs[i + 3] - segs[i],
        segs[i + 4] - segs[i + 1],
        segs[i + 5] - segs[i + 2]
      )
    }

    // Perimeter of 4 x 10 rectangle is 28 mm
    expect(totalLen).toBeCloseTo(28, 2)
  })

  it("returns empty array for single or non-overlapping geometries", () => {
    const a = new THREE.BoxGeometry(10, 10, 10)
    expect(extractPartIntersectionSegments([a]).length).toBe(0)

    const b = new THREE.BoxGeometry(10, 10, 10)
    b.translate(20, 0, 0)
    expect(extractPartIntersectionSegments([a, b]).length).toBe(0)
  })
})
