import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { buildMixedClosedCurve, sampleOpenMixedCurve } from "./curveSampling"

describe("curveSampling", () => {
  it("preserves exact sharp corner in open polyline and stays straight on 2-point runs", () => {
    const pts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(10, 0, 10),
      new THREE.Vector3(20, 0, 0),
    ]
    const sharpOut = sampleOpenMixedCurve(pts, [false, true, false])
    expect(sharpOut.length).toBe(3)
    expect(sharpOut[0].distanceTo(pts[0])).toBeLessThan(1e-6)
    expect(sharpOut[1].distanceTo(pts[1])).toBeLessThan(1e-6)
    expect(sharpOut[2].distanceTo(pts[2])).toBeLessThan(1e-6)

    const smoothOut = sampleOpenMixedCurve(pts, [false, false, false])
    expect(smoothOut.length).toBeGreaterThan(3)
  })

  it("keeps smooth run curved while snapping sharply at marked corner", () => {
    const pts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(5, 0, 4),
      new THREE.Vector3(10, 0, 0),
      new THREE.Vector3(20, 0, 10),
    ]
    const out = sampleOpenMixedCurve(pts, [false, false, true, false])
    // Last segment [10,0,0] -> [20,0,10] must be a single straight span
    expect(out[out.length - 1].distanceTo(pts[3])).toBeLessThan(1e-6)
    expect(out[out.length - 2].distanceTo(pts[2])).toBeLessThan(1e-6)
    // First 3 points form a smooth curve (> 3 points total)
    expect(out.length).toBeGreaterThan(4)
  })

  it("samples closed loop hitting every sharp corner exactly", () => {
    const pts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(10, 0, 0),
      new THREE.Vector3(10, 10, 0),
      new THREE.Vector3(0, 10, 0),
    ]
    const curve = buildMixedClosedCurve(pts, [true, true, true, true])
    const sampled = curve.sample(16)
    for (const corner of pts) {
      const minDist = Math.min(...sampled.map((p) => p.distanceTo(corner)))
      expect(minDist).toBeLessThan(1e-6)
    }
    expect(curve.evaluate(0).distanceTo(pts[0])).toBeLessThan(1e-6)
  })

  it("supports mixed sharp and smooth spans in a closed loop", () => {
    const pts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(10, 0, 0),
      new THREE.Vector3(10, 10, 0),
      new THREE.Vector3(5, 13, 0),
      new THREE.Vector3(0, 10, 0),
    ]
    const curve = buildMixedClosedCurve(pts, [true, true, false, false, false])
    const sampled = curve.sample(32)
    expect(Math.min(...sampled.map((p) => p.distanceTo(pts[0])))).toBeLessThan(1e-6)
    expect(Math.min(...sampled.map((p) => p.distanceTo(pts[1])))).toBeLessThan(1e-6)
    expect(sampled.length).toBeGreaterThan(8)
  })
})
