import * as THREE from "three"
import type { ArrayAxis, ArrayParams, SceneObject } from "../types/editor"
import { descendantsOf, worldMatrixOf } from "../utils/objectGroups"
import { ensureBoundingBox } from "./meshBvh"

export const MAX_ARRAY_COPIES = 120

export interface ArrayCopyTransform {
  index: number
  /** World-space delta matrix in millimeters (`targetWorld = deltaMatrix * sourceWorld`). */
  deltaMatrix: THREE.Matrix4
}

export interface ArrayComputeResult {
  copies: ArrayCopyTransform[]
  totalRequestedCopies: number
  capped: boolean
  pivotWorldMm?: THREE.Vector3
  axisDirWorld?: THREE.Vector3
  radiusMm?: number
  linearEndWorldMm?: THREE.Vector3
}

export interface SelectionBoundsMm {
  centerMm: THREE.Vector3
  sizeMm: THREE.Vector3
  localSizeMm?: THREE.Vector3
  singleWorldQuat?: THREE.Quaternion
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.max(min, Math.min(max, Math.round(value)))
}

function axisVector(axis: ArrayAxis): THREE.Vector3 {
  if (axis === "x") return new THREE.Vector3(1, 0, 0)
  if (axis === "y") return new THREE.Vector3(0, 1, 0)
  return new THREE.Vector3(0, 0, 1)
}

export function radialPlaneBasis(axis: ArrayAxis): {
  u: THREE.Vector3
  v: THREE.Vector3
} {
  if (axis === "x") {
    return {
      u: new THREE.Vector3(0, -1, 0),
      v: new THREE.Vector3(0, 0, -1),
    }
  }
  if (axis === "y") {
    return {
      u: new THREE.Vector3(-1, 0, 0),
      v: new THREE.Vector3(0, 0, -1),
    }
  }
  return {
    u: new THREE.Vector3(-1, 0, 0),
    v: new THREE.Vector3(0, -1, 0),
  }
}

function stepForAxis(
  count: number,
  size: number,
  offset: number,
  spacingMode: ArrayParams["spacingMode"]
): number {
  if (spacingMode === "step") return offset
  if (spacingMode === "total") {
    return count > 1 ? offset / (count - 1) : 0
  }
  // gap mode: 0 places copies flush edge-to-edge; negative reverses direction
  if (offset < 0) return -(size + Math.abs(offset))
  return size + offset
}

export function computeArrayTransforms(input: {
  boundsCenterWorldMm: THREE.Vector3
  boundsSizeWorldMm: THREE.Vector3
  localSizeMm?: THREE.Vector3
  sourceWorldQuaternion?: THREE.Quaternion
  params: ArrayParams
}): ArrayComputeResult {
  const {
    boundsCenterWorldMm,
    boundsSizeWorldMm,
    localSizeMm,
    sourceWorldQuaternion,
    params,
  } = input

  if (params.mode === "off") {
    return { copies: [], totalRequestedCopies: 0, capped: false }
  }

  if (params.mode === "linear") {
    const count = clampInt(params.linearCount, 2, 64)
    const totalRequestedCopies = Math.max(0, count - 1)
    const vec = params.linearOffsetMm
    const isStep = params.linearSpacingMode === "step"
    const stepX = isStep ? vec.x : vec.x / (count - 1)
    const stepY = isStep ? vec.y : vec.y / (count - 1)
    const stepZ = isStep ? vec.z : vec.z / (count - 1)

    const copies: ArrayCopyTransform[] = []
    let capped = false

    for (let i = 1; i < count; i++) {
      if (copies.length >= MAX_ARRAY_COPIES) {
        capped = true
        break
      }
      copies.push({
        index: i,
        deltaMatrix: new THREE.Matrix4().makeTranslation(
          i * stepX,
          i * stepY,
          i * stepZ
        ),
      })
    }

    const linearEndWorldMm = new THREE.Vector3(
      boundsCenterWorldMm.x + stepX * (count - 1),
      boundsCenterWorldMm.y + stepY * (count - 1),
      boundsCenterWorldMm.z + stepZ * (count - 1)
    )

    return { copies, totalRequestedCopies, capped, linearEndWorldMm }
  }

  if (params.mode === "grid") {
    const countX = clampInt(params.countX, 1, 50)
    const countY = clampInt(params.countY, 1, 50)
    const countZ = clampInt(params.countZ, 1, 20)
    const totalRequestedCopies = Math.max(0, countX * countY * countZ - 1)
    if (totalRequestedCopies === 0) {
      return { copies: [], totalRequestedCopies: 0, capped: false }
    }

    const useLocal = params.space === "local" && Boolean(localSizeMm)
    const size = useLocal ? localSizeMm! : boundsSizeWorldMm

    const stepX = stepForAxis(countX, size.x, params.offsetMm.x, params.spacingMode)
    const stepY = stepForAxis(countY, size.y, params.offsetMm.y, params.spacingMode)
    const stepZ = stepForAxis(countZ, size.z, params.offsetMm.z, params.spacingMode)

    const copies: ArrayCopyTransform[] = []
    let capped = false

    outer: for (let iz = 0; iz < countZ; iz++) {
      for (let iy = 0; iy < countY; iy++) {
        for (let ix = 0; ix < countX; ix++) {
          if (ix === 0 && iy === 0 && iz === 0) continue
          if (copies.length >= MAX_ARRAY_COPIES) {
            capped = true
            break outer
          }
          let dx = ix * stepX
          const dy = iy * stepY
          const dz = iz * stepZ
          if (params.stagger && countX > 1 && countY > 1 && iy % 2 === 1) {
            dx += 0.5 * stepX
          }
          const delta = new THREE.Vector3(dx, dy, dz)
          if (params.space === "local" && sourceWorldQuaternion) {
            delta.applyQuaternion(sourceWorldQuaternion)
          }
          copies.push({
            index: copies.length + 1,
            deltaMatrix: new THREE.Matrix4().makeTranslation(delta.x, delta.y, delta.z),
          })
        }
      }
    }

    return { copies, totalRequestedCopies, capped }
  }

  // radial mode
  const radialCount = clampInt(params.radialCount, 2, 64)
  const totalRequestedCopies = Math.max(0, radialCount - 1)
  const rawAngle = Number.isFinite(params.radialAngleDeg) ? params.radialAngleDeg : 360
  const clampedAngle = Math.max(-360, Math.min(360, rawAngle))
  const angleDeg = Math.abs(clampedAngle) < 1 ? 360 : clampedAngle
  const axisDir = axisVector(params.radialAxis)
  const requestedRadius = Number.isFinite(params.radialRadiusMm)
    ? Math.max(0, Math.min(1000, params.radialRadiusMm))
    : 0
  const helixStep = Number.isFinite(params.radialHelixMm) ? params.radialHelixMm : 0

  let pivot: THREE.Vector3
  let effectiveRadius: number

  if (params.radialPivot === "plateCenter") {
    pivot = new THREE.Vector3(
      params.radialAxis === "x" ? boundsCenterWorldMm.x : 0,
      params.radialAxis === "y" ? boundsCenterWorldMm.y : 0,
      params.radialAxis === "z" ? boundsCenterWorldMm.z : 0
    )
    effectiveRadius = boundsCenterWorldMm.distanceTo(pivot)
  } else {
    const { u, v } = radialPlaneBasis(params.radialAxis)
    const dirRad = THREE.MathUtils.degToRad(params.radialDirDeg ?? 0)
    const perp = u
      .clone()
      .multiplyScalar(Math.cos(dirRad))
      .addScaledVector(v, Math.sin(dirRad))
    pivot = boundsCenterWorldMm.clone().addScaledVector(perp, requestedRadius)
    effectiveRadius = requestedRadius
  }

  const isFullCircle = Math.abs(Math.abs(angleDeg) - 360) < 1e-4
  const stepDeg = isFullCircle
    ? angleDeg / radialCount
    : angleDeg / Math.max(1, radialCount - 1)

  const copies: ArrayCopyTransform[] = []
  let capped = false

  const tNegPivot = new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z)
  const tPivot = new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z)

  for (let i = 1; i < radialCount; i++) {
    if (copies.length >= MAX_ARRAY_COPIES) {
      capped = true
      break
    }
    const theta = THREE.MathUtils.degToRad(i * stepDeg)
    const qRot = new THREE.Quaternion().setFromAxisAngle(axisDir, theta)
    const helixOffset = axisDir.clone().multiplyScalar(i * helixStep)

    let deltaMatrix: THREE.Matrix4
    if (params.radialRotateItems) {
      const mRot = new THREE.Matrix4().makeRotationFromQuaternion(qRot)
      const mHelix = new THREE.Matrix4().makeTranslation(
        helixOffset.x,
        helixOffset.y,
        helixOffset.z
      )
      deltaMatrix = new THREE.Matrix4()
        .multiplyMatrices(mHelix, tPivot)
        .multiply(mRot)
        .multiply(tNegPivot)
    } else {
      const rel = boundsCenterWorldMm.clone().sub(pivot).applyQuaternion(qRot)
      const newCenter = pivot.clone().add(rel).add(helixOffset)
      const delta = newCenter.sub(boundsCenterWorldMm)
      deltaMatrix = new THREE.Matrix4().makeTranslation(delta.x, delta.y, delta.z)
    }

    copies.push({
      index: i,
      deltaMatrix,
    })
  }

  return {
    copies,
    totalRequestedCopies,
    capped,
    pivotWorldMm: pivot,
    axisDirWorld: axisDir,
    radiusMm: effectiveRadius,
  }
}

export function computeSelectionBoundsMm(
  objects: SceneObject[],
  rootIds: string[]
): SelectionBoundsMm | null {
  if (!rootIds.length) return null
  const byId = new Map(objects.map((o) => [o.id, o]))
  const worldBox = new THREE.Box3()
  const corner = new THREE.Vector3()
  let hasBounds = false

  const includeMeshBox = (obj: SceneObject) => {
    if (!obj.geometry) return
    ensureBoundingBox(obj.geometry)
    const bb = obj.geometry.boundingBox
    if (!bb || bb.isEmpty()) return
    const mat = worldMatrixOf(objects, obj)
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          corner.set(
            ix ? bb.max.x : bb.min.x,
            iy ? bb.max.y : bb.min.y,
            iz ? bb.max.z : bb.min.z
          )
          corner.applyMatrix4(mat)
          worldBox.expandByPoint(corner)
        }
      }
    }
    hasBounds = true
  }

  for (const id of rootIds) {
    const root = byId.get(id)
    if (!root || root.isGhostContext) continue
    if (root.isAssembly) {
      const desc = descendantsOf(objects, root.id)
      let includedAny = false
      for (const d of desc) {
        if (d.isAssembly || d.isGhostContext || !d.visible) continue
        includeMeshBox(d)
        includedAny = true
      }
      if (!includedAny) {
        const pos = new THREE.Vector3().setFromMatrixPosition(worldMatrixOf(objects, root))
        worldBox.expandByPoint(pos)
        hasBounds = true
      }
    } else {
      includeMeshBox(root)
    }
  }

  if (!hasBounds || worldBox.isEmpty()) {
    const first = rootIds.map((id) => byId.get(id)).find((o): o is SceneObject => Boolean(o))
    if (!first) return null
    const center = new THREE.Vector3().setFromMatrixPosition(worldMatrixOf(objects, first))
    return {
      centerMm: center,
      sizeMm: new THREE.Vector3(0, 0, 0),
    }
  }

  const centerMm = new THREE.Vector3()
  const sizeMm = new THREE.Vector3()
  worldBox.getCenter(centerMm)
  worldBox.getSize(sizeMm)

  let localSizeMm: THREE.Vector3 | undefined
  let singleWorldQuat: THREE.Quaternion | undefined

  if (rootIds.length === 1) {
    const root = byId.get(rootIds[0])
    if (root && !root.isGhostContext) {
      const worldMat = worldMatrixOf(objects, root)
      const pos = new THREE.Vector3()
      const quat = new THREE.Quaternion()
      const scl = new THREE.Vector3()
      worldMat.decompose(pos, quat, scl)
      singleWorldQuat = quat
      if (!root.isAssembly && root.geometry) {
        ensureBoundingBox(root.geometry)
        const bb = root.geometry.boundingBox
        if (bb && !bb.isEmpty()) {
          localSizeMm = new THREE.Vector3(
            (bb.max.x - bb.min.x) * Math.abs(scl.x),
            (bb.max.y - bb.min.y) * Math.abs(scl.y),
            (bb.max.z - bb.min.z) * Math.abs(scl.z)
          )
        }
      } else {
        localSizeMm = sizeMm.clone()
      }
    }
  }

  return {
    centerMm,
    sizeMm,
    localSizeMm,
    singleWorldQuat,
  }
}
