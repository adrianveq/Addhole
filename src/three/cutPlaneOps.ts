import * as THREE from "three"
import type { CutPlaneState, SceneObject } from "../types/editor"
import { objectLocalMatrix } from "../utils/objectGroups"
import {
  baseDimCmFromGeometry,
  clearedPrimitiveEdgeFields,
  findConnectedComponents,
  getManifoldApi,
  subtractKeepingVoids,
} from "./geometryOps"
import { tryFastWatertightRepair } from "./meshWatertight"

export function cutPlaneQuaternion(rot: { x: number; y: number; z: number }): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(rot.x),
      THREE.MathUtils.degToRad(rot.y),
      THREE.MathUtils.degToRad(rot.z),
      "ZYX"
    )
  )
}

export function cutPlaneFromState(state: CutPlaneState): THREE.Plane {
  const originMm = new THREE.Vector3(state.pos.x * 10, state.pos.y * 10, state.pos.z * 10)
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(cutPlaneQuaternion(state.rot)).normalize()
  return new THREE.Plane().setFromNormalAndCoplanarPoint(normal, originMm)
}

function makeHalfSpaceCutter(
  span: number,
  sideSign: 1 | -1,
  planeMatrix: THREE.Matrix4,
  objMatrixInv: THREE.Matrix4
): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(span, span, span)
  box.translate(0, 0, (sideSign * span) / 2)
  box.applyMatrix4(planeMatrix)
  box.applyMatrix4(objMatrixInv)
  const plain = box.toNonIndexed()
  box.dispose()
  plain.deleteAttribute("normal")
  plain.deleteAttribute("uv")
  return plain
}

function buildCutSceneObject(
  geom: THREE.BufferGeometry,
  objMatrix: THREE.Matrix4,
  source: SceneObject,
  suffix: string,
  uidFn: (prefix: string) => string
): SceneObject | null {
  const posAttr = geom.getAttribute("position")
  if (!posAttr || posAttr.count < 3) {
    geom.dispose()
    return null
  }
  const repaired = tryFastWatertightRepair(geom, { manifoldApi: getManifoldApi() })
  if (repaired.repaired && repaired.geometry !== geom) {
    geom.dispose()
    geom = repaired.geometry
  }
  geom.applyMatrix4(objMatrix)
  geom.computeBoundingBox()
  const bb = geom.boundingBox
  if (!bb || bb.isEmpty()) {
    geom.dispose()
    return null
  }
  const cx = (bb.min.x + bb.max.x) / 2
  const cy = (bb.min.y + bb.max.y) / 2
  const minZ = bb.min.z
  geom.translate(-cx, -cy, -minZ)
  geom.computeVertexNormals()
  geom.computeBoundingBox()
  geom.computeBoundingSphere()

  const baseName = source.name.replace(/\.[^/.]+$/, "")
  return {
    id: uidFn("cut"),
    name: suffix ? `${baseName} ${suffix}` : baseName,
    color: source.color,
    opacity: source.opacity ?? 1,
    materialType: source.materialType,
    isHole: source.isHole,
    partCount: Math.max(1, findConnectedComponents(geom).length),
    visible: source.visible,
    parentId: source.parentId ?? null,
    geometry: geom,
    baseDim: baseDimCmFromGeometry(geom),
    scale: { sx: 1, sy: 1, sz: 1 },
    pos: {
      x: Number((cx / 10).toFixed(2)),
      y: Number((cy / 10).toFixed(2)),
      z: Number((minZ / 10).toFixed(2)),
    },
    rot: { x: 0, y: 0, z: 0 },
    instanceGroupId: undefined,
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}

/**
 * Splits a single mesh SceneObject along a 3D plane using Manifold CSG.
 * Returns 1 or 2 closed manifold SceneObjects, or null if the cut fails or produces empty geometry.
 */
export function splitObjectByPlane(
  obj: SceneObject,
  state: CutPlaneState,
  uidFn: (prefix: string) => string,
  keepSide: "both" | "B" = "both",
  parentWorld?: THREE.Matrix4
): SceneObject[] | null {
  if (obj.isAssembly || !obj.geometry) return null

  const objLocalMatrix = objectLocalMatrix(obj)
  const objWorldMatrix = parentWorld
    ? parentWorld.clone().multiply(objLocalMatrix)
    : objLocalMatrix.clone()
  const objWorldMatrixInv = objWorldMatrix.clone().invert()

  obj.geometry.computeBoundingBox()
  const localBb = obj.geometry.boundingBox
  if (!localBb || localBb.isEmpty()) return null
  const worldBb = localBb.clone().applyMatrix4(objWorldMatrix)
  const span = Math.max(200, worldBb.getSize(new THREE.Vector3()).length() * 2 + 100)

  const planeMatrix = new THREE.Matrix4().compose(
    new THREE.Vector3(state.pos.x * 10, state.pos.y * 10, state.pos.z * 10),
    cutPlaneQuaternion(state.rot),
    new THREE.Vector3(1, 1, 1)
  )

  const results: SceneObject[] = []

  if (keepSide !== "B") {
    const cutterB = makeHalfSpaceCutter(span, -1, planeMatrix, objWorldMatrixInv)
    try {
      const geomA = subtractKeepingVoids(obj.geometry, [{ geometry: cutterB }])
      const itemA = buildCutSceneObject(geomA, objLocalMatrix, obj, "", uidFn)
      if (itemA) results.push(itemA)
    } catch {
      // Ignore empty/failed side
    } finally {
      cutterB.dispose()
    }
  }

  const cutterA = makeHalfSpaceCutter(span, 1, planeMatrix, objWorldMatrixInv)
  try {
    const geomB = subtractKeepingVoids(obj.geometry, [{ geometry: cutterA }])
    const itemB = buildCutSceneObject(
      geomB,
      objLocalMatrix,
      obj,
      keepSide === "B" ? "" : "2",
      uidFn
    )
    if (itemB) results.push(itemB)
  } catch {
    // Ignore empty/failed side
  } finally {
    cutterA.dispose()
  }

  return results.length > 0 ? results : null
}

function isCancelledError(err: unknown): boolean {
  return (
    err instanceof Error &&
    /cancel/i.test(err.message)
  )
}

/**
 * Async version of splitObjectByPlane that delegates subtraction to a worker-backed
 * function so progress and cancellation are supported.
 */
export async function splitObjectByPlaneAsync(
  obj: SceneObject,
  state: CutPlaneState,
  uidFn: (prefix: string) => string,
  subtractFn: (solid: THREE.BufferGeometry, hole: THREE.BufferGeometry) => Promise<THREE.BufferGeometry>,
  keepSide: "both" | "B" = "both",
  parentWorld?: THREE.Matrix4
): Promise<SceneObject[] | null> {
  if (obj.isAssembly || !obj.geometry) return null

  const objLocalMatrix = objectLocalMatrix(obj)
  const objWorldMatrix = parentWorld
    ? parentWorld.clone().multiply(objLocalMatrix)
    : objLocalMatrix.clone()
  const objWorldMatrixInv = objWorldMatrix.clone().invert()

  obj.geometry.computeBoundingBox()
  const localBb = obj.geometry.boundingBox
  if (!localBb || localBb.isEmpty()) return null
  const worldBb = localBb.clone().applyMatrix4(objWorldMatrix)
  const span = Math.max(200, worldBb.getSize(new THREE.Vector3()).length() * 2 + 100)

  const planeMatrix = new THREE.Matrix4().compose(
    new THREE.Vector3(state.pos.x * 10, state.pos.y * 10, state.pos.z * 10),
    cutPlaneQuaternion(state.rot),
    new THREE.Vector3(1, 1, 1)
  )

  const results: SceneObject[] = []

  if (keepSide !== "B") {
    const cutterB = makeHalfSpaceCutter(span, -1, planeMatrix, objWorldMatrixInv)
    try {
      const geomA = await subtractFn(obj.geometry, cutterB)
      const itemA = buildCutSceneObject(geomA, objLocalMatrix, obj, "", uidFn)
      if (itemA) results.push(itemA)
    } catch (err) {
      if (isCancelledError(err)) throw err
      // Ignore empty/failed side
    } finally {
      cutterB.dispose()
    }
  }

  const cutterA = makeHalfSpaceCutter(span, 1, planeMatrix, objWorldMatrixInv)
  try {
    const geomB = await subtractFn(obj.geometry, cutterA)
    const itemB = buildCutSceneObject(
      geomB,
      objLocalMatrix,
      obj,
      keepSide === "B" ? "" : "2",
      uidFn
    )
    if (itemB) results.push(itemB)
  } catch (err) {
    if (isCancelledError(err)) throw err
    // Ignore empty/failed side
  } finally {
    cutterA.dispose()
  }

  return results.length > 0 ? results : null
}

export interface LocalCutPiece {
  geometry: THREE.BufferGeometry
  localOffsetMm: THREE.Vector3
  suffix: string
}

function buildLocalCutPiece(
  geom: THREE.BufferGeometry,
  suffix: string
): LocalCutPiece | null {
  const posAttr = geom.getAttribute("position")
  if (!posAttr || posAttr.count < 3) {
    geom.dispose()
    return null
  }
  const repaired = tryFastWatertightRepair(geom, { manifoldApi: getManifoldApi() })
  if (repaired.repaired && repaired.geometry !== geom) {
    geom.dispose()
    geom = repaired.geometry
  }
  geom.computeBoundingBox()
  const bb = geom.boundingBox
  if (!bb || bb.isEmpty()) {
    geom.dispose()
    return null
  }
  const cx = (bb.min.x + bb.max.x) / 2
  const cy = (bb.min.y + bb.max.y) / 2
  const minZ = bb.min.z
  geom.translate(-cx, -cy, -minZ)
  geom.computeVertexNormals()
  geom.computeBoundingBox()
  geom.computeBoundingSphere()
  return {
    geometry: geom,
    localOffsetMm: new THREE.Vector3(cx, cy, minZ),
    suffix,
  }
}

/**
 * Splits `obj` along the cut plane and returns local-space geometry pieces
 * so the cut can be applied across all linked instances.
 */
export async function splitObjectByPlanePiecesAsync(
  obj: SceneObject,
  state: CutPlaneState,
  subtractFn: (solid: THREE.BufferGeometry, hole: THREE.BufferGeometry) => Promise<THREE.BufferGeometry>,
  keepSide: "both" | "B" = "both",
  parentWorld?: THREE.Matrix4
): Promise<LocalCutPiece[] | null> {
  if (obj.isAssembly || !obj.geometry) return null

  const objLocalMatrix = objectLocalMatrix(obj)
  const objWorldMatrix = parentWorld
    ? parentWorld.clone().multiply(objLocalMatrix)
    : objLocalMatrix.clone()
  const objWorldMatrixInv = objWorldMatrix.clone().invert()

  obj.geometry.computeBoundingBox()
  const localBb = obj.geometry.boundingBox
  if (!localBb || localBb.isEmpty()) return null
  const worldBb = localBb.clone().applyMatrix4(objWorldMatrix)
  const span = Math.max(200, worldBb.getSize(new THREE.Vector3()).length() * 2 + 100)

  const planeMatrix = new THREE.Matrix4().compose(
    new THREE.Vector3(state.pos.x * 10, state.pos.y * 10, state.pos.z * 10),
    cutPlaneQuaternion(state.rot),
    new THREE.Vector3(1, 1, 1)
  )

  const pieces: LocalCutPiece[] = []

  if (keepSide !== "B") {
    const cutterB = makeHalfSpaceCutter(span, -1, planeMatrix, objWorldMatrixInv)
    try {
      const geomA = await subtractFn(obj.geometry, cutterB)
      const pieceA = buildLocalCutPiece(geomA, "")
      if (pieceA) pieces.push(pieceA)
    } catch (err) {
      if (isCancelledError(err)) throw err
    } finally {
      cutterB.dispose()
    }
  }

  const cutterA = makeHalfSpaceCutter(span, 1, planeMatrix, objWorldMatrixInv)
  try {
    const geomB = await subtractFn(obj.geometry, cutterA)
    const pieceB = buildLocalCutPiece(geomB, keepSide === "B" ? "" : "2")
    if (pieceB) pieces.push(pieceB)
  } catch (err) {
    if (isCancelledError(err)) throw err
  } finally {
    cutterA.dispose()
  }

  return pieces.length > 0 ? pieces : null
}

function nextNumberedCutName(baseName: string, usedNames: Set<string>): string {
  const root = baseName.replace(/\s+\d+$/, "").trim() || baseName
  let n = 2
  while (usedNames.has(`${root} ${n}`)) {
    n++
  }
  const name = `${root} ${n}`
  usedNames.add(name)
  return name
}

/**
 * Applies local-space cut pieces to `source` and all sibling objects sharing its `instanceGroupId`.
 */
export function applyCutPiecesToInstances(
  objects: SceneObject[],
  source: SceneObject,
  pieces: LocalCutPiece[],
  uidFn: (prefix: string) => string
): { nextObjects: SceneObject[]; selectedResultIds: string[] } {
  const groupId = source.instanceGroupId
  const pieceGroupIds = pieces.map((_, idx) =>
    !groupId ? undefined : idx === 0 ? groupId : uidFn("inst")
  )
  const selectedResultIds: string[] = []
  const deg2rad = Math.PI / 180
  const usedNames = new Set(objects.map((o) => o.name))

  const nextObjects = objects.flatMap((o) => {
    const isMatch =
      o.id === source.id || (Boolean(groupId) && o.instanceGroupId === groupId)
    if (!isMatch) return [o]

    const rotQuat = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        o.rot.x * deg2rad,
        o.rot.y * deg2rad,
        o.rot.z * deg2rad,
        "ZYX"
      )
    )
    const baseName = o.name.replace(/\.[^/.]+$/, "")

    return pieces.map((piece, idx) => {
      const parentDeltaMm = piece.localOffsetMm
        .clone()
        .multiply(new THREE.Vector3(o.scale.sx, o.scale.sy, o.scale.sz))
        .applyQuaternion(rotQuat)
      const id = pieces.length === 1 ? o.id : uidFn("cut")
      if (o.id === source.id) selectedResultIds.push(id)

      const pieceName =
        idx === 0 ? baseName : nextNumberedCutName(baseName, usedNames)

      return {
        ...o,
        id,
        name: pieceName,
        geometry: piece.geometry,
        baseDim: baseDimCmFromGeometry(piece.geometry),
        partCount: Math.max(1, findConnectedComponents(piece.geometry).length),
        pos: {
          x: Number((o.pos.x + parentDeltaMm.x / 10).toFixed(2)),
          y: Number((o.pos.y + parentDeltaMm.y / 10).toFixed(2)),
          z: Number((o.pos.z + parentDeltaMm.z / 10).toFixed(2)),
        },
        instanceGroupId: pieceGroupIds[idx],
        primitiveKind: undefined,
        ...clearedPrimitiveEdgeFields(),
        inflateMm: undefined,
        inflateBaseGeometry: undefined,
        deform: undefined,
        deformBaseGeometry: undefined,
        clipSection: undefined,
        hollowMm: undefined,
        hollowOpenTop: undefined,
        hollowOpenBottom: undefined,
        hollowOpenTopMm: undefined,
        hollowOpenBottomMm: undefined,
        hollowBaseGeometry: undefined,
        bevelBaseGeometry: undefined,
        bevelModifiers: undefined,
      }
    })
  })

  return { nextObjects, selectedResultIds }
}
