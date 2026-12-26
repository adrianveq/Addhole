import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { DEFAULT_ARRAY_PARAMS, type ArrayParams } from "../types/editor"
import { computeArrayTransforms, MAX_ARRAY_COPIES } from "./arrayOps"

function makeParams(overrides: Partial<ArrayParams>): ArrayParams {
  return {
    ...DEFAULT_ARRAY_PARAMS,
    ...overrides,
    offsetMm: {
      ...DEFAULT_ARRAY_PARAMS.offsetMm,
      ...(overrides.offsetMm ?? {}),
    },
  }
}

function translationOf(mat: THREE.Matrix4): THREE.Vector3 {
  return new THREE.Vector3().setFromMatrixPosition(mat)
}

function rotationOf(mat: THREE.Matrix4): THREE.Quaternion {
  const pos = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  mat.decompose(pos, quat, scale)
  return quat
}

describe("computeArrayTransforms", () => {
  const center = new THREE.Vector3(0, 0, 10)
  const size = new THREE.Vector3(20, 10, 20)

  it("returns empty when mode is off", () => {
    const res = computeArrayTransforms({
      boundsCenterWorldMm: center,
      boundsSizeWorldMm: size,
      params: makeParams({ mode: "off" }),
    })
    expect(res.copies).toHaveLength(0)
    expect(res.totalRequestedCopies).toBe(0)
    expect(res.capped).toBe(false)
  })

  it("computes linear diagonal 3D vector in total (Span) and step modes", () => {
    const spanRes = computeArrayTransforms({
      boundsCenterWorldMm: center,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "linear",
        linearCount: 4,
        linearSpacingMode: "total",
        linearOffsetMm: { x: 60, y: 30, z: 15 },
      }),
    })
    expect(spanRes.totalRequestedCopies).toBe(3)
    expect(spanRes.copies).toHaveLength(3)
    expect(translationOf(spanRes.copies[0].deltaMatrix).toArray()).toEqual([20, 10, 5])
    expect(translationOf(spanRes.copies[1].deltaMatrix).toArray()).toEqual([40, 20, 10])
    expect(translationOf(spanRes.copies[2].deltaMatrix).toArray()).toEqual([60, 30, 15])
    expect(spanRes.linearEndWorldMm?.toArray()).toEqual([60, 30, 25])

    const stepRes = computeArrayTransforms({
      boundsCenterWorldMm: center,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "linear",
        linearCount: 3,
        linearSpacingMode: "step",
        linearOffsetMm: { x: 10, y: 10, z: 0 },
      }),
    })
    expect(stepRes.copies).toHaveLength(2)
    expect(translationOf(stepRes.copies[0].deltaMatrix).toArray()).toEqual([10, 10, 0])
    expect(translationOf(stepRes.copies[1].deltaMatrix).toArray()).toEqual([20, 20, 0])
  })

  it("computes grid 1D/2D/3D counts and skips origin index", () => {
    const res = computeArrayTransforms({
      boundsCenterWorldMm: center,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "grid",
        countX: 3,
        countY: 2,
        countZ: 2,
        spacingMode: "step",
        offsetMm: { x: 10, y: 20, z: 30 },
      }),
    })
    expect(res.totalRequestedCopies).toBe(11)
    expect(res.copies).toHaveLength(11)
    expect(res.capped).toBe(false)
    // First copy should be (1, 0, 0)
    expect(translationOf(res.copies[0].deltaMatrix).toArray()).toEqual([10, 0, 0])
    // Last copy should be (2, 1, 1)
    expect(translationOf(res.copies[10].deltaMatrix).toArray()).toEqual([20, 20, 30])
  })

  it("supports gap (including flush 0), step, and total spacing modes", () => {
    const flushGap = computeArrayTransforms({
      boundsCenterWorldMm: center,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "grid",
        countX: 3,
        countY: 1,
        countZ: 1,
        spacingMode: "gap",
        offsetMm: { x: 0, y: 0, z: 0 },
      }),
    })
    expect(translationOf(flushGap.copies[0].deltaMatrix).x).toBeCloseTo(20)
    expect(translationOf(flushGap.copies[1].deltaMatrix).x).toBeCloseTo(40)

    const positiveGap = computeArrayTransforms({
      boundsCenterWorldMm: center,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "grid",
        countX: 2,
        countY: 1,
        countZ: 1,
        spacingMode: "gap",
        offsetMm: { x: 5, y: 0, z: 0 },
      }),
    })
    expect(translationOf(positiveGap.copies[0].deltaMatrix).x).toBeCloseTo(25)

    const totalSpan = computeArrayTransforms({
      boundsCenterWorldMm: center,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "grid",
        countX: 5,
        countY: 1,
        countZ: 1,
        spacingMode: "total",
        offsetMm: { x: 100, y: 0, z: 0 },
      }),
    })
    expect(translationOf(totalSpan.copies[0].deltaMatrix).x).toBeCloseTo(25)
    expect(translationOf(totalSpan.copies[3].deltaMatrix).x).toBeCloseTo(100)
  })

  it("staggers odd Y rows by half X step", () => {
    const res = computeArrayTransforms({
      boundsCenterWorldMm: center,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "grid",
        countX: 2,
        countY: 2,
        countZ: 1,
        spacingMode: "step",
        offsetMm: { x: 20, y: 15, z: 0 },
        stagger: true,
      }),
    })
    // Copies: (1,0), (0,1), (1,1)
    expect(translationOf(res.copies[0].deltaMatrix).toArray()).toEqual([20, 0, 0])
    expect(translationOf(res.copies[1].deltaMatrix).toArray()).toEqual([10, 15, 0])
    expect(translationOf(res.copies[2].deltaMatrix).toArray()).toEqual([30, 15, 0])
  })

  it("applies local space orientation with rotated source quaternion", () => {
    const q90z = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 0, 1),
      Math.PI / 2
    )
    const res = computeArrayTransforms({
      boundsCenterWorldMm: center,
      boundsSizeWorldMm: size,
      localSizeMm: new THREE.Vector3(10, 20, 20),
      sourceWorldQuaternion: q90z,
      params: makeParams({
        mode: "grid",
        countX: 2,
        countY: 1,
        countZ: 1,
        spacingMode: "gap",
        offsetMm: { x: 5, y: 0, z: 0 },
        space: "local",
      }),
    })
    // Local step along X is 10 + 5 = 15, rotated +90 deg around Z -> (0, 15, 0)
    const t = translationOf(res.copies[0].deltaMatrix)
    expect(t.x).toBeCloseTo(0, 5)
    expect(t.y).toBeCloseTo(15, 5)
    expect(t.z).toBeCloseTo(0, 5)
  })

  it("computes radial 360° full circle evenly (6 items -> 60° apart, 5 copies)", () => {
    const src = new THREE.Vector3(25, 0, 10)
    const res = computeArrayTransforms({
      boundsCenterWorldMm: src,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "radial",
        radialCount: 6,
        radialAxis: "z",
        radialRadiusMm: 25,
        radialAngleDeg: 360,
        radialPivot: "radius",
        radialRotateItems: true,
        radialHelixMm: 0,
      }),
    })
    expect(res.copies).toHaveLength(5)
    expect(res.pivotWorldMm?.x).toBeCloseTo(0, 5)
    expect(res.pivotWorldMm?.y).toBeCloseTo(0, 5)
    expect(res.pivotWorldMm?.z).toBeCloseTo(10, 5)

    // Copy 1 rotated +60° around origin
    const moved1 = src.clone().applyMatrix4(res.copies[0].deltaMatrix)
    expect(moved1.x).toBeCloseTo(25 * Math.cos(Math.PI / 3), 4)
    expect(moved1.y).toBeCloseTo(25 * Math.sin(Math.PI / 3), 4)
    expect(moved1.z).toBeCloseTo(10, 4)

    // Rotation should be 60° around Z
    const angle = rotationOf(res.copies[0].deltaMatrix).angleTo(new THREE.Quaternion())
    expect(THREE.MathUtils.radToDeg(angle)).toBeCloseTo(60, 3)
  })

  it("computes radial 180° arc inclusive of endpoints (5 items -> 45° apart)", () => {
    const src = new THREE.Vector3(20, 0, 0)
    const res = computeArrayTransforms({
      boundsCenterWorldMm: src,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "radial",
        radialCount: 5,
        radialAxis: "z",
        radialRadiusMm: 20,
        radialAngleDeg: 180,
        radialPivot: "radius",
        radialRotateItems: true,
      }),
    })
    expect(res.copies).toHaveLength(4)
    const first = src.clone().applyMatrix4(res.copies[0].deltaMatrix)
    expect(first.x).toBeCloseTo(20 * Math.cos(Math.PI / 4), 4)
    expect(first.y).toBeCloseTo(20 * Math.sin(Math.PI / 4), 4)
    const last = src.clone().applyMatrix4(res.copies[3].deltaMatrix)
    expect(last.x).toBeCloseTo(-20, 4)
    expect(last.y).toBeCloseTo(0, 4)
  })

  it("supports radialRotateItems false, radius 0 spin-in-place, plateCenter pivot, and helix step", () => {
    const src = new THREE.Vector3(30, 0, 5)
    const noRotate = computeArrayTransforms({
      boundsCenterWorldMm: src,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "radial",
        radialCount: 4,
        radialAxis: "z",
        radialAngleDeg: 360,
        radialPivot: "plateCenter",
        radialRotateItems: false,
        radialHelixMm: 10,
      }),
    })
    expect(noRotate.radiusMm).toBeCloseTo(30, 4)
    expect(noRotate.pivotWorldMm?.toArray()).toEqual([0, 0, 5])
    const q1 = rotationOf(noRotate.copies[0].deltaMatrix)
    expect(THREE.MathUtils.radToDeg(q1.angleTo(new THREE.Quaternion()))).toBeCloseTo(0, 5)
    const p1 = src.clone().applyMatrix4(noRotate.copies[0].deltaMatrix)
    expect(p1.x).toBeCloseTo(0, 4)
    expect(p1.y).toBeCloseTo(30, 4)
    expect(p1.z).toBeCloseTo(15, 4)

    const spinInPlace = computeArrayTransforms({
      boundsCenterWorldMm: new THREE.Vector3(12, 34, 5),
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "radial",
        radialCount: 3,
        radialAxis: "z",
        radialRadiusMm: 0,
        radialAngleDeg: 360,
        radialPivot: "radius",
        radialRotateItems: true,
      }),
    })
    const spinPos = new THREE.Vector3(12, 34, 5).applyMatrix4(spinInPlace.copies[0].deltaMatrix)
    expect(spinPos.x).toBeCloseTo(12, 4)
    expect(spinPos.y).toBeCloseTo(34, 4)
    expect(spinPos.z).toBeCloseTo(5, 4)
    const spinAngle = rotationOf(spinInPlace.copies[0].deltaMatrix).angleTo(
      new THREE.Quaternion()
    )
    expect(THREE.MathUtils.radToDeg(spinAngle)).toBeCloseTo(120, 3)
  })

  it("supports radialDirDeg pivot offset rotation around Z", () => {
    const src = new THREE.Vector3(0, 20, 5)
    const res = computeArrayTransforms({
      boundsCenterWorldMm: src,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "radial",
        radialCount: 4,
        radialAxis: "z",
        radialRadiusMm: 20,
        radialAngleDeg: 360,
        radialPivot: "radius",
        radialDirDeg: 90,
      }),
    })
    expect(res.pivotWorldMm?.x).toBeCloseTo(0, 4)
    expect(res.pivotWorldMm?.y).toBeCloseTo(0, 4)
    expect(res.pivotWorldMm?.z).toBeCloseTo(5, 4)
  })

  it("caps copies at MAX_ARRAY_COPIES", () => {
    const res = computeArrayTransforms({
      boundsCenterWorldMm: center,
      boundsSizeWorldMm: size,
      params: makeParams({
        mode: "grid",
        countX: 20,
        countY: 10,
        countZ: 1,
        spacingMode: "step",
        offsetMm: { x: 10, y: 10, z: 0 },
      }),
    })
    expect(res.totalRequestedCopies).toBe(199)
    expect(res.copies).toHaveLength(MAX_ARRAY_COPIES)
    expect(res.capped).toBe(true)
  })
})
