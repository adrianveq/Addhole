import { describe, expect, it } from "vitest"
import {
  applyTransformDelta,
  computeTransformDelta,
  selectionMatchesIds,
  type TransformSnapshot,
} from "./powerDuplicate"

const BASE: TransformSnapshot = {
  pos: { x: 0, y: 0, z: 0 },
  rot: { x: 0, y: 0, z: 0 },
  scale: { sx: 1, sy: 1, sz: 1 },
}

describe("powerDuplicate", () => {
  it("returns null when transform has not changed", () => {
    expect(computeTransformDelta(BASE, BASE)).toBeNull()
  })

  it("computes and repeats position, rotation, and scale deltas", () => {
    const moved: TransformSnapshot = {
      pos: { x: 2.5, y: 0, z: 1 },
      rot: { x: 0, y: 0, z: 15 },
      scale: { sx: 1.2, sy: 1, sz: 0.5 },
    }
    const delta = computeTransformDelta(BASE, moved)
    expect(delta).not.toBeNull()
    const next = applyTransformDelta(moved, delta!)
    expect(next).toEqual({
      pos: { x: 5, y: 0, z: 2 },
      rot: { x: 0, y: 0, z: 30 },
      scale: { sx: 1.44, sy: 1, sz: 0.25 },
    })
  })

  it("handles zero base scale safely and clamps output scale above zero", () => {
    const delta = computeTransformDelta(
      { ...BASE, scale: { sx: 0, sy: 1, sz: 1 } },
      { ...BASE, scale: { sx: 2, sy: 0.0001, sz: 1 } }
    )
    expect(delta?.scaleRatio.sx).toBe(1)
    const next = applyTransformDelta(
      { ...BASE, scale: { sx: 1, sy: 0.001, sz: 1 } },
      delta!
    )
    expect(next.scale.sy).toBeGreaterThanOrEqual(0.001)
  })

  it("matches selection IDs regardless of order", () => {
    expect(selectionMatchesIds(["a", "b"], ["b", "a"])).toBe(true)
    expect(selectionMatchesIds(["a"], ["a", "b"])).toBe(false)
    expect(selectionMatchesIds([], [])).toBe(false)
  })
})
