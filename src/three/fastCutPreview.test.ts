import { describe, expect, it } from "vitest"
import * as THREE from "three"
import {
  disposePreviewGeometries,
  previewSplitDenseMeshBySurface,
} from "./fastCutPreview"

function makeHorizontalQuad(
  halfX: number,
  halfY: number,
  z = 0
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(halfX * 2, halfY * 2)
  geo.translate(0, 0, z)
  return geo
}

describe("previewSplitDenseMeshBySurface", () => {
  it("splits a dense sphere into two parts with independent bounding boxes", () => {
    const sphere = new THREE.SphereGeometry(10, 64, 48)
    const fullQuad = makeHorizontalQuad(15, 15, 0)

    const parts = previewSplitDenseMeshBySurface(sphere, fullQuad)
    expect(parts).toHaveLength(2)

    const [a, b] = parts
    a.computeBoundingBox()
    b.computeBoundingBox()
    const bbA = a.boundingBox!
    const bbB = b.boundingBox!

    // One hemisphere should be above z=0, the other below z=0
    const zCenters = [
      (bbA.min.z + bbA.max.z) / 2,
      (bbB.min.z + bbB.max.z) / 2,
    ].sort((x, y) => x - y)
    expect(zCenters[0]).toBeLessThan(-2)
    expect(zCenters[1]).toBeGreaterThan(2)

    // Safe disposal must not remove source geometry attributes
    disposePreviewGeometries(parts)
    expect(sphere.getAttribute("position")).toBeDefined()
    expect(sphere.getAttribute("position").count).toBeGreaterThan(0)

    fullQuad.dispose()
    sphere.dispose()
  })

  it("returns empty array when finite cutter does not span the mesh", () => {
    const sphere = new THREE.SphereGeometry(10, 64, 48)
    const partialQuad = makeHorizontalQuad(5, 5, 0)

    const parts = previewSplitDenseMeshBySurface(sphere, partialQuad)
    expect(parts).toHaveLength(0)

    partialQuad.dispose()
    sphere.dispose()
  })
})
