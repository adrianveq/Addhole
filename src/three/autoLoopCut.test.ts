import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { detectAutoLoopOnMesh } from "./autoLoopCut"
import { buildOrganicCutterGeometry, signedMeshVolume } from "./organicCutOps"

describe("detectAutoLoopOnMesh", () => {
  it("finds the perpendicular circular loop around a vertical cylinder", () => {
    const radius = 10
    const height = 60
    const cyl = new THREE.CylinderGeometry(radius, radius, height, 32, 4)
    // Cylinder lies along Y axis
    const hitPoint = new THREE.Vector3(radius, 5, 0)
    const hitNormal = new THREE.Vector3(1, 0, 0)

    const result = detectAutoLoopOnMesh(cyl, hitPoint, hitNormal, {
      targetPoints: 12,
    })

    expect(result).not.toBeNull()
    expect(result!.isClosed).toBe(true)
    expect(result!.points).toHaveLength(12)
    // True perimeter = 2 * pi * 10 ≈ 62.83 mm
    expect(result!.perimeterMm).toBeCloseTo(2 * Math.PI * radius, 0)
    // Plane normal should align with cylinder axis (Y)
    expect(Math.abs(result!.planeNormal.y)).toBeGreaterThan(0.97)
    // All points should lie close to y = 5
    for (const p of result!.points) {
      expect(p.pos.y).toBeCloseTo(5, 0)
    }

    // Resulting organic cutter should be valid with positive volume
    const cutter = buildOrganicCutterGeometry(result!.points, {
      marginMm: 2,
      flatnessPct: 0,
      kerfMm: 0.1,
    })
    expect(cutter).not.toBeNull()
    expect(signedMeshVolume(cutter!.geometry)).toBeGreaterThan(0)
    cutter!.geometry.dispose()
    cyl.dispose()
  })

  it("finds the perpendicular loop around a tilted arm-like cylinder", () => {
    const radius = 6
    const cyl = new THREE.CylinderGeometry(radius, radius, 50, 28, 3)
    const rot = new THREE.Matrix4().makeRotationFromEuler(
      new THREE.Euler(0.4, 0.2, -0.7)
    )
    cyl.applyMatrix4(rot)

    const axis = new THREE.Vector3(0, 1, 0).applyMatrix4(rot).normalize()
    const hitNormal = new THREE.Vector3(1, 0, 0).applyMatrix4(rot).normalize()
    const hitPoint = axis.clone().multiplyScalar(8).addScaledVector(hitNormal, radius)

    const result = detectAutoLoopOnMesh(cyl, hitPoint, hitNormal, {
      targetPoints: 10,
    })
    expect(result).not.toBeNull()
    expect(result!.isClosed).toBe(true)
    expect(result!.perimeterMm).toBeCloseTo(2 * Math.PI * radius, 0)
    expect(Math.abs(result!.planeNormal.dot(axis))).toBeGreaterThan(0.95)
    cyl.dispose()
  })
})
