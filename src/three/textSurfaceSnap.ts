import * as THREE from "three"

export interface EulerDegrees {
  x: number
  y: number
  z: number
}

export interface TextSnapBasis {
  right: THREE.Vector3
  up: THREE.Vector3
  normal: THREE.Vector3
}

export interface TextSnapOrientation extends TextSnapBasis {
  quaternion: THREE.Quaternion
  rotDeg: EulerDegrees
}

const WORLD_UP = new THREE.Vector3(0, 0, 1)
const FALLBACK_UP = new THREE.Vector3(0, 1, 0)
const LOCAL_RIGHT = new THREE.Vector3(1, 0, 0)
const LOCAL_NORMAL = new THREE.Vector3(0, 0, 1)
const PLATE_NORMAL = new THREE.Vector3(0, 0, 1)

function cleanZeroDeg(deg: number): number {
  return Math.abs(deg) < 1e-6 ? 0 : deg
}

export function computeCanonicalSurfaceBasis(
  normal: THREE.Vector3
): TextSnapBasis {
  const n = normal.clone()
  if (n.lengthSq() < 1e-12) {
    n.copy(PLATE_NORMAL)
  } else {
    n.normalize()
  }

  let up = WORLD_UP.clone().addScaledVector(n, -WORLD_UP.dot(n))
  if (up.lengthSq() < 1e-4) {
    up = FALLBACK_UP.clone().addScaledVector(n, -FALLBACK_UP.dot(n))
  }
  up.normalize()

  const right = new THREE.Vector3().crossVectors(up, n).normalize()
  up = new THREE.Vector3().crossVectors(n, right).normalize()

  return { right, up, normal: n }
}

export function extractTextSnapRollRad(rotDeg: EulerDegrees): number {
  const quat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(rotDeg.x),
      THREE.MathUtils.degToRad(rotDeg.y),
      THREE.MathUtils.degToRad(rotDeg.z),
      "ZYX"
    )
  )
  const currentRight = LOCAL_RIGHT.clone().applyQuaternion(quat).normalize()
  const currentNormal = LOCAL_NORMAL.clone().applyQuaternion(quat).normalize()
  const canonical = computeCanonicalSurfaceBasis(currentNormal)
  return Math.atan2(
    currentRight.dot(canonical.up),
    currentRight.dot(canonical.right)
  )
}

export function computeTextSnapOrientation(
  surfaceNormal: THREE.Vector3,
  rollRad = 0
): TextSnapOrientation {
  const canonical = computeCanonicalSurfaceBasis(surfaceNormal)
  const cosR = Math.cos(rollRad)
  const sinR = Math.sin(rollRad)
  const right = canonical.right
    .clone()
    .multiplyScalar(cosR)
    .addScaledVector(canonical.up, sinR)
    .normalize()
  const up = new THREE.Vector3()
    .crossVectors(canonical.normal, right)
    .normalize()

  const basisMat = new THREE.Matrix4().makeBasis(right, up, canonical.normal)
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(basisMat)
  const euler = new THREE.Euler().setFromQuaternion(quaternion, "ZYX")

  return {
    right,
    up,
    normal: canonical.normal,
    quaternion,
    rotDeg: {
      x: cleanZeroDeg(THREE.MathUtils.radToDeg(euler.x)),
      y: cleanZeroDeg(THREE.MathUtils.radToDeg(euler.y)),
      z: cleanZeroDeg(THREE.MathUtils.radToDeg(euler.z)),
    },
  }
}

export interface SurfaceProbeHit {
  point: THREE.Vector3
  normal: THREE.Vector3
  distance: number
}

export function estimateSurfaceBendRadiusMm(params: {
  hitPoint: THREE.Vector3
  hitNormal: THREE.Vector3
  textRight: THREE.Vector3
  epsMm: number
  probeOffsetMm: number
  plusHit: SurfaceProbeHit | null
  minusHit: SurfaceProbeHit | null
  textThicknessMm: number
}): number {
  const {
    hitPoint,
    hitNormal,
    textRight,
    epsMm,
    probeOffsetMm,
    plusHit,
    minusHit,
    textThicknessMm,
  } = params

  if (!plusHit || !minusHit || epsMm <= 1e-4) return 0
  if (
    Math.abs(plusHit.distance - probeOffsetMm) >= epsMm * 1.5 ||
    Math.abs(minusHit.distance - probeOffsetMm) >= epsMm * 1.5
  ) {
    return 0
  }

  const nPlus = plusHit.normal.clone().normalize()
  const nMinus = minusHit.normal.clone().normalize()

  // Smooth normals check (reject sharp corners / step edges)
  if (nPlus.dot(hitNormal) < 0.78 || nMinus.dot(hitNormal) < 0.78) {
    return 0
  }

  const dPlus = nPlus.dot(textRight)
  const dMinus = -nMinus.dot(textRight)

  // Both sides must curve in the same direction (reject flat-to-fillet asymmetry)
  if (dPlus * dMinus <= 0) return 0

  const absPlus = Math.abs(dPlus)
  const absMinus = Math.abs(dMinus)
  const maxAbs = Math.max(absPlus, absMinus)
  if (maxAbs < 1e-6) return 0
  const symmetry = Math.min(absPlus, absMinus) / maxAbs
  if (symmetry < 0.55) return 0

  const dSum = dPlus + dMinus
  if (Math.abs(dSum) < 0.03) return 0

  const rawR = (2 * epsMm) / dSum
  if (!Number.isFinite(rawR)) return 0

  // Verify arc sagitta consistency along hitNormal
  const expectedSag = -(epsMm * epsMm) / (2 * rawR)
  const offPlus = plusHit.point.clone().sub(hitPoint).dot(hitNormal)
  const offMinus = minusHit.point.clone().sub(hitPoint).dot(hitNormal)
  const sagTol = Math.max(0.6, Math.abs(expectedSag) * 1.8)
  if (
    Math.abs(offPlus - expectedSag) > sagTol ||
    Math.abs(offMinus - expectedSag) > sagTol
  ) {
    return 0
  }

  const minR = Math.max(8, textThicknessMm * 2 + 2)
  const maxR = 400
  const absR = Math.min(maxR, Math.max(minR, Math.abs(rawR)))
  const clamped = rawR >= 0 ? absR : -absR
  return Math.round(clamped * 2) / 2
}
