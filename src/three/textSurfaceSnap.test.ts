import { describe, expect, it } from "vitest"
import * as THREE from "three"
import {
  computeTextSnapOrientation,
  estimateSurfaceBendRadiusMm,
  extractTextSnapRollRad,
} from "./textSurfaceSnap"

function quatFromRotDeg(rot: { x: number; y: number; z: number }): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(rot.x),
      THREE.MathUtils.degToRad(rot.y),
      THREE.MathUtils.degToRad(rot.z),
      "ZYX"
    )
  )
}

function expectVecClose(
  actual: THREE.Vector3,
  expected: THREE.Vector3,
  tolerance = 1e-4
) {
  expect(actual.x).toBeCloseTo(expected.x, -Math.log10(tolerance))
  expect(actual.y).toBeCloseTo(expected.y, -Math.log10(tolerance))
  expect(actual.z).toBeCloseTo(expected.z, -Math.log10(tolerance))
}

describe("textSurfaceSnap", () => {
  it("keeps unrotated text canonical on build plate, top face, and all four vertical walls", () => {
    const roll = extractTextSnapRollRad({ x: 0, y: 0, z: 0 })
    expect(roll).toBeCloseTo(0, 6)

    const top = computeTextSnapOrientation(new THREE.Vector3(0, 0, 1), roll)
    expect(top.rotDeg).toEqual({ x: 0, y: 0, z: 0 })

    const walls = [
      new THREE.Vector3(0, -1, 0),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(-1, 0, 0),
    ]
    for (const wallNormal of walls) {
      const orient = computeTextSnapOrientation(wallNormal, roll)
      expectVecClose(orient.up, new THREE.Vector3(0, 0, 1))
      expectVecClose(orient.normal, wallNormal)
    }
  })

  it("preserves Z rotation when snapping to top face and build plate", () => {
    const angles = [90, -90, 180, 37]
    for (const angleDeg of angles) {
      const startRot = { x: 0, y: 0, z: angleDeg }
      const roll = extractTextSnapRollRad(startRot)
      const snapped = computeTextSnapOrientation(
        new THREE.Vector3(0, 0, 1),
        roll
      )
      expect(snapped.rotDeg.x).toBeCloseTo(0, 4)
      expect(snapped.rotDeg.y).toBeCloseTo(0, 4)
      const qStart = quatFromRotDeg(startRot)
      const qSnapped = quatFromRotDeg(snapped.rotDeg)
      expect(qStart.angleTo(qSnapped)).toBeLessThan(1e-5)
      if (angleDeg !== 180) {
        expect(snapped.rotDeg.z).toBeCloseTo(angleDeg, 4)
      } else {
        expect(Math.abs(snapped.rotDeg.z)).toBeCloseTo(180, 4)
      }
    }
  })

  it("preserves +90 degree in-plane roll on a vertical face despite ZYX gimbal lock", () => {
    const frontNormal = new THREE.Vector3(0, -1, 0)
    const initial = computeTextSnapOrientation(frontNormal, Math.PI / 2)
    expectVecClose(initial.right, new THREE.Vector3(0, 0, 1))
    expectVecClose(initial.normal, frontNormal)

    const recoveredRoll = extractTextSnapRollRad(initial.rotDeg)
    expect(recoveredRoll).toBeCloseTo(Math.PI / 2, 5)

    // Re-snapping onto the same front wall reproduces the exact orientation
    const resnappedSame = computeTextSnapOrientation(frontNormal, recoveredRoll)
    expect(initial.quaternion.angleTo(resnappedSame.quaternion)).toBeLessThan(1e-5)
    expectVecClose(resnappedSame.right, new THREE.Vector3(0, 0, 1))

    // Snapping onto an adjacent vertical wall keeps the +90 degree roll
    const rightWall = new THREE.Vector3(1, 0, 0)
    const resnappedAdjacent = computeTextSnapOrientation(
      rightWall,
      recoveredRoll
    )
    expectVecClose(resnappedAdjacent.right, new THREE.Vector3(0, 0, 1))
    expectVecClose(resnappedAdjacent.normal, rightWall)

    // Snapping onto the build plate yields { x: 0, y: 0, z: 90 }
    const resnappedPlate = computeTextSnapOrientation(
      new THREE.Vector3(0, 0, 1),
      recoveredRoll
    )
    expect(resnappedPlate.rotDeg.x).toBeCloseTo(0, 4)
    expect(resnappedPlate.rotDeg.y).toBeCloseTo(0, 4)
    expect(resnappedPlate.rotDeg.z).toBeCloseTo(90, 4)
  })

  it("round-trips arbitrary roll on sloped and bottom faces", () => {
    const slopeNormal = new THREE.Vector3(1, 0, 1).normalize()
    const bottomNormal = new THREE.Vector3(0, 0, -1)
    const targetRolls = [0, Math.PI / 2, -Math.PI / 2, Math.PI / 4, -2.1]

    for (const normal of [slopeNormal, bottomNormal]) {
      for (const rollRad of targetRolls) {
        const initial = computeTextSnapOrientation(normal, rollRad)
        const recovered = extractTextSnapRollRad(initial.rotDeg)
        const roundTripped = computeTextSnapOrientation(normal, recovered)
        expect(initial.quaternion.angleTo(roundTripped.quaternion)).toBeLessThan(
          1e-5
        )
      }
    }
  })

  describe("estimateSurfaceBendRadiusMm", () => {
    const hitPoint = new THREE.Vector3(0, 0, 0)
    const hitNormal = new THREE.Vector3(0, 0, 1)
    const textRight = new THREE.Vector3(1, 0, 0)

    it("returns 0 on a flat plane", () => {
      const r = estimateSurfaceBendRadiusMm({
        hitPoint,
        hitNormal,
        textRight,
        epsMm: 4,
        probeOffsetMm: 20,
        plusHit: {
          point: new THREE.Vector3(4, 0, 0),
          normal: new THREE.Vector3(0, 0, 1),
          distance: 20,
        },
        minusHit: {
          point: new THREE.Vector3(-4, 0, 0),
          normal: new THREE.Vector3(0, 0, 1),
          distance: 20,
        },
        textThicknessMm: 3,
      })
      expect(r).toBe(0)
    })

    it("rejects asymmetric flat-to-fillet corners", () => {
      const r = estimateSurfaceBendRadiusMm({
        hitPoint,
        hitNormal,
        textRight,
        epsMm: 4,
        probeOffsetMm: 20,
        plusHit: {
          point: new THREE.Vector3(4, 0, -0.5),
          normal: new THREE.Vector3(0.35, 0, Math.sqrt(1 - 0.35 * 0.35)),
          distance: 20.5,
        },
        minusHit: {
          point: new THREE.Vector3(-4, 0, 0),
          normal: new THREE.Vector3(0, 0, 1),
          distance: 20,
        },
        textThicknessMm: 3,
      })
      expect(r).toBe(0)
    })

    it("rejects sharp 90 degree edges", () => {
      const r = estimateSurfaceBendRadiusMm({
        hitPoint,
        hitNormal,
        textRight,
        epsMm: 4,
        probeOffsetMm: 20,
        plusHit: {
          point: new THREE.Vector3(4, 0, -2),
          normal: new THREE.Vector3(1, 0, 0),
          distance: 22,
        },
        minusHit: {
          point: new THREE.Vector3(-4, 0, 0),
          normal: new THREE.Vector3(0, 0, 1),
          distance: 20,
        },
        textThicknessMm: 3,
      })
      expect(r).toBe(0)
    })

    it("rejects step ledges where sagitta does not match curvature", () => {
      const r = estimateSurfaceBendRadiusMm({
        hitPoint,
        hitNormal,
        textRight,
        epsMm: 4,
        probeOffsetMm: 20,
        plusHit: {
          point: new THREE.Vector3(4, 0, -3.5),
          normal: new THREE.Vector3(0.2, 0, Math.sqrt(1 - 0.04)),
          distance: 23.5,
        },
        minusHit: {
          point: new THREE.Vector3(-4, 0, -3.5),
          normal: new THREE.Vector3(-0.2, 0, Math.sqrt(1 - 0.04)),
          distance: 23.5,
        },
        textThicknessMm: 3,
      })
      expect(r).toBe(0)
    })

    it("estimates positive radius on a convex cylinder", () => {
      const R = 25
      const eps = 4
      const theta = Math.asin(eps / R)
      const sag = R * Math.cos(theta) - R
      const r = estimateSurfaceBendRadiusMm({
        hitPoint,
        hitNormal,
        textRight,
        epsMm: eps,
        probeOffsetMm: 20,
        plusHit: {
          point: new THREE.Vector3(eps, 0, sag),
          normal: new THREE.Vector3(Math.sin(theta), 0, Math.cos(theta)),
          distance: 20 - sag,
        },
        minusHit: {
          point: new THREE.Vector3(-eps, 0, sag),
          normal: new THREE.Vector3(-Math.sin(theta), 0, Math.cos(theta)),
          distance: 20 - sag,
        },
        textThicknessMm: 3,
      })
      expect(r).toBeCloseTo(R, 0)
    })

    it("estimates negative radius on a concave cylinder", () => {
      const R = 30
      const eps = 4
      const theta = Math.asin(eps / R)
      const sag = R - R * Math.cos(theta)
      const r = estimateSurfaceBendRadiusMm({
        hitPoint,
        hitNormal,
        textRight,
        epsMm: eps,
        probeOffsetMm: 20,
        plusHit: {
          point: new THREE.Vector3(eps, 0, sag),
          normal: new THREE.Vector3(-Math.sin(theta), 0, Math.cos(theta)),
          distance: 20 - sag,
        },
        minusHit: {
          point: new THREE.Vector3(-eps, 0, sag),
          normal: new THREE.Vector3(Math.sin(theta), 0, Math.cos(theta)),
          distance: 20 - sag,
        },
        textThicknessMm: 3,
      })
      expect(r).toBeCloseTo(-R, 0)
    })
  })
})
