import { describe, expect, it } from "vitest"
import { computeSilhouetteConfig } from "./drawingSilhouettePass"

describe("computeSilhouetteConfig", () => {
  it("scales depth threshold for large figurines and tiny thumbnails", () => {
    // 150 mm figurine at 1:2 on 300 DPI sheet
    const front = computeSilhouetteConfig({
      maxModelDimMm: 150,
      worldPerPx: 0.17,
      pxPerMm: 300 / 25.4,
    })
    expect(front.depthStepThresholdMm).toBeCloseTo(0.6, 5)
    expect(front.strokeRadiusPx).toBeGreaterThanOrEqual(1.0)
    expect(front.strokeRadiusPx).toBeLessThanOrEqual(2.2)

    // Small 1:7.5 ISO thumbnail scales threshold up to avoid curved-surface noise
    const iso = computeSilhouetteConfig({
      maxModelDimMm: 150,
      worldPerPx: 0.6,
      pxPerMm: 300 / 25.4,
    })
    expect(iso.depthStepThresholdMm).toBeCloseTo(1.8, 5)
  })

  it("clamps minimum stroke radius and threshold for tiny parts", () => {
    const tiny = computeSilhouetteConfig({
      maxModelDimMm: 10,
      worldPerPx: 0.02,
      pxPerMm: 4,
    })
    expect(tiny.depthStepThresholdMm).toBe(0.25)
    expect(tiny.strokeRadiusPx).toBe(1.0)
  })
})
