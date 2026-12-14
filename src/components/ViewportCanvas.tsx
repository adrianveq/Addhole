import * as React from "react"
import * as THREE from "three"

const _marqueeBox3 = new THREE.Box3()
const _marqueeCorners = Array.from({ length: 8 }, () => new THREE.Vector3())
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js"
import {
  EditingGroupState,
  EditorSnapshot,
  PlateAxisVisibility,
  SceneControllerHandle,
  LengthUnit,
  PrimitiveKind,
  ScaleDimUnit,
  SceneObject,
  ToolMode,
  VectorPoint,
  ClippingPreviewState,
  SavedMeasurement,
  primitiveHasActiveEdgeBevel,
  primitiveSupportsEdgeBevel,
} from "../types/editor"
import {
  lengthFromDisplay,
  lengthToDisplay,
  scaleSizeToDisplay,
} from "../utils/dimUnits"
import {
  createPrimitiveGeometry,
  extractCoplanarPatchGeometry,
  normalizeBottomCenter,
} from "../three/geometryOps"
import { isGroupColorTransparent } from "../constants/editorConfig"
import {
  applyLocalMatrix,
  assemblyCsgSignature,
  assemblyHasVisibleHole,
  assemblyShowsUnifiedPreview,
  assemblySolidDisplayColor,
  childrenOf,
  descendantMeshIds,
  isDescendantOfFolder,
  objectLocalMatrix,
  parentWorldMatrix,
  pickObjectsForSceneSync,
  selectTargetInFolder,
  worldMatrixOf,
} from "../utils/objectGroups"
import {
  collectEditorSnapshotGeometries,
  collectSceneObjectGeometries,
  disposeEditorSnapshot,
  disposeFutureStack,
  evictPastOverCap,
  releaseGeometry,
  retainGeometry,
} from "../utils/geometryLifecycle"
import {
  applySceneObjectMeshAppearance,
  buildBottomContactGeometry,
  buildCornerBracketsGeometry,
  createBananaMesh,
  createBuildPlate,
  resolveSceneObjectOpacity,
  xrayObjectIds,
} from "../three/sceneHelpers"
import {
  activeClipPlanesForBox,
  applyLiveClipPreview,
  clearClippingOnMeshes,
} from "../three/clippingPreview"
import { buildCavityGeometry } from "../three/hollowCavity"
import {
  ensureBoundingBox,
  installMeshBvhRaycast,
  withFirstHitOnly,
} from "../three/meshBvh"
import { compactIndexedGeometry } from "../three/meshTopology"
import { buildModeGizmo } from "../three/gizmo"

installMeshBvhRaycast()
import {
  applyMeasureAxisLock,
  createMeasureRig,
  type MeasurePoint,
  type MeasureRig,
  computeMeasureMeshBox,
  snapMeasureHit,
  snapMeasureObjectKeyPoints,
  snapMeasurePlatePoint,
} from "../three/measureTool"
import {
  MeasureOverlayHost,
  type MeasureOverlayState,
  type SavedMeasurementScreenItem,
} from "./MeasureOverlay"
import {
  createTransformBoxRig,
  dimensionEditScale,
  rigScaleFactors,
  TRANSFORM_AXIS_CSS,
  type TransformBoxRig,
} from "../three/transformBoxRig"
import { parse3mfToGeometry, parseStepToGeometry } from "../utils/fileLoaders"
import { fmt, fmtTransform } from "../utils/format"
import {
  gizmoSnapEnabled,
  positionDragSnap,
  snapCm,
  snapDragPositionCm,
  snapPositiveCm,
  rotationDragSnap,
  SNAP_CM_STEP,
  SNAP_ROTATION_DEG_STEP,
  SNAP_ROTATION_SHIFT_DEG_STEP,
  snapRotationDeltaDeg,
  snapToStep,
  wrapRotationDegrees,
} from "../utils/transformSnap"
import {
  isCoarsePointerDevice,
  viewportRendererPixelRatio,
  webglRendererToPngBlob,
  distToSegment,
} from "./viewport/viewportHelpers"
import {
  dimensionArrow,
  blockOverlayEvent,
  blockIdlePointer,
  CornerDimensionCallout,
} from "./viewport/CalloutOverlays"

type DimAxis = "x" | "y" | "z"

const showsDimensionCallout = (ud: {
  handleKind?: string
  gizmoAxis?: string
} | null | undefined) =>
  ud?.handleKind === "corner" ||
  (ud?.handleKind === "face" &&
    (ud.gizmoAxis === "sx" || ud.gizmoAxis === "sy" || ud.gizmoAxis === "sz"))

const dimensionHandleActive = (id: string | null) =>
  !!id &&
  (id === "move-x" ||
    id === "move-y" ||
    id === "move-z" ||
    id.startsWith("corner-") ||
    id.startsWith("height-z") ||
    id.startsWith("side-x") ||
    id.startsWith("side-y"))

const MOVE_GIZMO_TO_PIN: Record<string, "move-x" | "move-y" | "move-z"> = {
  mx: "move-x",
  my: "move-y",
  mz: "move-z",
}
const MOVE_PIN_TO_GIZMO: Record<string, "mx" | "my" | "mz"> = {
  "move-x": "mx",
  "move-y": "my",
  "move-z": "mz",
}
const MOVE_PIN_TO_AXIS: Record<string, DimAxis> = {
  "move-x": "x",
  "move-y": "y",
  "move-z": "z",
}
const SCALE_GIZMO_TO_PIN: Record<string, "scale-x" | "scale-y" | "scale-z"> = {
  sx: "scale-x",
  sy: "scale-y",
  sz: "scale-z",
}
const SCALE_PIN_TO_AXIS: Record<string, DimAxis> = {
  "scale-x": "x",
  "scale-y": "y",
  "scale-z": "z",
}
const SCALE_PIN_TO_GIZMO: Record<string, "sx" | "sy" | "sz"> = {
  "scale-x": "sx",
  "scale-y": "sy",
  "scale-z": "sz",
}

const pickModeGizmoAxisHit = (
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

const isMovePin = (id: string | null | undefined): id is "move-x" | "move-y" | "move-z" =>
  id === "move-x" || id === "move-y" || id === "move-z"

function hasAncestorInSet(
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

type SceneTransformSyncCtx = {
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
  }
  objects: SceneObject[]
  selectedIds: string[]
  currentFolderId: string | null
  assemblyCsgCacheRef: ViewportCanvasProps["assemblyCsgCacheRef"]
  onRequestAssemblyCsg: ViewportCanvasProps["onRequestAssemblyCsg"]
  requestViewportRender: () => void
}

function createUnbeveledScalePreviewGeometry(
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

function applySceneTransformSync({
  st,
  objects,
  selectedIds,
  currentFolderId,
  assemblyCsgCacheRef,
  onRequestAssemblyCsg,
  requestViewportRender,
}: SceneTransformSyncCtx) {
  st.latestObjects = objects
  const selSet = new Set(selectedIds)

  for (const obj of objects) {
    if (obj.isAssembly) {
      const groupNode = st.objectMap.get(obj.id) as THREE.Group | undefined
      if (!groupNode) continue
      groupNode.visible = obj.visible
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
    mesh.visible = obj.visible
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
        child.visible
    )
    if (obj.visible && !isAncestorOfCurrent && hasVisibleChild) {
      refreshAssemblyAppearanceInScene(obj.id, objects, {
        meshMap: st.meshMap,
        objectMap: st.objectMap,
        csgPreviewMap: st.csgPreviewMap,
        assemblyCsgCacheRef,
        selectedIds,
        onRequestAssemblyCsg,
      })
    } else {
      const entry = st.csgPreviewMap.get(obj.id)
      if (entry) entry.mesh.visible = false
    }
  }

  reconcileNestedAssemblyPreviews(objects, st.meshMap, st.csgPreviewMap)

  st.scene.updateMatrixWorld(true)

  const activeSelected = objects.filter(
    (o) => selSet.has(o.id) && o.visible && !o.isGhostContext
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

const isScaleGizmoPin = (id: string | null | undefined): id is "scale-x" | "scale-y" | "scale-z" =>
  id === "scale-x" || id === "scale-y" || id === "scale-z"

const ROTATE_GIZMO_TO_PIN: Record<string, "rotate-x" | "rotate-y" | "rotate-z"> = {
  rx: "rotate-x",
  ry: "rotate-y",
  rz: "rotate-z",
}
const ROTATE_PIN_TO_GIZMO: Record<string, "rx" | "ry" | "rz"> = {
  "rotate-x": "rx",
  "rotate-y": "ry",
  "rotate-z": "rz",
}
const ROTATE_PIN_TO_AXIS: Record<string, DimAxis> = {
  "rotate-x": "x",
  "rotate-y": "y",
  "rotate-z": "z",
}

const isRotatePin = (
  id: string | null | undefined
): id is "rotate-x" | "rotate-y" | "rotate-z" =>
  id === "rotate-x" || id === "rotate-y" || id === "rotate-z"

function formatOffsetDisplay(offsetCm: number, unit: LengthUnit) {
  return fmtTransform(unit === "mm" ? offsetCm * 10 : offsetCm)
}

function formatRotationDisplay(deg: number) {
  return fmt(deg)
}

interface DimEdgeView {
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

interface DimCalloutView {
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

export interface ViewportCanvasProps {
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  bgHex: string
  accentBorder: string
  bananaCm: number
  gridSizeCm: number
  gridStepCm: number
  plateAxes: PlateAxisVisibility
  plateName: string
  onRenamePlate: (name: string) => void
  placementPreview: {
    kind: PrimitiveKind | "vector"
    position: { x: number; y: number; z: number }
  } | null
  alignPreview: {
    axis: "x" | "y" | "z"
    mode: "min" | "center" | "max" | "distribute"
  } | null
  alignMode?: boolean
  onAlignSelect?: (axis: "x" | "y" | "z", mode: "min" | "center" | "max") => void
  onAlignHoverChange?: (
    preview: { axis: "x" | "y" | "z"; mode: "min" | "center" | "max" | "distribute" } | null
  ) => void
  objects: SceneObject[]
  selectedIds: string[]
  duplicatePulseNonce: number
  snapEnabled: boolean
  snapStepMm: number
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  toolMode: ToolMode
  isOrtho: boolean
  isTurntable: boolean
  setIsTurntable: React.Dispatch<React.SetStateAction<boolean>>
  showGrid: boolean
  showScaleRef: boolean
  showWireframe: boolean
  showQuads: boolean
  layOnFaceMode: boolean
  setLayOnFaceMode: React.Dispatch<React.SetStateAction<boolean>>
  marqueeSelectMode: boolean
  currentFolderId: string | null
  setCurrentFolderId: (id: string | null) => void
  navigateFolderBack: () => void
  editingGroupState: EditingGroupState | null
  enterGroupIsolation: (groupId: string, initialChildIndex?: number) => void
  enterVectorEditor: (objectId: string) => void
  enterTextEditor: (objectId: string) => void
  editingVectorId: string | null
  vectorDraftPoints: VectorPoint[]
  vectorDraftClosed: boolean
  onVectorPenPoint: (point: VectorPoint, closeRequested: boolean) => void
  onVectorPointMove: (index: number, point: VectorPoint) => void
  onVectorHandleMove: (
    index: number,
    handle: "inHandle" | "outHandle",
    point: VectorPoint
  ) => void
  onVectorCameraRotate: () => void
  exitGroupIsolation: (nextSelectedIdsAfterExit?: string[]) => Promise<void>
  applyLayOnFace: (objId: string, worldFaceNormal: THREE.Vector3) => void
  setPlateSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>
  setContextMenu: React.Dispatch<React.SetStateAction<null | { x: number; y: number }>>
  setMarqueeBox: React.Dispatch<
    React.SetStateAction<null | { x: number; y: number; w: number; h: number }>
  >
  customRefModel: { name: string; geometry: THREE.BufferGeometry } | null
  scaleRefModel?: { file?: string; name?: string }
  commitObjects: (updater: (prev: SceneObject[]) => SceneObject[], recordHistory?: boolean) => void
  historyRef: React.MutableRefObject<{ past: EditorSnapshot[]; future: EditorSnapshot[] }>
  captureHistoryRef: React.MutableRefObject<() => EditorSnapshot>
  syncHistFlags: () => void
  lengthUnit: LengthUnit
  scaleUnit: ScaleDimUnit
  assemblyCsgCacheRef: React.MutableRefObject<
    Map<
      string,
      { sig: string; geometry: THREE.BufferGeometry; partCount: number }
    >
  >
  assemblyCsgVersion: number
  sceneStructureRevision: number
  objectsRef: React.MutableRefObject<SceneObject[]>
  onTransformPreview?: (
    preview: {
      id: string
      pos: SceneObject["pos"]
      rot: SceneObject["rot"]
      scale: SceneObject["scale"]
    } | null
  ) => void
  onRequestAssemblyCsg: (
    groupId: string,
    options?: { quiet?: boolean }
  ) => void
  clippingPreview: ClippingPreviewState
  onMeasureScale?: (objectId: string | null, factor: number) => void
  measurements?: SavedMeasurement[]
  onSaveMeasurement?: (entry: Omit<SavedMeasurement, "id" | "visible"> & { id?: string }) => void
  onUpdateMeasurementOffset?: (
    id: string,
    offset: [number, number, number],
    axis: "x" | "y" | "z" | null,
    distanceCm: number
  ) => void
  onSyncMeasurementDistances?: (updates: Array<{ id: string; distanceCm: number }>) => void
  onScaleMeasurement?: (id: string, factor: number) => void
  flashingMeasure?: { id: string; seq: number } | null
}

function buildQuadWireframeGeometry(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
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
      position.getX(list[0].a), position.getY(list[0].a), position.getZ(list[0].a),
      position.getX(list[0].b), position.getY(list[0].b), position.getZ(list[0].b)
    )
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
  if (source !== geometry) source.dispose()
  return out
}

type AssemblySceneCtx = {
  meshMap: Map<string, THREE.Mesh>
  objectMap: Map<string, THREE.Object3D>
  csgPreviewMap: Map<string, { sig: string; mesh: THREE.Mesh }>
  assemblyCsgCacheRef: ViewportCanvasProps["assemblyCsgCacheRef"]
  selectedIds: string[]
  onRequestAssemblyCsg: (
    groupId: string,
    options?: { quiet?: boolean }
  ) => void
}

/** Hide nested CSG / part meshes when an ancestor group already shows a unified preview. */
function reconcileNestedAssemblyPreviews(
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

function refreshAssemblySubtree(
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

function refreshAssemblyAppearanceInScene(
  assemblyId: string,
  objects: SceneObject[],
  ctx: AssemblySceneCtx
) {
  const assembly = objects.find((object) => object.id === assemblyId)
  if (!assembly?.isAssembly) return

  const showChildMeshes = () => {
    for (const child of childrenOf(objects, assemblyId)) {
      if (child.isAssembly) continue
      const mesh = ctx.meshMap.get(child.id)
      if (!mesh) continue
      mesh.visible = child.visible && !child.isGhostContext
      const material = mesh.material
      if (material instanceof THREE.MeshStandardMaterial) {
        applySceneObjectMeshAppearance(
          material,
          mesh.geometry,
          child,
          objects,
          ctx.selectedIds
        )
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
  const csgMaterial = entry.mesh.material
  if (csgMaterial instanceof THREE.MeshStandardMaterial) {
    applySceneObjectMeshAppearance(
      csgMaterial,
      entry.mesh.geometry,
      assembly,
      objects,
      ctx.selectedIds
    )
  }
  for (const childId of descendantMeshIds(objects, assemblyId)) {
    const mesh = ctx.meshMap.get(childId)
    if (mesh) mesh.visible = false
  }
}

export function ViewportCanvas(props: ViewportCanvasProps) {
  const {
    sceneRef,
    bgHex,
    accentBorder,
    bananaCm,
    gridSizeCm,
    gridStepCm,
    plateAxes,
    plateName,
    onRenamePlate,
    placementPreview,
    alignPreview,
    alignMode = false,
    onAlignSelect,
    onAlignHoverChange,
    objects,
    selectedIds,
    duplicatePulseNonce,
    snapEnabled,
    snapStepMm,
    setSelectedIds,
    toolMode,
    isOrtho,
    isTurntable,
    setIsTurntable,
    showGrid,
    showScaleRef,
    showWireframe,
    showQuads,
    layOnFaceMode,
    setLayOnFaceMode,
    assemblyCsgCacheRef,
    assemblyCsgVersion,
    sceneStructureRevision,
    objectsRef,
    onTransformPreview,
    onRequestAssemblyCsg,
    marqueeSelectMode,
    currentFolderId,
    setCurrentFolderId,
    navigateFolderBack,
    editingGroupState,
    editingVectorId,
    vectorDraftPoints,
    vectorDraftClosed,
    onVectorPenPoint,
    onVectorPointMove,
    onVectorHandleMove,
    onVectorCameraRotate,
    enterGroupIsolation,
    enterVectorEditor,
    enterTextEditor,
    exitGroupIsolation,
    applyLayOnFace,
    setPlateSettingsOpen,
    setContextMenu,
    setMarqueeBox,
    customRefModel,
    scaleRefModel,
    commitObjects,
    historyRef,
    captureHistoryRef,
    syncHistFlags,
    lengthUnit,
    scaleUnit,
    clippingPreview,
    measurements = [],
    onSaveMeasurement,
    onUpdateMeasurementOffset,
    onSyncMeasurementDistances,
    onScaleMeasurement,
    flashingMeasure,
  } = props

  const themeColorsRef = React.useRef({ bgHex, accentBorder })
  themeColorsRef.current = { bgHex, accentBorder }
  const clipMeshPlaneScratchRef = React.useRef<
    import("../three/clippingPreview").ActiveClipPlane[]
  >([])
  const clipHelpersRef = React.useRef<THREE.Group | null>(null)
  const plateNameRef = React.useRef(plateName)
  plateNameRef.current = plateName
  const [plateNameDraft, setPlateNameDraft] = React.useState(plateName)
  const [plateNameEditPosition, setPlateNameEditPosition] = React.useState<{
    x: number
    y: number
  } | null>(null)
  const plateNameInputRef = React.useRef<HTMLInputElement>(null)
  const cancelPlateNameEditRef = React.useRef(false)

  React.useEffect(() => {
    if (!duplicatePulseNonce) return

    let frame = 0
    const waitingSince = performance.now()
    let startedAt: number | null = null
    const duration = 250
    const accent = new THREE.Color(themeColorsRef.current.accentBorder)
    const materials: Array<{
      material: THREE.MeshStandardMaterial
      emissive: THREE.Color
      intensity: number
    }> = []

    const cleanup = () => {
      for (const entry of materials) {
        entry.material.emissive.copy(entry.emissive)
        entry.material.emissiveIntensity = entry.intensity
      }
    }

    const pulse = () => {
      if (!materials.length) {
        for (const id of selectedIds) {
          const node =
            sceneRef.current?.meshMap.get(id) ||
            sceneRef.current?.objectMap.get(id)
          if (!node) continue
          node.traverse((child) => {
            if (!(child instanceof THREE.Mesh)) return
            const meshMaterials = Array.isArray(child.material)
              ? child.material
              : [child.material]
            for (const material of meshMaterials) {
              if (!(material instanceof THREE.MeshStandardMaterial)) continue
              if (materials.some((entry) => entry.material === material)) continue
              materials.push({
                material,
                emissive: material.emissive.clone(),
                intensity: material.emissiveIntensity,
              })
            }
          })
        }
        for (const entry of materials) entry.material.emissive.copy(accent)
      }

      const now = performance.now()
      if (materials.length && startedAt === null) startedAt = now
      if (startedAt === null) {
        if (now - waitingSince < 1000) frame = requestAnimationFrame(pulse)
        return
      }

      const progress = (now - startedAt) / duration
      if (progress < 1) {
        const flash = Math.sin(Math.PI * progress)
        for (const entry of materials) {
          entry.material.emissiveIntensity =
            entry.intensity + 1.1 * flash
        }
        ;(
          sceneRef.current as { requestSceneRender?: () => void } | null
        )?.requestSceneRender?.()
        frame = requestAnimationFrame(pulse)
      } else {
        cleanup()
      }
    }

    frame = requestAnimationFrame(pulse)
    return () => {
      if (frame) cancelAnimationFrame(frame)
      cleanup()
    }
  }, [duplicatePulseNonce, sceneRef])

  const mountRef = React.useRef<HTMLDivElement>(null)
  const syncSceneTransformsRef = React.useRef<(objects: SceneObject[]) => void>(
    () => {}
  )
  const [placingVectorPoint, setPlacingVectorPoint] = React.useState<number | null>(null)
  const vectorPlacingStartRef = React.useRef<{ x: number; y: number } | null>(null)
  const [vectorOverlayRevision, setVectorOverlayRevision] = React.useState(0)
  const vectorOverlayFrameRef = React.useRef<number | null>(null)
  const vectorPointerTargetRef = React.useRef<{
    index: number
    kind: "point" | "inHandle" | "outHandle"
  } | null>(null)
  const vectorCameraPanRef = React.useRef<{
    pointerId: number
    x: number
    y: number
  } | null>(null)
  const placementPreviewRef = React.useRef(placementPreview)
  placementPreviewRef.current = placementPreview
  const alignPreviewRef = React.useRef(alignPreview)
  alignPreviewRef.current = alignPreview
  const onAlignSelectRef = React.useRef(onAlignSelect)
  onAlignSelectRef.current = onAlignSelect
  const onAlignHoverChangeRef = React.useRef(onAlignHoverChange)
  onAlignHoverChangeRef.current = onAlignHoverChange
  const snapSettingsRef = React.useRef({
    enabled: snapEnabled,
    stepCm: snapStepMm / 10,
  })
  snapSettingsRef.current = { enabled: snapEnabled, stepCm: snapStepMm / 10 }
  const gridSizeRef = React.useRef(gridSizeCm)
  gridSizeRef.current = gridSizeCm
  const lengthUnitRef = React.useRef(lengthUnit)
  const scaleUnitRef = React.useRef(scaleUnit)
  const publishCalloutRef = React.useRef<(() => void) | null>(null)
  lengthUnitRef.current = lengthUnit
  scaleUnitRef.current = scaleUnit
  const scaleLengthUnit: LengthUnit =
    scaleUnit === "%" ? lengthUnit : scaleUnit
  const cornerUiRef = React.useRef({
    hoverId: null as string | null,
    pinnedId: null as string | null,
    editing: null as DimAxis | null,
    /** Shift was held while pinning this corner. */
    proportionalPin: false,
    /** Shift was held while typing or confirming the current value. */
    proportionalEdit: false,
    /** Shift was held (at least once) during a corner scale drag. */
    proportionalDrag: false,
    snapshot: null as null | { id: string; length: Partial<Record<DimAxis, number>> },
    draggingMoveAxis: false,
    draggingScaleGizmo: false,
    draggingRigScale: false,
    moveAxisSession: null as null | {
      ids: string[]
      startTransforms: Record<
        string,
        {
          pos: { x: number; y: number; z: number }
          rot: { x: number; y: number; z: number }
          scale: { sx: number; sy: number; sz: number }
          quat: THREE.Quaternion
          parentId: string | null
          worldMatrix: THREE.Matrix4
          parentWorldInv: THREE.Matrix4
        }
      >
      moveAxis: THREE.Vector3
    },
    scaleGizmoSession: null as null | {
      ids: string[]
      handleId: string
      sign: THREE.Vector3
      symmetric: boolean
    },
    draggingRotateAxis: false,
    /** Pinned screen position for gizmo value labels (does not orbit while dragging). */
    labelScreenAnchor: null as null | {
      pinId: string
      labelX: number
      labelY: number
    },
    rotateAxisSession: null as null | {
      ids: string[]
      startTransforms: Record<
        string,
        {
          pos: { x: number; y: number; z: number }
          rot: { x: number; y: number; z: number }
          scale: { sx: number; sy: number; sz: number }
          quat: THREE.Quaternion
          parentId: string | null
          worldMatrix: THREE.Matrix4
          parentWorldInv: THREE.Matrix4
        }
      >
      startAngle: number
      rotBasis: { axis: THREE.Vector3; xDir: THREE.Vector3; yDir: THREE.Vector3 }
      gizmoAxis: "rx" | "ry" | "rz"
      pivotWorld: THREE.Vector3
    },
  })
  const calloutGeomRef = React.useRef<DimCalloutView | null>(null)
  const [cornerCallout, setCornerCallout] = React.useState<DimCalloutView | null>(null)
  const dimOffsetPxRef = React.useRef<Record<DimAxis, number>>({ x: 0, y: 0, z: 0 })
  const [dimDraft, setDimDraft] = React.useState<Partial<Record<DimAxis, string>>>({})
  const dimDraftRef = React.useRef(dimDraft)
  dimDraftRef.current = dimDraft
  const bracketGeometryCache = React.useRef(new Map<string, THREE.BufferGeometry>())
  const cornerCalloutIdRef = React.useRef<string | null>(null)
  cornerCalloutIdRef.current = cornerCallout?.id ?? null
  const transformLabelInputRef = React.useRef<HTMLInputElement | null>(null)
  const cornerDimInputRefs = React.useRef<Partial<Record<DimAxis, HTMLInputElement | null>>>({})
  const activeDragRef = React.useRef<{
    scaleDrag?: { handleId: string; sign: THREE.Vector3; kind: string } | null
  } | null>(null)
  const clearAxisDraft = (axis: DimAxis) => {
    setDimDraft((draft) => {
      if (draft[axis] === undefined) return draft
      const next = { ...draft }
      delete next[axis]
      return next
    })
  }
  const commitRef = React.useRef(commitObjects)
  React.useEffect(() => {
    commitRef.current = commitObjects
  }, [commitObjects])
  const requestViewportRender = React.useCallback(() => {
    ;(
      sceneRef.current as { requestSceneRender?: () => void } | null
    )?.requestSceneRender?.()
  }, [])

  React.useEffect(() => {
    syncSceneTransformsRef.current = (objectsList) => {
      const st = sceneRef.current as SceneTransformSyncCtx["st"] | null
      if (!st) return
      applySceneTransformSync({
        st,
        objects: objectsList,
        selectedIds: st.selectedIds?.length ? st.selectedIds : selectedIds,
        currentFolderId: st.currentFolderId ?? currentFolderId,
        assemblyCsgCacheRef,
        onRequestAssemblyCsg,
        requestViewportRender,
      })
    }
  }, [
    sceneRef,
    selectedIds,
    currentFolderId,
    assemblyCsgCacheRef,
    onRequestAssemblyCsg,
    requestViewportRender,
  ])
  // Hollow tool: x-ray the selected mesh so the inner cavity / wall thickness
  // is visible. Applied after the main appearance sync (next frame), and
  // reverted as soon as the tool changes or the selection moves away.
  // The x-ray state lives in `xrayObjectIds`, which applySceneObjectMeshAppearance
  // reads, so every appearance sync keeps it (no flicker while dragging sliders).
  // This effect only updates the set on tool/selection change and refreshes once.
  React.useEffect(() => {
    const list = objectsRef.current
    const prev = new Set(xrayObjectIds)
    xrayObjectIds.clear()
    if (toolMode === "hollow") {
      for (const id of selectedIds) {
        const o = list.find((item) => item.id === id)
        // Only x-ray while a hollow is actually active; otherwise stay solid.
        if (o?.hollowBaseGeometry && o.hollowMm) xrayObjectIds.add(id)
      }
    }
    const st = sceneRef.current
    if (!st) return
    const meshMap = st.meshMap as Map<string, THREE.Mesh>
    for (const o of list) {
      const mesh = meshMap.get(o.id)
      const mat = mesh?.material
      if (!mesh || !(mat instanceof THREE.MeshStandardMaterial)) continue
      applySceneObjectMeshAppearance(mat, mesh.geometry, o, list, selectedIds)
    }
    requestViewportRender()
  }, [toolMode, selectedIds, objects, sceneRef, objectsRef, requestViewportRender])
  React.useEffect(
    () => () => {
      xrayObjectIds.clear()
    },
    []
  )

  // Measure tool: 2-point snapping (vertices, edge midpoints, edges, grid) + proportional scaling
  const measureOverlayUpdaterRef = React.useRef<((next: MeasureOverlayState) => void) | null>(null)
  const publishMeasureOverlayRef = React.useRef<(() => void) | null>(null)
  const activeSavedMeasureIdRef = React.useRef<string | null>(null)
  const measurementsRef = React.useRef(measurements)
  measurementsRef.current = measurements
  const measureCameraRef = React.useRef<{
    getCamera: () => THREE.Camera
    controls: OrbitControls
  } | null>(null)
  const measureStateRef = React.useRef<{
    hover: MeasurePoint | null
    pointA: MeasurePoint | null
    pointB: MeasurePoint | null
    offset: THREE.Vector3
    axis: "x" | "y" | "z" | null
    confirmed: boolean
    rig: MeasureRig | null
  }>({ hover: null, pointA: null, pointB: null, offset: new THREE.Vector3(), axis: null, confirmed: false, rig: null })

  const publishMeasureOverlay = React.useCallback(() => {
    const st = sceneRef.current as {
      scene?: THREE.Scene
      renderer?: THREE.WebGLRenderer
      meshMap?: Map<string, THREE.Object3D>
    } | null
    const cam = measureCameraRef.current?.getCamera()
    const ms = measureStateRef.current
    if (!cam || !st?.renderer) return
    const active = toolMode === "measure"
    const endPt = ms.pointB?.point ?? (ms.pointA && ms.hover ? ms.hover.point : null)
    const rect = st.renderer.domElement.getBoundingClientRect()
    cam.updateMatrixWorld()
    const projectPt = (pt: THREE.Vector3 | null | undefined) => {
      if (!pt) return null
      const p = pt.clone().project(cam)
      if (p.z > 1) return null
      return {
        x: ((p.x + 1) * 0.5) * rect.width,
        y: ((-p.y + 1) * 0.5) * rect.height,
      }
    }
    const resolveSavedEndpoints = (m: SavedMeasurement) => {
      let a = new THREE.Vector3(m.pointA[0], m.pointA[1], m.pointA[2])
      let b = new THREE.Vector3(m.pointB[0], m.pointB[1], m.pointB[2])
      if (m.objectIdA && m.localPointA) {
        const meshA = st.meshMap?.get(m.objectIdA)
        if (meshA) {
          meshA.updateMatrixWorld(true)
          a = new THREE.Vector3(m.localPointA[0], m.localPointA[1], m.localPointA[2]).applyMatrix4(
            meshA.matrixWorld
          )
        }
      }
      if (m.objectIdB && m.localPointB) {
        const meshB = st.meshMap?.get(m.objectIdB)
        if (meshB) {
          meshB.updateMatrixWorld(true)
          b = new THREE.Vector3(m.localPointB[0], m.localPointB[1], m.localPointB[2]).applyMatrix4(
            meshB.matrixWorld
          )
        }
      }
      return { a, b, dist: a.distanceTo(b) }
    }
    const computeDimEndpoints = (
      a: THREE.Vector3,
      b: THREE.Vector3,
      offset: THREE.Vector3,
      axis?: "x" | "y" | "z" | null
    ) => {
      if (!axis) {
        return {
          dimA: a.clone().add(offset),
          dimB: b.clone().add(offset),
          dist: a.distanceTo(b),
        }
      }
      const midPt = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5).add(offset)
      if (axis === "x") {
        return {
          dimA: new THREE.Vector3(a.x, midPt.y, midPt.z),
          dimB: new THREE.Vector3(b.x, midPt.y, midPt.z),
          dist: Math.abs(b.x - a.x),
        }
      }
      if (axis === "y") {
        return {
          dimA: new THREE.Vector3(midPt.x, a.y, midPt.z),
          dimB: new THREE.Vector3(midPt.x, b.y, midPt.z),
          dist: Math.abs(b.y - a.y),
        }
      }
      return {
        dimA: new THREE.Vector3(midPt.x, midPt.y, a.z),
        dimB: new THREE.Vector3(midPt.x, midPt.y, b.z),
        dist: Math.abs(b.z - a.z),
      }
    }
    const savedItems: SavedMeasurementScreenItem[] = []
    for (const m of measurementsRef.current) {
      if (!m.visible || m.id === activeSavedMeasureIdRef.current) continue
      const { a, b } = resolveSavedEndpoints(m)
      const off = new THREE.Vector3(m.offset[0], m.offset[1], m.offset[2])
      const { dimA: da, dimB: db, dist } = computeDimEndpoints(a, b, off, m.axis)
      const midPt = new THREE.Vector3().addVectors(da, db).multiplyScalar(0.5)
      const pA = projectPt(a)
      const pB = projectPt(b)
      const dA = projectPt(da)
      const dB = projectPt(db)
      const lbl = projectPt(midPt)
      if (!pA || !pB || !dA || !dB || !lbl) continue
      savedItems.push({
        id: m.id,
        pointAScreen: pA,
        pointBScreen: pB,
        dimAScreen: dA,
        dimBScreen: dB,
        labelScreen: lbl,
        distanceCm: dist / 10,
        label: m.label,
      })
    }
    if (!active) {
      measureOverlayUpdaterRef.current?.({
        active: false,
        hoverScreen: null,
        hoverEdgeScreen: null,
        pointAScreen: null,
        pointBScreen: null,
        dimAScreen: null,
        dimBScreen: null,
        labelScreen: null,
        distanceCm: 0,
        confirmed: false,
        canScale: false,
        savedItems,
      })
      return
    }
    const activeDim =
      ms.pointA && ms.pointB
        ? computeDimEndpoints(ms.pointA.point, ms.pointB.point, ms.offset, ms.axis)
        : null
    const distanceCm = activeDim
      ? activeDim.dist / 10
      : ms.pointA && endPt
        ? ms.pointA.point.distanceTo(endPt) / 10
        : 0
    const dimA = activeDim ? activeDim.dimA : null
    const dimB = activeDim ? activeDim.dimB : null
    const mid =
      dimA && dimB
        ? new THREE.Vector3().addVectors(dimA, dimB).multiplyScalar(0.5)
        : ms.pointA && endPt
          ? new THREE.Vector3().addVectors(ms.pointA.point, endPt).multiplyScalar(0.5)
          : null
    const sameObj =
      !!ms.pointA?.objectId &&
      !!ms.pointB?.objectId &&
      ms.pointA.objectId === ms.pointB.objectId
    const canScale = !!ms.pointB && ms.confirmed && (sameObj || selectedIds.length > 0)
    const e0 = ms.hover?.edgePoints ? projectPt(ms.hover.edgePoints[0]) : null
    const e1 = ms.hover?.edgePoints ? projectPt(ms.hover.edgePoints[1]) : null
    const hoverEdgeMid =
      !ms.pointA && ms.hover?.edgePoints
        ? new THREE.Vector3()
            .addVectors(ms.hover.edgePoints[0], ms.hover.edgePoints[1])
            .multiplyScalar(0.5)
        : null
    const hoverEdgeDistanceCm =
      !ms.pointA && ms.hover?.edgePoints
        ? ms.hover.edgePoints[0].distanceTo(ms.hover.edgePoints[1]) / 10
        : 0
    const objectCentersScreen: Array<{ x: number; y: number; isMain?: boolean }> = []
    if (st.meshMap) {
      const box = new THREE.Box3()
      const center = new THREE.Vector3()
      for (const m of st.meshMap.values()) {
        if (!m.visible) continue
        computeMeasureMeshBox(m, box)
        if (box.isEmpty()) continue
        box.getCenter(center)
        const pc = projectPt(center)
        if (pc) objectCentersScreen.push({ ...pc, isMain: true })
        const facePts = [
          new THREE.Vector3(center.x, center.y, box.max.z),
          new THREE.Vector3(center.x, center.y, box.min.z),
          new THREE.Vector3(box.min.x, center.y, center.z),
          new THREE.Vector3(box.max.x, center.y, center.z),
          new THREE.Vector3(center.x, box.min.y, center.z),
          new THREE.Vector3(center.x, box.max.y, center.z),
        ]
        for (const fp of facePts) {
          const pf = projectPt(fp)
          if (pf) objectCentersScreen.push({ ...pf, isMain: false })
        }
      }
    }
    measureOverlayUpdaterRef.current?.({
      active: true,
      hoverScreen: projectPt(ms.hover?.point),
      objectCentersScreen,
      hoverEdgeScreen: e0 && e1 ? [e0, e1] : null,
      hoverEdgeLabelScreen: projectPt(hoverEdgeMid),
      hoverEdgeDistanceCm,
      pointAScreen: projectPt(ms.pointA?.point),
      pointBScreen: projectPt(ms.pointB?.point),
      dimAScreen: projectPt(dimA),
      dimBScreen: projectPt(dimB),
      labelScreen: projectPt(mid),
      distanceCm,
      confirmed: ms.confirmed,
      canScale,
      savedItems,
    })
  }, [toolMode, selectedIds, sceneRef])

  publishMeasureOverlayRef.current = publishMeasureOverlay

  const updateMeasureOverlayAndRig = React.useCallback(() => {
    const cam = measureCameraRef.current?.getCamera()
    const ms = measureStateRef.current
    if (cam && ms.rig) {
      ms.rig.update({
        active: toolMode === "measure",
        hover: ms.hover,
        pointA: ms.pointA,
        pointB: ms.pointB,
        camera: cam,
      })
      requestViewportRender()
    }
    publishMeasureOverlay()
  }, [toolMode, requestViewportRender, publishMeasureOverlay])

  React.useEffect(() => {
    const st = sceneRef.current as {
      scene?: THREE.Scene
      renderer?: THREE.WebGLRenderer
      meshMap?: Map<string, THREE.Mesh>
    } | null
    const mc = measureCameraRef.current
    if (!st?.scene || !st?.renderer || !mc) return

    if (!measureStateRef.current.rig) {
      measureStateRef.current.rig = createMeasureRig(st.scene)
    }

    if (toolMode !== "measure") {
      activeSavedMeasureIdRef.current = null
      measureStateRef.current.hover = null
      updateMeasureOverlayAndRig()
      return
    }

    const dom = st.renderer.domElement
    const raycaster = new THREE.Raycaster()
    raycaster.firstHitOnly = true
    const platePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
    let downPos: { x: number; y: number } | null = null

    const pickSnapPoint = (clientX: number, clientY: number, shiftKey: boolean): MeasurePoint | null => {
      const cam = mc.getCamera()
      if (!cam || !st.meshMap) return null
      const rect = dom.getBoundingClientRect()
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      )
      raycaster.setFromCamera(ndc, cam)
      const meshes: THREE.Object3D[] = []
      for (const m of st.meshMap.values()) {
        if (m.visible) meshes.push(m)
      }
      const hits = raycaster.intersectObjects(meshes, true).filter(
        (h) => h.object instanceof THREE.Mesh
      )
      let snapped: MeasurePoint | null = snapMeasureObjectKeyPoints(
        meshes,
        ndc,
        cam,
        rect.width,
        rect.height,
        12
      )
      if (!snapped && hits.length > 0) {
        snapped = snapMeasureHit(hits[0], cam, rect.height)
      }
      if (snapped && shiftKey && measureStateRef.current.pointA && !measureStateRef.current.pointB) {
        snapped = {
          ...snapped,
          point: applyMeasureAxisLock(measureStateRef.current.pointA.point, snapped.point),
        }
      }
      return snapped
    }

    const computeOffsetFromCursor = (clientX: number, clientY: number, shiftKey: boolean) => {
      const ms = measureStateRef.current
      const cam = mc.getCamera()
      if (!cam || !ms.pointA || !ms.pointB) return
      const a = ms.pointA.point
      const b = ms.pointB.point
      const dir = new THREE.Vector3().subVectors(b, a)
      if (dir.lengthSq() < 1e-8) {
        ms.offset.set(0, 0, 0)
        return
      }
      dir.normalize()
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
      const camDir = new THREE.Vector3()
      cam.getWorldDirection(camDir)
      const rect = dom.getBoundingClientRect()
      const midNdc = mid.clone().project(cam)
      const midScreenX = ((midNdc.x + 1) * 0.5) * rect.width
      const midScreenY = ((-midNdc.y + 1) * 0.5) * rect.height
      const cursorVecX = clientX - rect.left - midScreenX
      const cursorVecY = clientY - rect.top - midScreenY
      const cursorLen = Math.hypot(cursorVecX, cursorVecY)

      const axisVec: Record<"x" | "y" | "z", THREE.Vector3> = {
        x: new THREE.Vector3(1, 0, 0),
        y: new THREE.Vector3(0, 1, 0),
        z: new THREE.Vector3(0, 0, 1),
      }
      const screenAlignFor = (v: THREE.Vector3) => {
        if (cursorLen <= 1e-3) return 0
        const tipNdc = mid.clone().add(v).project(cam)
        const sx = ((tipNdc.x + 1) * 0.5) * rect.width - midScreenX
        const sy = ((-tipNdc.y + 1) * 0.5) * rect.height - midScreenY
        const sLen = Math.hypot(sx, sy)
        return sLen > 1e-3 ? Math.abs((cursorVecX * sx + cursorVecY * sy) / (cursorLen * sLen)) : 0
      }

      const deltas = {
        x: Math.abs(b.x - a.x),
        y: Math.abs(b.y - a.y),
        z: Math.abs(b.z - a.z),
      }
      const activeAxes = (["x", "y", "z"] as const).filter((k) => deltas[k] > 0.05)

      let bestOffsetDir: THREE.Vector3 | null = null
      if (shiftKey || activeAxes.length === 0) {
        ms.axis = null
        let bestAlign = -1
        for (const k of ["x", "y", "z"] as const) {
          const ax = axisVec[k]
          if (Math.abs(ax.dot(dir)) >= 0.92) continue
          const perpAx = ax.clone().addScaledVector(dir, -ax.dot(dir))
          if (perpAx.lengthSq() < 1e-6) continue
          perpAx.normalize()
          const align = screenAlignFor(perpAx)
          if (align > bestAlign) {
            bestAlign = align
            bestOffsetDir = perpAx
          }
        }
      } else if (activeAxes.length === 1) {
        ms.axis = activeAxes[0]
        let bestAlign = -1
        for (const k of ["x", "y", "z"] as const) {
          if (k === ms.axis) continue
          const align = screenAlignFor(axisVec[k])
          if (align > bestAlign) {
            bestAlign = align
            bestOffsetDir = axisVec[k]
          }
        }
      } else {
        let bestOffKey: "x" | "y" | "z" = "z"
        let bestOffAlign = -1
        for (const k of ["x", "y", "z"] as const) {
          const align = screenAlignFor(axisVec[k])
          if (align > bestOffAlign) {
            bestOffAlign = align
            bestOffKey = k
          }
        }
        bestOffsetDir = axisVec[bestOffKey]
        const remaining = activeAxes.filter((k) => k !== bestOffKey)
        let bestMeasureKey = remaining[0] ?? activeAxes[0]
        let minMeasureAlign = Infinity
        for (const k of remaining) {
          const align = screenAlignFor(axisVec[k])
          if (align < minMeasureAlign) {
            minMeasureAlign = align
            bestMeasureKey = k
          }
        }
        ms.axis = bestMeasureKey
      }

      const planeNorm = bestOffsetDir
        ? new THREE.Vector3().crossVectors(bestOffsetDir, camDir).cross(bestOffsetDir).normalize()
        : camDir
      const offsetPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        planeNorm.lengthSq() > 1e-6 ? planeNorm : camDir,
        mid
      )
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      )
      raycaster.setFromCamera(ndc, cam)
      const hit = new THREE.Vector3()
      if (raycaster.ray.intersectPlane(offsetPlane, hit)) {
        const delta = hit.sub(mid)
        if (!ms.axis) delta.addScaledVector(dir, -delta.dot(dir))
        if (bestOffsetDir) {
          ms.offset.copy(bestOffsetDir).multiplyScalar(delta.dot(bestOffsetDir))
        } else {
          ms.offset.copy(delta)
        }
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      const ms = measureStateRef.current
      if (ms.pointA && ms.pointB && !ms.confirmed) {
        computeOffsetFromCursor(e.clientX, e.clientY, e.shiftKey)
        ms.hover = null
      } else {
        ms.hover = pickSnapPoint(e.clientX, e.clientY, e.shiftKey)
      }
      updateMeasureOverlayAndRig()
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        e.stopImmediatePropagation()
        downPos = { x: e.clientX, y: e.clientY }
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0 || !downPos) return
      e.stopImmediatePropagation()
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y)
      downPos = null
      if (moved >= 5) return
      const ms = measureStateRef.current
      if (ms.pointA && ms.pointB && !ms.confirmed) {
        computeOffsetFromCursor(e.clientX, e.clientY, e.shiftKey)
        if (activeSavedMeasureIdRef.current) {
          const dist = ms.axis
            ? Math.abs(ms.pointB.point[ms.axis] - ms.pointA.point[ms.axis])
            : ms.pointA.point.distanceTo(ms.pointB.point)
          onUpdateMeasurementOffset?.(
            activeSavedMeasureIdRef.current,
            [ms.offset.x, ms.offset.y, ms.offset.z],
            ms.axis,
            dist
          )
          activeSavedMeasureIdRef.current = null
        }
        ms.pointA = null
        ms.pointB = null
        ms.offset.set(0, 0, 0)
        ms.axis = null
        ms.confirmed = false
        updateMeasureOverlayAndRig()
        return
      }
      const snapped = pickSnapPoint(e.clientX, e.clientY, e.shiftKey)
      if (!snapped || snapped.objectId === null) {
        activeSavedMeasureIdRef.current = null
        ms.pointA = null
        ms.pointB = null
        ms.offset.set(0, 0, 0)
        ms.confirmed = false
        updateMeasureOverlayAndRig()
        return
      }
      if (!ms.pointA || ms.pointB) {
        activeSavedMeasureIdRef.current = null
        ms.pointA = snapped
        ms.pointB = null
        ms.offset.set(0, 0, 0)
        ms.confirmed = false
      } else {
        ms.pointB = snapped
        ms.offset.set(0, 0, 0)
        ms.confirmed = false
        const id = `meas-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        activeSavedMeasureIdRef.current = id
        const toLocalTuple = (
          objectId: string | null,
          worldPt: THREE.Vector3
        ): [number, number, number] | undefined => {
          if (!objectId) return undefined
          const mesh = st.meshMap?.get(objectId)
          if (!mesh) return undefined
          mesh.updateMatrixWorld(true)
          const lp = mesh.worldToLocal(worldPt.clone())
          return [lp.x, lp.y, lp.z]
        }
        onSaveMeasurement?.({
          id,
          pointA: [
            ms.pointA.point.x,
            ms.pointA.point.y,
            ms.pointA.point.z,
          ],
          pointB: [
            ms.pointB.point.x,
            ms.pointB.point.y,
            ms.pointB.point.z,
          ],
          objectIdA: ms.pointA.objectId ?? undefined,
          localPointA: toLocalTuple(ms.pointA.objectId, ms.pointA.point),
          objectIdB: ms.pointB.objectId ?? undefined,
          localPointB: toLocalTuple(ms.pointB.objectId, ms.pointB.point),
          offset: [0, 0, 0],
          distanceCm: ms.pointA.point.distanceTo(ms.pointB.point),
        })
      }
      updateMeasureOverlayAndRig()
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        measureStateRef.current.pointA = null
        measureStateRef.current.pointB = null
        measureStateRef.current.offset.set(0, 0, 0)
        measureStateRef.current.confirmed = false
        updateMeasureOverlayAndRig()
      }
    }

    dom.addEventListener("pointermove", onPointerMove)
    dom.addEventListener("pointerdown", onPointerDown, true)
    dom.addEventListener("pointerup", onPointerUp, true)
    window.addEventListener("keydown", onKeyDown)
    updateMeasureOverlayAndRig()

    return () => {
      dom.removeEventListener("pointermove", onPointerMove)
      dom.removeEventListener("pointerdown", onPointerDown, true)
      dom.removeEventListener("pointerup", onPointerUp, true)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [toolMode, snapEnabled, sceneRef, updateMeasureOverlayAndRig, onSaveMeasurement, onUpdateMeasurementOffset])

  // Keep saved measurements SVG/HTML overlay synced on state and object transforms
  React.useEffect(() => {
    const ms = measureStateRef.current
    if (
      objects.length === 0 ||
      (activeSavedMeasureIdRef.current &&
        !measurements.some((m) => m.id === activeSavedMeasureIdRef.current))
    ) {
      activeSavedMeasureIdRef.current = null
      ms.pointA = null
      ms.pointB = null
      ms.offset.set(0, 0, 0)
      ms.confirmed = false
    }
    const raf = requestAnimationFrame(() => {
      updateMeasureOverlayAndRig()
      const st = sceneRef.current as { meshMap?: Map<string, THREE.Object3D> } | null
      if (st?.meshMap && onSyncMeasurementDistances && measurementsRef.current.length > 0) {
        const updates: Array<{ id: string; distanceCm: number }> = []
        for (const m of measurementsRef.current) {
          if (!m.objectIdA && !m.objectIdB) continue
          let a = new THREE.Vector3(m.pointA[0], m.pointA[1], m.pointA[2])
          let b = new THREE.Vector3(m.pointB[0], m.pointB[1], m.pointB[2])
          if (m.objectIdA && m.localPointA) {
            const meshA = st.meshMap.get(m.objectIdA)
            if (meshA) {
              meshA.updateMatrixWorld(true)
              a = new THREE.Vector3(m.localPointA[0], m.localPointA[1], m.localPointA[2]).applyMatrix4(
                meshA.matrixWorld
              )
            }
          }
          if (m.objectIdB && m.localPointB) {
            const meshB = st.meshMap.get(m.objectIdB)
            if (meshB) {
              meshB.updateMatrixWorld(true)
              b = new THREE.Vector3(m.localPointB[0], m.localPointB[1], m.localPointB[2]).applyMatrix4(
                meshB.matrixWorld
              )
            }
          }
          const d =
            m.axis === "x"
              ? Math.abs(b.x - a.x)
              : m.axis === "y"
                ? Math.abs(b.y - a.y)
                : m.axis === "z"
                  ? Math.abs(b.z - a.z)
                  : a.distanceTo(b)
          if (Math.abs(d - m.distanceCm) > 1e-3) {
            updates.push({ id: m.id, distanceCm: d })
          }
        }
        if (updates.length > 0) onSyncMeasurementDistances(updates)
      }
    })
    return () => cancelAnimationFrame(raf)
  }, [measurements, objects, toolMode, sceneRef, updateMeasureOverlayAndRig, onSyncMeasurementDistances])

  React.useEffect(() => {
    return () => {
      measureStateRef.current.rig?.dispose()
      measureStateRef.current.rig = null
    }
  }, [])

  // Hollow tool: highlight the inner cavity surface (cyan) so the empty space
  // and the wall thickness are readable through the pale outer skin.
  React.useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const st = sceneRef.current
      if (!st) return
      const meshMap = st.meshMap as Map<string, THREE.Mesh>
      const list = objectsRef.current
      const wanted = new Set<string>()
      if (toolMode === "hollow") {
        for (const id of selectedIds) {
          const o = list.find((item) => item.id === id)
          if (o?.hollowBaseGeometry && o.hollowMm) wanted.add(id)
        }
      }
      for (const [id, mesh] of meshMap) {
        const existing = mesh.getObjectByName("hollow_cavity_overlay") as
          | THREE.Mesh
          | undefined
        if (existing && !wanted.has(id)) {
          mesh.remove(existing)
          existing.geometry.dispose()
          ;(existing.material as THREE.Material).dispose()
        }
      }
      for (const id of wanted) {
        const mesh = meshMap.get(id)
        const o = list.find((item) => item.id === id)
        if (!mesh || !o?.hollowBaseGeometry) continue
        const existing = mesh.getObjectByName("hollow_cavity_overlay") as
          | THREE.Mesh
          | undefined
        if (existing && existing.userData.srcUuid === o.geometry.uuid) continue
        if (existing) {
          mesh.remove(existing)
          existing.geometry.dispose()
          ;(existing.material as THREE.Material).dispose()
        }
        const cavity = buildCavityGeometry(
          o.geometry,
          o.hollowBaseGeometry,
          o.hollowMm ?? 1
        )
        if (!cavity) continue
        const overlay = new THREE.Mesh(
          cavity.clone(),
          new THREE.MeshStandardMaterial({
            color: "#7FB2D1",
            emissive: "#3A7CA5",
            emissiveIntensity: 0.18,
            roughness: 0.7,
            metalness: 0,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.5,
            depthWrite: false,
            clippingPlanes: (mesh.material as THREE.Material).clippingPlanes ?? undefined,
          })
        )
        overlay.name = "hollow_cavity_overlay"
        overlay.userData.srcUuid = o.geometry.uuid
        overlay.renderOrder = 5
        overlay.raycast = () => {}
        mesh.add(overlay)
      }
      requestViewportRender()
    })
    return () => cancelAnimationFrame(frame)
  }, [toolMode, selectedIds, objects, sceneRef, objectsRef, requestViewportRender])

  const onRequestAssemblyCsgRef = React.useRef(onRequestAssemblyCsg)
  React.useEffect(() => {
    onRequestAssemblyCsgRef.current = onRequestAssemblyCsg
  }, [onRequestAssemblyCsg])
  const onTransformPreviewRef = React.useRef(onTransformPreview)
  React.useEffect(() => {
    onTransformPreviewRef.current = onTransformPreview
  }, [onTransformPreview])
  const transformPreviewSentAtRef = React.useRef(0)
  const selectedIdsLiveRef = React.useRef(selectedIds)
  selectedIdsLiveRef.current = selectedIds
  const applySelectedIdsRef = React.useRef<
    (next: string[] | ((cur: string[]) => string[])) => void
  >(() => {})
  applySelectedIdsRef.current = (next) => {
    const resolved =
      typeof next === "function" ? next(selectedIdsLiveRef.current) : next
    selectedIdsLiveRef.current = resolved
    const st = sceneRef.current as { selectedIds?: string[] } | null
    if (st) st.selectedIds = resolved
    setSelectedIds(resolved)
  }
  const pendingDragCommitRef = React.useRef<{
    updater: (prev: SceneObject[]) => SceneObject[]
    recordHistory: boolean
  } | null>(null)
  const dragCommitFrameRef = React.useRef<number | null>(null)
  // Preview grouped drags in Three.js and commit editor state once on release.
  const dragPreviewHandlerRef = React.useRef<
    | ((
        updater: (prev: SceneObject[]) => SceneObject[],
        recordHistory: boolean
      ) => boolean)
    | null
  >(null)
  const dragPreviewActiveRef = React.useRef(false)
  const flushDragCommit = React.useCallback(() => {
    if (dragCommitFrameRef.current !== null) {
      cancelAnimationFrame(dragCommitFrameRef.current)
      dragCommitFrameRef.current = null
    }
    const pending = pendingDragCommitRef.current
    pendingDragCommitRef.current = null
    if (!pending) return false
    const previewed =
      dragPreviewHandlerRef.current?.(
        pending.updater,
        pending.recordHistory
      ) || false
    if (!previewed) {
      commitRef.current(pending.updater, pending.recordHistory)
    } else {
      dragPreviewActiveRef.current = true
    }
    return true
  }, [])
  const scheduleDragCommit = React.useCallback(
    (
      updater: (prev: SceneObject[]) => SceneObject[],
      recordHistory = false
    ) => {
      pendingDragCommitRef.current = { updater, recordHistory }
      if (dragCommitFrameRef.current !== null) return
      dragCommitFrameRef.current = requestAnimationFrame(() => {
        dragCommitFrameRef.current = null
        flushDragCommit()
      })
    },
    [flushDragCommit]
  )

  React.useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(themeColorsRef.current.bgHex)

    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    const aspect = w / h
    const dist = 25 * 7.5

    const perspCam = new THREE.PerspectiveCamera(36, aspect, 1, 5000)
    perspCam.up.set(0, 0, 1)
    perspCam.position.set(dist * 0.85, -dist * 1.15, dist * 0.88)

    const halfH = 25 * 5.0
    const orthoCam = new THREE.OrthographicCamera(
      -halfH * aspect,
      halfH * aspect,
      halfH,
      -halfH,
      -3000,
      5000
    )
    orthoCam.up.set(0, 0, 1)
    orthoCam.position.copy(perspCam.position)

    let activeCam: THREE.PerspectiveCamera | THREE.OrthographicCamera = perspCam

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: false,
      stencil: true,
    })
    renderer.setPixelRatio(viewportRendererPixelRatio())
    renderer.setSize(w, h)
    renderer.domElement.style.touchAction = "none"
    renderer.localClippingEnabled = true
    container.innerHTML = ""
    container.appendChild(renderer.domElement)

    const pmremGenerator = new THREE.PMREMGenerator(renderer)
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04)
    scene.environment = envTarget.texture
    pmremGenerator.dispose()

    const controls = new OrbitControls(activeCam, renderer.domElement)
    measureCameraRef.current = { getCamera: () => activeCam, controls }
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.zoomSpeed = 1.0
    const onDomWheel = (event: WheelEvent) => {
      const isTouchpad =
        event.ctrlKey ||
        (event.deltaMode === 0 &&
          Math.abs(event.deltaY) > 0 &&
          Math.abs(event.deltaY) < 45)
      controls.zoomSpeed = isTouchpad ? 5.0 : 1.0
    }
    renderer.domElement.addEventListener("wheel", onDomWheel, {
      capture: true,
      passive: true,
    })
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.ROTATE,
    }
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    }
    let controlsInteracting = false
    let sceneRevision = 0
    let renderedRevision = -1
    const cameraBeforeUpdate = new THREE.Vector3()
    const targetBeforeUpdate = new THREE.Vector3()
    let raf = 0
    let animateImpl: () => void = () => {}

    const scheduleFrame = () => {
      if (raf) return
      raf = requestAnimationFrame(() => animateImpl())
    }
    const requestSceneRender = () => {
      sceneRevision++
      scheduleFrame()
    }

    let tempOrthoFromPreset = false
    const tempOrthoQuat = new THREE.Quaternion()

    const onControlsStart = () => {
      controlsInteracting = true
      scheduleFrame()
      if (sceneRef.current?.isEditingVector && sceneRef.current.toolMode !== "pen") {
        sceneRef.current?.onVectorCameraRotate?.()
      }
    }
    const onControlsEnd = () => {
      controlsInteracting = false
      scheduleFrame()
    }
    const onControlsChange = () => {
      if (tempOrthoFromPreset && activeCam.quaternion.angleTo(tempOrthoQuat) > 1e-4) {
        tempOrthoFromPreset = false
        internalHandle.setOrthoMode(false)
      }
      scheduleFrame()
    }
    controls.addEventListener("start", onControlsStart)
    controls.addEventListener("end", onControlsEnd)
    controls.addEventListener("change", onControlsChange)
    const updateVectorOverlay = () => {
      if (!sceneRef.current?.isEditingVector) return
      if (vectorOverlayFrameRef.current !== null) return
      vectorOverlayFrameRef.current = requestAnimationFrame(() => {
        vectorOverlayFrameRef.current = null
        setVectorOverlayRevision((revision) => revision + 1)
      })
    }
    controls.addEventListener("change", updateVectorOverlay)

    scene.add(new THREE.AmbientLight(0xffffff, 0.36))
    const hemi = new THREE.HemisphereLight(0xffffff, 0x303030, 0.42)
    hemi.position.set(0, 0, 300)
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.15)
    keyLight.position.set(-190, -240, 310)
    const fillLight = new THREE.DirectionalLight(0xffffff, 0.42)
    fillLight.position.set(240, 160, 95)
    const rimLight = new THREE.DirectionalLight(0xffffff, 0.35)
    rimLight.position.set(40, 260, -140)
    scene.add(hemi, keyLight, fillLight, rimLight)

    const plateObj = createBuildPlate(
      gridSizeCm,
      gridStepCm,
      plateName,
      plateAxes
    )
    scene.add(plateObj.group)

    let placementGhost: THREE.Mesh | null = null
    let placementGhostKind: PrimitiveKind | "vector" | null = null
    const alignGhostGroup = new THREE.Group()
    alignGhostGroup.renderOrder = 20
    scene.add(alignGhostGroup)
    const alignGuideGroup = new THREE.Group()
    alignGuideGroup.renderOrder = 21
    scene.add(alignGuideGroup)
    const alignGuideMat = new THREE.LineDashedMaterial({
      color: 0xffffff,
      dashSize: 4,
      gapSize: 3,
      transparent: true,
      opacity: 0.9,
      depthTest: true,
    })
    const clearAlignGuides = () => {
      for (const ch of alignGuideGroup.children) {
        if (ch instanceof THREE.LineSegments) ch.geometry.dispose()
      }
      alignGuideGroup.clear()
    }
    const alignRigGroup = new THREE.Group()
    scene.add(alignRigGroup)
    let lastAlignRigKey = ""
    let hoveredAlignDot: { axis: "x" | "y" | "z"; mode: "min" | "center" | "max" } | null = null
    const alignDotGeo = new THREE.SphereGeometry(1, 16, 12)
    const alignDotMeshes: THREE.Mesh[] = []
    const alignDotMats = {
      x: new THREE.MeshBasicMaterial({ color: 0xeb9090 }),
      y: new THREE.MeshBasicMaterial({ color: 0x78d896 }),
      z: new THREE.MeshBasicMaterial({ color: 0x84b4f8 }),
    }
    const alignRigAxisMats = {
      x: new THREE.LineBasicMaterial({ color: 0xeb9090, depthTest: true }),
      y: new THREE.LineBasicMaterial({ color: 0x78d896, depthTest: true }),
      z: new THREE.LineBasicMaterial({ color: 0x84b4f8, depthTest: true }),
    }
    const clearAlignRig = () => {
      for (const ch of alignRigGroup.children) {
        if (ch instanceof THREE.LineSegments) ch.geometry.dispose()
      }
      alignRigGroup.clear()
      alignDotMeshes.length = 0
    }
    let lastAlignGhostKey = ""
    const alignGhostMaterial = new THREE.MeshStandardMaterial({
      color: themeColorsRef.current.accentBorder,
      transparent: true,
      opacity: 0.36,
      roughness: 0.65,
      metalness: 0,
      depthWrite: false,
      emissive: themeColorsRef.current.accentBorder,
      emissiveIntensity: 0.2,
    })
    let vectorPointDragIndex: number | null = null
    const placementGhostMaterial = new THREE.MeshStandardMaterial({
      color: themeColorsRef.current.accentBorder,
      transparent: true,
      opacity: 0.42,
      roughness: 0.65,
      metalness: 0,
      depthWrite: false,
      emissive: themeColorsRef.current.accentBorder,
      emissiveIntensity: 0.12,
    })

    const refGroup = new THREE.Group()
    refGroup.add(createBananaMesh(bananaCm))
    refGroup.position.set(0, (gridSizeCm * 10) / 2 + 55, 0)
    scene.add(refGroup)

    const gizmoCtrl = buildModeGizmo()
    gizmoCtrl.root.visible = false
    scene.add(gizmoCtrl.root)

    const transformRig = createTransformBoxRig()
    transformRig.root.visible = false
    scene.add(transformRig.root)

    const faceHighlightMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(themeColorsRef.current.accentBorder),
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        depthTest: true,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    )
    faceHighlightMesh.visible = false
    faceHighlightMesh.renderOrder = 25
    scene.add(faceHighlightMesh)

    let lastHighlightedSig = ""
    let lastRigHoveredId: string | null = null
    let lastGizmoHoveredId: string | null = null
    let leftPointerDownInfo: { x: number; y: number; onCanvas: boolean } | null =
      null
    const clearFaceHighlight = (): boolean => {
      if (faceHighlightMesh.visible) {
        faceHighlightMesh.visible = false
        faceHighlightMesh.geometry.dispose()
        faceHighlightMesh.geometry = new THREE.BufferGeometry()
        lastHighlightedSig = ""
        return true
      }
      return false
    }

    const meshMap = new Map<string, THREE.Mesh>()
    const objectMap = new Map<string, THREE.Object3D>()
    const csgPreviewMap = new Map<string, { sig: string; mesh: THREE.Mesh }>()
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    const dragPlane = new THREE.Plane()
    const hitPt = new THREE.Vector3()

    let activeDrag: null | {
      axis: string
      ids: string[]
      snapshot: EditorSnapshot
      pivotWorld: THREE.Vector3
      startHit: THREE.Vector3
      startScreenX: number
      startScreenY: number
      startTransforms: Record<
        string,
        {
          pos: { x: number; y: number; z: number }
          rot: { x: number; y: number; z: number }
          scale: { sx: number; sy: number; sz: number }
          quat: THREE.Quaternion
          parentId: string | null
          worldMatrix: THREE.Matrix4
          parentWorldInv: THREE.Matrix4
        }
      >
      startAngle: number
      lastRotateAngle: number
      accumulatedRotateAngle: number
      scaleDrag: null | {
        kind: "corner" | "face" | "center"
        handleId: string
        sign: THREE.Vector3
        center: THREE.Vector3
        quat: THREE.Quaternion
        hx: number
        hy: number
        hz: number
        pullLocal?: THREE.Vector3
        /** Full-span edge lengths in cm at pointer-down (corner uniform / callout). */
        baseLengths?: Partial<Record<DimAxis, number>>
      }
      moveAxis: THREE.Vector3 | null
      movePlane: null | {
        axisA: THREE.Vector3
        axisB: THREE.Vector3
      }
      rotBasis: null | { axis: THREE.Vector3; xDir: THREE.Vector3; yDir: THREE.Vector3 }
    } = null
    const applySceneObjectTransformToNode = (
      obj: SceneObject,
      node: THREE.Object3D
    ) => {
      node.position.set(obj.pos.x * 10, obj.pos.y * 10, obj.pos.z * 10)
      node.rotation.set(
        THREE.MathUtils.degToRad(obj.rot.x),
        THREE.MathUtils.degToRad(obj.rot.y),
        THREE.MathUtils.degToRad(obj.rot.z),
        "ZYX"
      )
      node.scale.set(obj.scale.sx, obj.scale.sy, obj.scale.sz)
      node.updateMatrixWorld(true)
    }

    const scaleBevelSwaps = new Map<
      string,
      {
        mesh: THREE.Mesh
        originalGeometry: THREE.BufferGeometry
        tempGeometry: THREE.BufferGeometry
        wireOverlayWasVisible: boolean
      }
    >()
    let scaleBevelSwapInitialized = false

    const restoreScaleBevelSwaps = () => {
      if (!scaleBevelSwaps.size) {
        scaleBevelSwapInitialized = false
        return
      }
      for (const entry of scaleBevelSwaps.values()) {
        if (entry.mesh.geometry === entry.tempGeometry) {
          entry.mesh.geometry = entry.originalGeometry
        }
        const wireOverlay = entry.mesh.getObjectByName("wireframe_overlay")
        if (wireOverlay) wireOverlay.visible = entry.wireOverlayWasVisible
        entry.tempGeometry.dispose()
      }
      scaleBevelSwaps.clear()
      scaleBevelSwapInitialized = false
    }

    dragPreviewHandlerRef.current = (updater, recordHistory) => {
      if (recordHistory || !activeDrag) return false
      const st = sceneRef.current
      if (!st) return false
      const objects = st.latestObjects
      if (!objects?.length) return false

      if (activeDrag.scaleDrag && !scaleBevelSwapInitialized) {
        scaleBevelSwapInitialized = true
        const targetIds = new Set<string>()
        for (const id of Object.keys(activeDrag.startTransforms)) {
          const obj = objects.find((item) => item.id === id)
          if (!obj) continue
          if (obj.isAssembly) {
            for (const childId of descendantMeshIds(objects, id)) {
              targetIds.add(childId)
            }
          } else {
            targetIds.add(id)
          }
        }
        for (const id of targetIds) {
          const obj = objects.find((item) => item.id === id)
          const mesh = meshMap.get(id)
          if (
            !obj ||
            !mesh ||
            obj.isAssembly ||
            !primitiveSupportsEdgeBevel(obj.primitiveKind) ||
            !primitiveHasActiveEdgeBevel(obj) ||
            obj.geometry.attributes?.color ||
            mesh.geometry !== obj.geometry
          ) {
            continue
          }
          const tempGeometry = createUnbeveledScalePreviewGeometry(obj)
          const wireOverlay = mesh.getObjectByName("wireframe_overlay")
          const wireOverlayWasVisible = wireOverlay ? wireOverlay.visible : false
          if (wireOverlay) wireOverlay.visible = false
          mesh.geometry = tempGeometry
          scaleBevelSwaps.set(id, {
            mesh,
            originalGeometry: obj.geometry,
            tempGeometry,
            wireOverlayWasVisible,
          })
        }
      }

      const nextObjects = updater(objects)
      for (const id of Object.keys(activeDrag.startTransforms)) {
        const updated = nextObjects.find((item) => item.id === id)
        if (!updated) continue
        const node = objectMap.get(id) || meshMap.get(id)
        if (!node) continue
        applySceneObjectTransformToNode(updated, node)
      }
      st.latestObjects = nextObjects
      requestSceneRender()
      return true
    }

    let marqueeState: null | {
      startX: number
      startY: number
      additive: boolean
      baseSelection: string[]
    } = null
    let emptyPointerDown: null | { x: number; y: number } = null
    let rightPointerDown: null | { x: number; y: number } = null
    const TOUCH_LONG_PRESS_MS = 500
    const TOUCH_LONG_PRESS_MOVE_PX = 12
    let touchLongPressTimer: ReturnType<typeof setTimeout> | null = null
    let touchLongPressPointerId: number | null = null
    let touchLongPressStart: null | { x: number; y: number } = null
    let touchLongPressFired = false
    const TAP_MOVE_PX = 5
    let pendingAdditiveTap: null | {
      id: string
      x: number
      y: number
      pointerId: number
      baseSelection: string[]
    } = null
    let pendingAdditiveToggle: null | {
      id: string
      x: number
      y: number
      pointerId: number
    } = null

    const cancelTouchLongPress = () => {
      if (touchLongPressTimer != null) {
        clearTimeout(touchLongPressTimer)
        touchLongPressTimer = null
      }
    }

    const clearTouchLongPressTracking = () => {
      cancelTouchLongPress()
      touchLongPressPointerId = null
      touchLongPressStart = null
    }

    const openContextMenuAt = (clientX: number, clientY: number) => {
      updateRayFromClient(clientX, clientY)
      const mHits = withFirstHitOnly(raycaster, () =>
        raycaster.intersectObjects(getInteractiveMeshes(), false)
      )
      if (mHits.length > 0) {
        const rawHitId = mHits[0].object.userData?.objId as string
        const objs = sceneRef.current?.latestObjects || []
        const folderId = sceneRef.current?.currentFolderId ?? null
        const hitId = rawHitId ? selectTargetInFolder(objs, rawHitId, folderId) : ""
        const curSel: string[] = sceneRef.current?.selectedIds || []
        if (hitId && !curSel.includes(hitId)) applySelectedIds([hitId])
      }
      const rect = renderer.domElement.getBoundingClientRect()
      setContextMenu({
        x: Math.min(rect.width - 190, Math.max(12, clientX - rect.left)),
        y: Math.min(rect.height - 230, Math.max(12, clientY - rect.top)),
      })
    }

    const scheduleTouchLongPress = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return
      clearTouchLongPressTracking()
      touchLongPressPointerId = e.pointerId
      touchLongPressStart = { x: e.clientX, y: e.clientY }
      touchLongPressFired = false
      touchLongPressTimer = window.setTimeout(() => {
        touchLongPressTimer = null
        const start = touchLongPressStart
        if (!start) return
        if (sceneRef.current?.layOnFaceMode) return
        if (
          sceneRef.current?.isEditingVector &&
          sceneRef.current.toolMode === "pen"
        ) {
          return
        }
        touchLongPressFired = true
        controls.enabled = true
        emptyPointerDown = null
        lastLeftClick = null
        pendingAdditiveTap = null
        pendingAdditiveToggle = null
        marqueeState = null
        setMarqueeBox(null)
        if (activeDrag) {
          disposeEditorSnapshot(activeDrag.snapshot)
          restoreScaleBevelSwaps()
          activeDrag = null
          activeDragRef.current = null
          dragPreviewActiveRef.current = false
        }
        openContextMenuAt(start.x, start.y)
        navigator.vibrate?.(12)
      }, TOUCH_LONG_PRESS_MS)
    }
    let lastLeftClick:
      | { time: number; x: number; y: number; objectId: string }
      | null = null
    let lastVectorPointerDown:
      | { time: number; x: number; y: number; objectId: string }
      | null = null

    const updateRayFromClient = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(pointer, activeCam)
    }

    const updateRay = (e: PointerEvent) => {
      updateRayFromClient(e.clientX, e.clientY)
    }

    const captureStartTransforms = (ids: string[]) => {
      const map: Record<
        string,
        {
          pos: { x: number; y: number; z: number }
          rot: { x: number; y: number; z: number }
          scale: { sx: number; sy: number; sz: number }
          quat: THREE.Quaternion
          parentId: string | null
          worldMatrix: THREE.Matrix4
          parentWorldInv: THREE.Matrix4
        }
      > = {}
      const objs = sceneRef.current?.latestObjects || []
      const euler = new THREE.Euler(0, 0, 0, "ZYX")
      for (const id of ids) {
        const o = objs.find((item) => item.id === id)
        if (!o || !(objectMap.get(id) || meshMap.get(id))) continue
        const worldMat = worldMatrixOf(objs, o)
        const worldQuat = new THREE.Quaternion()
        worldMat.decompose(new THREE.Vector3(), worldQuat, new THREE.Vector3())
        const parentWorldInv = parentWorldMatrix(objs, o.parentId ?? null).invert()
        euler.set(
          THREE.MathUtils.degToRad(o.rot.x),
          THREE.MathUtils.degToRad(o.rot.y),
          THREE.MathUtils.degToRad(o.rot.z)
        )
        map[id] = {
          pos: { x: o.pos.x, y: o.pos.y, z: o.pos.z },
          rot: { x: o.rot.x, y: o.rot.y, z: o.rot.z },
          scale: { sx: o.scale.sx, sy: o.scale.sy, sz: o.scale.sz },
          quat: o.parentId ? worldQuat : new THREE.Quaternion().setFromEuler(euler),
          parentId: o.parentId ?? null,
          worldMatrix: worldMat,
          parentWorldInv,
        }
      }
      return map
    }

    const captureDragSnapshot = () => captureHistoryRef.current()

    const getInteractiveMeshes = () => {
      const ghostIds = new Set(
        (sceneRef.current?.latestObjects || [])
          .filter((o) => o.isGhostContext)
          .map((o) => o.id)
      )
      const list: THREE.Mesh[] = []
      for (const [id, m] of meshMap.entries()) {
        if (m.visible && !ghostIds.has(id)) list.push(m)
      }
      for (const [id, entry] of csgPreviewMap.entries()) {
        if (entry.mesh.visible && !ghostIds.has(id)) list.push(entry.mesh)
      }
      return list
    }

    const applySelectedIds = (
      next: string[] | ((cur: string[]) => string[])
    ) => {
      applySelectedIdsRef.current(next)
    }

    const isAdditiveSelection = (e: PointerEvent) =>
      e.shiftKey ||
      e.ctrlKey ||
      e.metaKey ||
      e.pointerType === "touch" ||
      Boolean(sceneRef.current?.marqueeSelectMode)

    const onContextMenu = (e: MouseEvent) => e.preventDefault()

    const onDoubleClick = (e: MouseEvent) => {
      if (
        Boolean(sceneRef.current?.isEditingVector) &&
        sceneRef.current?.toolMode === "pen" &&
        (sceneRef.current as any)?.vectorDraftPoints?.length >= 3
      ) {
        e.preventDefault()
        e.stopPropagation()
        sceneRef.current?.onVectorPenPoint?.(
          (sceneRef.current as any).vectorDraftPoints[0],
          true
        )
        return
      }
      if (sceneRef.current?.layOnFaceMode || sceneRef.current?.isEditingGroup) return
      updateRay(e as unknown as PointerEvent)
      if (
        plateObj.group.visible &&
        raycaster.intersectObject(plateObj.nameLabel, false).length > 0
      ) {
        e.preventDefault()
        e.stopPropagation()
        const bounds = renderer.domElement.getBoundingClientRect()
        const labelPosition = plateObj.nameLabel
          .getWorldPosition(new THREE.Vector3())
          .project(activeCam)
        plateObj.nameLabel.visible = false
        setPlateNameDraft(plateNameRef.current)
        setPlateNameEditPosition({
          x: bounds.left + ((labelPosition.x + 1) * bounds.width) / 2,
          y: bounds.top + ((1 - labelPosition.y) * bounds.height) / 2,
        })
        return
      }
      const mHits = withFirstHitOnly(raycaster, () =>
        raycaster.intersectObjects(getInteractiveMeshes(), false)
      )
      const objs = sceneRef.current?.latestObjects || []
      const folderId = sceneRef.current?.currentFolderId ?? null
      const hitObjId = mHits.length > 0
        ? mHits[0].object.userData?.objId as string | undefined
        : undefined
      const hitTargetId = hitObjId
        ? selectTargetInFolder(objs, hitObjId, folderId)
        : null
      const selectedId = sceneRef.current?.selectedIds?.[0] ?? null
      const targetId = hitTargetId ?? (
        selectedId
          ? selectTargetInFolder(objs, selectedId, folderId)
          : null
      )
      if (!targetId) return
      const targetObj = objs.find((o) => o.id === targetId)
      if (!targetObj) return
      if (targetObj.vectorData) {
        e.preventDefault()
        e.stopPropagation()
        sceneRef.current?.enterVectorEditor?.(targetId)
        return
      }
      if (targetObj.textData || targetObj.primitiveKind === "text") {
        e.preventDefault()
        e.stopPropagation()
        sceneRef.current?.enterTextEditor?.(targetId)
        return
      }
      if (targetObj.isAssembly) {
        e.preventDefault()
        e.stopPropagation()
        scene.updateMatrixWorld(true)
        const selectableMeshes = objs.flatMap((obj) => {
          if (obj.isAssembly || obj.id === targetId) return []
          let current: SceneObject | undefined = obj
          const visited = new Set<string>()
          while (current && current.id !== targetId && !visited.has(current.id)) {
            visited.add(current.id)
            if (
              !current.visible ||
              current.isGhostContext ||
              current.isHole
            ) {
              return []
            }
            current = objs.find((candidate) => candidate.id === current?.parentId)
          }
          if (current?.id !== targetId) return []
          const mesh = meshMap.get(obj.id)
          return mesh ? [mesh] : []
        })
        const memberHits = raycaster.intersectObjects(selectableMeshes, false)
        const innerId = memberHits
          .map((hit) => hit.object.userData?.objId as string | undefined)
          .filter((id): id is string => Boolean(id))
          .map((id) => selectTargetInFolder(objs, id, targetId))
          .find((id) => id !== targetId)
        sceneRef.current?.setCurrentFolderId(targetId)
        if (innerId) {
          applySelectedIds([innerId])
        } else {
          const firstChild = objs.find((o) => o.parentId === targetId && !o.isGhostContext)
          applySelectedIds(firstChild ? [firstChild.id] : [])
        }
        return
      }
      if ((targetObj.groupChildren?.length || 0) <= 1) {
        if ((sceneRef.current?.selectedIds.length || 0) > 1) {
          e.preventDefault()
          e.stopPropagation()
          applySelectedIds([targetId])
        }
        return
      }
      e.preventDefault()
      e.stopPropagation()
      const groupMesh = meshMap.get(targetId)
      const origin = targetObj.groupOriginWorld || { cx: 0, cy: 0, minZ: 0 }
      let initialChildIndex = 0
      if (groupMesh) {
        scene.updateMatrixWorld(true)
        const childToWorld = groupMesh.matrixWorld
          .clone()
          .multiply(
            new THREE.Matrix4().makeTranslation(
              -origin.cx,
              -origin.cy,
              -origin.minZ
            )
          )
        const childMeshes = (targetObj.groupChildren || []).flatMap(
          (child, index) => {
            if (child.isHole || child.visible === false) return []
            const mesh = new THREE.Mesh(child.geometry)
            mesh.matrixAutoUpdate = false
            mesh.matrix.copy(childToWorld)
            mesh.userData.groupChildIndex = index
            mesh.updateMatrixWorld(true)
            return [mesh]
          }
        )
        const childHit = raycaster
          .intersectObjects(childMeshes, false)
          .find(
            (hit) =>
              Number.isInteger(hit.object.userData.groupChildIndex)
          )
        if (childHit) {
          initialChildIndex = childHit.object.userData.groupChildIndex
        }
      }
      sceneRef.current?.enterGroupIsolation(targetId, initialChildIndex)
    }

    const onPointerDown = (e: PointerEvent) => {
      setContextMenu(null)
      if (e.button === 2) {
        rightPointerDown = { x: e.clientX, y: e.clientY }
        if (sceneRef.current?.isEditingVector) {
          sceneRef.current.onVectorCameraRotate?.()
        }
        return
      }
      if (e.button === 1) {
        if (sceneRef.current?.isEditingVector) {
          sceneRef.current.onVectorCameraRotate?.()
        }
        return
      }
      if (e.button !== 0) return
      leftPointerDownInfo = {
        x: e.clientX,
        y: e.clientY,
        onCanvas: e.target === renderer.domElement,
      }
      updateRay(e)

      if (alignDotMeshes.length > 0 && !sceneRef.current?.isEditingVector) {
        const alignHits = raycaster.intersectObjects(alignDotMeshes, false)
        if (alignHits.length > 0) {
          const { alignAxis, alignMode: md } = alignHits[0].object.userData as {
            alignAxis: "x" | "y" | "z"
            alignMode: "min" | "center" | "max"
          }
          hoveredAlignDot = null
          onAlignSelectRef.current?.(alignAxis, md)
          return
        }
      }

      if (sceneRef.current?.isEditingVector && sceneRef.current.toolMode === "pen") {
        const rect = renderer.domElement.getBoundingClientRect()
        const draftPoints =
          ((sceneRef.current as any)?.vectorDraftPoints as { x: number; y: number; z: number }[]) || []
        for (let index = 0; index < draftPoints.length; index++) {
          const point = draftPoints[index]
          const screenPoint = new THREE.Vector3(
            point.x / 10,
            point.y / 10,
            0
          ).project(activeCam)
          const sx = rect.left + (screenPoint.x + 1) * 0.5 * rect.width
          const sy = rect.top + (1 - screenPoint.y) * 0.5 * rect.height
          if (Math.hypot(e.clientX - sx, e.clientY - sy) < 16) {
            clearTouchLongPressTracking()
            vectorPointDragIndex = index
            e.preventDefault()
            e.stopPropagation()
            return
          }
        }
        const point = sceneRef.current?.platePositionAt(e.clientX, e.clientY)
        if (point) {
          let closeRequested = false
          const draftPoints =
            ((sceneRef.current as any)?.vectorDraftPoints as { x: number; y: number; z: number }[]) || []
          if (draftPoints.length >= 3) {
            const first = draftPoints[0]
            const rect = renderer.domElement.getBoundingClientRect()
            const screenPoint = new THREE.Vector3(
              first.x / 10,
              first.y / 10,
              0
            ).project(activeCam)
            const sx = rect.left + (screenPoint.x + 1) * 0.5 * rect.width
            const sy = rect.top + (1 - screenPoint.y) * 0.5 * rect.height
            closeRequested = Math.hypot(e.clientX - sx, e.clientY - sy) < 14
          }
          e.preventDefault()
          e.stopPropagation()
          clearTouchLongPressTracking()
          sceneRef.current?.onVectorPenPoint?.(
            { x: point.x * 10, y: point.y * 10, z: 0 },
            closeRequested
          )
        }
        clearTouchLongPressTracking()
        return
      }

      if (sceneRef.current?.layOnFaceMode) {
        const selectedIds = new Set(sceneRef.current.selectedIds)
        const objects = sceneRef.current.latestObjects
        const faceTargets = getInteractiveMeshes().filter((mesh) => {
          if (!selectedIds.size) return true
          let obj = objects.find(
            (item) => item.id === mesh.userData?.objId
          )
          const visited = new Set<string>()
          while (obj && !visited.has(obj.id)) {
            if (selectedIds.has(obj.id)) return true
            visited.add(obj.id)
            const parentId = obj.parentId
            obj = parentId
              ? objects.find((item) => item.id === parentId)
              : undefined
          }
          return false
        })
        const mHits = withFirstHitOnly(raycaster, () =>
          raycaster.intersectObjects(faceTargets, false)
        )
        clearFaceHighlight()
        if (mHits.length > 0 && mHits[0].face) {
          const hitMesh = mHits[0].object as THREE.Mesh
          const clickedId = hitMesh.userData?.objId as string
          hitMesh.updateMatrixWorld(true)
          const posAttr = hitMesh.geometry.attributes.position
          const f = mHits[0].face
          const vA = new THREE.Vector3()
            .fromBufferAttribute(posAttr, f.a)
            .applyMatrix4(hitMesh.matrixWorld)
          const vB = new THREE.Vector3()
            .fromBufferAttribute(posAttr, f.b)
            .applyMatrix4(hitMesh.matrixWorld)
          const vC = new THREE.Vector3()
            .fromBufferAttribute(posAttr, f.c)
            .applyMatrix4(hitMesh.matrixWorld)
          const worldNormal = new THREE.Vector3()
            .subVectors(vB, vA)
            .cross(new THREE.Vector3().subVectors(vC, vA))
            .normalize()
          sceneRef.current?.applyLayOnFace(clickedId, worldNormal)
        } else {
          setLayOnFaceMode(false)
        }
        clearTouchLongPressTracking()
        return
      }

      if (e.pointerType === "touch") {
        scheduleTouchLongPress(e)
      } else {
        clearTouchLongPressTracking()
        touchLongPressFired = false
      }

      if (
        plateObj.group.visible &&
        raycaster.intersectObject(plateObj.gearTab, false).length > 0
      ) {
        setPlateSettingsOpen((v) => !v)
        return
      }

      const curSelIds = selectedIdsLiveRef.current
      const primaryId = curSelIds[curSelIds.length - 1] || null

      const planeAlong = (origin: THREE.Vector3, dir: THREE.Vector3) => {
        const toCam = activeCam.position.clone().sub(origin)
        const planeN = toCam.clone().addScaledVector(dir, -toCam.dot(dir))
        if (planeN.lengthSq() < 1e-6) {
          const fallback =
            Math.abs(dir.z) < 0.85 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
          planeN.crossVectors(dir, fallback)
        }
        if (planeN.lengthSq() < 1e-6) planeN.set(0, 1, 0)
        return planeN.normalize()
      }

      const basisOf = (quat: THREE.Quaternion) => {
        const axisOf = (x: number, y: number, z: number) =>
          new THREE.Vector3(x, y, z).applyQuaternion(quat).normalize()
        const xAxis = axisOf(1, 0, 0)
        const yAxis = axisOf(0, 1, 0)
        const zAxis = axisOf(0, 0, 1)
        return { xAxis, yAxis, zAxis }
      }

      const movePlaneAxes = (
        axis: string,
        xAxis: THREE.Vector3,
        yAxis: THREE.Vector3,
        zAxis: THREE.Vector3
      ) => {
        if (axis === "mxy") {
          return {
            normal: zAxis.clone(),
            axisA: xAxis.clone(),
            axisB: yAxis.clone(),
          }
        }
        if (axis === "mxz") {
          return {
            normal: yAxis.clone(),
            axisA: xAxis.clone(),
            axisB: zAxis.clone(),
          }
        }
        if (axis === "myz") {
          return {
            normal: xAxis.clone(),
            axisA: yAxis.clone(),
            axisB: zAxis.clone(),
          }
        }
        return null
      }

      const scalePlaneSign = (axis: string) => {
        if (axis === "sxy") return { x: 1, y: 1, z: 0 }
        if (axis === "sxz") return { x: 1, y: 0, z: 1 }
        if (axis === "syz") return { x: 0, y: 1, z: 1 }
        return null
      }

      const startAxisDrag = (
        axis: string,
        pivot: THREE.Vector3,
        id: string,
        opts?: {
          planeNormal?: THREE.Vector3
          scaleDrag?: NonNullable<typeof activeDrag>["scaleDrag"]
          rotBasis?: NonNullable<typeof activeDrag>["rotBasis"]
          moveAxis?: THREE.Vector3
          movePlane?: { axisA: THREE.Vector3; axisB: THREE.Vector3 }
        }
      ) => {
        if (!(objectMap.get(id) || meshMap.get(id))) return false
        controls.enabled = false
        setIsTurntable(false)
        cornerUiRef.current.labelScreenAnchor = null
        const normal =
          opts?.planeNormal ??
          (axis === "rx"
            ? new THREE.Vector3(1, 0, 0)
            : axis === "ry"
              ? new THREE.Vector3(0, 1, 0)
              : new THREE.Vector3(0, 0, 1))
        dragPlane.setFromNormalAndCoplanarPoint(normal, pivot)
        raycaster.ray.intersectPlane(dragPlane, hitPt)
        const basis = opts?.rotBasis
        const startAngle = basis
          ? Math.atan2(
              hitPt.clone().sub(pivot).dot(basis.yDir),
              hitPt.clone().sub(pivot).dot(basis.xDir)
            )
          : axis === "rx"
            ? Math.atan2(hitPt.z - pivot.z, hitPt.y - pivot.y)
            : axis === "ry"
              ? Math.atan2(hitPt.x - pivot.x, hitPt.z - pivot.z)
              : Math.atan2(hitPt.y - pivot.y, hitPt.x - pivot.x)
        const startTransforms = captureStartTransforms(curSelIds)
        activeDrag = {
          axis,
          ids: curSelIds,
          snapshot: captureDragSnapshot(),
          pivotWorld: pivot.clone(),
          startHit: hitPt.clone(),
          startScreenX: e.clientX,
          startScreenY: e.clientY,
          startTransforms,
          startAngle,
          lastRotateAngle: startAngle,
          accumulatedRotateAngle: 0,
          scaleDrag: opts?.scaleDrag ?? null,
          moveAxis: opts?.moveAxis?.clone() ?? null,
          movePlane: opts?.movePlane
            ? {
                axisA: opts.movePlane.axisA.clone(),
                axisB: opts.movePlane.axisB.clone(),
              }
            : null,
          rotBasis: basis ?? null,
        }
        dragPreviewActiveRef.current = false
        if (
          (axis === "mx" || axis === "my" || axis === "mz") &&
          opts?.moveAxis
        ) {
          const pin = MOVE_GIZMO_TO_PIN[axis]
          cornerUiRef.current.pinnedId = pin
          cornerUiRef.current.editing = null
          cornerUiRef.current.draggingMoveAxis = true
          const pinAxis = MOVE_PIN_TO_AXIS[pin]
          clearAxisDraft(pinAxis)
          cornerUiRef.current.moveAxisSession = {
            ids: [...curSelIds],
            startTransforms,
            moveAxis: opts.moveAxis.clone(),
          }
        }
        if (opts?.scaleDrag && axis === "sall") {
          cornerUiRef.current.draggingRigScale = true
          cornerUiRef.current.pinnedId = opts.scaleDrag.handleId
        }
        if (
          opts?.scaleDrag &&
          (axis === "sx" ||
            axis === "sy" ||
            axis === "sz" ||
            axis === "sxy" ||
            axis === "sxz" ||
            axis === "syz")
        ) {
          const pin = SCALE_GIZMO_TO_PIN[axis]
          if (pin) {
            cornerUiRef.current.pinnedId = pin
            clearAxisDraft(SCALE_PIN_TO_AXIS[pin])
          }
          cornerUiRef.current.draggingScaleGizmo = true
          cornerUiRef.current.scaleGizmoSession = {
            ids: [...curSelIds],
            handleId: axis,
            sign: opts.scaleDrag.sign.clone(),
            symmetric: false,
          }
        }
        if (
          (axis === "rx" || axis === "ry" || axis === "rz") &&
          opts?.rotBasis
        ) {
          const pin = ROTATE_GIZMO_TO_PIN[axis]
          cornerUiRef.current.pinnedId = pin
          cornerUiRef.current.editing = null
          cornerUiRef.current.draggingRotateAxis = true
          clearAxisDraft(ROTATE_PIN_TO_AXIS[pin])
          cornerUiRef.current.rotateAxisSession = {
            ids: [...curSelIds],
            startTransforms,
            startAngle,
            rotBasis: {
              axis: opts.rotBasis.axis.clone(),
              xDir: opts.rotBasis.xDir.clone(),
              yDir: opts.rotBasis.yDir.clone(),
            },
            gizmoAxis: axis,
            pivotWorld: pivot.clone(),
          }
        }
        activeDragRef.current = activeDrag
        requestSceneRender()
        return true
      }

      if (
        sceneRef.current?.toolMode === "transform" &&
        transformRig.root.visible &&
        primaryId
      ) {
        const gHits = raycaster.intersectObjects(transformRig.getHitTargets(), false)
        const axisHit = gHits.find((h) => h.object.userData?.gizmoAxis)
        if (axisHit) {
          const ud = axisHit.object.userData
          const axis = ud.gizmoAxis as string
          const handleId = ud.handleId as string | undefined
          const nextPin = handleId && showsDimensionCallout(ud) ? handleId : null
          if (nextPin) {
            if (nextPin !== cornerUiRef.current.pinnedId) {
              cornerUiRef.current.proportionalPin = e.shiftKey
              cornerUiRef.current.proportionalEdit = false
              cornerUiRef.current.proportionalDrag = false
              cornerUiRef.current.snapshot = null
            } else if (e.shiftKey) {
              cornerUiRef.current.proportionalPin = true
            }
          } else {
            cornerUiRef.current.proportionalPin = false
            cornerUiRef.current.proportionalEdit = false
            cornerUiRef.current.proportionalDrag = false
            cornerUiRef.current.snapshot = null
          }
          if (nextPin) {
            cornerUiRef.current.pinnedId = nextPin
          }
          if (ud.signX !== undefined) {
            const kind = ud.handleKind === "face" ? "face" : "corner"
            const sign = { x: ud.signX as number, y: ud.signY as number, z: ud.signZ as number }
            const frame = transformRig.getFrame()
            const dir =
              kind === "corner" && sign.z > 0
                ? new THREE.Vector3(sign.x * frame.hx, sign.y * frame.hy, frame.hz)
                : new THREE.Vector3(sign.x, sign.y, kind === "corner" ? 0 : sign.z)
            if (dir.lengthSq() < 1e-8) dir.set(0, 0, 1)
            else dir.normalize()
            dir.transformDirection(transformRig.root.matrixWorld)
            const toCam = activeCam.position.clone().sub(frame.center)
            const planeN = toCam.addScaledVector(dir, -toCam.dot(dir))
            if (planeN.lengthSq() < 1e-8) planeN.set(0, 0, 1)
            else planeN.normalize()
            const cmSpan = 0.2
            if (
              startAxisDrag(axis, frame.center, primaryId, {
                planeNormal: planeN,
                scaleDrag: {
                  kind,
                  handleId: ud.handleId as string,
                  sign: new THREE.Vector3(sign.x, sign.y, sign.z),
                  center: frame.center.clone(),
                  quat: frame.quaternion,
                  hx: frame.hx,
                  hy: frame.hy,
                  hz: frame.hz,
                  baseLengths: {
                    x: frame.hx * cmSpan,
                    y: frame.hy * cmSpan,
                    z: frame.hz * cmSpan,
                  },
                },
              })
            ) {
              return
            }
          } else if (axis === "rx" || axis === "ry" || axis === "rz") {
            const frame = transformRig.getFrame()
            const localAxis = (x: number, y: number, z: number) =>
              new THREE.Vector3(x, y, z).applyQuaternion(frame.quaternion)
            const xAxis = localAxis(1, 0, 0)
            const yAxis = localAxis(0, 1, 0)
            const zAxis = localAxis(0, 0, 1)
            const basis =
              axis === "rx"
                ? { axis: xAxis, xDir: yAxis, yDir: zAxis }
                : axis === "ry"
                  ? { axis: yAxis, xDir: zAxis, yDir: xAxis }
                  : { axis: zAxis, xDir: xAxis, yDir: yAxis }
            if (
              startAxisDrag(axis, frame.center, primaryId, {
                planeNormal: basis.axis.clone(),
                rotBasis: basis,
              })
            ) {
              return
            }
          } else if (axis === "mx") {
            const frame = transformRig.getFrame()
            transformRig.root.updateMatrixWorld(true)
            const camLocal = transformRig.root.worldToLocal(activeCam.position.clone())
            const signX = camLocal.x >= 0 ? 1 : -1
            const moveAxis = new THREE.Vector3(signX, 0, 0)
              .applyQuaternion(frame.quaternion)
              .normalize()
            if (
              startAxisDrag(axis, frame.center, primaryId, {
                planeNormal: planeAlong(frame.center, moveAxis),
                moveAxis,
              })
            ) {
              return
            }
          } else if (axis === "my") {
            const frame = transformRig.getFrame()
            transformRig.root.updateMatrixWorld(true)
            const camLocal = transformRig.root.worldToLocal(activeCam.position.clone())
            const signY = camLocal.y >= 0 ? 1 : -1
            const moveAxis = new THREE.Vector3(0, signY, 0)
              .applyQuaternion(frame.quaternion)
              .normalize()
            if (
              startAxisDrag(axis, frame.center, primaryId, {
                planeNormal: planeAlong(frame.center, moveAxis),
                moveAxis,
              })
            ) {
              return
            }
          } else if (axis === "mz") {
            const frame = transformRig.getFrame()
            transformRig.root.updateMatrixWorld(true)
            const camLocal = transformRig.root.worldToLocal(activeCam.position.clone())
            const signZ = camLocal.z >= 0 ? 1 : -1
            const moveAxis = new THREE.Vector3(0, 0, signZ)
              .applyQuaternion(frame.quaternion)
              .normalize()
            if (
              startAxisDrag(axis, frame.center, primaryId, {
                planeNormal: planeAlong(frame.center, moveAxis),
                moveAxis,
              })
            ) {
              return
            }
          }
        }
      }

      if (gizmoCtrl.root.visible && primaryId) {
        const mode = sceneRef.current?.toolMode || "move"
        const activeTargets = gizmoCtrl.getActiveHitTargets(mode)
        gizmoCtrl.root.updateMatrixWorld(true)
        const gHits = raycaster.intersectObjects(activeTargets, true)
        let axisHit = pickModeGizmoAxisHit(
          gHits,
          mode,
          gizmoCtrl.root.position,
          gizmoCtrl.root.scale.x
        )
        if (!axisHit && e.pointerType === "touch") {
          const probeOffsets = [
            [0, -14],
            [14, 0],
            [0, 14],
            [-14, 0],
            [10, -10],
            [10, 10],
            [-10, 10],
            [-10, -10],
          ]
          for (const [dx, dy] of probeOffsets) {
            updateRayFromClient(e.clientX + dx, e.clientY + dy)
            const probeHits = raycaster.intersectObjects(activeTargets, true)
            axisHit = pickModeGizmoAxisHit(
              probeHits,
              mode,
              gizmoCtrl.root.position,
              gizmoCtrl.root.scale.x
            )
            if (axisHit) break
          }
          if (!axisHit) updateRay(e)
        }
        if (axisHit) {
          const axis = axisHit.object.userData.gizmoAxis as string
          const frame = transformRig.getFrame()
          const { xAxis, yAxis, zAxis } = basisOf(frame.quaternion)
          if (mode === "scale") {
            const planeSign = scalePlaneSign(axis)
            const sign = planeSign
              ? planeSign
              : axis === "sx"
                ? { x: 1, y: 0, z: 0 }
                : axis === "sy"
                  ? { x: 0, y: 1, z: 0 }
                  : axis === "sz"
                    ? { x: 0, y: 0, z: 1 }
                    : { x: 0, y: 0, z: 0 }
            const handleDir = planeSign
              ? null
              : axis === "sx"
                ? xAxis
                : axis === "sy"
                  ? yAxis
                  : axis === "sz"
                    ? zAxis
                    : null
            const baseLengths = {
              x: (frame.hx * 2) / 10,
              y: (frame.hy * 2) / 10,
              z: (frame.hz * 2) / 10,
            }
            let pullLocal: THREE.Vector3 | undefined
            let planeN: THREE.Vector3
            if (planeSign) {
              planeN =
                axis === "sxy" ? zAxis.clone() : axis === "sxz" ? yAxis.clone() : xAxis.clone()
            } else if (!handleDir) {
              planeN = activeCam.position.clone().sub(frame.center)
              if (planeN.lengthSq() < 1e-8) planeN.set(0, 0, 1)
              else planeN.normalize()
              const right = new THREE.Vector3(1, 0, 0).applyQuaternion(activeCam.quaternion)
              const up = new THREE.Vector3(0, 1, 0).applyQuaternion(activeCam.quaternion)
              pullLocal = right
                .add(up)
                .normalize()
                .applyQuaternion(frame.quaternion.clone().invert())
              if (pullLocal.lengthSq() < 1e-8) pullLocal.set(0, 0, 1)
              else pullLocal.normalize()
            } else {
              planeN = planeAlong(frame.center, handleDir)
            }
            if (
              startAxisDrag(axis, frame.center, primaryId, {
                planeNormal: planeN,
                scaleDrag: {
                  kind: handleDir || planeSign ? "face" : "center",
                  handleId: axis,
                  sign: new THREE.Vector3(sign.x, sign.y, sign.z),
                  center: frame.center.clone(),
                  quat: frame.quaternion.clone(),
                  hx: frame.hx,
                  hy: frame.hy,
                  hz: frame.hz,
                  pullLocal,
                  baseLengths,
                },
              })
            ) {
              return
            }
          } else if (axis === "rx" || axis === "ry" || axis === "rz") {
            const basis =
              axis === "rx"
                ? { axis: xAxis, xDir: yAxis, yDir: zAxis }
                : axis === "ry"
                  ? { axis: yAxis, xDir: zAxis, yDir: xAxis }
                  : { axis: zAxis, xDir: xAxis, yDir: yAxis }
            if (
              startAxisDrag(axis, frame.center, primaryId, {
                planeNormal: basis.axis.clone(),
                rotBasis: basis,
              })
            ) {
              return
            }
          } else if (axis === "mx" || axis === "my" || axis === "mz") {
            const moveAxis = axis === "mx" ? xAxis : axis === "my" ? yAxis : zAxis
            if (
              startAxisDrag(axis, frame.center, primaryId, {
                planeNormal: planeAlong(frame.center, moveAxis),
                moveAxis,
              })
            ) {
              return
            }
          } else if (axis === "mxy" || axis === "mxz" || axis === "myz") {
            const planes = movePlaneAxes(axis, xAxis, yAxis, zAxis)
            if (
              planes &&
              startAxisDrag(axis, frame.center, primaryId, {
                planeNormal: planes.normal,
                movePlane: { axisA: planes.axisA, axisB: planes.axisB },
              })
            ) {
              return
            }
          }
        }
      }

      const mHits = withFirstHitOnly(raycaster, () =>
        raycaster.intersectObjects(getInteractiveMeshes(), false)
      )
      if (mHits.length > 0) {
        const rawHitId = mHits[0].object.userData?.objId as string
        if (!rawHitId) return
        const objs = sceneRef.current?.latestObjects || []
        const folderId = sceneRef.current?.currentFolderId ?? null
        const clickedId = selectTargetInFolder(objs, rawHitId, folderId)
        const clickedObject = objs.find((object) => object.id === clickedId)
        if (
          clickedObject?.vectorData ||
          clickedObject?.textData ||
          clickedObject?.primitiveKind === "text"
        ) {
          const now = performance.now()
          const isVectorDoubleClick =
            lastVectorPointerDown?.objectId === clickedId &&
            now - lastVectorPointerDown.time <= 350 &&
            Math.hypot(
              e.clientX - lastVectorPointerDown.x,
              e.clientY - lastVectorPointerDown.y
            ) <= 8
          if (isVectorDoubleClick) {
            e.preventDefault()
            e.stopPropagation()
            if (clickedObject.vectorData) {
              sceneRef.current?.enterVectorEditor?.(clickedId)
            } else {
              sceneRef.current?.enterTextEditor?.(clickedId)
            }
            lastVectorPointerDown = null
            return
          }
          lastVectorPointerDown = {
            time: now,
            x: e.clientX,
            y: e.clientY,
            objectId: clickedId,
          }
        } else {
          lastVectorPointerDown = null
        }

        const additive = isAdditiveSelection(e)
        const inSelection = curSelIds.includes(clickedId)
        pendingAdditiveTap = null
        pendingAdditiveToggle = null

        controls.enabled = false
        setIsTurntable(false)
        dragPlane.setFromNormalAndCoplanarPoint(
          new THREE.Vector3(0, 0, 1),
          mHits[0].point
        )
        if (!raycaster.ray.intersectPlane(dragPlane, hitPt)) return

        let dragIds: string[]
        if (additive && !inSelection) {
          pendingAdditiveTap = {
            id: clickedId,
            x: e.clientX,
            y: e.clientY,
            pointerId: e.pointerId,
            baseSelection: [...curSelIds],
          }
          dragIds = [clickedId]
        } else if (additive && inSelection) {
          pendingAdditiveToggle = {
            id: clickedId,
            x: e.clientX,
            y: e.clientY,
            pointerId: e.pointerId,
          }
          dragIds = [...curSelIds]
        } else {
          const nextSel = inSelection ? curSelIds : [clickedId]
          applySelectedIds(nextSel)
          dragIds = nextSel.includes(clickedId) ? [...nextSel] : [clickedId]
        }

        if (dragIds.includes(clickedId)) {
          activeDrag = {
            axis: "mxy_direct",
            ids: dragIds,
            snapshot: captureDragSnapshot(),
            pivotWorld: gizmoCtrl.root.position.clone(),
            startHit: hitPt.clone(),
            startScreenX: e.clientX,
            startScreenY: e.clientY,
            startTransforms: captureStartTransforms(dragIds),
            startAngle: 0,
            lastRotateAngle: 0,
            accumulatedRotateAngle: 0,
            scaleDrag: null,
            moveAxis: null,
            movePlane: null,
            rotBasis: null,
          }
          activeDragRef.current = activeDrag
          dragPreviewActiveRef.current = false
          requestSceneRender()
        }
        return
      }

      const useMarquee = Boolean(
        sceneRef.current?.marqueeSelectMode || e.shiftKey || e.ctrlKey || e.metaKey
      )
      if (useMarquee) {
        controls.enabled = false
        const rect = renderer.domElement.getBoundingClientRect()
        const sx = e.clientX - rect.left
        const sy = e.clientY - rect.top
        marqueeState = {
          startX: sx,
          startY: sy,
          additive: true,
          baseSelection: [...curSelIds],
        }
        setMarqueeBox({ x: sx, y: sy, w: 0, h: 0 })
      } else {
        emptyPointerDown = { x: e.clientX, y: e.clientY }
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      updateRay(e)

      if (
        !activeDrag &&
        alignDotMeshes.length > 0 &&
        e.target === renderer.domElement &&
        !sceneRef.current?.isEditingVector
      ) {
        const alignHits = raycaster.intersectObjects(alignDotMeshes, false)
        if (alignHits.length > 0) {
          const { alignAxis, alignMode: md } = alignHits[0].object.userData as {
            alignAxis: "x" | "y" | "z"
            alignMode: "min" | "center" | "max"
          }
          if (
            !hoveredAlignDot ||
            hoveredAlignDot.axis !== alignAxis ||
            hoveredAlignDot.mode !== md
          ) {
            hoveredAlignDot = { axis: alignAxis, mode: md }
            onAlignHoverChangeRef.current?.({ axis: alignAxis, mode: md })
          }
          renderer.domElement.style.cursor = "pointer"
          return
        } else if (hoveredAlignDot) {
          hoveredAlignDot = null
          onAlignHoverChangeRef.current?.(null)
        }
      } else if (hoveredAlignDot) {
        hoveredAlignDot = null
        onAlignHoverChangeRef.current?.(null)
      }

      if (
        touchLongPressTimer != null &&
        e.pointerId === touchLongPressPointerId &&
        touchLongPressStart
      ) {
        if (
          Math.hypot(
            e.clientX - touchLongPressStart.x,
            e.clientY - touchLongPressStart.y
          ) > TOUCH_LONG_PRESS_MOVE_PX
        ) {
          clearTouchLongPressTracking()
        }
      }

      if (
        pendingAdditiveTap &&
        e.pointerId === pendingAdditiveTap.pointerId &&
        Math.hypot(
          e.clientX - pendingAdditiveTap.x,
          e.clientY - pendingAdditiveTap.y
        ) > TAP_MOVE_PX
      ) {
        const soloId = pendingAdditiveTap.id
        pendingAdditiveTap = null
        applySelectedIds([soloId])
      }

      if (
        vectorPointDragIndex !== null &&
        sceneRef.current?.isEditingVector &&
        sceneRef.current.toolMode === "pen"
      ) {
        const point = sceneRef.current?.platePositionAt(e.clientX, e.clientY)
        if (point) {
          sceneRef.current?.onVectorPointMove?.(vectorPointDragIndex, {
            x: point.x * 10,
            y: point.y * 10,
            z: 0,
          })
        }
        e.preventDefault()
        return
      }

      if (marqueeState) {
        const rect = renderer.domElement.getBoundingClientRect()
        const cx = THREE.MathUtils.clamp(e.clientX - rect.left, 0, rect.width)
        const cy = THREE.MathUtils.clamp(e.clientY - rect.top, 0, rect.height)
        const minX = Math.min(marqueeState.startX, cx)
        const maxX = Math.max(marqueeState.startX, cx)
        const minY = Math.min(marqueeState.startY, cy)
        const maxY = Math.max(marqueeState.startY, cy)
        setMarqueeBox({
          x: minX,
          y: minY,
          w: maxX - minX,
          h: maxY - minY,
        })

        if (maxX - minX > 4 || maxY - minY > 4) {
          const hitIds = new Set<string>(marqueeState.baseSelection)
          const box3 = _marqueeBox3
          const corners = _marqueeCorners
          for (const mesh of getInteractiveMeshes()) {
            const id = mesh.userData.objId
            mesh.updateMatrixWorld(true)
            box3.setFromObject(mesh)
            corners[0].set(box3.min.x, box3.min.y, box3.min.z)
            corners[1].set(box3.min.x, box3.min.y, box3.max.z)
            corners[2].set(box3.min.x, box3.max.y, box3.min.z)
            corners[3].set(box3.min.x, box3.max.y, box3.max.z)
            corners[4].set(box3.max.x, box3.min.y, box3.min.z)
            corners[5].set(box3.max.x, box3.min.y, box3.max.z)
            corners[6].set(box3.max.x, box3.max.y, box3.min.z)
            corners[7].set(box3.max.x, box3.max.y, box3.max.z)
            let oMinX = Infinity
            let oMaxX = -Infinity
            let oMinY = Infinity
            let oMaxY = -Infinity
            for (const c of corners) {
              c.project(activeCam)
              const sx = (c.x + 1) * 0.5 * rect.width
              const sy = (-c.y + 1) * 0.5 * rect.height
              oMinX = Math.min(oMinX, sx)
              oMaxX = Math.max(oMaxX, sx)
              oMinY = Math.min(oMinY, sy)
              oMaxY = Math.max(oMaxY, sy)
            }
            if (oMaxX >= minX && oMinX <= maxX && oMaxY >= minY && oMinY <= maxY) {
              const objs = sceneRef.current?.latestObjects || []
              const folderId = sceneRef.current?.currentFolderId ?? null
              hitIds.add(selectTargetInFolder(objs, id, folderId))
            }
          }
          const nextSelected = Array.from(hitIds)
          const curSelected = selectedIdsLiveRef.current
          if (
            nextSelected.length !== curSelected.length ||
            nextSelected.some((id, index) => id !== curSelected[index])
          ) {
            applySelectedIds(nextSelected)
          }
        }
        return
      }

      if (!activeDrag) {
        const overCanvas = e.target === renderer.domElement
        if (!overCanvas && !nearCallout(e.clientX, e.clientY)) {
          let clearedAny = clearFaceHighlight()
          if (cornerUiRef.current.hoverId !== null) {
            cornerUiRef.current.hoverId = null
            clearedAny = true
          }
          if (lastRigHoveredId !== null) {
            lastRigHoveredId = null
            transformRig.setHovered(null)
            clearedAny = true
          }
          if (lastGizmoHoveredId !== null) {
            lastGizmoHoveredId = null
            gizmoCtrl.setHovered(null)
            clearedAny = true
          }
          if (clearedAny) requestSceneRender()
          return
        }

        if (sceneRef.current?.layOnFaceMode) {
          renderer.domElement.style.cursor = "crosshair"
          const mHits = withFirstHitOnly(raycaster, () =>
            raycaster.intersectObjects(getInteractiveMeshes(), false)
          )
          if (
            mHits.length > 0 &&
            mHits[0].faceIndex !== undefined &&
            mHits[0].faceIndex !== null
          ) {
            const hitMesh = mHits[0].object as THREE.Mesh
            const sig = `${hitMesh.userData?.objId}_${mHits[0].faceIndex}`
            if (sig !== lastHighlightedSig) {
              lastHighlightedSig = sig
              hitMesh.updateMatrixWorld(true)
              const patchGeom = extractCoplanarPatchGeometry(
                hitMesh.geometry,
                mHits[0].faceIndex
              )
              patchGeom.applyMatrix4(hitMesh.matrixWorld)
              faceHighlightMesh.geometry.dispose()
              faceHighlightMesh.geometry = patchGeom
              faceHighlightMesh.visible = true
              requestSceneRender()
            }
          } else if (clearFaceHighlight()) {
            requestSceneRender()
          }
          return
        }
        const faceHighlightCleared = clearFaceHighlight()

        const prevCornerHoverId = cornerUiRef.current.hoverId
        let nextRigHoverId: string | null = null
        let nextGizmoHoverId: string | null = null
        let hov: string | null = null
        const mode = sceneRef.current?.toolMode || "move"
        if (mode === "transform" && transformRig.root.visible) {
          const gHits = overCanvas
            ? raycaster.intersectObjects(transformRig.getHitTargets(), false)
            : []
          const hitUd = gHits.find((h) => h.object.userData?.handleId)?.object.userData
          hov = hitUd?.handleId || null
          nextRigHoverId = hov
          if (
            hov &&
            (hov === "move-x" || hov === "move-y" || hov === "move-z" || showsDimensionCallout(hitUd))
          ) {
            cornerUiRef.current.hoverId = hov
          } else if (!hov && nearCallout(e.clientX, e.clientY)) {
            /* Keep the hovered corner while the pointer moves onto its inputs. */
          } else cornerUiRef.current.hoverId = null
          if (nextRigHoverId !== lastRigHoveredId) {
            transformRig.setHovered(nextRigHoverId)
          }
          if (lastGizmoHoveredId !== null) {
            gizmoCtrl.setHovered(null)
          }
        } else {
          cornerUiRef.current.hoverId = null
          if (lastRigHoveredId !== null) {
            transformRig.setHovered(null)
          }
          if (gizmoCtrl.root.visible && overCanvas) {
            const gHits = raycaster.intersectObjects(
              gizmoCtrl.getActiveHitTargets(mode),
              true
            )
            gizmoCtrl.root.updateMatrixWorld(true)
            const hoverHit = pickModeGizmoAxisHit(
              gHits,
              mode,
              gizmoCtrl.root.position,
              gizmoCtrl.root.scale.x
            )
            hov = hoverHit?.object.userData?.gizmoAxis || null
            nextGizmoHoverId = hov
          }
          if (nextGizmoHoverId !== lastGizmoHoveredId) {
            gizmoCtrl.setHovered(nextGizmoHoverId)
          }
        }
        const hoverVisualChanged =
          faceHighlightCleared ||
          nextRigHoverId !== lastRigHoveredId ||
          nextGizmoHoverId !== lastGizmoHoveredId ||
          cornerUiRef.current.hoverId !== prevCornerHoverId
        lastRigHoveredId = nextRigHoverId
        lastGizmoHoveredId = nextGizmoHoverId

        const tabHover =
          overCanvas &&
          plateObj.group.visible &&
          raycaster.intersectObject(plateObj.gearTab, false).length > 0
        renderer.domElement.style.cursor =
          sceneRef.current?.isEditingVector && sceneRef.current.toolMode === "pen"
            ? "crosshair"
            : hov || tabHover
            ? "pointer"
            : sceneRef.current?.marqueeSelectMode
              ? "crosshair"
              : "default"
        if (hoverVisualChanged) {
          requestSceneRender()
        }
        return
      }

      activeDragRef.current = activeDrag
      const {
        axis,
        pivotWorld,
        startHit,
        startTransforms,
      } = activeDrag
      const moveDamping = 0.72
      const doCommit = scheduleDragCommit
      const snap = gizmoSnapEnabled(e)
      const snapSettings = snapSettingsRef.current
      const posSnap = positionDragSnap(e, snapSettings.enabled, snapSettings.stepCm)

      if (activeDrag.scaleDrag) {
        if (cornerUiRef.current.editing) return
        const { kind, sign, center, quat, hx, hy, hz, pullLocal } = activeDrag.scaleDrag
        const scaleSnap =
          snapSettings.enabled &&
          (snap || (kind === "corner" && e.shiftKey && e.ctrlKey))
        if (!raycaster.ray.intersectPlane(dragPlane, hitPt)) return
        const localDelta = hitPt.clone().sub(startHit).applyQuaternion(quat.clone().invert())
        const onScaleGizmo =
          activeDrag.scaleDrag.handleId === "sx" ||
          activeDrag.scaleDrag.handleId === "sy" ||
          activeDrag.scaleDrag.handleId === "sz" ||
          activeDrag.scaleDrag.handleId === "sxy" ||
          activeDrag.scaleDrag.handleId === "sxz" ||
          activeDrag.scaleDrag.handleId === "syz" ||
          activeDrag.scaleDrag.handleId === "sall"
        const symmetric = onScaleGizmo || e.ctrlKey || e.altKey || e.metaKey
        const scaled =
          kind === "center"
            ? rigScaleFactors(
                "face",
                { x: 1, y: 0, z: 0 },
                {
                  x: Math.max(hx, hy, hz),
                  y: Math.max(hx, hy, hz),
                  z: Math.max(hx, hy, hz),
                },
                new THREE.Vector3(localDelta.dot(pullLocal ?? new THREE.Vector3(0, 0, 1)), 0, 0),
                true,
                true
              )
            : rigScaleFactors(
                kind,
                sign,
                { x: hx, y: hy, z: hz },
                localDelta,
                e.shiftKey,
                symmetric
              )
        let { fx, fy, fz } = scaled
        if (scaleSnap && activeDrag.scaleDrag.baseLengths) {
          const base = activeDrag.scaleDrag.baseLengths
          const scaleHandleId = activeDrag.scaleDrag.handleId
          const planeScale =
            scaleHandleId === "sxy" ||
            scaleHandleId === "sxz" ||
            scaleHandleId === "syz"
          if (planeScale) {
            const refAxis =
              scaleHandleId === "sxy"
                ? ("x" as const)
                : scaleHandleId === "sxz"
                  ? ("x" as const)
                  : ("y" as const)
            const ref = base[refAxis]
            if (ref && Math.abs((refAxis === "y" ? fy : fx) - 1) > 1e-8) {
              const k =
                snapPositiveCm(ref * (refAxis === "y" ? fy : fx), snapSettings.stepCm) / ref
              if (scaleHandleId === "sxy") {
                fx = fy = k
              } else if (scaleHandleId === "sxz") {
                fx = fz = k
              } else {
                fy = fz = k
              }
            }
          } else {
          const uniformScale = kind === "center" || (kind === "corner" && e.shiftKey)
          if (uniformScale) {
            const baseLength = [base.x, base.y, base.z].find(
              (length) => length !== undefined && length > 0
            )
            if (baseLength && Math.abs(fx - 1) > 1e-8) {
              fx = fy = fz =
                snapPositiveCm(baseLength * fx, snapSettings.stepCm) / baseLength
            }
          } else {
            if (base.x && Math.abs(fx - 1) > 1e-8) {
              fx = snapPositiveCm(base.x * fx, snapSettings.stepCm) / base.x
            }
            if (base.y && Math.abs(fy - 1) > 1e-8) {
              fy = snapPositiveCm(base.y * fy, snapSettings.stepCm) / base.y
            }
            if (base.z && Math.abs(fz - 1) > 1e-8) {
              fz = snapPositiveCm(base.z * fz, snapSettings.stepCm) / base.z
            }
          }
          }
        }
        const anchor = scaled.anchor.clone()
        if (kind === "corner" && sign.z < 0 && e.shiftKey) anchor.z = -hz
        const anchorWorld = anchor.applyQuaternion(quat).add(center)
        if (cornerUiRef.current.scaleGizmoSession) {
          cornerUiRef.current.scaleGizmoSession.symmetric = symmetric
        }
        if (kind === "corner" && activeDrag.scaleDrag.baseLengths) {
          const base = activeDrag.scaleDrag.baseLengths
          if (e.shiftKey) {
            cornerUiRef.current.proportionalDrag = true
            const k = fx
            const su = scaleUnitRef.current
            setDimDraft({
              x: fmtTransform(scaleSizeToDisplay(base.x! * k, base.x!, su)),
              y: fmtTransform(scaleSizeToDisplay(base.y! * k, base.y!, su)),
              z: fmtTransform(scaleSizeToDisplay(base.z! * k, base.z!, su)),
            })
          } else {
            setDimDraft((draft) => {
              const next = { ...draft }
              let changed = false
              for (const key of ["x", "y", "z"] as const) {
                if (next[key] !== undefined) {
                  delete next[key]
                  changed = true
                }
              }
              return changed ? next : draft
            })
          }
        }
        doCommit(
          (prev) =>
            prev.map((o) => {
              const st = startTransforms[o.id]
              if (!st) return o
              return scaleObjectAboutAnchor(
                { ...o, pos: st.pos, rot: st.rot, scale: { ...st.scale } },
                fx,
                fy,
                fz,
                anchorWorld,
                quat,
                st.parentId
                  ? { worldMatrix: st.worldMatrix, parentWorldInv: st.parentWorldInv }
                  : undefined
              )
            }),
          false
        )
        return
      }

      if (activeDrag.movePlane) {
        if (!raycaster.ray.intersectPlane(dragPlane, hitPt)) return
        const { axisA, axisB } = activeDrag.movePlane
        const deltaWorld = hitPt.clone().sub(startHit).multiplyScalar(moveDamping)
        const delta = axisA
          .clone()
          .multiplyScalar(deltaWorld.dot(axisA) / 10)
          .add(axisB.clone().multiplyScalar(deltaWorld.dot(axisB) / 10))
        doCommit(
          (prev) =>
            prev.map((o) => {
              const st = startTransforms[o.id]
              if (!st) return o
              const dxCm = snapDragPositionCm(
                st.pos.x,
                delta.x,
                posSnap.enabled,
                posSnap.stepCm
              ) - st.pos.x
              const dyCm = snapDragPositionCm(
                st.pos.y,
                delta.y,
                posSnap.enabled,
                posSnap.stepCm
              ) - st.pos.y
              const dzCm = snapDragPositionCm(
                st.pos.z,
                delta.z,
                posSnap.enabled,
                posSnap.stepCm
              ) - st.pos.z
              if (!st.parentId) {
                return {
                  ...o,
                  pos: {
                    x: st.pos.x + dxCm,
                    y: st.pos.y + dyCm,
                    z: st.pos.z + dzCm,
                  },
                }
              }
              const worldDelta = new THREE.Vector3(dxCm * 10, dyCm * 10, dzCm * 10)
              const nextWorld = new THREE.Matrix4()
                .makeTranslation(worldDelta.x, worldDelta.y, worldDelta.z)
                .multiply(st.worldMatrix)
              const nextLocal = new THREE.Matrix4().multiplyMatrices(
                st.parentWorldInv,
                nextWorld
              )
              return snapObjectPosition(
                applyLocalMatrix(o, nextLocal),
                posSnap.enabled,
                posSnap.stepCm
              )
            }),
          false
        )
        return
      }

      if (activeDrag.moveAxis) {
        cornerUiRef.current.draggingMoveAxis =
          activeDrag.axis === "mx" ||
          activeDrag.axis === "my" ||
          activeDrag.axis === "mz"
        const movePin = MOVE_GIZMO_TO_PIN[activeDrag.axis]
        if (movePin) {
          const editAxis = MOVE_PIN_TO_AXIS[movePin]
          if (cornerUiRef.current.editing === editAxis) {
            return
          }
        }
        if (!raycaster.ray.intersectPlane(dragPlane, hitPt)) return
        const alongCm =
          (hitPt.clone().sub(startHit).dot(activeDrag.moveAxis) / 10) * moveDamping
        const delta = activeDrag.moveAxis.clone().multiplyScalar(alongCm)
        doCommit(
          (prev) =>
            prev.map((o) => {
              const st = startTransforms[o.id]
              if (!st) return o
              const dxCm = snapDragPositionCm(st.pos.x, delta.x, posSnap.enabled, posSnap.stepCm) - st.pos.x
              const dyCm = snapDragPositionCm(st.pos.y, delta.y, posSnap.enabled, posSnap.stepCm) - st.pos.y
              const dzCm = snapDragPositionCm(st.pos.z, delta.z, posSnap.enabled, posSnap.stepCm) - st.pos.z
              if (!st.parentId) {
                return {
                  ...o,
                  pos: {
                    x: st.pos.x + dxCm,
                    y: st.pos.y + dyCm,
                    z: st.pos.z + dzCm,
                  },
                }
              }
              const worldDelta = new THREE.Vector3(
                delta.x * 10,
                delta.y * 10,
                delta.z * 10
              )
              const nextWorld = new THREE.Matrix4()
                .makeTranslation(worldDelta.x, worldDelta.y, worldDelta.z)
                .multiply(st.worldMatrix)
              const nextLocal = new THREE.Matrix4().multiplyMatrices(
                st.parentWorldInv,
                nextWorld
              )
              return snapObjectPosition(
                applyLocalMatrix(o, nextLocal),
                posSnap.enabled,
                posSnap.stepCm
              )
            }),
          false
        )
        return
      }

      if (!raycaster.ray.intersectPlane(dragPlane, hitPt)) return

      if (axis === "mxy_direct") {
        const dx = ((hitPt.x - startHit.x) / 10) * moveDamping
        const dy = ((hitPt.y - startHit.y) / 10) * moveDamping
        if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return
        doCommit(
          (prev) =>
            prev.map((o) => {
              const st = startTransforms[o.id]
              if (!st) return o
              if (!st.parentId) {
                return {
                  ...o,
                  pos: {
                    ...o.pos,
                    x: snapDragPositionCm(
                      st.pos.x,
                      dx,
                      posSnap.enabled,
                      posSnap.stepCm
                    ),
                    y: snapDragPositionCm(
                      st.pos.y,
                      dy,
                      posSnap.enabled,
                      posSnap.stepCm
                    ),
                  },
                }
              }
              const nextWorld = new THREE.Matrix4()
                .makeTranslation(dx * 10, dy * 10, 0)
                .multiply(st.worldMatrix)
              const nextLocal = new THREE.Matrix4().multiplyMatrices(
                st.parentWorldInv,
                nextWorld
              )
              return snapObjectPosition(
                applyLocalMatrix(o, nextLocal),
                posSnap.enabled,
                posSnap.stepCm
              )
            }),
          false
        )
      } else if (axis === "rx" || axis === "ry" || axis === "rz") {
        const basis = activeDrag.rotBasis
        if (!basis) return
        const movePin = ROTATE_GIZMO_TO_PIN[axis]
        if (movePin && cornerUiRef.current.editing === ROTATE_PIN_TO_AXIS[movePin]) {
          return
        }
        const offset = hitPt.clone().sub(pivotWorld)
        const curAngle = Math.atan2(
          offset.dot(basis.yDir),
          offset.dot(basis.xDir)
        )
        const angleDelta = Math.atan2(
          Math.sin(curAngle - activeDrag.lastRotateAngle),
          Math.cos(curAngle - activeDrag.lastRotateAngle)
        )
        activeDrag.accumulatedRotateAngle += angleDelta
        activeDrag.lastRotateAngle = curAngle
        const rawDeltaDeg = THREE.MathUtils.radToDeg(
          activeDrag.accumulatedRotateAngle
        )
        const rotationAxis =
          axis === "rx" ? "x" : axis === "ry" ? "y" : "z"
        const rotSnap = rotationDragSnap(e)
        const primaryStartDeg =
          startTransforms[activeDrag.ids[activeDrag.ids.length - 1]]?.rot[
            rotationAxis
          ] ?? 0
        const snappedDeltaDeg = rotSnap.enabled
          ? snapToStep(primaryStartDeg + rawDeltaDeg, rotSnap.stepDeg) -
            primaryStartDeg
          : rawDeltaDeg
        doCommit(
          (prev) =>
            prev.map((o) =>
              startTransforms[o.id]
                ? applyRotationAxisDeltaToObject(
                    o,
                    startTransforms[o.id],
                    snappedDeltaDeg,
                    rotationAxis,
                    basis.axis,
                    pivotWorld,
                    snap && snapSettings.enabled,
                    snapSettings.stepCm
                  )
                : o
            ),
          false
        )
      }
      requestSceneRender()
    }

    const onPointerUp = (e: PointerEvent) => {
      if (vectorPointDragIndex !== null) {
        vectorPointDragIndex = null
        controls.enabled = true
        return
      }

      const endedTouchLongPress =
        touchLongPressFired && e.pointerId === touchLongPressPointerId
      if (e.pointerId === touchLongPressPointerId) {
        if (!endedTouchLongPress) {
          clearTouchLongPressTracking()
        } else {
          touchLongPressFired = false
          touchLongPressPointerId = null
          touchLongPressStart = null
        }
      }

      if (endedTouchLongPress) {
        controls.enabled = true
        if (activeDrag) {
          disposeEditorSnapshot(activeDrag.snapshot)
          restoreScaleBevelSwaps()
          activeDrag = null
          activeDragRef.current = null
          dragPreviewActiveRef.current = false
        }
        emptyPointerDown = null
        lastLeftClick = null
        return
      }

      controls.enabled = true
      const hasPendingDragCommit = flushDragCommit()

      if (
        pendingAdditiveTap &&
        e.pointerId === pendingAdditiveTap.pointerId
      ) {
        const dist = Math.hypot(
          e.clientX - pendingAdditiveTap.x,
          e.clientY - pendingAdditiveTap.y
        )
        const { id, baseSelection } = pendingAdditiveTap
        pendingAdditiveTap = null
        if (dist <= TAP_MOVE_PX) {
          applySelectedIds(
            baseSelection.includes(id)
              ? baseSelection
              : [...baseSelection, id]
          )
        } else {
          applySelectedIds([id])
        }
      } else if (
        pendingAdditiveToggle &&
        e.pointerId === pendingAdditiveToggle.pointerId
      ) {
        const dist = Math.hypot(
          e.clientX - pendingAdditiveToggle.x,
          e.clientY - pendingAdditiveToggle.y
        )
        const { id } = pendingAdditiveToggle
        const dragMoved =
          activeDrag &&
          Math.hypot(
            e.clientX - activeDrag.startScreenX,
            e.clientY - activeDrag.startScreenY
          ) > TAP_MOVE_PX
        pendingAdditiveToggle = null
        if (dist <= TAP_MOVE_PX && !dragMoved && !hasPendingDragCommit) {
          applySelectedIds((current) =>
            current.filter((selectedId) => selectedId !== id)
          )
        }
      }

      const downSnapshot = leftPointerDownInfo
      if (e.button === 0) leftPointerDownInfo = null
      const wasCanvasClick =
        Boolean(downSnapshot?.onCanvas) &&
        Math.hypot(
          e.clientX - (downSnapshot?.x ?? 0),
          e.clientY - (downSnapshot?.y ?? 0)
        ) <= 8
      const hasDoubleClickEditable = (
        sceneRef.current?.latestObjects || []
      ).some(
        (object) =>
          Boolean(object.vectorData) ||
          Boolean(object.textData) ||
          object.primitiveKind === "text"
      )

      if (
        e.button === 0 &&
        wasCanvasClick &&
        hasDoubleClickEditable &&
        !sceneRef.current?.isEditingVector &&
        !sceneRef.current?.isEditingGroup &&
        !sceneRef.current?.layOnFaceMode
      ) {
        updateRay(e)
        const hits = withFirstHitOnly(raycaster, () =>
          raycaster.intersectObjects(getInteractiveMeshes(), false)
        )
        const rawHitId = hits[0]?.object.userData?.objId as string | undefined
        const objs = sceneRef.current?.latestObjects || []
        const folderId = sceneRef.current?.currentFolderId ?? null
        const hitTargetId = rawHitId
          ? selectTargetInFolder(objs, rawHitId, folderId)
          : null
        const selectedId = sceneRef.current?.selectedIds?.[0] ?? null
        const targetId = hitTargetId ?? (
          selectedId
            ? selectTargetInFolder(objs, selectedId, folderId)
            : null
        )
        const target = targetId
          ? objs.find((object) => object.id === targetId)
          : undefined
        const targetIsText =
          Boolean(target?.textData) || target?.primitiveKind === "text"
        if ((!target?.vectorData && !targetIsText) || !targetId) {
          lastLeftClick = null
        } else {
          const resolvedTargetId = targetId
          const now = performance.now()
          const isDouble =
            resolvedTargetId !== null &&
            lastLeftClick?.objectId === resolvedTargetId &&
            now - lastLeftClick.time <= 350 &&
            Math.hypot(e.clientX - lastLeftClick.x, e.clientY - lastLeftClick.y) <= 8
          if (isDouble) {
            e.preventDefault()
            e.stopPropagation()
            if (target?.vectorData) {
              sceneRef.current?.enterVectorEditor?.(resolvedTargetId)
            } else {
              sceneRef.current?.enterTextEditor?.(resolvedTargetId)
            }
            return
          }
          lastLeftClick = {
            time: now,
            x: e.clientX,
            y: e.clientY,
            objectId: resolvedTargetId,
          }
        }
      }

      if (rightPointerDown) {
        const rDist = Math.hypot(
          e.clientX - rightPointerDown.x,
          e.clientY - rightPointerDown.y
        )
        rightPointerDown = null
        if (rDist < 5) {
          openContextMenuAt(e.clientX, e.clientY)
          return
        }
      }

      if (emptyPointerDown) {
        const distMoved = Math.hypot(
          e.clientX - emptyPointerDown.x,
          e.clientY - emptyPointerDown.y
        )
        emptyPointerDown = null
        if (distMoved < 5) {
          if (sceneRef.current?.currentFolderId) {
            sceneRef.current.navigateFolderBack()
          } else if (sceneRef.current?.isEditingGroup) {
            sceneRef.current?.exitGroupIsolation()
          } else {
            applySelectedIds([])
          }
        }
      }

      if (marqueeState) {
        marqueeState = null
        setMarqueeBox(null)
      }

      if (activeDrag) {
        const moved =
          hasPendingDragCommit ||
          activeDrag.axis !== "mxy_direct" ||
          Math.hypot(
            (sceneRef.current?.latestObjects.find(
              (o) => o.id === activeDrag!.ids[0]
            )?.pos.x || 0) -
              (activeDrag.startTransforms[activeDrag.ids[0]]?.pos.x || 0),
            (sceneRef.current?.latestObjects.find(
              (o) => o.id === activeDrag!.ids[0]
            )?.pos.y || 0) -
              (activeDrag.startTransforms[activeDrag.ids[0]]?.pos.y || 0)
          ) > 0.01
        if (moved) {
          historyRef.current.past.push(activeDrag.snapshot)
          evictPastOverCap(historyRef.current.past, 40)
          disposeFutureStack(historyRef.current.future)
          historyRef.current.future = []
          syncHistFlags()
        } else {
          disposeEditorSnapshot(activeDrag.snapshot)
        }
        if (cornerUiRef.current.proportionalDrag) {
          cornerUiRef.current.proportionalPin = true
          cornerUiRef.current.proportionalDrag = false
        }
        cornerUiRef.current.draggingMoveAxis = false
        cornerUiRef.current.draggingScaleGizmo = false
        cornerUiRef.current.draggingRigScale = false
        cornerUiRef.current.draggingRotateAxis = false
        restoreScaleBevelSwaps()
        if (dragPreviewActiveRef.current) {
          const latestObjects = sceneRef.current?.latestObjects
          if (latestObjects) commitRef.current(() => latestObjects, false)
          dragPreviewActiveRef.current = false
          onTransformPreviewRef.current?.(null)
        }
        activeDrag = null
        activeDragRef.current = null
      }
    }

    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerId === touchLongPressPointerId) {
        clearTouchLongPressTracking()
        touchLongPressFired = false
      }
      if (e.pointerId === pendingAdditiveTap?.pointerId) {
        pendingAdditiveTap = null
      }
      if (e.pointerId === pendingAdditiveToggle?.pointerId) {
        pendingAdditiveToggle = null
      }
    }

    const dom = renderer.domElement
    dom.addEventListener("contextmenu", onContextMenu)
    dom.addEventListener("dblclick", onDoubleClick)
    dom.addEventListener("pointerdown", onPointerDown)
    dom.addEventListener("pointercancel", onPointerCancel)
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)

    const ro = new ResizeObserver(() => {
      if (!container) return
      const cw = Math.max(1, container.clientWidth)
      const ch = Math.max(1, container.clientHeight)
      const asp = cw / ch
      perspCam.aspect = asp
      perspCam.updateProjectionMatrix()
      orthoCam.left = -halfH * asp
      orthoCam.right = halfH * asp
      orthoCam.top = halfH
      orthoCam.bottom = -halfH
      orthoCam.updateProjectionMatrix()
      renderer.setPixelRatio(viewportRendererPixelRatio())
      renderer.setSize(cw, ch)
      requestSceneRender()
    })
    ro.observe(container)

    const ndc = new THREE.Vector3()
    let calloutSig = ""

    function nearCallout(clientX: number, clientY: number) {
      const geom = calloutGeomRef.current
      const host = container?.parentElement
      if (!geom || !container || !host) return false
      const rect = host.getBoundingClientRect()
      const x = clientX - rect.left
      const y = clientY - rect.top
      if (geom.labelOnly && geom.labelX !== undefined && geom.labelY !== undefined) {
        return Math.hypot(x - geom.labelX, y - geom.labelY) < 56
      }
      return geom.edges.some((edge) => {
        if (distToSegment(x, y, edge.x1, edge.y1, edge.x2, edge.y2) < 36) return true
        if (distToSegment(x, y, edge.ex1, edge.ey1, edge.x1, edge.y1) < 18) return true
        if (distToSegment(x, y, edge.ex2, edge.ey2, edge.x2, edge.y2) < 18) return true
        return Math.hypot(x - edge.lx, y - edge.ly) < 72
      })
    }

    const measureMoveOffsetCm = () => {
      const sess =
        activeDrag?.moveAxis
          ? {
              ids: activeDrag.ids,
              startTransforms: activeDrag.startTransforms,
              moveAxis: activeDrag.moveAxis,
            }
          : cornerUiRef.current.moveAxisSession
      if (!sess) return 0
      const primary = sess.ids[sess.ids.length - 1]
      const st = sess.startTransforms[primary]
      const obj = (sceneRef.current?.latestObjects || []).find(
        (o) => o.id === primary
      )
      if (!st || !obj) return 0
      const sw = new THREE.Vector3(st.pos.x * 10, st.pos.y * 10, st.pos.z * 10)
      const cw = new THREE.Vector3(obj.pos.x * 10, obj.pos.y * 10, obj.pos.z * 10)
      const deltaCm = cw.sub(sw).dot(sess.moveAxis) / 10
      return deltaCm
    }

    const measureGizmoScaleSizeCm = (axis: DimAxis) => {
      const frame = transformRig.getFrame()
      const span = { x: frame.hx * 2, y: frame.hy * 2, z: frame.hz * 2 }
      return span[axis] / 10
    }

    const measureRotationValueDeg = (axis: DimAxis) => {
      const sess = cornerUiRef.current.rotateAxisSession
      if (!sess) return 0
      const primary = sess.ids[sess.ids.length - 1]
      const obj = (sceneRef.current?.latestObjects || []).find(
        (o) => o.id === primary
      )
      return obj ? wrapRotationDegrees(obj.rot[axis]) : 0
    }

    const publishCornerCallout = () => {
      const ui = cornerUiRef.current
      const mode = sceneRef.current?.toolMode
      const dragScaleId = activeDrag?.scaleDrag?.handleId ?? null
      const dragMovePin =
        activeDrag?.moveAxis && MOVE_GIZMO_TO_PIN[activeDrag.axis]
          ? MOVE_GIZMO_TO_PIN[activeDrag.axis]
          : null
      const dragScaleGizmoPin =
        activeDrag?.scaleDrag?.handleId &&
        SCALE_GIZMO_TO_PIN[activeDrag.scaleDrag.handleId]
          ? SCALE_GIZMO_TO_PIN[activeDrag.scaleDrag.handleId]
          : null
      const dragRotatePin =
        activeDrag?.axis && ROTATE_GIZMO_TO_PIN[activeDrag.axis]
          ? ROTATE_GIZMO_TO_PIN[activeDrag.axis]
          : null
      const hoverDim = dimensionHandleActive(ui.hoverId)
      const activeId =
        dragMovePin ??
        dragRotatePin ??
        dragScaleGizmoPin ??
        dragScaleId ??
        (hoverDim
          ? ui.hoverId
          : isMovePin(ui.pinnedId) ||
              isRotatePin(ui.pinnedId) ||
              isScaleGizmoPin(ui.pinnedId) ||
              dimensionHandleActive(ui.pinnedId)
            ? ui.pinnedId
            : null)
      const hide = () => {
        calloutGeomRef.current = null
        cornerUiRef.current.labelScreenAnchor = null
        if (calloutSig !== "") {
          calloutSig = ""
          setCornerCallout(null)
        }
      }
      const host = container?.parentElement
      const projectLabel = (
        tipWorld: THREE.Vector3,
        axisDir: THREE.Vector3
      ): { labelX: number; labelY: number } | null => {
        if (!container || !host) return null
        const dir = axisDir.clone()
        if (dir.lengthSq() < 1e-8) dir.set(0, 0, 1)
        else dir.normalize()
        const tailWorld = tipWorld.clone().add(dir.clone().multiplyScalar(-22))
        activeCam.updateMatrixWorld()
        const hostRect = host.getBoundingClientRect()
        const canvasRect = renderer.domElement.getBoundingClientRect()
        const originX = canvasRect.left - hostRect.left
        const originY = canvasRect.top - hostRect.top
        const project = (point: THREE.Vector3) => {
          ndc.copy(point).project(activeCam)
          return {
            x: originX + (ndc.x + 1) * 0.5 * canvasRect.width,
            y: originY + (-ndc.y + 1) * 0.5 * canvasRect.height,
            behind: ndc.z > 1 || !Number.isFinite(ndc.x) || !Number.isFinite(ndc.y),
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
        /** Past the arrow tip along the axis, with a screen-space side nudge so the input does not cover the handle. */
        const alongPx = 58
        const perpPx = 16
        return {
          labelX: tipPt.x + along * alongPx - across * perpPx,
          labelY: tipPt.y + across * alongPx + along * perpPx,
        }
      }

      const resolvePinnedLabelPosition = (
        pinId: string,
        fresh: () => { labelX: number; labelY: number } | null
      ): { labelX: number; labelY: number } | null => {
        const anchor = ui.labelScreenAnchor
        if (anchor?.pinId === pinId) {
          return { labelX: anchor.labelX, labelY: anchor.labelY }
        }
        const pt = fresh()
        if (!pt) return null
        ui.labelScreenAnchor = { pinId, labelX: pt.labelX, labelY: pt.labelY }
        return pt
      }

      if (isMovePin(activeId)) {
        if (!transformRig.hasTargets() && !gizmoCtrl.root.visible) {
          hide()
          return
        }
        const axis = MOVE_PIN_TO_AXIS[activeId]
        const gizmoAxis = MOVE_PIN_TO_GIZMO[activeId]
        const offsetCm = measureMoveOffsetCm()
        if (!host || !container) {
          hide()
          return
        }
        const tipWorld =
          (activeId === "move-x" &&
          sceneRef.current?.toolMode === "transform" &&
          transformRig.root.visible
            ? transformRig.getMoveXTipWorld() ??
              gizmoCtrl.getMoveAxisTipWorld("mx")
            : activeId === "move-y" &&
          sceneRef.current?.toolMode === "transform" &&
          transformRig.root.visible
            ? transformRig.getMoveYTipWorld() ??
              gizmoCtrl.getMoveAxisTipWorld("my")
            : activeId === "move-z" &&
          sceneRef.current?.toolMode === "transform" &&
          transformRig.root.visible
            ? transformRig.getMoveZTipWorld() ??
              gizmoCtrl.getMoveAxisTipWorld("mz")
            : null) ??
          gizmoCtrl.getMoveAxisTipWorld(gizmoAxis) ??
          (activeId === "move-x"
            ? transformRig.getMoveXTipWorld()
            : activeId === "move-y"
              ? transformRig.getMoveYTipWorld()
              : activeId === "move-z"
                ? transformRig.getMoveZTipWorld()
                : null)
        if (!tipWorld) {
          hide()
          return
        }
        const moveDir =
          cornerUiRef.current.moveAxisSession?.moveAxis?.clone() ??
          new THREE.Vector3(
            axis === "x" ? 1 : 0,
            axis === "y" ? 1 : 0,
            axis === "z" ? 1 : 0
          )
        const labelPt = resolvePinnedLabelPosition(activeId, () =>
          projectLabel(tipWorld, moveDir)
        )
        if (!labelPt) {
          hide()
          return
        }
        const { labelX, labelY } = labelPt
        const display = lengthToDisplay(offsetCm, lengthUnitRef.current)
        const view: DimCalloutView = {
          id: activeId,
          labelOnly: true,
          labelAxis: axis,
          moveDeltaCm: offsetCm,
          labelX,
          labelY,
          edges: [
            {
              axis,
              length: display,
              color: TRANSFORM_AXIS_CSS[axis],
              ex1: 0,
              ey1: 0,
              ex2: 0,
              ey2: 0,
              x1: 0,
              y1: 0,
              x2: 0,
              y2: 0,
              lx: labelX,
              ly: labelY,
            },
          ],
        }
        calloutGeomRef.current = view
        const sig = `${activeId}|${formatOffsetDisplay(offsetCm, lengthUnitRef.current)}`
        const typing =
          cornerUiRef.current.editing === axis &&
          cornerUiRef.current.pinnedId === activeId
        if (sig !== calloutSig) {
          calloutSig = sig
          setCornerCallout((prev) =>
            typing && prev?.id === activeId
              ? {
                  ...prev,
                  moveDeltaCm: offsetCm,
                  edges: view.edges,
                }
              : view
          )
        }
        return
      }

      if (isScaleGizmoPin(activeId)) {
        if (
          !transformRig.hasTargets() ||
          (!gizmoCtrl.root.visible && !transformRig.root.visible)
        ) {
          hide()
          return
        }
        const axis = SCALE_PIN_TO_AXIS[activeId]
        const gizmoAxis = SCALE_PIN_TO_GIZMO[activeId]
        const valueCm = measureGizmoScaleSizeCm(axis)
        if (!host || !container) {
          hide()
          return
        }
        const tipWorld = gizmoCtrl.getScaleAxisTipWorld(gizmoAxis)
        if (!tipWorld) {
          hide()
          return
        }
        const frame = transformRig.getFrame()
        const axisDir = new THREE.Vector3(
          axis === "x" ? 1 : 0,
          axis === "y" ? 1 : 0,
          axis === "z" ? 1 : 0
        ).applyQuaternion(frame.quaternion)
        const labelPt = resolvePinnedLabelPosition(activeId, () =>
          projectLabel(tipWorld, axisDir)
        )
        if (!labelPt) {
          hide()
          return
        }
        const { labelX, labelY } = labelPt
        const display = lengthToDisplay(valueCm, lengthUnitRef.current)
        const view: DimCalloutView = {
          id: activeId,
          labelOnly: true,
          labelAxis: axis,
          valueCm,
          labelX,
          labelY,
          edges: [
            {
              axis,
              length: display,
              color: TRANSFORM_AXIS_CSS[axis],
              ex1: 0,
              ey1: 0,
              ex2: 0,
              ey2: 0,
              x1: 0,
              y1: 0,
              x2: 0,
              y2: 0,
              lx: labelX,
              ly: labelY,
            },
          ],
        }
        calloutGeomRef.current = view
        const sig = `${activeId}|${fmtTransform(lengthToDisplay(valueCm, lengthUnitRef.current))}`
        const typing =
          cornerUiRef.current.editing === axis &&
          cornerUiRef.current.pinnedId === activeId
        if (sig !== calloutSig) {
          calloutSig = sig
          setCornerCallout((prev) =>
            typing && prev?.id === activeId
              ? { ...prev, valueCm, edges: view.edges }
              : view
          )
        }
        return
      }

      if (isRotatePin(activeId)) {
        if (
          !transformRig.hasTargets() ||
          (!gizmoCtrl.root.visible && !transformRig.root.visible)
        ) {
          hide()
          return
        }
        const axis = ROTATE_PIN_TO_AXIS[activeId]
        const gizmoAxis = ROTATE_PIN_TO_GIZMO[activeId]
        const rotationValueDeg = measureRotationValueDeg(axis)
        if (!host || !container) {
          hide()
          return
        }
        const tipWorld =
          sceneRef.current?.toolMode === "transform" &&
          transformRig.root.visible
            ? transformRig.getRotateAxisTipWorld(gizmoAxis) ??
              gizmoCtrl.getRotateAxisTipWorld(gizmoAxis)
            : gizmoCtrl.getRotateAxisTipWorld(gizmoAxis) ??
              transformRig.getRotateAxisTipWorld(gizmoAxis)
        if (!tipWorld) {
          hide()
          return
        }
        const frame = transformRig.getFrame()
        const toCam = activeCam.position.clone().sub(frame.center).normalize()
        const labelPt = resolvePinnedLabelPosition(activeId, () => {
          activeCam.updateMatrixWorld()
          const ndcHost = tipWorld.clone().project(activeCam)
          if (ndcHost.z > 1) return null
          const hostRect = host!.getBoundingClientRect()
          const canvasRect = renderer.domElement.getBoundingClientRect()
          const originX = canvasRect.left - hostRect.left
          const originY = canvasRect.top - hostRect.top
          const tipX =
            originX + (ndcHost.x + 1) * 0.5 * canvasRect.width
          const tipY =
            originY + (-ndcHost.y + 1) * 0.5 * canvasRect.height
          const camDx = toCam.dot(new THREE.Vector3(1, 0, 0))
          const camDy = toCam.dot(new THREE.Vector3(0, 1, 0))
          const dLen = Math.hypot(camDx, camDy) || 1
          return {
            labelX: tipX + (camDx / dLen) * 40,
            labelY: tipY + (-camDy / dLen) * 40,
          }
        })
        if (!labelPt) {
          hide()
          return
        }
        const { labelX, labelY } = labelPt
        const view: DimCalloutView = {
          id: activeId,
          labelOnly: true,
          labelAxis: axis,
          rotationValueDeg,
          labelX,
          labelY,
          edges: [
            {
              axis,
              length: rotationValueDeg,
              color: TRANSFORM_AXIS_CSS[axis],
              ex1: 0,
              ey1: 0,
              ex2: 0,
              ey2: 0,
              x1: 0,
              y1: 0,
              x2: 0,
              y2: 0,
              lx: labelX,
              ly: labelY,
            },
          ],
        }
        calloutGeomRef.current = view
        const sig = `${activeId}|${formatRotationDisplay(rotationValueDeg)}`
        const typing =
          cornerUiRef.current.editing === axis &&
          cornerUiRef.current.pinnedId === activeId
        if (sig !== calloutSig) {
          calloutSig = sig
          setCornerCallout((prev) =>
            typing && prev?.id === activeId
              ? {
                  ...prev,
                  rotationValueDeg,
                  edges: view.edges,
                }
              : view
          )
        }
        return
      }

      if (
        mode !== "transform" ||
        !transformRig.root.visible ||
        !activeId ||
        !dimensionHandleActive(activeId)
      ) {
        hide()
        return
      }
      const data = activeId.startsWith("height-z")
        ? transformRig.getHeightCallout(activeId)
        : activeId.startsWith("side-x") || activeId.startsWith("side-y")
          ? transformRig.getPlanarFaceCallout(activeId)
          : transformRig.getCornerCallout(activeId)
      if (!data || !container || !host) {
        hide()
        return
      }
      const measured = "edges" in data ? data.edges : [data.edge]
      transformRig.root.updateMatrixWorld(true)
      activeCam.updateMatrixWorld()
      const hostRect = host.getBoundingClientRect()
      const canvasRect = renderer.domElement.getBoundingClientRect()
      const originX = canvasRect.left - hostRect.left
      const originY = canvasRect.top - hostRect.top
      const project = (point: THREE.Vector3) => {
        ndc.copy(point).project(activeCam)
        return {
          x: originX + (ndc.x + 1) * 0.5 * canvasRect.width,
          y: originY + (-ndc.y + 1) * 0.5 * canvasRect.height,
          behind: ndc.z > 1 || !Number.isFinite(ndc.x) || !Number.isFinite(ndc.y),
        }
      }
      const edges: DimEdgeView[] = []
      for (const edge of measured) {
        const boxStart = project(edge.boxStart)
        const boxEnd = project(edge.boxEnd)
        const start = project(edge.start)
        const end = project(edge.end)
        const mid = project(edge.mid)
        if (start.behind || end.behind || mid.behind) continue
        const extra = dimOffsetPxRef.current[edge.axis] ?? 0
        let ox = 0
        let oy = 0
        if (extra !== 0) {
          const dx = start.x - boxStart.x
          const dy = start.y - boxStart.y
          const len = Math.hypot(dx, dy)
          if (len > 1e-3) {
            ox = (dx / len) * extra
            oy = (dy / len) * extra
          }
        }
        edges.push({
          axis: edge.axis,
          length: lengthToDisplay(edge.length, lengthUnitRef.current),
          color: TRANSFORM_AXIS_CSS[edge.axis],
          ex1: boxStart.x,
          ey1: boxStart.y,
          ex2: boxEnd.x,
          ey2: boxEnd.y,
          x1: start.x + ox,
          y1: start.y + oy,
          x2: end.x + ox,
          y2: end.y + oy,
          lx: mid.x + ox,
          ly: mid.y + oy,
        })
      }
      if (edges.length === 0) {
        hide()
        return
      }
      const view: DimCalloutView = { id: data.id, edges }
      calloutGeomRef.current = view
      const sig = `${view.id}|${edges
        .map(
          (edge) =>
            `${edge.axis}:${edge.x1.toFixed(0)},${edge.y1.toFixed(0)},${edge.x2.toFixed(0)},${edge.y2.toFixed(0)},${edge.length.toFixed(6)}`
        )
        .join(";")}`
      if (sig !== calloutSig) {
        calloutSig = sig
        setCornerCallout(view)
      }
    }

    publishCalloutRef.current = publishCornerCallout
    const onControlsMeasureChange = () => publishMeasureOverlayRef.current?.()
    controls.addEventListener("change", publishCornerCallout)
    controls.addEventListener("change", onControlsMeasureChange)

    animateImpl = () => {
      raf = 0
      controls.autoRotate = Boolean(sceneRef.current?.isTurntable)
      controls.autoRotateSpeed = 2.2
      cameraBeforeUpdate.copy(activeCam.position)
      targetBeforeUpdate.copy(controls.target)
      const orthoZoomBefore = orthoCam.zoom
      controls.update()
      const orthoZoomChanged =
        activeCam === orthoCam && orthoCam.zoom !== orthoZoomBefore
      const cameraMoved =
        !cameraBeforeUpdate.equals(activeCam.position) ||
        !targetBeforeUpdate.equals(controls.target) ||
        orthoZoomChanged
      const sceneChanged = sceneRevision !== renderedRevision
      const dragActive = Boolean(activeDrag) || dragPreviewActiveRef.current
      const placementActive = Boolean(placementPreviewRef.current)
      const needsRender =
        sceneChanged ||
        cameraMoved ||
        controlsInteracting ||
        controls.autoRotate ||
        dragActive ||
        placementActive
      transformRig.update(activeCam)
      if (dragPreviewActiveRef.current && activeDrag) {
        const frame = transformRig.getFrame()
        gizmoCtrl.root.position.copy(frame.center)
        gizmoCtrl.root.quaternion.copy(frame.quaternion)
        const previewIds = sceneRef.current?.selectedIds ?? []
        const previewPrimaryId = previewIds[previewIds.length - 1]
        const previewObject =
          previewPrimaryId &&
          sceneRef.current?.latestObjects?.find(
            (object) => object.id === previewPrimaryId
          )
        if (previewObject) {
          const now = performance.now()
          if (now - transformPreviewSentAtRef.current > 48) {
            transformPreviewSentAtRef.current = now
            onTransformPreviewRef.current?.({
              id: previewObject.id,
              pos: previewObject.pos,
              rot: previewObject.rot,
              scale: previewObject.scale,
            })
          }
        }
      }
      const alignPrev = alignPreviewRef.current
      const currentSelectedIds = (sceneRef.current?.selectedIds ?? []) as string[]
      const alignGhostKey =
        alignPrev && currentSelectedIds.length >= 2
          ? `${alignPrev.axis}:${alignPrev.mode}:${currentSelectedIds.join(",")}`
          : ""
      if (alignGhostKey !== lastAlignGhostKey) {
        lastAlignGhostKey = alignGhostKey
        alignGhostGroup.clear()
        clearAlignGuides()
        if (alignPrev && currentSelectedIds.length >= 2) {
          const entries: Array<{ obj: THREE.Object3D; box: THREE.Box3 }> = []
          const globalBox = new THREE.Box3()
          for (const id of currentSelectedIds) {
            const srcObj = objectMap.get(id) || meshMap.get(id)
            if (!srcObj) continue
            srcObj.updateMatrixWorld(true)
            const box = new THREE.Box3().setFromObject(srcObj)
            entries.push({ obj: srcObj, box })
            globalBox.union(box)
          }
          if (entries.length >= 2) {
            const { axis, mode } = alignPrev
            const guideVerts: number[] = []
            const addGhostForObj = (obj: THREE.Object3D, deltaMm: number) => {
              obj.traverse((child) => {
                if (child instanceof THREE.Mesh && child.geometry) {
                  const ghostMesh = new THREE.Mesh(
                    child.geometry,
                    alignGhostMaterial
                  )
                  ghostMesh.position.setFromMatrixPosition(child.matrixWorld)
                  ghostMesh.quaternion.setFromRotationMatrix(child.matrixWorld)
                  ghostMesh.scale.setFromMatrixScale(child.matrixWorld)
                  ghostMesh.position[axis] += deltaMm
                  ghostMesh.renderOrder = 20
                  alignGhostGroup.add(ghostMesh)
                }
              })
            }

            if (mode === "distribute") {
              if (entries.length >= 3) {
                const distEntries = entries
                  .map(({ obj, box }) => ({
                    obj,
                    box,
                    center: (box.min[axis] + box.max[axis]) / 2,
                    size: box.max[axis] - box.min[axis],
                  }))
                  .sort((a, b) => a.center - b.center)
                const firstMin = distEntries[0].box.min[axis]
                const lastMax = distEntries[distEntries.length - 1].box.max[axis]
                const sumSizes = distEntries.reduce((acc, e) => acc + e.size, 0)
                const gap = (lastMax - firstMin - sumSizes) / (distEntries.length - 1)
                let cursor = firstMin + distEntries[0].size + gap
                const centerPt = new THREE.Vector3()
                for (let i = 1; i < distEntries.length - 1; i++) {
                  const e = distEntries[i]
                  const deltaMm = cursor - e.box.min[axis]
                  cursor += e.size + gap
                  if (Math.abs(deltaMm) < 0.01) continue
                  addGhostForObj(e.obj, deltaMm)
                  e.box.getCenter(centerPt)
                  const startPt = centerPt.clone()
                  const endPt = centerPt.clone()
                  endPt[axis] += deltaMm
                  guideVerts.push(
                    startPt.x, startPt.y, startPt.z,
                    endPt.x, endPt.y, endPt.z
                  )
                }
              }
            } else {
              const targetVal =
                mode === "min"
                  ? globalBox.min[axis]
                  : mode === "max"
                    ? globalBox.max[axis]
                    : (globalBox.min[axis] + globalBox.max[axis]) / 2
              const pad = 8
              if (axis === "x") {
                guideVerts.push(
                  targetVal, globalBox.min.y - pad, globalBox.min.z,
                  targetVal, globalBox.max.y + pad, globalBox.min.z
                )
              } else if (axis === "y") {
                guideVerts.push(
                  globalBox.min.x - pad, targetVal, globalBox.min.z,
                  globalBox.max.x + pad, targetVal, globalBox.min.z
                )
              } else {
                guideVerts.push(
                  globalBox.min.x - pad, globalBox.min.y, targetVal,
                  globalBox.max.x + pad, globalBox.min.y, targetVal
                )
              }
              const centerPt = new THREE.Vector3()
              for (const { obj, box } of entries) {
                const curVal =
                  mode === "min"
                    ? box.min[axis]
                    : mode === "max"
                      ? box.max[axis]
                      : (box.min[axis] + box.max[axis]) / 2
                const deltaMm = targetVal - curVal
                if (Math.abs(deltaMm) < 0.01) continue
                box.getCenter(centerPt)
                const startPt = centerPt.clone()
                startPt[axis] = curVal
                const endPt = centerPt.clone()
                endPt[axis] = targetVal
                guideVerts.push(
                  startPt.x, startPt.y, startPt.z,
                  endPt.x, endPt.y, endPt.z
                )
                addGhostForObj(obj, deltaMm)
              }
            }
            if (guideVerts.length > 0) {
              const guideGeo = new THREE.BufferGeometry()
              guideGeo.setAttribute(
                "position",
                new THREE.Float32BufferAttribute(guideVerts, 3)
              )
              alignGuideMat.color.setHex(
                axis === "x" ? 0xeb9090 : axis === "y" ? 0x78d896 : 0x84b4f8
              )
              const guideLines = new THREE.LineSegments(guideGeo, alignGuideMat)
              guideLines.computeLineDistances()
              guideLines.renderOrder = 21
              alignGuideGroup.add(guideLines)
            }
          }
        }
      }
      if (currentSelectedIds.length >= 2) {
        const boxes: THREE.Box3[] = []
        const globalBox = new THREE.Box3()
        for (const id of currentSelectedIds) {
          const srcObj = objectMap.get(id) || meshMap.get(id)
          if (!srcObj) continue
          srcObj.updateMatrixWorld(true)
          const box = new THREE.Box3().setFromObject(srcObj)
          boxes.push(box)
          globalBox.union(box)
        }
        if (boxes.length >= 2) {
          const tick = 10
          const baseZ = globalBox.min.z
          const xEdgeY = globalBox.min.y
          const yEdgeX = globalBox.max.x
          const zPoleX = globalBox.min.x
          const zPoleY = globalBox.min.y
          const zTickX = zPoleX - tick

          const axes: Array<"x" | "y" | "z"> = ["x", "y", "z"]
          const modes: Array<"min" | "center" | "max"> = ["min", "center", "max"]
          const alignedMap: Record<"x" | "y" | "z", Record<"min" | "center" | "max", boolean>> = {
            x: { min: false, center: false, max: false },
            y: { min: false, center: false, max: false },
            z: { min: false, center: false, max: false },
          }
          const targetMap: Record<"x" | "y" | "z", Record<"min" | "center" | "max", number>> = {
            x: { min: 0, center: 0, max: 0 },
            y: { min: 0, center: 0, max: 0 },
            z: { min: 0, center: 0, max: 0 },
          }
          let alignMask = 0
          let bit = 1
          for (const ax of axes) {
            for (const md of modes) {
              const tv =
                md === "min"
                  ? globalBox.min[ax]
                  : md === "max"
                    ? globalBox.max[ax]
                    : (globalBox.min[ax] + globalBox.max[ax]) / 2
              targetMap[ax][md] = tv
              const isAl = boxes.every((b) => {
                const v =
                  md === "min"
                    ? b.min[ax]
                    : md === "max"
                      ? b.max[ax]
                      : (b.min[ax] + b.max[ax]) / 2
                return Math.abs(v - tv) < 0.05
              })
              alignedMap[ax][md] = isAl
              if (isAl) alignMask |= bit
              bit <<= 1
            }
          }

          const rigKey = `${currentSelectedIds.join(",")}:${alignMask}:${globalBox.min.x.toFixed(2)},${globalBox.min.y.toFixed(2)},${globalBox.min.z.toFixed(2)},${globalBox.max.x.toFixed(2)},${globalBox.max.y.toFixed(2)},${globalBox.max.z.toFixed(2)}`
          if (rigKey !== lastAlignRigKey) {
            lastAlignRigKey = rigKey
            clearAlignRig()
            const { min, max } = globalBox

            const addDot = (
              ax: "x" | "y" | "z",
              md: "min" | "center" | "max",
              x: number,
              y: number,
              z: number
            ) => {
              const dot = new THREE.Mesh(alignDotGeo, alignDotMats[ax])
              dot.position.set(x, y, z)
              dot.userData = { alignAxis: ax, alignMode: md }
              alignRigGroup.add(dot)
              alignDotMeshes.push(dot)
            }

            if (!alignedMap.x.min || !alignedMap.x.center || !alignedMap.x.max) {
              const xTickEndY = xEdgeY - tick
              const verts: number[] = [min.x, xEdgeY, baseZ, max.x, xEdgeY, baseZ]
              for (const md of modes) {
                if (alignedMap.x[md]) continue
                const vx = targetMap.x[md]
                verts.push(vx, xEdgeY, baseZ, vx, xTickEndY, baseZ)
                addDot("x", md, vx, xTickEndY, baseZ)
              }
              const xTickGeo = new THREE.BufferGeometry()
              xTickGeo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3))
              const xTicks = new THREE.LineSegments(xTickGeo, alignRigAxisMats.x)
              alignRigGroup.add(xTicks)
            }

            if (!alignedMap.y.min || !alignedMap.y.center || !alignedMap.y.max) {
              const yTickEndX = yEdgeX + tick
              const verts: number[] = [yEdgeX, min.y, baseZ, yEdgeX, max.y, baseZ]
              for (const md of modes) {
                if (alignedMap.y[md]) continue
                const vy = targetMap.y[md]
                verts.push(yEdgeX, vy, baseZ, yTickEndX, vy, baseZ)
                addDot("y", md, yTickEndX, vy, baseZ)
              }
              const yTickGeo = new THREE.BufferGeometry()
              yTickGeo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3))
              const yTicks = new THREE.LineSegments(yTickGeo, alignRigAxisMats.y)
              alignRigGroup.add(yTicks)
            }

            if (!alignedMap.z.min || !alignedMap.z.center || !alignedMap.z.max) {
              const verts: number[] = [zPoleX, zPoleY, min.z, zPoleX, zPoleY, max.z]
              for (const md of modes) {
                if (alignedMap.z[md]) continue
                const vz = targetMap.z[md]
                verts.push(zPoleX, zPoleY, vz, zTickX, zPoleY, vz)
                addDot("z", md, zTickX, zPoleY, vz)
              }
              const zTickGeo = new THREE.BufferGeometry()
              zTickGeo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3))
              const zTicks = new THREE.LineSegments(zTickGeo, alignRigAxisMats.z)
              alignRigGroup.add(zTicks)
            }
          }

          const activePrev = alignPreviewRef.current
          for (const dot of alignDotMeshes) {
            const baseScale =
              activeCam instanceof THREE.PerspectiveCamera
                ? activeCam.position.distanceTo(dot.position) * 0.0045
                : ((orthoCam.top - orthoCam.bottom) / orthoCam.zoom) * 0.0045
            const isHovered =
              activePrev?.axis === dot.userData.alignAxis &&
              activePrev?.mode === dot.userData.alignMode
            dot.scale.setScalar(isHovered ? baseScale * 1.35 : baseScale)
          }
        } else if (lastAlignRigKey) {
          lastAlignRigKey = ""
          clearAlignRig()
        }
      } else if (lastAlignRigKey) {
        lastAlignRigKey = ""
        clearAlignRig()
      }
      const preview = placementPreviewRef.current
      if (preview) {
        if (placementGhostKind !== preview.kind) {
          if (placementGhost) {
            scene.remove(placementGhost)
            placementGhost.geometry.dispose()
          }
          const geometry =
            preview.kind === "vector"
              ? createPrimitiveGeometry("box", {
                  dimMm: { x: 36, y: 36, z: 0.2 },
                })
              : createPrimitiveGeometry(preview.kind)
          normalizeBottomCenter(geometry)
          placementGhost = new THREE.Mesh(geometry, placementGhostMaterial)
          placementGhost.renderOrder = 20
          placementGhostKind = preview.kind
          scene.add(placementGhost)
        }
        placementGhost!.position.set(
          preview.position.x * 10,
          preview.position.y * 10,
          preview.position.z * 10
        )
      } else if (placementGhost) {
        placementGhost.visible = false
      }
      if (preview && placementGhost) placementGhost.visible = true
      publishCornerCallout()
      publishMeasureOverlayRef.current?.()
      gizmoCtrl.updatePerspectiveOrientation(activeCam)
      if (needsRender) {
        renderer.render(scene, activeCam)
        if (sceneChanged) renderedRevision = sceneRevision
      }
      const keepAnimating =
        cameraMoved ||
        controlsInteracting ||
        controls.autoRotate ||
        dragActive ||
        placementActive ||
        sceneRevision !== renderedRevision
      if (keepAnimating) scheduleFrame()
    }
    animateImpl()

    let activeBackground = themeColorsRef.current.bgHex
    let activeAccentBorder = themeColorsRef.current.accentBorder
    const internalHandle = {
      scene,
      renderer,
      controls,
      plateObj,
      buildPlate: plateObj.group,
      refGroup,
      gizmoCtrl,
      transformRig,
      faceHighlightMesh,
      updateThemeColors: ({ background, accentBorder }: {
        background: string
        accentBorder: string
      }) => {
        if (background !== activeBackground) {
          scene.background = new THREE.Color(background)
          renderer.setClearColor(new THREE.Color(background), 1)
          activeBackground = background
          requestSceneRender()
        }
        if (accentBorder !== activeAccentBorder) {
          placementGhostMaterial.color.set(accentBorder)
          placementGhostMaterial.emissive.set(accentBorder)
          faceHighlightMesh.material.color.set(accentBorder)
          for (const mesh of meshMap.values()) {
            const bedContact = mesh.getObjectByName("bed_contact")
            if (
              bedContact instanceof THREE.Mesh &&
              bedContact.material instanceof THREE.MeshBasicMaterial
            ) {
              bedContact.material.color.set(accentBorder)
            }
          }
          activeAccentBorder = accentBorder
          requestSceneRender()
        }
      },
      requestSceneRender,
      previewObjectAppearance: (
        objectId: string,
        partial: Partial<
          Pick<SceneObject, "color" | "opacity" | "materialType" | "isHole">
        >
      ) => {
        const objects = internalHandle.latestObjects
        if (!objects?.length) return
        const index = objects.findIndex((item) => item.id === objectId)
        if (index < 0) return
        const groupId = objects[index].instanceGroupId
        const nextObjects = objects.map((item) =>
          item.id === objectId || (groupId && item.instanceGroupId === groupId)
            ? { ...item, ...partial }
            : item
        )
        internalHandle.latestObjects = nextObjects

        const applyToMesh = (mesh: THREE.Mesh | undefined, obj: SceneObject) => {
          if (!mesh) return
          const material = mesh.material
          if (!(material instanceof THREE.MeshStandardMaterial)) return
          applySceneObjectMeshAppearance(
            material,
            mesh.geometry,
            obj,
            nextObjects,
            internalHandle.selectedIds
          )
        }

        let needsNestedReconcile = false
        for (let i = 0; i < nextObjects.length; i++) {
          const prev = objects[i]
          const next = nextObjects[i]
          if (
            next.id !== objectId &&
            !(groupId && next.instanceGroupId === groupId)
          ) {
            continue
          }

          if (
            next.isAssembly &&
            partial.color !== undefined &&
            isGroupColorTransparent(prev.color) !==
              isGroupColorTransparent(next.color)
          ) {
            const assemblyCtx: AssemblySceneCtx = {
              meshMap,
              objectMap,
              csgPreviewMap,
              assemblyCsgCacheRef,
              selectedIds: internalHandle.selectedIds,
              onRequestAssemblyCsg: (gId) =>
                onRequestAssemblyCsgRef.current(gId),
            }
            refreshAssemblySubtree(next.id, nextObjects, assemblyCtx)
            needsNestedReconcile = true
            continue
          }

          if (next.isAssembly && partial.color !== undefined) {
            const csgEntry = csgPreviewMap.get(next.id)
            if (csgEntry?.mesh.visible) {
              applyToMesh(csgEntry.mesh, next)
              continue
            }
          }

          if (next.isAssembly) {
            const csgEntry = csgPreviewMap.get(next.id)
            if (csgEntry?.mesh.visible) {
              applyToMesh(csgEntry.mesh, next)
            } else if (!assemblyShowsUnifiedPreview(nextObjects, next)) {
              for (const childId of descendantMeshIds(nextObjects, next.id)) {
                const childMesh = meshMap.get(childId)
                const child = nextObjects.find((object) => object.id === childId)
                if (childMesh && child) {
                  applyToMesh(childMesh, child)
                }
              }
            }
          } else {
            applyToMesh(meshMap.get(next.id), next)
            const csgEntry = csgPreviewMap.get(next.id)
            if (csgEntry?.mesh.visible) {
              applyToMesh(csgEntry.mesh, next)
            }
          }
        }

        if (needsNestedReconcile) {
          reconcileNestedAssemblyPreviews(
            nextObjects,
            meshMap,
            csgPreviewMap
          )
        }

        requestSceneRender()
      },
      meshMap,
      objectMap,
      csgPreviewMap,
      currentFolderId: null as string | null,
      selectedIds: [] as string[],
      toolMode: "transform" as ToolMode,
      latestObjects: [] as SceneObject[],
      isTurntable: false,
      layOnFaceMode: false,
      marqueeSelectMode: false,
      isEditingGroup: false,
      enterGroupIsolation: () => {},
      exitGroupIsolation: () => {},
      setCurrentFolderId: (_id: string | null) => {},
      navigateFolderBack: () => {},
      applyLayOnFace: (_id: string, _n: THREE.Vector3) => {},
      captureCustomSnapshot: async (opts: {
        includeModel: boolean
        includePlate: boolean
        includeBg: boolean
      }) => {
        const prevBg = scene.background
        const prevPlateVis = plateObj.group.visible
        const prevRefVis = refGroup.visible
        const prevGizmoVis = gizmoCtrl.root.visible
        const prevTransformVis = transformRig.root.visible
        const prevHighlightVis = faceHighlightMesh.visible
        const prevMeshStates = new Map<string, { vis: boolean; bracketVis: boolean }>()

        for (const [id, mesh] of meshMap.entries()) {
          const br = mesh.getObjectByName("sel_brackets")
          prevMeshStates.set(id, {
            vis: mesh.visible,
            bracketVis: br ? br.visible : false,
          })
          if (!opts.includeModel) mesh.visible = false
          if (br) br.visible = false
        }

        scene.background = opts.includeBg
          ? new THREE.Color(themeColorsRef.current.bgHex)
          : null
        renderer.setClearColor(0x000000, opts.includeBg ? 1 : 0)
        plateObj.group.visible = opts.includePlate
        refGroup.visible =
          opts.includeModel && Boolean(sceneRef.current?.showScaleRef)
        gizmoCtrl.root.visible = false
        transformRig.root.visible = false
        faceHighlightMesh.visible = false
        renderer.render(scene, activeCam)
        const blob = await webglRendererToPngBlob(renderer)

        scene.background = prevBg
        renderer.setClearColor(new THREE.Color(themeColorsRef.current.bgHex), 1)
        plateObj.group.visible = prevPlateVis
        refGroup.visible = prevRefVis
        gizmoCtrl.root.visible = prevGizmoVis
        transformRig.root.visible = prevTransformVis
        faceHighlightMesh.visible = prevHighlightVis

        for (const [id, st] of prevMeshStates.entries()) {
          const m = meshMap.get(id)
          if (m) {
            m.visible = st.vis
            const br = m.getObjectByName("sel_brackets")
            if (br) br.visible = st.bracketVis
          }
        }
        requestSceneRender()
        return blob
      },
      setOrthoMode: (ortho: boolean) => {
        tempOrthoFromPreset = false
        const prevCam = activeCam
        const nextCam = ortho ? orthoCam : perspCam
        if (prevCam === nextCam) return
        nextCam.position.copy(prevCam.position)
        nextCam.quaternion.copy(prevCam.quaternion)
        if (ortho) {
          const d = Math.max(1e-3, prevCam.position.distanceTo(controls.target))
          const halfFovRad = THREE.MathUtils.degToRad(perspCam.fov * 0.5)
          orthoCam.zoom = halfH / (d * Math.tan(halfFovRad))
          orthoCam.updateProjectionMatrix()
        } else {
          const halfFovRad = THREE.MathUtils.degToRad(perspCam.fov * 0.5)
          const targetDist = halfH / (Math.max(1e-3, orthoCam.zoom) * Math.tan(halfFovRad))
          const dir = prevCam.position.clone().sub(controls.target)
          if (dir.lengthSq() > 1e-12) {
            dir.normalize()
            perspCam.position.copy(controls.target).addScaledVector(dir, targetDist)
          }
        }
        activeCam = nextCam
        controls.object = activeCam
        controls.update()
        requestSceneRender()
      },
      setCameraZoom: (factor: number) => {
        if (activeCam === orthoCam) {
          orthoCam.zoom = THREE.MathUtils.clamp(
            orthoCam.zoom / factor,
            0.05,
            50
          )
          orthoCam.updateProjectionMatrix()
        } else {
          const distance = perspCam.position.distanceTo(controls.target)
          const direction = perspCam.position.clone().sub(controls.target).normalize()
          const nextDistance = THREE.MathUtils.clamp(distance * factor, 20, 5000)
          perspCam.position.copy(
            controls.target.clone().addScaledVector(direction, nextDistance)
          )
          perspCam.updateProjectionMatrix()
        }
        controls.update()
        requestSceneRender()
      },
      panCamera: (deltaClientX: number, deltaClientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect()
        const scale =
          activeCam === orthoCam
            ? (activeCam.top - activeCam.bottom) /
              Math.max(1, rect.height) /
              activeCam.zoom
            : activeCam.position.distanceTo(controls.target) * 0.0018
        const right = new THREE.Vector3().setFromMatrixColumn(activeCam.matrixWorld, 0)
        const up = new THREE.Vector3().setFromMatrixColumn(activeCam.matrixWorld, 1)
        const delta = right
          .multiplyScalar(-deltaClientX * scale)
          .add(up.multiplyScalar(deltaClientY * scale))
        controls.target.add(delta)
        activeCam.position.add(delta)
        controls.update()
        requestSceneRender()
      },
      planarNudgeDelta: (screenRight: number, screenUp: number) => {
        const right = new THREE.Vector3().setFromMatrixColumn(activeCam.matrixWorld, 0)
        right.z = 0
        const up = new THREE.Vector3().setFromMatrixColumn(activeCam.matrixWorld, 1)
        up.z = 0
        if (right.lengthSq() < 1e-10) right.set(1, 0, 0)
        else right.normalize()
        if (up.lengthSq() < 1e-10) up.set(0, 1, 0)
        else up.normalize()
        return {
          dx: right.x * screenRight + up.x * screenUp,
          dy: right.y * screenRight + up.y * screenUp,
        }
      },
      platePositionAt: (clientX: number, clientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect()
        if (
          rect.width <= 0 ||
          rect.height <= 0 ||
          clientX < rect.left ||
          clientX > rect.right ||
          clientY < rect.top ||
          clientY > rect.bottom
        ) {
          return null
        }
        pointer.set(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          -((clientY - rect.top) / rect.height) * 2 + 1
        )
        raycaster.setFromCamera(pointer, activeCam)
        const hit = raycaster.ray.intersectPlane(
          new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
          new THREE.Vector3()
        )
        if (
          !hit ||
          Math.abs(hit.x) > gridSizeRef.current * 5 ||
          Math.abs(hit.y) > gridSizeRef.current * 5
        ) {
          return null
        }
        return { x: hit.x / 10, y: hit.y / 10, z: 0 }
      },
      vectorPointAt: (clientX: number, clientY: number) => {
        const rect = renderer.domElement.getBoundingClientRect()
        pointer.set(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          -((clientY - rect.top) / rect.height) * 2 + 1
        )
        raycaster.setFromCamera(pointer, activeCam)
        const editingId = (sceneRef.current as SceneControllerHandle | null)
          ?.selectedIds?.[0]
        const object = editingId
          ? (sceneRef.current?.latestObjects || []).find((item) => item.id === editingId)
          : undefined
        if (!object) {
          const hit = raycaster.ray.intersectPlane(
            new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
            new THREE.Vector3()
          )
          return hit ? { x: hit.x, y: hit.y, z: 0 } : null
        }
        const worldMatrix = worldMatrixOf(
          (sceneRef.current?.latestObjects || []) as SceneObject[],
          object
        )
        const planeOrigin = new THREE.Vector3().setFromMatrixPosition(worldMatrix)
        const planeNormal = new THREE.Vector3()
          .setFromMatrixColumn(worldMatrix, 2)
          .normalize()
        const hit = raycaster.ray.intersectPlane(
          new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal, planeOrigin),
          new THREE.Vector3()
        )
        if (!hit) return null
        const local = hit.clone().applyMatrix4(worldMatrix.clone().invert())
        return {
          x: local.x,
          y: local.y,
          z: 0,
        }
      },
      vectorPointToScreen: (point: VectorPoint) => {
        const editingId = (sceneRef.current as SceneControllerHandle | null)
          ?.selectedIds?.[0]
        const object = editingId
          ? (sceneRef.current?.latestObjects || []).find((item) => item.id === editingId)
          : undefined
        if (!object) {
          const world = new THREE.Vector3(point.x, point.y, point.z).project(activeCam)
          const rect = renderer.domElement.getBoundingClientRect()
          return {
            x: rect.left + ((world.x + 1) * rect.width) / 2,
            y: rect.top + ((1 - world.y) * rect.height) / 2,
          }
        }
        const worldMatrix = worldMatrixOf(
          (sceneRef.current?.latestObjects || []) as SceneObject[],
          object
        )
        const world = new THREE.Vector3(point.x, point.y, point.z)
          .applyMatrix4(worldMatrix)
          .project(activeCam)
        const rect = renderer.domElement.getBoundingClientRect()
        return {
          x: rect.left + ((world.x + 1) * rect.width) / 2,
          y: rect.top + ((1 - world.y) * rect.height) / 2,
        }
      },
      focusObject: (id: string | null) => {
        const m = id ? objectMap.get(id) || meshMap.get(id) : null
        if (m) {
          m.updateMatrixWorld(true)
          const center = new THREE.Box3()
            .setFromObject(m)
            .getCenter(new THREE.Vector3())
          controls.target.copy(center)
        } else {
          controls.target.set(0, 0, 0)
        }
        controls.update()
        requestSceneRender()
      },
      setViewPreset: (x: number, y: number, z: number) => {
        setIsTurntable(false)
        const dir = new THREE.Vector3(x, y, z)
        if (dir.lengthSq() < 1e-12) return
        dir.normalize()
        const currentDist = activeCam.position.distanceTo(controls.target)
        const viewDist = currentDist > 1e-6 ? currentDist : dist * 1.5
        activeCam.position
          .copy(controls.target)
          .addScaledVector(dir, viewDist)
        controls.update()
        if (activeCam === perspCam) {
          internalHandle.setOrthoMode(true)
          tempOrthoFromPreset = true
          tempOrthoQuat.copy(activeCam.quaternion)
        } else {
          requestSceneRender()
        }
      },
      syncSceneTransforms: (objectsList: SceneObject[]) =>
        syncSceneTransformsRef.current(objectsList),
    }

    sceneRef.current = internalHandle as any

    return () => {
      publishCalloutRef.current = null
      flushDragCommit()
      if (activeDrag) {
        disposeEditorSnapshot(activeDrag.snapshot)
        activeDrag = null
        activeDragRef.current = null
      }
      restoreScaleBevelSwaps()
      if (dragPreviewActiveRef.current) {
        const latestObjects = sceneRef.current?.latestObjects
        if (latestObjects) commitRef.current(() => latestObjects, false)
        dragPreviewActiveRef.current = false
      }
      dragPreviewHandlerRef.current = null
      cancelAnimationFrame(raf)
      controls.removeEventListener("start", onControlsStart)
      controls.removeEventListener("end", onControlsEnd)
      controls.removeEventListener("change", scheduleFrame)
      controls.removeEventListener("change", updateVectorOverlay)
      controls.removeEventListener("change", publishCornerCallout)
      controls.removeEventListener("change", onControlsMeasureChange)
      controls.dispose()
      if (vectorOverlayFrameRef.current !== null) {
        cancelAnimationFrame(vectorOverlayFrameRef.current)
        vectorOverlayFrameRef.current = null
      }
      transformRig.dispose()
      const protectedGeometries = new Set<THREE.BufferGeometry>()
      for (const object of sceneRef.current?.latestObjects ?? []) {
        collectSceneObjectGeometries(object, protectedGeometries)
      }
      for (const snapshot of historyRef.current.past) {
        for (const geometry of collectEditorSnapshotGeometries(snapshot)) {
          protectedGeometries.add(geometry)
        }
      }
      for (const snapshot of historyRef.current.future) {
        for (const geometry of collectEditorSnapshotGeometries(snapshot)) {
          protectedGeometries.add(geometry)
        }
      }
      for (const mesh of meshMap.values()) {
        if (mesh.userData?.retainedGeometry) {
          releaseGeometry(mesh.userData.retainedGeometry)
          mesh.userData.retainedGeometry = null
        }
      }
      const disposedGeometries = new Set<THREE.BufferGeometry>()
      const disposedMaterials = new Set<THREE.Material>()
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh
        if (
          mesh.geometry &&
          !disposedGeometries.has(mesh.geometry) &&
          !protectedGeometries.has(mesh.geometry)
        ) {
          disposedGeometries.add(mesh.geometry)
          mesh.geometry.dispose()
        }
        if (mesh.material) {
          const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
          for (const material of materials) {
            if (!disposedMaterials.has(material)) {
              disposedMaterials.add(material)
              material.dispose()
            }
          }
        }
      })
      for (const geometry of bracketGeometryCache.current.values()) {
        if (!disposedGeometries.has(geometry)) {
          disposedGeometries.add(geometry)
          geometry.dispose()
        }
      }
      bracketGeometryCache.current.clear()
      if (placementGhost) {
        scene.remove(placementGhost)
        if (!disposedGeometries.has(placementGhost.geometry)) {
          disposedGeometries.add(placementGhost.geometry)
          placementGhost.geometry.dispose()
        }
      }
      if (!disposedMaterials.has(placementGhostMaterial)) {
        disposedMaterials.add(placementGhostMaterial)
        placementGhostMaterial.dispose()
      }
      clearTouchLongPressTracking()
      touchLongPressFired = false
      ro.disconnect()
      dom.removeEventListener("contextmenu", onContextMenu)
      dom.removeEventListener("dblclick", onDoubleClick)
      dom.removeEventListener("pointerdown", onPointerDown)
      dom.removeEventListener("pointercancel", onPointerCancel)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      renderer.dispose()
    }
  }, [bananaCm, flushDragCommit])

  React.useEffect(() => {
    sceneRef.current?.updateThemeColors?.({
      background: bgHex,
      accentBorder,
    })
    requestViewportRender()
  }, [bgHex, accentBorder, sceneRef, requestViewportRender])

  // Update build plate grid dimensions
  React.useEffect(() => {
    const st = sceneRef.current as any
    if (!st) return
    st.plateObj?.updateDimensions(gridSizeCm, gridStepCm)
    st.plateObj?.setAxisVisibility(plateAxes)
    st.refGroup?.position.set(0, (gridSizeCm * 10) / 2 + 55, 0)
    requestViewportRender()
  }, [gridSizeCm, gridStepCm, plateAxes, requestViewportRender])

  React.useEffect(() => {
    const st = sceneRef.current as any
    if (!st) return
    st.plateObj?.updateName(plateName)
    requestViewportRender()
  }, [plateName, requestViewportRender])

  // Sync Lay on Face mode
  React.useEffect(() => {
    const st = sceneRef.current as any
    if (!st) return
    st.layOnFaceMode = layOnFaceMode
    if (!layOnFaceMode && st.faceHighlightMesh) {
      st.faceHighlightMesh.visible = false
    }
    st.applyLayOnFace = applyLayOnFace
    requestViewportRender()
  }, [layOnFaceMode, applyLayOnFace, requestViewportRender])

  // Sync scale reference mesh
  React.useEffect(() => {
    const st = sceneRef.current as any
    if (!st) return
    if (customRefModel?.geometry) {
      st.refGroup.clear()
      st.refGroup.add(
        new THREE.Mesh(
          customRefModel.geometry,
          new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.48, flatShading: true })
        )
      )
      requestViewportRender()
      return
    }
    const url = scaleRefModel?.file
    if (!url) {
      st.refGroup.clear()
      st.refGroup.add(createBananaMesh(bananaCm))
      requestViewportRender()
      return
    }
    let dead = false
    ;(async () => {
      try {
        const res = await fetch(url)
        if (!res.ok || dead) return
        const buf = await res.arrayBuffer()
        const name =
          scaleRefModel?.name || url.split("?")[0].split("/").pop() || "ref.stl"
        const ext = name.split(".").pop()?.toLowerCase()
        const geom =
          ext === "step" || ext === "stp"
            ? await parseStepToGeometry(buf)
            : ext === "3mf"
              ? await parse3mfToGeometry(buf)
              : compactIndexedGeometry(new STLLoader().parse(buf), true)
        if (dead || !sceneRef.current) return
        geom.computeBoundingBox()
        const bb = geom.boundingBox!
        geom.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -bb.min.z)
        ;(sceneRef.current as any).refGroup.clear()
        ;(sceneRef.current as any).refGroup.add(
          new THREE.Mesh(
            geom,
            new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.48, flatShading: true })
          )
        )
        requestViewportRender()
      } catch {
        // Ignore broken optional scale ref URL
      }
    })()
    return () => {
      dead = true
    }
  }, [
    customRefModel,
    scaleRefModel?.file,
    scaleRefModel?.name,
    bananaCm,
    requestViewportRender,
  ])

  // Sync viewport flags
  React.useEffect(() => {
    const st = sceneRef.current as any
    if (!st) return
    st.toolMode = toolMode
    st.isTurntable = isTurntable
    st.showScaleRef = showScaleRef
    st.marqueeSelectMode = marqueeSelectMode
    st.currentFolderId = currentFolderId
    st.setCurrentFolderId = setCurrentFolderId
    st.navigateFolderBack = navigateFolderBack
    st.isEditingGroup = Boolean(editingGroupState)
    st.isEditingVector = Boolean(editingVectorId)
    st.vectorDraftPoints = vectorDraftPoints
    st.onVectorPenPoint = onVectorPenPoint
    st.onVectorPointMove = onVectorPointMove
    st.onVectorHandleMove = onVectorHandleMove
    st.onVectorCameraRotate = onVectorCameraRotate
    st.enterGroupIsolation = enterGroupIsolation
    st.exitGroupIsolation = exitGroupIsolation
    st.buildPlate.visible = showGrid
    st.enterTextEditor = enterTextEditor
    st.enterVectorEditor = enterVectorEditor
    st.refGroup.visible = showScaleRef
    st.gizmoCtrl.setMode(toolMode)
    if (toolMode === "transform") {
      st.gizmoCtrl.root.visible = false
      st.transformRig.setVisible(st.transformRig.hasTargets())
    } else {
      st.transformRig.setHovered(null)
      st.transformRig.setVisible(false)
      if (st.transformRig.hasTargets()) st.gizmoCtrl.root.visible = true
    }
    requestViewportRender()
  }, [
    toolMode,
    isTurntable,
    showScaleRef,
    marqueeSelectMode,
    currentFolderId,
    setCurrentFolderId,
    navigateFolderBack,
    editingGroupState,
    enterGroupIsolation,
    exitGroupIsolation,
    showGrid,
    enterTextEditor,
    enterVectorEditor,
    editingVectorId,
    vectorDraftPoints,
    onVectorPenPoint,
    onVectorPointMove,
    onVectorHandleMove,
    onVectorCameraRotate,
    requestViewportRender,
  ])

  React.useEffect(() => {
    const st = sceneRef.current as any
    if (!st) return
    st.setOrthoMode(isOrtho)
    requestViewportRender()
  }, [isOrtho, requestViewportRender])

  React.useEffect(() => {
    requestViewportRender()
  }, [placementPreview, alignPreview, alignMode, requestViewportRender])

  // Sync scene meshes, overlays, and gizmo center
  React.useEffect(() => {
    const st = sceneRef.current as any
    if (!st) return
    st.selectedIds = selectedIds
    const propsObjects = objectsRef.current
    const objectsToSync = pickObjectsForSceneSync(propsObjects, st.latestObjects)
    st.latestObjects = objectsToSync

    const activeIds = new Set(objectsToSync.map((o) => o.id))
    const selSet = new Set(selectedIds)

    for (const [id, mesh] of st.meshMap.entries()) {
      if (!activeIds.has(id)) {
        applyLiveClipPreview(mesh, null)
        mesh.parent?.remove(mesh)
        const section = mesh.getObjectByName("clip_solid_section")
        section?.traverse((child: THREE.Object3D) => {
          if (child instanceof THREE.Mesh) {
            const materials = Array.isArray(child.material)
              ? child.material
              : [child.material]
            for (const material of materials) material?.dispose()
            if (child.userData.ownsGeometry) child.geometry.dispose()
          }
        })
        if (section) mesh.remove(section)
        mesh.traverse((child: any) => {
          if (
            child.name === "clip_solid_section" ||
            child.parent?.name === "clip_solid_section"
          ) {
            return
          }
          if (child.geometry && child.geometry !== mesh.geometry) {
            child.geometry.dispose()
          }
          if (child !== mesh && child.material) child.material.dispose()
        })
        releaseGeometry(
          (mesh.userData?.retainedGeometry as THREE.BufferGeometry | undefined) ??
            mesh.geometry
        )
        mesh.userData.retainedGeometry = null
        if (mesh.material) {
          const materials = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material]
          for (const material of materials) material?.dispose()
        }
        st.meshMap.delete(id)
      }
    }
    for (const [id, node] of st.objectMap.entries()) {
      if (!activeIds.has(id)) {
        node.parent?.remove(node)
        st.objectMap.delete(id)
      }
    }
    for (const [id, entry] of st.csgPreviewMap.entries()) {
      if (!activeIds.has(id)) {
        entry.mesh.parent?.remove(entry.mesh)
        entry.mesh.geometry.dispose()
        ;(entry.mesh.material as THREE.Material).dispose()
        st.csgPreviewMap.delete(id)
      }
    }

    const isAncestorSelected = (o: SceneObject): boolean => {
      let pid = o.parentId ?? null
      const guard = new Set<string>()
      while (pid && !guard.has(pid)) {
        guard.add(pid)
        if (selSet.has(pid)) return true
        const p = objectsToSync.find((item) => item.id === pid)
        pid = p?.parentId ?? null
      }
      return false
    }

    for (const obj of objectsToSync) {
      if (obj.isAssembly) {
        let groupNode = st.objectMap.get(obj.id) as THREE.Group | undefined
        if (!groupNode || (groupNode as any).isMesh) {
          if (groupNode) groupNode.parent?.remove(groupNode)
          groupNode = new THREE.Group()
          groupNode.userData = { objId: obj.id, isAssembly: true }
          st.objectMap.set(obj.id, groupNode)
        }
        groupNode.visible = obj.visible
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

      const hasVertexColors = Boolean(obj.geometry.attributes?.color)
      let mesh: THREE.Mesh | undefined = st.meshMap.get(obj.id)
      if (!mesh) {
        mesh = new THREE.Mesh(
          obj.geometry,
          new THREE.MeshStandardMaterial({
            color: hasVertexColors
              ? new THREE.Color("#FFFFFF")
              : new THREE.Color(obj.color),
            vertexColors: hasVertexColors,
            roughness: 0.52,
            metalness: 0.04,
            side: THREE.DoubleSide,
            flatShading: true,
          })
        )
        retainGeometry(obj.geometry)
        mesh.userData = {
          objId: obj.id,
          lastTransformSig: "",
          retainedGeometry: obj.geometry,
        }
        st.meshMap.set(obj.id, mesh)
        st.objectMap.set(obj.id, mesh)
      } else if (mesh.geometry !== obj.geometry) {
        releaseGeometry(
          (mesh.userData?.retainedGeometry as THREE.BufferGeometry | undefined) ??
            mesh.geometry
        )
        retainGeometry(obj.geometry)
        mesh.geometry = obj.geometry
        mesh.userData.retainedGeometry = obj.geometry
        mesh.userData.lastTransformSig = ""
        for (const childName of [
          "sel_brackets",
          "bed_contact",
          "wireframe_overlay",
        ]) {
          const oldChild = mesh.getObjectByName(childName)
          if (oldChild) {
            mesh.remove(oldChild)
            const oldGeometry = (oldChild as THREE.Mesh).geometry
            if (oldGeometry) oldGeometry.dispose()
            for (const [key, geometry] of bracketGeometryCache.current.entries()) {
              if (geometry === oldGeometry) bracketGeometryCache.current.delete(key)
            }
            if ((oldChild as THREE.Mesh).material) {
              const materials = Array.isArray((oldChild as THREE.Mesh).material)
                ? (oldChild as THREE.Mesh).material as THREE.Material[]
                : [(oldChild as THREE.Mesh).material as THREE.Material]
              for (const material of materials) material.dispose()
            }
          }
        }
      }

      mesh.visible = obj.visible
      mesh.scale.set(obj.scale.sx, obj.scale.sy, obj.scale.sz)
      mesh.position.set(obj.pos.x * 10, obj.pos.y * 10, obj.pos.z * 10)
      mesh.rotation.set(
        THREE.MathUtils.degToRad(obj.rot.x),
        THREE.MathUtils.degToRad(obj.rot.y),
        THREE.MathUtils.degToRad(obj.rot.z),
        "ZYX"
      )

      const mat = mesh.material as THREE.MeshStandardMaterial
      if (mat.vertexColors !== hasVertexColors) {
        mat.vertexColors = hasVertexColors
        mat.needsUpdate = true
      }

      const isSel = !obj.isGhostContext && selSet.has(obj.id)

      if (obj.isGhostContext) {
        mat.color.set("#64748B")
        mat.vertexColors = false
        mat.transparent = true
        mat.opacity = 0.22
        mat.depthWrite = false
        mesh.renderOrder = 1
      } else if (obj.isHole) {
        mat.color.set("#F87171")
        mat.transparent = true
        mat.opacity = 0.44
        mat.depthWrite = false
        mesh.renderOrder = 2
      } else if (mat instanceof THREE.MeshStandardMaterial) {
        applySceneObjectMeshAppearance(
          mat,
          mesh.geometry,
          obj,
          objectsToSync,
          selectedIds
        )
        mesh.renderOrder =
          resolveSceneObjectOpacity(objectsToSync, obj) < 0.99 ? 2 : 0
      }

      if (mat instanceof THREE.MeshStandardMaterial) {
        mat.emissive.set(
          obj.isHole
            ? isSel
              ? "#EF4444"
              : "#7F1D1D"
            : "#000000"
        )
        mat.emissiveIntensity = obj.isHole ? (isSel ? 0.16 : 0.12) : 0
      }

      let wireOverlay = mesh.getObjectByName("wireframe_overlay") as
        | THREE.LineSegments
        | undefined
      const topologyMode = showWireframe ? "tri" : showQuads ? "quad" : null
      if (topologyMode && obj.visible && !obj.isGhostContext) {
        if (!wireOverlay) {
          wireOverlay = new THREE.LineSegments(
            topologyMode === "tri"
              ? new THREE.WireframeGeometry(obj.geometry)
              : buildQuadWireframeGeometry(obj.geometry),
            new THREE.LineBasicMaterial({
              color: isSel ? 0x14b8a6 : 0x475569,
              transparent: true,
              opacity: isSel ? 0.85 : 0.55,
            })
          )
          wireOverlay.name = "wireframe_overlay"
          wireOverlay.renderOrder = 1
          wireOverlay.userData.topologyMode = topologyMode
          wireOverlay.userData.geometryVersion = obj.geometry.uuid
          mesh.add(wireOverlay)
        } else {
          if (wireOverlay.userData.topologyMode !== topologyMode || wireOverlay.userData.geometryVersion !== obj.geometry.uuid) {
            wireOverlay.geometry.dispose()
            wireOverlay.geometry =
              topologyMode === "tri"
                ? new THREE.WireframeGeometry(obj.geometry)
                : buildQuadWireframeGeometry(obj.geometry)
            wireOverlay.userData.topologyMode = topologyMode
            wireOverlay.userData.geometryVersion = obj.geometry.uuid
          }
          const wireMat = wireOverlay.material as THREE.LineBasicMaterial
          wireMat.color.setHex(isSel ? 0x14b8a6 : 0x475569)
          wireMat.opacity = isSel ? 0.85 : 0.55
        }
        wireOverlay.visible = true
      } else if (wireOverlay) {
        wireOverlay.visible = false
      }

      const transformSig = `${obj.pos.x}_${obj.pos.y}_${obj.pos.z}_${obj.rot.x}_${obj.rot.y}_${obj.rot.z}_${obj.scale.sx}_${obj.scale.sy}_${obj.scale.sz}`
      if (mesh.userData.lastTransformSig !== transformSig) {
        mesh.userData.lastTransformSig = transformSig
        mesh.updateMatrixWorld(true)
        const worldBox = new THREE.Box3().setFromObject(mesh)
        mesh.userData.isTouchingBed =
          !obj.isHole && !obj.isGhostContext && Math.abs(worldBox.min.z) <= 0.18
      }

      const isTouchingBed = Boolean(obj.visible && mesh.userData.isTouchingBed)
      let bedContact = mesh.getObjectByName("bed_contact") as THREE.Mesh | undefined
      if (isTouchingBed) {
        if (!bedContact) {
          bedContact = new THREE.Mesh(
            buildBottomContactGeometry(obj.geometry),
            new THREE.MeshBasicMaterial({
              color: new THREE.Color(themeColorsRef.current.accentBorder),
              transparent: true,
              opacity: 0.42,
              side: THREE.DoubleSide,
              polygonOffset: true,
              polygonOffsetFactor: -1,
              polygonOffsetUnits: -1,
            })
          )
          bedContact.name = "bed_contact"
          mesh.add(bedContact)
        }
        bedContact.visible = true
      } else if (bedContact) {
        bedContact.visible = false
      }

      let brackets = mesh.getObjectByName("sel_brackets") as
        | THREE.LineSegments
        | undefined
      if (isSel && obj.visible && toolMode !== "transform") {
        const bracketScaleKey = `${obj.geometry.uuid}_${mesh.scale.x}_${mesh.scale.y}_${mesh.scale.z}`
        if (!brackets || brackets.userData.scaleKey !== bracketScaleKey) {
          const bb = ensureBoundingBox(obj.geometry)!
          const bracketKey = [
            bb.min.x,
            bb.max.x,
            bb.min.y,
            bb.max.y,
            bb.min.z,
            bb.max.z,
            mesh.scale.x,
            mesh.scale.y,
            mesh.scale.z,
          ].join(":")
          let geometry = bracketGeometryCache.current.get(bracketKey)?.clone()
          if (!geometry) {
            geometry = buildCornerBracketsGeometry(
            bb.min.x,
            bb.max.x,
            bb.min.y,
            bb.max.y,
            bb.min.z,
            bb.max.z,
            mesh.scale.x,
            mesh.scale.y,
            mesh.scale.z
            )
            bracketGeometryCache.current.set(bracketKey, geometry.clone())
          }
          if (brackets) {
            brackets.geometry.dispose()
            brackets.geometry = geometry
          } else {
            brackets = new THREE.LineSegments(
              geometry,
              new THREE.LineBasicMaterial({
                color: 0xe2e8f0,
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
    }

    for (const obj of objectsToSync) {
      const node: THREE.Object3D | undefined = st.objectMap.get(obj.id)
      if (!node) continue
      const expectedParent: THREE.Object3D =
        (obj.parentId && st.objectMap.get(obj.parentId)) || st.scene
      if (node.parent !== expectedParent) {
        expectedParent.add(node)
      }
    }

    for (const obj of objectsToSync) {
      if (!obj.isAssembly) continue
      const groupNode = st.objectMap.get(obj.id) as THREE.Group | undefined
      if (!groupNode) continue
      const isAncestorOfCurrent =
        currentFolderId !== null &&
        (obj.id === currentFolderId ||
          isDescendantOfFolder(objectsToSync, currentFolderId, obj.id))
      const hasVisibleChild = objectsToSync.some(
        (child) =>
          child.parentId === obj.id &&
          !child.isGhostContext &&
          child.visible
      )

      if (obj.visible && !isAncestorOfCurrent && hasVisibleChild) {
        refreshAssemblyAppearanceInScene(obj.id, objectsToSync, {
          meshMap: st.meshMap,
          objectMap: st.objectMap,
          csgPreviewMap: st.csgPreviewMap,
          assemblyCsgCacheRef,
          selectedIds,
          onRequestAssemblyCsg: (groupId, options) =>
            onRequestAssemblyCsg(groupId, options),
        })
      } else {
        const entry = st.csgPreviewMap.get(obj.id)
        if (entry) entry.mesh.visible = false
      }
    }

    reconcileNestedAssemblyPreviews(
      objectsToSync,
      st.meshMap,
      st.csgPreviewMap
    )

    st.scene.updateMatrixWorld(true)

    for (const obj of objectsToSync) {
      if (!obj.isAssembly) continue
      const groupNode = st.objectMap.get(obj.id) as THREE.Group | undefined
      if (!groupNode) continue
      let brackets = groupNode.children.find(
        (c) => c.name === "sel_brackets"
      ) as THREE.LineSegments | undefined
      const showGroupBrackets =
        !obj.isGhostContext &&
        selSet.has(obj.id) &&
        obj.visible &&
        toolMode !== "transform"
      if (showGroupBrackets) {
        const invGroup = groupNode.matrixWorld.clone().invert()
        const localBox = new THREE.Box3()
        const tmpPt = new THREE.Vector3()
        const csgPreview = st.csgPreviewMap.get(obj.id)?.mesh
        if (csgPreview?.visible) {
          const bb = ensureBoundingBox(csgPreview.geometry)
          if (bb && !bb.isEmpty()) localBox.copy(bb)
        } else {
          for (const did of descendantMeshIds(objectsToSync, obj.id)) {
            const dm = st.meshMap.get(did)
            const dObj = objectsToSync.find((item) => item.id === did)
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
          const bracketKey = [
            localBox.min.x,
            localBox.max.x,
            localBox.min.y,
            localBox.max.y,
            localBox.min.z,
            localBox.max.z,
            groupNode.scale.x,
            groupNode.scale.y,
            groupNode.scale.z,
          ].join(":")
          if (brackets && brackets.userData.bracketKey !== bracketKey) {
            groupNode.remove(brackets)
            const oldGeometry = brackets.geometry
            oldGeometry.dispose()
            for (const [key, geometry] of bracketGeometryCache.current.entries()) {
              if (geometry === oldGeometry) bracketGeometryCache.current.delete(key)
            }
            brackets = undefined
          }
          if (!brackets) {
            let bracketGeometry = bracketGeometryCache.current.get(bracketKey)
            if (!bracketGeometry) {
              bracketGeometry = buildCornerBracketsGeometry(
                localBox.min.x,
                localBox.max.x,
                localBox.min.y,
                localBox.max.y,
                localBox.min.z,
                localBox.max.z,
                groupNode.scale.x,
                groupNode.scale.y,
                groupNode.scale.z
              )
              bracketGeometryCache.current.set(bracketKey, bracketGeometry)
            }
            brackets = new THREE.LineSegments(
              bracketGeometry,
              new THREE.LineBasicMaterial({
                color: 0xe2e8f0,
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

    const activeSelected = objectsToSync.filter(
      (o) => selSet.has(o.id) && o.visible && !o.isGhostContext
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
  }, [
    sceneStructureRevision,
    objectsRef,
    selectedIds,
    currentFolderId,
    showWireframe,
    showQuads,
    toolMode,
    assemblyCsgVersion,
    onRequestAssemblyCsg,
    requestViewportRender,
  ])

  const selectionKey = selectedIds.join("\0")
  React.useEffect(() => {
    const st = sceneRef.current
    if (!st?.renderer) return
    st.renderer.localClippingEnabled = true

    const clipActive =
      clippingPreview.enabled &&
      toolMode === "hollow" &&
      selectedIds.length > 0

    if (!clipHelpersRef.current) {
      const group = new THREE.Group()
      group.name = "clip_preview_helpers"
      st.scene.add(group)
      clipHelpersRef.current = group
    }
    const helperGroup = clipHelpersRef.current

    const clearPlaneHelpers = () => {
      for (const child of [...helperGroup.children]) {
        if (child instanceof THREE.PlaneHelper) {
          helperGroup.remove(child)
          child.dispose()
        }
      }
    }

    if (!clipActive) {
      clearClippingOnMeshes(st.meshMap)
      clearPlaneHelpers()
      helperGroup.visible = false
      return
    }

    helperGroup.visible = false
    const targetSet = new Set(selectedIds)

    for (const mesh of st.meshMap.values()) {
      const objId = mesh.userData.objId as string | undefined
      if (!objId || !targetSet.has(objId)) {
        applyLiveClipPreview(mesh, null)
        continue
      }

      mesh.updateMatrixWorld(true)
      const meshBox = new THREE.Box3().setFromObject(mesh)

      const meshPlanes = activeClipPlanesForBox(
        meshBox,
        clippingPreview,
        clipMeshPlaneScratchRef.current
      )
      const planes =
        meshPlanes.length > 0
          ? meshPlanes.map((entry) => entry.plane.clone())
          : null
      applyLiveClipPreview(mesh, planes)
    }

    clearPlaneHelpers()
    requestViewportRender()
  }, [
    clippingPreview,
    selectedIds,
    objects,
    toolMode,
    sceneRef,
    requestViewportRender,
  ])

  React.useEffect(() => {
    cornerUiRef.current.pinnedId = null
    cornerUiRef.current.hoverId = null
    cornerUiRef.current.editing = null
    cornerUiRef.current.proportionalPin = false
    cornerUiRef.current.proportionalEdit = false
    cornerUiRef.current.proportionalDrag = false
    cornerUiRef.current.snapshot = null
    cornerUiRef.current.draggingMoveAxis = false
    cornerUiRef.current.draggingScaleGizmo = false
    cornerUiRef.current.draggingRigScale = false
    cornerUiRef.current.moveAxisSession = null
    cornerUiRef.current.scaleGizmoSession = null
    cornerUiRef.current.rotateAxisSession = null
    cornerUiRef.current.labelScreenAnchor = null
    calloutGeomRef.current = null
    setCornerCallout(null)
    setDimDraft((draft) => (Object.keys(draft).length ? {} : draft))
  }, [selectionKey, toolMode])

  React.useEffect(() => {
    if (!cornerCallout) return
    setDimDraft((draft) => {
      const editing = cornerUiRef.current.editing
      let changed = false
      const next = { ...draft }
      for (const edge of cornerCallout.edges) {
        if (edge.axis === editing) continue
        const shown = next[edge.axis]
        if (shown === undefined) continue
        const n = parseFloat(shown)
        if (!Number.isFinite(n)) continue
        if (Math.abs(edge.length - n) <= Math.max(0.02, Math.abs(n) * 0.002)) {
          delete next[edge.axis]
          changed = true
        }
      }
      return changed ? next : draft
    })
  }, [cornerCallout])

  React.useEffect(() => {
    publishCalloutRef.current?.()
  }, [lengthUnit, scaleUnit])

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === "INPUT" || tag === "TEXTAREA") return
      if (!cornerUiRef.current.pinnedId) return
      cornerUiRef.current.pinnedId = null
      cornerUiRef.current.editing = null
      cornerUiRef.current.proportionalPin = false
      cornerUiRef.current.proportionalEdit = false
      cornerUiRef.current.proportionalDrag = false
      cornerUiRef.current.snapshot = null
      cornerUiRef.current.labelScreenAnchor = null
      if (!cornerUiRef.current.hoverId) {
        calloutGeomRef.current = null
        setCornerCallout(null)
      }
      setDimDraft((draft) => (Object.keys(draft).length ? {} : draft))
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const applyMoveAxisDimension = (raw: string, recordHistory = true) => {
    const sess = cornerUiRef.current.moveAxisSession
    if (!sess) return
    const nextDisplay = parseFloat(raw.replace(/,/g, ".").trim())
    if (!Number.isFinite(nextDisplay)) return
    const rawOffsetCm = lengthFromDisplay(nextDisplay, lengthUnit)
    const snapSettings = snapSettingsRef.current
    const offsetCm = rawOffsetCm
    const moveAxis = sess.moveAxis
    const idSet = new Set(sess.ids)
    commitRef.current(
      (prev) =>
        prev.map((o) => {
          if (!idSet.has(o.id)) return o
          const st = sess.startTransforms[o.id]
          if (!st) return o
          if (!st.parentId) {
            const sw = new THREE.Vector3(st.pos.x * 10, st.pos.y * 10, st.pos.z * 10)
            const nextWorld = sw
              .clone()
              .add(moveAxis.clone().multiplyScalar(offsetCm * 10))
            const pos = {
              x: nextWorld.x / 10,
              y: nextWorld.y / 10,
              z: nextWorld.z / 10,
            }
            return {
              ...o,
              pos: snapSettings.enabled
                ? {
                    x: snapCm(pos.x, snapSettings.stepCm),
                    y: snapCm(pos.y, snapSettings.stepCm),
                    z: snapCm(pos.z, snapSettings.stepCm),
                  }
                : pos,
            }
          }
          const nextWorld = new THREE.Matrix4()
            .makeTranslation(
              moveAxis.x * offsetCm * 10,
              moveAxis.y * offsetCm * 10,
              moveAxis.z * offsetCm * 10
            )
            .multiply(st.worldMatrix)
          const nextLocal = new THREE.Matrix4().multiplyMatrices(
            st.parentWorldInv,
            nextWorld
          )
          return snapObjectPosition(
            applyLocalMatrix(o, nextLocal),
            snapSettings.enabled,
            snapSettings.stepCm
          )
        }),
      recordHistory
    )
  }

  const applyScaleGizmoDimension = (raw: string, recordHistory = true) => {
    const sess = cornerUiRef.current.scaleGizmoSession
    const api = sceneRef.current as
      | (SceneControllerHandle & { transformRig: TransformBoxRig })
      | null
    const rig = api?.transformRig
    if (!sess || !rig || !api?.selectedIds.length) return
    const pin = SCALE_GIZMO_TO_PIN[sess.handleId]
    if (!pin) return
    const axis = SCALE_PIN_TO_AXIS[pin]
    const nextDisplay = parseFloat(raw.replace(/,/g, ".").trim())
    if (!Number.isFinite(nextDisplay) || nextDisplay <= 0) return
    const rawCm = lengthFromDisplay(nextDisplay, scaleLengthUnit)
    const snapSettings = snapSettingsRef.current
    const nextCm = snapSettings.enabled
      ? snapPositiveCm(rawCm, snapSettings.stepCm)
      : rawCm
    const frame = rig.getFrame()
    const half = { x: frame.hx, y: frame.hy, z: frame.hz }
    const prevCm = (half[axis] * 2) / 10
    if (!(prevCm > 0)) return
    if (Math.abs(nextCm - prevCm) < 1e-4) return
    const scaled = dimensionEditScale(
      "face",
      sess.sign,
      half,
      axis,
      prevCm,
      nextCm,
      false,
      sess.symmetric
    )
    if (!scaled) return
    const { fx, fy, fz, anchor } = scaled
    if (
      Math.abs(fx - 1) < 1e-6 &&
      Math.abs(fy - 1) < 1e-6 &&
      Math.abs(fz - 1) < 1e-6
    ) {
      return
    }
    const quat = frame.quaternion
    const anchorWorld = anchor.clone().applyQuaternion(quat).add(frame.center)
    const objs = sceneRef.current?.latestObjects || []
    const ids = new Set(sess.ids)
    commitRef.current(
      (prev) =>
        prev.map((obj) =>
          ids.has(obj.id)
            ? scaleObjectAboutAnchor(
                obj,
                fx,
                fy,
                fz,
                anchorWorld,
                quat,
                obj.parentId
                  ? {
                      worldMatrix: worldMatrixOf(objs, obj),
                      parentWorldInv: parentWorldMatrix(objs, obj.parentId).invert(),
                    }
                  : undefined
              )
            : obj
        ),
      recordHistory
    )
  }

  const applyRotateAxisDimension = (raw: string, recordHistory = true) => {
    const sess = cornerUiRef.current.rotateAxisSession
    if (!sess) return
    const nextDisplay = parseFloat(raw.replace(/,/g, ".").trim())
    if (!Number.isFinite(nextDisplay)) return
    const axis =
      sess.gizmoAxis === "rx" ? "x" : sess.gizmoAxis === "ry" ? "y" : "z"
    const primary = sess.ids[sess.ids.length - 1]
    const startRotation = wrapRotationDegrees(
      sess.startTransforms[primary]?.rot[axis] ?? 0
    )
    const targetRotation = wrapRotationDegrees(nextDisplay)
    const deltaDeg = targetRotation - startRotation
    const idSet = new Set(sess.ids)
    const pivotWorld = sess.pivotWorld
    const rotAxis = sess.rotBasis.axis
    commitRef.current(
      (prev) =>
        prev.map((o) => {
          if (!idSet.has(o.id)) return o
          const st = sess.startTransforms[o.id]
          if (!st) return o
          return applyRotationAxisDeltaToObject(
            o,
            st,
            deltaDeg,
            axis,
            rotAxis,
            pivotWorld,
            false
          )
        }),
      recordHistory
    )
  }

  const transformLabelKeyboardTarget = (): {
    kind: "move" | "rotate" | "scaleGizmo" | "rigScale"
    axis: DimAxis
    pinId: string
  } | null => {
    const ui = cornerUiRef.current
    if (isMovePin(ui.pinnedId) && ui.moveAxisSession) {
      return {
        kind: "move",
        axis: MOVE_PIN_TO_AXIS[ui.pinnedId],
        pinId: ui.pinnedId,
      }
    }
    if (isRotatePin(ui.pinnedId) && ui.rotateAxisSession) {
      return {
        kind: "rotate",
        axis: ROTATE_PIN_TO_AXIS[ui.pinnedId],
        pinId: ui.pinnedId,
      }
    }
    if (isScaleGizmoPin(ui.pinnedId) && ui.scaleGizmoSession) {
      return {
        kind: "scaleGizmo",
        axis: SCALE_PIN_TO_AXIS[ui.pinnedId],
        pinId: ui.pinnedId,
      }
    }
    if (
      ui.pinnedId &&
      dimensionHandleActive(ui.pinnedId) &&
      !isMovePin(ui.pinnedId) &&
      !isScaleGizmoPin(ui.pinnedId)
    ) {
      const drag = activeDragRef.current?.scaleDrag
      let axis: DimAxis | null = ui.editing
      if (!axis && drag) {
        if (drag.handleId.startsWith("side-x")) axis = "x"
        else if (drag.handleId.startsWith("side-y")) axis = "y"
        else if (drag.handleId.startsWith("height-z")) axis = "z"
        else if (Math.abs(drag.sign.x) > 0 && Math.abs(drag.sign.y) === 0)
          axis = "x"
        else if (Math.abs(drag.sign.y) > 0 && Math.abs(drag.sign.x) === 0)
          axis = "y"
        else if (Math.abs(drag.sign.z) > 0) axis = "z"
      }
      if (axis) {
        return { kind: "rigScale", axis, pinId: ui.pinnedId }
      }
    }
    return null
  }

  const applyCornerDimension = (
    handleId: string,
    axis: DimAxis,
    raw: string,
    uniform: boolean,
    symmetric: boolean
  ) => {
    if (isMovePin(handleId)) {
      applyMoveAxisDimension(raw)
      return
    }
    if (isRotatePin(handleId)) {
      applyRotateAxisDimension(raw)
      return
    }
    if (isScaleGizmoPin(handleId)) {
      applyScaleGizmoDimension(raw)
      return
    }
    const api = sceneRef.current as
      | (SceneControllerHandle & { transformRig: TransformBoxRig })
      | null
    const rig = api?.transformRig
    if (!rig || api.selectedIds.length === 0) return
    const height = handleId.startsWith("height-z") ? rig.getHeightCallout(handleId) : null
    const planar =
      handleId.startsWith("side-x") || handleId.startsWith("side-y")
        ? rig.getPlanarFaceCallout(handleId)
        : null
    const corner = height || planar ? null : rig.getCornerCallout(handleId)
    const sign = height?.sign ?? planar?.sign ?? corner?.sign
    const edge =
      height?.edge ??
      planar?.edge ??
      corner?.edges.find((item) => item.axis === axis)
    if (!sign || !edge || edge.length < 1e-6) return
    const nextDisplay = parseFloat(raw.replace(",", "."))
    if (!Number.isFinite(nextDisplay) || nextDisplay <= 0) return
    const ui = cornerUiRef.current
    const isProportional =
      uniform || ui.proportionalPin || ui.proportionalEdit || ui.proportionalDrag
    /** Snapshot and rig edges are in centimetres; inputs use {@link lengthUnit}. */
    const lengths: Partial<Record<DimAxis, number>> = {
      ...(ui.snapshot?.id === handleId ? ui.snapshot.length : {}),
    }
    if (corner) {
      for (const item of corner.edges) lengths[item.axis] = lengths[item.axis] ?? item.length
    } else if (height) {
      lengths.z = lengths.z ?? height.edge.length
    } else if (planar) {
      lengths[planar.edge.axis] = lengths[planar.edge.axis] ?? planar.edge.length
    }
    const prevCm = lengths[axis] ?? edge.length
    const rawCm = lengthFromDisplay(nextDisplay, lengthUnit)
    const snapSettings = snapSettingsRef.current
    const nextCm = snapSettings.enabled
      ? snapPositiveCm(rawCm, snapSettings.stepCm)
      : rawCm
    if (!(prevCm > 0)) return
    if (Math.abs(nextCm - prevCm) < 1e-4) return
    const frame = rig.getFrame()
    const half = { x: frame.hx, y: frame.hy, z: frame.hz }
    const kind = height || planar ? "face" : "corner"
    const scaled = dimensionEditScale(
      kind,
      sign,
      half,
      axis,
      prevCm,
      nextCm,
      isProportional,
      symmetric
    )
    if (!scaled) return
    const { fx, fy, fz, anchor, factor } = scaled
    if (
      Math.abs(fx - 1) < 1e-6 &&
      Math.abs(fy - 1) < 1e-6 &&
      Math.abs(fz - 1) < 1e-6
    ) {
      return
    }
    if (isProportional) {
      setDimDraft((draft) => {
        const next = { ...draft }
        delete next[axis]
        for (const key of ["x", "y", "z"] as const) {
          if (key === axis) continue
          const prev = lengths[key]
          if (prev && prev > 0)
            next[key] = fmtTransform(lengthToDisplay(prev * factor, lengthUnit))
        }
        return next
      })
    }
    const quat = frame.quaternion
    const anchorWorld = anchor.clone().applyQuaternion(quat).add(frame.center)
    const objs = sceneRef.current?.latestObjects || []
    const ids = new Set(api.selectedIds)
    commitRef.current((prev) =>
      prev.map((obj) =>
        ids.has(obj.id)
          ? scaleObjectAboutAnchor(
              obj,
              fx,
              fy,
              fz,
              anchorWorld,
              quat,
              obj.parentId
                ? {
                    worldMatrix: worldMatrixOf(objs, obj),
                    parentWorldInv: parentWorldMatrix(objs, obj.parentId).invert(),
                  }
                : undefined
            )
          : obj
      )
    )
  }

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const targetInfo = transformLabelKeyboardTarget()
      if (!targetInfo) return
      const { axis, pinId, kind } = targetInfo
      const labelInput = transformLabelInputRef.current
      const cornerInput = cornerDimInputRefs.current[axis]
      const activeInputs = [labelInput, cornerInput].filter(Boolean) as HTMLInputElement[]
      const target = e.target as HTMLElement | null
      if (activeInputs.some((el) => document.activeElement === el)) return
      if (
        target &&
        (target.tagName === "TEXTAREA" ||
          (target.tagName === "INPUT" &&
            !activeInputs.some((el) => el === target)))
      ) {
        return
      }
      const draftVal = dimDraftRef.current[axis]
      const commitLabel = () => {
        const raw = draftVal ?? labelInput?.value
        if (raw === undefined || raw === "") return
        if (kind === "move") applyMoveAxisDimension(raw, true)
        else if (kind === "rotate") applyRotateAxisDimension(raw, true)
        else if (kind === "scaleGizmo") applyScaleGizmoDimension(raw, true)
        else if (cornerCalloutIdRef.current) {
          applyCornerDimension(
            cornerCalloutIdRef.current,
            axis,
            raw,
            false,
            false
          )
        }
        cornerUiRef.current.editing = null
        clearAxisDraft(axis)
      }
      if (e.key === "Enter") {
        e.preventDefault()
        commitLabel()
        return
      }
      if (e.key === "Escape") {
        cornerUiRef.current.editing = null
        clearAxisDraft(axis)
        return
      }
      if (
        e.key === "Backspace" &&
        (draftVal !== undefined || cornerUiRef.current.editing === axis)
      ) {
        e.preventDefault()
        cornerUiRef.current.pinnedId = pinId
        cornerUiRef.current.editing = axis
        const next = (draftVal ?? "").slice(0, -1)
        setDimDraft((draft) => ({ ...draft, [axis]: next }))
        return
      }
      if (e.key.length === 1 && /[0-9.,\-]/.test(e.key) && !e.ctrlKey && !e.metaKey) {
        e.preventDefault()
        cornerUiRef.current.pinnedId = pinId
        cornerUiRef.current.editing = axis
        const fresh = draftVal === undefined
        const cur = fresh ? "" : draftVal!
        const next = fresh ? e.key : cur + e.key
        setDimDraft((draft) => ({ ...draft, [axis]: next }))
        ;(labelInput ?? cornerInput)?.focus()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [lengthUnit])

  const labelCallout =
    cornerCallout?.labelOnly &&
    cornerCallout.labelAxis &&
    (isMovePin(cornerCallout.id) ||
      isRotatePin(cornerCallout.id) ||
      isScaleGizmoPin(cornerCallout.id))
      ? cornerCallout
      : null

  void vectorOverlayRevision
  const vectorCanvasRect = mountRef.current?.getBoundingClientRect() ?? null
  const vectorOverlayPoints = editingVectorId && vectorCanvasRect
    ? vectorDraftPoints.map((point) => {
        const screenPoint = sceneRef.current?.vectorPointToScreen(point)
        if (!screenPoint) return null
        const handlePosition = (handle?: { x: number; y: number; z: number }) => {
          if (!handle) return null
          const screen = sceneRef.current?.vectorPointToScreen(handle)
          return screen
            ? {
                x: screen.x - vectorCanvasRect.left,
                y: screen.y - vectorCanvasRect.top,
              }
            : null
        }
        return {
          point,
          x: screenPoint.x - vectorCanvasRect.left,
          y: screenPoint.y - vectorCanvasRect.top,
          inHandle: handlePosition(point.inHandle),
          outHandle: handlePosition(point.outHandle),
        }
      }).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    : []
  const vectorOverlayPath = (() => {
    if (!vectorOverlayPoints.length) return ""
    let path = `M ${vectorOverlayPoints[0].x} ${vectorOverlayPoints[0].y}`
    const segmentCount = vectorDraftClosed
      ? vectorOverlayPoints.length
      : vectorOverlayPoints.length - 1
    for (let index = 0; index < segmentCount; index++) {
      const from = vectorOverlayPoints[index]
      const to = vectorOverlayPoints[(index + 1) % vectorOverlayPoints.length]
      path += from.outHandle && to.inHandle
        ? ` C ${from.outHandle.x} ${from.outHandle.y} ${to.inHandle.x} ${to.inHandle.y} ${to.x} ${to.y}`
        : ` L ${to.x} ${to.y}`
    }
    return path + (vectorDraftClosed ? " Z" : "")
  })()

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <div ref={mountRef} style={{ width: "100%", height: "100%" }} />
      {editingVectorId && vectorCanvasRect && (
        <svg
          aria-label="Vector drawing plane"
          width="100%"
          height="100%"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 8,
            touchAction: "none",
            cursor: "crosshair",
            overflow: "visible",
          }}
          onWheel={(event) => {
            event.preventDefault()
            event.stopPropagation()
            const isTouchpad =
              event.ctrlKey ||
              (event.deltaMode === 0 &&
                Math.abs(event.deltaY) > 0 &&
                Math.abs(event.deltaY) < 45)
            const normalizedDelta = Math.abs(event.deltaY) /
              (100 * viewportRendererPixelRatio())
            const orbitScale = Math.pow(
              0.95,
              normalizedDelta * (isTouchpad ? 5 : 1)
            )
            const zoomFactor = event.deltaY > 0
              ? 1 / orbitScale
              : orbitScale
            sceneRef.current?.setCameraZoom(
              zoomFactor
            )
          }}
          onPointerDown={(event) => {
            if (event.button === 1) {
              vectorCameraPanRef.current = {
                pointerId: event.pointerId,
                x: event.clientX,
                y: event.clientY,
              }
              event.currentTarget.setPointerCapture(event.pointerId)
              event.stopPropagation()
              return
            }
            if (event.button !== 0) return
            const point = sceneRef.current?.vectorPointAt(event.clientX, event.clientY)
            if (!point) return
            const snapped = snapEnabled
              ? {
                  ...point,
                  x: snapToStep(point.x, snapStepMm),
                  y: snapToStep(point.y, snapStepMm),
                }
              : point
            const newIndex = vectorDraftPoints.length
            onVectorPenPoint(snapped, false)
            setPlacingVectorPoint(newIndex)
            vectorPlacingStartRef.current = { x: event.clientX, y: event.clientY }
            event.currentTarget.setPointerCapture(event.pointerId)
            event.stopPropagation()
          }}
          onPointerMove={(event) => {
            if (vectorCameraPanRef.current?.pointerId === event.pointerId) {
              const start = vectorCameraPanRef.current
              sceneRef.current?.panCamera(
                event.clientX - start.x,
                event.clientY - start.y
              )
              vectorCameraPanRef.current = {
                pointerId: event.pointerId,
                x: event.clientX,
                y: event.clientY,
              }
              event.stopPropagation()
              return
            }
            const point = sceneRef.current?.vectorPointAt(event.clientX, event.clientY)
            if (!point) return
            const target = vectorPointerTargetRef.current
            if (target) {
              if (target.kind === "point") {
                const current = vectorDraftPoints[target.index]
                if (!current) return
                const dx = point.x - current.x
                const dy = point.y - current.y
                onVectorPointMove(target.index, {
                  ...point,
                  inHandle: current.inHandle
                    ? { x: current.inHandle.x + dx, y: current.inHandle.y + dy, z: 0 }
                    : undefined,
                  outHandle: current.outHandle
                    ? { x: current.outHandle.x + dx, y: current.outHandle.y + dy, z: 0 }
                    : undefined,
                })
              } else {
                onVectorHandleMove(target.index, target.kind, point)
              }
              event.stopPropagation()
              return
            }
            if (placingVectorPoint !== null && vectorPlacingStartRef.current) {
              const moved = Math.hypot(
                event.clientX - vectorPlacingStartRef.current.x,
                event.clientY - vectorPlacingStartRef.current.y
              )
              if (moved > 3) {
                const node = vectorDraftPoints[placingVectorPoint]
                if (node) {
                  onVectorHandleMove(placingVectorPoint, "outHandle", point)
                  onVectorHandleMove(placingVectorPoint, "inHandle", {
                    x: node.x * 2 - point.x,
                    y: node.y * 2 - point.y,
                    z: 0,
                  })
                }
              }
              event.stopPropagation()
            }
          }}
          onPointerUp={(event) => {
            if (vectorCameraPanRef.current?.pointerId === event.pointerId) {
              vectorCameraPanRef.current = null
            }
            setPlacingVectorPoint(null)
            vectorPlacingStartRef.current = null
            vectorPointerTargetRef.current = null
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId)
            }
          }}
        >
          <defs>
            <filter id="vector-path-glow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {vectorOverlayPath && (
            <path
              d={vectorOverlayPath}
              fill="none"
              stroke="#F8FAFC"
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              pointerEvents="none"
              filter="url(#vector-path-glow)"
            />
          )}
          {vectorOverlayPoints.flatMap((entry, index) => {
            const controls: React.ReactNode[] = []
            for (const kind of ["inHandle", "outHandle"] as const) {
              const handle = entry[kind]
              if (!handle) continue
              controls.push(
                <line
                  key={`${kind}-line-${index}`}
                  x1={entry.x}
                  y1={entry.y}
                  x2={handle.x}
                  y2={handle.y}
                  stroke={accentBorder}
                  strokeWidth={1.5}
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />,
                <circle
                  key={`${kind}-${index}`}
                  cx={handle.x}
                  cy={handle.y}
                  r={4.5}
                  fill="#071017"
                  stroke={accentBorder}
                  strokeWidth={2}
                  vectorEffect="non-scaling-stroke"
                  onPointerDown={(event) => {
                    event.stopPropagation()
                    vectorPointerTargetRef.current = { index, kind }
                    event.currentTarget.setPointerCapture(event.pointerId)
                  }}
                />
              )
            }
            return controls
          })}
          {vectorOverlayPoints.map((entry, index) => (
            <circle
              key={`point-${index}`}
              cx={entry.x}
              cy={entry.y}
              r={index === 0 ? 7 : 6}
              fill={index === 0 ? accentBorder : "#FFFFFF"}
              stroke="#071017"
              strokeWidth={2.5}
              vectorEffect="non-scaling-stroke"
              onPointerDown={(event) => {
                event.stopPropagation()
                if (index === 0 && vectorDraftPoints.length >= 3 && !vectorDraftClosed) {
                  onVectorPenPoint(entry.point, true)
                  return
                }
                vectorPointerTargetRef.current = { index, kind: "point" }
                event.currentTarget.setPointerCapture(event.pointerId)
              }}
            />
          ))}
        </svg>
      )}
      {plateNameEditPosition && (
        <input
          ref={plateNameInputRef}
          autoFocus
          aria-label="Plate name"
          value={plateNameDraft}
          onChange={(event) => setPlateNameDraft(event.target.value)}
          onBlur={() => {
            if (!cancelPlateNameEditRef.current) {
              const name = plateNameDraft.trim()
              if (name) onRenamePlate(name)
            }
            cancelPlateNameEditRef.current = false
            const plateObj = (sceneRef.current as any)?.plateObj
            if (plateObj?.nameLabel) plateObj.nameLabel.visible = true
            setPlateNameEditPosition(null)
          }}
          onKeyDown={(event) => {
            event.stopPropagation()
            if (event.key === "Enter") {
              event.preventDefault()
              plateNameInputRef.current?.blur()
            } else if (event.key === "Escape") {
              cancelPlateNameEditRef.current = true
              plateNameInputRef.current?.blur()
            }
          }}
          style={{
            position: "fixed",
            left: plateNameEditPosition.x,
            top: plateNameEditPosition.y,
            transform: "translate(-50%, -50%)",
            width: 154,
            height: 24,
            boxSizing: "border-box",
            padding: "0 6px",
            border: `1px solid ${accentBorder}`,
            borderRadius: 3,
            background: "#1A2028",
            color: "#F8FAFC",
            fontSize: 13,
            outline: "none",
            zIndex: 50,
          }}
        />
      )}
      {labelCallout ? (
        <TransformAxisValueLabel
          inputRef={transformLabelInputRef}
          callout={labelCallout}
          lengthUnit={
            isScaleGizmoPin(labelCallout.id) ? scaleLengthUnit : lengthUnit
          }
          mode={
            isMovePin(labelCallout.id)
              ? "offset"
              : isRotatePin(labelCallout.id)
                ? "rotation"
                : "size"
          }
          draft={
            labelCallout.labelAxis
              ? dimDraft[labelCallout.labelAxis]
              : undefined
          }
          onDraft={(value) =>
            setDimDraft((draft) => ({
              ...draft,
              [labelCallout.labelAxis!]: value,
            }))
          }
          onFocus={() => {
            const axis = labelCallout.labelAxis!
            cornerUiRef.current.editing = axis
            cornerUiRef.current.pinnedId = labelCallout.id
          }}
          onCommit={(raw) => {
            const axis = labelCallout.labelAxis!
            applyCornerDimension(labelCallout.id, axis, raw, false, false)
            cornerUiRef.current.editing = null
            clearAxisDraft(axis)
          }}
          onCancel={() => {
            const axis = labelCallout.labelAxis!
            cornerUiRef.current.editing = null
            clearAxisDraft(axis)
          }}
        />
      ) : (
        cornerCallout &&
        !cornerCallout.labelOnly && (
          <CornerDimensionCallout
            callout={cornerCallout}
            lengthUnit={lengthUnit}
            drafts={dimDraft}
            inputRefs={cornerDimInputRefs}
            onStartDragOffset={(axis, startEvt) => {
              const edge = cornerCallout.edges.find((item) => item.axis === axis)
              if (!edge) return
              let dx = edge.x1 - edge.ex1
              let dy = edge.y1 - edge.ey1
              let len = Math.hypot(dx, dy)
              if (len <= 1e-3) {
                const ldx = edge.x2 - edge.x1
                const ldy = edge.y2 - edge.y1
                dx = -ldy
                dy = ldx
                len = Math.hypot(dx, dy)
              }
              if (len <= 1e-3) return
              const nx = dx / len
              const ny = dy / len
              const startOffset = dimOffsetPxRef.current[axis] ?? 0
              const startX = startEvt.clientX
              const startY = startEvt.clientY
              cornerDimInputRefs.current[axis]?.blur()
              const onMove = (ev: PointerEvent) => {
                dimOffsetPxRef.current[axis] =
                  startOffset + (ev.clientX - startX) * nx + (ev.clientY - startY) * ny
                publishCalloutRef.current?.()
              }
              const onUp = () => {
                window.removeEventListener("pointermove", onMove, true)
                window.removeEventListener("pointerup", onUp, true)
                window.removeEventListener("pointercancel", onUp, true)
              }
              window.addEventListener("pointermove", onMove, true)
              window.addEventListener("pointerup", onUp, true)
              window.addEventListener("pointercancel", onUp, true)
            }}
            onDraft={(axis, value) =>
              setDimDraft((draft) => ({ ...draft, [axis]: value }))
            }
            onFocusAxis={(axis, handleId) => {
              cornerUiRef.current.editing = axis
              cornerUiRef.current.pinnedId = handleId
              cornerUiRef.current.proportionalEdit = false
              if (cornerCallout && cornerCallout.id === handleId) {
                const length: Partial<Record<DimAxis, number>> = {}
                for (const edge of cornerCallout.edges) {
                  length[edge.axis] = lengthFromDisplay(edge.length, lengthUnit)
                }
                cornerUiRef.current.snapshot = { id: handleId, length }
              }
            }}
            onCommit={applyCornerDimension}
            onShiftProportional={() => {
              cornerUiRef.current.proportionalEdit = true
            }}
            onCancel={(axis) => {
              cornerUiRef.current.editing = null
              cornerUiRef.current.proportionalEdit = false
              clearAxisDraft(axis)
            }}
          />
        )
      )}
      <MeasureOverlayHost
        updaterRef={measureOverlayUpdaterRef}
        lengthUnit={lengthUnit}
        flashingMeasure={flashingMeasure}
        onScaleSavedMeasurement={(id, factor) => {
          onScaleMeasurement?.(id, factor)
        }}
        onStartDragSavedMeasurementOffset={(id, startEvt) => {
          const item = measurements.find((m) => m.id === id)
          const mc = sceneRef.current
          const cam = measureCameraRef.current?.getCamera()
          const dom = mc?.renderer?.domElement
          if (!item || !cam || !dom) return
          const a = new THREE.Vector3(...item.pointA)
          const b = new THREE.Vector3(...item.pointB)
          const dir = new THREE.Vector3().subVectors(b, a)
          if (dir.lengthSq() < 1e-8) return
          dir.normalize()
          const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
          const axisVec: Record<"x" | "y" | "z", THREE.Vector3> = {
            x: new THREE.Vector3(1, 0, 0),
            y: new THREE.Vector3(0, 1, 0),
            z: new THREE.Vector3(0, 0, 1),
          }
          const deltas = {
            x: Math.abs(b.x - a.x),
            y: Math.abs(b.y - a.y),
            z: Math.abs(b.z - a.z),
          }
          const activeAxes = (["x", "y", "z"] as const).filter((k) => deltas[k] > 0.05)
          const startOffset = new THREE.Vector3(...item.offset)
          const startX = startEvt.clientX
          const startY = startEvt.clientY
          const rect = dom.getBoundingClientRect()
          const midNdc = mid.clone().project(cam)
          const midScreenX = ((midNdc.x + 1) * 0.5) * rect.width
          const midScreenY = ((-midNdc.y + 1) * 0.5) * rect.height
          let fixedDir: THREE.Vector3 | null =
            startOffset.lengthSq() > 1e-6 ? startOffset.clone().normalize() : null
          let fixedAxis: "x" | "y" | "z" | null = item.axis ?? null
          if (!fixedDir) {
            const cursorVecX = startX - rect.left - midScreenX
            const cursorVecY = startY - rect.top - midScreenY
            const cursorLen = Math.hypot(cursorVecX, cursorVecY)
            const screenAlignFor = (v: THREE.Vector3) => {
              if (cursorLen <= 1e-3) return 0
              const tipNdc = mid.clone().add(v).project(cam)
              const sx = ((tipNdc.x + 1) * 0.5) * rect.width - midScreenX
              const sy = ((-tipNdc.y + 1) * 0.5) * rect.height - midScreenY
              const sLen = Math.hypot(sx, sy)
              return sLen > 1e-3 ? Math.abs((cursorVecX * sx + cursorVecY * sy) / (cursorLen * sLen)) : 0
            }
            if (startEvt.shiftKey || activeAxes.length === 0) {
              fixedAxis = null
              let bestAlign = -1
              for (const k of ["x", "y", "z"] as const) {
                const ax = axisVec[k]
                if (Math.abs(ax.dot(dir)) >= 0.92) continue
                const perpAx = ax.clone().addScaledVector(dir, -ax.dot(dir))
                if (perpAx.lengthSq() < 1e-6) continue
                perpAx.normalize()
                const align = screenAlignFor(perpAx)
                if (align > bestAlign) {
                  bestAlign = align
                  fixedDir = perpAx
                }
              }
            } else if (activeAxes.length === 1) {
              fixedAxis = activeAxes[0]
              let bestAlign = -1
              for (const k of ["x", "y", "z"] as const) {
                if (k === fixedAxis) continue
                const align = screenAlignFor(axisVec[k])
                if (align > bestAlign) {
                  bestAlign = align
                  fixedDir = axisVec[k].clone()
                }
              }
            } else {
              fixedAxis = null
              let bestAlign = -1
              for (const k of ["x", "y", "z"] as const) {
                const ax = axisVec[k]
                if (Math.abs(ax.dot(dir)) >= 0.92) continue
                const perpAx = ax.clone().addScaledVector(dir, -ax.dot(dir))
                if (perpAx.lengthSq() < 1e-6) continue
                perpAx.normalize()
                const align = screenAlignFor(perpAx)
                if (align > bestAlign) {
                  bestAlign = align
                  fixedDir = perpAx
                }
              }
            }
          }
          if (!fixedDir) return
          const tipNdc = mid.clone().add(fixedDir).project(cam)
          const sx = ((tipNdc.x + 1) * 0.5) * rect.width - midScreenX
          const sy = ((-tipNdc.y + 1) * 0.5) * rect.height - midScreenY
          const sLen = Math.hypot(sx, sy)
          if (sLen <= 1e-3) return
          const onMove = (ev: PointerEvent) => {
            const dx = ev.clientX - startX
            const dy = ev.clientY - startY
            const signedPixels = (dx * sx + dy * sy) / sLen
            const offset = startOffset.clone().addScaledVector(fixedDir!, signedPixels / sLen)
            onUpdateMeasurementOffset?.(id, [offset.x, offset.y, offset.z], fixedAxis, item.distanceCm)
          }
          const onUp = () => {
            window.removeEventListener("pointermove", onMove, true)
            window.removeEventListener("pointerup", onUp, true)
            window.removeEventListener("pointercancel", onUp, true)
          }
          window.addEventListener("pointermove", onMove, true)
          window.addEventListener("pointerup", onUp, true)
          window.addEventListener("pointercancel", onUp, true)
        }}
        onScaleByFactor={(factor) => {
          const ms = measureStateRef.current
          if (
            ms.pointA?.objectId &&
            ms.pointB?.objectId &&
            ms.pointA.objectId !== ms.pointB.objectId
          ) {
            const moveWorld = ms.pointB.point
              .clone()
              .sub(ms.pointA.point)
              .multiplyScalar(factor - 1)
            const targetId = ms.pointB.objectId
            commitObjects(
              (prev) =>
                prev.map((obj) => {
                  if (obj.id !== targetId) return obj
                  let moveLocal = moveWorld
                  if (obj.parentId) {
                    const parentMesh = sceneRef.current?.meshMap?.get(obj.parentId)
                    if (parentMesh) {
                      const inv = new THREE.Matrix4().copy(parentMesh.matrixWorld).invert()
                      const origin = new THREE.Vector3(0, 0, 0).applyMatrix4(inv)
                      moveLocal = moveWorld.clone().applyMatrix4(inv).sub(origin)
                    }
                  }
                  return {
                    ...obj,
                    pos: {
                      x: obj.pos.x + moveLocal.x,
                      y: obj.pos.y + moveLocal.y,
                      z: obj.pos.z + moveLocal.z,
                    },
                  }
                }),
              true
            )
            ms.pointA = null
            ms.pointB = null
            updateMeasureOverlayAndRig()
            return
          }
          const targetIds =
            ms.pointA?.objectId &&
            ms.pointB?.objectId &&
            ms.pointA.objectId === ms.pointB.objectId
              ? [ms.pointA.objectId]
              : selectedIds
          if (targetIds.length === 0) return
          const targetSet = new Set(targetIds)
          commitObjects(
            (prev) =>
              prev.map((obj) =>
                targetSet.has(obj.id)
                  ? {
                      ...obj,
                      scale: {
                        sx: obj.scale.sx * factor,
                        sy: obj.scale.sy * factor,
                        sz: obj.scale.sz * factor,
                      },
                    }
                  : obj
              ),
            true
          )
          ms.pointA = null
          ms.pointB = null
          updateMeasureOverlayAndRig()
        }}
      />
    </div>
  )
}

function applyRotationAxisDeltaToObject(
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
  snapPosition: boolean,
  snapStepCm = SNAP_CM_STEP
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

function snapObjectPosition(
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

function scaleObjectAboutAnchor(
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
  const rel = new THREE.Vector3(obj.pos.x * 10, obj.pos.y * 10, obj.pos.z * 10).sub(
    anchorWorld
  )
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

function TransformAxisValueLabel({
  inputRef,
  callout,
  lengthUnit,
  mode,
  draft,
  onDraft,
  onFocus,
  onCommit,
  onCancel,
}: {
  inputRef: React.RefObject<HTMLInputElement>
  callout: DimCalloutView
  lengthUnit: LengthUnit
  mode: "offset" | "size" | "rotation"
  draft?: string
  onDraft: (value: string) => void
  onFocus: () => void
  onCommit: (raw: string) => void
  onCancel: () => void
}) {
  const axis = callout.labelAxis ?? callout.edges[0]?.axis ?? "z"
  const valueCm =
    mode === "offset"
      ? (callout.moveDeltaCm ?? 0)
      : mode === "size"
        ? (callout.valueCm ?? 0)
        : 0
  const rotDeg = callout.rotationValueDeg ?? 0
  const shown =
    mode === "rotation"
      ? formatRotationDisplay(rotDeg)
      : mode === "size"
        ? fmtTransform(lengthToDisplay(valueCm, lengthUnit))
        : formatOffsetDisplay(valueCm, lengthUnit)
  const color = TRANSFORM_AXIS_CSS[axis]
  const lx = callout.labelX ?? callout.edges[0]?.lx ?? 0
  const ly = callout.labelY ?? callout.edges[0]?.ly ?? 0

  const bump = (dir: 1 | -1, shiftKey: boolean) => {
    const curDisplay = parseFloat((draft ?? shown).replace(/,/g, "."))
    if (mode === "rotation") {
      const curDeg = Number.isFinite(curDisplay) ? curDisplay : rotDeg
      const step = shiftKey ? SNAP_ROTATION_SHIFT_DEG_STEP : SNAP_ROTATION_DEG_STEP
      const nextDeg = snapToStep(curDeg + dir * step, step)
      onDraft(formatRotationDisplay(nextDeg))
      return
    }
    const stepCm = 0.05
    const curCm = Number.isFinite(curDisplay)
      ? lengthFromDisplay(curDisplay, lengthUnit)
      : valueCm
    const nextCm = curCm + dir * stepCm
    onDraft(formatOffsetDisplay(nextCm, lengthUnit))
  }

  return (
    <label
      style={{
        position: "absolute",
        left: lx,
        top: ly,
        transform: "translate(-50%, -50%)",
        display: "flex",
        alignItems: "center",
        pointerEvents: "auto",
        zIndex: 6,
        rotate: "0deg",
      }}
      onPointerDown={blockOverlayEvent}
      onPointerMove={blockIdlePointer}
      onPointerUp={blockOverlayEvent}
      onClick={blockOverlayEvent}
    >
      <input
        ref={inputRef}
        className="adivi-num-input"
        type="text"
        inputMode="decimal"
        aria-label={
          mode === "offset"
            ? `${axis.toUpperCase()} move offset (${lengthUnit})`
            : mode === "rotation"
              ? `${axis.toUpperCase()} rotation (degrees)`
              : `${axis.toUpperCase()} size (${lengthUnit})`
        }
        value={draft !== undefined ? draft : shown}
        onFocus={(e) => {
          onFocus()
          e.currentTarget.select()
        }}
        onMouseDown={(e) => {
          e.stopPropagation()
          onFocus()
        }}
        onChange={(e) => {
          if (draft === undefined) {
            onFocus()
            onDraft(e.target.value)
            return
          }
          onDraft(e.target.value)
        }}
        onBlur={() => onCancel()}
        onPointerDown={blockOverlayEvent}
        onPointerMove={blockIdlePointer}
        onPointerUp={blockOverlayEvent}
        onClick={blockOverlayEvent}
        onKeyUp={blockOverlayEvent}
        onKeyDown={(e) => {
          e.stopPropagation()
          const isPrintable =
            e.key.length === 1 &&
            /[0-9.,\-]/.test(e.key) &&
            !e.ctrlKey &&
            !e.metaKey
          if (isPrintable && draft === undefined) {
            e.preventDefault()
            onFocus()
            onDraft(e.key)
            return
          }
          if (e.key === "ArrowUp") {
            e.preventDefault()
            bump(1, e.shiftKey)
          } else if (e.key === "ArrowDown") {
            e.preventDefault()
            bump(-1, e.shiftKey)
          } else if (e.key === "Enter") {
            e.preventDefault()
            onCommit(e.currentTarget.value)
            e.currentTarget.blur()
          } else if (e.key === "Escape") {
            e.preventDefault()
            onCancel()
            e.currentTarget.blur()
          }
        }}
        style={{
          width: 72,
          height: 24,
          borderRadius: 5,
          border: `1px solid ${color}`,
          backgroundColor: "rgba(26, 32, 40, 0.94)",
          color: "#F8FAFC",
          padding: "0 6px",
          fontSize: 12,
          fontWeight: 700,
          textAlign: "center",
          outline: "none",
          boxSizing: "border-box",
          userSelect: "text",
          boxShadow: `0 0 0 1px ${color}, 0 4px 14px rgba(0,0,0,0.4)`,
        }}
      />
    </label>
  )
}
