import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { traceSharpEdgeLoopNearPoint } from "./hardEdgeSnap"

describe("traceSharpEdgeLoopNearPoint", () => {
  it("traces a closed 90-degree crease rim in 1 click directly from a nearby point", () => {
    const cyl = new THREE.CylinderGeometry(10, 10, 20, 12, 1)
    const tilt = new THREE.Euler(0.4, 0.1, -0.3)
    const mat = new THREE.Matrix4().makeRotationFromEuler(tilt)
    cyl.applyMatrix4(mat)
    const trueAxis = new THREE.Vector3(0, 1, 0).applyMatrix4(mat).normalize()
    const rimDir = new THREE.Vector3(1, 0, 0).applyMatrix4(mat).normalize()
    const pointNearTopRim = trueAxis
      .clone()
      .multiplyScalar(10)
      .addScaledVector(rimDir, 9.8)

    const traced = traceSharpEdgeLoopNearPoint(cyl, pointNearTopRim, 2.0)
    expect(traced).not.toBeNull()
    expect(traced!.isClosed).toBe(true)
    expect(traced!.loopPoints.length).toBeGreaterThanOrEqual(10)
    expect(Math.abs(traced!.normal.dot(trueAxis))).toBeGreaterThan(0.98)
    cyl.dispose()
  })
})
