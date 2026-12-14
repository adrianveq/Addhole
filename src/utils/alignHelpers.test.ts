import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { SceneControllerHandle } from "../types/editor"
import { computeAlignDeltas, computeDistributeDeltas } from "./alignHelpers"

function makeMockScene(
  boxes: Array<{ id: string; centerMm: [number, number, number]; sizeMm: [number, number, number] }>
): SceneControllerHandle {
  const meshMap = new Map<string, THREE.Mesh>()
  const objectMap = new Map<string, THREE.Object3D>()
  for (const b of boxes) {
    const geom = new THREE.BoxGeometry(b.sizeMm[0], b.sizeMm[1], b.sizeMm[2])
    const mesh = new THREE.Mesh(geom)
    mesh.position.set(b.centerMm[0], b.centerMm[1], b.centerMm[2])
    mesh.updateMatrixWorld(true)
    meshMap.set(b.id, mesh)
    objectMap.set(b.id, mesh)
  }
  return {
    meshMap,
    objectMap,
  } as unknown as SceneControllerHandle
}

describe("alignHelpers", () => {
  it("computes min, center, and max alignment deltas in cm", () => {
    // Box A: x in [0, 20] mm; Box B: x in [40, 80] mm -> global x in [0, 80] mm
    const scene = makeMockScene([
      { id: "a", centerMm: [10, 0, 10], sizeMm: [20, 20, 20] },
      { id: "b", centerMm: [60, 0, 10], sizeMm: [40, 20, 20] },
    ])

    const minDeltas = computeAlignDeltas(["a", "b"], scene, "x", "min")!
    expect(minDeltas.get("a")).toBeCloseTo(0, 5)
    expect(minDeltas.get("b")).toBeCloseTo(-4, 5) // -40 mm = -4 cm

    const maxDeltas = computeAlignDeltas(["a", "b"], scene, "x", "max")!
    expect(maxDeltas.get("a")).toBeCloseTo(6, 5) // +60 mm = +6 cm
    expect(maxDeltas.get("b")).toBeCloseTo(0, 5)

    const centerDeltas = computeAlignDeltas(["a", "b"], scene, "x", "center")!
    // global center = 40 mm; A center = 10 (+30 mm = +3 cm); B center = 60 (-20 mm = -2 cm)
    expect(centerDeltas.get("a")).toBeCloseTo(3, 5)
    expect(centerDeltas.get("b")).toBeCloseTo(-2, 5)
  })

  it("distributes 3+ objects with equal gaps between outer bounds", () => {
    // A: [0, 10], B: [15, 25], C: [70, 90] -> total span 90, sum sizes 10+10+20=40 -> total gap 50 -> gap = 25 mm
    // Expected B min = 10 + 25 = 35 mm (currently 15 mm -> delta +20 mm = +2 cm)
    const scene = makeMockScene([
      { id: "a", centerMm: [5, 0, 5], sizeMm: [10, 10, 10] },
      { id: "b", centerMm: [20, 0, 5], sizeMm: [10, 10, 10] },
      { id: "c", centerMm: [80, 0, 5], sizeMm: [20, 10, 10] },
    ])

    const deltas = computeDistributeDeltas(["c", "a", "b"], scene, "x")!
    expect(deltas.has("a")).toBe(false)
    expect(deltas.has("c")).toBe(false)
    expect(deltas.get("b")).toBeCloseTo(2, 5)
  })
})
