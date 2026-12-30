import { describe, expect, it } from "vitest"
import * as THREE from "three"
import {
  computeWorldFaceNormal,
  createSurfaceSnapSession,
  estimateSurfaceBendRadiusMm,
  stepSurfaceSnapSession,
  worldPoseToLocalTransform,
} from "./surfaceSnap"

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
  const digits = -Math.log10(tolerance)
  expect(actual.x).toBeCloseTo(expected.x, digits)
  expect(actual.y).toBeCloseTo(expected.y, digits)
  expect(actual.z).toBeCloseTo(expected.z, digits)
}

describe("surfaceSnap", () => {
  it("keeps unrotated horizontal text canonical on build plate, top face, and all four vertical walls", () => {
    const session = createSurfaceSnapSession(quatFromRotDeg({ x: 0, y: 0, z: 0 }))

    const top = stepSurfaceSnapSession(
      session,
      { point: new THREE.Vector3(0, 0, 10), normal: new THREE.Vector3(0, 0, 1) },
      { skipCreaseHysteresis: true }
    )
    expect(top).not.toBeNull()
    expect(top!.orientation.rotDeg).toEqual({ x: 0, y: 0, z: 0 })

    const walls = [
      new THREE.Vector3(0, -1, 0),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(-1, 0, 0),
    ]
    for (const wallNormal of walls) {
      const step = stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(10, 0, 5), normal: wallNormal },
        { skipCreaseHysteresis: true }
      )
      expect(step).not.toBeNull()
      expectVecClose(step!.orientation.up, new THREE.Vector3(0, 0, 1))
      expectVecClose(step!.orientation.normal, wallNormal)
    }

    const plate = stepSurfaceSnapSession(
      session,
      {
        point: new THREE.Vector3(0, 0, 0),
        normal: new THREE.Vector3(0, 0, 1),
        isBuildPlate: true,
      },
      { skipCreaseHysteresis: true }
    )
    expect(plate).not.toBeNull()
    expect(plate!.orientation.rotDeg).toEqual({ x: 0, y: 0, z: 0 })
  })

  it("preserves Z rotation on horizontal surfaces while keeping text upright on vertical walls", () => {
    const angles = [-90, 90, 180, 37]
    const walls = [
      new THREE.Vector3(-1, 0, 0),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, -1, 0),
      new THREE.Vector3(0, 1, 0),
    ]
    const slightTilt = new THREE.Vector3(0.08, 0.05, 1).normalize() // ~5.4° from Z

    for (const angleDeg of angles) {
      const startQuat = quatFromRotDeg({ x: 0, y: 0, z: angleDeg })
      const startRight = new THREE.Vector3(1, 0, 0).applyQuaternion(startQuat)
      const session = createSurfaceSnapSession(startQuat)

      // Top face preserves exact Z rotation
      const top = stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(0, 0, 5), normal: new THREE.Vector3(0, 0, 1) },
        { skipCreaseHysteresis: true }
      )!
      expect(top.orientation.rotDeg.x).toBeCloseTo(0, 4)
      expect(top.orientation.rotDeg.y).toBeCloseTo(0, 4)
      expect(startQuat.angleTo(top.orientation.quaternion)).toBeLessThan(1e-5)

      // Slightly tilted (<10°) horizontal face keeps horizontal yaw without jumping
      const tilted = stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(0, 0, 5), normal: slightTilt },
        { skipCreaseHysteresis: true }
      )!
      const expectedTiltedRight = startRight
        .clone()
        .addScaledVector(slightTilt, -startRight.dot(slightTilt))
        .normalize()
      expectVecClose(tilted.orientation.right, expectedTiltedRight)

      // Every vertical wall stands upright and horizontal (NOT rotated vertically)
      for (const wallNormal of walls) {
        const wall = stepSurfaceSnapSession(
          session,
          { point: new THREE.Vector3(5, 0, 2), normal: wallNormal },
          { skipCreaseHysteresis: true }
        )!
        expectVecClose(wall.orientation.up, new THREE.Vector3(0, 0, 1))
        expectVecClose(wall.orientation.normal, wallNormal)
      }

      // Returning to the build plate restores the original horizontal Z rotation
      const backToPlate = stepSurfaceSnapSession(
        session,
        {
          point: new THREE.Vector3(0, 0, 0),
          normal: new THREE.Vector3(0, 0, 1),
          isBuildPlate: true,
        },
        { skipCreaseHysteresis: true }
      )!
      expect(startQuat.angleTo(backToPlate.orientation.quaternion)).toBeLessThan(
        1e-5
      )
    }
  })

  it("preserves intentional wall roll (+90° and +30°) across vertical walls and unfolds onto horizontal faces", () => {
    const frontNormal = new THREE.Vector3(0, -1, 0)
    const rightWall = new THREE.Vector3(1, 0, 0)

    for (const rollDeg of [90, 30]) {
      const rollRad = THREE.MathUtils.degToRad(rollDeg)
      // Construct start orientation on front wall with explicit roll
      const frontRight = new THREE.Vector3(Math.cos(rollRad), 0, Math.sin(rollRad))
      const frontUp = new THREE.Vector3()
        .crossVectors(frontNormal, frontRight)
        .normalize()
      const startQuat = new THREE.Quaternion().setFromRotationMatrix(
        new THREE.Matrix4().makeBasis(frontRight, frontUp, frontNormal)
      )

      const session = createSurfaceSnapSession(startQuat)

      // Same wall reproduces exact orientation (even at +90° ZYX gimbal lock)
      const sameWall = stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(0, -10, 5), normal: frontNormal },
        { skipCreaseHysteresis: true }
      )!
      expect(startQuat.angleTo(sameWall.orientation.quaternion)).toBeLessThan(1e-5)
      expectVecClose(sameWall.orientation.right, frontRight)

      // Adjacent vertical wall keeps the intentional roll
      const adjWall = stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(10, 0, 5), normal: rightWall },
        { skipCreaseHysteresis: true }
      )!
      const expectedAdjRight = new THREE.Vector3(
        0,
        Math.cos(rollRad),
        Math.sin(rollRad)
      )
      expectVecClose(adjWall.orientation.right, expectedAdjRight)
      expectVecClose(adjWall.orientation.normal, rightWall)

      // Unfolding onto top face preserves roll relative to the last wall horizontal right (0, 1, 0)
      const top = stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(0, 0, 10), normal: new THREE.Vector3(0, 0, 1) },
        { skipCreaseHysteresis: true }
      )!
      const baseR = new THREE.Vector3(0, 1, 0)
      const baseU = new THREE.Vector3(-1, 0, 0)
      const expectedTopRight = baseR
        .clone()
        .multiplyScalar(Math.cos(rollRad))
        .addScaledVector(baseU, Math.sin(rollRad))
      expectVecClose(top.orientation.right, expectedTopRight)
      expectVecClose(top.orientation.normal, new THREE.Vector3(0, 0, 1))
    }
  })

  it("unfolds upright text starting on the right wall (1, 0, 0) onto the top face with right = (0, 1, 0)", () => {
    const rightNormal = new THREE.Vector3(1, 0, 0)
    const rightVec = new THREE.Vector3(0, 1, 0)
    const upVec = new THREE.Vector3(0, 0, 1)
    const startQuat = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(rightVec, upVec, rightNormal)
    )
    const session = createSurfaceSnapSession(startQuat)

    const top = stepSurfaceSnapSession(
      session,
      { point: new THREE.Vector3(0, 0, 10), normal: new THREE.Vector3(0, 0, 1) },
      { skipCreaseHysteresis: true }
    )!
    expectVecClose(top.orientation.right, new THREE.Vector3(0, 1, 0))
    expectVecClose(top.orientation.up, new THREE.Vector3(-1, 0, 0))
    expectVecClose(top.orientation.normal, new THREE.Vector3(0, 0, 1))
  })

  it("round-trips arbitrary roll on sloped (45°) and bottom faces", () => {
    const slopeNormal = new THREE.Vector3(1, 0, 1).normalize()
    const bottomNormal = new THREE.Vector3(0, 0, -1)
    const targetRolls = [0, Math.PI / 2, -Math.PI / 2, Math.PI / 4, -2.1]

    for (const normal of [slopeNormal, bottomNormal]) {
      for (const rollRad of targetRolls) {
        let up = new THREE.Vector3(0, 0, 1).addScaledVector(normal, -normal.z)
        if (up.lengthSq() < 1e-8) {
          up = new THREE.Vector3(0, 1, 0).addScaledVector(normal, -normal.y)
        }
        up.normalize()
        const rightBase = new THREE.Vector3().crossVectors(up, normal).normalize()
        up.crossVectors(normal, rightBase).normalize()
        const right = rightBase
          .clone()
          .multiplyScalar(Math.cos(rollRad))
          .addScaledVector(up, Math.sin(rollRad))
          .normalize()
        const realUp = new THREE.Vector3().crossVectors(normal, right).normalize()
        const startQuat = new THREE.Quaternion().setFromRotationMatrix(
          new THREE.Matrix4().makeBasis(right, realUp, normal)
        )

        const session = createSurfaceSnapSession(startQuat)
        const stepped = stepSurfaceSnapSession(
          session,
          { point: new THREE.Vector3(0, 0, 0), normal },
          { skipCreaseHysteresis: true }
        )!
        expect(startQuat.angleTo(stepped.orientation.quaternion)).toBeLessThan(
          1e-5
        )
      }
    }
  })

  it("applies sharp-crease pointer hysteresis and bypasses it for the build plate", () => {
    const session = createSurfaceSnapSession(quatFromRotDeg({ x: 0, y: 0, z: 0 }))
    const topNormal = new THREE.Vector3(0, 0, 1)
    const wallNormal = new THREE.Vector3(1, 0, 0)

    // Initial move on top face succeeds
    expect(
      stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(0, 0, 10), normal: topNormal },
        { clientX: 100, clientY: 100 }
      )
    ).not.toBeNull()

    // First graze on 90° wall holds previous pose
    expect(
      stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(10, 0, 5), normal: wallNormal },
        { clientX: 102, clientY: 101 }
      )
    ).toBeNull()

    // Pointer travel < 8px still holds previous pose
    expect(
      stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(10, 0, 5), normal: wallNormal },
        { clientX: 106, clientY: 102 }
      )
    ).toBeNull()

    // Returning to horizontal cancels pending crease
    expect(
      stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(5, 0, 10), normal: topNormal },
        { clientX: 107, clientY: 102 }
      )
    ).not.toBeNull()
    expect(session.pendingCrease).toBeNull()

    // Crossing onto wall again requires fresh >= 8px travel
    expect(
      stepSurfaceSnapSession(
        session,
        { point: new THREE.Vector3(10, 0, 5), normal: wallNormal },
        { clientX: 110, clientY: 100 }
      )
    ).toBeNull()
    const confirmed = stepSurfaceSnapSession(
      session,
      { point: new THREE.Vector3(10, 0, 5), normal: wallNormal },
      { clientX: 119, clientY: 100 }
    )
    expect(confirmed).not.toBeNull()
    expectVecClose(confirmed!.orientation.normal, wallNormal)

    // Build plate fallback bypasses crease hysteresis immediately
    const plate = stepSurfaceSnapSession(
      session,
      {
        point: new THREE.Vector3(50, 0, 0),
        normal: topNormal,
        isBuildPlate: true,
      },
      { clientX: 120, clientY: 100 }
    )
    expect(plate).not.toBeNull()
    expectVecClose(plate!.orientation.normal, topNormal)
  })

  it("computes accurate world face normals under non-uniform and mirrored scaling", () => {
    const mesh = new THREE.Mesh()
    mesh.scale.set(3, 1, 0.2)
    mesh.updateMatrixWorld(true)

    const localNormal = new THREE.Vector3(1, 0, 1).normalize()
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)
    const rayDir = new THREE.Vector3(0, 0, -1)

    const worldNormal = computeWorldFaceNormal(localNormal, normalMatrix, rayDir)
    // Inverse-transpose of diag(3, 1, 0.2) maps (1, 0, 1) -> (1/3, 0, 5)
    const expected = new THREE.Vector3(1 / 3, 0, 5).normalize()
    expectVecClose(worldNormal, expected)

    // Mirrored mesh + back-facing triangle flips normal to oppose ray direction
    const mirrored = new THREE.Mesh()
    mirrored.scale.set(-2, 1, 1)
    mirrored.updateMatrixWorld(true)
    const mirroredNormalMat = new THREE.Matrix3().getNormalMatrix(
      mirrored.matrixWorld
    )
    const backFacingNormal = computeWorldFaceNormal(
      new THREE.Vector3(0, 0, -1),
      mirroredNormalMat,
      new THREE.Vector3(0, 0, -1)
    )
    expectVecClose(backFacingNormal, new THREE.Vector3(0, 0, 1))
  })

  it("converts world poses into parent-local transforms for root and grouped objects", () => {
    const worldPosMm = new THREE.Vector3(25, -10, 5)
    const worldQuat = quatFromRotDeg({ x: 0, y: 0, z: 45 })

    const rootPose = worldPoseToLocalTransform(worldPosMm, worldQuat, null)
    expect(rootPose.pos.x).toBeCloseTo(2.5, 5)
    expect(rootPose.pos.y).toBeCloseTo(-1, 5)
    expect(rootPose.pos.z).toBeCloseTo(0.5, 5)
    expect(rootPose.rot.z).toBeCloseTo(45, 4)

    const parent = new THREE.Group()
    parent.position.set(10, 0, 0)
    parent.rotation.set(0, 0, THREE.MathUtils.degToRad(90), "ZYX")
    parent.updateMatrixWorld(true)

    const childPose = worldPoseToLocalTransform(worldPosMm, worldQuat, parent)
    // World delta (15, -10, 5) rotated by -90° around Z -> (-10, -15, 5) mm = (-1, -1.5, 0.5) cm
    expect(childPose.pos.x).toBeCloseTo(-1, 5)
    expect(childPose.pos.y).toBeCloseTo(-1.5, 5)
    expect(childPose.pos.z).toBeCloseTo(0.5, 5)
    expect(childPose.rot.z).toBeCloseTo(-45, 4)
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
