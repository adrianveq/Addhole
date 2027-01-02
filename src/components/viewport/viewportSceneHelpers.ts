import * as React from "react"
import * as THREE from "three"
import { LengthUnit, SceneObject, ToolMode } from "../../types/editor"
import { resolveSoloVisibility, type SoloMode } from "../../hooks/useSoloMode"
import {
  createPrimitiveGeometry,
  normalizeBottomCenter,
} from "../../three/geometryOps"
import { buildModeGizmo } from "../../three/gizmo"
import {
  applyAssemblyCsgMeshAppearance,
  applySceneObjectMeshAppearance,
  buildCornerBracketsGeometry,
  resolveSceneObjectOpacity,
} from "../../three/sceneHelpers"
import { computeMeasureMeshBox } from "../../three/measureTool"
import { ensureBoundingBox } from "../../three/meshBvh"
import { createTransformBoxRig } from "../../three/transformBoxRig"
import { fmt, fmtTransform } from "../../utils/format"
import {
  applyLocalMatrix,
  assemblyCsgSignature,
  assemblyShowsUnifiedPreview,
  assemblySolidDisplayColor,
  childrenOf,
  computeToolFocusDimmedIds,
  computeViewportGhostIds,
  descendantMeshIds,
  isDescendantOfFolder,
} from "../../utils/objectGroups"
import {
  SNAP_CM_STEP,
  snapCm,
  wrapRotationDegrees,
} from "../../utils/transformSnap"

export type DimAxis = "x" | "y" | "z"

export interface DimEdgeView {
  axis: DimAxis
  length: number
  color: string
  x1: number
  y1: number
  x2: number
  y2: number
  ex1: number
  ey1: number
  ex2: number
  ey2: number
  lx: number
  ly: number
}

export interface DimCalloutView {
  id: string
  edges: DimEdgeView[]
  /** Move-offset along drag axis (centimetres). */
  moveDeltaCm?: number
  /** Absolute size along one axis (centimetres, full span). */
  valueCm?: number
  /** Wrapped rotation value in degrees. */
  rotationValueDeg?: number
  labelAxis?: DimAxis
  labelX?: number
  labelY?: number
  labelOnly?: boolean
}

export const showsDimensionCallout = (
  ud:
    | {
        handleKind?: string
        gizmoAxis?: string
      }
    | null
    | undefined
) =>
  ud?.handleKind === "corner" ||
  (ud?.handleKind === "face" &&
    (ud.gizmoAxis === "sx" ||
      ud.gizmoAxis === "sy" ||
      ud.gizmoAxis === "sz"))

export const dimensionHandleActive = (id: string | null) =>
  !!id &&
  (id === "move-x" ||
    id === "move-y" ||
    id === "move-z" ||
    id.startsWith("corner-") ||
    id.startsWith("height-z") ||
    id.startsWith("side-x") ||
    id.startsWith("side-y"))

export const MOVE_GIZMO_TO_PIN: Record<
  string,
  "move-x" | "move-y" | "move-z"
> = {
  mx: "move-x",
  my: "move-y",
  mz: "move-z",
}
export const MOVE_PIN_TO_GIZMO: Record<string, "mx" | "my" | "mz"> = {
  "move-x": "mx",
  "move-y": "my",
  "move-z": "mz",
}
export const MOVE_PIN_TO_AXIS: Record<string, DimAxis> = {
  "move-x": "x",
  "move-y": "y",
  "move-z": "z",
}
export const SCALE_GIZMO_TO_PIN: Record<
  string,
  "scale-x" | "scale-y" | "scale-z"
> = {
  sx: "scale-x",
  sy: "scale-y",
  sz: "scale-z",
}
export const SCALE_PIN_TO_AXIS: Record<string, DimAxis> = {
  "scale-x": "x",
  "scale-y": "y",
  "scale-z": "z",
}
export const SCALE_PIN_TO_GIZMO: Record<string, "sx" | "sy" | "sz"> = {
  "scale-x": "sx",
  "scale-y": "sy",
  "scale-z": "sz",
}

export const ROTATE_GIZMO_TO_PIN: Record<
  string,
  "rotate-x" | "rotate-y" | "rotate-z"
> = {
  rx: "rotate-x",
  ry: "rotate-y",
  rz: "rotate-z",
}
export const ROTATE_PIN_TO_GIZMO: Record<string, "rx" | "ry" | "rz"> = {
  "rotate-x": "rx",
  "rotate-y": "ry",
  "rotate-z": "rz",
}
export const ROTATE_PIN_TO_AXIS: Record<string, DimAxis> = {
  "rotate-x": "x",
  "rotate-y": "y",
  "rotate-z": "z",
}

export const pickModeGizmoAxisHit = (
  hits: THREE.Intersection[],
  mode: string,
  pivot: THREE.Vector3,
  gizmoWorldScale: number
) => {
  const axisHits = hits.filter((h) => h.object.userData?.gizmoAxis)
  if (axisHits.length === 0) return undefined
  if (mode === "scale") {
    const sall = axisHits.find((h) => h.object.userData?.gizmoAxis === "sall")
    const centerRadius = 8.5 * gizmoWorldScale
    if (sall && sall.point.distanceTo(pivot) <= centerRadius) return sall
  }
  return axisHits[0]
}

export const isMovePin = (
  id: string | null | undefined
): id is "move-x" | "move-y" | "move-z" =>
  id === "move-x" || id === "move-y" || id === "move-z"

export const isScaleGizmoPin = (
  id: string | null | undefined
): id is "scale-x" | "scale-y" | "scale-z" =>
  id === "scale-x" || id === "scale-y" || id === "scale-z"

export const isRotatePin = (
  id: string | null | undefined
): id is "rotate-x" | "rotate-y" | "rotate-z" =>
  id === "rotate-x" || id === "rotate-y" || id === "rotate-z"

export function formatOffsetDisplay(offsetCm: number, unit: LengthUnit) {
  return fmtTransform(unit === "mm" ? offsetCm * 10 : offsetCm)
}

export function formatRotationDisplay(deg: number) {
  return fmt(deg)
}

export function hasAncestorInSet(
  objects: SceneObject[],
  objectId: string,
  ancestorIds: Set<string>
): boolean {
  let current = objects.find((item) => item.id === objectId)
  const visited = new Set<string>()
  while (current?.parentId && !visited.has(current.id)) {
    visited.add(current.id)
    if (ancestorIds.has(current.parentId)) return true
    current = objects.find((item) => item.id === current!.parentId)
  }
  return false
}

export type AssemblyCsgCacheRef = React.MutableRefObject<
  Map<string, { sig: string; geometry: THREE.BufferGeometry }>
>

export type SceneTransformSyncCtx = {
  st: {
    scene: THREE.Scene
    meshMap: Map<string, THREE.Mesh>
    objectMap: Map<string, THREE.Object3D>
    csgPreviewMap: Map<string, { sig: string; mesh: THREE.Mesh }>
    transformRig: ReturnType<typeof createTransformBoxRig>
    gizmoCtrl: ReturnType<typeof buildModeGizmo>
    toolMode: ToolMode
    latestObjects: SceneObject[]
    selectedIds?: string[]
    currentFolderId?: string | null
    editingVectorId?: string | null
  }
  objects: SceneObject[]
  selectedIds: string[]
  currentFolderId: string | null
  editingVectorId?: string | null
  soloIds?: string[] | null
  soloMode?: SoloMode
  assemblyCsgCacheRef: AssemblyCsgCacheRef
  bracketGeometryCache?: Map<string, THREE.BufferGeometry>
  onRequestAssemblyCsg: (
    groupId: string,
    options?: { quiet?: boolean }
  ) => void
  requestViewportRender: () => void
}

export function createUnbeveledScalePreviewGeometry(
  obj: SceneObject
): THREE.BufferGeometry {
  const base = createPrimitiveGeometry(
    obj.primitiveKind!,
    obj.primitiveKind === "prism" ? { prismWalls: obj.prismWalls } : undefined
  )
  base.computeBoundingBox()
  const bb = base.boundingBox
  if (bb) {
    const sx = Math.max(1e-3, bb.max.x - bb.min.x)
    const sy = Math.max(1e-3, bb.max.y - bb.min.y)
    const sz = Math.max(1e-3, bb.max.z - bb.min.z)
    base.scale(
      (obj.baseDim.x * 10) / sx,
      (obj.baseDim.y * 10) / sy,
      (obj.baseDim.z * 10) / sz
    )
  }
  return normalizeBottomCenter(base)
}

export function syncSelectionBracketsInScene({
  objects,
  selectedIds,
  toolMode,
  meshMap,
  objectMap,
  csgPreviewMap,
  bracketGeometryCache,
  ghostIds,
}: {
  objects: SceneObject[]
  selectedIds: string[]
  toolMode: ToolMode
  meshMap: Map<string, THREE.Mesh>
  objectMap: Map<string, THREE.Object3D>
  csgPreviewMap: Map<string, { sig: string; mesh: THREE.Mesh }>
  bracketGeometryCache?: Map<string, THREE.BufferGeometry>
  ghostIds?: ReadonlySet<string>
}) {
  const selSet = new Set(selectedIds)
  const bracketWorldScale = new THREE.Vector3()
  const tmpPt = new THREE.Vector3()

  for (const obj of objects) {
    if (!obj.isAssembly) {
      const mesh = meshMap.get(obj.id)
      if (!mesh) continue
      let brackets = mesh.getObjectByName("sel_brackets") as
        | THREE.LineSegments
        | undefined
      if (
        !obj.isGhostContext &&
        !ghostIds?.has(obj.id) &&
        selSet.has(obj.id) &&
        obj.visible &&
        toolMode !== "transform"
      ) {
        mesh.getWorldScale(bracketWorldScale)
        const bracketScaleKey = `${obj.geometry.uuid}_${bracketWorldScale.x}_${bracketWorldScale.y}_${bracketWorldScale.z}`
        if (!brackets || brackets.userData.scaleKey !== bracketScaleKey) {
          const bb = ensureBoundingBox(obj.geometry)!
          const bracketKey = [
            bb.min.x,
            bb.max.x,
            bb.min.y,
            bb.max.y,
            bb.min.z,
            bb.max.z,
            bracketWorldScale.x,
            bracketWorldScale.y,
            bracketWorldScale.z,
          ].join(":")
          let geometry = bracketGeometryCache?.get(bracketKey)?.clone()
          if (!geometry) {
            geometry = buildCornerBracketsGeometry(
              bb.min.x,
              bb.max.x,
              bb.min.y,
              bb.max.y,
              bb.min.z,
              bb.max.z,
              bracketWorldScale.x,
              bracketWorldScale.y,
              bracketWorldScale.z
            )
            bracketGeometryCache?.set(bracketKey, geometry.clone())
          }
          if (brackets) {
            brackets.geometry.dispose()
            brackets.geometry = geometry
          } else {
            brackets = new THREE.LineSegments(
              geometry,
              new THREE.LineBasicMaterial({
                color: 0x94a3b8,
                transparent: false,
                opacity: 1,
                depthTest: true,
                depthWrite: false,
                polygonOffset: true,
                polygonOffsetFactor: -2,
                polygonOffsetUnits: -2,
              })
            )
            brackets.name = "sel_brackets"
            brackets.renderOrder = 1002
            mesh.add(brackets)
          }
          brackets.userData.scaleKey = bracketScaleKey
        }
        brackets.visible = true
      } else if (brackets) {
        brackets.visible = false
      }
      continue
    }

    const groupNode = objectMap.get(obj.id) as THREE.Group | undefined
    if (!groupNode) continue
    let brackets = groupNode.children.find(
      (c) => c.name === "sel_brackets"
    ) as THREE.LineSegments | undefined
    const showGroupBrackets =
      !obj.isGhostContext &&
      !ghostIds?.has(obj.id) &&
      selSet.has(obj.id) &&
      obj.visible &&
      toolMode !== "transform"
    if (showGroupBrackets) {
      const invGroup = groupNode.matrixWorld.clone().invert()
      const localBox = new THREE.Box3()
      const csgPreview = csgPreviewMap.get(obj.id)?.mesh
      if (csgPreview?.visible) {
        const bb = ensureBoundingBox(csgPreview.geometry)
        if (bb && !bb.isEmpty()) localBox.copy(bb)
      } else {
        for (const did of descendantMeshIds(objects, obj.id)) {
          const dm = meshMap.get(did)
          const dObj = objects.find((item) => item.id === did)
          if (!dm || !dObj?.visible || dObj.isHole) continue
          const bb = ensureBoundingBox(dObj.geometry)
          if (!bb || bb.isEmpty()) continue
          const toGroup = new THREE.Matrix4().multiplyMatrices(
            invGroup,
            dm.matrixWorld
          )
          for (const x of [bb.min.x, bb.max.x]) {
            for (const y of [bb.min.y, bb.max.y]) {
              for (const z of [bb.min.z, bb.max.z]) {
                tmpPt.set(x, y, z).applyMatrix4(toGroup)
                localBox.expandByPoint(tmpPt)
              }
            }
          }
        }
      }
      if (!localBox.isEmpty()) {
        groupNode.getWorldScale(bracketWorldScale)
        const bracketKey = [
          localBox.min.x,
          localBox.max.x,
          localBox.min.y,
          localBox.max.y,
          localBox.min.z,
          localBox.max.z,
          bracketWorldScale.x,
          bracketWorldScale.y,
          bracketWorldScale.z,
        ].join(":")
        if (brackets && brackets.userData.bracketKey !== bracketKey) {
          groupNode.remove(brackets)
          const oldGeometry = brackets.geometry
          oldGeometry.dispose()
          if (bracketGeometryCache) {
            for (const [key, geometry] of bracketGeometryCache.entries()) {
              if (geometry === oldGeometry) bracketGeometryCache.delete(key)
            }
          }
          brackets = undefined
        }
        if (!brackets) {
          let bracketGeometry = bracketGeometryCache?.get(bracketKey)
          if (!bracketGeometry) {
            bracketGeometry = buildCornerBracketsGeometry(
              localBox.min.x,
              localBox.max.x,
              localBox.min.y,
              localBox.max.y,
              localBox.min.z,
              localBox.max.z,
              bracketWorldScale.x,
              bracketWorldScale.y,
              bracketWorldScale.z
            )
            bracketGeometryCache?.set(bracketKey, bracketGeometry)
          }
          const groupBracketGeom = bracketGeometry.clone()
          brackets = new THREE.LineSegments(
            groupBracketGeom,
            new THREE.LineDashedMaterial({
              color: 0x94a3b8,
              dashSize: 2.0,
              gapSize: 1.2,
              transparent: true,
              opacity: 0.92,
              depthTest: true,
              depthWrite: false,
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
            })
          )
          brackets.name = "sel_brackets"
          brackets.renderOrder = 1002
          brackets.userData.bracketKey = bracketKey
          groupNode.add(brackets)
        }
        brackets.visible = true
      } else if (brackets) {
        brackets.visible = false
      }
    } else if (brackets) {
      brackets.visible = false
    }
  }
}

export function applySceneTransformSync({
  st,
  objects,
  selectedIds,
  currentFolderId,
  editingVectorId,
  soloIds,
  soloMode = "off",
  assemblyCsgCacheRef,
  bracketGeometryCache,
  onRequestAssemblyCsg,
  requestViewportRender,
}: SceneTransformSyncCtx) {
  st.latestObjects = objects
  const selSet = new Set(selectedIds)
  const ghostIds = computeViewportGhostIds(objects, currentFolderId, editingVectorId)
  const { ghostIds: soloGhostIds, hiddenIds: soloHiddenIds } =
    resolveSoloVisibility(objects, soloIds, soloMode)
  if (soloGhostIds) {
    for (const id of soloGhostIds) ghostIds.add(id)
  }
  const focusDimmedIds = computeToolFocusDimmedIds(
    objects,
    selectedIds,
    st.toolMode,
    ghostIds
  )
  const visualDimmedIds =
    focusDimmedIds.size > 0
      ? new Set([...ghostIds, ...focusDimmedIds])
      : ghostIds

  for (const obj of objects) {
    if (obj.isAssembly) {
      const groupNode = st.objectMap.get(obj.id) as THREE.Group | undefined
      if (!groupNode) continue
      groupNode.visible = obj.visible && !soloHiddenIds?.has(obj.id)
      groupNode.scale.set(obj.scale.sx, obj.scale.sy, obj.scale.sz)
      groupNode.position.set(obj.pos.x * 10, obj.pos.y * 10, obj.pos.z * 10)
      groupNode.rotation.set(
        THREE.MathUtils.degToRad(obj.rot.x),
        THREE.MathUtils.degToRad(obj.rot.y),
        THREE.MathUtils.degToRad(obj.rot.z),
        "ZYX"
      )
      continue
    }
    const mesh = st.meshMap.get(obj.id)
    if (!mesh) continue
    mesh.visible = mesh.userData.__hiddenByOrganicCut
      ? false
      : obj.visible && !soloHiddenIds?.has(obj.id)
    mesh.scale.set(obj.scale.sx, obj.scale.sy, obj.scale.sz)
    mesh.position.set(obj.pos.x * 10, obj.pos.y * 10, obj.pos.z * 10)
    mesh.rotation.set(
      THREE.MathUtils.degToRad(obj.rot.x),
      THREE.MathUtils.degToRad(obj.rot.y),
      THREE.MathUtils.degToRad(obj.rot.z),
      "ZYX"
    )
  }

  for (const obj of objects) {
    const node = st.objectMap.get(obj.id)
    if (!node) continue
    const expectedParent: THREE.Object3D =
      (obj.parentId && st.objectMap.get(obj.parentId)) || st.scene
    if (node.parent !== expectedParent) {
      expectedParent.add(node)
    }
  }

  for (const obj of objects) {
    if (!obj.isAssembly) continue
    const groupNode = st.objectMap.get(obj.id) as THREE.Group | undefined
    if (!groupNode) continue
    const isAncestorOfCurrent =
      currentFolderId !== null &&
      (obj.id === currentFolderId ||
        isDescendantOfFolder(objects, currentFolderId, obj.id))
    const hasVisibleChild = objects.some(
      (child) =>
        child.parentId === obj.id &&
        !child.isGhostContext &&
        child.visible &&
        !soloHiddenIds?.has(child.id)
    )
    if (!soloHiddenIds?.has(obj.id) && obj.visible && !isAncestorOfCurrent && hasVisibleChild) {
      refreshAssemblyAppearanceInScene(obj.id, objects, {
        meshMap: st.meshMap,
        objectMap: st.objectMap,
        csgPreviewMap: st.csgPreviewMap,
        assemblyCsgCacheRef,
        selectedIds,
        ghostIds: visualDimmedIds,
        hiddenIds: soloHiddenIds ?? undefined,
        onRequestAssemblyCsg,
      })
    } else {
      const entry = st.csgPreviewMap.get(obj.id)
      if (entry) entry.mesh.visible = false
    }
  }

  reconcileNestedAssemblyPreviews(objects, st.meshMap, st.csgPreviewMap)

  st.scene.updateMatrixWorld(true)

  syncSelectionBracketsInScene({
    objects,
    selectedIds,
    toolMode: st.toolMode,
    meshMap: st.meshMap,
    objectMap: st.objectMap,
    csgPreviewMap: st.csgPreviewMap,
    bracketGeometryCache,
    ghostIds,
  })

  const activeSelected = objects.filter(
    (o) =>
      selSet.has(o.id) &&
      o.visible &&
      !o.isGhostContext &&
      !ghostIds.has(o.id) &&
      !soloHiddenIds?.has(o.id)
  )
  if (activeSelected.length > 0) {
    const combinedBox = new THREE.Box3()
    const selectedMeshes: THREE.Object3D[] = []
    const primaryId = selectedIds[selectedIds.length - 1]
    let primaryMesh: THREE.Object3D | null = null
    let hasValid = false
    for (const item of activeSelected) {
      const m = st.objectMap.get(item.id) || st.meshMap.get(item.id)
      if (m) {
        m.updateMatrixWorld(true)
        combinedBox.expandByObject(m)
        if (item.id === primaryId) primaryMesh = m
        else selectedMeshes.push(m)
        hasValid = true
      }
    }
    if (primaryMesh) selectedMeshes.push(primaryMesh)
    st.transformRig.setDashed(
      activeSelected.length === 1 && Boolean(activeSelected[0].isAssembly)
    )
    st.transformRig.setTargets(selectedMeshes)
    if (hasValid && !combinedBox.isEmpty()) {
      const showTransform = st.toolMode === "transform"
      const frame = st.transformRig.getFrame()
      st.gizmoCtrl.root.position.copy(frame.center)
      st.gizmoCtrl.root.quaternion.copy(frame.quaternion)
      st.gizmoCtrl.root.visible = !showTransform
      st.transformRig.setVisible(showTransform)
    } else {
      st.gizmoCtrl.root.visible = false
      st.transformRig.setVisible(false)
    }
  } else {
    st.gizmoCtrl.root.visible = false
    st.transformRig.setTargets([])
    st.transformRig.setVisible(false)
  }
  requestViewportRender()
}

export function buildQuadWireframeGeometry(
  geometry: THREE.BufferGeometry
): THREE.BufferGeometry {
  const source = geometry.index ? geometry.toNonIndexed() : geometry
  const position = source.getAttribute("position")
  if (!position) return new THREE.BufferGeometry()

  const triCount = position.count / 3
  const normals: THREE.Vector3[] = []
  const d: number[] = []
  const edges = new Map<
    string,
    Array<{ a: number; b: number; face: number }>
  >()

  for (let t = 0; t < triCount; t++) {
    const ia = t * 3
    const a = new THREE.Vector3().fromBufferAttribute(position, ia)
    const b = new THREE.Vector3().fromBufferAttribute(position, ia + 1)
    const c = new THREE.Vector3().fromBufferAttribute(position, ia + 2)
    const ab = b.clone().sub(a)
    const ac = c.clone().sub(a)
    const normal = ab.cross(ac)
    const area = normal.length()
    if (area > 1e-10) normal.divideScalar(area)
    else normal.set(0, 0, 0)
    normals.push(normal)
    d.push(normal.dot(a))

    for (let e = 0; e < 3; e++) {
      const va = ia + e
      const vb = ia + ((e + 1) % 3)
      const aPos = new THREE.Vector3().fromBufferAttribute(position, va)
      const bPos = new THREE.Vector3().fromBufferAttribute(position, vb)
      const ca = `${Math.round(aPos.x * 1e4)}_${Math.round(aPos.y * 1e4)}_${Math.round(aPos.z * 1e4)}`
      const cb = `${Math.round(bPos.x * 1e4)}_${Math.round(bPos.y * 1e4)}_${Math.round(bPos.z * 1e4)}`
      const key = ca < cb ? `${ca}|${cb}` : `${cb}|${ca}`
      const list = edges.get(key) ?? []
      list.push({ a: va, b: vb, face: t })
      edges.set(key, list)
    }
  }

  const points: number[] = []
  for (const list of edges.values()) {
    let coplanarPair = false
    if (list.length === 2) {
      const faceA = list[0].face
      const faceB = list[1].face
      coplanarPair =
        normals[faceA].dot(normals[faceB]) > 0.999 &&
        Math.abs(d[faceA] - d[faceB]) < 1e-3
    }
    if (coplanarPair) continue
    points.push(
      position.getX(list[0].a),
      position.getY(list[0].a),
      position.getZ(list[0].a),
      position.getX(list[0].b),
      position.getY(list[0].b),
      position.getZ(list[0].b)
    )
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
  if (source !== geometry) source.dispose()
  return out
}

export type AssemblySceneCtx = {
  meshMap: Map<string, THREE.Mesh>
  objectMap: Map<string, THREE.Object3D>
  csgPreviewMap: Map<string, { sig: string; mesh: THREE.Mesh }>
  assemblyCsgCacheRef: AssemblyCsgCacheRef
  selectedIds: string[]
  ghostIds?: ReadonlySet<string>
  hiddenIds?: ReadonlySet<string>
  onRequestAssemblyCsg: (
    groupId: string,
    options?: { quiet?: boolean }
  ) => void
}

/** Hide nested CSG / part meshes when an ancestor group already shows a unified preview. */
export function reconcileNestedAssemblyPreviews(
  objects: SceneObject[],
  meshMap: Map<string, THREE.Mesh>,
  csgPreviewMap: Map<string, { sig: string; mesh: THREE.Mesh }>
) {
  const activePreviewIds = new Set<string>()
  for (const [id, entry] of csgPreviewMap) {
    if (entry.mesh.visible) activePreviewIds.add(id)
  }
  for (const obj of objects) {
    if (obj.isAssembly || !obj.visible) continue
    if (!hasAncestorInSet(objects, obj.id, activePreviewIds)) continue
    const mesh = meshMap.get(obj.id)
    if (mesh) mesh.visible = false
  }
  for (const [id, entry] of csgPreviewMap) {
    if (
      !entry.mesh.visible ||
      !hasAncestorInSet(objects, id, activePreviewIds)
    ) {
      continue
    }
    entry.mesh.visible = false
  }
}

export function refreshAssemblySubtree(
  assemblyId: string,
  objects: SceneObject[],
  ctx: AssemblySceneCtx
) {
  refreshAssemblyAppearanceInScene(assemblyId, objects, ctx)
  for (const child of childrenOf(objects, assemblyId)) {
    if (child.isAssembly) {
      refreshAssemblySubtree(child.id, objects, ctx)
    }
  }
}

export function refreshAssemblyAppearanceInScene(
  assemblyId: string,
  objects: SceneObject[],
  ctx: AssemblySceneCtx
) {
  const assembly = objects.find((object) => object.id === assemblyId)
  if (!assembly?.isAssembly) return
  const isAssemblyGhosted =
    Boolean(assembly.isGhostContext) || Boolean(ctx.ghostIds?.has(assembly.id))
  const assemblyForAppearance = isAssemblyGhosted
    ? { ...assembly, isGhostContext: true }
    : assembly

  const showChildMeshes = () => {
    for (const child of childrenOf(objects, assemblyId)) {
      if (child.isAssembly) continue
      const mesh = ctx.meshMap.get(child.id)
      if (!mesh) continue
      const isChildGhosted =
        Boolean(child.isGhostContext) || Boolean(ctx.ghostIds?.has(child.id))
      mesh.visible =
        child.visible && !child.isGhostContext && !ctx.hiddenIds?.has(child.id)
      const material = mesh.material
      if (material instanceof THREE.MeshStandardMaterial) {
        applySceneObjectMeshAppearance(
          material,
          mesh.geometry,
          isChildGhosted ? { ...child, isGhostContext: true } : child,
          objects,
          ctx.selectedIds
        )
        mesh.renderOrder = isChildGhosted
          ? 1
          : resolveSceneObjectOpacity(objects, child) < 0.99
            ? 2
            : 0
      }
    }
  }

  if (!assemblyShowsUnifiedPreview(objects, assembly)) {
    const entry = ctx.csgPreviewMap.get(assemblyId)
    if (entry) entry.mesh.visible = false
    showChildMeshes()
    for (const child of childrenOf(objects, assemblyId)) {
      if (child.isAssembly && child.visible && !child.isGhostContext) {
        refreshAssemblyAppearanceInScene(child.id, objects, ctx)
      }
    }
    return
  }

  const signature = assemblyCsgSignature(objects, assembly)
  const cached = ctx.assemblyCsgCacheRef.current.get(assemblyId)
  const groupNode = ctx.objectMap.get(assemblyId)
  if (
    !cached ||
    cached.sig !== signature ||
    !(groupNode instanceof THREE.Group)
  ) {
    ctx.onRequestAssemblyCsg(assemblyId, { quiet: true })
    const entry = ctx.csgPreviewMap.get(assemblyId)
    if (entry && groupNode instanceof THREE.Group) {
      entry.mesh.visible = true
      if (entry.mesh.parent !== groupNode) groupNode.add(entry.mesh)
      applyAssemblyCsgMeshAppearance(
        entry.mesh,
        assemblyForAppearance,
        objects,
        ctx.selectedIds
      )
      entry.mesh.renderOrder = isAssemblyGhosted
        ? 1
        : resolveSceneObjectOpacity(objects, assembly) < 0.99
          ? 2
          : 0
      for (const childId of descendantMeshIds(objects, assemblyId)) {
        const mesh = ctx.meshMap.get(childId)
        if (mesh) mesh.visible = false
      }
      return
    }
    showChildMeshes()
    return
  }

  let entry = ctx.csgPreviewMap.get(assemblyId)
  const previousPreviewGeometry = entry?.mesh.geometry
  if (!entry) {
    const csgMesh = new THREE.Mesh(
      cached.geometry,
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(assemblySolidDisplayColor(objects, assembly)),
        vertexColors: false,
        roughness: 0.52,
        metalness: 0.04,
        side: THREE.DoubleSide,
        flatShading: true,
      })
    )
    csgMesh.userData = { objId: assemblyId, isCsgPreview: true }
    groupNode.add(csgMesh)
    entry = { sig: cached.sig, mesh: csgMesh }
    ctx.csgPreviewMap.set(assemblyId, entry)
  } else if (entry.mesh.geometry !== cached.geometry) {
    entry.mesh.geometry = cached.geometry
    entry.sig = cached.sig
  } else {
    entry.sig = cached.sig
  }

  if (
    previousPreviewGeometry &&
    previousPreviewGeometry !== cached.geometry &&
    previousPreviewGeometry !== entry.mesh.geometry
  ) {
    previousPreviewGeometry.dispose()
  }

  entry.mesh.visible = true
  if (entry.mesh.parent !== groupNode) {
    groupNode.add(entry.mesh)
  }
  applyAssemblyCsgMeshAppearance(
    entry.mesh,
    assemblyForAppearance,
    objects,
    ctx.selectedIds
  )
  entry.mesh.renderOrder = isAssemblyGhosted
    ? 1
    : resolveSceneObjectOpacity(objects, assembly) < 0.99
      ? 2
      : 0
  for (const childId of descendantMeshIds(objects, assemblyId)) {
    const mesh = ctx.meshMap.get(childId)
    if (mesh) mesh.visible = false
  }
}

export function applyRotationAxisDeltaToObject(
  obj: SceneObject,
  st: {
    pos: { x: number; y: number; z: number }
    rot: { x: number; y: number; z: number }
    parentId?: string | null
    worldMatrix?: THREE.Matrix4
    parentWorldInv?: THREE.Matrix4
  },
  deltaDeg: number,
  axis: "x" | "y" | "z",
  rotAxisVec: THREE.Vector3,
  pivotWorld: THREE.Vector3,
  _snapPosition: boolean,
  _snapStepCm = SNAP_CM_STEP
): SceneObject {
  const deltaRad = THREE.MathUtils.degToRad(deltaDeg)
  const deltaQuat = new THREE.Quaternion().setFromAxisAngle(
    rotAxisVec,
    deltaRad
  )
  const worldPosition = new THREE.Vector3()
  if (st.worldMatrix) {
    st.worldMatrix.decompose(
      worldPosition,
      new THREE.Quaternion(),
      new THREE.Vector3()
    )
  } else {
    worldPosition.set(st.pos.x * 10, st.pos.y * 10, st.pos.z * 10)
  }
  const nextWorldPosition = worldPosition
    .sub(pivotWorld)
    .applyQuaternion(deltaQuat)
    .add(pivotWorld)
  const nextLocalPosition =
    st.parentId && st.parentWorldInv
      ? nextWorldPosition.applyMatrix4(st.parentWorldInv)
      : nextWorldPosition
  const position = {
    x: nextLocalPosition.x / 10,
    y: nextLocalPosition.y / 10,
    z: nextLocalPosition.z / 10,
  }
  if (!st.parentId || !st.parentWorldInv) {
    return {
      ...obj,
      pos: position,
      rot: {
        ...st.rot,
        [axis]: wrapRotationDegrees(st.rot[axis] + deltaDeg),
      },
    }
  }
  const localAxis = rotAxisVec
    .clone()
    .transformDirection(st.parentWorldInv)
    .normalize()
  const localDeltaQuat = new THREE.Quaternion().setFromAxisAngle(
    localAxis,
    deltaRad
  )
  const startLocalQuat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(st.rot.x),
      THREE.MathUtils.degToRad(st.rot.y),
      THREE.MathUtils.degToRad(st.rot.z),
      "ZYX"
    )
  )
  const nextEuler = new THREE.Euler().setFromQuaternion(
    localDeltaQuat.multiply(startLocalQuat),
    "ZYX"
  )
  return {
    ...obj,
    pos: position,
    rot: {
      x: wrapRotationDegrees(THREE.MathUtils.radToDeg(nextEuler.x)),
      y: wrapRotationDegrees(THREE.MathUtils.radToDeg(nextEuler.y)),
      z: wrapRotationDegrees(THREE.MathUtils.radToDeg(nextEuler.z)),
    },
  }
}

export function snapObjectPosition(
  obj: SceneObject,
  enabled: boolean,
  stepCm: number
): SceneObject {
  if (!enabled) return obj
  return {
    ...obj,
    pos: {
      x: snapCm(obj.pos.x, stepCm),
      y: snapCm(obj.pos.y, stepCm),
      z: snapCm(obj.pos.z, stepCm),
    },
  }
}

export function collectMeasureKeyPointTargets(st: {
  meshMap?: Map<string, THREE.Object3D>
  objectMap?: Map<string, THREE.Object3D>
  csgPreviewMap?: Map<string, { sig: string; mesh: THREE.Mesh }>
  latestObjects?: SceneObject[]
  currentFolderId?: string | null
}): THREE.Object3D[] {
  const targets: THREE.Object3D[] = []
  const seen = new Set<THREE.Object3D>()
  const push = (t: THREE.Object3D | undefined) => {
    if (t && t.visible && !seen.has(t)) {
      seen.add(t)
      targets.push(t)
    }
  }

  if (st.latestObjects && st.objectMap) {
    const folderId = st.currentFolderId ?? null
    for (const obj of st.latestObjects) {
      if (!obj.visible || obj.isGhostContext) continue
      if ((obj.parentId ?? null) !== folderId) continue
      if (obj.isAssembly) {
        const csgMesh = st.csgPreviewMap?.get(obj.id)?.mesh
        push(csgMesh?.visible ? csgMesh : st.objectMap.get(obj.id))
      } else {
        push(st.meshMap?.get(obj.id))
      }
    }
    return targets
  }

  if (st.meshMap) {
    for (const m of st.meshMap.values()) push(m)
  }
  return targets
}

export function scaleObjectAboutAnchor(
  obj: SceneObject,
  fx: number,
  fy: number,
  fz: number,
  anchorWorld: THREE.Vector3,
  quat: THREE.Quaternion,
  parentCtx?: { worldMatrix: THREE.Matrix4; parentWorldInv: THREE.Matrix4 }
): SceneObject {
  if (obj.parentId && parentCtx) {
    const tPos = new THREE.Matrix4().makeTranslation(
      anchorWorld.x,
      anchorWorld.y,
      anchorWorld.z
    )
    const tNeg = new THREE.Matrix4().makeTranslation(
      -anchorWorld.x,
      -anchorWorld.y,
      -anchorWorld.z
    )
    const rMat = new THREE.Matrix4().makeRotationFromQuaternion(quat)
    const rInv = rMat.clone().invert()
    const sMat = new THREE.Matrix4().makeScale(fx, fy, fz)
    const scaleWorld = tPos
      .multiply(rMat)
      .multiply(sMat)
      .multiply(rInv)
      .multiply(tNeg)
    const nextWorld = scaleWorld.multiply(parentCtx.worldMatrix)
    const nextLocal = new THREE.Matrix4().multiplyMatrices(
      parentCtx.parentWorldInv,
      nextWorld
    )
    return applyLocalMatrix(obj, nextLocal)
  }
  const sfx = fx
  const sfy = fy
  const sfz = fz
  const rel = new THREE.Vector3(
    obj.pos.x * 10,
    obj.pos.y * 10,
    obj.pos.z * 10
  ).sub(anchorWorld)
  rel.applyQuaternion(quat.clone().invert())
  rel.x *= sfx
  rel.y *= sfy
  rel.z *= sfz
  rel.applyQuaternion(quat)
  const next = anchorWorld.clone().add(rel)
  return {
    ...obj,
    pos: {
      x: next.x / 10,
      y: next.y / 10,
      z: next.z / 10,
    },
    scale: {
      sx: obj.scale.sx * sfx,
      sy: obj.scale.sy * sfy,
      sz: obj.scale.sz * sfz,
    },
  }
}

export interface ProjectHandleCalloutLabelOptions {
  originX?: number
  originY?: number
  tailWorld?: THREE.Vector3
  alongPx?: number
  perpPx?: number
  ndc?: THREE.Vector3
  avoidObject?: {
    localBox: THREE.Box3
    matrixWorld: THREE.Matrix4
    padPx?: number
    halfWidthPx?: number
    halfHeightPx?: number
  }
  clamp?: {
    padX?: number
    padTop?: number
    padBottom?: number
    halfWidthPx?: number
    halfHeightPx?: number
  }
}

export interface ProjectedHandleCalloutLabel {
  labelX: number
  labelY: number
  tipX: number
  tipY: number
}

const _calloutCorner = new THREE.Vector3()
const _calloutNdc = new THREE.Vector3()

/**
 * Projects a handle tip and places its callout label past the tip along the handle's
 * screen-space axis with a perpendicular nudge (shared by XYZ axis labels and bevel label).
 * Optionally pushes the label outside an object's projected 2D bounding box and clamps to viewport.
 */
export function projectHandleCalloutLabel(
  tipWorld: THREE.Vector3,
  axisDir: THREE.Vector3,
  camera: THREE.Camera,
  canvasWidth: number,
  canvasHeight: number,
  options: ProjectHandleCalloutLabelOptions = {}
): ProjectedHandleCalloutLabel | null {
  if (canvasWidth <= 0 || canvasHeight <= 0) return null
  const dir = axisDir.clone()
  if (dir.lengthSq() < 1e-8) dir.set(0, 0, 1)
  else dir.normalize()

  const originX = options.originX ?? 0
  const originY = options.originY ?? 0
  const alongPx = options.alongPx ?? 58
  const perpPx = options.perpPx ?? 16
  const ndc = options.ndc ?? _calloutNdc
  const tailWorld =
    options.tailWorld ?? tipWorld.clone().add(dir.clone().multiplyScalar(-22))

  camera.updateMatrixWorld()

  const project = (point: THREE.Vector3) => {
    ndc.copy(point).project(camera)
    return {
      x: originX + (ndc.x + 1) * 0.5 * canvasWidth,
      y: originY + (-ndc.y + 1) * 0.5 * canvasHeight,
      behind:
        ndc.z > 1 || !Number.isFinite(ndc.x) || !Number.isFinite(ndc.y),
    }
  }

  const tipPt = project(tipWorld)
  const tailPt = project(tailWorld)
  if (tailPt.behind && tipPt.behind) return null

  const dx = tipPt.x - tailPt.x
  const dy = tipPt.y - tailPt.y
  const dLen = Math.hypot(dx, dy) || 1
  const along = dx / dLen
  const across = dy / dLen

  let labelX = tipPt.x + along * alongPx - across * perpPx
  let labelY = tipPt.y + across * alongPx + along * perpPx

  if (options.avoidObject) {
    const { localBox, matrixWorld } = options.avoidObject
    const padPx = options.avoidObject.padPx ?? 16
    const halfW = options.avoidObject.halfWidthPx ?? 56
    const halfH = options.avoidObject.halfHeightPx ?? 14

    if (!localBox.isEmpty()) {
      let minX = Infinity
      let maxX = -Infinity
      let minY = Infinity
      let maxY = -Infinity
      let validCorners = 0
      const xs = [localBox.min.x, localBox.max.x]
      const ys = [localBox.min.y, localBox.max.y]
      const zs = [localBox.min.z, localBox.max.z]
      for (const x of xs) {
        for (const y of ys) {
          for (const z of zs) {
            _calloutCorner.set(x, y, z).applyMatrix4(matrixWorld)
            const p = project(_calloutCorner)
            if (p.behind) continue
            validCorners++
            if (p.x < minX) minX = p.x
            if (p.x > maxX) maxX = p.x
            if (p.y < minY) minY = p.y
            if (p.y > maxY) maxY = p.y
          }
        }
      }

      if (validCorners > 0) {
        const exMinX = minX - padPx - halfW
        const exMaxX = maxX + padPx + halfW
        const exMinY = minY - padPx - halfH
        const exMaxY = maxY + padPx + halfH

        const inside =
          labelX > exMinX &&
          labelX < exMaxX &&
          labelY > exMinY &&
          labelY < exMaxY

        if (inside) {
          const cx = (minX + maxX) * 0.5
          const cy = (minY + maxY) * 0.5
          let rx = tipPt.x - cx
          let ry = tipPt.y - cy
          const rLen = Math.hypot(rx, ry)
          if (rLen > 8) {
            rx /= rLen
            ry /= rLen
          } else {
            rx = along
            ry = across
            if (Math.hypot(rx, ry) < 0.01) {
              rx = 1
              ry = -0.5
              const fLen = Math.hypot(rx, ry)
              rx /= fLen
              ry /= fLen
            }
          }

          let tX = Infinity
          if (rx > 1e-4) tX = (exMaxX - tipPt.x) / rx
          else if (rx < -1e-4) tX = (exMinX - tipPt.x) / rx

          let tY = Infinity
          if (ry > 1e-4) tY = (exMaxY - tipPt.y) / ry
          else if (ry < -1e-4) tY = (exMinY - tipPt.y) / ry

          const tExit = Math.min(tX, tY)
          if (Number.isFinite(tExit)) {
            const t = Math.max(alongPx, tExit)
            labelX = tipPt.x + rx * t
            labelY = tipPt.y + ry * t
          }
        }
      }
    }
  }

  if (options.clamp) {
    const padX = options.clamp.padX ?? 12
    const padTop = options.clamp.padTop ?? 64
    const padBottom = options.clamp.padBottom ?? 16
    const halfW = options.clamp.halfWidthPx ?? 56
    const halfH = options.clamp.halfHeightPx ?? 14
    const minLx = originX + padX + halfW
    const maxLx = originX + canvasWidth - padX - halfW
    const minLy = originY + padTop + halfH
    const maxLy = originY + canvasHeight - padBottom - halfH
    if (minLx <= maxLx) labelX = Math.max(minLx, Math.min(maxLx, labelX))
    if (minLy <= maxLy) labelY = Math.max(minLy, Math.min(maxLy, labelY))
  }

  return { labelX, labelY, tipX: tipPt.x, tipY: tipPt.y }
}

const _measureBoxCache = new WeakMap<
  THREE.Object3D,
  { geomUuid: string; elements: Float32Array; box: THREE.Box3 }
>()

/**
 * Cached wrapper around `computeMeasureMeshBox` keyed by `geometry.uuid` (for
 * single Meshes) and `matrixWorld.elements`, avoiding full per-vertex scans
 * every frame during camera orbit/damping when >= 2 objects are selected.
 */
export function getCachedMeasureMeshBox(
  obj: THREE.Object3D,
  target: THREE.Box3
): THREE.Box3 {
  if (!(obj instanceof THREE.Mesh) || !obj.geometry) {
    return computeMeasureMeshBox(obj, target)
  }
  const el = obj.matrixWorld.elements
  const uuid = obj.geometry.uuid
  const cached = _measureBoxCache.get(obj)
  if (cached && cached.geomUuid === uuid) {
    let same = true
    for (let i = 0; i < 16; i++) {
      if (cached.elements[i] !== el[i]) {
        same = false
        break
      }
    }
    if (same) return target.copy(cached.box)
  }
  const computed = computeMeasureMeshBox(obj, new THREE.Box3())
  if (cached) {
    cached.geomUuid = uuid
    cached.elements.set(el)
    cached.box.copy(computed)
  } else {
    _measureBoxCache.set(obj, {
      geomUuid: uuid,
      elements: new Float32Array(el),
      box: computed.clone(),
    })
  }
  return target.copy(computed)
}
