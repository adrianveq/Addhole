import * as THREE from "three"
import type { SceneObject } from "../types/editor"
import {
  baseDimCmFromGeometry,
  clearedPrimitiveEdgeFields,
  evaluateCsgUnion,
  findConnectedComponents,
  inflateGeometry,
  signedVolumeAndCentroid,
} from "./geometryOps"
import { buildSdfInnerCore } from "./hollowSdf"

const HOLLOW_MIN_MM = 0.1
const HOLLOW_MAX_MM = 20
const HOLLOW_MIN_CAVITY_MM = 0.4

function geometrySignedVolume(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute | undefined
  if (!position) return 0
  return signedVolumeAndCentroid(position, geometry.getIndex()).volume
}

/** World up in scaled mesh space. This editor's vertical axis is +Z. */
function localUpInScaledSpace(rot: { x: number; y: number; z: number }): THREE.Vector3 {
  const quat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(rot.x),
      THREE.MathUtils.degToRad(rot.y),
      THREE.MathUtils.degToRad(rot.z),
      "ZYX"
    )
  )
  const up = new THREE.Vector3(0, 0, 1).applyQuaternion(quat.invert())
  if (up.lengthSq() < 1e-12) return new THREE.Vector3(0, 0, 1)
  return up.normalize()
}

function projectionRange(
  geometry: THREE.BufferGeometry,
  axis: THREE.Vector3
): { min: number; max: number } {
  const position = geometry.getAttribute("position")
  let min = Infinity
  let max = -Infinity
  if (!position) return { min: 0, max: 0 }
  const vertex = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    const distance = vertex.fromBufferAttribute(position, i).dot(axis)
    if (distance < min) min = distance
    if (distance > max) max = distance
  }
  return { min, max }
}

function extendInnerCoreUp(
  inner: THREE.BufferGeometry,
  outer: THREE.BufferGeometry,
  up: THREE.Vector3,
  margin: number
) {
  const position = inner.getAttribute("position") as THREE.BufferAttribute | undefined
  if (!position) return
  const innerRange = projectionRange(inner, up)
  const outerRange = projectionRange(outer, up)
  const span = innerRange.max - innerRange.min
  if (!(span > 1e-4)) return
  const scale = Math.max(1, (outerRange.max + margin - innerRange.min) / span)
  if (scale <= 1.001) return
  const vertex = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i)
    const distance = vertex.dot(up)
    const next = innerRange.min + (distance - innerRange.min) * scale
    vertex.addScaledVector(up, next - distance)
    position.setXYZ(i, vertex.x, vertex.y, vertex.z)
  }
  position.needsUpdate = true
  inner.computeVertexNormals()
  inner.computeBoundingBox()
  inner.computeBoundingSphere()
}

function extendInnerCoreDown(
  inner: THREE.BufferGeometry,
  outer: THREE.BufferGeometry,
  up: THREE.Vector3,
  margin: number
) {
  const position = inner.getAttribute("position") as THREE.BufferAttribute | undefined
  if (!position) return
  const innerRange = projectionRange(inner, up)
  const outerRange = projectionRange(outer, up)
  const span = innerRange.max - innerRange.min
  if (!(span > 1e-4)) return
  const scale = Math.max(1, (innerRange.max - outerRange.min + margin) / span)
  if (scale <= 1.001) return
  const vertex = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i)
    const distance = vertex.dot(up)
    const next = innerRange.max - (innerRange.max - distance) * scale
    vertex.addScaledVector(up, next - distance)
    position.setXYZ(i, vertex.x, vertex.y, vertex.z)
  }
  position.needsUpdate = true
  inner.computeVertexNormals()
  inner.computeBoundingBox()
  inner.computeBoundingSphere()
}

function maxSafeWallThickness(geometry: THREE.BufferGeometry): number {
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox
  if (!bounds || bounds.isEmpty()) return 0
  const minDim = Math.min(
    bounds.max.x - bounds.min.x,
    bounds.max.y - bounds.min.y,
    bounds.max.z - bounds.min.z
  )
  return Math.max(0, Math.min(minDim * 0.45, (minDim - HOLLOW_MIN_CAVITY_MM) / 2))
}

function insetFits(outer: THREE.BufferGeometry, inner: THREE.BufferGeometry): boolean {
  const outerVolume = geometrySignedVolume(outer)
  const innerVolume = geometrySignedVolume(inner)
  if (!(Math.abs(innerVolume) > 1e-3)) return false
  if (outerVolume !== 0 && innerVolume * outerVolume <= 0) return false
  if (Math.abs(innerVolume) >= Math.abs(outerVolume) * 0.985) return false
  outer.computeBoundingBox()
  inner.computeBoundingBox()
  const outerBounds = outer.boundingBox
  const innerBounds = inner.boundingBox
  if (!outerBounds || !innerBounds) return false
  const slop = 0.25
  return (
    innerBounds.min.x >= outerBounds.min.x - slop &&
    innerBounds.min.y >= outerBounds.min.y - slop &&
    innerBounds.min.z >= outerBounds.min.z - slop &&
    innerBounds.max.x <= outerBounds.max.x + slop &&
    innerBounds.max.y <= outerBounds.max.y + slop &&
    innerBounds.max.z <= outerBounds.max.z + slop
  )
}

function buildInnerCore(
  outer: THREE.BufferGeometry,
  thickness: number
): { geometry: THREE.BufferGeometry; thickness: number } | null {
  let current = Math.min(thickness, maxSafeWallThickness(outer))
  current = Math.round(current * 100) / 100
  if (current < 0.05) return null
  for (let attempt = 0; attempt < 8; attempt++) {
    const inner = inflateGeometry(outer, -current, 0.34)
    if (insetFits(outer, inner)) return { geometry: inner, thickness: current }
    inner.dispose()
    current = Math.round(current * 0.72 * 100) / 100
    if (current < 0.05) break
  }
  return null
}

function subtractCore(
  scaled: THREE.BufferGeometry,
  coreGeometry: THREE.BufferGeometry,
  thickness: number,
  up: THREE.Vector3,
  openTop: boolean,
  openBottom: boolean,
  isOrganic: boolean
): THREE.BufferGeometry | null {
  if (!isOrganic) {
    const cutMargin = Math.max(thickness, 1)
    if (openTop) {
      extendInnerCoreUp(coreGeometry, scaled, up, cutMargin)
    }
    if (openBottom) {
      extendInnerCoreDown(coreGeometry, scaled, up, cutMargin)
    }
  }

  let hollowed: THREE.BufferGeometry
  try {
    hollowed = evaluateCsgUnion(
      [{ geometry: scaled }],
      [{ geometry: coreGeometry }]
    )
  } catch {
    return null
  }

  const outerVolume = Math.abs(geometrySignedVolume(scaled))
  const hollowVolume = Math.abs(geometrySignedVolume(hollowed))
  const removed = outerVolume - hollowVolume
  if (
    !(
      hollowVolume > outerVolume * 0.01 &&
      removed > Math.max(0.5, outerVolume * 1e-4)
    )
  ) {
    hollowed.dispose()
    return null
  }
  return hollowed
}

function hollowScaledBase(
  obj: SceneObject,
  base: THREE.BufferGeometry,
  wallThicknessMm: number,
  openTop: boolean,
  openBottom: boolean
): { geometry: THREE.BufferGeometry; wallThicknessMm: number } {
  const requested = Math.min(
    HOLLOW_MAX_MM,
    Math.max(HOLLOW_MIN_MM, wallThicknessMm)
  )
  const { sx, sy, sz } = obj.scale
  const hasScale =
    Math.abs(sx - 1) > 1e-6 ||
    Math.abs(sy - 1) > 1e-6 ||
    Math.abs(sz - 1) > 1e-6
  const scalable =
    Math.abs(sx) > 1e-6 && Math.abs(sy) > 1e-6 && Math.abs(sz) > 1e-6
  const scaled = base.clone()
  if (hasScale && scalable) scaled.scale(sx, sy, sz)

  const up = localUpInScaledSpace(obj.rot)

  let hollowed: THREE.BufferGeometry | null = null
  let finalThickness = requested

  // Fast path: vertex-normal inset (exact sharp corners for simple primitives).
  // Skip for CSG-cut / imported / custom meshes where concave corners self-intersect.
  if (obj.primitiveKind) {
    const fastCore = buildInnerCore(scaled, requested)
    if (fastCore) {
      hollowed = subtractCore(
        scaled,
        fastCore.geometry,
        fastCore.thickness,
        up,
        openTop,
        openBottom,
        false
      )
      finalThickness = fastCore.thickness
      fastCore.geometry.dispose()
    }
  }

  // Fallback: SDF + Surface Nets for wavy, irregular, or self-intersecting meshes.
  if (!hollowed) {
    const sdfThickness = Math.round(Math.min(requested, maxSafeWallThickness(scaled)) * 100) / 100
    if (sdfThickness >= 0.05) {
      const sdfCore = buildSdfInnerCore(scaled, sdfThickness)
      if (sdfCore) {
        hollowed = subtractCore(
          scaled,
          sdfCore,
          sdfThickness,
          up,
          openTop,
          openBottom,
          true
        )
        finalThickness = sdfThickness
        sdfCore.dispose()
      }
    }
  }

  scaled.dispose()

  if (!hollowed) {
    throw new Error("Could not hollow this mesh. Try a thinner wall or remesh first.")
  }

  if (hasScale && scalable) hollowed.scale(1 / sx, 1 / sy, 1 / sz)
  hollowed.computeVertexNormals()
  hollowed.computeBoundingBox()
  hollowed.computeBoundingSphere()
  return { geometry: hollowed, wallThicknessMm: finalThickness }
}

export function applyHollowModifier(
  obj: SceneObject,
  wallThicknessMm: number,
  openTop: boolean,
  openBottom: boolean
): { object: SceneObject; wallThicknessMm: number; error?: string } {
  if (obj.isAssembly || !obj.geometry) {
    return {
      object: obj,
      wallThicknessMm: 0,
      error: "Select a single mesh to hollow.",
    }
  }
  const base = obj.hollowBaseGeometry ?? obj.geometry
  const rounded = Math.round(wallThicknessMm * 100) / 100
  if (rounded < 0.05) {
    if (obj.geometry !== base) obj.geometry.dispose()
    return {
      wallThicknessMm: 0,
      object: {
        ...obj,
        geometry: base,
        hollowBaseGeometry: undefined,
        hollowMm: undefined,
        hollowOpenTop: undefined,
        hollowOpenBottom: undefined,
        partCount: Math.max(1, findConnectedComponents(base).length),
      },
    }
  }
  try {
    const hollowed = hollowScaledBase(obj, base, rounded, openTop, openBottom)
    if (obj.geometry !== base) obj.geometry.dispose()
    return {
      wallThicknessMm: hollowed.wallThicknessMm,
      object: {
        ...obj,
        geometry: hollowed.geometry,
        hollowBaseGeometry: base,
        hollowMm: hollowed.wallThicknessMm,
        hollowOpenTop: openTop,
        hollowOpenBottom: openBottom,
        partCount: Math.max(1, findConnectedComponents(hollowed.geometry).length),
      },
    }
  } catch (error) {
    return {
      object: obj,
      wallThicknessMm: obj.hollowMm ?? 0,
      error: error instanceof Error ? error.message : "Could not hollow this mesh.",
    }
  }
}

export function bakeHollowModifier(obj: SceneObject): SceneObject {
  if (obj.isAssembly || !obj.hollowMm) return obj
  return {
    ...obj,
    hollowBaseGeometry: undefined,
    hollowMm: undefined,
    hollowOpenTop: undefined,
    hollowOpenBottom: undefined,
    baseDim: baseDimCmFromGeometry(obj.geometry),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}
