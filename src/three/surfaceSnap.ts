import * as THREE from "three"
import type { Vec3 } from "../types/editor"
import { withFirstHitOnly } from "./meshBvh"

export interface SurfaceSnapHit {
  point: THREE.Vector3
  normal: THREE.Vector3
  targetMesh: THREE.Mesh | null
  isBuildPlate: boolean
}

export interface SurfaceSnapSession {
  startedOnHorizontal: boolean
  horizontal: boolean
  horizontalRef: THREE.Vector3 | null
  wallRef: THREE.Vector3 | null
  wallRoll: number
  activeNormal: THREE.Vector3
  pendingCrease: { normal: THREE.Vector3; startX: number; startY: number } | null
}

export interface SurfaceSnapStepOptions {
  clientX?: number
  clientY?: number
  skipCreaseHysteresis?: boolean
}

export interface SurfaceSnapStepResult {
  point: THREE.Vector3
  orientation: {
    right: THREE.Vector3
    up: THREE.Vector3
    normal: THREE.Vector3
    quaternion: THREE.Quaternion
    rotDeg: Vec3
  }
}

export interface SurfaceProbeHit {
  point: THREE.Vector3
  normal: THREE.Vector3
  distance: number
}

const WORLD_UP = new THREE.Vector3(0, 0, 1)
const FALLBACK_UP = new THREE.Vector3(0, 1, 0)
const LOCAL_RIGHT = new THREE.Vector3(1, 0, 0)
const LOCAL_NORMAL = new THREE.Vector3(0, 0, 1)
const PLATE_NORMAL = new THREE.Vector3(0, 0, 1)
const BUILD_PLANE = new THREE.Plane(PLATE_NORMAL, 0)

const HORIZONTAL_START_NZ = 0.9659 // ~15°
const HORIZONTAL_EXIT_NZ = 0.9455 // ~19°
const HORIZONTAL_ENTER_NZ = 0.9848 // ~10°
const CREASE_DOT = 0.7
const CREASE_SAME_DOT = 0.85
const CREASE_CONFIRM_PX = 8
const NORMAL_NOISE_DOT = 0.9999
const DEFAULT_MAX_PLATE_MM = 2500

const _normalMat = new THREE.Matrix3()
const _basisMat = new THREE.Matrix4()
const _invMat = new THREE.Matrix4()
const _tmpQuat = new THREE.Quaternion()
const _tmpVec = new THREE.Vector3()
const _euler = new THREE.Euler(0, 0, 0, "ZYX")
const _probeRay = new THREE.Raycaster()
const _probeDir = new THREE.Vector3()
const _probeOrigin = new THREE.Vector3()
const _nPlus = new THREE.Vector3()
const _nMinus = new THREE.Vector3()

const cleanZero = (deg: number) => (Math.abs(deg) < 1e-6 ? 0 : deg)

function quatToEulerDeg(q: THREE.Quaternion): Vec3 {
  _euler.setFromQuaternion(q, "ZYX")
  return {
    x: cleanZero(THREE.MathUtils.radToDeg(_euler.x)),
    y: cleanZero(THREE.MathUtils.radToDeg(_euler.y)),
    z: cleanZero(THREE.MathUtils.radToDeg(_euler.z)),
  }
}

function normalizeOrPlate(v: THREE.Vector3, out = new THREE.Vector3()): THREE.Vector3 {
  out.copy(v)
  return out.lengthSq() < 1e-12 ? out.copy(PLATE_NORMAL) : out.normalize()
}

function wallRight(n: THREE.Vector3): THREE.Vector3 {
  const r = new THREE.Vector3().crossVectors(WORLD_UP, n)
  return r.lengthSq() < 1e-8
    ? r.crossVectors(FALLBACK_UP, n).normalize()
    : r.normalize()
}

function projectRight(ref: THREE.Vector3, n: THREE.Vector3): THREE.Vector3 {
  const r = ref.clone().addScaledVector(n, -ref.dot(n))
  return r.lengthSq() < 1e-8 ? wallRight(n) : r.normalize()
}

export function createSurfaceSnapSession(
  startWorldQuat: THREE.Quaternion
): SurfaceSnapSession {
  const startRight = LOCAL_RIGHT.clone().applyQuaternion(startWorldQuat).normalize()
  const startNormal = LOCAL_NORMAL.clone().applyQuaternion(startWorldQuat).normalize()
  const startedOnHorizontal = Math.abs(startNormal.z) >= HORIZONTAL_START_NZ

  let horizontalRef: THREE.Vector3 | null = null
  let wallRef: THREE.Vector3 | null = null
  let wallRoll = 0

  if (startedOnHorizontal) {
    horizontalRef = startRight
  } else {
    wallRef = wallRight(startNormal)
    const wallUp = new THREE.Vector3().crossVectors(startNormal, wallRef).normalize()
    wallRoll = Math.atan2(startRight.dot(wallUp), startRight.dot(wallRef))
  }

  return {
    startedOnHorizontal,
    horizontal: startedOnHorizontal,
    horizontalRef,
    wallRef,
    wallRoll,
    activeNormal: startNormal,
    pendingCrease: null,
  }
}

export function stepSurfaceSnapSession(
  session: SurfaceSnapSession,
  hit: { point: THREE.Vector3; normal: THREE.Vector3; isBuildPlate?: boolean },
  options?: SurfaceSnapStepOptions
): SurfaceSnapStepResult | null {
  const rawNormal = normalizeOrPlate(hit.normal)
  const { clientX, clientY, skipCreaseHysteresis } = options ?? {}

  if (
    !hit.isBuildPlate &&
    !skipCreaseHysteresis &&
    clientX !== undefined &&
    clientY !== undefined &&
    rawNormal.dot(session.activeNormal) < CREASE_DOT
  ) {
    const p = session.pendingCrease
    if (!p || rawNormal.dot(p.normal) < CREASE_SAME_DOT) {
      session.pendingCrease = { normal: rawNormal, startX: clientX, startY: clientY }
      return null
    }
    if (Math.hypot(clientX - p.startX, clientY - p.startY) < CREASE_CONFIRM_PX) {
      return null
    }
  }
  session.pendingCrease = null

  const n =
    rawNormal.dot(session.activeNormal) > NORMAL_NOISE_DOT
      ? session.activeNormal.clone()
      : session.activeNormal.copy(rawNormal).clone()

  if (session.horizontal && Math.abs(n.z) < HORIZONTAL_EXIT_NZ) {
    session.horizontal = false
  } else if (!session.horizontal && Math.abs(n.z) > HORIZONTAL_ENTER_NZ) {
    session.horizontal = true
  }

  let ref: THREE.Vector3
  let roll: number
  if (session.horizontal) {
    ref = (session.startedOnHorizontal ? session.horizontalRef : session.wallRef) ?? LOCAL_RIGHT
    roll = session.startedOnHorizontal ? 0 : session.wallRoll
  } else {
    ref = wallRight(n)
    session.wallRef = ref
    roll = session.wallRoll
  }

  const baseR = projectRight(ref, n)
  const baseU = new THREE.Vector3().crossVectors(n, baseR).normalize()
  const right = roll
    ? baseR.multiplyScalar(Math.cos(roll)).addScaledVector(baseU, Math.sin(roll)).normalize()
    : baseR
  const up = new THREE.Vector3().crossVectors(n, right).normalize()
  const quaternion = new THREE.Quaternion().setFromRotationMatrix(_basisMat.makeBasis(right, up, n))

  return {
    point: hit.point.clone(),
    orientation: { right, up, normal: n, quaternion, rotDeg: quatToEulerDeg(quaternion) },
  }
}

export function computeWorldFaceNormal(
  faceNormal: THREE.Vector3,
  normalMatrix: THREE.Matrix3,
  rayDirection: THREE.Vector3,
  out = new THREE.Vector3()
): THREE.Vector3 {
  out.copy(faceNormal).applyMatrix3(normalMatrix)
  normalizeOrPlate(out, out)
  return out.dot(rayDirection) > 0 ? out.negate() : out
}

export function raycastSurfaceSnapTarget(
  raycaster: THREE.Raycaster,
  targetMeshes: THREE.Object3D[],
  maxPlateRangeMm = DEFAULT_MAX_PLATE_MM
): SurfaceSnapHit | null {
  if (targetMeshes.length > 0) {
    const hits = withFirstHitOnly(raycaster, () =>
      raycaster.intersectObjects(targetMeshes, false)
    )
    if (hits.length > 0) {
      const hit = hits[0]
      const targetMesh = hit.object as THREE.Mesh
      const normal = hit.face
        ? computeWorldFaceNormal(
            hit.face.normal,
            _normalMat.getNormalMatrix(targetMesh.matrixWorld),
            raycaster.ray.direction
          )
        : PLATE_NORMAL.clone().multiplyScalar(raycaster.ray.direction.z > 0 ? -1 : 1)
      return { point: hit.point.clone(), normal, targetMesh, isBuildPlate: false }
    }
  }

  if (Math.abs(raycaster.ray.direction.z) <= 1e-3) return null
  if (!raycaster.ray.intersectPlane(BUILD_PLANE, _tmpVec)) return null
  if (_tmpVec.length() > maxPlateRangeMm) return null
  _tmpVec.z = 0
  return {
    point: _tmpVec.clone(),
    normal: PLATE_NORMAL.clone(),
    targetMesh: null,
    isBuildPlate: true,
  }
}

export function worldPoseToLocalTransform(
  worldPosMm: THREE.Vector3,
  worldQuat: THREE.Quaternion,
  parentObject?: THREE.Object3D | null
): { pos: Vec3; rot: Vec3 } {
  if (!parentObject || parentObject instanceof THREE.Scene) {
    return {
      pos: { x: worldPosMm.x / 10, y: worldPosMm.y / 10, z: worldPosMm.z / 10 },
      rot: quatToEulerDeg(worldQuat),
    }
  }
  parentObject.updateMatrixWorld(true)
  _tmpVec.copy(worldPosMm).applyMatrix4(_invMat.copy(parentObject.matrixWorld).invert())
  parentObject.getWorldQuaternion(_tmpQuat)
  _tmpQuat.invert().multiply(worldQuat)
  return {
    pos: { x: _tmpVec.x / 10, y: _tmpVec.y / 10, z: _tmpVec.z / 10 },
    rot: quatToEulerDeg(_tmpQuat),
  }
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
  const { hitPoint, hitNormal, textRight, epsMm, probeOffsetMm, plusHit, minusHit, textThicknessMm } = params
  if (!plusHit || !minusHit || epsMm <= 1e-4) return 0
  if (
    Math.abs(plusHit.distance - probeOffsetMm) >= epsMm * 1.5 ||
    Math.abs(minusHit.distance - probeOffsetMm) >= epsMm * 1.5
  ) return 0

  const nPlus = _nPlus.copy(plusHit.normal).normalize()
  const nMinus = _nMinus.copy(minusHit.normal).normalize()
  if (nPlus.dot(hitNormal) < 0.78 || nMinus.dot(hitNormal) < 0.78) return 0

  const dPlus = nPlus.dot(textRight)
  const dMinus = -nMinus.dot(textRight)
  if (dPlus * dMinus <= 0) return 0

  const maxAbs = Math.max(Math.abs(dPlus), Math.abs(dMinus))
  if (maxAbs < 1e-6 || Math.min(Math.abs(dPlus), Math.abs(dMinus)) / maxAbs < 0.55) return 0

  const dSum = dPlus + dMinus
  if (Math.abs(dSum) < 0.03) return 0

  const rawR = (2 * epsMm) / dSum
  if (!Number.isFinite(rawR)) return 0

  const expectedSag = -(epsMm * epsMm) / (2 * rawR)
  const sagTol = Math.max(0.6, Math.abs(expectedSag) * 1.8)
  const offPlus = _tmpVec.copy(plusHit.point).sub(hitPoint).dot(hitNormal)
  const offMinus = _nPlus.copy(minusHit.point).sub(hitPoint).dot(hitNormal)
  if (Math.abs(offPlus - expectedSag) > sagTol || Math.abs(offMinus - expectedSag) > sagTol) return 0

  const minR = Math.max(8, textThicknessMm * 2 + 2)
  const absR = Math.min(400, Math.max(minR, Math.abs(rawR)))
  return Math.round((rawR >= 0 ? absR : -absR) * 2) / 2
}

export function probeSurfaceBendRadiusMm(params: {
  targetMesh: THREE.Mesh
  hitPoint: THREE.Vector3
  hitNormal: THREE.Vector3
  textRight: THREE.Vector3
  sizeMm: number
  textThicknessMm: number
}): number {
  const { targetMesh, hitPoint, hitNormal, textRight, sizeMm, textThicknessMm } = params
  const epsMm = Math.max(1.5, Math.min(6, (sizeMm || 10) * 0.25))
  const probeOffsetMm = 20
  _probeDir.copy(hitNormal).negate()
  _normalMat.getNormalMatrix(targetMesh.matrixWorld)

  const castProbe = (sign: number, outNormal: THREE.Vector3): SurfaceProbeHit | null => {
    _probeOrigin.copy(hitPoint).addScaledVector(textRight, sign * epsMm).addScaledVector(hitNormal, probeOffsetMm)
    _probeRay.set(_probeOrigin, _probeDir)
    const hits = withFirstHitOnly(_probeRay, () => _probeRay.intersectObject(targetMesh, false))
    if (hits.length === 0 || !hits[0].face) return null
    return {
      point: hits[0].point,
      normal: computeWorldFaceNormal(hits[0].face.normal, _normalMat, _probeDir, outNormal),
      distance: hits[0].distance,
    }
  }

  return estimateSurfaceBendRadiusMm({
    hitPoint,
    hitNormal,
    textRight,
    epsMm,
    probeOffsetMm,
    plusHit: castProbe(1, _nPlus),
    minusHit: castProbe(-1, _nMinus),
    textThicknessMm,
  })
}
