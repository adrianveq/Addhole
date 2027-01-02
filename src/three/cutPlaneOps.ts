import * as THREE from "three"
import type {
  CutConnectorConfig,
  CutConnectorPlacement,
  CutPlaneState,
  SceneObject,
} from "../types/editor"
import { objectLocalMatrix } from "../utils/objectGroups"
import {
  baseDimCmFromGeometry,
  clearedPrimitiveEdgeFields,
  findConnectedComponents,
  getManifoldApi,
  subtractKeepingVoids,
} from "./geometryOps"
import { tryFastWatertightRepair } from "./meshWatertight"
import { applyPlaneCutConnectorsToPieces } from "./planeCutConnectors"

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

export interface LocalCutPiece {
  geometry: THREE.BufferGeometry
  localOffsetMm: THREE.Vector3
  suffix: string
  /** True for standalone printable parts (e.g. dowels) built in true unscaled mm
   *  so they reset scale to 1 and rotation to 0 beside the cut object. */
  unscaledPart?: boolean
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

export interface PlaneCutConnectorApplyOptions {
  config: CutConnectorConfig
  placements: CutConnectorPlacement[]
  autoSizeMm: number
  autoHeightMm: number
  unionFn: (solidA: THREE.BufferGeometry, solidB: THREE.BufferGeometry) => Promise<THREE.BufferGeometry>
  intersectFn?: (solid: THREE.BufferGeometry, mask: THREE.BufferGeometry) => Promise<THREE.BufferGeometry>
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
  parentWorld?: THREE.Matrix4,
  connector?: PlaneCutConnectorApplyOptions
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
  const isPositive: boolean[] = []

  if (keepSide !== "B") {
    const cutterB = makeHalfSpaceCutter(span, -1, planeMatrix, objWorldMatrixInv)
    try {
      const geomA = await subtractFn(obj.geometry, cutterB)
      const pieceA = buildLocalCutPiece(geomA, "")
      if (pieceA) {
        pieces.push(pieceA)
        isPositive.push(true)
      }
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
    if (pieceB) {
      pieces.push(pieceB)
      isPositive.push(false)
    }
    } catch (err) {
      if (isCancelledError(err)) {
        for (const p of pieces) p.geometry.dispose()
        throw err
      }
    } finally {
      cutterA.dispose()
    }

  if (pieces.length === 0) return null

  if (
    connector &&
    connector.config.type !== "none" &&
    connector.placements.length > 0
  ) {
    try {
      await applyPlaneCutConnectorsToPieces(
        pieces,
        isPositive,
        state,
        connector.config,
        connector.placements,
        connector.autoSizeMm,
        connector.autoHeightMm,
        objWorldMatrixInv,
        obj.geometry,
        subtractFn,
        connector.unionFn,
        connector.intersectFn
      )
    } catch (err) {
      for (const p of pieces) p.geometry.dispose()
      throw err
    }
  }

  return pieces
}

function nextUniqueName(desired: string, usedNames: Set<string>): string {
  if (!usedNames.has(desired)) {
    usedNames.add(desired)
    return desired
  }
  let n = 2
  while (usedNames.has(`${desired} ${n}`)) n++
  const name = `${desired} ${n}`
  usedNames.add(name)
  return name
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
  const hasUnscaledPart = pieces.some((p) => p.unscaledPart)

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
    const scaleVec = new THREE.Vector3(o.scale.sx, o.scale.sy, o.scale.sz)
    const baseName = o.name.replace(/\.[^/.]+$/, "")

    // Compute parent-space bounds of the cut halves once so unscaled parts (e.g. dowels)
    // rest flat on the lowest Z beside the object even when `o` is scaled or rotated.
    let parentBox: THREE.Box3 | null = null
    if (hasUnscaledPart) {
      parentBox = new THREE.Box3()
      const corner = new THREE.Vector3()
      for (const p of pieces) {
        if (p.unscaledPart) continue
        p.geometry.computeBoundingBox()
        const bb = p.geometry.boundingBox
        if (!bb || bb.isEmpty()) continue
        for (let ix = 0; ix < 2; ix++) {
          for (let iy = 0; iy < 2; iy++) {
            for (let iz = 0; iz < 2; iz++) {
              corner
                .set(
                  (ix ? bb.max.x : bb.min.x) + p.localOffsetMm.x,
                  (iy ? bb.max.y : bb.min.y) + p.localOffsetMm.y,
                  (iz ? bb.max.z : bb.min.z) + p.localOffsetMm.z
                )
                .multiply(scaleVec)
                .applyQuaternion(rotQuat)
              corner.x += o.pos.x * 10
              corner.y += o.pos.y * 10
              corner.z += o.pos.z * 10
              parentBox.expandByPoint(corner)
            }
          }
        }
      }
      if (parentBox.isEmpty()) parentBox = null
    }

    return pieces.map((piece, idx) => {
      const id = pieces.length === 1 ? o.id : uidFn("cut")
      if (o.id === source.id) selectedResultIds.push(id)

      const trimmedSuffix = piece.suffix.trim()
      const pieceName =
        trimmedSuffix && !/^\d+$/.test(trimmedSuffix)
          ? nextUniqueName(`${baseName} ${trimmedSuffix}`, usedNames)
          : idx === 0
            ? baseName
            : nextNumberedCutName(baseName, usedNames)

      let nextPos: { x: number; y: number; z: number }
      let nextScale = o.scale
      let nextRot = o.rot
      if (piece.unscaledPart) {
        piece.geometry.computeBoundingBox()
        const bb = piece.geometry.boundingBox
        const halfW = bb && !bb.isEmpty() ? (bb.max.x - bb.min.x) * 0.5 : 3
        nextPos = parentBox
          ? {
              x: Number(((parentBox.max.x + halfW + 8) / 10).toFixed(4)),
              y: Number((((parentBox.min.y + parentBox.max.y) * 0.5) / 10).toFixed(4)),
              z: Number((parentBox.min.z / 10).toFixed(4)),
            }
          : {
              x: Number((o.pos.x + piece.localOffsetMm.x / 10).toFixed(4)),
              y: Number((o.pos.y + piece.localOffsetMm.y / 10).toFixed(4)),
              z: Number((o.pos.z + piece.localOffsetMm.z / 10).toFixed(4)),
            }
        nextScale = { sx: 1, sy: 1, sz: 1 }
        nextRot = { x: 0, y: 0, z: 0 }
      } else {
        const parentDeltaMm = piece.localOffsetMm
          .clone()
          .multiply(scaleVec)
          .applyQuaternion(rotQuat)
        nextPos = {
          x: Number((o.pos.x + parentDeltaMm.x / 10).toFixed(4)),
          y: Number((o.pos.y + parentDeltaMm.y / 10).toFixed(4)),
          z: Number((o.pos.z + parentDeltaMm.z / 10).toFixed(4)),
        }
      }

      return {
        ...o,
        id,
        name: pieceName,
        geometry: piece.geometry,
        baseDim: baseDimCmFromGeometry(piece.geometry),
        partCount: Math.max(1, findConnectedComponents(piece.geometry).length),
        pos: nextPos,
        scale: nextScale,
        rot: nextRot,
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
