import * as React from "react"
import * as THREE from "three"
import { disposeRefGroupChildren } from "./viewport/scaleRefHelpers"
import { resolveKeyboardAxisConfig } from "./viewport/keyboardAxisDrag"
import { resolveSoloVisibility, type SoloMode } from "../hooks/useSoloMode"
import {
  setGlobalOverhangOverlay,
  setMaterialOverhangEligible,
} from "../three/woodShader"

const _marqueeBox3 = new THREE.Box3()
const _marqueeCorners = Array.from({ length: 8 }, () => new THREE.Vector3())
const _textSnapBox3 = new THREE.Box3()
const _textSnapCenter = new THREE.Vector3()
import { useT } from "../i18n/LanguageContext"
import {
  captureWebGLInfo,
  recordDiagnosticError,
  recordDiagnosticEvent,
} from "../utils/diagnostics"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js"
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
  ArrayParams,
  VectorPoint,
  BevelEdgeDescriptor,
  BevelModifierEntry,
  BevelProfile,
  BevelSelectionScope,
  ClippingPreviewState,
  CutPlaneState,
  CutToolMode,
  LineCutState,
  MeasureSubMode,
  OrganicCutState,
  SavedMeasurement,
  Vec3,
  primitiveHasActiveEdgeBevel,
  primitiveSupportsEdgeBevel,
  isTextSceneObject,
} from "../types/editor"
import { createTextShapeGeometry } from "../three/textShape"
import {
  createSurfaceSnapSession,
  probeSurfaceBendRadiusMm,
  raycastSurfaceSnapTarget,
  stepSurfaceSnapSession,
  worldPoseToLocalTransform,
  type SurfaceSnapSession,
} from "../three/surfaceSnap"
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
  assemblyShowsUnifiedPreview,
  computeToolFocusDimmedIds,
  computeViewportGhostIds,
  descendantMeshIds,
  isDescendantOfFolder,
  parentWorldMatrix,
  pickObjectsForSceneSync,
  resolveOutsideGroupClickTarget,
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
  applyAssemblyCsgMeshAppearance,
  applySceneObjectMeshAppearance,
  buildBottomContactGeometry,
  createBananaMesh,
  createBuildPlate,
  resolveSceneObjectOpacity,
  xrayObjectIds,
} from "../three/sceneHelpers"
import {
  activeClipPlanesForBox,
  applyLiveClipPreview,
  clearClippingOnMeshes,
  CUT_ACCENT_COLOR,
  CUT_DELETE_EMISSIVE_HEX,
  CUT_DELETE_HOVER_HEX,
  CUT_DISCARD_PREVIEW_OPACITY,
  hasActiveClipSection,
} from "../three/clippingPreview"
import { buildCavityGeometry } from "../three/hollowCavity"
import { buildCavityEdgesGeometry } from "../three/cavityMaterial"
import {
  computeMinWorldZForGeometry,
  ensureBoundingBox,
  installMeshBvhRaycast,
  withFirstHitOnly,
} from "../three/meshBvh"
import { compactIndexedGeometry } from "../three/meshTopology"
import {
  cutPlaneFromState,
  cutPlaneQuaternion,
} from "../three/cutPlaneOps"
import { buildModeGizmo } from "../three/gizmo"

interface InternalSceneHandle extends SceneControllerHandle {
  controls: OrbitControls
  plateObj: ReturnType<typeof createBuildPlate>
  buildPlate: THREE.Group
  refGroup: THREE.Group
  gizmoCtrl: ReturnType<typeof buildModeGizmo>
  transformRig: TransformBoxRig
  faceHighlightMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  csgPreviewMap: Map<string, { sig: string; mesh: THREE.Mesh }>
  editingVectorId?: string | null
  vectorDraftPoints?: VectorPoint[]
  requestSceneRender?: () => void
}

installMeshBvhRaycast()
import {
  computeMeasureMeshBox,
  findScopedRootAssembly,
} from "../three/measureTool"
import { useViewportMeasure } from "./viewport/useViewportMeasure"
import { useViewportOrganicCut } from "./viewport/useViewportOrganicCut"
import { useViewportLineCut } from "./viewport/useViewportLineCut"
import { useViewportArrayPreview } from "./viewport/useViewportArrayPreview"
import {
  type BevelDragOverlayState,
  type BevelHandleLabelState,
  type BevelTopologyStatus,
  useViewportBevel,
} from "./viewport/useViewportBevel"
import { BevelValueLabel } from "./viewport/BevelValueLabel"
import type { BevelClampingWarning } from "../three/bevelGeometry"
import {
  MeasureOverlayHost,
} from "./MeasureOverlay"
import { Icon } from "./Icon"
import {
  captureMagneticSnapContext,
  getAllowedWorldAxes,
  MagneticSnapContext,
  MagneticSnapGuideVisual,
  resolveMagneticSnap,
} from "../three/magneticSnap"
import {
  createTransformBoxRig,
  dimensionEditScale,
  rigScaleFactors,
  TRANSFORM_AXIS_CSS,
  type TransformBoxRig,
} from "../three/transformBoxRig"
import { fmtTransform } from "../utils/format"
import {
  gizmoSnapEnabled,
  positionDragSnap,
  snapCm,
  snapDragPositionCm,
  snapPositiveCm,
  rotationDragSnap,
  snapRotationDeltaDeg,
  snapToStep,
  wrapRotationDegrees,
} from "../utils/transformSnap"
import {
  viewportRendererPixelRatio,
  webglRendererToPngBlob,
  distToSegment,
} from "./viewport/viewportHelpers"
import {
  CornerDimensionCallout,
} from "./viewport/CalloutOverlays"

import {
  type AssemblySceneCtx,
  type DimAxis,
  type DimEdgeView,
  type DimCalloutView,
  type SceneTransformSyncCtx,
  showsDimensionCallout,
  dimensionHandleActive,
  projectHandleCalloutLabel,
  MOVE_GIZMO_TO_PIN,
  MOVE_PIN_TO_GIZMO,
  MOVE_PIN_TO_AXIS,
  SCALE_GIZMO_TO_PIN,
  SCALE_PIN_TO_AXIS,
  SCALE_PIN_TO_GIZMO,
  ROTATE_GIZMO_TO_PIN,
  ROTATE_PIN_TO_GIZMO,
  ROTATE_PIN_TO_AXIS,
  pickModeGizmoAxisHit,
  isMovePin,
  isScaleGizmoPin,
  isRotatePin,
  formatOffsetDisplay,
  formatRotationDisplay,
  applySceneTransformSync,
  syncSelectionBracketsInScene,
  createUnbeveledScalePreviewGeometry,
  buildQuadWireframeGeometry,
  reconcileNestedAssemblyPreviews,
  refreshAssemblySubtree,
  refreshAssemblyAppearanceInScene,
  applyRotationAxisDeltaToObject,
  snapObjectPosition,
  scaleObjectAboutAnchor,
} from './viewport/viewportSceneHelpers'
import { TransformAxisValueLabel } from './viewport/TransformAxisValueLabel'

export interface ViewportCanvasProps {
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  bgHex: string
  accentBorder: string
  bananaCm: number
  gridSizeCm: number
  gridDepthCm?: number
  gridStepCm: number
  plateAxes: PlateAxisVisibility
  plateName: string
  printerLabel?: string
  onRenamePlate: (name: string) => void
  placementPreview: {
    kind: PrimitiveKind | "vector"
    position: { x: number; y: number; z: number }
    isHole?: boolean
  } | null
  alignPreview: {
    axis: "x" | "y" | "z"
    mode: "min" | "center" | "max" | "distribute"
  } | null
  mirrorPreview?: {
    mode: "mirror" | "flip"
    axis: "x" | "y" | "z"
    space?: "local" | "global"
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
  objectSnapEnabled?: boolean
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
  showOverhangs?: boolean
  overhangAngleDeg?: number
  layOnFaceMode: boolean
  setLayOnFaceMode: React.Dispatch<React.SetStateAction<boolean>>
  marqueeSelectMode: boolean
  currentFolderId: string | null
  setCurrentFolderId: (id: string | null) => void
  navigateFolderBack: () => void
  editingGroupState: EditingGroupState | null
  soloIds?: string[] | null
  soloMode?: SoloMode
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
  onAutoArrangePlate?: () => void
  setContextMenu: React.Dispatch<React.SetStateAction<null | { x: number; y: number }>>
  setMarqueeBox: React.Dispatch<
    React.SetStateAction<null | { x: number; y: number; w: number; h: number }>
  >
  customRefModel: { name: string; geometry: THREE.BufferGeometry } | null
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
  cutToolMode?: CutToolMode
  arrayParams?: ArrayParams
  onArrayParamsChange?: React.Dispatch<React.SetStateAction<ArrayParams>>
  cutPlaneState?: CutPlaneState
  onCutPlaneChange?: (next: CutPlaneState) => void
  organicCutState?: OrganicCutState
  onOrganicCutChange?: (
    updater: OrganicCutState | ((prev: OrganicCutState) => OrganicCutState)
  ) => void
  onOrganicCutSelfIntersectionChange?: (hasSelf: boolean) => void
  lineCutState?: LineCutState
  onLineCutChange?: (
    updater: LineCutState | ((prev: LineCutState) => LineCutState)
  ) => void
  cutDeleteHover?: boolean
  onMeasureScale?: (objectId: string | null, factor: number) => void
  measureSubMode?: MeasureSubMode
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
  bevelEntries?: BevelModifierEntry[]
  activeBevelEntryId?: string | null
  bevelSelectionScope?: BevelSelectionScope
  bevelShowLiveRibbon?: boolean
  bevelPreviewOnlyEdges?: BevelEdgeDescriptor[] | null
  onBevelToggleEdges?: (descriptors: BevelEdgeDescriptor[], shiftKey?: boolean) => void
  onBevelSelectEdgesForDrag?: (
    descriptors: BevelEdgeDescriptor[]
  ) => { entryId: string; sizeMm: number } | null
  onBevelDragSizeLive?: (
    entryId: string,
    sizeMm: number,
    profile?: BevelProfile
  ) => void
  onBevelDragSizeCommit?: () => void
  onBevelUpdateEntry?: (
    id: string,
    patch: Partial<
      Pick<
        BevelModifierEntry,
        "name" | "enabled" | "profile" | "sizeMm" | "edges"
      >
    >,
    commitImmediate?: boolean
  ) => void
  onBevelStatusChange?: (status: BevelTopologyStatus | null) => void
  onBevelWarningsChange?: (warnings: BevelClampingWarning[]) => void
}

export function ViewportCanvas(props: ViewportCanvasProps) {
  const t = useT()
  const tRef = React.useRef(t)
  tRef.current = t
  const onAutoArrangePlateRef = React.useRef(props.onAutoArrangePlate)
  onAutoArrangePlateRef.current = props.onAutoArrangePlate
  const {
    sceneRef,
    bgHex,
    accentBorder,
    bananaCm,
    gridSizeCm,
    gridDepthCm = gridSizeCm,
    gridStepCm,
    plateAxes,
    plateName,
    printerLabel = "",
    onRenamePlate,
    placementPreview,
    alignPreview,
    mirrorPreview,
    alignMode = false,
    onAlignSelect,
    onAlignHoverChange,
    objects,
    selectedIds,
    duplicatePulseNonce,
    snapEnabled,
    objectSnapEnabled = true,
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
    showOverhangs = true,
    overhangAngleDeg = 45,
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
    soloIds,
    soloMode = "off",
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
    commitObjects,
    historyRef,
    captureHistoryRef,
    syncHistFlags,
    lengthUnit,
    scaleUnit,
    clippingPreview,
    cutToolMode = "plane",
    arrayParams,
    onArrayParamsChange,
    cutPlaneState,
    onCutPlaneChange,
    organicCutState,
    onOrganicCutChange,
    onOrganicCutSelfIntersectionChange,
    lineCutState,
    onLineCutChange,
    cutDeleteHover = false,
    measureSubMode = "points",
    measurements = [],
    onSaveMeasurement,
    onUpdateMeasurementOffset,
    onSyncMeasurementDistances,
    onScaleMeasurement,
    flashingMeasure,
    bevelEntries = [],
    activeBevelEntryId = null,
    bevelSelectionScope = "chain",
    bevelShowLiveRibbon = false,
    bevelPreviewOnlyEdges = null,
    onBevelToggleEdges,
    onBevelSelectEdgesForDrag,
    onBevelDragSizeLive,
    onBevelDragSizeCommit,
    onBevelUpdateEntry,
    onBevelStatusChange,
    onBevelWarningsChange,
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
  const [webglLost, setWebglLost] = React.useState(false)
  const syncSceneTransformsRef = React.useRef<(objects: SceneObject[]) => void>(
    () => {}
  )
  const arraySyncRef = React.useRef<() => void>(() => {})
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
  const mirrorPreviewRef = React.useRef(mirrorPreview)
  mirrorPreviewRef.current = mirrorPreview
  const onAlignSelectRef = React.useRef(onAlignSelect)
  onAlignSelectRef.current = onAlignSelect
  const onAlignHoverChangeRef = React.useRef(onAlignHoverChange)
  onAlignHoverChangeRef.current = onAlignHoverChange
  const snapSettingsRef = React.useRef({
    enabled: snapEnabled,
    objectSnapEnabled,
    stepCm: snapStepMm / 10,
  })
  snapSettingsRef.current = {
    enabled: snapEnabled,
    objectSnapEnabled,
    stepCm: snapStepMm / 10,
  }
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
  const finishKeyboardAxisDragRef = React.useRef<
    ((recordHistory?: boolean) => void) | null
  >(null)
  const cancelKeyboardAxisDragRef = React.useRef<(() => void) | null>(null)
  React.useEffect(() => {
    cancelKeyboardAxisDragRef.current?.()
  }, [toolMode, selectedIds])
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
        editingVectorId: st.editingVectorId ?? editingVectorId,
        soloIds: soloIdsRef.current,
        soloMode: soloModeRef.current,
        assemblyCsgCacheRef,
        bracketGeometryCache: bracketGeometryCache.current,
        onRequestAssemblyCsg,
        requestViewportRender,
      })
      arraySyncRef.current()
    }
  }, [
    sceneRef,
    selectedIds,
    currentFolderId,
    editingVectorId,
    soloIds,
    soloMode,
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
    const ghostIds = computeViewportGhostIds(list, currentFolderId, editingVectorId)
    const focusDimmedIds = computeToolFocusDimmedIds(
      list,
      selectedIds,
      toolMode,
      ghostIds
    )
    const meshMap = st.meshMap as Map<string, THREE.Mesh>
    for (const o of list) {
      const mesh = meshMap.get(o.id)
      const mat = mesh?.material
      if (!mesh || !(mat instanceof THREE.MeshStandardMaterial)) continue
      const isDimmed =
        Boolean(o.isGhostContext) ||
        ghostIds.has(o.id) ||
        focusDimmedIds.has(o.id)
      applySceneObjectMeshAppearance(
        mat,
        mesh.geometry,
        isDimmed ? { ...o, isGhostContext: true } : o,
        list,
        selectedIds
      )
      if (isDimmed) mesh.renderOrder = 1
    }
    requestViewportRender()
  }, [
    toolMode,
    selectedIds,
    objects,
    currentFolderId,
    editingVectorId,
    soloIds,
    soloMode,
    clippingPreview.enabled,
    clippingPreview.x,
    clippingPreview.y,
    clippingPreview.z,
    sceneRef,
    objectsRef,
    requestViewportRender,
  ])
  React.useEffect(
    () => () => {
      xrayObjectIds.clear()
    },
    []
  )

  const {
    measureOverlayUpdaterRef,
    publishMeasureOverlayRef,
    measureCameraRef,
    measureStateRef,
    updateMeasureOverlayAndRig,
  } = useViewportMeasure({
    toolMode,
    measureSubMode,
    selectedIds,
    objects,
    measurements,
    sceneRef,
    requestViewportRender,
    onSaveMeasurement,
    onUpdateMeasurementOffset,
    onSyncMeasurementDistances,
  })

  const cutToolModeRef = React.useRef<CutToolMode>(cutToolMode)
  cutToolModeRef.current = cutToolMode

  useViewportOrganicCut({
    toolMode,
    cutToolMode,
    selectedIds,
    organicCutState: organicCutState ?? {
      points: [],
      closed: false,
      marginMm: 5,
      flatnessPct: 0,
      kerfMm: 0.04,
      autoLoopPoints: 12,
    },
    cutDeleteHover,
    onOrganicCutChange,
    onSelfIntersectionChange: onOrganicCutSelfIntersectionChange,
    sceneRef,
    cameraRef: measureCameraRef,
    requestViewportRender,
    accent: accentBorder,
  })

  useViewportLineCut({
    toolMode,
    cutToolMode,
    selectedIds,
    lineCutState: lineCutState ?? {
      frontA: null,
      frontB: null,
      backA: null,
      backB: null,
      marginMm: 5,
      kerfMm: 0.04,
    },
    cutDeleteHover,
    onLineCutChange,
    onSelectObject: (id) => setSelectedIds(id ? [id] : []),
    sceneRef,
    cameraRef: measureCameraRef,
    requestViewportRender,
    accent: accentBorder,
  })

  const { arrayDragOverlay, arrayHandlePills, arrayPillRefs, syncArrayPreview } = useViewportArrayPreview({
    toolMode,
    arrayParams,
    selectedIds,
    objects,
    sceneRef,
    cameraRef: measureCameraRef,
    onArrayParamsChange,
    lengthUnit,
    snapEnabled,
    snapStepMm,
    requestViewportRender,
    accent: accentBorder,
  })
  arraySyncRef.current = syncArrayPreview

  const getBevelCamera = React.useCallback(
    () => measureCameraRef.current?.getCamera() ?? null,
    [measureCameraRef]
  )

  const [bevelDragOverlay, setBevelDragOverlay] =
    React.useState<BevelDragOverlayState>({ visible: false, x: 0, y: 0, label: "" })
  const [bevelHandleLabel, setBevelHandleLabel] =
    React.useState<BevelHandleLabelState>({
      visible: false,
      x: 0,
      y: 0,
      entryId: "",
      sizeMm: 0,
      profile: "chamfer",
      color: "#22D3EE",
    })
  const [bevelLabelFocusToken, setBevelLabelFocusToken] = React.useState(0)

  const {
    syncBevelOverlayMatrix,
    handleBevelPointerMove,
    handleBevelTap,
    clearBevelHover,
    hasBevelEdgeAt,
    tryStartBevelEdgeDrag,
    tryStartBevelHandleDrag,
    updateBevelHandleDrag,
    endBevelHandleDrag,
  } = useViewportBevel({
    toolMode,
    selectedIds,
    objects,
    accentHex: accentBorder,
    lengthUnit,
    bevelEntries,
    activeBevelEntryId,
    selectionScope: bevelSelectionScope,
    showLiveRibbon: bevelShowLiveRibbon,
    previewOnlyEdges: bevelPreviewOnlyEdges,
    sceneRef,
    getCamera: getBevelCamera,
    requestViewportRender,
    onBevelToggleEdges,
    onBevelSelectEdgesForDrag,
    onBevelDragSizeLive,
    onBevelDragSizeCommit,
    onBevelStatusChange,
    onBevelWarningsChange,
    onBevelDragOverlayChange: setBevelDragOverlay,
    onBevelHandleLabelChange: setBevelHandleLabel,
  })

  const bevelHandlersRef = React.useRef({
    syncBevelOverlayMatrix,
    handleBevelPointerMove,
    handleBevelTap,
    clearBevelHover,
    hasBevelEdgeAt,
    tryStartBevelEdgeDrag,
    tryStartBevelHandleDrag,
    updateBevelHandleDrag,
    endBevelHandleDrag,
  })
  bevelHandlersRef.current = {
    syncBevelOverlayMatrix,
    handleBevelPointerMove,
    handleBevelTap,
    clearBevelHover,
    hasBevelEdgeAt,
    tryStartBevelEdgeDrag,
    tryStartBevelHandleDrag,
    updateBevelHandleDrag,
    endBevelHandleDrag,
  }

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
  }, [
    toolMode,
    selectedIds,
    objects,
    clippingPreview.enabled,
    clippingPreview.x,
    clippingPreview.y,
    clippingPreview.z,
    sceneRef,
    objectsRef,
    requestViewportRender,
  ])

  const onRequestAssemblyCsgRef = React.useRef(onRequestAssemblyCsg)
  React.useEffect(() => {
    onRequestAssemblyCsgRef.current = onRequestAssemblyCsg
  }, [onRequestAssemblyCsg])
  const soloIdsRef = React.useRef(soloIds ?? null)
  soloIdsRef.current = soloIds ?? null
  const soloModeRef = React.useRef<SoloMode>(soloMode)
  soloModeRef.current = soloMode
  const exitGroupIsolationRef = React.useRef(exitGroupIsolation)
  exitGroupIsolationRef.current = exitGroupIsolation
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

  const bananaCmRef = React.useRef(bananaCm)
  bananaCmRef.current = bananaCm

  React.useEffect(() => {
    const container = mountRef.current
    if (!container) return

    const scene = new THREE.Scene()
    scene.background = new THREE.Color(themeColorsRef.current.bgHex)

    const w = Math.max(1, container.clientWidth)
    const h = Math.max(1, container.clientHeight)
    const aspect = w / h
    const dist = 25 * 7.5

    const perspCam = new THREE.PerspectiveCamera(36, aspect, 1, 50000)
    perspCam.up.set(0, 0, 1)
    perspCam.position.set(dist * 0.85, -dist * 1.15, dist * 0.88)

    const halfH = 25 * 5.0
    const orthoCam = new THREE.OrthographicCamera(
      -halfH * aspect,
      halfH * aspect,
      halfH,
      -halfH,
      -25000,
      50000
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
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.shadowMap.autoUpdate = false
    renderer.shadowMap.needsUpdate = true
    captureWebGLInfo(renderer.getContext())
    const onWebglContextLost = (event: Event) => {
      event.preventDefault()
      setWebglLost(true)
      recordDiagnosticError("webgl.contextlost", "WebGL rendering context was lost")
    }
    const onWebglContextRestored = () => {
      setWebglLost(false)
      recordDiagnosticEvent("webgl.contextrestored")
      rebuildEnvironment()
      ;(sceneRef.current as InternalSceneHandle | null)?.plateObj?.refreshTextures()
      renderer.shadowMap.needsUpdate = true
      requestViewportRender()
    }
    renderer.domElement.addEventListener("webglcontextlost", onWebglContextLost)
    renderer.domElement.addEventListener("webglcontextrestored", onWebglContextRestored)
    container.innerHTML = ""
    container.appendChild(renderer.domElement)

    let envTarget: THREE.WebGLRenderTarget | null = null
    const rebuildEnvironment = () => {
      const prevEnv = envTarget
      const pmremGenerator = new THREE.PMREMGenerator(renderer)
      const roomEnv = new RoomEnvironment()
      envTarget = pmremGenerator.fromScene(roomEnv, 0.04)
      scene.environment = envTarget.texture
      roomEnv.dispose()
      pmremGenerator.dispose()
      prevEnv?.dispose()
    }
    rebuildEnvironment()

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
      if (sceneRef.current?.toolMode === "bevel") {
        bevelHandlersRef.current.syncBevelOverlayMatrix()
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
    const shadowLight = new THREE.DirectionalLight(0xffffff, 0.001)
    shadowLight.position.set(0, 0, 400)
    shadowLight.castShadow = true
    shadowLight.shadow.mapSize.set(512, 512)
    shadowLight.shadow.camera.near = 50
    shadowLight.shadow.camera.far = 900
    shadowLight.shadow.camera.left = -220
    shadowLight.shadow.camera.right = 220
    shadowLight.shadow.camera.top = 220
    shadowLight.shadow.camera.bottom = -220
    shadowLight.shadow.bias = -0.0005
    shadowLight.shadow.normalBias = 0.02
    shadowLight.shadow.radius = 5
    const fillLight = new THREE.DirectionalLight(0xffffff, 0.42)
    fillLight.position.set(240, 160, 95)
    const rimLight = new THREE.DirectionalLight(0xffffff, 0.35)
    rimLight.position.set(40, 260, -140)
    scene.add(hemi, keyLight, shadowLight, fillLight, rimLight)

    const plateObj = createBuildPlate(
      gridSizeCm,
      gridStepCm,
      plateName,
      plateAxes,
      gridDepthCm,
      printerLabel
    )
    const bedShadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShadowMaterial({
        color: 0x000000,
        opacity: 0.18,
        depthWrite: false,
      })
    )
    bedShadowPlane.name = "bed_shadow_plane"
    bedShadowPlane.position.z = 0.02
    bedShadowPlane.scale.set(gridSizeCm * 10, gridDepthCm * 10, 1)
    bedShadowPlane.receiveShadow = true
    bedShadowPlane.renderOrder = 1
    plateObj.group.add(bedShadowPlane)
    scene.add(plateObj.group)

    let placementGhost: THREE.Mesh | null = null
    let placementGhostKind: PrimitiveKind | "vector" | null = null
    const alignGhostGroup = new THREE.Group()
    alignGhostGroup.renderOrder = 20
    scene.add(alignGhostGroup)
    const mirrorGhostGroup = new THREE.Group()
    mirrorGhostGroup.renderOrder = 20
    scene.add(mirrorGhostGroup)
    let lastMirrorGhostKey = ""
    let prevGizmoVisibleForMirror: boolean | null = null
    const mirrorGhostMaterials: THREE.Material[] = []
    const mirrorDimmedMeshes = new Map<
      THREE.Mesh,
      { transparent: boolean; opacity: number; depthWrite: boolean }
    >()
    const alignGuideGroup = new THREE.Group()
    alignGuideGroup.renderOrder = 21
    scene.add(alignGuideGroup)
    const alignGuideMat = new THREE.LineDashedMaterial({
      color: 0xffffff,
      dashSize: 4,
      gapSize: 3,
      transparent: false,
      depthTest: true,
    })
    const clearAlignGuides = () => {
      for (const ch of alignGuideGroup.children) {
        if (ch instanceof THREE.LineSegments) ch.geometry.dispose()
      }
      alignGuideGroup.clear()
    }
    const alignRigGroup = new THREE.Group()
    alignRigGroup.renderOrder = 22
    scene.add(alignRigGroup)
    let lastAlignRigKey = ""
    let hoveredAlignDot: { axis: "x" | "y" | "z"; mode: "min" | "center" | "max" } | null = null
    const alignDotGeo = new THREE.SphereGeometry(1, 16, 12)
    const alignDotMeshes: THREE.Mesh[] = []
    const alignDotMats = {
      x: new THREE.MeshBasicMaterial({ color: 0xeb9090 }),
      y: new THREE.MeshBasicMaterial({ color: 0x78d896 }),
      z: new THREE.MeshBasicMaterial({ color: 0x55b3f5 }),
    }
    const alignRigAxisMats = {
      x: new THREE.LineBasicMaterial({ color: 0xeb9090, depthTest: true }),
      y: new THREE.LineBasicMaterial({ color: 0x78d896, depthTest: true }),
      z: new THREE.LineBasicMaterial({ color: 0x55b3f5, depthTest: true }),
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
    let surfaceSnapDrag: {
      objectId: string
      mesh: THREE.Mesh
      node: THREE.Object3D
      session: SurfaceSnapSession
      targetMeshes: THREE.Object3D[]
      historyBefore: EditorSnapshot
      originalObj: SceneObject
      lastBendRadiusMm: number
      geometryCommitted: boolean
      latestPos: Vec3
      latestRot: Vec3
      startX: number
      startY: number
      offsetX: number
      offsetY: number
      hasMoved: boolean
    } | null = null
    const cancelSurfaceSnapDrag = () => {
      if (!surfaceSnapDrag) return
      const dragState = surfaceSnapDrag
      surfaceSnapDrag = null
      if (dragState.geometryCommitted) {
        commitRef.current(() => dragState.historyBefore.objects, false)
      } else {
        applySceneObjectTransformToNode(dragState.originalObj, dragState.node)
      }
      disposeEditorSnapshot(dragState.historyBefore)
      onTransformPreviewRef.current?.(null)
      controls.enabled = true
      renderer.domElement.style.cursor = ""
      requestSceneRender()
    }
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
    refGroup.add(createBananaMesh(bananaCmRef.current))
    refGroup.position.set(0, (gridSizeCm * 10) / 2 + 55, 0)
    scene.add(refGroup)

    const gizmoCtrl = buildModeGizmo()
    gizmoCtrl.root.visible = false
    scene.add(gizmoCtrl.root)

    const transformRig = createTransformBoxRig()
    transformRig.root.visible = false
    scene.add(transformRig.root)
    const magneticSnapVisual = new MagneticSnapGuideVisual(
      themeColorsRef.current.accentBorder
    )
    scene.add(magneticSnapVisual.group)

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

    const textSnapCubeMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      depthTest: false,
      transparent: true,
      opacity: 0.94,
    })
    const textSnapCubeMesh = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      textSnapCubeMat
    )
    textSnapCubeMesh.visible = false
    textSnapCubeMesh.renderOrder = 35
    scene.add(textSnapCubeMesh)

    const keyboardAxisGuideGeom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
    ])
    const keyboardAxisGuideMat = new THREE.LineBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.78,
      depthTest: false,
    })
    const keyboardAxisGuideLine = new THREE.Line(
      keyboardAxisGuideGeom,
      keyboardAxisGuideMat
    )
    keyboardAxisGuideLine.visible = false
    keyboardAxisGuideLine.renderOrder = 999
    keyboardAxisGuideLine.frustumCulled = false
    scene.add(keyboardAxisGuideLine)

    let lastHighlightedSig = ""
    let lastRigHoveredId: string | null = null
    let lastGizmoHoveredId: string | null = null
    let leftPointerDownInfo: { x: number; y: number; onCanvas: boolean } | null =
      null
    let bevelPointerDown: {
      x: number
      y: number
      pointerId: number
      isTouch: boolean
      altKey: boolean
      shiftKey: boolean
      hitEdge: boolean
    } | null = null
    let bevelHandleDragging = false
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
      startCutPlane?: CutPlaneState | null
      magneticSnap?: MagneticSnapContext | null
      keyboardInitiated?: boolean
    } = null
    const lastPointerClient = { x: 0, y: 0, valid: false }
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
        if (!updated.isHole && !updated.isGhostContext) {
          node.updateMatrixWorld(true)
          const minZ = new THREE.Box3().setFromObject(node).min.z
          const touchingBed = Math.abs(minZ) <= 0.18
          if (node instanceof THREE.Mesh) {
            node.userData.isTouchingBed = touchingBed
            node.castShadow = !touchingBed
          } else {
            node.traverse((child) => {
              if (child instanceof THREE.Mesh) {
                child.userData.isTouchingBed = touchingBed
                child.castShadow = !touchingBed
              }
            })
          }
        }
      }
      st.latestObjects = nextObjects
      arraySyncRef.current()
      if (activeDrag.scaleDrag) {
        st.scene.updateMatrixWorld(true)
        syncSelectionBracketsInScene({
          objects: nextObjects,
          selectedIds: st.selectedIds,
          toolMode: st.toolMode,
          meshMap,
          objectMap,
          csgPreviewMap,
        })
      }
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
    let outsideGroupPointerDown: null | {
      x: number
      y: number
      rawHitId: string
      pointerId: number
    } = null
    let rightPointerDown: null | { x: number; y: number } = null
    const activeTouchPointers = new Set<number>()
    let touchPinchActive = false
    const TOUCH_LONG_PRESS_MS = 500
    const TOUCH_LONG_PRESS_MOVE_PX = 12
    let touchLongPressTimer: ReturnType<typeof setTimeout> | null = null
    let touchLongPressPointerId: number | null = null
    let touchLongPressStart: null | { x: number; y: number } = null
    let touchLongPressFired = false
    let pendingGearTabClick: { pointerId: number; x: number; y: number } | null = null
    let pendingArrangeTabClick: { pointerId: number; x: number; y: number } | null = null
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
      setContextMenu({
        x: clientX,
        y: clientY,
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
        if (surfaceSnapDrag) return
        if (
          bevelHandleDragging ||
          bevelPointerDown ||
          pendingGearTabClick ||
          pendingArrangeTabClick ||
          marqueeState ||
          dragPreviewActiveRef.current
        ) {
          return
        }
        if (activeDrag && activeDrag.axis !== "mxy_direct") return
        if (
          sceneRef.current?.isEditingVector &&
          sceneRef.current.toolMode === "pen"
        ) {
          return
        }
        updateRayFromClient(start.x, start.y)
        const modelHits = withFirstHitOnly(raycaster, () =>
          raycaster.intersectObjects(getInteractiveMeshes(), false)
        )
        if (modelHits.length === 0) return
        touchLongPressFired = true
        controls.enabled = true
        emptyPointerDown = null
        outsideGroupPointerDown = null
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
          magneticSnapVisual.clear()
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

    const isNodeVisibleInHierarchy = (node: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = node
      while (cur) {
        if (!cur.visible) return false
        cur = cur.parent
      }
      return true
    }

    const getGhostIdSet = () => {
      const st = sceneRef.current as InternalSceneHandle | null
      const objs = st?.latestObjects || []
      const ghosts = computeViewportGhostIds(
        objs,
        st?.currentFolderId ?? null,
        st?.editingVectorId ?? null
      )
      const { ghostIds: soloGhostIds } = resolveSoloVisibility(
        objs,
        soloIdsRef.current,
        soloModeRef.current
      )
      if (soloGhostIds) {
        for (const id of soloGhostIds) ghosts.add(id)
      }
      return ghosts
    }

    const getInteractiveMeshes = () => {
      const ghostIds = getGhostIdSet()
      const list: THREE.Mesh[] = []
      for (const [id, m] of meshMap.entries()) {
        if (isNodeVisibleInHierarchy(m) && !ghostIds.has(id)) list.push(m)
      }
      for (const [id, entry] of csgPreviewMap.entries()) {
        if (isNodeVisibleInHierarchy(entry.mesh) && !ghostIds.has(id)) {
          list.push(entry.mesh)
        }
      }
      return list
    }

    const getAllVisibleMeshes = () => {
      const list: THREE.Mesh[] = []
      for (const m of meshMap.values()) {
        if (isNodeVisibleInHierarchy(m)) list.push(m)
      }
      for (const entry of csgPreviewMap.values()) {
        if (isNodeVisibleInHierarchy(entry.mesh)) list.push(entry.mesh)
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
      outsideGroupPointerDown = null
      if (
        Boolean(sceneRef.current?.isEditingVector) &&
        sceneRef.current?.toolMode === "pen" &&
        ((sceneRef.current as InternalSceneHandle | null)?.vectorDraftPoints?.length ?? 0) >= 3
      ) {
        e.preventDefault()
        e.stopPropagation()
        const firstPoint = (sceneRef.current as InternalSceneHandle | null)?.vectorDraftPoints?.[0]
        if (firstPoint) {
          sceneRef.current?.onVectorPenPoint?.(firstPoint, true)
        }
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

    const cancelActiveDragForTouchPinch = () => {
      clearTouchLongPressTracking()
      touchLongPressFired = false
      emptyPointerDown = null
      outsideGroupPointerDown = null
      lastLeftClick = null
      pendingAdditiveTap = null
      pendingAdditiveToggle = null
      marqueeState = null
      setMarqueeBox(null)
      if (activeDrag) {
        const cancelledDrag = activeDrag
        activeDrag = null
        activeDragRef.current = null
        restoreScaleBevelSwaps()
        if (dragPreviewActiveRef.current) {
          dragPreviewActiveRef.current = false
          commitRef.current(
            (objs) =>
              objs.map((o) => {
                const st = cancelledDrag.startTransforms[o.id]
                return st
                  ? {
                      ...o,
                      pos: { ...st.pos },
                      rot: { ...st.rot },
                      scale: { ...st.scale },
                    }
                  : o
              }),
            false
          )
          onTransformPreviewRef.current?.(null)
        }
        disposeEditorSnapshot(cancelledDrag.snapshot)
      }
      controls.enabled = true
    }

    const onTouchPinchGuardDown = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return
      activeTouchPointers.add(e.pointerId)
      if (activeTouchPointers.size >= 2) {
        touchPinchActive = true
        cancelActiveDragForTouchPinch()
      }
    }

    const onMiddleShiftPanDown = (e: PointerEvent) => {
      if (!e.isTrusted || e.button !== 1 || !e.shiftKey || e.ctrlKey || e.metaKey) return
      // OrbitControls turns MOUSE.PAN into ROTATE when shiftKey is pressed;
      // re-dispatch without shiftKey so Shift + middle-drag still pans (Blender muscle memory).
      e.preventDefault()
      e.stopImmediatePropagation()
      dom.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          pointerId: e.pointerId,
          pointerType: e.pointerType,
          isPrimary: e.isPrimary,
          button: e.button,
          buttons: e.buttons,
          clientX: e.clientX,
          clientY: e.clientY,
          screenX: e.screenX,
          screenY: e.screenY,
          ctrlKey: false,
          metaKey: false,
          shiftKey: false,
          altKey: e.altKey,
        })
      )
    }

    const onTouchPinchGuardEnd = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return
      activeTouchPointers.delete(e.pointerId)
      if (activeTouchPointers.size === 0) {
        touchPinchActive = false
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      lastPointerClient.x = e.clientX
      lastPointerClient.y = e.clientY
      lastPointerClient.valid = true
      if (activeDrag?.keyboardInitiated) {
        e.preventDefault()
        e.stopPropagation()
        if (e.button === 0) commitKeyboardAxisDrag()
        else cancelKeyboardAxisDrag()
        return
      }
      setContextMenu(null)
      if (e.pointerType === "touch" && (touchPinchActive || activeTouchPointers.size >= 2)) {
        return
      }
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
          controls.enabled = false
          onAlignSelectRef.current?.(alignAxis, md)
          return
        }
      }

      if (sceneRef.current?.isEditingVector && sceneRef.current.toolMode === "pen") {
        const rect = renderer.domElement.getBoundingClientRect()
        const draftPoints =
          (sceneRef.current as InternalSceneHandle | null)?.vectorDraftPoints || []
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
            (sceneRef.current as InternalSceneHandle | null)?.vectorDraftPoints || []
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

      pendingGearTabClick = null
      pendingArrangeTabClick = null
      if (e.button === 0 && plateObj.group.visible) {
        const gearHits = raycaster.intersectObject(plateObj.gearTab, false)
        const arrangeHits = raycaster.intersectObject(plateObj.arrangeTab, false)
        if (gearHits.length > 0 || arrangeHits.length > 0) {
          const meshHits = withFirstHitOnly(raycaster, () =>
            raycaster.intersectObjects(getInteractiveMeshes(), false)
          )
          const nearestMeshDist = meshHits.length > 0 ? meshHits[0].distance : Infinity
          if (gearHits.length > 0 && gearHits[0].distance <= nearestMeshDist) {
            pendingGearTabClick = {
              pointerId: e.pointerId,
              x: e.clientX,
              y: e.clientY,
            }
            clearTouchLongPressTracking()
            touchLongPressFired = false
          } else if (arrangeHits.length > 0 && arrangeHits[0].distance <= nearestMeshDist) {
            pendingArrangeTabClick = {
              pointerId: e.pointerId,
              x: e.clientX,
              y: e.clientY,
            }
            clearTouchLongPressTracking()
            touchLongPressFired = false
          }
        }
      }

      if (sceneRef.current?.toolMode === "measure") {
        clearTouchLongPressTracking()
        touchLongPressFired = false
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
        const isCutPlaneDrag =
          sceneRef.current?.toolMode === "cut" && Boolean(sceneRef.current?.cutPlaneState)
        const isMoveDrag = Boolean(
          opts?.moveAxis || opts?.movePlane || axis === "mxy_direct"
        )
        const magneticSnap =
          isMoveDrag && !isCutPlaneDrag
            ? captureMagneticSnapContext(
                curSelIds,
                sceneRef.current?.latestObjects || [],
                objectMap,
                meshMap
              )
            : null
        clearTouchLongPressTracking()
        touchLongPressFired = false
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
          startCutPlane:
            sceneRef.current?.toolMode === "cut" && sceneRef.current?.cutPlaneState
              ? {
                  pos: { ...sceneRef.current.cutPlaneState.pos },
                  rot: { ...sceneRef.current.cutPlaneState.rot },
                }
              : null,
          magneticSnap,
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
          const frameCenter =
            mode === "cut" ? gizmoCtrl.root.position.clone() : frame.center
          const frameQuat =
            mode === "cut" ? gizmoCtrl.root.quaternion.clone() : frame.quaternion
          const { xAxis, yAxis, zAxis } = basisOf(frameQuat)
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
              startAxisDrag(axis, frameCenter, primaryId, {
                planeNormal: basis.axis.clone(),
                rotBasis: basis,
              })
            ) {
              return
            }
          } else if (axis === "mx" || axis === "my" || axis === "mz") {
            const moveAxis = axis === "mx" ? xAxis : axis === "my" ? yAxis : zAxis
            if (
              startAxisDrag(axis, frameCenter, primaryId, {
                planeNormal: planeAlong(frameCenter, moveAxis),
                moveAxis,
              })
            ) {
              return
            }
          } else if (axis === "mxy" || axis === "mxz" || axis === "myz") {
            const planes = movePlaneAxes(axis, xAxis, yAxis, zAxis)
            if (
              planes &&
              startAxisDrag(axis, frameCenter, primaryId, {
                planeNormal: planes.normal,
                movePlane: { axisA: planes.axisA, axisB: planes.axisB },
              })
            ) {
              return
            }
          }
        }
      }

      if (sceneRef.current?.toolMode === "bevel") {
        if (
          bevelHandlersRef.current.tryStartBevelHandleDrag(
            e.clientX,
            e.clientY,
            e.pointerType === "touch"
          )
        ) {
          bevelHandleDragging = true
          clearTouchLongPressTracking()
          touchLongPressFired = false
          controls.enabled = false
          renderer.domElement.style.cursor = "grabbing"
          e.preventDefault()
          e.stopPropagation()
          return
        }
        const hitEdge = bevelHandlersRef.current.hasBevelEdgeAt(
          e.clientX,
          e.clientY,
          e.pointerType === "touch"
        )
        if (hitEdge) {
          controls.enabled = false
          bevelPointerDown = {
            x: e.clientX,
            y: e.clientY,
            pointerId: e.pointerId,
            isTouch: e.pointerType === "touch",
            altKey: e.altKey,
            shiftKey: e.shiftKey,
            hitEdge,
          }
          clearTouchLongPressTracking()
          touchLongPressFired = false
          return
        }
        // No bevel edge hit -> fall through to normal selection (incl. Shift/marquee), dragging, and orbit.
      }

      if (
        sceneRef.current?.toolMode === "cut" &&
        cutToolModeRef.current === "line" &&
        curSelIds.length === 1
      ) {
        return
      }
      if (
        sceneRef.current?.toolMode === "cut" &&
        cutToolModeRef.current === "curve" &&
        curSelIds.length === 1
      ) {
        const targetMesh = meshMap.get(curSelIds[0])
        if (targetMesh) {
          const wasVis = targetMesh.visible
          targetMesh.visible = true
          const selfHits = withFirstHitOnly(raycaster, () =>
            raycaster.intersectObject(targetMesh, false)
          )
          targetMesh.visible = wasVis
          if (selfHits.length > 0) return
        }
        const overlay = scene.getObjectByName("__organicCutOverlay")
        if (overlay && overlay.visible) {
          const ovHits = raycaster.intersectObjects(overlay.children, false)
          if (ovHits.length > 0) return
        }
      }

      if (
        sceneRef.current?.toolMode === "cut" &&
        cutToolModeRef.current === "plane" &&
        primaryId
      ) {
        const planeGroup = scene.getObjectByName("cut_plane_preview_group")
        if (planeGroup) {
          planeGroup.updateMatrixWorld(true)
          const pHits = raycaster.intersectObjects(planeGroup.children, false)
          if (pHits.some((h) => h.object.userData?.cutPlaneDrag)) {
            const { zAxis } = basisOf(gizmoCtrl.root.quaternion)
            if (
              startAxisDrag("mz", gizmoCtrl.root.position.clone(), primaryId, {
                planeNormal: planeAlong(gizmoCtrl.root.position, zAxis),
                moveAxis: zAxis,
              })
            ) {
              return
            }
          }
        }
      }

      if (
        textSnapCubeMesh.visible &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey
      ) {
        const snapCubeHits = raycaster.intersectObject(textSnapCubeMesh, false)
        if (snapCubeHits.length > 0) {
          const snapId = sceneRef.current?.selectedIds?.[0]
          const latestObjects = sceneRef.current?.latestObjects || []
          const snapObj = latestObjects.find((o) => o.id === snapId)
          const selMesh = snapObj ? meshMap.get(snapObj.id) : undefined
          const node = snapObj ? objectMap.get(snapObj.id) || selMesh : undefined
          if (snapObj && isTextSceneObject(snapObj) && selMesh && node) {
            clearTouchLongPressTracking()
            touchLongPressFired = false
            magneticSnapVisual.clear()

            node.updateMatrixWorld(true)
            const anchorWorld = new THREE.Vector3()
            const startWorldQuat = new THREE.Quaternion()
            node.getWorldPosition(anchorWorld)
            node.getWorldQuaternion(startWorldQuat)

            let offsetX = 0
            let offsetY = 0
            const rect = renderer.domElement.getBoundingClientRect()
            anchorWorld.project(activeCam)
            if (anchorWorld.z >= -1 && anchorWorld.z <= 1) {
              const rawOx = rect.left + (anchorWorld.x * 0.5 + 0.5) * rect.width - e.clientX
              const rawOy = rect.top + (-anchorWorld.y * 0.5 + 0.5) * rect.height - e.clientY
              const len = Math.hypot(rawOx, rawOy)
              if (Number.isFinite(len) && len > 0) {
                const clamp = Math.min(24, len) / len
                offsetX = rawOx * clamp
                offsetY = rawOy * clamp
              }
            }

            const excludedIds = new Set<string>([
              snapObj.id,
              ...descendantMeshIds(latestObjects, snapObj.id),
            ])
            surfaceSnapDrag = {
              objectId: snapObj.id,
              mesh: selMesh,
              node,
              session: createSurfaceSnapSession(startWorldQuat),
              targetMeshes: getInteractiveMeshes().filter((m) => {
                const id = m.userData?.objId as string | undefined
                return !id || !excludedIds.has(id)
              }),
              historyBefore: captureHistoryRef.current(),
              originalObj: snapObj,
              lastBendRadiusMm: snapObj.textData?.bendRadiusMm ?? 0,
              geometryCommitted: false,
              latestPos: { ...snapObj.pos },
              latestRot: { ...snapObj.rot },
              startX: e.clientX,
              startY: e.clientY,
              offsetX,
              offsetY,
              hasMoved: false,
            }
            controls.enabled = false
            renderer.domElement.style.cursor = "grabbing"
            requestSceneRender()
            return
          }
        }
      }

      const inGroupContext =
        Boolean(sceneRef.current?.currentFolderId || sceneRef.current?.isEditingGroup) &&
        !sceneRef.current?.isEditingVector
      const pointerAdditive = isAdditiveSelection(e)
      let mHits: THREE.Intersection[]
      if (inGroupContext && !pointerAdditive) {
        const allHits = withFirstHitOnly(raycaster, () =>
          raycaster.intersectObjects(getAllVisibleMeshes(), false)
        )
        const topHitId = allHits[0]?.object.userData?.objId as string | undefined
        if (topHitId && getGhostIdSet().has(topHitId)) {
          outsideGroupPointerDown = {
            x: e.clientX,
            y: e.clientY,
            rawHitId: topHitId,
            pointerId: e.pointerId,
          }
          emptyPointerDown = null
          lastVectorPointerDown = null
          return
        }
        mHits = allHits
      } else {
        mHits = withFirstHitOnly(raycaster, () =>
          raycaster.intersectObjects(getInteractiveMeshes(), false)
        )
      }
      if (mHits.length > 0) {
        const rawHitId = mHits[0].object.userData?.objId as string
        if (!rawHitId) {
          controls.enabled = false
          return
        }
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
            controls.enabled = false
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
        e.stopPropagation()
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

        if (dragIds.includes(clickedId) && sceneRef.current?.toolMode !== "cut") {
          const magneticSnap = captureMagneticSnapContext(
            dragIds,
            sceneRef.current?.latestObjects || [],
            objectMap,
            meshMap
          )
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
            magneticSnap,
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
        e.stopPropagation()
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
      lastPointerClient.x = e.clientX
      lastPointerClient.y = e.clientY
      lastPointerClient.valid = true
      if (
        pendingGearTabClick &&
        e.pointerId === pendingGearTabClick.pointerId &&
        Math.hypot(
          e.clientX - pendingGearTabClick.x,
          e.clientY - pendingGearTabClick.y
        ) > (e.pointerType === "touch" ? 12 : TAP_MOVE_PX)
      ) {
        pendingGearTabClick = null
      }
      if (
        pendingArrangeTabClick &&
        e.pointerId === pendingArrangeTabClick.pointerId &&
        Math.hypot(
          e.clientX - pendingArrangeTabClick.x,
          e.clientY - pendingArrangeTabClick.y
        ) > (e.pointerType === "touch" ? 12 : TAP_MOVE_PX)
      ) {
        pendingArrangeTabClick = null
      }

      if (bevelHandleDragging) {
        bevelHandlersRef.current.updateBevelHandleDrag(e.clientX, e.clientY)
        return
      }
      if (
        bevelPointerDown &&
        bevelPointerDown.hitEdge &&
        !bevelPointerDown.shiftKey &&
        e.pointerId === bevelPointerDown.pointerId &&
        Math.hypot(e.clientX - bevelPointerDown.x, e.clientY - bevelPointerDown.y) >
          TAP_MOVE_PX
      ) {
        const down = bevelPointerDown
        bevelPointerDown = null
        if (
          bevelHandlersRef.current.tryStartBevelEdgeDrag(
            down.x,
            down.y,
            down.isTouch,
            e.altKey || down.altKey
          )
        ) {
          bevelHandleDragging = true
          clearTouchLongPressTracking()
          touchLongPressFired = false
          controls.enabled = false
          renderer.domElement.style.cursor = "grabbing"
          bevelHandlersRef.current.updateBevelHandleDrag(e.clientX, e.clientY)
          return
        }
        controls.enabled = true
      }
      updateRay(e)
      if (activeDrag || surfaceSnapDrag || marqueeState || bevelHandleDragging) {
        controls.enabled = false
      }

      if (surfaceSnapDrag) {
        const dragState = surfaceSnapDrag
        if (!dragState.hasMoved) {
          if (Math.hypot(e.clientX - dragState.startX, e.clientY - dragState.startY) < 2) {
            renderer.domElement.style.cursor = "grabbing"
            return
          }
          dragState.hasMoved = true
        }

        updateRayFromClient(e.clientX + dragState.offsetX, e.clientY + dragState.offsetY)
        const hit = raycastSurfaceSnapTarget(raycaster, dragState.targetMeshes)
        const step = hit
          ? stepSurfaceSnapSession(dragState.session, hit, {
              clientX: e.clientX,
              clientY: e.clientY,
            })
          : null
        const snapObj = step
          ? (sceneRef.current?.latestObjects || []).find((o) => o.id === dragState.objectId)
          : undefined
        if (hit && step && snapObj) {
          const localPose = worldPoseToLocalTransform(
            step.point,
            step.orientation.quaternion,
            dragState.node.parent
          )
          dragState.latestPos = localPose.pos
          dragState.latestRot = localPose.rot
          applySceneObjectTransformToNode(
            { ...snapObj, pos: localPose.pos, rot: localPose.rot },
            dragState.node
          )

          if (!snapObj.isHole && !snapObj.isGhostContext) {
            const touchingBed = Math.abs(_textSnapBox3.setFromObject(dragState.node).min.z) <= 0.18
            dragState.mesh.userData.isTouchingBed = touchingBed
            dragState.mesh.castShadow = !touchingBed
          }

          if (snapObj.textData) {
            const nextRadius = hit.targetMesh
              ? probeSurfaceBendRadiusMm({
                  targetMesh: hit.targetMesh,
                  hitPoint: step.point,
                  hitNormal: step.orientation.normal,
                  textRight: step.orientation.right,
                  sizeMm: snapObj.textData.sizeMm || 10,
                  textThicknessMm:
                    (snapObj.textData.heightMm || 4) +
                    Math.abs(snapObj.textData.surfaceOffsetMm ?? 0),
                })
              : 0

            const radiusChanged =
              (nextRadius === 0) !== (dragState.lastBendRadiusMm === 0) ||
              Math.abs(nextRadius - dragState.lastBendRadiusMm) >
                Math.max(1.5, Math.abs(dragState.lastBendRadiusMm) * 0.05)

            if (radiusChanged) {
              dragState.lastBendRadiusMm = nextRadius
              dragState.geometryCommitted = true
              const nextTextData = {
                ...snapObj.textData,
                bendRadiusMm: nextRadius || undefined,
              }
              const nextGeometry = createTextShapeGeometry(nextTextData)
              nextGeometry.computeBoundingBox()
              const bb = nextGeometry.boundingBox
              const nextBaseDim =
                bb && !bb.isEmpty()
                  ? {
                      x: Math.max(0.01, (bb.max.x - bb.min.x) / 10),
                      y: Math.max(0.01, (bb.max.y - bb.min.y) / 10),
                      z: Math.max(0.01, (bb.max.z - bb.min.z) / 10),
                    }
                  : undefined
              commitRef.current(
                (prev) =>
                  prev.map((o) =>
                    o.id === dragState.objectId
                      ? {
                          ...o,
                          pos: localPose.pos,
                          rot: localPose.rot,
                          textData: nextTextData,
                          geometry: nextGeometry,
                          ...(nextBaseDim ? { baseDim: nextBaseDim } : {}),
                        }
                      : o
                  ),
                false
              )
            }
          }
        }
        renderer.domElement.style.cursor = "grabbing"
        requestSceneRender()
        return
      }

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
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
            const localBb = mesh.geometry.boundingBox
            if (!localBb || localBb.isEmpty()) continue
            box3.copy(localBb).applyMatrix4(mesh.matrixWorld)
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

        if (sceneRef.current?.toolMode === "bevel") {
          if (e.pointerType !== "touch" && overCanvas && e.buttons === 0) {
            const hitKind = bevelHandlersRef.current.handleBevelPointerMove(
              e.clientX,
              e.clientY,
              e.altKey,
              e.shiftKey
            )
            renderer.domElement.style.cursor =
              hitKind === "handle"
                ? "grab"
                : hitKind === "edge"
                  ? "crosshair"
                  : "default"
          } else if (!overCanvas) {
            bevelHandlersRef.current.clearBevelHover()
          }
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
        const prevTextSnapColor = textSnapCubeMat.color.getHex()
        const textSnapHover =
          !hov &&
          textSnapCubeMesh.visible &&
          overCanvas &&
          !sceneRef.current?.isEditingVector &&
          raycaster.intersectObject(textSnapCubeMesh, false).length > 0
        textSnapCubeMat.color.setHex(textSnapHover ? 0xfef08a : 0xfacc15)

        const hoverVisualChanged =
          faceHighlightCleared ||
          nextRigHoverId !== lastRigHoveredId ||
          nextGizmoHoverId !== lastGizmoHoveredId ||
          cornerUiRef.current.hoverId !== prevCornerHoverId ||
          textSnapCubeMat.color.getHex() !== prevTextSnapColor
        lastRigHoveredId = nextRigHoverId
        lastGizmoHoveredId = nextGizmoHoverId

        const gearTabHover =
          overCanvas &&
          plateObj.group.visible &&
          raycaster.intersectObject(plateObj.gearTab, false).length > 0
        const arrangeTabHover =
          overCanvas &&
          plateObj.group.visible &&
          !gearTabHover &&
          raycaster.intersectObject(plateObj.arrangeTab, false).length > 0
        const tabHover = gearTabHover || arrangeTabHover
        renderer.domElement.style.cursor =
          sceneRef.current?.isEditingVector && sceneRef.current.toolMode === "pen"
            ? "crosshair"
            : hov || tabHover
            ? "pointer"
            : textSnapHover
              ? "grab"
              : sceneRef.current?.marqueeSelectMode
                ? "crosshair"
                : "default"
        renderer.domElement.title = gearTabHover
          ? tRef.current("plate.settingsTooltip")
          : arrangeTabHover
            ? tRef.current("plate.arrangeTooltip")
            : ""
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
        const allowedAxes = getAllowedWorldAxes([axisA, axisB])
        const objSnapActive = snapSettings.objectSnapEnabled && snap
        const magSnap =
          objSnapActive && activeDrag.magneticSnap
            ? resolveMagneticSnap(
                activeDrag.magneticSnap,
                { x: delta.x * 10, y: delta.y * 10, z: delta.z * 10 },
                allowedAxes
              )
            : null
        magneticSnapVisual.update(magSnap ? magSnap.guides : [])
        if (magSnap && magSnap.guides.length > 0) requestSceneRender()
        const anyMagSnapped = Boolean(
          magSnap && (magSnap.snappedAxes.x || magSnap.snappedAxes.y || magSnap.snappedAxes.z)
        )
        doCommit(
          (prev) =>
            prev.map((o) => {
              const st = startTransforms[o.id]
              if (!st) return o
              const dxCm = magSnap?.snappedAxes.x
                ? magSnap.deltaMm.x / 10
                : snapDragPositionCm(
                    st.pos.x,
                    delta.x,
                    posSnap.enabled,
                    posSnap.stepCm
                  ) - st.pos.x
              const dyCm = magSnap?.snappedAxes.y
                ? magSnap.deltaMm.y / 10
                : snapDragPositionCm(
                    st.pos.y,
                    delta.y,
                    posSnap.enabled,
                    posSnap.stepCm
                  ) - st.pos.y
              const dzCm = magSnap?.snappedAxes.z
                ? magSnap.deltaMm.z / 10
                : snapDragPositionCm(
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
              return anyMagSnapped
                ? applyLocalMatrix(o, nextLocal)
                : snapObjectPosition(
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
        if (
          sceneRef.current?.toolMode === "cut" &&
          activeDrag.startCutPlane &&
          sceneRef.current?.onCutPlaneChange
        ) {
          const sp = activeDrag.startCutPlane.pos
          let nextX = sp.x + delta.x
          let nextY = sp.y + delta.y
          let nextZ = sp.z + delta.z
          const targetId = sceneRef.current.selectedIds[0]
          const targetMesh = targetId ? meshMap.get(targetId) : undefined
          if (targetMesh) {
            targetMesh.updateMatrixWorld(true)
            targetMesh.geometry.computeBoundingBox()
            if (targetMesh.geometry.boundingBox) {
              const wb = targetMesh.geometry.boundingBox
                .clone()
                .applyMatrix4(targetMesh.matrixWorld)
              nextX = Math.max(wb.min.x / 10 - 0.05, Math.min(wb.max.x / 10 + 0.05, nextX))
              nextY = Math.max(wb.min.y / 10 - 0.05, Math.min(wb.max.y / 10 + 0.05, nextY))
              nextZ = Math.max(wb.min.z / 10 - 0.05, Math.min(wb.max.z / 10 + 0.05, nextZ))
            }
          }
          sceneRef.current.onCutPlaneChange({
            pos: {
              x: Number(nextX.toFixed(2)),
              y: Number(nextY.toFixed(2)),
              z: Number(nextZ.toFixed(2)),
            },
            rot: activeDrag.startCutPlane.rot,
          })
          requestSceneRender()
          return
        }
        const allowedAxes = getAllowedWorldAxes([activeDrag.moveAxis])
        const objSnapActive = snapSettings.objectSnapEnabled && snap
        const magSnap =
          objSnapActive && activeDrag.magneticSnap
            ? resolveMagneticSnap(
                activeDrag.magneticSnap,
                { x: delta.x * 10, y: delta.y * 10, z: delta.z * 10 },
                allowedAxes
              )
            : null
        magneticSnapVisual.update(magSnap ? magSnap.guides : [])
        if (magSnap && magSnap.guides.length > 0) requestSceneRender()
        const anyMagSnapped = Boolean(
          magSnap && (magSnap.snappedAxes.x || magSnap.snappedAxes.y || magSnap.snappedAxes.z)
        )
        doCommit(
          (prev) =>
            prev.map((o) => {
              const st = startTransforms[o.id]
              if (!st) return o
              const dxCm = magSnap?.snappedAxes.x
                ? magSnap.deltaMm.x / 10
                : snapDragPositionCm(st.pos.x, delta.x, posSnap.enabled, posSnap.stepCm) - st.pos.x
              const dyCm = magSnap?.snappedAxes.y
                ? magSnap.deltaMm.y / 10
                : snapDragPositionCm(st.pos.y, delta.y, posSnap.enabled, posSnap.stepCm) - st.pos.y
              const dzCm = magSnap?.snappedAxes.z
                ? magSnap.deltaMm.z / 10
                : snapDragPositionCm(st.pos.z, delta.z, posSnap.enabled, posSnap.stepCm) - st.pos.z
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
                (magSnap?.snappedAxes.x ? magSnap.deltaMm.x : delta.x * 10),
                (magSnap?.snappedAxes.y ? magSnap.deltaMm.y : delta.y * 10),
                (magSnap?.snappedAxes.z ? magSnap.deltaMm.z : delta.z * 10)
              )
              const nextWorld = new THREE.Matrix4()
                .makeTranslation(worldDelta.x, worldDelta.y, worldDelta.z)
                .multiply(st.worldMatrix)
              const nextLocal = new THREE.Matrix4().multiplyMatrices(
                st.parentWorldInv,
                nextWorld
              )
              return anyMagSnapped
                ? applyLocalMatrix(o, nextLocal)
                : snapObjectPosition(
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
        const objSnapActive = snapSettings.objectSnapEnabled && snap
        const magSnap =
          objSnapActive && activeDrag.magneticSnap
            ? resolveMagneticSnap(
                activeDrag.magneticSnap,
                { x: dx * 10, y: dy * 10, z: 0 },
                ["x", "y"]
              )
            : null
        magneticSnapVisual.update(magSnap ? magSnap.guides : [])
        if (magSnap && magSnap.guides.length > 0) requestSceneRender()
        const anyMagSnapped = Boolean(
          magSnap && (magSnap.snappedAxes.x || magSnap.snappedAxes.y)
        )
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
                    x: magSnap?.snappedAxes.x
                      ? st.pos.x + magSnap.deltaMm.x / 10
                      : snapDragPositionCm(
                          st.pos.x,
                          dx,
                          posSnap.enabled,
                          posSnap.stepCm
                        ),
                    y: magSnap?.snappedAxes.y
                      ? st.pos.y + magSnap.deltaMm.y / 10
                      : snapDragPositionCm(
                          st.pos.y,
                          dy,
                          posSnap.enabled,
                          posSnap.stepCm
                        ),
                  },
                }
              }
              const nextWorld = new THREE.Matrix4()
                .makeTranslation(
                  magSnap?.snappedAxes.x ? magSnap.deltaMm.x : dx * 10,
                  magSnap?.snappedAxes.y ? magSnap.deltaMm.y : dy * 10,
                  0
                )
                .multiply(st.worldMatrix)
              const nextLocal = new THREE.Matrix4().multiplyMatrices(
                st.parentWorldInv,
                nextWorld
              )
              return anyMagSnapped
                ? applyLocalMatrix(o, nextLocal)
                : snapObjectPosition(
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
          sceneRef.current?.toolMode === "cut" && activeDrag.startCutPlane
            ? activeDrag.startCutPlane.rot[rotationAxis]
            : startTransforms[activeDrag.ids[activeDrag.ids.length - 1]]?.rot[
                rotationAxis
              ] ?? 0
        const snappedDeltaDeg = rotSnap.enabled
          ? snapToStep(primaryStartDeg + rawDeltaDeg, rotSnap.stepDeg) -
            primaryStartDeg
          : rawDeltaDeg
        if (
          sceneRef.current?.toolMode === "cut" &&
          activeDrag.startCutPlane &&
          sceneRef.current?.onCutPlaneChange
        ) {
          sceneRef.current.onCutPlaneChange({
            pos: activeDrag.startCutPlane.pos,
            rot: {
              ...activeDrag.startCutPlane.rot,
              [rotationAxis]: Number(
                wrapRotationDegrees(
                  activeDrag.startCutPlane.rot[rotationAxis] + snappedDeltaDeg
                ).toFixed(1)
              ),
            },
          })
          requestSceneRender()
          return
        }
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
      if (activeDrag?.keyboardInitiated) {
        return
      }
      if (
        e.pointerType === "mouse" &&
        e.button !== 0 &&
        (activeDrag || surfaceSnapDrag || marqueeState || bevelHandleDragging)
      ) {
        return
      }
      if (surfaceSnapDrag) {
        clearTouchLongPressTracking()
        touchLongPressFired = false
        if (!surfaceSnapDrag.hasMoved) {
          cancelSurfaceSnapDrag()
          return
        }
        const dragState = surfaceSnapDrag
        surfaceSnapDrag = null
        commitRef.current(
          (prev) =>
            prev.map((o) =>
              o.id === dragState.objectId
                ? { ...o, pos: dragState.latestPos, rot: dragState.latestRot }
                : o
            ),
          false
        )
        historyRef.current.past.push(dragState.historyBefore)
        evictPastOverCap(historyRef.current.past, 40)
        disposeFutureStack(historyRef.current.future)
        syncHistFlags()
        onTransformPreviewRef.current?.(null)
        controls.enabled = true
        renderer.domElement.style.cursor = ""
        requestSceneRender()
        return
      }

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
          magneticSnapVisual.clear()
          dragPreviewActiveRef.current = false
        }
        emptyPointerDown = null
        outsideGroupPointerDown = null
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

      if (pendingGearTabClick && e.pointerId === pendingGearTabClick.pointerId) {
        const gearDown = pendingGearTabClick
        pendingGearTabClick = null
        const gearTapTol = e.pointerType === "touch" ? 12 : TAP_MOVE_PX
        if (
          !endedTouchLongPress &&
          !touchPinchActive &&
          Math.hypot(e.clientX - gearDown.x, e.clientY - gearDown.y) <= gearTapTol
        ) {
          setPlateSettingsOpen((v) => !v)
          return
        }
      }
      if (pendingArrangeTabClick && e.pointerId === pendingArrangeTabClick.pointerId) {
        const arrangeDown = pendingArrangeTabClick
        pendingArrangeTabClick = null
        const arrangeTapTol = e.pointerType === "touch" ? 12 : TAP_MOVE_PX
        if (
          !endedTouchLongPress &&
          !touchPinchActive &&
          Math.hypot(e.clientX - arrangeDown.x, e.clientY - arrangeDown.y) <= arrangeTapTol
        ) {
          onAutoArrangePlateRef.current?.()
          return
        }
      }

      if (sceneRef.current?.toolMode === "measure") {
        return
      }

      if (bevelHandleDragging) {
        bevelHandleDragging = false
        controls.enabled = true
        renderer.domElement.style.cursor = ""
        bevelHandlersRef.current.endBevelHandleDrag()
        if (e.pointerType !== "touch") {
          setBevelLabelFocusToken((n) => n + 1)
        }
        return
      }

      if (bevelPointerDown && e.pointerId === bevelPointerDown.pointerId) {
        const down = bevelPointerDown
        bevelPointerDown = null
        if (down.hitEdge) {
          controls.enabled = true
        }
        if (
          !endedTouchLongPress &&
          !touchPinchActive &&
          Math.hypot(e.clientX - down.x, e.clientY - down.y) <= TAP_MOVE_PX
        ) {
          const hitEdge = bevelHandlersRef.current.handleBevelTap(
            e.clientX,
            e.clientY,
            down.isTouch,
            e.altKey || down.altKey,
            e.shiftKey || down.shiftKey
          )
          if (hitEdge && !down.isTouch) {
            setBevelLabelFocusToken((n) => n + 1)
          }
          if (!hitEdge) {
            updateRay(e)
            const hits = withFirstHitOnly(raycaster, () =>
              raycaster.intersectObjects(getInteractiveMeshes(), false)
            )
            const rawHitId = hits[0]?.object.userData?.objId as string | undefined
            if (rawHitId) {
              const objs = sceneRef.current?.latestObjects || []
              const folderId = sceneRef.current?.currentFolderId ?? null
              const clickedId = selectTargetInFolder(objs, rawHitId, folderId)
              const curSel = selectedIdsLiveRef.current
              if (clickedId && !(curSel.length === 1 && curSel[0] === clickedId)) {
                applySelectedIds([clickedId])
              }
            } else if (selectedIdsLiveRef.current.length > 0) {
              applySelectedIds([])
            }
          }
        }
        controls.enabled = true
        return
      }

      if (outsideGroupPointerDown && e.pointerId === outsideGroupPointerDown.pointerId) {
        const down = outsideGroupPointerDown
        outsideGroupPointerDown = null
        if (
          !endedTouchLongPress &&
          !touchPinchActive &&
          Math.hypot(e.clientX - down.x, e.clientY - down.y) <= TAP_MOVE_PX
        ) {
          const st = sceneRef.current as InternalSceneHandle | null
          if (st?.isEditingGroup) {
            void exitGroupIsolationRef.current([down.rawHitId])
          } else if (st?.currentFolderId) {
            const objs = st.latestObjects || []
            const exitTarget = resolveOutsideGroupClickTarget(
              objs,
              st.currentFolderId,
              down.rawHitId
            )
            st.currentFolderId = exitTarget.folderId
            st.setCurrentFolderId(exitTarget.folderId)
            applySelectedIds(exitTarget.selectedId ? [exitTarget.selectedId] : [])
          }
        }
        return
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
        const finishedScaleDrag = activeDrag.scaleDrag
        const dragDistPx = Math.hypot(
          e.clientX - activeDrag.startScreenX,
          e.clientY - activeDrag.startScreenY
        )
        const wasCornerClick = Boolean(finishedScaleDrag) && dragDistPx < 5
        activeDrag = null
        activeDragRef.current = null
        magneticSnapVisual.clear()
        if (wasCornerClick) {
          const focusCornerInput = (attempt = 0) => {
            const callout = calloutGeomRef.current
            if (!callout || callout.labelOnly || !callout.edges.length) {
              if (attempt < 3) requestAnimationFrame(() => focusCornerInput(attempt + 1))
              return
            }
            const preferredAxis =
              callout.edges.find((item) => item.axis === "x")?.axis ??
              callout.edges[0].axis
            const input = cornerDimInputRefs.current[preferredAxis]
            if (input) {
              input.focus()
              input.select()
            } else if (attempt < 3) {
              requestAnimationFrame(() => focusCornerInput(attempt + 1))
            }
          }
          requestAnimationFrame(() => focusCornerInput(0))
        }
      }
    }

    const onPointerCancel = (e: PointerEvent) => {
      if (surfaceSnapDrag) {
        cancelSurfaceSnapDrag()
      }
      if (pendingGearTabClick && e.pointerId === pendingGearTabClick.pointerId) {
        pendingGearTabClick = null
      }
      if (pendingArrangeTabClick && e.pointerId === pendingArrangeTabClick.pointerId) {
        pendingArrangeTabClick = null
      }

      if (bevelHandleDragging) {
        bevelHandleDragging = false
        controls.enabled = true
        renderer.domElement.style.cursor = ""
        bevelHandlersRef.current.endBevelHandleDrag()
      }
      if (bevelPointerDown && e.pointerId === bevelPointerDown.pointerId) {
        if (bevelPointerDown.hitEdge) {
          controls.enabled = true
        }
        bevelPointerDown = null
      }
      if (outsideGroupPointerDown && e.pointerId === outsideGroupPointerDown.pointerId) {
        outsideGroupPointerDown = null
      }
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

    const restoreActiveDragTransforms = (
      drag: NonNullable<typeof activeDrag>
    ) => {
      commitRef.current(
        (objs) =>
          objs.map((o) => {
            const st = drag.startTransforms[o.id]
            return st
              ? {
                  ...o,
                  pos: { ...st.pos },
                  rot: { ...st.rot },
                  scale: { ...st.scale },
                }
              : o
          }),
        false
      )
      onTransformPreviewRef.current?.(null)
    }

    const resetAxisDragUiFlags = () => {
      cornerUiRef.current.draggingMoveAxis = false
      cornerUiRef.current.draggingScaleGizmo = false
      cornerUiRef.current.draggingRigScale = false
      cornerUiRef.current.draggingRotateAxis = false
      cornerUiRef.current.pinnedId = null
      cornerUiRef.current.editing = null
      cornerUiRef.current.moveAxisSession = null
      cornerUiRef.current.rotateAxisSession = null
      cornerUiRef.current.scaleGizmoSession = null
    }

    const cancelKeyboardAxisDrag = () => {
      if (!activeDrag?.keyboardInitiated) return
      const drag = activeDrag
      activeDrag = null
      activeDragRef.current = null
      flushDragCommit()
      restoreScaleBevelSwaps()
      dragPreviewActiveRef.current = false
      restoreActiveDragTransforms(drag)
      disposeEditorSnapshot(drag.snapshot)
      resetAxisDragUiFlags()
      keyboardAxisGuideLine.visible = false
      magneticSnapVisual.clear()
      controls.enabled = true
      renderer.domElement.style.cursor = ""
      requestSceneRender()
    }

    const commitKeyboardAxisDrag = (recordHistory = true) => {
      if (!activeDrag?.keyboardInitiated) return
      const drag = activeDrag
      const hasPending = flushDragCommit()
      if (recordHistory) {
        const latestPrimary = sceneRef.current?.latestObjects.find(
          (o) => o.id === drag.ids[0]
        )
        const startPrimary = drag.startTransforms[drag.ids[0]]
        const moved =
          hasPending ||
          Boolean(
            latestPrimary &&
              startPrimary &&
              (Math.abs(latestPrimary.pos.x - startPrimary.pos.x) > 1e-4 ||
                Math.abs(latestPrimary.pos.y - startPrimary.pos.y) > 1e-4 ||
                Math.abs(latestPrimary.pos.z - startPrimary.pos.z) > 1e-4 ||
                Math.abs(latestPrimary.rot.x - startPrimary.rot.x) > 1e-4 ||
                Math.abs(latestPrimary.rot.y - startPrimary.rot.y) > 1e-4 ||
                Math.abs(latestPrimary.rot.z - startPrimary.rot.z) > 1e-4 ||
                Math.abs(latestPrimary.scale.sx - startPrimary.scale.sx) > 1e-4 ||
                Math.abs(latestPrimary.scale.sy - startPrimary.scale.sy) > 1e-4 ||
                Math.abs(latestPrimary.scale.sz - startPrimary.scale.sz) > 1e-4)
          )
        if (moved) {
          historyRef.current.past.push(drag.snapshot)
          evictPastOverCap(historyRef.current.past, 40)
          disposeFutureStack(historyRef.current.future)
          historyRef.current.future = []
          syncHistFlags()
        } else {
          disposeEditorSnapshot(drag.snapshot)
        }
      } else {
        disposeEditorSnapshot(drag.snapshot)
      }
      resetAxisDragUiFlags()
      restoreScaleBevelSwaps()
      if (dragPreviewActiveRef.current) {
        const latestObjects = sceneRef.current?.latestObjects
        if (latestObjects) commitRef.current(() => latestObjects, false)
        dragPreviewActiveRef.current = false
        onTransformPreviewRef.current?.(null)
      }
      activeDrag = null
      activeDragRef.current = null
      keyboardAxisGuideLine.visible = false
      magneticSnapVisual.clear()
      controls.enabled = true
      renderer.domElement.style.cursor = ""
      requestSceneRender()
    }

    cancelKeyboardAxisDragRef.current = cancelKeyboardAxisDrag
    finishKeyboardAxisDragRef.current = (recordHistory = false) => {
      if (activeDrag?.keyboardInitiated) {
        commitKeyboardAxisDrag(recordHistory)
      }
    }

    const onKeyboardAxisKeyDown = (e: KeyboardEvent) => {
      if (!activeDrag?.keyboardInitiated) return
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopPropagation()
        cancelKeyboardAxisDrag()
        return
      }
      if (e.key === "Enter") {
        const hasDraft = Object.values(dimDraftRef.current).some(
          (v) => v !== undefined && v !== ""
        )
        if (!hasDraft) {
          e.preventDefault()
          e.stopPropagation()
          commitKeyboardAxisDrag(true)
        }
      }
    }

    const dom = renderer.domElement
    dom.addEventListener("contextmenu", onContextMenu)
    dom.addEventListener("dblclick", onDoubleClick)
    dom.addEventListener("pointerdown", onTouchPinchGuardDown, { capture: true })
    dom.addEventListener("pointerdown", onMiddleShiftPanDown, { capture: true })
    dom.addEventListener("pointerdown", onPointerDown, { capture: true })
    dom.addEventListener("pointercancel", onPointerCancel)
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointerup", onTouchPinchGuardEnd, { capture: true })
    window.addEventListener("pointercancel", onTouchPinchGuardEnd, { capture: true })
    window.addEventListener("keydown", onKeyboardAxisKeyDown, true)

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
      if (
        sceneRef.current?.toolMode === "cut" &&
        sceneRef.current?.cutPlaneState &&
        activeDrag?.startCutPlane &&
        activeDrag?.moveAxis
      ) {
        const cur = sceneRef.current.cutPlaneState.pos
        const stp = activeDrag.startCutPlane.pos
        return new THREE.Vector3(cur.x - stp.x, cur.y - stp.y, cur.z - stp.z).dot(
          activeDrag.moveAxis
        )
      }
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
      if (sceneRef.current?.toolMode === "cut" && sceneRef.current?.cutPlaneState) {
        return wrapRotationDegrees(sceneRef.current.cutPlaneState.rot[axis])
      }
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
        const hostRect = host.getBoundingClientRect()
        const canvasRect = renderer.domElement.getBoundingClientRect()
        const pt = projectHandleCalloutLabel(
          tipWorld,
          axisDir,
          activeCam,
          canvasRect.width,
          canvasRect.height,
          {
            originX: canvasRect.left - hostRect.left,
            originY: canvasRect.top - hostRect.top,
            ndc,
          }
        )
        return pt ? { labelX: pt.labelX, labelY: pt.labelY } : null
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
      const BASE_DIM_OFFSET_PX = 34
      const edges: DimEdgeView[] = []
      for (const edge of measured) {
        const boxStart = project(edge.boxStart)
        const boxEnd = project(edge.boxEnd)
        const start = project(edge.start)
        const mid = project(edge.mid)
        if (boxStart.behind || boxEnd.behind || mid.behind) continue
        const extra = dimOffsetPxRef.current[edge.axis] ?? 0
        const targetPx = Math.max(10, BASE_DIM_OFFSET_PX + extra)
        const dx = start.x - boxStart.x
        const dy = start.y - boxStart.y
        const len = Math.hypot(dx, dy)
        const ux = len > 1e-3 ? dx / len : 0
        const uy = len > 1e-3 ? dy / len : 0
        const x1 = boxStart.x + ux * targetPx
        const y1 = boxStart.y + uy * targetPx
        const x2 = boxEnd.x + ux * targetPx
        const y2 = boxEnd.y + uy * targetPx
        const boxMidX = (boxStart.x + boxEnd.x) * 0.5
        const boxMidY = (boxStart.y + boxEnd.y) * 0.5
        edges.push({
          axis: edge.axis,
          length: lengthToDisplay(edge.length, lengthUnitRef.current),
          color: TRANSFORM_AXIS_CSS[edge.axis],
          ex1: boxStart.x,
          ey1: boxStart.y,
          ex2: boxEnd.x,
          ey2: boxEnd.y,
          x1,
          y1,
          x2,
          y2,
          lx: boxMidX + ux * targetPx,
          ly: boxMidY + uy * targetPx,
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
    let overlaysUpdatedThisFrame = false
    const onControlsCalloutChange = () => {
      overlaysUpdatedThisFrame = true
      publishCornerCallout()
    }
    const onControlsMeasureChange = () => {
      overlaysUpdatedThisFrame = true
      publishMeasureOverlayRef.current?.()
    }
    controls.addEventListener("change", onControlsCalloutChange)
    controls.addEventListener("change", onControlsMeasureChange)

    animateImpl = () => {
      raf = 0
      overlaysUpdatedThisFrame = false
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
      const dragActive =
        Boolean(activeDrag) ||
        dragPreviewActiveRef.current ||
        Boolean(surfaceSnapDrag)
      const placementActive = Boolean(placementPreviewRef.current)
      const needsRender =
        sceneChanged ||
        cameraMoved ||
        controlsInteracting ||
        controls.autoRotate ||
        dragActive ||
        placementActive
      transformRig.update(activeCam)
      if (surfaceSnapDrag && surfaceSnapDrag.hasMoved) {
        const frame = transformRig.getFrame()
        gizmoCtrl.root.position.copy(frame.center)
        gizmoCtrl.root.quaternion.copy(frame.quaternion)
        const now = performance.now()
        if (now - transformPreviewSentAtRef.current > 48) {
          transformPreviewSentAtRef.current = now
          onTransformPreviewRef.current?.({
            id: surfaceSnapDrag.objectId,
            pos: surfaceSnapDrag.latestPos,
            rot: surfaceSnapDrag.latestRot,
            scale: surfaceSnapDrag.originalObj.scale,
          })
        }
      } else if (dragPreviewActiveRef.current && activeDrag) {
        if (sceneRef.current?.toolMode === "cut" && sceneRef.current?.cutPlaneState) {
          const cp = sceneRef.current.cutPlaneState
          gizmoCtrl.root.position.set(cp.pos.x * 10, cp.pos.y * 10, cp.pos.z * 10)
          gizmoCtrl.root.quaternion.copy(cutPlaneQuaternion(cp.rot))
        } else {
          const frame = transformRig.getFrame()
          gizmoCtrl.root.position.copy(frame.center)
          gizmoCtrl.root.quaternion.copy(frame.quaternion)
        }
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
      const currentSelectedIds = (sceneRef.current?.selectedIds ?? []) as string[]
      const mirrorPrev = mirrorPreviewRef.current
      let mirrorGhostKey = ""
      if (mirrorPrev && currentSelectedIds.length >= 1) {
        const parts: string[] = [
          mirrorPrev.mode,
          mirrorPrev.axis,
          mirrorPrev.space ?? "local",
        ]
        for (const id of currentSelectedIds) {
          const srcObj = objectMap.get(id) || meshMap.get(id)
          if (!srcObj) continue
          srcObj.updateMatrixWorld(true)
          const el = srcObj.matrixWorld.elements
          parts.push(
            id,
            el[0].toFixed(2),
            el[5].toFixed(2),
            el[10].toFixed(2),
            el[12].toFixed(2),
            el[13].toFixed(2),
            el[14].toFixed(2),
            el[1].toFixed(2),
            el[2].toFixed(2),
            el[4].toFixed(2),
            el[6].toFixed(2),
            el[8].toFixed(2),
            el[9].toFixed(2)
          )
          srcObj.traverse((ch) => {
            if ((ch as THREE.Mesh).isMesh) {
              parts.push((ch as THREE.Mesh).geometry.uuid)
            }
          })
        }
        mirrorGhostKey = parts.join(":")
      }
      if (mirrorGhostKey !== lastMirrorGhostKey) {
        lastMirrorGhostKey = mirrorGhostKey
        mirrorGhostGroup.clear()
        for (const mat of mirrorGhostMaterials) mat.dispose()
        mirrorGhostMaterials.length = 0
        for (const [m, saved] of mirrorDimmedMeshes) {
          const mat = m.material as THREE.Material & {
            transparent: boolean
            opacity: number
            depthWrite: boolean
          }
          if (mat && typeof mat.opacity === "number") {
            mat.transparent = saved.transparent
            mat.opacity = saved.opacity
            mat.depthWrite = saved.depthWrite
            mat.needsUpdate = true
          }
        }
        mirrorDimmedMeshes.clear()
        if (mirrorPrev && currentSelectedIds.length >= 1) {
          if (prevGizmoVisibleForMirror === null) {
            prevGizmoVisibleForMirror = gizmoCtrl.root.visible
          }
          gizmoCtrl.root.visible = false
          const ax = mirrorPrev.axis
          const ghostMat = alignGhostMaterial.clone()
          ghostMat.side = THREE.DoubleSide
          ghostMat.opacity = 0.42
          ghostMat.depthTest = false
          mirrorGhostMaterials.push(ghostMat)
          for (const id of currentSelectedIds) {
            const srcObj = objectMap.get(id) || meshMap.get(id)
            if (!srcObj) continue
            srcObj.traverse((ch) => {
              if ((ch as THREE.Mesh).isMesh) {
                const m = ch as THREE.Mesh
                const mat = m.material as THREE.Material & {
                  transparent: boolean
                  opacity: number
                  depthWrite: boolean
                }
                if (
                  mat &&
                  !Array.isArray(m.material) &&
                  typeof mat.opacity === "number" &&
                  !mirrorDimmedMeshes.has(m)
                ) {
                  mirrorDimmedMeshes.set(m, {
                    transparent: mat.transparent,
                    opacity: mat.opacity,
                    depthWrite: mat.depthWrite,
                  })
                  mat.transparent = true
                  mat.opacity = Math.min(mat.opacity, 0.3)
                  mat.depthWrite = false
                  mat.needsUpdate = true
                }
              }
            })
            srcObj.updateMatrixWorld(true)

            if (mirrorPrev.space === "global") {
              const worldBox = new THREE.Box3().setFromObject(srcObj)
              const crossesZero =
                mirrorPrev.mode === "mirror" &&
                !worldBox.isEmpty() &&
                worldBox.min[ax] < -1e-4 &&
                worldBox.max[ax] > 1e-4
              const mirrorRoot = new THREE.Group()
              mirrorRoot.scale.set(
                ax === "x" ? -1 : 1,
                ax === "y" ? -1 : 1,
                ax === "z" ? -1 : 1
              )
              const mirrorMat = ghostMat.clone()
              mirrorGhostMaterials.push(mirrorMat)
              if (crossesZero) {
                const planeNormal = new THREE.Vector3(
                  ax === "x" ? -1 : 0,
                  ax === "y" ? -1 : 0,
                  ax === "z" ? -1 : 0
                )
                mirrorMat.clippingPlanes = [new THREE.Plane(planeNormal, 0)]
              }
              srcObj.traverse((ch) => {
                if ((ch as THREE.Mesh).isMesh) {
                  const m = ch as THREE.Mesh
                  const gMesh = new THREE.Mesh(m.geometry, mirrorMat)
                  gMesh.renderOrder = 25
                  gMesh.matrixAutoUpdate = false
                  gMesh.matrix.copy(m.matrixWorld)
                  mirrorRoot.add(gMesh)
                }
              })
              mirrorGhostGroup.add(mirrorRoot)
              if (mirrorPrev.mode === "mirror") {
                const origMat = ghostMat.clone()
                mirrorGhostMaterials.push(origMat)
                if (crossesZero) {
                  const keepNormal = new THREE.Vector3(
                    ax === "x" ? 1 : 0,
                    ax === "y" ? 1 : 0,
                    ax === "z" ? 1 : 0
                  )
                  origMat.clippingPlanes = [new THREE.Plane(keepNormal, 0)]
                }
                const origRoot = new THREE.Group()
                srcObj.traverse((ch) => {
                  if ((ch as THREE.Mesh).isMesh) {
                    const m = ch as THREE.Mesh
                    const gMesh = new THREE.Mesh(m.geometry, origMat)
                    gMesh.renderOrder = 25
                    gMesh.matrixAutoUpdate = false
                    gMesh.matrix.copy(m.matrixWorld)
                    origRoot.add(gMesh)
                  }
                })
                mirrorGhostGroup.add(origRoot)
              }
              continue
            }

            const localBox = new THREE.Box3()
            srcObj.traverse((ch) => {
              if ((ch as THREE.Mesh).isMesh) {
                const m = ch as THREE.Mesh
                if (!m.geometry.boundingBox) m.geometry.computeBoundingBox()
                if (m.geometry.boundingBox) {
                  localBox.union(m.geometry.boundingBox)
                }
              }
            })
            if (localBox.isEmpty()) continue
            const localCenter = new THREE.Vector3()
            localBox.getCenter(localCenter)
            const localSize = new THREE.Vector3()
            localBox.getSize(localSize)

            const wrapper = new THREE.Group()
            wrapper.applyMatrix4(srcObj.matrixWorld)

            const flipPivot = new THREE.Group()
            flipPivot.position.copy(localCenter)
            flipPivot.scale.set(
              ax === "x" ? -1 : 1,
              ax === "y" ? -1 : 1,
              ax === "z" ? -1 : 1
            )
            const innerPivot = new THREE.Group()
            innerPivot.position.copy(localCenter).negate()
            flipPivot.add(innerPivot)
            wrapper.add(flipPivot)

            const invSrcWorld = srcObj.matrixWorld.clone().invert()
            const meshMat =
              mirrorPrev.mode === "mirror" ? ghostMat.clone() : ghostMat
            if (meshMat !== ghostMat) mirrorGhostMaterials.push(meshMat)
            if (mirrorPrev.mode === "mirror") {
              const planeNormal = new THREE.Vector3(
                ax === "x" ? -1 : 0,
                ax === "y" ? -1 : 0,
                ax === "z" ? -1 : 0
              )
              const clipPlane = new THREE.Plane(
                planeNormal,
                localCenter[ax]
              ).applyMatrix4(srcObj.matrixWorld)
              meshMat.clippingPlanes = [clipPlane]
            }
            srcObj.traverse((ch) => {
              if ((ch as THREE.Mesh).isMesh) {
                const m = ch as THREE.Mesh
                const gMesh = new THREE.Mesh(m.geometry, meshMat)
                gMesh.renderOrder = 25
                const relMat = invSrcWorld.clone().multiply(m.matrixWorld)
                gMesh.position.setFromMatrixPosition(relMat)
                gMesh.quaternion.setFromRotationMatrix(relMat)
                gMesh.scale.setFromMatrixScale(relMat)
                innerPivot.add(gMesh)
              }
            })

            mirrorGhostGroup.add(wrapper)

            if (mirrorPrev.mode === "mirror") {
              const keepMat = ghostMat.clone()
              mirrorGhostMaterials.push(keepMat)
              const keepNormal = new THREE.Vector3(
                ax === "x" ? 1 : 0,
                ax === "y" ? 1 : 0,
                ax === "z" ? 1 : 0
              )
              const keepPlane = new THREE.Plane(
                keepNormal,
                -localCenter[ax]
              ).applyMatrix4(srcObj.matrixWorld)
              keepMat.clippingPlanes = [keepPlane]
              const keepWrapper = new THREE.Group()
              keepWrapper.applyMatrix4(srcObj.matrixWorld)
              srcObj.traverse((ch) => {
                if ((ch as THREE.Mesh).isMesh) {
                  const m = ch as THREE.Mesh
                  const gMesh = new THREE.Mesh(m.geometry, keepMat)
                  gMesh.renderOrder = 25
                  const relMat = invSrcWorld.clone().multiply(m.matrixWorld)
                  gMesh.position.setFromMatrixPosition(relMat)
                  gMesh.quaternion.setFromRotationMatrix(relMat)
                  gMesh.scale.setFromMatrixScale(relMat)
                  keepWrapper.add(gMesh)
                }
              })
              mirrorGhostGroup.add(keepWrapper)
            }
          }
        } else if (prevGizmoVisibleForMirror !== null) {
          gizmoCtrl.root.visible = prevGizmoVisibleForMirror
          prevGizmoVisibleForMirror = null
        }
      }
      if (mirrorPrev && currentSelectedIds.length >= 1) {
        gizmoCtrl.root.visible = false
      }
      const alignPrev = alignPreviewRef.current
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
            const box = computeMeasureMeshBox(srcObj, new THREE.Box3())
            if (box.isEmpty()) continue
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
              const guideZ = globalBox.min.z <= 0.2 ? 0.25 : globalBox.min.z
              if (axis === "x") {
                guideVerts.push(
                  targetVal, globalBox.min.y - pad, guideZ,
                  targetVal, globalBox.max.y + pad, guideZ
                )
              } else if (axis === "y") {
                guideVerts.push(
                  globalBox.min.x - pad, targetVal, guideZ,
                  globalBox.max.x + pad, targetVal, guideZ
                )
              } else {
                guideVerts.push(
                  globalBox.min.x - pad, globalBox.min.y, targetVal,
                  globalBox.max.x + pad, globalBox.min.y, targetVal
                )
              }
              for (const { obj, box } of entries) {
                const curVal =
                  mode === "min"
                    ? box.min[axis]
                    : mode === "max"
                      ? box.max[axis]
                      : (box.min[axis] + box.max[axis]) / 2
                const deltaMm = targetVal - curVal
                if (Math.abs(deltaMm) < 0.01) continue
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
                axis === "x" ? 0xeb9090 : axis === "y" ? 0x78d896 : 0x55b3f5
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
          const box = computeMeasureMeshBox(srcObj, new THREE.Box3())
          if (box.isEmpty()) continue
          boxes.push(box)
          globalBox.union(box)
        }
        if (boxes.length >= 2) {
          const tick = 10
          const baseZ = globalBox.min.z <= 0.2 ? 0.25 : globalBox.min.z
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
              dot.renderOrder = 22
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
              xTicks.renderOrder = 22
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
              yTicks.renderOrder = 22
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
              zTicks.renderOrder = 22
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
        if (preview.isHole) {
          placementGhostMaterial.color.set("#F87171")
          placementGhostMaterial.emissive.set("#7F1D1D")
          placementGhostMaterial.opacity = 0.44
        } else {
          const accentColor = themeColorsRef.current.accentBorder
          placementGhostMaterial.color.set(accentColor)
          placementGhostMaterial.emissive.set(accentColor)
          placementGhostMaterial.opacity = 0.42
        }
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
      if (!overlaysUpdatedThisFrame && (needsRender || cameraMoved)) {
        publishCornerCallout()
        publishMeasureOverlayRef.current?.()
      }
      gizmoCtrl.updatePerspectiveOrientation(activeCam)
      {
        const selIds = sceneRef.current?.selectedIds || []
        const stMode = sceneRef.current?.toolMode
        const canShowSnapCube =
          selIds.length === 1 &&
          stMode !== "measure" &&
          stMode !== "cut" &&
          !sceneRef.current?.layOnFaceMode &&
          !sceneRef.current?.isEditingVector &&
          !sceneRef.current?.isEditingGroup
        let showedSnapCube = false
        if (canShowSnapCube) {
          const selObj = (sceneRef.current?.latestObjects || []).find(
            (o) => o.id === selIds[0]
          )
          const selMesh = selObj ? meshMap.get(selObj.id) : undefined
          if (selObj && isTextSceneObject(selObj) && selObj.visible && selMesh) {
            selMesh.updateMatrixWorld(true)
            if (!selMesh.geometry.boundingBox) selMesh.geometry.computeBoundingBox()
            if (selMesh.geometry.boundingBox && !selMesh.geometry.boundingBox.isEmpty()) {
              _textSnapBox3
                .copy(selMesh.geometry.boundingBox)
                .applyMatrix4(selMesh.matrixWorld)
            } else {
              _textSnapBox3.makeEmpty()
            }
            if (!_textSnapBox3.isEmpty()) {
              _textSnapBox3.getCenter(_textSnapCenter)
              textSnapCubeMesh.position.copy(_textSnapCenter)
              selMesh.getWorldQuaternion(textSnapCubeMesh.quaternion)
              const dist = activeCam.position.distanceTo(_textSnapCenter)
              const cubeSize = Math.max(1.6, Math.min(200, dist * 0.016))
              textSnapCubeMesh.scale.setScalar(cubeSize)
              textSnapCubeMesh.visible = true
              showedSnapCube = true
            }
          }
        }
        if (!showedSnapCube) {
          textSnapCubeMesh.visible = false
        }
      }
      const snapPulseActive = magneticSnapVisual.tick()
      if (needsRender || snapPulseActive) {
        if (sceneChanged || dragActive || placementActive || renderedRevision === -1) {
          renderer.shadowMap.needsUpdate = true
        }
        renderer.render(scene, activeCam)
        if (sceneChanged) renderedRevision = sceneRevision
      }
      const keepAnimating =
        cameraMoved ||
        controlsInteracting ||
        controls.autoRotate ||
        dragActive ||
        placementActive ||
        snapPulseActive ||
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
          magneticSnapVisual.setColor(accentBorder)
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
        const ghostIds = computeViewportGhostIds(
          nextObjects,
          internalHandle.currentFolderId ?? null,
          internalHandle.editingVectorId ?? null
        )
        const focusDimmedIds = computeToolFocusDimmedIds(
          nextObjects,
          internalHandle.selectedIds,
          internalHandle.toolMode,
          ghostIds
        )
        const visualDimmedIds =
          focusDimmedIds.size > 0
            ? new Set([...ghostIds, ...focusDimmedIds])
            : ghostIds

        const applyToMesh = (mesh: THREE.Mesh | undefined, obj: SceneObject) => {
          if (!mesh) return
          const isGhosted =
            Boolean(obj.isGhostContext) || visualDimmedIds.has(obj.id)
          const objForAppearance = isGhosted
            ? { ...obj, isGhostContext: true }
            : obj
          if (obj.isAssembly) {
            applyAssemblyCsgMeshAppearance(
              mesh,
              objForAppearance,
              nextObjects,
              internalHandle.selectedIds
            )
            if (isGhosted) mesh.renderOrder = 1
            return
          }
          const material = mesh.material
          if (!(material instanceof THREE.MeshStandardMaterial)) return
          applySceneObjectMeshAppearance(
            material,
            mesh.geometry,
            objForAppearance,
            nextObjects,
            internalHandle.selectedIds
          )
          if (isGhosted) mesh.renderOrder = 1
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
              ghostIds: visualDimmedIds,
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
            if (partial.color !== undefined || "materialType" in partial) {
              let pid = next.parentId
              const visitedParents = new Set<string>()
              while (pid && !visitedParents.has(pid)) {
                visitedParents.add(pid)
                const parent = nextObjects.find((item) => item.id === pid)
                if (!parent) break
                const parentEntry = csgPreviewMap.get(parent.id)
                if (parent.isAssembly && parentEntry?.mesh.visible) {
                  onRequestAssemblyCsgRef.current(parent.id, { quiet: true })
                }
                pid = parent.parentId
              }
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
      isEditingVector: false,
      editingVectorId: null as string | null,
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
        const prevTextSnapVis = textSnapCubeMesh.visible
        const prevMagSnapVis = magneticSnapVisual.group.visible
        gizmoCtrl.root.visible = false
        transformRig.root.visible = false
        faceHighlightMesh.visible = false
        textSnapCubeMesh.visible = false
        magneticSnapVisual.group.visible = false
        renderer.shadowMap.needsUpdate = true
        renderer.render(scene, activeCam)
        const blob = await webglRendererToPngBlob(renderer)

        scene.background = prevBg
        renderer.setClearColor(new THREE.Color(themeColorsRef.current.bgHex), 1)
        plateObj.group.visible = prevPlateVis
        refGroup.visible = prevRefVis
        gizmoCtrl.root.visible = prevGizmoVis
        transformRig.root.visible = prevTransformVis
        faceHighlightMesh.visible = prevHighlightVis
        textSnapCubeMesh.visible = prevTextSnapVis
        magneticSnapVisual.group.visible = prevMagSnapVis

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
      isKeyboardAxisTransformActive: () => Boolean(activeDrag?.keyboardInitiated),
      startKeyboardAxisTransform: (
        axisKey: "x" | "y" | "z",
        planeExclude = false
      ) => {
        const curSelIds = selectedIdsLiveRef.current
        const primaryId = curSelIds[curSelIds.length - 1] || null
        if (!primaryId || !(objectMap.get(primaryId) || meshMap.get(primaryId))) {
          return false
        }
        const frame = transformRig.getFrame()
        const pivot = frame.center.clone()
        const cfg = resolveKeyboardAxisConfig(
          sceneRef.current?.toolMode,
          axisKey,
          planeExclude,
          pivot,
          activeCam.position,
          frame.quaternion
        )
        if (!cfg) return false
        if (activeDrag?.keyboardInitiated) {
          const same = activeDrag.axis === cfg.dragAxis
          cancelKeyboardAxisDrag()
          if (same) return true
        }
        const rect = renderer.domElement.getBoundingClientRect()
        const clientX = lastPointerClient.valid ? lastPointerClient.x : rect.left + rect.width / 2
        const clientY = lastPointerClient.valid ? lastPointerClient.y : rect.top + rect.height / 2
        pointer.set(
          ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
          -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
        )
        raycaster.setFromCamera(pointer, activeCam)
        dragPlane.setFromNormalAndCoplanarPoint(cfg.normal, pivot)
        if (!raycaster.ray.intersectPlane(dragPlane, hitPt)) hitPt.copy(pivot)

        const { dragAxis, moveAxis: moveAxisVec, movePlane: movePlaneObj, rotBasis: rotBasisObj, scaleSign } = cfg
        const startAngle = rotBasisObj
          ? Math.atan2(
              hitPt.clone().sub(pivot).dot(rotBasisObj.yDir),
              hitPt.clone().sub(pivot).dot(rotBasisObj.xDir)
            )
          : 0
        const startTransforms = captureStartTransforms(curSelIds)
        const magneticSnap =
          moveAxisVec || movePlaneObj
            ? captureMagneticSnapContext(curSelIds, sceneRef.current?.latestObjects || [], objectMap, meshMap)
            : null
        controls.enabled = false
        setIsTurntable(false)
        cornerUiRef.current.labelScreenAnchor = null

        const scaleDragObj = scaleSign
          ? {
              kind: "face" as const,
              handleId: dragAxis,
              sign: scaleSign,
              center: frame.center.clone(),
              quat: frame.quaternion.clone(),
              hx: frame.hx,
              hy: frame.hy,
              hz: frame.hz,
              baseLengths: { x: (frame.hx * 2) / 10, y: (frame.hy * 2) / 10, z: (frame.hz * 2) / 10 },
            }
          : null

        activeDrag = {
          axis: dragAxis,
          ids: [...curSelIds],
          snapshot: captureDragSnapshot(),
          pivotWorld: pivot.clone(),
          startHit: hitPt.clone(),
          startScreenX: clientX,
          startScreenY: clientY,
          startTransforms,
          startAngle,
          lastRotateAngle: startAngle,
          accumulatedRotateAngle: 0,
          scaleDrag: scaleDragObj,
          moveAxis: moveAxisVec,
          movePlane: movePlaneObj ? { axisA: movePlaneObj.axisA, axisB: movePlaneObj.axisB } : null,
          rotBasis: rotBasisObj,
          startCutPlane: null,
          magneticSnap,
          keyboardInitiated: true,
        }
        dragPreviewActiveRef.current = false
        activeDragRef.current = activeDrag

        if (moveAxisVec && (dragAxis === "mx" || dragAxis === "my" || dragAxis === "mz")) {
          const pin = MOVE_GIZMO_TO_PIN[dragAxis]
          cornerUiRef.current.pinnedId = pin
          cornerUiRef.current.editing = null
          cornerUiRef.current.draggingMoveAxis = true
          clearAxisDraft(MOVE_PIN_TO_AXIS[pin])
          cornerUiRef.current.moveAxisSession = {
            ids: [...curSelIds],
            startTransforms,
            moveAxis: moveAxisVec.clone(),
          }
        } else if (rotBasisObj && (dragAxis === "rx" || dragAxis === "ry" || dragAxis === "rz")) {
          const pin = ROTATE_GIZMO_TO_PIN[dragAxis]
          cornerUiRef.current.pinnedId = pin
          cornerUiRef.current.editing = null
          cornerUiRef.current.draggingRotateAxis = true
          clearAxisDraft(ROTATE_PIN_TO_AXIS[pin])
          cornerUiRef.current.rotateAxisSession = {
            ids: [...curSelIds],
            startTransforms,
            startAngle,
            rotBasis: {
              axis: rotBasisObj.axis.clone(),
              xDir: rotBasisObj.xDir.clone(),
              yDir: rotBasisObj.yDir.clone(),
            },
            gizmoAxis: dragAxis,
            pivotWorld: pivot.clone(),
          }
        } else if (scaleDragObj) {
          const pin = SCALE_GIZMO_TO_PIN[dragAxis]
          if (pin) {
            cornerUiRef.current.pinnedId = pin
            clearAxisDraft(SCALE_PIN_TO_AXIS[pin])
          }
          cornerUiRef.current.draggingScaleGizmo = true
          cornerUiRef.current.scaleGizmoSession = {
            ids: [...curSelIds],
            handleId: dragAxis,
            sign: scaleDragObj.sign.clone(),
            symmetric: false,
          }
        }
        if (cfg.guideDir) {
          const posAttr = keyboardAxisGuideGeom.getAttribute(
            "position"
          ) as THREE.BufferAttribute
          const extent = 5000
          posAttr.setXYZ(
            0,
            pivot.x - cfg.guideDir.x * extent,
            pivot.y - cfg.guideDir.y * extent,
            pivot.z - cfg.guideDir.z * extent
          )
          posAttr.setXYZ(
            1,
            pivot.x + cfg.guideDir.x * extent,
            pivot.y + cfg.guideDir.y * extent,
            pivot.z + cfg.guideDir.z * extent
          )
          posAttr.needsUpdate = true
          keyboardAxisGuideMat.color.set(cfg.guideColor)
          keyboardAxisGuideLine.visible = true
        } else {
          keyboardAxisGuideLine.visible = false
        }
        renderer.domElement.style.cursor = "grabbing"
        requestSceneRender()
        return true
      },
      syncSceneTransforms: (objectsList: SceneObject[]) =>
        syncSceneTransformsRef.current(objectsList),
    }

    sceneRef.current = internalHandle as InternalSceneHandle

    return () => {
      publishCalloutRef.current = null
      flushDragCommit()
      if (surfaceSnapDrag) {
        cancelSurfaceSnapDrag()
      }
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
      controls.removeEventListener("change", onControlsChange)
      controls.removeEventListener("change", updateVectorOverlay)
      controls.removeEventListener("change", onControlsCalloutChange)
      controls.removeEventListener("change", onControlsMeasureChange)
      controls.dispose()
      if (vectorOverlayFrameRef.current !== null) {
        cancelAnimationFrame(vectorOverlayFrameRef.current)
        vectorOverlayFrameRef.current = null
      }
      transformRig.dispose()
      magneticSnapVisual.dispose()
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
      dom.removeEventListener("pointerdown", onTouchPinchGuardDown, { capture: true })
      dom.removeEventListener("pointerdown", onMiddleShiftPanDown, { capture: true })
      dom.removeEventListener("pointerdown", onPointerDown, { capture: true })
      dom.removeEventListener("pointercancel", onPointerCancel)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("keydown", onKeyboardAxisKeyDown, true)
      cancelKeyboardAxisDragRef.current = null
      finishKeyboardAxisDragRef.current = null
      scene.remove(keyboardAxisGuideLine)
      keyboardAxisGuideGeom.dispose()
      keyboardAxisGuideMat.dispose()
      window.removeEventListener("pointerup", onTouchPinchGuardEnd, { capture: true })
      window.removeEventListener("pointercancel", onTouchPinchGuardEnd, { capture: true })
      dom.removeEventListener("wheel", onDomWheel, { capture: true })
      dom.removeEventListener("webglcontextlost", onWebglContextLost)
      dom.removeEventListener("webglcontextrestored", onWebglContextRestored)
      envTarget?.dispose()
      envTarget = null
      renderer.dispose()
    }
  }, [flushDragCommit])

  React.useEffect(() => {
    sceneRef.current?.updateThemeColors?.({
      background: bgHex,
      accentBorder,
    })
    requestViewportRender()
  }, [bgHex, accentBorder, sceneRef, requestViewportRender])

  // Update build plate grid dimensions
  React.useEffect(() => {
    const st = sceneRef.current as InternalSceneHandle | null
    if (!st) return
    st.plateObj?.updateDimensions(gridSizeCm, gridStepCm, gridDepthCm)
    const bedShadowPlane = st.plateObj?.group.getObjectByName("bed_shadow_plane")
    if (bedShadowPlane) {
      bedShadowPlane.scale.set(gridSizeCm * 10, gridDepthCm * 10, 1)
    }
    st.plateObj?.setAxisVisibility(plateAxes)
    st.refGroup?.position.set(0, (gridDepthCm * 10) / 2 + 55, 0)
    requestViewportRender()
  }, [gridSizeCm, gridDepthCm, gridStepCm, plateAxes, requestViewportRender])

  React.useEffect(() => {
    const st = sceneRef.current as InternalSceneHandle | null
    if (!st) return
    st.plateObj?.updateName(plateName)
    requestViewportRender()
  }, [plateName, requestViewportRender])

  React.useEffect(() => {
    const st = sceneRef.current as InternalSceneHandle | null
    if (!st) return
    st.plateObj?.updatePrinterLabel(printerLabel)
    requestViewportRender()
  }, [printerLabel, requestViewportRender])

  // Sync Lay on Face mode
  React.useEffect(() => {
    const st = sceneRef.current as InternalSceneHandle | null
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
    setGlobalOverhangOverlay(showOverhangs, overhangAngleDeg)
    if (showOverhangs) {
      const st = sceneRef.current as InternalSceneHandle | null
      if (st) {
        const enableMat = (mesh: THREE.Mesh) => {
          const materials = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material]
          for (const mat of materials) {
            if (mat instanceof THREE.MeshStandardMaterial) {
              setMaterialOverhangEligible(mat, mat.userData.overhangEligible !== false)
            }
          }
        }
        for (const mesh of st.meshMap.values()) enableMat(mesh)
        for (const entry of st.csgPreviewMap.values()) enableMat(entry.mesh)
      }
    }
    requestViewportRender()
  }, [showOverhangs, overhangAngleDeg, sceneRef, requestViewportRender])

  React.useEffect(() => {
    const st = sceneRef.current as InternalSceneHandle | null
    if (!st) return
    if (customRefModel?.geometry) {
      disposeRefGroupChildren(st.refGroup, false)
      st.refGroup.add(
        new THREE.Mesh(
          customRefModel.geometry,
          new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.48, flatShading: true })
        )
      )
      requestViewportRender()
      return
    }
    disposeRefGroupChildren(st.refGroup, true)
    st.refGroup.add(createBananaMesh(bananaCm))
    requestViewportRender()
  }, [
    customRefModel,
    bananaCm,
    requestViewportRender,
  ])

  // Sync viewport flags
  React.useEffect(() => {
    const st = sceneRef.current as InternalSceneHandle | null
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
    st.editingVectorId = editingVectorId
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
    st.cutPlaneState = cutPlaneState
    st.onCutPlaneChange = onCutPlaneChange
    if (toolMode === "transform") {
      st.gizmoCtrl.root.visible = false
      st.transformRig.setVisible(st.transformRig.hasTargets())
    } else if (toolMode === "cut" && (cutToolMode === "curve" || cutToolMode === "line" || cutToolMode === "section")) {
      st.transformRig.setHovered(null)
      st.transformRig.setVisible(false)
      st.gizmoCtrl.root.visible = false
    } else {
      st.transformRig.setHovered(null)
      st.transformRig.setVisible(false)
      if (st.transformRig.hasTargets()) st.gizmoCtrl.root.visible = true
    }
    requestViewportRender()
  }, [
    toolMode,
    cutToolMode,
    isTurntable,
    showScaleRef,
    marqueeSelectMode,
    currentFolderId,
    setCurrentFolderId,
    navigateFolderBack,
    editingGroupState,
    soloIds,
    soloMode,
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
    const st = sceneRef.current as InternalSceneHandle | null
    if (!st) return
    st.setOrthoMode(isOrtho)
    requestViewportRender()
  }, [isOrtho, requestViewportRender])

  React.useEffect(() => {
    requestViewportRender()
  }, [placementPreview, alignPreview, mirrorPreview, alignMode, requestViewportRender])

  // Sync scene meshes, overlays, and gizmo center
  React.useEffect(() => {
    const st = sceneRef.current as InternalSceneHandle | null
    if (!st) return
    st.selectedIds = selectedIds
    const propsObjects = objectsRef.current
    const objectsToSync = pickObjectsForSceneSync(propsObjects, st.latestObjects)
    st.latestObjects = objectsToSync

    const activeIds = new Set(objectsToSync.map((o) => o.id))
    const selSet = new Set(selectedIds)
    const ghostIds = computeViewportGhostIds(
      objectsToSync,
      currentFolderId,
      editingVectorId
    )
    const { ghostIds: soloGhostIds, hiddenIds: soloHiddenIds } =
      resolveSoloVisibility(objectsToSync, soloIds, soloMode)
    if (soloGhostIds) {
      for (const id of soloGhostIds) ghostIds.add(id)
    }
    const focusDimmedIds = computeToolFocusDimmedIds(
      objectsToSync,
      selectedIds,
      toolMode,
      ghostIds
    )
    const visualDimmedIds =
      focusDimmedIds.size > 0
        ? new Set([...ghostIds, ...focusDimmedIds])
        : ghostIds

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
        mesh.traverse((child: THREE.Object3D) => {
          if (
            child.name === "clip_solid_section" ||
            child.parent?.name === "clip_solid_section"
          ) {
            return
          }
          const geomChild = child as THREE.Mesh
          if (geomChild.geometry && geomChild.geometry !== mesh.geometry) {
            geomChild.geometry.dispose()
          }
          if (child !== mesh && geomChild.material) {
            const materials = Array.isArray(geomChild.material)
              ? geomChild.material
              : [geomChild.material]
            for (const mat of materials) mat?.dispose()
          }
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
        const materials = Array.isArray(entry.mesh.material)
          ? entry.mesh.material
          : [entry.mesh.material]
        for (const material of materials) material?.dispose()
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
        let groupNode = st.objectMap.get(obj.id)
        if (!(groupNode instanceof THREE.Group)) {
          if (groupNode) groupNode.parent?.remove(groupNode)
          groupNode = new THREE.Group()
          groupNode.userData = { objId: obj.id, isAssembly: true }
          st.objectMap.set(obj.id, groupNode)
        }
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
          "cavity_edges_overlay",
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

      const mat = mesh.material as THREE.MeshStandardMaterial
      if (mat.vertexColors !== hasVertexColors) {
        mat.vertexColors = hasVertexColors
        mat.needsUpdate = true
      }

      const isGhosted = Boolean(obj.isGhostContext) || ghostIds.has(obj.id)
      const isFocusDimmed = focusDimmedIds.has(obj.id)
      const isDimmed = isGhosted || isFocusDimmed
      const isSel = !isDimmed && selSet.has(obj.id)

      if (isDimmed) {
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

      let cavityOverlay = mesh.getObjectByName("cavity_edges_overlay") as
        | THREE.LineSegments
        | undefined
      const showCavity =
        obj.visible &&
        !isDimmed &&
        !obj.isHole &&
        !isTextSceneObject(obj)
      if (showCavity) {
        if (!cavityOverlay) {
          const edgesGeo = buildCavityEdgesGeometry(
            mesh.geometry,
            20,
            isTextSceneObject(obj)
          )
          const edgesMat = new THREE.LineBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.15,
            depthWrite: false,
          })
          cavityOverlay = new THREE.LineSegments(edgesGeo, edgesMat)
          cavityOverlay.name = "cavity_edges_overlay"
          cavityOverlay.renderOrder = 1
          cavityOverlay.onBeforeRender = () => {
            const parentMat = mesh.material as THREE.MeshStandardMaterial
            edgesMat.clippingPlanes = parentMat.clippingPlanes ?? null
            edgesMat.opacity = parentMat.transparent
              ? Math.min(0.15, parentMat.opacity * 0.25)
              : 0.15
          }
          mesh.add(cavityOverlay)
        }
        cavityOverlay.visible = true
      } else if (cavityOverlay) {
        cavityOverlay.visible = false
      }

      let wireOverlay = mesh.getObjectByName("wireframe_overlay") as
        | THREE.LineSegments
        | undefined
      const topologyMode = showWireframe ? "tri" : showQuads ? "quad" : null
      if (topologyMode && obj.visible && !isGhosted) {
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
        const minWorldZ = computeMinWorldZForGeometry(
          mesh.geometry,
          mesh.matrixWorld
        )
        mesh.userData.minWorldZ = minWorldZ
        mesh.userData.isTouchingBed =
          !obj.isHole && !isGhosted && Math.abs(minWorldZ) <= 0.18
      }
      mesh.castShadow =
        !obj.isHole &&
        !isDimmed &&
        !mesh.userData.isTouchingBed

      const isTouchingBed = Boolean(mesh.visible && mesh.userData.isTouchingBed)
      let bedContact = mesh.getObjectByName("bed_contact") as THREE.Mesh | undefined
      if (isTouchingBed) {
        const e = mesh.matrixWorld.elements
        const contactSig = `${e[0].toFixed(4)}_${e[1].toFixed(4)}_${e[2].toFixed(4)}_${e[4].toFixed(4)}_${e[5].toFixed(4)}_${e[6].toFixed(4)}_${e[8].toFixed(4)}_${e[9].toFixed(4)}_${e[10].toFixed(4)}`
        if (!bedContact) {
          bedContact = new THREE.Mesh(
            buildBottomContactGeometry(
              obj.geometry,
              mesh.matrixWorld,
              mesh.userData.minWorldZ
            ),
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
          bedContact.userData.contactSig = contactSig
          mesh.add(bedContact)
        } else if (bedContact.userData.contactSig !== contactSig) {
          const oldGeom = bedContact.geometry
          bedContact.geometry = buildBottomContactGeometry(
            obj.geometry,
            mesh.matrixWorld,
            mesh.userData.minWorldZ
          )
          bedContact.userData.contactSig = contactSig
          oldGeom.dispose()
        }
        bedContact.visible = true
      } else if (bedContact) {
        bedContact.visible = false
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

    st.scene.updateMatrixWorld(true)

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
          child.visible &&
          !soloHiddenIds?.has(child.id)
      )

      if (!soloHiddenIds?.has(obj.id) && obj.visible && !isAncestorOfCurrent && hasVisibleChild) {
        refreshAssemblyAppearanceInScene(obj.id, objectsToSync, {
          meshMap: st.meshMap,
          objectMap: st.objectMap,
          csgPreviewMap: st.csgPreviewMap,
          assemblyCsgCacheRef,
          selectedIds,
          ghostIds: visualDimmedIds,
          hiddenIds: soloHiddenIds ?? undefined,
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
      const csgPreviewMesh = st.csgPreviewMap.get(obj.id)?.mesh
      if (csgPreviewMesh) {
        let cavityOverlay = csgPreviewMesh.getObjectByName(
          "cavity_edges_overlay"
        ) as THREE.LineSegments | undefined
        if (
          cavityOverlay &&
          cavityOverlay.userData?.sourceGeometry !== csgPreviewMesh.geometry
        ) {
          csgPreviewMesh.remove(cavityOverlay)
          cavityOverlay.geometry.dispose()
          ;(cavityOverlay.material as THREE.Material).dispose()
          cavityOverlay = undefined
        }
        const showCavity =
          csgPreviewMesh.visible &&
          obj.visible &&
          !obj.isGhostContext &&
          !visualDimmedIds.has(obj.id)
        if (showCavity) {
          if (!cavityOverlay) {
            const edgesGeo = buildCavityEdgesGeometry(csgPreviewMesh.geometry, 20)
            const edgesMat = new THREE.LineBasicMaterial({
              color: 0xffffff,
              transparent: true,
              opacity: 0.15,
              depthWrite: false,
            })
            cavityOverlay = new THREE.LineSegments(edgesGeo, edgesMat)
            cavityOverlay.name = "cavity_edges_overlay"
            cavityOverlay.userData.sourceGeometry = csgPreviewMesh.geometry
            cavityOverlay.renderOrder = 1
            cavityOverlay.onBeforeRender = () => {
              const parentMat = (
                Array.isArray(csgPreviewMesh.material)
                  ? csgPreviewMesh.material[0]
                  : csgPreviewMesh.material
              ) as THREE.MeshStandardMaterial
              edgesMat.clippingPlanes = parentMat?.clippingPlanes ?? null
              edgesMat.opacity = parentMat?.transparent
                ? Math.min(0.15, parentMat.opacity * 0.25)
                : 0.15
            }
            csgPreviewMesh.add(cavityOverlay)
          }
          cavityOverlay.visible = true
        } else if (cavityOverlay) {
          cavityOverlay.visible = false
        }
      }
    }

    syncSelectionBracketsInScene({
      objects: objectsToSync,
      selectedIds,
      toolMode,
      meshMap: st.meshMap,
      objectMap: st.objectMap,
      csgPreviewMap: st.csgPreviewMap,
      bracketGeometryCache: bracketGeometryCache.current,
      ghostIds,
    })

    const activeSelected = objectsToSync.filter(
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
      st.transformRig.setTargets(selectedMeshes)
      if (hasValid && !combinedBox.isEmpty()) {
        const showTransform = st.toolMode === "transform"
        const isCutInvalidTarget =
          st.toolMode === "cut" &&
          (cutToolMode === "section" ||
            cutToolMode === "curve" ||
            cutToolMode === "line" ||
            activeSelected.length !== 1 ||
            Boolean(activeSelected[0]?.isAssembly))
        if (st.toolMode === "cut" && st.cutPlaneState && !isCutInvalidTarget) {
          st.gizmoCtrl.root.position.set(
            st.cutPlaneState.pos.x * 10,
            st.cutPlaneState.pos.y * 10,
            st.cutPlaneState.pos.z * 10
          )
          st.gizmoCtrl.root.quaternion.copy(cutPlaneQuaternion(st.cutPlaneState.rot))
        } else if (st.toolMode !== "cut") {
          const frame = st.transformRig.getFrame()
          st.gizmoCtrl.root.position.copy(frame.center)
          st.gizmoCtrl.root.quaternion.copy(frame.quaternion)
        }
        st.gizmoCtrl.root.visible =
          !showTransform &&
          !isCutInvalidTarget &&
          st.toolMode !== "bevel" &&
          !mirrorPreviewRef.current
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
    bevelHandlersRef.current.syncBevelOverlayMatrix()
    arraySyncRef.current()
    requestViewportRender()
  }, [
    sceneStructureRevision,
    objectsRef,
    selectedIds,
    currentFolderId,
    editingVectorId,
    soloIds,
    soloMode,
    showWireframe,
    showQuads,
    toolMode,
    cutToolMode,
    assemblyCsgVersion,
    onRequestAssemblyCsg,
    requestViewportRender,
  ])

  const selectionKey = selectedIds.join("\0")
  React.useEffect(() => {
    const st = sceneRef.current
    if (!st?.renderer) return
    st.renderer.localClippingEnabled = true

    if (!clipHelpersRef.current) {
      const group = new THREE.Group()
      group.name = "clip_preview_helpers"
      st.scene.add(group)
      clipHelpersRef.current = group
    }
    const helperGroup = clipHelpersRef.current
    helperGroup.visible = false
    for (const child of [...helperGroup.children]) {
      if (child instanceof THREE.PlaneHelper) {
        helperGroup.remove(child)
        child.dispose()
      }
    }

    const objectsById = new Map(objects.map((o) => [o.id, o]))
    const selectedSet = new Set(selectedIds)
    const isSectionMode = toolMode === "cut" && cutToolMode === "section"
    const isOtherCutMode = toolMode === "cut" && cutToolMode !== "section"
    const isPlaneCutMode = toolMode === "cut" && cutToolMode === "plane"

    let anyClipApplied = false
    for (const mesh of st.meshMap.values()) {
      const objId = mesh.userData.objId as string | undefined
      const obj = objId ? objectsById.get(objId) : undefined
      const clip = obj?.clipSection
      if (!objId || !hasActiveClipSection(clip)) {
        applyLiveClipPreview(mesh, null)
        continue
      }

      const isSelected = selectedSet.has(objId)
      // Line / curve cut modes work on the real mesh: never show a section preview on any object.
      if (isOtherCutMode && !isPlaneCutMode) {
        applyLiveClipPreview(mesh, null)
        continue
      }
      if (isOtherCutMode && isSelected) {
        if (!isPlaneCutMode) {
          applyLiveClipPreview(mesh, null)
        }
        continue
      }

      mesh.updateMatrixWorld(true)
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
      const meshBox = mesh.geometry.boundingBox
        ? mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)
        : new THREE.Box3()

      const meshPlanes = activeClipPlanesForBox(
        meshBox,
        { enabled: true, x: clip!.x, y: clip!.y, z: clip!.z },
        clipMeshPlaneScratchRef.current
      )
      const planes =
        meshPlanes.length > 0
          ? meshPlanes.map((entry) => entry.plane.clone())
          : null
      const solidMode = !(isSectionMode && isSelected)
      const solidColor =
        solidMode && obj?.color ? new THREE.Color(obj.color) : undefined
      applyLiveClipPreview(mesh, planes, solidMode, solidColor)
      if (planes?.length) anyClipApplied = true
    }

    if (anyClipApplied || isSectionMode) {
      requestViewportRender()
    }
  }, [
    selectedIds,
    objects,
    toolMode,
    cutToolMode,
    sceneRef,
    requestViewportRender,
  ])

  React.useEffect(() => {
    const st = sceneRef.current as InternalSceneHandle | null
    if (!st) return

    const existingGroup = st.scene.getObjectByName("cut_plane_preview_group")
    if (existingGroup) {
      st.scene.remove(existingGroup)
      existingGroup.traverse((child) => {
        if (child instanceof THREE.Mesh || child instanceof THREE.LineLoop) {
          child.geometry.dispose()
          const mats = Array.isArray(child.material) ? child.material : [child.material]
          for (const m of mats) m?.dispose()
        }
      })
    }

    const existingSideB = st.scene.getObjectByName("cut_preview_side_b")
    if (existingSideB) {
      if (existingSideB instanceof THREE.Mesh) {
        applyLiveClipPreview(existingSideB, null)
        const mats = Array.isArray(existingSideB.material)
          ? existingSideB.material
          : [existingSideB.material]
        for (const m of mats) m?.dispose()
      }
      st.scene.remove(existingSideB)
    }

    if (
      toolMode !== "cut" ||
      cutToolMode === "section" ||
      cutToolMode === "curve" ||
      cutToolMode === "line" ||
      !cutPlaneState ||
      selectedIds.length !== 1
    ) {
      const isOtherCutMode = toolMode === "cut" && cutToolMode !== "section"
      const { ghostIds: soloGhostIds, hiddenIds: soloHiddenIds } =
        resolveSoloVisibility(objects, soloIds, soloMode)
      const focusDimmedIds = computeToolFocusDimmedIds(
        objects,
        selectedIds,
        toolMode
      )
      for (const obj of objects) {
        const m = st.meshMap.get(obj.id)
        if (!m) continue
        const isSoloHidden = Boolean(soloHiddenIds?.has(obj.id))
        const isSoloGhosted = Boolean(soloGhostIds?.has(obj.id))
        m.visible = m.userData.__hiddenByOrganicCut
          ? false
          : obj.visible !== false && !isSoloHidden
        const hideClipForCut = isOtherCutMode && selectedIds.includes(obj.id)
        if (hideClipForCut || !hasActiveClipSection(obj.clipSection)) {
          applyLiveClipPreview(m, null)
        }
        const mat = m.material
        const isFocusDimmed = focusDimmedIds.has(obj.id)
        const isDimmed = Boolean(obj.isGhostContext) || isFocusDimmed || isSoloGhosted
        if (mat instanceof THREE.MeshStandardMaterial) {
          if (isDimmed) {
            mat.color.set("#64748B")
            mat.vertexColors = false
            mat.transparent = true
            mat.opacity = 0.22
            mat.depthWrite = false
            m.renderOrder = 1
          } else {
            applySceneObjectMeshAppearance(mat, m.geometry, obj, objects, selectedIds)
          }
          mat.emissive.set(
            obj.isHole && !isDimmed
              ? selectedIds.includes(obj.id)
                ? "#EF4444"
                : "#7F1D1D"
              : "#000000"
          )
          mat.emissiveIntensity =
            obj.isHole && !isDimmed
              ? selectedIds.includes(obj.id)
                ? 0.16
                : 0.12
              : 0
          mat.needsUpdate = true
        }
        const cavityOverlay = m.getObjectByName("cavity_edges_overlay")
        if (cavityOverlay) {
          cavityOverlay.visible =
            obj.visible !== false &&
            !isSoloHidden &&
            !isDimmed &&
            !obj.isHole &&
            !isTextSceneObject(obj)
        }
      }
      if (toolMode === "cut" && (cutToolMode === "section" || cutToolMode === "curve" || cutToolMode === "line")) {
        st.gizmoCtrl.root.visible = false
      }
      reconcileNestedAssemblyPreviews(objects, st.meshMap, st.csgPreviewMap)
      requestViewportRender()
      return
    }

    const targetId = selectedIds[0]
    const targetObj = objects.find((o) => o.id === targetId)
    const mesh = st.meshMap.get(targetId)
    if (!mesh) {
      requestViewportRender()
      return
    }

    const ancestorIds = new Set<string>()
    let pid = targetObj?.parentId ?? null
    while (pid && !ancestorIds.has(pid)) {
      ancestorIds.add(pid)
      pid = objects.find((o) => o.id === pid)?.parentId ?? null
    }
    if (ancestorIds.size > 0) {
      for (const aid of ancestorIds) {
        const entry = st.csgPreviewMap.get(aid)
        if (entry) entry.mesh.visible = false
      }
      for (const o of objects) {
        if (o.isAssembly || o.id === targetId || !o.visible || o.isGhostContext) continue
        let curPid = o.parentId ?? null
        let underAncestor = false
        while (curPid) {
          if (ancestorIds.has(curPid)) {
            underAncestor = true
            break
          }
          curPid = objects.find((p) => p.id === curPid)?.parentId ?? null
        }
        if (!underAncestor) continue
        const siblingMesh = st.meshMap.get(o.id)
        if (siblingMesh) {
          const siblingHidden = Boolean(
            resolveSoloVisibility(objects, soloIds, soloMode).hiddenIds?.has(o.id)
          )
          siblingMesh.visible = !siblingHidden
        }
      }
    }

    mesh.updateMatrixWorld(true)
    mesh.geometry.computeBoundingBox()
    const meshBox = mesh.geometry.boundingBox
      ? mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)
      : new THREE.Box3().setFromObject(mesh)
    const planeQuat = cutPlaneQuaternion(cutPlaneState.rot)
    const planeOrigin = new THREE.Vector3(
      cutPlaneState.pos.x * 10,
      cutPlaneState.pos.y * 10,
      cutPlaneState.pos.z * 10
    )

    // Keep the mode gizmo centered right on the cutting plane origin
    st.gizmoCtrl.root.position.copy(planeOrigin)
    st.gizmoCtrl.root.quaternion.copy(planeQuat)
    st.gizmoCtrl.root.visible = true

    // Size the visual cutting plane tightly to the actual plane-AABB cross-section (+5mm margin per side)
    const planeA = cutPlaneFromState(cutPlaneState)
    const planeB = planeA.clone().negate()

    const pxAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(planeQuat)
    const pyAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(planeQuat)
    const bMin = meshBox.min
    const bMax = meshBox.max
    const boxCorners = [
      new THREE.Vector3(bMin.x, bMin.y, bMin.z),
      new THREE.Vector3(bMax.x, bMin.y, bMin.z),
      new THREE.Vector3(bMax.x, bMax.y, bMin.z),
      new THREE.Vector3(bMin.x, bMax.y, bMin.z),
      new THREE.Vector3(bMin.x, bMin.y, bMax.z),
      new THREE.Vector3(bMax.x, bMin.y, bMax.z),
      new THREE.Vector3(bMax.x, bMax.y, bMax.z),
      new THREE.Vector3(bMin.x, bMax.y, bMax.z),
    ]
    const boxEdges: Array<[number, number]> = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ]
    let minPx = Infinity
    let maxPx = -Infinity
    let minPy = Infinity
    let maxPy = -Infinity
    const tmpLine = new THREE.Line3()
    const hitPt = new THREE.Vector3()
    let hasIntersect = false
    for (const [i, j] of boxEdges) {
      const da = planeA.distanceToPoint(boxCorners[i])
      const db = planeA.distanceToPoint(boxCorners[j])
      if ((da >= 0 && db <= 0) || (da <= 0 && db >= 0)) {
        tmpLine.set(boxCorners[i], boxCorners[j])
        if (planeA.intersectLine(tmpLine, hitPt)) {
          hasIntersect = true
          hitPt.sub(planeOrigin)
          const u = hitPt.dot(pxAxis)
          const v = hitPt.dot(pyAxis)
          if (u < minPx) minPx = u
          if (u > maxPx) maxPx = u
          if (v < minPy) minPy = v
          if (v > maxPy) maxPy = v
        }
      }
    }
    const margin = 10
    const planeW = hasIntersect ? Math.max(16, maxPx - minPx + margin) : 40
    const planeH = hasIntersect ? Math.max(16, maxPy - minPy + margin) : 40
    const offsetU = hasIntersect ? (minPx + maxPx) / 2 : 0
    const offsetV = hasIntersect ? (minPy + maxPy) / 2 : 0

    let maxDistAbove = -Infinity
    for (const c of boxCorners) {
      const d = planeA.distanceToPoint(c)
      if (d > maxDistAbove) maxDistAbove = d
    }
    const hasPartA = maxDistAbove > 0.05

    // Part A: live clip on the primary mesh (hide completely if nothing lies above planeA)
    const matA = mesh.material as THREE.MeshStandardMaterial
    const obj = objects.find((o) => o.id === targetId)
    const cavityOverlay = mesh.getObjectByName("cavity_edges_overlay")
    if (cavityOverlay) cavityOverlay.visible = false
    const baseOpacity = obj?.opacity ?? 1
    if (hasPartA) {
      mesh.visible = obj ? obj.visible : true
      applyLiveClipPreview(mesh, [planeA])
      if (cutDeleteHover) {
        matA.color.set(CUT_DELETE_HOVER_HEX)
        matA.transparent = true
        matA.opacity = 0.44
        matA.depthWrite = false
        matA.emissive.set(CUT_DELETE_EMISSIVE_HEX)
        matA.emissiveIntensity = 0.12
      } else {
        if (obj?.color) matA.color.set(obj.color)
        matA.transparent = true
        matA.opacity = Math.min(baseOpacity, CUT_DISCARD_PREVIEW_OPACITY)
        matA.depthWrite = false
        matA.emissive.set("#000000")
        matA.emissiveIntensity = 0
      }
      matA.needsUpdate = true
    } else {
      applyLiveClipPreview(mesh, null)
      mesh.visible = false
    }

    let maxDistBelow = -Infinity
    for (const c of boxCorners) {
      const d = planeB.distanceToPoint(c)
      if (d > maxDistBelow) maxDistBelow = d
    }
    const hasPartB = maxDistBelow > 0.05

    // Part B: cloned preview mesh clipped to the opposite half-space (no duplicate stencil cap)
    if (hasPartB) {
      const sideBMat = matA.clone()
      sideBMat.clippingPlanes = [planeB.clone()]
      sideBMat.side = THREE.DoubleSide
      sideBMat.color.setHex(CUT_ACCENT_COLOR)
      sideBMat.transparent = baseOpacity < 1
      sideBMat.opacity = baseOpacity
      sideBMat.depthWrite = baseOpacity >= 1
      sideBMat.emissive.set("#000000")
      sideBMat.emissiveIntensity = 0
      sideBMat.polygonOffset = true
      sideBMat.polygonOffsetFactor = 2
      sideBMat.polygonOffsetUnits = 2
      sideBMat.needsUpdate = true
      const sideBMesh = new THREE.Mesh(mesh.geometry, sideBMat)
      sideBMesh.name = "cut_preview_side_b"
      sideBMesh.renderOrder = 0
      sideBMesh.matrixAutoUpdate = false
      sideBMesh.matrix.copy(mesh.matrixWorld)
      sideBMesh.updateMatrixWorld(true)
      sideBMesh.raycast = () => {}
      st.scene.add(sideBMesh)
    }

    // Visual cutting plane quad + border
    const planeGroup = new THREE.Group()
    planeGroup.name = "cut_plane_preview_group"
    planeGroup.position.copy(planeOrigin)
    planeGroup.quaternion.copy(planeQuat)

    const quadGeo = new THREE.PlaneGeometry(planeW, planeH)
    quadGeo.translate(offsetU, offsetV, 0)
    const quadMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
    const quad = new THREE.Mesh(quadGeo, quadMat)
    quad.renderOrder = 1
    quad.userData = { cutPlaneDrag: true }
    planeGroup.add(quad)

    const hw = planeW / 2
    const hh = planeH / 2
    const borderGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(offsetU - hw, offsetV - hh, 0),
      new THREE.Vector3(offsetU + hw, offsetV - hh, 0),
      new THREE.Vector3(offsetU + hw, offsetV + hh, 0),
      new THREE.Vector3(offsetU - hw, offsetV + hh, 0),
    ])
    const borderMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
    })
    const border = new THREE.LineLoop(borderGeo, borderMat)
    border.raycast = () => {}
    planeGroup.add(border)

    st.scene.add(planeGroup)
    requestViewportRender()
  }, [
    toolMode,
    cutToolMode,
    cutPlaneState,
    cutDeleteHover,
    selectedIds,
    objects,
    soloIds,
    soloMode,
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
    const offsetCm = lengthFromDisplay(nextDisplay, lengthUnit)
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
              pos,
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
          return applyLocalMatrix(o, nextLocal)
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
    const nextCm = lengthFromDisplay(nextDisplay, scaleLengthUnit)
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
    const nextCm = lengthFromDisplay(nextDisplay, lengthUnit)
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
        finishKeyboardAxisDragRef.current?.(false)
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
      {webglLost && (
        <div
          role="alert"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 40,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 12,
            background: "rgba(26, 32, 40, 0.92)",
            backdropFilter: "blur(6px)",
            color: "#F8FAFC",
            padding: 24,
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: 17, fontWeight: 700 }}>
            {t("viewport.webglLostTitle")}
          </div>
          <div style={{ fontSize: 13, color: "#94A3B8", maxWidth: 420 }}>
            {t("viewport.webglLostBody")}
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: "8px 16px",
              borderRadius: 6,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "#10727F",
              color: "#FFFFFF",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {t("viewport.webglLostReload")}
          </button>
        </div>
      )}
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
            const plateObj = (sceneRef.current as InternalSceneHandle | null)?.plateObj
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
      {toolMode === "move" &&
        arrayParams &&
        arrayParams.mode !== "off" &&
        onArrayParamsChange &&
        arrayHandlePills.map((pill) => {
          const stepCount = (delta: number) => {
            onArrayParamsChange((prev) => {
              if (pill.kind === "radial" && prev.mode === "radial") {
                return {
                  ...prev,
                  radialCount: Math.max(pill.min, Math.min(pill.max, prev.radialCount + delta)),
                }
              }
              if (pill.kind === "linear" && prev.mode === "linear") {
                return {
                  ...prev,
                  linearCount: Math.max(pill.min, Math.min(pill.max, prev.linearCount + delta)),
                }
              }
              if (pill.kind === "grid" && prev.mode === "grid" && pill.axis) {
                const cur =
                  pill.axis === "x"
                    ? prev.countX
                    : pill.axis === "y"
                      ? prev.countY
                      : prev.countZ
                const next = Math.max(pill.min, Math.min(pill.max, cur + delta))
                if (pill.axis === "x") return { ...prev, countX: next }
                if (pill.axis === "y") return { ...prev, countY: next }
                return { ...prev, countZ: next }
              }
              return prev
            })
          }
          const btnStyle: React.CSSProperties = {
            width: 22,
            height: 24,
            border: "none",
            background: "transparent",
            color: "#CBD5E1",
            fontSize: 13,
            lineHeight: 1,
            padding: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
          }
          return (
            <div
              key={pill.id}
              ref={(el) => {
                arrayPillRefs.current[pill.id] = el
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onWheel={(e) => {
                e.preventDefault()
                e.stopPropagation()
                stepCount(e.deltaY < 0 ? 1 : -1)
              }}
              style={{
                position: "absolute",
                left: pill.x,
                top: pill.y,
                transform: "translate(-50%, 0)",
                zIndex: 6,
                height: 24,
                borderRadius: 6,
                backgroundColor: "rgba(26, 32, 40, 0.94)",
                border: `1px solid ${pill.color}`,
                boxShadow: `0 0 0 1px ${pill.color}, 0 4px 14px rgba(0,0,0,0.4)`,
                display: "inline-flex",
                alignItems: "center",
                overflow: "hidden",
                userSelect: "none",
              }}
            >
              <button
                type="button"
                aria-label="Decrease count"
                disabled={pill.count <= pill.min}
                onClick={() => stepCount(-1)}
                style={{
                  ...btnStyle,
                  opacity: pill.count <= pill.min ? 0.35 : 1,
                  cursor: pill.count <= pill.min ? "default" : "pointer",
                }}
              >
                −
              </button>
              <span
                style={{
                  padding: "0 6px",
                  fontSize: 12,
                  fontWeight: 700,
                  color: "#F8FAFC",
                  fontVariantNumeric: "tabular-nums",
                  whiteSpace: "nowrap",
                  lineHeight: 1,
                }}
              >
                {`${pill.count}`}
              </span>
              <button
                type="button"
                aria-label="Increase count"
                disabled={pill.count >= pill.max}
                onClick={() => stepCount(1)}
                style={{
                  ...btnStyle,
                  opacity: pill.count >= pill.max ? 0.35 : 1,
                  cursor: pill.count >= pill.max ? "default" : "pointer",
                }}
              >
                +
              </button>
            </div>
          )
        })}
      {arrayDragOverlay.visible && (
        <div
          style={{
            position: "absolute",
            left: arrayDragOverlay.x + 14,
            top: arrayDragOverlay.y - 28,
            pointerEvents: "none",
            zIndex: 6,
            height: 24,
            padding: "0 8px",
            display: "inline-flex",
            alignItems: "center",
            borderRadius: 6,
            backgroundColor: "rgba(26, 32, 40, 0.94)",
            border: `1px solid ${arrayDragOverlay.color || accentBorder}`,
            boxShadow: `0 0 0 1px ${arrayDragOverlay.color || accentBorder}, 0 4px 14px rgba(0,0,0,0.4)`,
            color: "#F8FAFC",
            fontSize: 12,
            fontWeight: 700,
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
          }}
        >
          {arrayDragOverlay.label}
        </div>
      )}
      {toolMode === "bevel" &&
        (bevelHandleLabel.visible || bevelDragOverlay.visible) &&
        onBevelUpdateEntry && (
          <BevelValueLabel
            label={
              bevelDragOverlay.visible
                ? {
                    ...bevelHandleLabel,
                    visible: true,
                    x: bevelDragOverlay.x,
                    y: bevelDragOverlay.y,
                    tipX: bevelDragOverlay.tipX ?? bevelHandleLabel.tipX,
                    tipY: bevelDragOverlay.tipY ?? bevelHandleLabel.tipY,
                    profile: bevelDragOverlay.profile ?? bevelHandleLabel.profile,
                  }
                : bevelHandleLabel
            }
            lengthUnit={lengthUnit}
            focusToken={bevelLabelFocusToken}
            isDragging={bevelDragOverlay.visible}
            dragValueText={
              bevelDragOverlay.visible
                ? bevelDragOverlay.label.replace(/\s+\S+$/, "")
                : undefined
            }
            onCommit={(entryId, sizeMm, profile) =>
              onBevelUpdateEntry(
                entryId,
                { sizeMm, ...(profile ? { profile } : {}) },
                true
              )
            }
            onToggleProfile={(entryId, profile) =>
              onBevelUpdateEntry(entryId, { profile }, true)
            }
          />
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
          const controls = measureCameraRef.current?.controls
          const dom = mc?.renderer?.domElement
          if (!item || !cam || !dom) return
          let a = new THREE.Vector3(...item.pointA)
          let b = new THREE.Vector3(...item.pointB)
          if (item.objectIdA && item.localPointA) {
            const meshA = mc?.objectMap?.get(item.objectIdA) || mc?.meshMap?.get(item.objectIdA)
            if (meshA) {
              meshA.updateMatrixWorld(true)
              a = new THREE.Vector3(...item.localPointA).applyMatrix4(meshA.matrixWorld)
            }
          }
          if (item.objectIdB && item.localPointB) {
            const meshB = mc?.objectMap?.get(item.objectIdB) || mc?.meshMap?.get(item.objectIdB)
            if (meshB) {
              meshB.updateMatrixWorld(true)
              b = new THREE.Vector3(...item.localPointB).applyMatrix4(meshB.matrixWorld)
            }
          }
          const dir = new THREE.Vector3().subVectors(b, a)
          if (dir.lengthSq() < 1e-8) return
          dir.normalize()
          const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
          const startOffset = new THREE.Vector3(...item.offset)
          const rect = dom.getBoundingClientRect()
          if (controls) controls.enabled = false

          const axisVec: Record<"x" | "y" | "z", THREE.Vector3> = {
            x: new THREE.Vector3(1, 0, 0),
            y: new THREE.Vector3(0, 1, 0),
            z: new THREE.Vector3(0, 0, 1),
          }
          const camDir = new THREE.Vector3()
          cam.getWorldDirection(camDir)
          const midNdc = mid.clone().project(cam)
          const midScreenX = ((midNdc.x + 1) * 0.5) * rect.width
          const midScreenY = ((-midNdc.y + 1) * 0.5) * rect.height
          const fixedAxis: "x" | "y" | "z" | null = item.axis ?? null

          const projectOntoAxis = (cx: number, cy: number, axisDir: THREE.Vector3): number | null => {
            const planeNorm = new THREE.Vector3()
              .crossVectors(axisDir, camDir)
              .cross(axisDir)
              .normalize()
            const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
              planeNorm.lengthSq() > 1e-6 ? planeNorm : camDir,
              mid
            )
            const rc = new THREE.Raycaster()
            const ndc = new THREE.Vector2(
              ((cx - rect.left) / rect.width) * 2 - 1,
              -((cy - rect.top) / rect.height) * 2 + 1
            )
            rc.setFromCamera(ndc, cam)
            const hit = new THREE.Vector3()
            if (!rc.ray.intersectPlane(plane, hit)) return null
            return hit.sub(mid).dot(axisDir)
          }

          const pickBestPerpAxis = (cx: number, cy: number): THREE.Vector3 | null => {
            const vx = cx - rect.left - midScreenX
            const vy = cy - rect.top - midScreenY
            const vLen = Math.hypot(vx, vy)
            let best: THREE.Vector3 | null = null
            let bestAlign = -1
            for (const k of ["x", "y", "z"] as const) {
              if (fixedAxis && k === fixedAxis) continue
              const ax = axisVec[k]
              if (!fixedAxis && Math.abs(ax.dot(dir)) >= 0.92) continue
              const perp = fixedAxis
                ? ax.clone()
                : ax.clone().addScaledVector(dir, -ax.dot(dir))
              if (perp.lengthSq() < 1e-6) continue
              perp.normalize()
              if (vLen <= 1e-3) {
                best = perp
                break
              }
              const tipNdc = mid.clone().add(perp).project(cam)
              const sx = ((tipNdc.x + 1) * 0.5) * rect.width - midScreenX
              const sy = ((-tipNdc.y + 1) * 0.5) * rect.height - midScreenY
              const sLen = Math.hypot(sx, sy)
              const align = sLen > 1e-3 ? Math.abs((vx * sx + vy * sy) / (vLen * sLen)) : 0
              if (align > bestAlign) {
                bestAlign = align
                best = perp
              }
            }
            return best
          }

          // For axis-locked measurements, keep dragging along the existing perpendicular axis.
          // For circle/arc/edge/free measurements, snap cleanly to whichever perpendicular world axis
          // (X, Y, or Z) aligns best with the cursor so extension lines always stay orthogonal.
          const lockedAxisDir =
            fixedAxis && startOffset.lengthSq() > 1e-6
              ? startOffset.clone().normalize()
              : null

          const onMove = (ev: PointerEvent) => {
            const axisDir = lockedAxisDir ?? pickBestPerpAxis(ev.clientX, ev.clientY)
            if (!axisDir) return
            const distAlong = projectOntoAxis(ev.clientX, ev.clientY, axisDir)
            if (distAlong === null) return
            const offset = axisDir.clone().multiplyScalar(distAlong)
            onUpdateMeasurementOffset?.(id, [offset.x, offset.y, offset.z], fixedAxis, item.distanceCm)
          }
          const onUp = () => {
            if (controls) controls.enabled = true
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
            const idA = ms.pointA.objectId
            const idB = ms.pointB.objectId
            commitObjects(
              (prev) => {
                const byId = new Map(prev.map((o) => [o.id, o]))
                const folderId =
                  sceneRef.current?.currentFolderId ?? currentFolderId ?? null
                const rootA = findScopedRootAssembly(idA, folderId, byId)
                const rootB = findScopedRootAssembly(idB, folderId, byId)
                if (rootA && rootA === rootB) {
                  return prev.map((obj) =>
                    obj.id === rootA
                      ? {
                          ...obj,
                          scale: {
                            sx: obj.scale.sx * factor,
                            sy: obj.scale.sy * factor,
                            sz: obj.scale.sz * factor,
                          },
                        }
                      : obj
                  )
                }
                const sel = new Set(selectedIds)
                const aSelected = sel.has(idA) || (rootA ? sel.has(rootA) : false)
                const bSelected = sel.has(idB) || (rootB ? sel.has(rootB) : false)
                const moveA = aSelected && !bSelected
                const targetId = moveA ? (rootA ?? idA) : (rootB ?? idB)
                const signedMove = moveA ? moveWorld.clone().negate() : moveWorld
                return prev.map((obj) => {
                  if (obj.id !== targetId) return obj
                  let moveLocal = signedMove
                  if (obj.parentId) {
                    const parentNode =
                      sceneRef.current?.objectMap?.get(obj.parentId) ||
                      sceneRef.current?.meshMap?.get(obj.parentId)
                    if (parentNode) {
                      const inv = new THREE.Matrix4().copy(parentNode.matrixWorld).invert()
                      const origin = new THREE.Vector3(0, 0, 0).applyMatrix4(inv)
                      moveLocal = signedMove.clone().applyMatrix4(inv).sub(origin)
                    }
                  }
                  return {
                    ...obj,
                    pos: {
                      x: obj.pos.x + moveLocal.x / 10,
                      y: obj.pos.y + moveLocal.y / 10,
                      z: obj.pos.z + moveLocal.z / 10,
                    },
                  }
                })
              },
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