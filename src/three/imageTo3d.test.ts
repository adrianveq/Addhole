import { describe, expect, it } from "vitest"
import {
  buildLithophaneGeometry,
  buildShapeFromImageData,
} from "./imageTo3d"
import { checkMeshWatertight } from "./meshWatertight"

function makeImageData(
  width: number,
  height: number,
  pixelFn: (x: number, y: number) => [number, number, number, number]
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixelFn(x, y)
      const i = (y * width + x) * 4
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = a
    }
  }
  return { data, width, height, colorSpace: "srgb" } as ImageData
}

describe("imageTo3d smoke tests", () => {
  it("builds a finite lithophane mesh with valid bounding box", () => {
    const img = makeImageData(8, 8, (x, y) => {
      const v = Math.round(((x + y) / 14) * 255)
      return [v, v, v, 255]
    })
    const geom = buildLithophaneGeometry(img, {
      widthMm: 40,
      heightMm: 40,
      minThickMm: 0.8,
      maxThickMm: 3.2,
      wallMm: 2,
      invert: false,
    })
    const pos = geom.getAttribute("position")
    expect(pos.count).toBeGreaterThan(0)
    geom.computeBoundingBox()
    const bb = geom.boundingBox!
    expect(Number.isFinite(bb.min.x)).toBe(true)
    expect(Number.isFinite(bb.max.z)).toBe(true)
    expect(bb.max.x - bb.min.x).toBeGreaterThan(30)
    const wt = checkMeshWatertight(geom)
    expect(wt.isWatertight).toBe(true)
    expect(wt.openEdgeCount).toBe(0)
    expect(wt.nonManifoldEdgeCount).toBe(0)
    geom.dispose()
  })

  it("builds an extruded shape mesh from a high-contrast square", () => {
    const img = makeImageData(12, 12, (x, y) => {
      const inside = x >= 3 && x <= 8 && y >= 3 && y <= 8
      return inside ? [0, 0, 0, 255] : [255, 255, 255, 255]
    })
    const geom = buildShapeFromImageData(img, {
      widthMm: 30,
      heightMm: 30,
      depthMm: 4,
      threshold: 128,
      invert: true,
    })
    const pos = geom.getAttribute("position")
    expect(pos.count).toBeGreaterThan(0)
    geom.computeBoundingBox()
    const bb = geom.boundingBox!
    expect(Number.isFinite(bb.max.z - bb.min.z)).toBe(true)
    geom.dispose()
  })
})
