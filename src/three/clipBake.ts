import * as THREE from "three"
import type { SceneObject } from "../types/editor"
import {
  baseDimCmFromGeometry,
  clearedPrimitiveEdgeFields,
  getManifoldApi,
  subtractKeepingVoids,
  findConnectedComponents,
} from "./geometryOps"
import { tryFastWatertightRepair } from "./meshWatertight"

export type ClipAxis = "x" | "y" | "z"

/**
 * Permanently cuts the mesh along one world axis plane, matching the live
 * "Clip preview" (0% = full model; X/Y keep the high side, Z keeps the bottom).
 * Returns the object unchanged when nothing needs cutting or the CSG fails.
 */
export function bakeClipPlane(
  obj: SceneObject,
  axis: ClipAxis,
  pct: number,
  referenceBox?: THREE.Box3
): SceneObject {
  if (obj.isAssembly || !obj.geometry || Math.abs(pct) <= 0.01) return obj

  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(obj.pos.x * 10, obj.pos.y * 10, obj.pos.z * 10),
    new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        THREE.MathUtils.degToRad(obj.rot.x),
        THREE.MathUtils.degToRad(obj.rot.y),
        THREE.MathUtils.degToRad(obj.rot.z),
        "ZYX"
      )
    ),
    new THREE.Vector3(obj.scale.sx, obj.scale.sy, obj.scale.sz)
  )
  let box: THREE.Box3
  if (referenceBox && !referenceBox.isEmpty()) {
    box = referenceBox
  } else {
    obj.geometry.computeBoundingBox()
    const local = obj.geometry.boundingBox
    if (!local || local.isEmpty()) return obj
    box = local.clone().applyMatrix4(matrix)
  }
  const min = box.min[axis]
  const max = box.max[axis]
  if (Math.abs(max - min) < 1e-6) return obj

  const pad = 10
  const span = max - min
  const lowSide = axis === "z" ? pct < 0 : pct > 0
  const amount = (Math.abs(pct) / 100) * span
  const cut = lowSide ? min + amount : max - amount
  const from = lowSide ? min - pad : cut
  const to = lowSide ? cut : max + pad

  const center = box.getCenter(new THREE.Vector3())
  const size = box.getSize(new THREE.Vector3()).addScalar(pad * 2)
  center[axis] = (from + to) / 2
  size[axis] = Math.max(1e-3, to - from)

  const cutter = new THREE.BoxGeometry(size.x, size.y, size.z)
  cutter.translate(center.x, center.y, center.z)
  cutter.applyMatrix4(matrix.clone().invert())
  const plain = cutter.toNonIndexed()
  cutter.dispose()
  plain.deleteAttribute("normal")
  plain.deleteAttribute("uv")

  let result: THREE.BufferGeometry
  try {
    result = subtractKeepingVoids(obj.geometry, [{ geometry: plain }])
  } catch {
    plain.dispose()
    return obj
  }
  plain.dispose()

  const position = result.getAttribute("position")
  if (!position || position.count < 3) {
    result.dispose()
    return obj
  }
  const repaired = tryFastWatertightRepair(result, { manifoldApi: getManifoldApi() })
  if (repaired.repaired && repaired.geometry !== result) {
    result.dispose()
    result = repaired.geometry
  }
  result.computeVertexNormals()
  result.computeBoundingBox()
  result.computeBoundingSphere()
  return {
    ...obj,
    geometry: result,
    partCount: Math.max(1, findConnectedComponents(result).length),
    inflateBaseGeometry: undefined,
    inflateMm: undefined,
    deformBaseGeometry: undefined,
    deform: undefined,
    hollowBaseGeometry: undefined,
    hollowMm: undefined,
    hollowOpenTop: undefined,
    hollowOpenBottom: undefined,
    hollowOpenTopMm: undefined,
    hollowOpenBottomMm: undefined,
    bevelBaseGeometry: undefined,
    bevelModifiers: undefined,
    baseDim: baseDimCmFromGeometry(result),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}
