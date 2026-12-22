import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { buildPlaneOffsetInset } from "./hollowInset"

function makeArchBlockGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.lineTo(10, 0)
  shape.absarc(40, 0, 30, Math.PI, Math.PI / 2, true)
  shape.lineTo(40, 40)
  shape.lineTo(0, 40)
  shape.closePath()
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 20,
    bevelEnabled: false,
    curveSegments: 16,
  })
  geo.computeBoundingBox()
  return geo
}

describe("buildPlaneOffsetInset", () => {
  it("produces exact uniform inset on a box", () => {
    const box = new THREE.BoxGeometry(20, 20, 20)
    const res = buildPlaneOffsetInset(box, -2)

    expect(res.flippedTriangles).toBe(0)
    expect(res.collapsedTriangles).toBe(0)
    expect(res.maxPlaneError).toBeLessThan(1e-3)

    const bb = res.geometry.boundingBox!
    expect(bb.max.x - bb.min.x).toBeCloseTo(16, 4)
    expect(bb.max.y - bb.min.y).toBeCloseTo(16, 4)
    expect(bb.max.z - bb.min.z).toBeCloseTo(16, 4)

    box.dispose()
    res.geometry.dispose()
  })

  it("produces uniform plane offset on a cylinder", () => {
    const segments = 32
    const radius = 10
    const offset = 2
    const cyl = new THREE.CylinderGeometry(radius, radius, 30, segments)
    const res = buildPlaneOffsetInset(cyl, -offset)

    expect(res.flippedTriangles).toBe(0)
    expect(res.collapsedTriangles).toBe(0)
    expect(res.maxPlaneError).toBeLessThan(1e-2)

    // For a regular n-gon, offsetting every side face inward by `offset`
    // yields vertex radius = R - offset / cos(pi / n).
    const expectedDiameter = 2 * (radius - offset / Math.cos(Math.PI / segments))
    const bb = res.geometry.boundingBox!
    expect(bb.max.x - bb.min.x).toBeCloseTo(expectedDiameter, 3)
    expect(bb.max.y - bb.min.y).toBeCloseTo(26, 3)
    expect(bb.max.z - bb.min.z).toBeCloseTo(expectedDiameter, 3)

    cyl.dispose()
    res.geometry.dispose()
  })

  it("computes uniform plane offsets on arch block and detects cap fan flips", () => {
    const archBlock = makeArchBlockGeometry()

    // Small offset: fits without flipping any cap fan triangles
    const small = buildPlaneOffsetInset(archBlock, -0.5)
    expect(small.maxPlaneError).toBeLessThan(0.05)
    const smallBb = small.geometry.boundingBox!
    expect(smallBb.min.x).toBeCloseTo(0.5, 2)
    expect(smallBb.max.x).toBeCloseTo(39.5, 2)
    expect(smallBb.min.y).toBeCloseTo(0.5, 2)
    expect(smallBb.max.y).toBeCloseTo(39.5, 2)
    expect(smallBb.min.z).toBeCloseTo(0.5, 2)
    expect(smallBb.max.z).toBeCloseTo(19.5, 2)
    small.geometry.dispose()

    // Larger offset: boundary vertices still sit on exact offset planes,
    // and flipped skinny fan triangles on the flat cap are caught so hollowOps
    // falls back to SDF instead of emitting a folded shell.
    const larger = buildPlaneOffsetInset(archBlock, -2)
    expect(larger.maxPlaneError).toBeLessThan(0.05)
    expect(larger.flippedTriangles).toBeGreaterThan(0)
    const bb = larger.geometry.boundingBox!
    expect(bb.min.x).toBeCloseTo(2, 2)
    expect(bb.max.x).toBeGreaterThanOrEqual(38)
    expect(bb.min.y).toBeLessThanOrEqual(2)
    expect(bb.max.y).toBeCloseTo(38, 2)
    expect(bb.min.z).toBeCloseTo(2, 2)
    expect(bb.max.z).toBeCloseTo(18, 2)
    larger.geometry.dispose()

    archBlock.dispose()
  })

  it("reports flipped or collapsed triangles when inset is too thick", () => {
    const thinBox = new THREE.BoxGeometry(4, 20, 20)
    const res = buildPlaneOffsetInset(thinBox, -3)

    expect(res.flippedTriangles + res.collapsedTriangles).toBeGreaterThan(0)

    thinBox.dispose()
    res.geometry.dispose()
  })
})
