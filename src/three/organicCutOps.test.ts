import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { OrganicCutPoint } from "../types/editor"
import {
  buildOrganicCutterGeometry,
  computeBestFitFrame,
  hasSelfIntersection2D,
  offsetContour2D,
  signedMeshVolume,
} from "./organicCutOps"

function makeCirclePoints(
  radius: number,
  count: number,
  waveAmp = 0,
  zOffset = 0
): OrganicCutPoint[] {
  const pts: OrganicCutPoint[] = []
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const x = Math.cos(a) * radius
    const y = Math.sin(a) * radius
    const z = zOffset + Math.sin(a * 2) * waveAmp
    pts.push({
      pos: { x, y, z },
      normal: { x: Math.cos(a), y: Math.sin(a), z: 0 },
    })
  }
  return pts
}

describe("organicCutOps", () => {
  it("computes stable orthonormal frame via Newell's method", () => {
    const pts = makeCirclePoints(10, 12, 1.5, 20)
    const frame = computeBestFitFrame(pts)
    expect(frame.origin.z).toBeCloseTo(20, 3)
    expect(Math.abs(frame.normal.z)).toBeCloseTo(1, 2)
    expect(frame.u.dot(frame.normal)).toBeCloseTo(0, 5)
    expect(frame.v.dot(frame.normal)).toBeCloseTo(0, 5)
    expect(frame.u.dot(frame.v)).toBeCloseTo(0, 5)
  })

  it("expands a 2D contour outward cleanly", () => {
    const square = [
      new THREE.Vector2(-10, -10),
      new THREE.Vector2(10, -10),
      new THREE.Vector2(10, 10),
      new THREE.Vector2(-10, 10),
    ]
    const expanded = offsetContour2D(square, 2)
    expect(expanded).toHaveLength(4)
    expect(hasSelfIntersection2D(expanded)).toBe(false)
    for (const p of expanded) {
      expect(Math.abs(p.x)).toBeCloseTo(12, 2)
      expect(Math.abs(p.y)).toBeCloseTo(12, 2)
    }
  })

  it("detects self-intersecting bowtie contours", () => {
    const bowtie = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(10, 10),
      new THREE.Vector2(10, 0),
      new THREE.Vector2(0, 10),
    ]
    expect(hasSelfIntersection2D(bowtie)).toBe(true)
  })

  it("builds a closed watertight cutter ribbon with positive signed volume", () => {
    const pts = makeCirclePoints(8, 12, 2.0, 5)
    const res = buildOrganicCutterGeometry(pts, {
      marginMm: 2,
      flatnessPct: 0,
      kerfMm: 0.2,
    })
    expect(res).not.toBeNull()
    expect(res!.hasSelfIntersection).toBe(false)
    const vol = signedMeshVolume(res!.geometry)
    // Expected volume ~ pi * (8+2)^2 * 0.2 ≈ 62.8 mm³
    expect(vol).toBeGreaterThan(45)
    expect(vol).toBeLessThan(80)
    res!.geometry.dispose()
  })

  it("flattens the cutting patch when flatnessPct = 100", () => {
    const pts = makeCirclePoints(10, 12, 4.0, 0)
    const res = buildOrganicCutterGeometry(pts, {
      marginMm: 1,
      flatnessPct: 100,
      kerfMm: 0.1,
    })
    expect(res).not.toBeNull()
    const bb = res!.geometry.boundingBox!
    // Flat ribbon thickness should be ~0.1 mm along Z
    expect(bb.max.z - bb.min.z).toBeCloseTo(0.1, 2)
    res!.geometry.dispose()
  })

  it("deflects only the outer margin collar when edgeBendMm is set", () => {
    const pts = makeCirclePoints(8, 12, 0, 0)
    const down = buildOrganicCutterGeometry(pts, {
      marginMm: 3,
      flatnessPct: 0,
      kerfMm: 0.2,
      edgeBendMm: -4,
    })
    expect(down).not.toBeNull()
    expect(signedMeshVolume(down!.geometry)).toBeGreaterThan(0)
    const bb = down!.geometry.boundingBox!
    // Outer margin should bend downward to around -4 mm while center stays near 0
    expect(bb.min.z).toBeLessThan(-3.5)
    expect(bb.max.z).toBeLessThan(0.5)
    down!.geometry.dispose()
  })
})
