import * as THREE from "three"
import { SceneObject } from "../types/editor"
import { ensureBoundingBox } from "../three/meshBvh"
import { descendantMeshIds, worldMatrixOf } from "./objectGroups"

/**
 * Returns true when an object's world XY bounding box lies completely outside
 * the build plate rectangle [-gridSizeCm*5, gridSizeCm*5] x [-gridDepthCm*5, gridDepthCm*5].
 * Objects with partial overlap remain on the plate; objects without computable bounds
 * (e.g. empty assemblies) default to staying on the plate.
 */
export function isObjectOutsidePlate(
  allObjects: SceneObject[],
  object: SceneObject,
  gridSizeCm: number,
  gridDepthCm: number = gridSizeCm,
  toleranceMm = 0.01,
  objectsById?: Map<string, SceneObject>
): boolean {
  const halfX = (gridSizeCm * 10) / 2
  const halfY = (gridDepthCm * 10) / 2
  if (!(halfX > 0 && halfY > 0)) return false

  const byId = objectsById ?? new Map(allObjects.map((item) => [item.id, item]))
  const meshIds = object.isAssembly
    ? descendantMeshIds(allObjects, object.id)
    : [object.id]

  const box = new THREE.Box3()
  let hasBounds = false

  for (const id of meshIds) {
    const item = byId.get(id)
    if (!item || item.isAssembly) continue
    const localBox = ensureBoundingBox(item.geometry)
    if (!localBox) continue
    box.union(localBox.clone().applyMatrix4(worldMatrixOf(allObjects, item)))
    hasBounds = true
  }

  if (!hasBounds) return false

  return (
    box.max.x < -halfX - toleranceMm ||
    box.min.x > halfX + toleranceMm ||
    box.max.y < -halfY - toleranceMm ||
    box.min.y > halfY + toleranceMm
  )
}

export function partitionObjectsByPlate(
  allObjects: SceneObject[],
  visibleObjects: SceneObject[],
  gridSizeCm: number,
  gridDepthCm: number = gridSizeCm
): { onPlate: SceneObject[]; outside: SceneObject[] } {
  const onPlate: SceneObject[] = []
  const outside: SceneObject[] = []
  if (!(gridSizeCm > 0 && gridDepthCm > 0)) {
    return { onPlate: visibleObjects, outside }
  }
  const byId = new Map(allObjects.map((item) => [item.id, item]))
  for (const obj of visibleObjects) {
    if (
      isObjectOutsidePlate(
        allObjects,
        obj,
        gridSizeCm,
        gridDepthCm,
        0.01,
        byId
      )
    ) {
      outside.push(obj)
    } else {
      onPlate.push(obj)
    }
  }
  return { onPlate, outside }
}
