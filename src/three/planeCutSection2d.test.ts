import { describe, expect, it } from "vitest"
import * as THREE from "three"
import {
  computeAutoPlaneConnectorHeightMm,
  extractPlaneSection2D,
  snapPlaneCutUV,
  validatePlaneCutPlacement,
} from "./planeCutSection2d"

function makeHollowRingGeometry(
  outerR: number,
  innerR: number,
  height: number
): THREE.BufferGeometry {
  const shape = new THREE.Shape()
  shape.absarc(0, 0, outerR, 0, Math.PI * 2, false)
  const hole = new THREE.Path()
  hole.absarc(0, 0, innerR, 0, Math.PI * 2, true)
  shape.holes.push(hole)
  const geom = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 32 })
  geom.translate(0, 0, -height * 0.5)
  return geom
}

describe("planeCutSection2d", () => {
  it("extracts a box cross-section with centered interior seed and positive autoSizeMm", () => {
    const geom = new THREE.BoxGeometry(40, 20, 30)
    const section = extractPlaneSection2D(
      geom,
      new THREE.Matrix4(),
      new THREE.Vector3(0, 0, 0),
      new THREE.Quaternion()
    )
    expect(section.segments.length).toBeGreaterThanOrEqual(4)
    expect(section.isInside(0, 0)).toBe(true)
    expect(section.isInside(25, 0)).toBe(false)
    expect(Math.abs(section.seed.u)).toBeLessThan(0.5)
    expect(Math.abs(section.seed.v)).toBeLessThan(0.5)
    expect(section.distToEdge(0, 0)).toBeCloseTo(10, 1)
    expect(section.autoSizeMm).toBeCloseTo(5, 1)
    geom.dispose()
  })

  it("places seed inside the wall for a hollow ring instead of the center hole", () => {
    const geom = makeHollowRingGeometry(20, 10, 12)
    const section = extractPlaneSection2D(
      geom,
      new THREE.Matrix4(),
      new THREE.Vector3(0, 0, 0),
      new THREE.Quaternion()
    )
    expect(section.isInside(0, 0)).toBe(false)
    expect(section.isInside(section.seed.u, section.seed.v)).toBe(true)
    const r = Math.hypot(section.seed.u, section.seed.v)
    expect(r).toBeGreaterThan(10)
    expect(r).toBeLessThan(20)
    geom.dispose()
  })

  it("validates outside, edge clearance, and overlapping placements", () => {
    const geom = new THREE.BoxGeometry(40, 20, 10)
    const section = extractPlaneSection2D(
      geom,
      new THREE.Matrix4(),
      new THREE.Vector3(0, 0, 0),
      new THREE.Quaternion()
    )
    const pCenter = { id: "a", u: 0, v: 0 }
    const pEdge = { id: "b", u: 19, v: 0 }
    const pOverlap = { id: "c", u: 2, v: 0 }
    const pGood = { id: "d", u: 12, v: 0 }
    const all = [pCenter, pEdge, pOverlap, pGood]

    expect(validatePlaneCutPlacement(section, pCenter, [pCenter], 6).valid).toBe(true)
    expect(validatePlaneCutPlacement(section, pEdge, [pEdge], 6)).toEqual({
      valid: false,
      reason: "outside",
    })
    expect(validatePlaneCutPlacement(section, pOverlap, all, 6)).toEqual({
      valid: false,
      reason: "overlap",
    })
    expect(validatePlaneCutPlacement(section, pGood, [pCenter, pGood], 6).valid).toBe(true)
    geom.dispose()
  })

  it("computes auto connector height by type", () => {
    expect(computeAutoPlaneConnectorHeightMm(10, "magnet")).toBe(2)
    expect(computeAutoPlaneConnectorHeightMm(10, "key")).toBe(7)
    expect(computeAutoPlaneConnectorHeightMm(10, "snap")).toBe(7)
    expect(computeAutoPlaneConnectorHeightMm(10, "dowel")).toBe(7)
  })

  it("snaps subtly to center, 1/4, 3/4, existing pins, and mirrored edge distance", () => {
    const geom = new THREE.BoxGeometry(40, 20, 10)
    const section = extractPlaneSection2D(
      geom,
      new THREE.Matrix4(),
      new THREE.Vector3(0, 0, 0),
      new THREE.Quaternion()
    )
    // Center (0, 0)
    expect(snapPlaneCutUV(0.6, -0.4, section, [], null)).toEqual({
      u: 0,
      v: 0,
      snapU: 0,
      snapV: 0,
    })
    // 1/4 & 3/4 of span (-20..20 -> -10, 0, 10; -10..10 -> -5, 0, 5)
    expect(snapPlaneCutUV(9.4, -4.6, section, [], null)).toEqual({
      u: 10,
      v: -5,
      snapU: 10,
      snapV: -5,
    })
    // Existing pin axis and mirrored edge distance (-14 -> mirror +14)
    const existing = [{ id: "p1", u: -14, v: 3 }]
    expect(snapPlaneCutUV(-13.5, 2.7, section, existing, null)).toEqual({
      u: -14,
      v: 3,
      snapU: -14,
      snapV: 3,
    })
    expect(snapPlaneCutUV(13.4, -2.6, section, existing, null)).toEqual({
      u: 14,
      v: -3,
      snapU: 14,
      snapV: -3,
    })
    // Outside threshold -> no snap
    expect(snapPlaneCutUV(3.5, 1.8, section, [], null)).toEqual({
      u: 3.5,
      v: 1.8,
      snapU: null,
      snapV: null,
    })
    geom.dispose()
  })
})
