import { describe, expect, it } from "vitest"
import { despeckleRgba } from "./drawingDespeckle"

function makeCanvas(w: number, h: number): Uint8ClampedArray {
  return new Uint8ClampedArray(w * h * 4)
}

function setInk(data: Uint8ClampedArray, w: number, x: number, y: number): void {
  const p = (y * w + x) * 4
  data[p] = 15
  data[p + 1] = 23
  data[p + 2] = 42
  data[p + 3] = 255
}

function getAlpha(data: Uint8ClampedArray, w: number, x: number, y: number): number {
  return data[(y * w + x) * 4 + 3]
}

describe("despeckleRgba", () => {
  it("removes isolated specks while keeping real lines intact", () => {
    const w = 40
    const h = 40
    const data = makeCanvas(w, h)

    // Small 2x3 speck (6 px)
    for (let y = 5; y < 8; y++) {
      for (let x = 6; x < 8; x++) setInk(data, w, x, y)
    }

    // Long horizontal line (20 px wide, 2 px tall = 40 px)
    for (let x = 10; x < 30; x++) {
      setInk(data, w, x, 25)
      setInk(data, w, x, 26)
    }

    const removed = despeckleRgba(data, w, h, { maxPixels: 24, maxSpanPx: 8 })
    expect(removed).toBe(6)
    expect(getAlpha(data, w, 6, 5)).toBe(0)
    expect(getAlpha(data, w, 7, 7)).toBe(0)
    expect(getAlpha(data, w, 10, 25)).toBe(255)
    expect(getAlpha(data, w, 29, 26)).toBe(255)
  })

  it("removes a thin dash shorter than maxSpanPx even when diagonal", () => {
    const w = 20
    const h = 20
    const data = makeCanvas(w, h)
    for (let i = 0; i < 4; i++) setInk(data, w, 4 + i, 4 + i)

    const removed = despeckleRgba(data, w, h, { maxPixels: 20, maxSpanPx: 8 })
    expect(removed).toBe(4)
  })

  it("returns 0 for empty transparent images", () => {
    const data = makeCanvas(8, 8)
    expect(despeckleRgba(data, 8, 8)).toBe(0)
  })
})
