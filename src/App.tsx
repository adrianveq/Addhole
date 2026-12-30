import * as React from "react"
import {
  applyCutPiecesToInstances,
  splitObjectByPlaneAsync,
  splitObjectByPlanePiecesAsync,
} from "./three/cutPlaneOps"
import { splitObjectByOrganicCurveAsync } from "./three/organicCutOps"
import { splitObjectByLineAsync, hasLineBlade } from "./three/lineCutOps"
import { resampleAndSnapClosedLoop } from "./three/curveSurfaceSnap"
import type { BevelClampingWarning } from "./three/bevelGeometry"
import type { BevelTopologyStatus } from "./components/viewport/useViewportBevel"
import * as THREE from "three"
import { getTransformHome } from "./utils/transformHome"
import {
  recordDiagnosticEvent,
  setDiagnosticSceneStatsProvider,
} from "./utils/diagnostics"
import {
  trackAppError,
  trackExport,
  trackImport,
  trackProjectSave,
  trackToolUsed,
} from "./utils/analytics"
import { clearStoredSettings, safeGetItem, safeGetItemWithLegacy, safeRemoveItem, safeSetItem } from "./utils/safeStorage"
import { useUndoRedo } from "./hooks/useUndoRedo"
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts"
import { usePanelLayout } from "./hooks/usePanelLayout"
import { isSinglePanelOnlyViewport } from "./hooks/useViewportLayout"
import { useWatertightCheck } from "./hooks/useWatertightCheck"
import { useMeasurements } from "./hooks/useMeasurements"
import { ModeBanners } from "./components/app/ModeBanners"
import { HighPolyBanner } from "./components/app/HighPolyBanner"
import { AutosaveQuotaBanner } from "./components/app/AutosaveQuotaBanner"
import { HiddenFileInputs } from "./components/app/HiddenFileInputs"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import {
  computeArrayTransforms,
  computeSelectionBoundsMm,
} from "./three/arrayOps"
import {
  ArrayParams,
  DEFAULT_ARRAY_PARAMS,
  BevelEdgeDescriptor,
  BevelMode,
  BevelModifierEntry,
  BevelProfile,
  BevelSelectionScope,
  nextBevelColorIndex,
  ConfirmDialogState,
  DEFAULT_EDGE_SIZE_MM,
  DEFAULT_PIPE_DIMENSIONS,
  DEFAULT_PRISM_WALLS,
  DEFAULT_TEXT_SHAPE_DATA,
  DEFAULT_TORUS_DIMENSIONS,
  isTextSceneObject,
  primitiveHasActiveEdgeBevel,
  primitiveSupportsEdgeBevel,
  readPrimitiveEdgeSizeMm,
  readPrimitiveEdgeTreatment,
  DimUnit,
  EditingGroupState,
  EditorSnapshot,
  MeasureSubMode,
  PrimitiveKind,
  PlateAxisVisibility,
  SavedMeasurement,
  SceneControllerHandle,
  SceneObject,
  SnapAction,
  SvgModalState,
  ToolMode,
  Vec3,
  VectorPoint,
  ClippingPreviewState,
  DEFAULT_CLIPPING_PREVIEW,
  DEFAULT_CUT_PLANE_STATE,
  CutPlaneState,
  CutToolMode,
  DEFAULT_ORGANIC_CUT_STATE,
  DEFAULT_LINE_CUT_STATE,
  type LineCutState,
  OrganicCutState,
} from "./types/editor"
import { hasActiveClipSection } from "./three/clippingPreview"
import { downloadBlob, fmt, fmtTransform, uid } from "./utils/format"
import { computePlateArrangement } from "./utils/plateArrange"
import { loadTextFont, onTextFontLoaded } from "./three/textShape"
import { scheduleManifoldWarmup } from "./three/manifoldRuntime"
import { TypewriterGreeting } from "./components/TypewriterGreeting"
import type { ImageModalState } from "./components/ImageImportModal"
const ImageImportModal = React.lazy(() =>
  import("./components/ImageImportModal").then((m) => ({
    default: m.ImageImportModal,
  }))
)
import {
  applyWorldMatrixToObject,
  applyLocalMatrix,
  assemblyCsgSignature,
  assemblyHasVisibleHole,
  assemblyShowsUnifiedPreview,
  canPlaceAtParent,
  canFitAssemblyDepth,
  canGroupSelection,
  childrenOf,
  directChildrenInFolder,
  descendantsOf,
  duplicateSelectionTree,
  nextCopyName,
  folderBreadcrumbs,
  groupDepth,
  groupSelectionAtCenter,
  idsForDelete,
  isSceneObjectsTransformOnlyChange,
  isHoleWithinAssembly,
  isVisibleWithinAssembly,
  lowestSolidWorldZ,
  maxSubtreeDepth,
  mirrorSceneObjectsAsync,
  symmetrizeSceneObjectsAsync,
  objectsWithFolderGhost,
  resolveEnterGroupForSingleMesh,
  nextGroupName,
  parentWorldMatrix,
  reparentKeepingWorld,
  selectionBBoxCenterInParent,
  selectionRoots,
  ungroupAssembly,
  objectLocalMatrix,
  unifiedGroupDisplayColor,
  worldMatrixOf,
} from "./utils/objectGroups"
import {
  copySharedInstanceFields,
  syncAssemblySubtreesFromMaster,
  syncInstancesInObjects,
} from "./utils/instanceSync"
import {
  cloneSceneObject,
  disposeFutureStack,
  evictPastOverCap,
  assignSceneObjectGeometry,
  reconcileLiveGeometries,
  releaseSceneObjectGeometrySlots,
} from "./utils/geometryLifecycle"
import { snapCm, wrapRotationDegrees } from "./utils/transformSnap"
import {
  acceptPosAsHome,
  acceptRotAsHome,
  acceptScaleAsHome,
  isPosAwayFromHome,
  isRotAwayFromHome,
  isScaleAwayFromHome,
} from "./utils/transformHome"
import { useAutosave } from "./hooks/useAutosave"
import { useUiTheme } from "./hooks/useUiTheme"
import { useTaskProgress } from "./hooks/useTaskProgress"
import { LoadingOverlay } from "./components/app/LoadingOverlay"
import { InstanceModals } from "./components/app/InstanceModals"
import { useLanguage } from "./i18n/LanguageContext"
import {
  deserializeProjectPayload,
  saveIncrementalAutosaveToIdb,
  serializeProjectPayload,
} from "./utils/projectStorage"
import {
  createScaledEdgeGeometry,
  createPrimitiveGeometry,
  buildCleanSolidGeometry,
  connectedComponentCount,
  evaluateAssemblyCsg,
  evaluateCsgUnion,
  findConnectedComponents,
  getTriangleCount,
  applyDeformModifier,
  hasActiveDeform,
  hasCurvedDeform,
  applyHollowModifier,
  inflateGeometry,
  mergeBakedGeometries,
  normalizeBottomCenter,
  createVectorShapeGeometry,
  baseDimCmFromGeometry,
  clearedPrimitiveEdgeFields,
  simplifyBufferGeometry,
  splitGeometryIntoParts,
} from "./three/geometryOps"
import { compactIndexedGeometry } from "./three/meshTopology"
import {
  applyBevelResultWithStack,
  getStageInputGeometry,
} from "./three/modifierStack"
import { createTextShapeGeometry } from "./three/textShape"
import { computeMinWorldZForGeometry } from "./three/meshBvh"
import {
  createGroupCsgExportTask,
  createGroupCsgTask,
  packGeometry,
  packSceneObject,
} from "./three/groupCsgWorker"
import {
  DEFAULT_SURFACE_OPACITY,
  hexToRgba,
  rangePctStyle,
  ACCENT_GRADIENT,
} from "./styles/uiStyles"
import { Icon } from "./components/Icon"
import {
  APP_VERSION,
  isGroupColorTransparent,
} from "./constants/editorConfig"
import { ViewportCanvas } from "./components/ViewportCanvas"
import { ContextMenu } from "./components/ContextMenu"
import { TopToolbar } from "./components/TopToolbar"
import { TransformBar } from "./components/TransformBar"
import { InspectorPanel } from "./components/InspectorPanel"
import { BottomBar } from "./components/BottomBar"
import { EditorModals } from "./components/Modals"
import {
  HISTORY_CAP,
  PRIMITIVE_LABELS,
  contentLabelForTextName,
  flipGeometryWinding,
  isPrimitiveKind,
  makeSnapshot,
  shouldAutoSyncTextObjectName,
} from "./utils/appHelpers"
import {
  buildExportFilename,
  exportPartsTo3mfBlob,
  exportPartsToGlbBlob,
  exportPartsToObjBlob,
  exportPartsToStlBlob,
  exportPartsToStlZipBlob,
  saveProjectToFile,
} from "./utils/projectFileActions"
import type { ExportFormat } from "./utils/exportVolume"
import { computeAlignDeltas, computeDistributeDeltas } from "./utils/alignHelpers"

type HistoryStacks = { past: EditorSnapshot[]; future: EditorSnapshot[] }

const DEFAULT_MODEL_HEX = "#E2E8F0"
const UI_RADIUS = 8
const SVG_LONGEST_SIDE_CM = 10
const SVG_HEIGHT_CM = 1
const BANANA_LENGTH_CM = 18
const DEFAULT_GRID_SIZE_CM = 20

export function AddHoleModelViewer() {
  const { lang, setLang, t } = useLanguage()
  const sceneRef = React.useRef<SceneControllerHandle | null>(null)
  const defaultModelHex = DEFAULT_MODEL_HEX
  const radius = UI_RADIUS
  const resetPanelLayoutRef = React.useRef<() => void>(() => {})
  const handleResetLayout = React.useCallback(() => {
    resetPanelLayoutRef.current()
  }, [])
  const {
    uiTheme,
    accent,
    accentBorder,
    bgHex,
    surfaceHex,
    patchUiTheme,
    resetUiTheme,
    rSm,
    glass,
    sqToolBtn,
    subtleSqBtn,
    contextualBtnStyle,
    ctxMenuItemStyle,
  } = useUiTheme({
    sceneRef,
    radius,
    onResetLayout: handleResetLayout,
  })

  const svgLongCm = SVG_LONGEST_SIDE_CM
  const svgHeightCm = SVG_HEIGHT_CM
  const bananaCm = BANANA_LENGTH_CM

  const [gridSizeCm, setGridSizeCm] = React.useState<number>(
    DEFAULT_GRID_SIZE_CM
  )
  const [gridDepthCm, setGridDepthCm] = React.useState<number>(
    DEFAULT_GRID_SIZE_CM
  )
  const [gridStepCm, setGridStepCm] = React.useState<number>(5)
  const [plateName, setPlateName] = React.useState("Plate")
  const [platePrinterLabel, setPlatePrinterLabel] = React.useState("")
  const [platePrinterLabelDraft, setPlatePrinterLabelDraft] = React.useState("")
  const [plateSizeText, setPlateSizeText] = React.useState<string>(
    String(DEFAULT_GRID_SIZE_CM)
  )
  const [plateDepthText, setPlateDepthText] = React.useState<string>(
    String(DEFAULT_GRID_SIZE_CM)
  )
  const [plateStepText, setPlateStepText] = React.useState<string>("5")
  const [plateAxes, setPlateAxes] = React.useState<PlateAxisVisibility>({
    x: true,
    y: true,
    z: true,
  })
  const [plateSettingsOpen, setPlateSettingsOpen] = React.useState(false)
  const [measurements, setMeasurements] = React.useState<SavedMeasurement[]>([])
  const [measureProportional, setMeasureProportional] = React.useState(true)
  const [measureSubMode, setMeasureSubMode] = React.useState<MeasureSubMode>("points")
  const measurementsRef = React.useRef<SavedMeasurement[]>([])
  measurementsRef.current = measurements
  const commitObjectsRef = React.useRef<
    ((updater: (prev: SceneObject[]) => SceneObject[], recordHistory?: boolean) => void) | null
  >(null)

  // Custom Scale Reference Model
  const [customRefModel, setCustomRefModel] = React.useState<{
    name: string
    geometry: THREE.BufferGeometry
  } | null>(null)
  const refModelInputRef = React.useRef<HTMLInputElement>(null)

  // Modals & Popovers
  const [aboutModalOpen, setAboutModalOpen] = React.useState(false)
  const [changelogModalOpen, setChangelogModalOpen] = React.useState(false)
  const [addMenuOpen, setAddMenuOpen] = React.useState(false)
  const [roundedBoxModalOpen, setRoundedBoxModalOpen] = React.useState(false)
  const [rbDimCm, setRbDimCm] = React.useState({ x: "2", y: "2", z: "2" })
  const [rbLockProp, setRbLockProp] = React.useState(false)
  const [bevelRadiusMm, setBevelRadiusMm] = React.useState<number>(1)
  const [bevelMode, setBevelMode] = React.useState<BevelMode>("fillet")
  const [layOnFaceMode, setLayOnFaceMode] = React.useState(false)
  const [contextMenu, setContextMenu] = React.useState<null | {
    x: number
    y: number
  }>(null)

  // Touch / Marquee multi-select toggle
  const [marqueeSelectMode, setMarqueeSelectMode] = React.useState(false)

  // Responsive collapsible panels
  const isMobileInit =
    typeof window !== "undefined" ? window.innerWidth < 1024 : false
  const [objectsCollapsed, setObjectsCollapsed] =
    React.useState<boolean>(isMobileInit)
  const [inspectorCollapsed, setInspectorCollapsed] =
    React.useState<boolean>(isMobileInit)
  const setObjectsCollapsedMobile: React.Dispatch<React.SetStateAction<boolean>> =
    React.useCallback((value) => {
      setObjectsCollapsed((current) => {
        const next =
          typeof value === "function" ? value(current) : value
        if (isSinglePanelOnlyViewport(window.innerWidth, window.innerHeight) && !next) {
          setInspectorCollapsed(true)
        }
        return next
      })
    }, [])
  const setInspectorCollapsedMobile: React.Dispatch<React.SetStateAction<boolean>> =
    React.useCallback((value) => {
      setInspectorCollapsed((current) => {
        const next =
          typeof value === "function" ? value(current) : value
        if (isSinglePanelOnlyViewport(window.innerWidth, window.innerHeight) && !next) {
          setObjectsCollapsed(true)
        }
        return next
      })
    }, [])
  const wasNarrowViewportRef = React.useRef(
    typeof window !== "undefined"
      ? isSinglePanelOnlyViewport(window.innerWidth, window.innerHeight)
      : false,
  )
  React.useEffect(() => {
    const handleResize = () => {
      const isNarrow = isSinglePanelOnlyViewport(window.innerWidth, window.innerHeight)
      if (isNarrow && !wasNarrowViewportRef.current) {
        wasNarrowViewportRef.current = true
        setObjectsCollapsed(true)
        setInspectorCollapsed(true)
      } else if (!isNarrow && wasNarrowViewportRef.current) {
        wasNarrowViewportRef.current = false
      }
    }
    window.addEventListener("resize", handleResize)
    return () => window.removeEventListener("resize", handleResize)
  }, [])
  const {
    objectsListHeight,
    setObjectsListHeight,
    objectsPanelWidth,
    setObjectsPanelWidth,
    inspectorPanelWidth,
    setInspectorPanelWidth,
  } = usePanelLayout()
  const [collapsedGroups, setCollapsedGroups] = React.useState<
    Record<string, boolean>
  >({})
  const [renamingId, setRenamingId] = React.useState<string | null>(null)
  const [renameText, setRenameText] = React.useState<string>("")

  // Mesh Simplify & Wireframe
  const [simplifyOpen, setSimplifyOpen] = React.useState(false)
  const [simplifyPercent, setSimplifyPercent] = React.useState<number>(50)
  const [showWireframe, setShowWireframe] = React.useState(false)
  const [showQuads, setShowQuads] = React.useState(false)
  const [showOverhangs, setShowOverhangs] = React.useState<boolean>(() => {
    const saved = safeGetItemWithLegacy("addhole.showOverhangs", "adivi.showOverhangs")
    return saved === null ? true : saved !== "0"
  })
  const [overhangAngleDeg, setOverhangAngleDeg] = React.useState<number>(() => {
    const saved = Number(
      safeGetItemWithLegacy("addhole.overhangAngleDeg", "adivi.overhangAngleDeg")
    )
    return Number.isFinite(saved) && saved >= 15 && saved <= 80
      ? Math.round(saved)
      : 45
  })
  React.useEffect(() => {
    safeSetItem("addhole.showOverhangs", showOverhangs ? "1" : "0")
  }, [showOverhangs])
  React.useEffect(() => {
    safeSetItem("addhole.overhangAngleDeg", String(overhangAngleDeg))
  }, [overhangAngleDeg])
  const handleResetUiAll = React.useCallback(() => {
    clearStoredSettings(["addhole_language"])
    resetUiTheme()
    setShowOverhangs(true)
    setOverhangAngleDeg(45)
    setShowWireframe(false)
    setShowQuads(false)
  }, [resetUiTheme])
  const [exportModalOpen, setExportModalOpen] = React.useState(false)

  // Snapshot settings
  const [snapshotModalOpen, setSnapshotModalOpen] = React.useState(false)
  const [snapIncludeModel, setSnapIncludeModel] = React.useState(true)
  const [snapIncludePlate, setSnapIncludePlate] = React.useState(true)
  const [snapIncludeBg, setSnapIncludeBg] = React.useState(true)
  const [snapAction, setSnapAction] = React.useState<SnapAction>("clipboard")

  // Group Isolate Editing State
  const [editingGroupState, setEditingGroupState] =
    React.useState<EditingGroupState | null>(null)
  const [editingVectorId, setEditingVectorId] = React.useState<string | null>(null)
  const [vectorDraftPoints, setVectorDraftPoints] = React.useState<VectorPoint[]>([])
  const [vectorDraftClosed, setVectorDraftClosed] = React.useState(false)
  const [vectorPreviousIsOrtho, setVectorPreviousIsOrtho] = React.useState(false)
  const [vectorDraftStyle, setVectorDraftStyle] = React.useState<"fill" | "outline">("fill")
  const [vectorDraftBorderWidth, setVectorDraftBorderWidth] = React.useState(2)
  const [vectorDraftBorderAlignment, setVectorDraftBorderAlignment] =
    React.useState<"inside" | "outside" | "center">("center")
  const [editingTextId, setEditingTextId] = React.useState<string | null>(null)
  const [currentFolderId, setCurrentFolderId] = React.useState<string | null>(
    null
  )

  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const replaceFileInputRef = React.useRef<HTMLInputElement>(null)
  const replaceTargetIdRef = React.useRef<string | null>(null)
  const svgInputRef = React.useRef<HTMLInputElement>(null)
  resetPanelLayoutRef.current = () => {
    const defaultCollapsed =
      typeof window !== "undefined" ? window.innerWidth < 1024 : false
    setObjectsCollapsed(defaultCollapsed)
    setInspectorCollapsed(defaultCollapsed)
    setObjectsListHeight(235)
    setObjectsPanelWidth(308)
    setInspectorPanelWidth(308)
    setCollapsedGroups({})
  }
  const clipboardRef = React.useRef<SceneObject[]>([])
  const clipboardCsgRef = React.useRef<
    Map<string, { geometry: THREE.BufferGeometry; partCount: number }>
  >(new Map())
  const clearClipboardCsg = React.useCallback(() => {
    for (const entry of clipboardCsgRef.current.values()) {
      entry.geometry.dispose()
    }
    clipboardCsgRef.current.clear()
  }, [])
  const hydratedRef = React.useRef(false)

  const [objects, setObjects] = React.useState<SceneObject[]>([])

  React.useEffect(() => {
    commitObjectsRef.current = commitObjects
  })

  React.useEffect(() => {
    if (objects.length === 0 && measurementsRef.current.length > 0) {
      setMeasurements([])
    }
  }, [objects.length])
  const [sceneStructureRevision, setSceneStructureRevision] = React.useState(0)
  const [transformPreview, setTransformPreview] = React.useState<{
    id: string
    pos: SceneObject["pos"]
    rot: SceneObject["rot"]
    scale: SceneObject["scale"]
  } | null>(null)
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])
  const [hasClipboard, setHasClipboard] = React.useState(false)
  const [duplicatePulseNonce, setDuplicatePulseNonce] = React.useState(0)
  const [toolMode, setToolMode] = React.useState<ToolMode>("transform")
  const [clippingPreview, setClippingPreview] = React.useState(
    DEFAULT_CLIPPING_PREVIEW
  )
  const [cutToolMode, setCutToolMode] = React.useState<CutToolMode>("plane")
  const [cutPlaneState, setCutPlaneState] = React.useState<CutPlaneState>(
    DEFAULT_CUT_PLANE_STATE
  )
  const [organicCutState, setOrganicCutState] = React.useState<OrganicCutState>(
    DEFAULT_ORGANIC_CUT_STATE
  )
  const [lineCutState, setLineCutState] = React.useState<LineCutState>(
    DEFAULT_LINE_CUT_STATE
  )
  const [organicCutSelfIntersection, setOrganicCutSelfIntersection] =
    React.useState(false)
  const [cutError, setCutError] = React.useState<string | null>(null)
  const [bevelEntries, setBevelEntries] = React.useState<BevelModifierEntry[]>([])
  const [activeBevelEntryId, setActiveBevelEntryId] = React.useState<string | null>(null)
  const [bevelSelectionScope, setBevelSelectionScope] =
    React.useState<BevelSelectionScope>("chain")
  const [bevelStatus, setBevelStatus] = React.useState<BevelTopologyStatus | null>(null)
  const [bevelWarnings, setBevelWarnings] = React.useState<BevelClampingWarning[]>([])
  const [bevelPreviewWarnings, setBevelPreviewWarnings] = React.useState<BevelClampingWarning[]>([])
  const [repairingMesh, setRepairingMesh] = React.useState(false)
  const [bevelError, setBevelError] = React.useState<string | null>(null)
  const [bevelBusy, setBevelBusy] = React.useState(false)
  const [bevelDragLive, setBevelDragLive] = React.useState(false)
  const [bevelDebouncing, setBevelDebouncing] = React.useState(false)
  const [bevelPreviewOnlyEdges, setBevelPreviewOnlyEdges] = React.useState<
    BevelEdgeDescriptor[] | null
  >(null)
  const bevelDebounceRef = React.useRef<number | null>(null)
  const bevelTaskRef = React.useRef<ReturnType<typeof createGroupCsgTask> | null>(null)
  const bevelLastCommittedSigRef = React.useRef<string>("")
  const bevelEntriesRef = React.useRef<BevelModifierEntry[]>([])
  bevelEntriesRef.current = bevelEntries
  const [isOrtho, setIsOrtho] = React.useState(false)
  const [colorPopoverId, setColorPopoverId] = React.useState<string | null>(null)
  const [confirmDialog, setConfirmDialog] =
    React.useState<ConfirmDialogState | null>(null)
  const [marqueeBox, setMarqueeBox] = React.useState<null | {
    x: number
    y: number
    w: number
    h: number
  }>(null)
  const [isDragOver, setIsDragOver] = React.useState(false)
  React.useEffect(() => {
    scheduleManifoldWarmup()
    const clearDrag = () => setIsDragOver(false)
    window.addEventListener("drop", clearDrag)
    window.addEventListener("dragend", clearDrag)
    return () => {
      window.removeEventListener("drop", clearDrag)
      window.removeEventListener("dragend", clearDrag)
    }
  }, [])
  const [placementPreview, setPlacementPreview] = React.useState<{
    kind: PrimitiveKind | "vector"
    position: Vec3
    isHole?: boolean
  } | null>(null)
  const [alignPreview, setAlignPreview] = React.useState<{
    axis: "x" | "y" | "z"
    mode: "min" | "center" | "max" | "distribute"
  } | null>(null)
  const [mirrorPreview, setMirrorPreview] = React.useState<{
    mode: "mirror" | "flip"
    axis: "x" | "y" | "z"
    space?: "local" | "global"
  } | null>(null)
  const [mirrorSpace, setMirrorSpace] = React.useState<"local" | "global">("local")
  const [arrayParams, setArrayParams] = React.useState<ArrayParams>(DEFAULT_ARRAY_PARAMS)
  const {
    loadingText,
    setLoadingText,
    showLoadingOverlay,
    setShowLoadingOverlay,
    loadingProgress,
    setLoadingProgress,
    loadingStage,
    canCancelCsgTask,
    setCanCancelCsgTask,
    canCancelImportTask,
    setCanCancelImportTask,
    activeImportAbortRef,
    activeCsgTaskRef,
    advanceLoadingProgress,
    runCsgTask,
    runCsgExportTask,
    cancelActiveTask,
  } = useTaskProgress()
  const assemblyCsgCacheRef = React.useRef<
    Map<
      string,
      { sig: string; geometry: THREE.BufferGeometry; partCount: number }
    >
  >(new Map())
  const assemblyCsgFlightRef = React.useRef<
    Map<
      string,
      {
        sig: string
        quiet: boolean
        task: ReturnType<typeof createGroupCsgTask>
      }
    >
  >(new Map())
  const assemblyCsgWaitRef = React.useRef<
    Map<string, { sig: string; quiet: boolean; timer: number }>
  >(new Map())
  const assemblyCsgNextRef = React.useRef<
    Map<string, { sig: string; quiet: boolean }>
  >(new Map())
  const cancelledAssemblyCsgRef = React.useRef<Map<string, string>>(new Map())
  const [assemblyCsgVersion, setAssemblyCsgVersion] = React.useState(0)
  const [svgModal, setSvgModal] = React.useState<SvgModalState | null>(null)
  const [imageModal, setImageModal] = React.useState<ImageModalState | null>(null)
  const [savedBadge, setSavedBadge] = React.useState(false)

  const shownAssemblyGeometry = (groupId: string) =>
    (
      sceneRef.current as {
        csgPreviewMap?: Map<string, { mesh: THREE.Mesh }>
      } | null
    )?.csgPreviewMap?.get(groupId)?.mesh.geometry

  const runAssemblyCsg = React.useCallback((groupId: string) => {
    if (assemblyCsgFlightRef.current.has(groupId)) return
    const currentObjects = objectsRef.current
    const group = currentObjects.find((o) => o.id === groupId && o.isAssembly)
    if (!group || !assemblyShowsUnifiedPreview(currentObjects, group)) return
    const sig = assemblyCsgSignature(currentObjects, group)
    if (assemblyCsgCacheRef.current.get(groupId)?.sig === sig) return
    if (cancelledAssemblyCsgRef.current.get(groupId) === sig) return

    const quiet =
      assemblyCsgNextRef.current.get(groupId)?.quiet ??
      assemblyCsgWaitRef.current.get(groupId)?.quiet ??
      true
    assemblyCsgNextRef.current.delete(groupId)
    const task = createGroupCsgTask(
      {
        type: "assembly",
        objects: [group, ...descendantsOf(currentObjects, groupId)].map(
          packSceneObject
        ),
        groupId,
      },
      quiet ? undefined : advanceLoadingProgress
    )
    assemblyCsgFlightRef.current.set(groupId, { sig, quiet, task })
    if (!quiet) {
      activeCsgTaskRef.current = task
      setCanCancelCsgTask(true)
      setLoadingText("Updating group...")
    }
    task.promise
      .then(({ geometry, partCount }) => {
        const latestObjects = objectsRef.current
        const latest = latestObjects.find(
          (object) => object.id === groupId && object.isAssembly
        )
        const latestSig =
          latest && assemblyShowsUnifiedPreview(latestObjects, latest)
            ? assemblyCsgSignature(latestObjects, latest)
            : null
        if (latestSig !== sig) {
          geometry.dispose()
          if (latestSig) {
            assemblyCsgNextRef.current.set(groupId, { sig: latestSig, quiet })
          }
          return
        }
        const prev = assemblyCsgCacheRef.current.get(groupId)
        assemblyCsgCacheRef.current.set(groupId, { sig, geometry, partCount })
        const shown = shownAssemblyGeometry(groupId)
        if (
          prev &&
          prev.geometry !== geometry &&
          prev.geometry !== shown
        ) {
          prev.geometry.dispose()
        }
        cancelledAssemblyCsgRef.current.delete(groupId)
        setAssemblyCsgVersion((version) => version + 1)
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") {
          cancelledAssemblyCsgRef.current.set(groupId, sig)
        } else {
          console.error(error)
        }
      })
      .finally(() => {
        if (assemblyCsgFlightRef.current.get(groupId)?.sig === sig) {
          assemblyCsgFlightRef.current.delete(groupId)
        }
        if (activeCsgTaskRef.current === task) {
          activeCsgTaskRef.current = null
          setCanCancelCsgTask(false)
        }
        if (!quiet) setLoadingText("")
        if (assemblyCsgNextRef.current.has(groupId)) {
          assemblyCsgNextRef.current.delete(groupId)
          runAssemblyCsg(groupId)
        }
      })
  }, [])

  const requestAssemblyCsg = React.useCallback(
    (groupId: string, options?: { quiet?: boolean }) => {
      const quiet = Boolean(options?.quiet)
      const currentObjects = objectsRef.current
      const group = currentObjects.find(
        (object) => object.id === groupId && object.isAssembly
      )
      if (!group || !assemblyShowsUnifiedPreview(currentObjects, group)) return
      const sig = assemblyCsgSignature(currentObjects, group)
      if (assemblyCsgCacheRef.current.get(groupId)?.sig === sig) return
      if (cancelledAssemblyCsgRef.current.get(groupId) === sig) return

      const flight = assemblyCsgFlightRef.current.get(groupId)
      if (flight) {
        if (flight.sig !== sig) {
          assemblyCsgNextRef.current.set(groupId, { sig, quiet })
        }
        return
      }

      const waiting = assemblyCsgWaitRef.current.get(groupId)
      if (waiting?.sig === sig) return
      if (waiting) window.clearTimeout(waiting.timer)
      const timer = window.setTimeout(() => {
        assemblyCsgWaitRef.current.delete(groupId)
        runAssemblyCsg(groupId)
      }, 150)
      assemblyCsgWaitRef.current.set(groupId, { sig, quiet, timer })
    },
    [runAssemblyCsg]
  )

  const [showGrid, setShowGrid] = React.useState(true)
  const [showScaleRef, setShowScaleRef] = React.useState(false)
  const [isTurntable, setIsTurntable] = React.useState(false)
  const [lengthUnit, setLengthUnit] = React.useState<"cm" | "mm">("mm")
  const [scaleUnit, setScaleUnit] = React.useState<DimUnit>("mm")
  React.useEffect(() => {
    setScaleUnit((prev) => (prev === "%" ? prev : lengthUnit))
  }, [lengthUnit])
  const [snapEnabled, setSnapEnabled] = React.useState(true)
  const [objectSnapEnabled, setObjectSnapEnabled] = React.useState(true)
  const [snapStepMm, setSnapStepMm] = React.useState(0.5)
  const snapPositionValue = React.useCallback(
    (value: number) =>
      snapEnabled ? snapCm(value, snapStepMm / 10) : value,
    [snapEnabled, snapStepMm]
  )
  const [lockProp, setLockProp] = React.useState(true)
  const [copiedShot, setCopiedShot] = React.useState(false)
  const [autosaveQuotaWarn, setAutosaveQuotaWarn] = React.useState(false)
  const quotaWarnDismissedRef = React.useRef(false)

  useAutosave({
    hydratedRef,
    editingGroupState,
    objects,
    gridSizeCm,
    gridDepthCm,
    gridStepCm,
    plateName,
    printerLabel: platePrinterLabel,
    plateAxes,
    setPlateAxes,
    setGridSizeCm,
    setGridDepthCm,
    setGridStepCm,
    setPlateSizeText,
    setPlateDepthText,
    setPlateStepText,
    setPlatePrinterLabel: (val) => {
      setPlatePrinterLabel(val)
      setPlatePrinterLabelDraft(val)
    },
    setPlateName,
    syncLiveGeometries: (nextObjects, nextEditingGroup) =>
      syncLiveGeometries(nextObjects, nextEditingGroup),
    setObjects,
    setSceneStructureRevision,
    setSelectedIds,
    measurements,
    setMeasurements,
    onQuotaExceeded: () => {
      if (!quotaWarnDismissedRef.current) {
        setAutosaveQuotaWarn(true)
      }
    },
    onSaveSuccess: () => {
      quotaWarnDismissedRef.current = false
      setAutosaveQuotaWarn(false)
    },
  })

  const objectsRef = React.useRef(objects)
  const selectedIdsRef = React.useRef(selectedIds)
  React.useEffect(() => {
    setDiagnosticSceneStatsProvider(() => {
      const list = objectsRef.current
      let triangleCount = 0
      for (const obj of list) {
        const g = obj.geometry
        if (!g) continue
        if (g.index) {
          triangleCount += Math.floor(g.index.count / 3)
        } else {
          const pos = g.getAttribute("position")
          if (pos) triangleCount += Math.floor(pos.count / 3)
        }
      }
      return {
        objectCount: list.length,
        triangleCount,
        selectedCount: selectedIdsRef.current.length,
      }
    })
    return () => setDiagnosticSceneStatsProvider(null)
  }, [])
  const editingGroupStateRef = React.useRef<EditingGroupState | null>(null)
  const currentFolderIdRef = React.useRef<string | null>(null)
  const liveHeldGeometriesRef = React.useRef<Set<THREE.BufferGeometry>>(
    new Set()
  )
  const syncLiveGeometries = React.useCallback(
    (
      nextObjects: SceneObject[],
      nextEditingGroup: EditingGroupState | null
    ) => {
      liveHeldGeometriesRef.current = reconcileLiveGeometries(
        liveHeldGeometriesRef.current,
        nextObjects,
        nextEditingGroup
      )
    },
    []
  )
  React.useLayoutEffect(() => {
    syncLiveGeometries(objects, editingGroupState)
  }, [objects, editingGroupState, syncLiveGeometries])
  React.useEffect(
    () => () => {
      syncLiveGeometries([], null)
    },
    [syncLiveGeometries]
  )
  objectsRef.current = objects
  selectedIdsRef.current = selectedIds
  editingGroupStateRef.current = editingGroupState
  currentFolderIdRef.current = currentFolderId
  const captureHistoryRef = React.useRef<() => EditorSnapshot>(() =>
    makeSnapshot([], null, [], null)
  )
  const pushPastRef = React.useRef<((snap: EditorSnapshot) => void) | null>(null)
  const {
    flashingMeasure,
    handleSaveMeasurement,
    handleUpdateMeasurementOffset,
    handleSyncMeasurementDistances,
    handleToggleMeasurementVisible,
    handleDeleteMeasurement,
    handleClearMeasurements,
    handleFlashMeasurement,
    handleScaleMeasurement,
  } = useMeasurements({
    measurementsRef,
    setMeasurements,
    measureProportional,
    objectsRef,
    editingGroupStateRef,
    selectedIdsRef,
    currentFolderIdRef,
    pushPastRef,
    commitObjectsRef,
    setConfirmDialog,
    t,
  })
  captureHistoryRef.current = () =>
    makeSnapshot(
      objectsRef.current,
      editingGroupStateRef.current,
      selectedIdsRef.current,
      currentFolderIdRef.current,
      measurementsRef.current
    )

  const applySnapshot = React.useCallback(
    (snapshot: EditorSnapshot) => {
      syncLiveGeometries(snapshot.objects, snapshot.editingGroup)
      objectsRef.current = snapshot.objects
      selectedIdsRef.current = snapshot.selectedIds
      editingGroupStateRef.current = snapshot.editingGroup
      currentFolderIdRef.current = snapshot.currentFolderId ?? null
      sceneRef.current?.syncSceneTransforms?.(snapshot.objects)
      setObjects(snapshot.objects)
      setSceneStructureRevision((revision) => revision + 1)
      setSelectedIds(snapshot.selectedIds)
      setEditingGroupState(snapshot.editingGroup)
      setCurrentFolderId(snapshot.currentFolderId ?? null)
      if (snapshot.measurements !== undefined) {
        setMeasurements(snapshot.measurements)
      }
    },
    [syncLiveGeometries]
  )

  const {
    historyRef,
    histFlags,
    syncHistFlags,
    pushPast,
    beginHistorySession,
    handleUndo,
    handleRedo,
    clearHistory,
    getLastPastTs,
    getLastFutureTs,
  } = useUndoRedo({
    historyCap: HISTORY_CAP,
    captureSnapshot: () => captureHistoryRef.current(),
    applySnapshot,
  })
  pushPastRef.current = pushPast

  const navigateFolderBack = React.useCallback(() => {
    const fid = currentFolderIdRef.current
    if (!fid) return
    const cur = objectsRef.current.find((o) => o.id === fid)
    const nextFid = cur?.parentId ?? null
    setCurrentFolderId(nextFid)
    setSelectedIds(cur ? [cur.id] : [])
  }, [])

  const commitObjects = React.useCallback(
    (updater: (prev: SceneObject[]) => SceneObject[], recordHistory = true) => {
      const prev = objectsRef.current
      const updated = updater(prev)
      if (updated === prev) return
      const previousById = new Map(prev.map((object) => [object.id, object]))
      let next = updated.map((object) => {
        const previous = previousById.get(object.id)
        if (
          !previous ||
          (previous.scale.sx === object.scale.sx &&
            previous.scale.sy === object.scale.sy &&
            previous.scale.sz === object.scale.sz)
        ) {
          return object
        }
        if (
          !primitiveSupportsEdgeBevel(object.primitiveKind) ||
          !primitiveHasActiveEdgeBevel(object)
        ) {
          return object
        }
        const treatment = readPrimitiveEdgeTreatment(object)
        const sizeMm = readPrimitiveEdgeSizeMm(object)
        if (treatment !== "fillet" && treatment !== "chamfer") {
          return object
        }
        const edgeGeom = createScaledEdgeGeometry(
          object.primitiveKind,
          object.baseDim,
          object.scale,
          sizeMm,
          treatment,
          object.primitiveKind === "prism"
            ? { prismWalls: object.prismWalls }
            : undefined
        )
        let regenerated: SceneObject = {
          ...object,
          geometry: edgeGeom,
          hollowBaseGeometry: undefined,
          deformBaseGeometry: undefined,
          inflateBaseGeometry: undefined,
        }
        if (object.deform) {
          regenerated = applyDeformModifier(
            { ...regenerated, deform: undefined, deformBaseGeometry: undefined },
            object.deform
          )
        }
        if (object.inflateMm) {
          const inflateInput = regenerated.geometry
          regenerated = {
            ...regenerated,
            inflateBaseGeometry: inflateInput,
            geometry: inflateGeometry(inflateInput, object.inflateMm),
          }
        }
        if (!object.hollowMm) return regenerated
        return applyHollowModifier(
          regenerated,
          object.hollowMm,
          Boolean(object.hollowOpenTop),
          Boolean(object.hollowOpenBottom),
          object.hollowOpenTopMm ?? 1,
          object.hollowOpenBottomMm ?? 1
        ).object
      })

      // Sync shared model properties and assembly subtrees across linked instances
      next = syncInstancesInObjects(prev, next, uid)

      if (recordHistory) {
        pushPast(
          makeSnapshot(
            prev,
            editingGroupStateRef.current,
            selectedIdsRef.current,
            currentFolderIdRef.current,
            measurementsRef.current
          )
        )
      }
      objectsRef.current = next
      syncLiveGeometries(next, editingGroupStateRef.current)
      const transformOnly = isSceneObjectsTransformOnlyChange(prev, next)
      if (transformOnly) {
        sceneRef.current?.syncSceneTransforms?.(next)
        setTransformPreview(null)
        setObjects(next)
        return
      }
      setTransformPreview(null)
      setObjects(next)
      setSceneStructureRevision((revision) => revision + 1)
    },
    [pushPast, syncLiveGeometries]
  )

  React.useEffect(() => {
    void loadTextFont("lato_bold")
    return onTextFontLoaded((loadedFontId) => {
      commitObjects(
        (prev) =>
          prev.map((object) => {
            if (!isTextSceneObject(object)) return object
            const textData = object.textData ?? DEFAULT_TEXT_SHAPE_DATA
            if (textData.fontId !== loadedFontId) return object
            const geometry = createTextShapeGeometry(textData)
            return {
              ...object,
              geometry,
              baseDim: baseDimCmFromGeometry(geometry),
              partCount: connectedComponentCount(geometry),
            }
          }),
        false
      )
    })
  }, [commitObjects])

  // Undo/Redo handlers provided by useUndoRedo above

  // ========================================================================
  // GROUP ISOLATE MODE (NEVER TOUCHES CAMERA)
  // ========================================================================
  const enterGroupIsolation = React.useCallback(
    (groupId: string, initialChildIndex?: number) => {
      if (editingGroupState) return
      const grp = objects.find((o) => o.id === groupId)
      const mesh = sceneRef.current?.meshMap.get(groupId)
      if (!grp?.groupChildren?.length || !mesh) return

      mesh.updateMatrixWorld(true)
      const { cx, cy, minZ } = grp.groupOriginWorld || { cx: 0, cy: 0, minZ: 0 }
      const toGroupLocal = new THREE.Matrix4().makeTranslation(-cx, -cy, -minZ)
      const fullDelta = mesh.matrixWorld.clone().multiply(toGroupLocal)

      const editableChildren: SceneObject[] = grp.groupChildren.map((c, idx) => {
        const g = c.geometry.clone()
        g.applyMatrix4(fullDelta)
        g.computeBoundingBox()
        const bb = g.boundingBox!
        const pcx = (bb.min.x + bb.max.x) / 2
        const pcy = (bb.min.y + bb.max.y) / 2
        const pminZ = bb.min.z
        g.translate(-pcx, -pcy, -pminZ)
        g.computeBoundingBox()
        const b2 = g.boundingBox!
        return {
          id: uid(`gchild_${idx}`),
          name: c.name,
          color: c.color,
          opacity: c.opacity ?? 1,
          isHole: Boolean(c.isHole),
          partCount: connectedComponentCount(g),
          visible: c.visible !== false,
          isGroupMember: true,
          geometry: g,
          baseDim: {
            x: Math.max(0.01, (b2.max.x - b2.min.x) / 10),
            y: Math.max(0.01, (b2.max.y - b2.min.y) / 10),
            z: Math.max(0.01, (b2.max.z - b2.min.z) / 10),
          },
          scale: { sx: 1, sy: 1, sz: 1 },
          pos: {
            x: Number((pcx / 10).toFixed(2)),
            y: Number((pcy / 10).toFixed(2)),
            z: Number((pminZ / 10).toFixed(2)),
          },
          rot: { x: 0, y: 0, z: 0 },
        }
      })

      const others = objects.filter((o) => o.id !== groupId)
      pushPast(makeSnapshot(objects, editingGroupState, selectedIds))
      setEditingGroupState({
        groupId: grp.id,
        groupName: grp.name,
        groupIndex: objects.findIndex((o) => o.id === grp.id),
        isHole: Boolean(grp.isHole),
        originalGroup: cloneSceneObject(grp),
        children: editableChildren,
        otherObjects: others,
      })

      setObjects([
        ...editableChildren,
        ...others.map((o) => ({ ...o, isGhostContext: true })),
      ])
      setSceneStructureRevision((revision) => revision + 1)
      const targetChild =
        editableChildren[initialChildIndex ?? 0] || editableChildren[0]
      setSelectedIds(targetChild ? [targetChild.id] : [])
    },
    [editingGroupState, objects, selectedIds, pushPast]
  )

  const cancelGroupIsolation = React.useCallback(() => {
    const state = editingGroupStateRef.current
    if (!state) return
    activeCsgTaskRef.current?.cancel()
    const restored = [...state.otherObjects]
    restored.splice(
      Math.max(0, Math.min(state.groupIndex, restored.length)),
      0,
      state.originalGroup
    )
    pushPast(
      makeSnapshot(
        objectsRef.current,
        state,
        selectedIdsRef.current,
        currentFolderIdRef.current
      )
    )
    editingGroupStateRef.current = null
    setEditingGroupState(null)
    commitObjects(() => restored, false)
    setSelectedIds([state.originalGroup.id])
    setLoadingText("")
  }, [commitObjects, pushPast])

  const exitGroupIsolation = React.useCallback(
    async (nextSelectedIdsAfterExit?: string[]) => {
      if (!editingGroupState || !sceneRef.current) return
      const { groupId, groupName, groupIndex, otherObjects } = editingGroupState
      const currentMembers = objects.filter((o) => o.isGroupMember)
      const activeMembers = currentMembers.filter((o) => o.visible)
      const solids = activeMembers.filter((t) => !t.isHole)

      const getBakedWorldGeom = (o: SceneObject) => {
        const mesh = sceneRef.current?.meshMap.get(o.id)
        if (mesh) {
          mesh.updateMatrixWorld(true)
          const g = o.geometry.clone()
          g.applyMatrix4(mesh.matrixWorld)
          return g
        }
        const g = o.geometry.clone()
        g.scale(o.scale.sx, o.scale.sy, o.scale.sz)
        g.applyQuaternion(
          new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              THREE.MathUtils.degToRad(o.rot.x),
              THREE.MathUtils.degToRad(o.rot.y),
              THREE.MathUtils.degToRad(o.rot.z),
              "ZYX"
            )
          )
        )
        g.translate(o.pos.x * 10, o.pos.y * 10, o.pos.z * 10)
        return g
      }

      const allBakedChildren = currentMembers.map((m) => ({
        name: m.name,
        color: m.color,
        opacity: m.opacity ?? 1,
        isHole: Boolean(m.isHole),
        visible: m.visible,
        geometry: getBakedWorldGeom(m),
      }))

      if (!solids.length) {
        pushPast(
          makeSnapshot(
            objectsRef.current,
            editingGroupStateRef.current,
            selectedIdsRef.current
          )
        )
        editingGroupStateRef.current = null
        setEditingGroupState(null)
        commitObjects(() => otherObjects, false)
        setSelectedIds(
          nextSelectedIdsAfterExit ||
            (otherObjects[0] ? [otherObjects[0].id] : [])
        )
        return
      }

      setLoadingText("Updating group...")
      await new Promise((r) => setTimeout(r, 20))
      try {
        const bakedSolids = allBakedChildren.filter((c) => c.visible && !c.isHole)
        const bakedHoles = allBakedChildren.filter((c) => c.visible && c.isHole)
        const { geometry: resultGeom, partCount } = await runCsgTask({
          type: "update",
          solids: bakedSolids.map((child) => ({
            geometry: packGeometry(child.geometry),
            color: child.color,
          })),
          holes: bakedHoles.map((child) => ({
            geometry: packGeometry(child.geometry),
          })),
        })
        if (!isGroupColorTransparent(bakedSolids[0].color)) {
        resultGeom.deleteAttribute("color")
      }
      resultGeom.computeBoundingBox()
        const bb = resultGeom.boundingBox!
        if (!isFinite(bb.min.x)) throw new Error("Empty boolean result")

        const cx = (bb.min.x + bb.max.x) / 2
        const cy = (bb.min.y + bb.max.y) / 2
        const minZ = bb.min.z
        resultGeom.translate(-cx, -cy, -minZ)
        if (!isGroupColorTransparent(bakedSolids[0].color)) {
        resultGeom.deleteAttribute("color")
      }
      resultGeom.computeBoundingBox()
        const b2 = resultGeom.boundingBox!

        const updatedGroup: SceneObject = {
          id: groupId,
          name: groupName,
          color: bakedSolids[0].color,
          opacity: bakedSolids[0].opacity ?? 1,
          isHole: editingGroupState.isHole,
          partCount,
          groupChildren: allBakedChildren,
          groupOriginWorld: { cx, cy, minZ },
          visible: true,
          geometry: resultGeom,
          baseDim: {
            x: Math.max(0.01, (b2.max.x - b2.min.x) / 10),
            y: Math.max(0.01, (b2.max.y - b2.min.y) / 10),
            z: Math.max(0.01, (b2.max.z - b2.min.z) / 10),
          },
          scale: { sx: 1, sy: 1, sz: 1 },
          pos: {
            x: Number((cx / 10).toFixed(2)),
            y: Number((cy / 10).toFixed(2)),
            z: Number((minZ / 10).toFixed(2)),
          },
          rot: { x: 0, y: 0, z: 0 },
        }

        pushPast(
          makeSnapshot(
            objectsRef.current,
            editingGroupStateRef.current,
            selectedIdsRef.current
          )
        )
        editingGroupStateRef.current = null
        setEditingGroupState(null)
        commitObjects(() => {
          const next = [...otherObjects]
          next.splice(
            Math.max(0, Math.min(groupIndex, next.length)),
            0,
            updatedGroup
          )
          return next
        }, false)
        setSelectedIds(nextSelectedIdsAfterExit || [groupId])
      } catch (err) {
        if (!(err instanceof Error && err.name === "AbortError")) {
          console.error(err)
          alert(t("app.err.booleanFailed"))
        }
      } finally {
        setLoadingText("")
      }
    },
    [editingGroupState, objects, commitObjects, pushPast]
  )

  const primarySelectedId = selectedIds[selectedIds.length - 1] || null
  const selectedObj = React.useMemo(
    () => objects.find((o) => o.id === primarySelectedId) || null,
    [objects, primarySelectedId]
  )

  React.useEffect(() => {
    setTransformPreview(null)
  }, [primarySelectedId])

  const handleTransformPreview = React.useCallback(
    (
      preview: {
        id: string
        pos: SceneObject["pos"]
        rot: SceneObject["rot"]
        scale: SceneObject["scale"]
      } | null
    ) => {
      setTransformPreview((current) => {
        if (!preview) return current === null ? current : null
        if (
          current?.id === preview.id &&
          current.pos.x === preview.pos.x &&
          current.pos.y === preview.pos.y &&
          current.pos.z === preview.pos.z &&
          current.rot.x === preview.rot.x &&
          current.rot.y === preview.rot.y &&
          current.rot.z === preview.rot.z &&
          current.scale.sx === preview.scale.sx &&
          current.scale.sy === preview.scale.sy &&
          current.scale.sz === preview.scale.sz
        ) {
          return current
        }
        return preview
      })
    },
    []
  )

  const inspectorSelectedObj = React.useMemo(() => {
    if (!selectedObj) return null
    if (!transformPreview || transformPreview.id !== selectedObj.id) {
      return selectedObj
    }
    return {
      ...selectedObj,
      pos: transformPreview.pos,
      rot: transformPreview.rot,
      scale: transformPreview.scale,
    }
  }, [selectedObj, transformPreview])
  const selectedTriCount = React.useMemo(() => {
    if (!selectedIds.length) return 0
    const set = new Set(selectedIds)
    return objects.reduce(
      (sum, o) =>
        set.has(o.id) && !o.isGhostContext
          ? sum + getTriangleCount(o.geometry)
          : sum,
      0
    )
  }, [objects, selectedIds])

  const getWorldMinZMm = React.useCallback((o: SceneObject) => {
    const node =
      sceneRef.current?.objectMap.get(o.id) ||
      sceneRef.current?.meshMap.get(o.id)
    if (node) {
      sceneRef.current?.scene.updateMatrixWorld(true)
      node.updateMatrixWorld(true)
      return lowestSolidWorldZ(node, objects)
    }
    return Infinity
  }, [objects])

  const isAnySelectedOffPlate = React.useMemo(() => {
    if (!selectedIds.length) return false
    return objects.some(
      (o) => {
        if (!selectedIds.includes(o.id) || o.isGhostContext) return false
        const minZ = getWorldMinZMm(o)
        return Number.isFinite(minZ) && Math.abs(minZ) > 0.15
      }
    )
  }, [objects, selectedIds, getWorldMinZMm])

  const isAnySelectedOffCenter = React.useMemo(() => {
    if (!selectedIds.length) return false
    const roots = selectionRoots(objects, selectedIds).filter(
      (root) => !root.isGhostContext
    )
    if (!roots.length) return false
    const centerMm = selectionBBoxCenterInParent(objects, selectedIds, null)
    const cx = centerMm.x / 10
    const cy = centerMm.y / 10
    return Math.abs(cx) > 0.015 || Math.abs(cy) > 0.015
  }, [objects, selectedIds])

  const handleDropToPlate = React.useCallback(() => {
    if (!selectedIds.length) return
    const state = sceneRef.current
    if (!state) return
    commitObjects(
      (prev) => {
        const roots = selectionRoots(prev, selectedIds).filter(
          (root) => !root.isGhostContext
        )
        let next = [...prev]
        for (const root of roots) {
          const node =
            state.objectMap.get(root.id) || state.meshMap.get(root.id)
          if (!node) continue

          state.scene.updateMatrixWorld(true)
          node.updateMatrixWorld(true)
          const minZ = lowestSolidWorldZ(node, prev)
          if (!Number.isFinite(minZ)) continue

          const targetWorld = node.matrixWorld.clone()
          targetWorld.elements[14] -= minZ
          const parentWorld = node.parent?.matrixWorld || new THREE.Matrix4()
          const targetLocal = parentWorld
            .clone()
            .invert()
            .multiply(targetWorld)
          targetLocal.decompose(node.position, node.quaternion, node.scale)
          node.updateMatrixWorld(true)
          state.scene.updateMatrixWorld(true)

          const updatedRoot = applyWorldMatrixToObject(next, root, targetWorld)
          next = next.map((o) => (o.id === root.id ? updatedRoot : o))
        }
        return next
      }
    )
  }, [selectedIds, commitObjects])

  const handleAutoArrangePlate = React.useCallback(() => {
    if (editingGroupState) return
    commitObjects((prev) => {
      const targetParentId = currentFolderId || null
      const roots = prev.filter(
        (o) =>
          (o.parentId || null) === targetParentId &&
          o.visible &&
          !o.isGhostContext
      )
      if (!roots.length) return prev
      const deltas = computePlateArrangement(prev, roots, gridSizeCm, gridDepthCm)
      if (!deltas.size) return prev
      let changed = false
      const next = prev.map((o) => {
        const delta = deltas.get(o.id)
        if (!delta) return o
        const dxCm = delta.dxMm / 10
        const dyCm = delta.dyMm / 10
        if (
          !delta.rotateZDeg &&
          Math.abs(dxCm) < 1e-4 &&
          Math.abs(dyCm) < 1e-4
        ) {
          return o
        }
        changed = true
        let nextRot = o.rot
        if (delta.rotateZDeg) {
          const euler = new THREE.Euler(
            THREE.MathUtils.degToRad(o.rot.x),
            THREE.MathUtils.degToRad(o.rot.y),
            THREE.MathUtils.degToRad(o.rot.z),
            "ZYX"
          )
          const qCur = new THREE.Quaternion().setFromEuler(euler)
          const qZ = new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 0, 1),
            THREE.MathUtils.degToRad(delta.rotateZDeg)
          )
          const out = new THREE.Euler().setFromQuaternion(qZ.multiply(qCur), "ZYX")
          nextRot = {
            x: Number(THREE.MathUtils.radToDeg(out.x).toFixed(3)),
            y: Number(THREE.MathUtils.radToDeg(out.y).toFixed(3)),
            z: Number(THREE.MathUtils.radToDeg(out.z).toFixed(3)),
          }
        }
        return {
          ...o,
          rot: nextRot,
          pos: {
            ...o.pos,
            x: Number((o.pos.x + dxCm).toFixed(3)),
            y: Number((o.pos.y + dyCm).toFixed(3)),
          },
        }
      })
      return changed ? next : prev
    })
  }, [editingGroupState, currentFolderId, gridSizeCm, gridDepthCm, commitObjects])

  const isScaleModified = Boolean(selectedObj && isScaleAwayFromHome(selectedObj))
  const isPosModified = Boolean(selectedObj && isPosAwayFromHome(selectedObj))
  const isRotModified = Boolean(selectedObj && isRotAwayFromHome(selectedObj))
  const canGroupSelected = React.useMemo(
    () =>
      !editingGroupState &&
      canGroupSelection(objects, selectedIds, currentFolderId),
    [editingGroupState, objects, selectedIds, currentFolderId]
  )
  const selectedAssemblyDescendants = selectedObj?.isAssembly
    ? descendantsOf(objects, selectedObj.id)
    : []
  const selectedLegacyGroupSplitCount = React.useMemo(
    () =>
      selectedObj?.groupChildren?.reduce(
        (count, child) =>
          count + Math.max(1, connectedComponentCount(child.geometry)),
        0
      ) || 0,
    [selectedObj]
  )
  const selectedLegacyGroupHasBooleanCut = Boolean(
    selectedObj?.visible &&
      selectedObj.groupChildren?.some(
        (child) => child.visible !== false && !child.isHole
      ) &&
      selectedObj.groupChildren.some(
        (child) => child.visible !== false && child.isHole
      )
  )
  const selectedBooleanSplitCount = React.useMemo(() => {
    if (!selectedObj) return null
    try {
      if (selectedObj.isAssembly) {
        const childMeshes = descendantsOf(objects, selectedObj.id).filter(
          (child) => !child.isAssembly
        )
        const hiddenCount = childMeshes
          .filter(
            (child) =>
              !selectedObj.visible ||
              !isVisibleWithinAssembly(objects, child, selectedObj.id)
          )
          .reduce(
            (count, child) => count + Math.max(1, child.partCount || 1),
            0
          )
        if (!assemblyHasVisibleHole(objects, selectedObj.id)) {
          const visibleSolidCount = childMeshes
            .filter(
              (child) =>
                selectedObj.visible &&
                isVisibleWithinAssembly(objects, child, selectedObj.id) &&
                !isHoleWithinAssembly(objects, child, selectedObj.id)
            )
            .reduce(
              (count, child) => count + Math.max(1, child.partCount || 1),
              0
            )
          return visibleSolidCount + hiddenCount
        }
        const sig = assemblyCsgSignature(objects, selectedObj)
        const cached = assemblyCsgCacheRef.current.get(selectedObj.id)
        if (!cached || cached.sig !== sig) return null
        return cached.partCount + hiddenCount
      }

      const legacyChildren = selectedObj.groupChildren
      if (legacyChildren?.length && selectedLegacyGroupHasBooleanCut) {
        const { cx, cy, minZ } = selectedObj.groupOriginWorld || {
          cx: 0,
          cy: 0,
          minZ: 0,
        }
        const parentId = selectedObj.parentId ?? null
        const fullDelta = parentWorldMatrix(objects, parentId)
          .invert()
          .multiply(worldMatrixOf(objects, selectedObj))
          .multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, -minZ))
        const transformedChildren = legacyChildren.map((child) => ({
          ...child,
          geometry: child.geometry.clone().applyMatrix4(fullDelta),
        }))
        const visibleChildren = transformedChildren.filter(
          (child) => selectedObj.visible && child.visible !== false
        )
        const solids = visibleChildren.filter((child) => !child.isHole)
        const holes = visibleChildren.filter((child) => child.isHole)
        const result = evaluateCsgUnion(
          solids.map((child) => ({ geometry: child.geometry })),
          holes.map((child) => ({ geometry: child.geometry }))
        )
        const hiddenCount = transformedChildren
          .filter((child) => !visibleChildren.includes(child))
          .reduce(
            (count, child) =>
              count + Math.max(1, connectedComponentCount(child.geometry)),
            0
          )
        return connectedComponentCount(result) + hiddenCount
      }
    } catch {
      return null
    }
    return null
  }, [
    objects,
    selectedObj,
    selectedLegacyGroupHasBooleanCut,
    assemblyCsgVersion,
  ])
  const selectedSplitCount =
    selectedObj?.isAssembly
      ? selectedBooleanSplitCount ?? 0
      : selectedBooleanSplitCount ??
        (selectedObj
          ? selectedObj.groupChildren?.length
            ? selectedLegacyGroupSplitCount
            : Math.max(1, selectedObj.partCount || 1)
          : 0)
  const canSplitSelected = Boolean(
    !editingGroupState &&
      selectedIds.length === 1 &&
      selectedSplitCount > 1 &&
      selectedObj &&
      (selectedObj.isAssembly
        ? true
        : selectedObj.groupChildren?.length
          ? selectedLegacyGroupHasBooleanCut ||
            selectedLegacyGroupSplitCount > selectedObj.groupChildren.length
          : (selectedObj.partCount || 1) > 1)
  )
  const canUngroupSelected = Boolean(
    !editingGroupState &&
      selectedIds.length === 1 &&
      (selectedObj?.isAssembly || (selectedObj?.groupChildren?.length || 0) > 1)
  )
  const canUnifySelected = Boolean(
    !editingGroupState &&
      selectedIds.length === 1 &&
      selectedObj &&
      (selectedObj.isAssembly
        ? descendantsOf(objects, selectedObj.id).some(
            (o) =>
              !o.isAssembly &&
              !o.isHole &&
              isVisibleWithinAssembly(objects, o, selectedObj.id)
          )
        : selectedObj.groupChildren?.some(
            (child) => !child.isHole && child.visible !== false
          ))
  )
  const showDropButton = Boolean(
    (toolMode === "transform" || toolMode === "move") &&
      selectedObj &&
      isAnySelectedOffPlate
  )

  const [dimInputs, setDimInputs] = React.useState({ x: "0", y: "0", z: "0" })
  const [posInputs, setPosInputs] = React.useState({ x: "0", y: "0", z: "0" })
  const [rotInputs, setRotInputs] = React.useState({ x: "0", y: "0", z: "0" })

  const syncAxisTriple = (
    current: { x: string; y: string; z: string },
    next: { x: string; y: string; z: string }
  ) =>
    current.x === next.x && current.y === next.y && current.z === next.z
      ? current
      : next

  React.useEffect(() => {
    if (!inspectorSelectedObj) return
    const { baseDim, scale, pos, rot } = inspectorSelectedObj
    const activeInput = document.activeElement as HTMLInputElement | null
    const editingKind = activeInput?.dataset.transformKind
    const editingAxis = activeInput?.dataset.transformAxis as
      | "x"
      | "y"
      | "z"
      | undefined
    const sizeX = baseDim.x * scale.sx
    const sizeY = baseDim.y * scale.sy
    const sizeZ = baseDim.z * scale.sz
    const nextDimInputs = {
      x: fmtTransform(
        scaleUnit === "%"
          ? scale.sx * 100
          : scaleUnit === "mm"
            ? sizeX * 10
            : sizeX
      ),
      y: fmtTransform(
        scaleUnit === "%"
          ? scale.sy * 100
          : scaleUnit === "mm"
            ? sizeY * 10
            : sizeY
      ),
      z: fmtTransform(
        scaleUnit === "%"
          ? scale.sz * 100
          : scaleUnit === "mm"
            ? sizeZ * 10
            : sizeZ
      ),
    }
    const nextPosInputs = {
      x: fmtTransform(lengthUnit === "mm" ? pos.x * 10 : pos.x),
      y: fmtTransform(lengthUnit === "mm" ? pos.y * 10 : pos.y),
      z: fmtTransform(lengthUnit === "mm" ? pos.z * 10 : pos.z),
    }
    const nextRotInputs = {
      x: fmt(wrapRotationDegrees(rot.x)),
      y: fmt(wrapRotationDegrees(rot.y)),
      z: fmt(wrapRotationDegrees(rot.z)),
    }
    setDimInputs((current) =>
      syncAxisTriple(
        current,
        editingKind === "scale" && editingAxis
          ? { ...nextDimInputs, [editingAxis]: current[editingAxis] }
          : nextDimInputs
      )
    )
    setPosInputs((current) =>
      syncAxisTriple(
        current,
        editingKind === "position" && editingAxis
          ? { ...nextPosInputs, [editingAxis]: current[editingAxis] }
          : nextPosInputs
      )
    )
    setRotInputs((current) =>
      syncAxisTriple(
        current,
        editingKind === "rotation" && editingAxis
          ? { ...nextRotInputs, [editingAxis]: current[editingAxis] }
          : nextRotInputs
      )
    )
  }, [inspectorSelectedObj, scaleUnit, lengthUnit])

  React.useEffect(() => {
    if (toolMode !== "rotate" && layOnFaceMode) setLayOnFaceMode(false)
  }, [toolMode, layOnFaceMode])

  React.useEffect(() => {
    if (toolMode !== "hollow") {
      setClippingPreview((current) =>
        current.enabled ? { ...current, enabled: false } : current
      )
    }
  }, [toolMode])

  const patchObject = React.useCallback(
    (
      id: string,
      fn: (o: SceneObject) => SceneObject,
      recordHistory = true
    ) => {
      commitObjects(
        (prev) => prev.map((o) => (o.id === id ? fn(o) : o)),
        recordHistory
      )
    },
    [commitObjects, editingGroupState]
  )

  const applyTextShapeData = React.useCallback(
    (
      objectId: string,
      textData: NonNullable<SceneObject["textData"]>,
      recordHistory = true
    ) => {
      patchObject(
        objectId,
        (object) => {
          const geometry = createTextShapeGeometry(textData)
          const nextSz = object.scale.sz < 0 ? -1 : 1
          return {
            ...object,
            primitiveKind: object.primitiveKind ?? "text",
            textData,
            geometry,
            baseDim: baseDimCmFromGeometry(geometry),
            scale:
              object.scale.sz === nextSz
                ? object.scale
                : { ...object.scale, sz: nextSz },
            partCount: connectedComponentCount(geometry),
          }
        },
        recordHistory
      )
    },
    [patchObject]
  )

  const syncTextObjectNameFromContent = React.useCallback(
    (
      objectId: string,
      content: string,
      editStart: { name: string; content: string }
    ) => {
      if (!shouldAutoSyncTextObjectName(editStart.name, editStart.content)) {
        return
      }
      const nextName = contentLabelForTextName(content)
      patchObject(
        objectId,
        (object) =>
          object.name === nextName ? object : { ...object, name: nextName },
        true
      )
    },
    [patchObject]
  )

  const enterTextEditor = React.useCallback(
    (objectId: string) => {
      const target = objects.find((object) => object.id === objectId)
      if (!target || !isTextSceneObject(target)) return
      if (!target.textData) {
        patchObject(
          objectId,
          (object) => ({
            ...object,
            primitiveKind: object.primitiveKind ?? "text",
            textData: { ...DEFAULT_TEXT_SHAPE_DATA },
          }),
          false
        )
      }
      setSelectedIds([objectId])
      setInspectorCollapsed(false)
      setEditingTextId(objectId)
    },
    [objects, patchObject]
  )

  const exitTextEditor = React.useCallback(() => {
    setEditingTextId(null)
  }, [])

  const selectToolMode = React.useCallback(
    (mode: ToolMode) => {
      setEditingTextId(null)
      if (mode === "bevel" && selectedIdsRef.current.length === 1) {
        const sel = objectsRef.current.find((o) => o.id === selectedIdsRef.current[0])
        if (sel?.isAssembly) {
          const entered = resolveEnterGroupForSingleMesh(objectsRef.current, sel.id)
          if (entered) {
            setCurrentFolderId(entered.folderId)
            setSelectedIds(entered.selectedId ? [entered.selectedId] : [])
          }
        } else if (
          sel &&
          !sel.isAssembly &&
          (sel.groupChildren?.length || 0) > 1 &&
          !editingGroupStateRef.current
        ) {
          const idx = sel.groupChildren!.findIndex((c) => c.visible !== false && !c.isHole)
          enterGroupIsolation(sel.id, idx >= 0 ? idx : 0)
        }
      }
      setToolMode(mode)
      if (mode !== "transform") trackToolUsed(mode)
    },
    [enterGroupIsolation]
  )

  React.useEffect(() => {
    if (editingTextId) setToolMode("transform")
  }, [editingTextId])

  React.useEffect(() => {
    if (!editingTextId) return
    if (selectedIds.length !== 1 || selectedIds[0] !== editingTextId) {
      setEditingTextId(null)
    }
  }, [editingTextId, selectedIds])

  const arrayParamsRef = React.useRef<ArrayParams>(arrayParams)
  arrayParamsRef.current = arrayParams
  const arrayHistoryRef = React.useRef<{
    past: Array<{ params: ArrayParams; ts: number }>
    future: Array<{ params: ArrayParams; ts: number }>
    lastEditTs: number
  }>({ past: [], future: [], lastEditTs: 0 })
  const [arrayHistFlags, setArrayHistFlags] = React.useState({
    canUndo: false,
    canRedo: false,
  })
  const syncArrayHistFlags = React.useCallback(() => {
    setArrayHistFlags({
      canUndo: arrayHistoryRef.current.past.length > 0,
      canRedo: arrayHistoryRef.current.future.length > 0,
    })
  }, [])
  const clearArrayHistory = React.useCallback(() => {
    if (
      arrayHistoryRef.current.past.length === 0 &&
      arrayHistoryRef.current.future.length === 0 &&
      arrayHistoryRef.current.lastEditTs === 0
    ) {
      return
    }
    arrayHistoryRef.current = { past: [], future: [], lastEditTs: 0 }
    setArrayHistFlags({ canUndo: false, canRedo: false })
  }, [])

  const lastArrayModeRef = React.useRef<Exclude<ArrayParams["mode"], "off">>("linear")
  if (arrayParams.mode !== "off") {
    lastArrayModeRef.current = arrayParams.mode
  }
  const prevSelectedIdsRef = React.useRef<string[]>(selectedIds)
  const suspendedArrayRef = React.useRef<{
    ids: string[]
    params: ArrayParams
  } | null>(null)

  React.useEffect(() => {
    const prevIds = prevSelectedIdsRef.current
    prevSelectedIdsRef.current = selectedIds

    if (toolMode !== "move") {
      suspendedArrayRef.current = null
      clearArrayHistory()
      setArrayParams((prev) => (prev.mode === "off" ? prev : { ...prev, mode: "off" }))
      return
    }

    if (selectedIds.length === 0) {
      if (prevIds.length > 0 && arrayParamsRef.current.mode !== "off") {
        suspendedArrayRef.current = {
          ids: prevIds,
          params: arrayParamsRef.current,
        }
      }
      clearArrayHistory()
      setArrayParams((prev) => (prev.mode === "off" ? prev : { ...prev, mode: "off" }))
      return
    }

    if (prevIds.length === 0 && suspendedArrayRef.current) {
      const suspended = suspendedArrayRef.current
      suspendedArrayRef.current = null
      const sameSelection =
        suspended.ids.length === selectedIds.length &&
        (() => {
          const prevSet = new Set(suspended.ids)
          return selectedIds.every((id) => prevSet.has(id))
        })()
      if (arrayParamsRef.current.mode === "off" && sameSelection) {
        arrayParamsRef.current = suspended.params
        setArrayParams(suspended.params)
      }
    }
  }, [toolMode, selectedIds, clearArrayHistory])

  React.useEffect(() => {
    if (arrayParams.mode === "off") {
      clearArrayHistory()
    }
  }, [arrayParams.mode, clearArrayHistory])

  const setArrayParamsWithHistory = React.useCallback<
    React.Dispatch<React.SetStateAction<ArrayParams>>
  >(
    (updater) => {
      setArrayParams((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater
        if (next === prev) return prev
        if (next.mode === "off") {
          suspendedArrayRef.current = null
          arrayHistoryRef.current = { past: [], future: [], lastEditTs: 0 }
          setTimeout(syncArrayHistFlags, 0)
          arrayParamsRef.current = next
          return next
        }
        if (prev.mode !== "off" && JSON.stringify(prev) !== JSON.stringify(next)) {
          const now = Date.now()
          if (
            now - arrayHistoryRef.current.lastEditTs > 350 ||
            prev.mode !== next.mode
          ) {
            arrayHistoryRef.current.past.push({ params: prev, ts: now })
            if (arrayHistoryRef.current.past.length > 50) {
              arrayHistoryRef.current.past.shift()
            }
            arrayHistoryRef.current.future = []
            setTimeout(syncArrayHistFlags, 0)
          }
          arrayHistoryRef.current.lastEditTs = now
        }
        arrayParamsRef.current = next
        return next
      })
    },
    [syncArrayHistFlags]
  )

  const arrayCopyInfo = React.useMemo(() => {
    if (toolMode !== "move" || arrayParams.mode === "off" || selectedIds.length === 0) {
      return {
        copies: 0,
        total: 0,
        capped: false,
        effectiveRadiusMm: arrayParams.radialRadiusMm,
        selectionSizeMm: undefined as Vec3 | undefined,
      }
    }
    const roots = selectionRoots(objects, selectedIds).filter((r) => !r.isGhostContext)
    if (!roots.length) {
      return {
        copies: 0,
        total: 0,
        capped: false,
        effectiveRadiusMm: arrayParams.radialRadiusMm,
        selectionSizeMm: undefined as Vec3 | undefined,
      }
    }
    const bounds = computeSelectionBoundsMm(
      objects,
      roots.map((r) => r.id)
    )
    if (!bounds) {
      return {
        copies: 0,
        total: 0,
        capped: false,
        effectiveRadiusMm: arrayParams.radialRadiusMm,
        selectionSizeMm: undefined as Vec3 | undefined,
      }
    }
    const res = computeArrayTransforms({
      boundsCenterWorldMm: bounds.centerMm,
      boundsSizeWorldMm: bounds.sizeMm,
      localSizeMm: bounds.localSizeMm,
      sourceWorldQuaternion: bounds.singleWorldQuat,
      params: arrayParams,
    })
    return {
      copies: res.copies.length,
      total: res.totalRequestedCopies,
      capped: res.capped,
      effectiveRadiusMm: res.radiusMm ?? arrayParams.radialRadiusMm,
      selectionSizeMm: {
        x: bounds.sizeMm.x,
        y: bounds.sizeMm.y,
        z: bounds.sizeMm.z,
      },
    }
  }, [toolMode, arrayParams, selectedIds, objects])

  const handleOpenArray = React.useCallback(() => {
    if (selectedIds.length === 0) return
    setEditingTextId(null)
    setToolMode("move")
    setInspectorCollapsed(false)
    setArrayParams((prev) =>
      prev.mode === "off" ? { ...prev, mode: lastArrayModeRef.current } : prev
    )
  }, [selectedIds.length])

  const handleToggleArray = React.useCallback(() => {
    setArrayParams((prev) => {
      if (prev.mode === "off") {
        setInspectorCollapsed(false)
        return { ...prev, mode: lastArrayModeRef.current }
      }
      suspendedArrayRef.current = null
      return { ...prev, mode: "off" }
    })
  }, [])

  const handleResetArray = React.useCallback(() => {
    suspendedArrayRef.current = null
    lastArrayModeRef.current = "linear"
    arrayHistoryRef.current = { past: [], future: [], lastEditTs: 0 }
    setArrayHistFlags({ canUndo: false, canRedo: false })
    arrayParamsRef.current = DEFAULT_ARRAY_PARAMS
    setArrayParams(DEFAULT_ARRAY_PARAMS)
  }, [])

  const effectiveHandleUndo = React.useCallback(() => {
    const arrPast = arrayHistoryRef.current.past
    if (
      arrayParamsRef.current.mode !== "off" &&
      arrPast.length > 0 &&
      arrPast[arrPast.length - 1].ts >= getLastPastTs()
    ) {
      const entry = arrPast.pop()!
      const next = entry.params
      arrayHistoryRef.current.future.push({
        params: arrayParamsRef.current,
        ts: Date.now(),
      })
      arrayHistoryRef.current.lastEditTs = 0
      arrayParamsRef.current = next
      setArrayParams(next)
      syncArrayHistFlags()
      return
    }
    handleUndo()
  }, [getLastPastTs, handleUndo, syncArrayHistFlags])

  const effectiveHandleRedo = React.useCallback(() => {
    const arrFuture = arrayHistoryRef.current.future
    if (
      arrayParamsRef.current.mode !== "off" &&
      arrFuture.length > 0 &&
      arrFuture[arrFuture.length - 1].ts >= getLastFutureTs()
    ) {
      const entry = arrFuture.pop()!
      const next = entry.params
      arrayHistoryRef.current.past.push({
        params: arrayParamsRef.current,
        ts: Date.now(),
      })
      arrayHistoryRef.current.lastEditTs = 0
      arrayParamsRef.current = next
      setArrayParams(next)
      syncArrayHistFlags()
      return
    }
    handleRedo()
  }, [getLastFutureTs, handleRedo, syncArrayHistFlags])

  const effectiveHistFlags = React.useMemo(
    () => ({
      canUndo:
        histFlags.canUndo ||
        (arrayParams.mode !== "off" && arrayHistFlags.canUndo),
      canRedo:
        histFlags.canRedo ||
        (arrayParams.mode !== "off" && arrayHistFlags.canRedo),
    }),
    [histFlags.canUndo, histFlags.canRedo, arrayParams.mode, arrayHistFlags.canUndo, arrayHistFlags.canRedo]
  )

  const acceptTransform = React.useCallback(
    (accept: (o: SceneObject) => SceneObject) => {
      if (!selectedObj) return
      commitObjects((prev) => {
        const current = prev.find((o) => o.id === selectedObj.id)
        if (!current) return prev
        const accepted = accept(current)
        if (!current.isAssembly) {
          return prev.map((o) => (o.id === current.id ? accepted : o))
        }

        const delta = objectLocalMatrix(accepted)
          .invert()
          .multiply(objectLocalMatrix(current))
        return prev.map((o) => {
          if (o.id === current.id) return accepted
          if (o.parentId !== current.id) return o
          return applyLocalMatrix(
            o,
            delta.clone().multiply(objectLocalMatrix(o))
          )
        })
      })
    },
    [selectedObj, commitObjects]
  )

  const handleAcceptScale = React.useCallback(() => {
    if (!selectedObj) return
    acceptTransform(acceptScaleAsHome)
  }, [selectedObj, acceptTransform])

  const handleAcceptPos = React.useCallback(() => {
    if (!selectedObj) return
    acceptTransform(acceptPosAsHome)
  }, [selectedObj, acceptTransform])

  const handleAcceptRot = React.useCallback(() => {
    if (!selectedObj) return
    acceptTransform(acceptRotAsHome)
  }, [selectedObj, acceptTransform])

  const patchSelected = React.useCallback(
    (fn: (o: SceneObject) => SceneObject, recordHistory = true) => {
      if (!selectedIds.length) return
      const set = new Set(selectedIds)
      commitObjects(
        (prev) => prev.map((o) => (set.has(o.id) ? fn(o) : o)),
        recordHistory
      )
    },
    [selectedIds, commitObjects, editingGroupState]
  )

  const moveObjectInList = (id: string, direction: -1 | 1) => {
    commitObjects((prev) => {
      const item = prev.find((o) => o.id === id)
      if (!item) return prev
      const siblings = prev.filter(
        (o) =>
          (o.parentId ?? null) === (item.parentId ?? null) &&
          (editingGroupState ? o.isGroupMember : !o.isGhostContext)
      )
      const idx = siblings.findIndex((o) => o.id === id)
      const target = siblings[idx + direction]
      if (!target) return prev
      const itemIdx = prev.findIndex((o) => o.id === id)
      const targetIdx = prev.findIndex((o) => o.id === target.id)
      const copy = [...prev]
      ;[copy[itemIdx], copy[targetIdx]] = [copy[targetIdx], copy[itemIdx]]
      return copy
    })
  }

  const moveObjectInHierarchy = React.useCallback(
    (
      id: string,
      targetId: string,
      placement: "before" | "after" | "inside"
    ) => {
      commitObjects((prev) => {
        const source = prev.find((o) => o.id === id && !o.isGhostContext)
        const target = prev.find((o) => o.id === targetId && !o.isGhostContext)
        if (!source || !target || source.id === target.id) return prev

        if (editingGroupState) {
          if (
            !source.isGroupMember ||
            !target.isGroupMember ||
            placement === "inside"
          ) {
            return prev
          }
        }

        const newParentId =
          placement === "inside" ? target.id : target.parentId ?? null
        if (placement === "inside" && !target.isAssembly) return prev
        if (
          source.isAssembly &&
          newParentId &&
          (newParentId === source.id ||
            descendantsOf(prev, source.id).some((o) => o.id === newParentId))
        ) {
          return prev
        }
        if (
          !editingGroupState &&
          !canPlaceAtParent(prev, newParentId, source.id)
        ) {
          return prev
        }

        const next = [...prev]
        const sourceIndex = next.findIndex((o) => o.id === source.id)
        next.splice(sourceIndex, 1)

        let insertionIndex: number
        if (placement === "inside") {
          const childIndexes = next
            .map((o, index) => (o.parentId === newParentId ? index : -1))
            .filter((index) => index >= 0)
          insertionIndex = childIndexes.length
            ? childIndexes[childIndexes.length - 1] + 1
            : next.findIndex((o) => o.id === newParentId) + 1
        } else {
          const targetIndex = next.findIndex((o) => o.id === target.id)
          insertionIndex = targetIndex + (placement === "after" ? 1 : 0)
        }

        const moved =
          (source.parentId ?? null) === newParentId || editingGroupState
            ? { ...source, parentId: newParentId }
            : reparentKeepingWorld(
                prev,
                source,
                newParentId,
                worldMatrixOf(prev, source)
              )
        next.splice(insertionIndex, 0, moved)
        if (
          next.every(
            (object, index) =>
              object.id === prev[index]?.id &&
              (object.parentId ?? null) === (prev[index]?.parentId ?? null)
          )
        ) {
          return prev
        }
        return next
      })
    },
    [commitObjects, editingGroupState]
  )

  const handleSimplifySelected = async (percentOverride?: number, targetOverride?: SceneObject) => {
    const target = targetOverride ?? selectedObj
    if (!target) return
    const targetId = target.id
    const pct = typeof percentOverride === "number" ? percentOverride : simplifyPercent
    trackToolUsed("simplify")
    setLoadingText(`Simplifying mesh (${Math.round(pct)}%)...`)
    await new Promise((r) => setTimeout(r, 20))
    try {
      const ratio = THREE.MathUtils.clamp(pct / 100, 0.05, 0.9)
      const { geometry: simplifiedGeom, partCount } = await runCsgTask({
        type: "simplify",
        geometry: packGeometry(target.geometry),
        ratio,
      })
      patchObject(targetId, (o) => ({
        ...o,
        geometry: simplifiedGeom,
        partCount,
      }))
      setSimplifyOpen(false)
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        alert(t("app.err.simplifyFailed"))
      }
    } finally {
      setLoadingText("")
    }
  }

  const getUnbakedModifierNames = React.useCallback(
    (targets: SceneObject[]): string[] => {
      const names = new Set<string>()
      for (const o of targets) {
        if (o.isAssembly) continue
        if (hasActiveDeform(o.deform)) names.add("Deform")
        if (
          (o.bevelBaseGeometry && (o.bevelModifiers?.length ?? 0) > 0) ||
          (o.bevelModifiers ?? []).some((e) => e.edges.length > 0) ||
          (toolMode === "bevel" &&
            selectedIds.length === 1 &&
            selectedIds[0] === o.id &&
            bevelEntriesRef.current.some((e) => e.edges.length > 0))
        ) {
          names.add("Bevel")
        }
        if (Math.abs(o.hollowMm ?? 0) > 1e-6) names.add("Hollow")
        if (Math.abs(o.inflateMm ?? 0) > 1e-6) names.add("Inflate")
      }
      return Array.from(names)
    },
    [selectedIds, toolMode]
  )

  const confirmBakeModifiersIfNeeded = React.useCallback(
    (
      targets: SceneObject[],
      exclude?: Array<"Deform" | "Bevel" | "Hollow" | "Inflate">
    ): Promise<boolean> => {
      const excluded = new Set(exclude ?? [])
      const modifiers = getUnbakedModifierNames(targets).filter(
        (m) => !excluded.has(m as "Deform" | "Bevel" | "Hollow" | "Inflate")
      )
      if (modifiers.length === 0) return Promise.resolve(true)
      return new Promise((resolve) => {
        setConfirmDialog({
          title: t("app.confirm.bakeModifiersTitle"),
          message: t("app.confirm.bakeModifiersMsg"),
          badges: modifiers,
          confirmLabel: t("app.confirm.bakeModifiersBtn"),
          confirmColor: accent,
          onConfirm: () => {
            setConfirmDialog(null)
            resolve(true)
          },
          onCancel: () => {
            resolve(false)
          },
        })
      })
    },
    [accent, getUnbakedModifierNames, t]
  )

  const applyBakedMeshResult = (
    o: SceneObject,
    geometry: THREE.BufferGeometry,
    partCount: number
  ): SceneObject => ({
    ...o,
    geometry,
    partCount,
    isAssembly: false,
    type: "mesh",
    groupChildren: undefined,
    groupOriginWorld: undefined,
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
    baseDim: baseDimCmFromGeometry(geometry),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  })

  const handleRemeshSelected = async (
    targetObj: SceneObject,
    targetTriangleLevel: number
  ): Promise<boolean> => {
    if (!(await confirmBakeModifiersIfNeeded([targetObj]))) return false
    setLoadingText("Remeshing mesh...")
    await new Promise((r) => setTimeout(r, 20))
    try {
      const { geometry, partCount } = await runCsgTask({
        type: "remesh",
        geometry: packGeometry(targetObj.geometry),
        scale: { ...targetObj.scale },
        targetTriangleLevel,
        preserveHardEdges: false,
      })
      patchObject(targetObj.id, (o) => applyBakedMeshResult(o, geometry, partCount), true)
      return true
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        alert(err instanceof Error ? err.message : "Remesh failed.")
      }
      return false
    } finally {
      setLoadingText("")
    }
  }

  const watertightIssue = useWatertightCheck(
    selectedIds.length === 1 ? selectedObj : null
  )

  const [dismissedHighPolyIds, setDismissedHighPolyIds] = React.useState<Set<string>>(
    () => new Set()
  )
  const highPolyObj = React.useMemo(() => {
    const ok = (o: SceneObject) =>
      !o.isAssembly && !dismissedHighPolyIds.has(o.id) && getTriangleCount(o.geometry) > 400000
    if (selectedObj && ok(selectedObj)) return selectedObj
    if (selectedObj) return null
    return objects.find(ok) ?? null
  }, [objects, selectedObj, dismissedHighPolyIds])

  const handleAutoRepairMesh = async (targetObj: SceneObject): Promise<boolean> => {
    if (repairingMesh) return false
    if (!(await confirmBakeModifiersIfNeeded([targetObj]))) return false
    setRepairingMesh(true)
    setLoadingText(t("watertight.repairing"))
    await new Promise((r) => setTimeout(r, 20))
    try {
      const { geometry, partCount } = await runCsgTask({
        type: "repairMesh",
        geometry: packGeometry(targetObj.geometry),
        scale: { ...targetObj.scale },
      })
      patchObject(targetObj.id, (o) => applyBakedMeshResult(o, geometry, partCount), true)
      setBevelError(null)
      return true
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        alert(err instanceof Error ? err.message : t("watertight.repairFailed"))
      }
      return false
    } finally {
      setRepairingMesh(false)
      setLoadingText("")
    }
  }

  const handleClayPolishSelected = async (
    targetObj: SceneObject,
    strength: number
  ): Promise<boolean> => {
    if (!(await confirmBakeModifiersIfNeeded([targetObj]))) return false
    setLoadingText("Polishing mesh...")
    await new Promise((r) => setTimeout(r, 20))
    try {
      const { geometry, partCount } = await runCsgTask({
        type: "clayPolish",
        geometry: packGeometry(targetObj.geometry),
        scale: { ...targetObj.scale },
        strength,
      })
      patchObject(targetObj.id, (o) => applyBakedMeshResult(o, geometry, partCount), true)
      return true
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        alert(err instanceof Error ? err.message : "Clay Polish failed.")
      }
      return false
    } finally {
      setLoadingText("")
    }
  }

  const [unlinkPrompt, setUnlinkPrompt] = React.useState<{
    objectId: string
    groupId: string
    count: number
  } | null>(null)

  const [linkConfirmPrompt, setLinkConfirmPrompt] = React.useState<{
    targetIds: string[]
    masterName: string
  } | null>(null)

  const applyLinkInstances = React.useCallback(
    (targetIds: string[]) => {
      if (targetIds.length === 0) return
      const idSet = new Set(targetIds)
      commitObjects((prev) => {
        const master = prev.find((o) => idSet.has(o.id))
        if (!master) return prev
        const groupId =
          master.instanceGroupId ||
          `inst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        const linked = prev.map((o) => {
          if (!idSet.has(o.id)) return o
          if (o.id === master.id) {
            return { ...o, instanceGroupId: groupId }
          }
          return {
            ...copySharedInstanceFields(o, master),
            instanceGroupId: groupId,
          }
        })
        return master.isAssembly
          ? syncAssemblySubtreesFromMaster(linked, master.id, targetIds, uid)
          : linked
      })
    },
    [commitObjects]
  )

  const linkSelectedAsInstances = React.useCallback(
    (targetIds: string[]) => {
      if (targetIds.length === 0) return
      const idSet = new Set(targetIds)
      const list = objectsRef.current
      const master = list.find((o) => idSet.has(o.id))
      if (!master) return
      const hasDifferentShape = list.some(
        (o) =>
          idSet.has(o.id) &&
          o.id !== master.id &&
          (o.primitiveKind !== master.primitiveKind ||
            o.scale.sx !== master.scale.sx ||
            o.scale.sy !== master.scale.sy ||
            o.scale.sz !== master.scale.sz ||
            o.baseDim.x !== master.baseDim.x ||
            o.baseDim.y !== master.baseDim.y ||
            o.baseDim.z !== master.baseDim.z ||
            (!o.primitiveKind && o.geometry !== master.geometry))
      )
      if (hasDifferentShape) {
        setLinkConfirmPrompt({ targetIds, masterName: master.name })
        return
      }
      applyLinkInstances(targetIds)
    },
    [applyLinkInstances]
  )

  const requestUnlinkInstance = React.useCallback(
    (objectId: string) => {
      const target = objectsRef.current.find((o) => o.id === objectId)
      if (!target?.instanceGroupId) return
      const groupId = target.instanceGroupId
      const count = objectsRef.current.filter(
        (o) => o.instanceGroupId === groupId
      ).length
      if (count <= 1) {
        patchObject(objectId, (o) => ({ ...o, instanceGroupId: undefined }))
      } else {
        setUnlinkPrompt({ objectId, groupId, count })
      }
    },
    [patchObject]
  )

  const requestDeleteObjects = React.useCallback(
    (idsToDelete: string[]) => {
      if (!idsToDelete.length) return
      const expandedIds = idsForDelete(objects, idsToDelete)
      const targets = objects.filter(
        (o) => idsToDelete.includes(o.id) && !o.isGhostContext
      )
      if (!targets.length) return
      const label =
        targets.length === 1
          ? `"${targets[0].name}"`
          : t("objects.count", { count: targets.length })
      setConfirmDialog({
        title: t("app.confirm.deleteObjTitle"),
        message: t("app.confirm.deleteObjMsg", { label }),
        confirmLabel: t("objects.delete"),
        onConfirm: () => {
          const delSet = new Set(expandedIds)
          commitObjects((prev) => {
            const next = prev.filter((o) => !delSet.has(o.id))
            setSelectedIds((cur) => {
              const rem = cur.filter((id) => !delSet.has(id))
              const validNext = directChildrenInFolder(
                next,
                currentFolderIdRef.current
              )
              return rem.length
                ? rem
                : validNext[validNext.length - 1]?.id
                  ? [validNext[validNext.length - 1].id]
                  : []
            })
            return next
          })
          setConfirmDialog(null)
        },
      })
    },
    [objects, commitObjects, editingGroupState]
  )

  const revealClonedRoots = React.useCallback((ids: string[]) => {
    setDuplicatePulseNonce((nonce) => nonce + 1)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const idSet = new Set(ids)
        for (const entry of Array.from(
          document.querySelectorAll<HTMLElement>("[data-hierarchy-id]")
        )) {
          if (idSet.has(entry.dataset.hierarchyId ?? "")) {
            entry.scrollIntoView({ block: "nearest", inline: "nearest" })
          }
        }
      })
    })
  }, [])

  const commitClonedTree = React.useCallback(
    (
      clones: SceneObject[],
      rootCloneIds: string[],
      sourceIdByCloneId: Map<string, string>,
      getCachedCsg: (
        srcId: string
      ) => { geometry: THREE.BufferGeometry; partCount: number } | undefined
    ) => {
      const missing: Array<{ asm: SceneObject; sig: string }> = []
      for (const asm of clones) {
        if (!asm.isAssembly || !assemblyShowsUnifiedPreview(clones, asm)) {
          continue
        }
        const sig = assemblyCsgSignature(clones, asm)
        const srcId = sourceIdByCloneId.get(asm.id)
        const cached = srcId ? getCachedCsg(srcId) : undefined
        if (cached) {
          assemblyCsgCacheRef.current.set(asm.id, {
            sig,
            geometry: cached.geometry.clone(),
            partCount: cached.partCount,
          })
          cancelledAssemblyCsgRef.current.delete(asm.id)
        } else {
          missing.push({ asm, sig })
        }
      }

      const finishCommit = () => {
        commitObjects((prev) => [...prev, ...clones])
        setSelectedIds(rootCloneIds)
        revealClonedRoots(rootCloneIds)
      }

      if (!missing.length) {
        finishCommit()
        return
      }

      void (async () => {
        setLoadingText("Updating group...")
        try {
          for (const { asm, sig } of missing) {
            const subset = [asm, ...descendantsOf(clones, asm.id)]
            const { geometry, partCount } = await runCsgTask({
              type: "assembly",
              objects: subset.map(packSceneObject),
              groupId: asm.id,
            })
            assemblyCsgCacheRef.current.set(asm.id, {
              sig,
              geometry,
              partCount,
            })
            cancelledAssemblyCsgRef.current.delete(asm.id)
          }
          finishCommit()
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") {
            for (const clone of clones) {
              releaseSceneObjectGeometrySlots(clone)
            }
            return
          }
          console.error(error)
          finishCommit()
        } finally {
          setLoadingText("")
        }
      })()
    },
    [commitObjects, revealClonedRoots]
  )

  const duplicateSelected = React.useCallback(() => {
    if (!selectedIds.length) return
    const inGroup = Boolean(editingGroupState)
    if (!inGroup) {
      const { clones, rootCloneIds, sourceIdByCloneId } =
        duplicateSelectionTree(
          objects,
          selectedIds,
          currentFolderId,
          uid,
          { x: 0, y: 0 }
        )
      if (!clones.length) return
      commitClonedTree(clones, rootCloneIds, sourceIdByCloneId, (srcId) => {
        const srcAsm = objects.find((o) => o.id === srcId && o.isAssembly)
        if (!srcAsm) return undefined
        const cached = assemblyCsgCacheRef.current.get(srcId)
        if (!cached) return undefined
        return cached.sig === assemblyCsgSignature(objects, srcAsm)
          ? cached
          : undefined
      })
      return
    }
    const sources = objects.filter(
      (o) => selectedIds.includes(o.id) && !o.isGhostContext
    )
    if (!sources.length) return
    const namePool = [...objects]
    const clones = sources.map((o, i) => {
      const nextName = nextCopyName(o.name, namePool)
      const cloned: SceneObject = {
        ...o,
        id: uid(`dup_${i}`),
        name: nextName,
        geometry: o.geometry.clone(),
        scale: { ...o.scale },
        pos: { ...o.pos },
        rot: { ...o.rot },
        isGroupMember: inGroup ? true : o.isGroupMember,
        isGhostContext: false,
        groupChildren: inGroup ? undefined : o.groupChildren,
      }
      namePool.push(cloned)
      return cloned
    })
    commitObjects((prev) => [...prev, ...clones])
    const cloneIds = clones.map((c) => c.id)
    setSelectedIds(cloneIds)
    revealClonedRoots(cloneIds)
  }, [
    selectedIds,
    editingGroupState,
    currentFolderId,
    objects,
    commitObjects,
    commitClonedTree,
    revealClonedRoots,
  ])

  const handleApplyArray = React.useCallback(() => {
    if (arrayParams.mode === "off" || !selectedIds.length) return
    trackToolUsed("array")
    const inGroup = Boolean(editingGroupState)

    if (!inGroup) {
      const roots = selectionRoots(objects, selectedIds).filter((r) => !r.isGhostContext)
      if (!roots.length) return
      const rootIds = roots.map((r) => r.id)
      const bounds = computeSelectionBoundsMm(objects, rootIds)
      if (!bounds) return
      const result = computeArrayTransforms({
        boundsCenterWorldMm: bounds.centerMm,
        boundsSizeWorldMm: bounds.sizeMm,
        localSizeMm: bounds.localSizeMm,
        sourceWorldQuaternion: bounds.singleWorldQuat,
        params: arrayParams,
      })
      if (!result.copies.length) return

      const linkedIdBySourceId = new Map<string, string>()
      if (arrayParams.linkInstances) {
        for (const r of roots) {
          linkedIdBySourceId.set(r.id, r.instanceGroupId ?? uid("inst"))
        }
      }

      const updatedSources = objects.map((o) => {
        const nextInst = linkedIdBySourceId.get(o.id)
        if (!nextInst || o.instanceGroupId === nextInst) return o
        return { ...o, instanceGroupId: nextInst }
      })

      const namePool: SceneObject[] = [...updatedSources]
      const allClones: SceneObject[] = []
      const allClonedRootIds: string[] = []
      const allSourceIdByCloneId = new Map<string, string>()

      for (const copy of result.copies) {
        const { clones, rootCloneIds, sourceIdByCloneId } = duplicateSelectionTree(
          updatedSources,
          rootIds,
          currentFolderId,
          uid,
          { x: 0, y: 0 },
          namePool
        )
        const cloneRootSet = new Set(rootCloneIds)
        const transformedClones = clones.map((clone) => {
          const srcId = sourceIdByCloneId.get(clone.id)
          if (srcId) allSourceIdByCloneId.set(clone.id, srcId)
          if (!cloneRootSet.has(clone.id) || !srcId) return clone
          const srcRoot = updatedSources.find((o) => o.id === srcId)
          if (!srcRoot) return clone
          const targetWorld = copy.deltaMatrix
            .clone()
            .multiply(worldMatrixOf(updatedSources, srcRoot))
          const moved = applyWorldMatrixToObject(updatedSources, clone, targetWorld)
          return {
            ...moved,
            instanceGroupId: arrayParams.linkInstances
              ? linkedIdBySourceId.get(srcId)
              : undefined,
          }
        })
        allClones.push(...transformedClones)
        allClonedRootIds.push(...rootCloneIds)
        namePool.push(...transformedClones)
      }

      if (!allClones.length) return

      const combinedObjects = [...updatedSources, ...allClones]
      const allRootIds = [...rootIds, ...allClonedRootIds]
      const shouldGroup =
        arrayParams.groupResult &&
        allRootIds.length >= 2 &&
        canGroupSelection(combinedObjects, allRootIds, currentFolderId)

      const groupId = shouldGroup ? uid("grp") : null
      const groupName = shouldGroup ? nextGroupName(combinedObjects) : ""
      const centerMm = shouldGroup
        ? selectionBBoxCenterInParent(combinedObjects, allRootIds, currentFolderId)
        : null
      const finalPreviewObjects =
        shouldGroup && groupId && centerMm
          ? groupSelectionAtCenter(
              combinedObjects,
              allRootIds,
              currentFolderId,
              groupId,
              groupName,
              centerMm
            )
          : combinedObjects

      const missingCsg: Array<{ asm: SceneObject; sig: string }> = []
      for (const asm of allClones) {
        if (!asm.isAssembly || !assemblyShowsUnifiedPreview(finalPreviewObjects, asm)) {
          continue
        }
        const sig = assemblyCsgSignature(finalPreviewObjects, asm)
        const srcId = allSourceIdByCloneId.get(asm.id)
        const srcAsm = srcId ? updatedSources.find((o) => o.id === srcId && o.isAssembly) : undefined
        const cached = srcId ? assemblyCsgCacheRef.current.get(srcId) : undefined
        if (
          cached &&
          srcAsm &&
          cached.sig === assemblyCsgSignature(updatedSources, srcAsm)
        ) {
          assemblyCsgCacheRef.current.set(asm.id, {
            sig,
            geometry: cached.geometry.clone(),
            partCount: cached.partCount,
          })
          cancelledAssemblyCsgRef.current.delete(asm.id)
        } else {
          missingCsg.push({ asm, sig })
        }
      }

      if (shouldGroup && groupId) {
        const newGroup = finalPreviewObjects.find((o) => o.id === groupId)
        if (newGroup && assemblyHasVisibleHole(finalPreviewObjects, groupId)) {
          const hasVisibleSolids = descendantsOf(finalPreviewObjects, groupId).some(
            (child) =>
              !child.isAssembly &&
              !child.isGhostContext &&
              isVisibleWithinAssembly(finalPreviewObjects, child, groupId) &&
              !isHoleWithinAssembly(finalPreviewObjects, child, groupId)
          )
          if (hasVisibleSolids) {
            missingCsg.push({
              asm: newGroup,
              sig: assemblyCsgSignature(finalPreviewObjects, newGroup),
            })
          }
        }
      }

      const finishCommit = () => {
        commitObjects(() => finalPreviewObjects)
        if (shouldGroup && groupId) {
          setSelectedIds([groupId])
        } else {
          setSelectedIds(allRootIds)
          revealClonedRoots(allClonedRootIds)
        }
        suspendedArrayRef.current = null
        setArrayParams((prev) => ({ ...prev, mode: "off" }))
      }

      if (!missingCsg.length) {
        finishCommit()
        return
      }

      void (async () => {
        setLoadingText("Updating group...")
        try {
          for (const { asm, sig } of missingCsg) {
            const subset = [asm, ...descendantsOf(finalPreviewObjects, asm.id)]
            const { geometry, partCount } = await runCsgTask({
              type: "assembly",
              objects: subset.map(packSceneObject),
              groupId: asm.id,
            })
            assemblyCsgCacheRef.current.set(asm.id, {
              sig,
              geometry,
              partCount,
            })
            cancelledAssemblyCsgRef.current.delete(asm.id)
          }
          finishCommit()
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") {
            for (const clone of allClones) {
              releaseSceneObjectGeometrySlots(clone)
            }
            return
          }
          console.error(error)
          finishCommit()
        } finally {
          setLoadingText("")
        }
      })()
      return
    }

    // Inside group isolation
    const sources = objects.filter((o) => selectedIds.includes(o.id) && !o.isGhostContext)
    if (!sources.length) return
    const sourceIds = sources.map((o) => o.id)
    const bounds = computeSelectionBoundsMm(objects, sourceIds)
    if (!bounds) return
    const result = computeArrayTransforms({
      boundsCenterWorldMm: bounds.centerMm,
      boundsSizeWorldMm: bounds.sizeMm,
      localSizeMm: bounds.localSizeMm,
      sourceWorldQuaternion: bounds.singleWorldQuat,
      params: arrayParams,
    })
    if (!result.copies.length) return

    const linkedIdBySourceId = new Map<string, string>()
    if (arrayParams.linkInstances) {
      for (const s of sources) {
        linkedIdBySourceId.set(s.id, s.instanceGroupId ?? uid("inst"))
      }
    }
    const updatedSources = objects.map((o) => {
      const nextInst = linkedIdBySourceId.get(o.id)
      if (!nextInst || o.instanceGroupId === nextInst) return o
      return { ...o, instanceGroupId: nextInst }
    })

    const namePool = [...updatedSources]
    const allClones: SceneObject[] = []
    for (let cIdx = 0; cIdx < result.copies.length; cIdx++) {
      const copy = result.copies[cIdx]
      for (let i = 0; i < sources.length; i++) {
        const src = sources[i]
        const nextName = nextCopyName(src.name, namePool)
        const baseClone: SceneObject = {
          ...src,
          id: uid(`arr_${cIdx}_${i}`),
          name: nextName,
          geometry: src.geometry.clone(),
          scale: { ...src.scale },
          pos: { ...src.pos },
          rot: { ...src.rot },
          baseDim: { ...src.baseDim },
          isGroupMember: true,
          isGhostContext: false,
          groupChildren: undefined,
          instanceGroupId: arrayParams.linkInstances
            ? linkedIdBySourceId.get(src.id)
            : undefined,
        }
        const targetWorld = copy.deltaMatrix
          .clone()
          .multiply(worldMatrixOf(updatedSources, src))
        const moved = applyWorldMatrixToObject(updatedSources, baseClone, targetWorld)
        allClones.push(moved)
        namePool.push(moved)
      }
    }
    if (!allClones.length) return
    const cloneIds = allClones.map((c) => c.id)
    commitObjects(() => [...updatedSources, ...allClones])
    setSelectedIds([...sourceIds, ...cloneIds])
    revealClonedRoots(cloneIds)
    suspendedArrayRef.current = null
    setArrayParams((prev) => ({ ...prev, mode: "off" }))
  }, [
    arrayParams,
    selectedIds,
    editingGroupState,
    objects,
    currentFolderId,
    commitObjects,
    revealClonedRoots,
  ])

  const copySelected = React.useCallback(() => {
    if (!selectedIds.length) return
    const copyIds = new Set(idsForDelete(objects, selectedIds))
    const rootSet = new Set(
      selectionRoots(objects, selectedIds)
        .filter((root) => !root.isGhostContext)
        .map((root) => root.id)
    )
    for (const obj of clipboardRef.current) {
      releaseSceneObjectGeometrySlots(obj)
    }
    clearClipboardCsg()
    clipboardRef.current = objects
      .filter((object) => copyIds.has(object.id) && !object.isGhostContext)
      .map((object) => {
        if (object.isAssembly) {
          const cached = assemblyCsgCacheRef.current.get(object.id)
          if (cached && cached.sig === assemblyCsgSignature(objects, object)) {
            clipboardCsgRef.current.set(object.id, {
              geometry: cached.geometry.clone(),
              partCount: cached.partCount,
            })
          }
        }
        return {
          ...cloneSceneObject(object),
          clipSection: undefined,
          parentId: rootSet.has(object.id) ? null : (object.parentId ?? null),
        }
      })
    setHasClipboard(clipboardRef.current.length > 0)
  }, [objects, selectedIds, clearClipboardCsg])

  const cutSelected = React.useCallback(() => {
    if (!selectedIds.length) return
    copySelected()
    if (!clipboardRef.current.length) return

    const delSet = new Set(idsForDelete(objects, selectedIds))
    commitObjects((prev) => prev.filter((object) => !delSet.has(object.id)))

    if (editingGroupState) {
      setEditingGroupState((current) =>
        current
          ? {
              ...current,
              children: current.children.filter(
                (object) => !delSet.has(object.id)
              ),
            }
          : current
      )
    }
    setSelectedIds([])
  }, [
    objects,
    selectedIds,
    editingGroupState,
    currentFolderId,
    copySelected,
    commitObjects,
  ])

  const pasteSelected = React.useCallback(() => {
    if (!clipboardRef.current.length) return
    const inGroup = Boolean(editingGroupState)
    if (!inGroup) {
      const clip = clipboardRef.current
      const clipRoots = clip.filter((o) => !o.parentId)
      if (
        clipRoots.some(
          (r) =>
            !canFitAssemblyDepth(
              groupDepth(objects, currentFolderId),
              maxSubtreeDepth(clip, r.id)
            )
        )
      ) {
        return
      }
      const { clones, rootCloneIds, sourceIdByCloneId } =
        duplicateSelectionTree(
          clip,
          clipRoots.map((r) => r.id),
          currentFolderId,
          uid,
          { x: 0, y: 0 },
          objects
        )
      if (!clones.length) return
      commitClonedTree(clones, rootCloneIds, sourceIdByCloneId, (srcId) =>
        clipboardCsgRef.current.get(srcId)
      )
      return
    }
    const namePool = [...objects]
    const pasted = clipboardRef.current.map((o, i) => {
      const nextName = nextCopyName(o.name, namePool)
      const baseClone = cloneSceneObject({ ...o, groupChildren: undefined }, false)
      const cloned: SceneObject = {
        ...baseClone,
        id: uid(`paste_${i}`),
        name: nextName,
        isGroupMember: true,
        isGhostContext: false,
        clipSection: undefined,
      }
      namePool.push(cloned)
      return cloned
    })
    commitObjects((prev) => [...prev, ...pasted])
    const pastedIds = pasted.map((c) => c.id)
    setSelectedIds(pastedIds)
    revealClonedRoots(pastedIds)
  }, [
    editingGroupState,
    objects,
    currentFolderId,
    commitObjects,
    commitClonedTree,
    revealClonedRoots,
  ])

  const handleCenterOnPlate = () => {
    if (!selectedIds.length) return
    const roots = selectionRoots(objects, selectedIds).filter(
      (root) => !root.isGhostContext
    )
    if (!roots.length) return

    let cx: number
    let cy: number
    const state = sceneRef.current
    if (state) {
      const box = new THREE.Box3()
      let count = 0
      for (const root of roots) {
        const m =
          state.objectMap.get(root.id) || state.meshMap.get(root.id)
        if (!m) continue
        m.updateMatrixWorld(true)
        box.expandByObject(m)
        count++
      }
      if (count && !box.isEmpty()) {
        cx = (box.min.x + box.max.x) / 20
        cy = (box.min.y + box.max.y) / 20
      } else {
        const centerMm = selectionBBoxCenterInParent(objects, selectedIds, null)
        cx = centerMm.x / 10
        cy = centerMm.y / 10
      }
    } else {
      const centerMm = selectionBBoxCenterInParent(objects, selectedIds, null)
      cx = centerMm.x / 10
      cy = centerMm.y / 10
    }

    const rootIds = new Set(roots.map((r) => r.id))
    commitObjects((prev) =>
      prev.map((o) =>
        rootIds.has(o.id)
          ? {
              ...o,
              pos: {
                ...o.pos,
                x: snapPositionValue(o.pos.x - cx),
                y: snapPositionValue(o.pos.y - cy),
              },
            }
          : o
      )
    )
  }

  const applyLayOnFace = React.useCallback(
    (objId: string, worldFaceNormal: THREE.Vector3) => {
      const state = sceneRef.current
      const latestObjects = state?.latestObjects || []
      const clickedObj = latestObjects.find((o) => o.id === objId)
      if (!state || !clickedObj || worldFaceNormal.lengthSq() === 0) return

      let obj = clickedObj
      for (const selectedId of state.selectedIds) {
        const selectedObj = latestObjects.find((o) => o.id === selectedId)
        if (!selectedObj?.isAssembly) continue
        let parentId = clickedObj.parentId ?? null
        const visited = new Set<string>()
        while (parentId && !visited.has(parentId)) {
          if (parentId === selectedObj.id) {
            obj = selectedObj
            break
          }
          visited.add(parentId)
          parentId =
            latestObjects.find((o) => o.id === parentId)?.parentId ?? null
        }
        if (obj === selectedObj) break
      }

      const node = state.objectMap.get(obj.id) || state.meshMap.get(obj.id)
      if (!node) return

      state.scene.updateMatrixWorld(true)
      node.updateMatrixWorld(true)
      const n = worldFaceNormal.clone().normalize()
      const targetDown = new THREE.Vector3(0, 0, -1)
      const qAlign = new THREE.Quaternion().setFromUnitVectors(n, targetDown)
      const worldPosition = new THREE.Vector3()
      node.getWorldPosition(worldPosition)
      const rotationDelta = new THREE.Matrix4()
        .makeTranslation(worldPosition.x, worldPosition.y, worldPosition.z)
        .multiply(new THREE.Matrix4().makeRotationFromQuaternion(qAlign))
        .multiply(
          new THREE.Matrix4().makeTranslation(
            -worldPosition.x,
            -worldPosition.y,
            -worldPosition.z
          )
        )
      const targetWorld = rotationDelta.clone().multiply(node.matrixWorld)

      const meshes: THREE.Mesh[] = []
      node.traverse((child) => {
        const mesh = child as THREE.Mesh
        if (
          !mesh.isMesh ||
          (!mesh.userData.objId && !mesh.userData.isCsgPreview)
        ) {
          return
        }
        let ancestor: THREE.Object3D | null = mesh
        while (ancestor && ancestor !== node.parent) {
          if (!ancestor.visible) return
          if (ancestor === node) break
          ancestor = ancestor.parent
        }
        meshes.push(mesh)
      })

      let minZ = Infinity
      const transformedMesh = new THREE.Matrix4()
      for (const mesh of meshes) {
        transformedMesh.multiplyMatrices(rotationDelta, mesh.matrixWorld)
        const meshMinZ = computeMinWorldZForGeometry(
          mesh.geometry,
          transformedMesh
        )
        if (meshMinZ < minZ) minZ = meshMinZ
      }
      if (!Number.isFinite(minZ)) return

      targetWorld.elements[14] -= minZ
      const nextObj = applyWorldMatrixToObject(latestObjects, obj, targetWorld)
      patchObject(obj.id, () => nextObj)
      setLayOnFaceMode(false)
    },
    [patchObject]
  )

  const handleAlignSelected = (
    axis: "x" | "y" | "z",
    mode: "min" | "center" | "max"
  ) => {
    if (selectedIds.length < 2 || !sceneRef.current) return
    const deltaMap = computeAlignDeltas(selectedIds, sceneRef.current, axis, mode)
    if (!deltaMap) return

    commitObjects((prev) =>
      prev.map((o) => {
        const d = deltaMap.get(o.id)
        return d === undefined
          ? o
          : {
              ...o,
              pos: {
                ...o.pos,
                [axis]: Number((o.pos[axis] + d).toFixed(4)),
              },
            }
      })
    )
    setAlignPreview(null)
  }

  const handleDistributeSelected = (axis: "x" | "y" | "z") => {
    if (selectedIds.length < 3 || !sceneRef.current) return
    const deltaMap = computeDistributeDeltas(selectedIds, sceneRef.current, axis)
    if (!deltaMap) return

    commitObjects((prev) =>
      prev.map((o) => {
        const d = deltaMap.get(o.id)
        return d === undefined
          ? o
          : {
              ...o,
              pos: {
                ...o.pos,
                [axis]: snapPositionValue(o.pos[axis] + d),
              },
            }
      })
    )
    setAlignPreview(null)
  }

  useKeyboardShortcuts({
    objects,
    selectedIds,
    primarySelectedId,
    isModalOpen: Boolean(
      svgModal ||
        imageModal ||
        confirmDialog ||
        linkConfirmPrompt ||
        unlinkPrompt ||
        plateSettingsOpen ||
        roundedBoxModalOpen ||
        snapshotModalOpen ||
        exportModalOpen ||
        changelogModalOpen ||
        aboutModalOpen ||
        loadingText
    ),
    closeTopModal: () => {
      if (loadingText) return
      if (confirmDialog) {
        confirmDialog.onCancel?.()
        setConfirmDialog(null)
      } else if (linkConfirmPrompt) {
        setLinkConfirmPrompt(null)
      } else if (unlinkPrompt) {
        setUnlinkPrompt(null)
      } else if (svgModal) {
        setSvgModal(null)
      } else if (imageModal) {
        setImageModal(null)
      } else if (plateSettingsOpen) {
        setPlateSettingsOpen(false)
      } else if (snapshotModalOpen) {
        setSnapshotModalOpen(false)
      } else if (exportModalOpen) {
        setExportModalOpen(false)
      } else if (roundedBoxModalOpen) {
        setRoundedBoxModalOpen(false)
      } else if (changelogModalOpen) {
        setChangelogModalOpen(false)
      } else if (aboutModalOpen) {
        setAboutModalOpen(false)
      }
    },
    contextMenuOpen: Boolean(contextMenu),
    closeContextMenu: () => setContextMenu(null),
    layOnFaceMode,
    closeLayOnFaceMode: () => setLayOnFaceMode(false),
    addMenuOpen,
    closeAddMenu: () => setAddMenuOpen(false),
    marqueeSelectMode,
    closeMarqueeSelectMode: () => setMarqueeSelectMode(false),
    editingVectorId,
    vectorPreviousIsOrtho,
    cancelVectorShortcut: () => {
      const target = objects.find((object) => object.id === editingVectorId)
      setVectorDraftPoints(
        target?.vectorData?.points.map((point) => ({ ...point })) ?? []
      )
      setEditingVectorId(null)
      setVectorDraftClosed(false)
      setToolMode("transform")
      setPlacementPreview(null)
      setIsOrtho(vectorPreviousIsOrtho)
      sceneRef.current?.setOrthoMode(vectorPreviousIsOrtho)
    },
    currentFolderId,
    navigateFolderBack,
    editingGroupState,
    exitGroupIsolation,
    editingTextId,
    exitTextEditor,
    selectToolMode,
    setSelectedIds,
    clipboardCount: clipboardRef.current.length,
    copySelected,
    cutSelected,
    pasteSelected,
    handleUndo: effectiveHandleUndo,
    handleRedo: effectiveHandleRedo,
    duplicateSelected,
    requestDeleteObjects,
    handleDropToPlate,
    patchSelected,
    snapEnabled,
    snapStepMm,
    snapPositionValue,
    sceneRef,
  })

  const handleImportRefModel = async (file: File) => {
    const ext = file.name.split(".").pop()?.toLowerCase() || ""
    if (!["stl", "3mf", "obj", "glb", "gltf", "step", "stp"].includes(ext)) {
      alert(t("app.err.refFormats"))
      return
    }
    setLoadingText(t("app.loading.ref", { name: file.name }))
    setLoadingProgress(null)
    const abortController = new AbortController()
    activeImportAbortRef.current = abortController
    setCanCancelImportTask(true)
    try {
      const isMeshImport = ["stl", "3mf", "obj", "glb", "gltf", "step", "stp"].includes(ext)
      if (isMeshImport) {
        setLoadingText(t("app.loading.file", { name: file.name }))
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => setTimeout(resolve, 0))
        )
      }
      if (abortController.signal.aborted) return
      const buf = await file.arrayBuffer()
      if (abortController.signal.aborted) return
      let geom: THREE.BufferGeometry
      if (ext === "step" || ext === "stp") {
        const { parseStepToGeometry } = await import("./utils/fileLoaders")
        geom = await parseStepToGeometry(buf)
      } else if (ext === "3mf") {
        const { parse3mfToGeometry } = await import("./utils/fileLoaders")
        geom = await parse3mfToGeometry(buf, {
          signal: abortController.signal,
          onProgress: (pct, msg) => {
            setLoadingProgress(pct)
            if (msg) setLoadingText(`${msg} (${file.name})`)
          },
        })
      } else if (ext === "obj") {
        const { parseObjToGeometry } = await import("./utils/objFormat")
        geom = parseObjToGeometry(new TextDecoder().decode(buf), file.name)
      } else if (ext === "glb" || ext === "gltf") {
        const { parseGlbToGeometry } = await import("./utils/glbFormat")
        geom = await parseGlbToGeometry(buf, file.name)
      } else {
        const { STLLoader } = await import("three/examples/jsm/loaders/STLLoader.js")
        geom = compactIndexedGeometry(new STLLoader().parse(buf), true)
      }
      if (abortController.signal.aborted) return
      geom.computeBoundingBox()
      const bb = geom.boundingBox!
      geom.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -bb.min.z)
      geom.computeVertexNormals()
      setCustomRefModel({ name: file.name, geometry: geom })
      setShowScaleRef(true)
      trackImport("ref_model", file.size)
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        alert(err?.message || t("app.err.refImport"))
      }
    } finally {
      if (activeImportAbortRef.current === abortController) {
        activeImportAbortRef.current = null
      }
      setCanCancelImportTask(false)
      setLoadingProgress(null)
      setLoadingText("")
    }
  }

  const addSceneObject = React.useCallback(
    (
      rawGeom: THREE.BufferGeometry,
      name: string,
      colorHex = defaultModelHex,
      pos = { x: 0, y: 0, z: 0 },
      primitiveKind?: PrimitiveKind,
      vectorData?: SceneObject["vectorData"],
      textData?: SceneObject["textData"],
      isHole = false
    ) => {
      if ((rawGeom.getAttribute("position")?.count ?? 0) > 0) {
        if (!vectorData && !textData) normalizeBottomCenter(rawGeom)
      }
      rawGeom.computeBoundingBox()
      const b2 = rawGeom.boundingBox
      const item: SceneObject = {
        id: uid(),
        name,
        color: colorHex,
        opacity: 1,
        isHole,
        parentId: editingGroupState ? undefined : currentFolderId,
        isGroupMember: Boolean(editingGroupState),
        partCount: connectedComponentCount(rawGeom),
        visible: true,
        geometry: rawGeom,
        primitiveKind,
        vectorData,
        textData,
        pipeDimensions:
          primitiveKind === "pipe" ? { ...DEFAULT_PIPE_DIMENSIONS } : undefined,
        torusDimensions:
          primitiveKind === "torus" ? { ...DEFAULT_TORUS_DIMENSIONS } : undefined,
        prismWalls: primitiveKind === "prism" ? DEFAULT_PRISM_WALLS : undefined,
        ...(primitiveSupportsEdgeBevel(primitiveKind)
          ? {
              edgeTreatment: "none" as const,
              edgeSizeMm: DEFAULT_EDGE_SIZE_MM,
              ...(primitiveKind === "box"
                ? {
                    boxEdgeTreatment: "none" as const,
                    boxEdgeSizeMm: DEFAULT_EDGE_SIZE_MM,
                  }
                : {}),
              ...(primitiveKind === "cylinder"
                ? {
                    cylinderEdgeTreatment: "none" as const,
                    cylinderEdgeSizeMm: DEFAULT_EDGE_SIZE_MM,
                  }
                : {}),
            }
          : {}),
        baseDim: {
          x: b2 ? Math.max(0.01, (b2.max.x - b2.min.x) / 10) : 0.1,
          y: b2 ? Math.max(0.01, (b2.max.y - b2.min.y) / 10) : 0.1,
          z: b2 ? Math.max(0.01, (b2.max.z - b2.min.z) / 10) : 1,
        },
        scale: { sx: 1, sy: 1, sz: 1 },
        pos,
        rot: { x: 0, y: 0, z: 0 },
      }
      commitObjects((prev) => [...prev, item])
      setSelectedIds([item.id])
      return item
    },
    [defaultModelHex, commitObjects, editingGroupState, currentFolderId]
  )

  const handleGroupSelected = async () => {
    if (editingGroupState || !sceneRef.current) return
    if (!canGroupSelection(objects, selectedIds, currentFolderId)) return
    const roots = selectionRoots(objects, selectedIds).filter(
      (r) => (r.parentId ?? null) === currentFolderId && !r.isGhostContext
    )
    if (roots.length < 2) return
    trackToolUsed("group_csg")
    const rootIds = roots.map((r) => r.id)
    const groupId = uid("grp")
    const groupName = nextGroupName(objects)
    const centerMm = selectionBBoxCenterInParent(
      objects,
      rootIds,
      currentFolderId
    )
    const nextObjects = groupSelectionAtCenter(
      objects,
      rootIds,
      currentFolderId,
      groupId,
      groupName,
      centerMm
    )
    const newGroup = nextObjects.find((o) => o.id === groupId)
    if (newGroup && assemblyHasVisibleHole(nextObjects, groupId)) {
      const hasVisibleSolids = descendantsOf(nextObjects, groupId).some(
        (child) =>
          !child.isAssembly &&
          !child.isGhostContext &&
          isVisibleWithinAssembly(nextObjects, child, groupId) &&
          !isHoleWithinAssembly(nextObjects, child, groupId)
      )
      if (hasVisibleSolids) {
        setLoadingText("Grouping...")
        await new Promise((resolve) => setTimeout(resolve, 20))
        try {
          const sig = assemblyCsgSignature(nextObjects, newGroup)
          const subset = [newGroup, ...descendantsOf(nextObjects, groupId)]
          const { geometry, partCount } = await runCsgTask({
            type: "assembly",
            objects: subset.map(packSceneObject),
            groupId,
          })
          assemblyCsgCacheRef.current.set(groupId, {
            sig,
            geometry,
            partCount,
          })
          cancelledAssemblyCsgRef.current.delete(groupId)
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") {
            return
          }
          console.error(error)
        } finally {
          setLoadingText("")
        }
      }
    }
    commitObjects((prev) =>
      groupSelectionAtCenter(
        prev,
        rootIds,
        currentFolderId,
        groupId,
        groupName,
        centerMm
      )
    )
    setSelectedIds([groupId])
  }

  const handleUngroupSelected = () => {
    if (!selectedObj) return
    if (selectedObj.isAssembly) {
      const promotedIds = childrenOf(objects, selectedObj.id).map((c) => c.id)
      commitObjects((prev) => ungroupAssembly(prev, selectedObj.id))
      setSelectedIds(promotedIds)
      return
    }
    if (!selectedObj.groupChildren?.length || !sceneRef.current) return
    const mesh = sceneRef.current.meshMap.get(selectedObj.id)
    if (!mesh) return
    mesh.updateMatrixWorld(true)
    const { cx, cy, minZ } = selectedObj.groupOriginWorld || {
      cx: 0,
      cy: 0,
      minZ: 0,
    }
    const fullDelta = mesh.matrixWorld
      .clone()
      .multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, -minZ))

    const restored: SceneObject[] = selectedObj.groupChildren.map((c, idx) => {
      const g = c.geometry.clone()
      g.applyMatrix4(fullDelta)
      g.computeBoundingBox()
      const bb = g.boundingBox!
      const pcx = (bb.min.x + bb.max.x) / 2
      const pcy = (bb.min.y + bb.max.y) / 2
      const pminZ = bb.min.z
      g.translate(-pcx, -pcy, -pminZ)
      g.computeBoundingBox()
      const b2 = g.boundingBox!
      return {
        id: uid(`ungrp_${idx}`),
        name: c.name,
        color: c.color,
        opacity: c.opacity ?? 1,
        isHole: c.isHole,
        partCount: connectedComponentCount(g),
        visible: c.visible !== false,
        geometry: g,
        baseDim: {
          x: Math.max(0.01, (b2.max.x - b2.min.x) / 10),
          y: Math.max(0.01, (b2.max.y - b2.min.y) / 10),
          z: Math.max(0.01, (b2.max.z - b2.min.z) / 10),
        },
        scale: { sx: 1, sy: 1, sz: 1 },
        pos: {
          x: Number((pcx / 10).toFixed(2)),
          y: Number((pcy / 10).toFixed(2)),
          z: Number((pminZ / 10).toFixed(2)),
        },
        rot: { x: 0, y: 0, z: 0 },
      }
    })

    commitObjects((prev) => {
      const sourceIndex = prev.findIndex((o) => o.id === selectedObj.id)
      if (sourceIndex < 0) return prev
      const remaining = prev.filter((o) => o.id !== selectedObj.id)
      return [
        ...remaining.slice(0, sourceIndex),
        ...restored,
        ...remaining.slice(sourceIndex),
      ]
    })
    setSelectedIds(restored.map((r) => r.id))
  }

  const cutBoundsCm = React.useMemo(() => {
    if (!selectedObj || selectedObj.isAssembly || !selectedObj.geometry) {
      return { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }
    }
    const m = worldMatrixOf(objects, selectedObj)
    selectedObj.geometry.computeBoundingBox()
    const bb = selectedObj.geometry.boundingBox
    if (!bb || bb.isEmpty()) {
      return { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }
    }
    const worldBb = bb.clone().applyMatrix4(m)
    return {
      min: { x: worldBb.min.x / 10, y: worldBb.min.y / 10, z: worldBb.min.z / 10 },
      max: { x: worldBb.max.x / 10, y: worldBb.max.y / 10, z: worldBb.max.z / 10 },
    }
  }, [objects, selectedObj])

  const resetCutPlaneToSelected = React.useCallback(() => {
    setCutError(null)
    if (!selectedObj || selectedObj.isAssembly || !selectedObj.geometry) {
      setCutPlaneState(DEFAULT_CUT_PLANE_STATE)
      return
    }
    const m = worldMatrixOf(objects, selectedObj)
    selectedObj.geometry.computeBoundingBox()
    const bb = selectedObj.geometry.boundingBox
    if (!bb || bb.isEmpty()) {
      setCutPlaneState(DEFAULT_CUT_PLANE_STATE)
      return
    }
    const center = bb.getCenter(new THREE.Vector3()).applyMatrix4(m)
    setCutPlaneState({
      pos: {
        x: Number((center.x / 10).toFixed(2)),
        y: Number((center.y / 10).toFixed(2)),
        z: Number((center.z / 10).toFixed(2)),
      },
      rot: { x: 0, y: 0, z: 0 },
    })
  }, [objects, selectedObj])

  const lastCutObjectIdRef = React.useRef<string | null>(null)
  const lastCutBoundsCenterRef = React.useRef<{ x: number; y: number; z: number } | null>(null)
  React.useEffect(() => {
    if (toolMode !== "cut") {
      lastCutObjectIdRef.current = null
      lastCutBoundsCenterRef.current = null
      setCutError(null)
      return
    }
    const curId = selectedObj?.id ?? null
    if (!curId || selectedObj?.isAssembly || !selectedObj?.geometry) {
      lastCutObjectIdRef.current = null
      lastCutBoundsCenterRef.current = null
      return
    }
    const curCenter = {
      x: (cutBoundsCm.min.x + cutBoundsCm.max.x) / 2,
      y: (cutBoundsCm.min.y + cutBoundsCm.max.y) / 2,
      z: (cutBoundsCm.min.z + cutBoundsCm.max.z) / 2,
    }
    if (curId !== lastCutObjectIdRef.current) {
      lastCutObjectIdRef.current = curId
      lastCutBoundsCenterRef.current = curCenter
      resetCutPlaneToSelected()
    } else if (lastCutBoundsCenterRef.current) {
      const dx = curCenter.x - lastCutBoundsCenterRef.current.x
      const dy = curCenter.y - lastCutBoundsCenterRef.current.y
      const dz = curCenter.z - lastCutBoundsCenterRef.current.z
      if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4 || Math.abs(dz) > 1e-4) {
        lastCutBoundsCenterRef.current = curCenter
        setCutPlaneState((prev) => ({
          ...prev,
          pos: {
            x: Number((prev.pos.x + dx).toFixed(2)),
            y: Number((prev.pos.y + dy).toFixed(2)),
            z: Number((prev.pos.z + dz).toFixed(2)),
          },
        }))
      }
    } else {
      lastCutBoundsCenterRef.current = curCenter
    }
  }, [toolMode, selectedObj?.id, selectedObj?.isAssembly, selectedObj?.geometry, cutBoundsCm, resetCutPlaneToSelected])

  const [cutDeleteHover, setCutDeleteHover] = React.useState(false)

  const performCut = React.useCallback(
    async (keepSide: "both" | "B"): Promise<string[] | null> => {
      if (!selectedObj || selectedObj.isAssembly) return null
      if (!(await confirmBakeModifiersIfNeeded([selectedObj]))) return null
      setCutError(null)
      setLoadingText("Cutting...")
      // Show overlay at once only for big meshes (blocking work); otherwise the delayed overlay avoids flicker on fast cuts.
      const bigMesh = selectedObj ? getTriangleCount(selectedObj.geometry) > 100000 : false
      if (bigMesh) setShowLoadingOverlay(true)
      await new Promise((r) => setTimeout(r, bigMesh ? 30 : 0))
      const subtractFn = async (
        solid: THREE.BufferGeometry,
        hole: THREE.BufferGeometry
      ) => {
        const res = await runCsgTask({
          type: "subtract",
          solid: packGeometry(solid),
          hole: packGeometry(hole),
        })
        return res.geometry
      }
      const parentMat = parentWorldMatrix(objects, selectedObj.parentId ?? null)

      try {
        if (selectedObj.instanceGroupId) {
          const pieces = await splitObjectByPlanePiecesAsync(
            selectedObj,
            cutPlaneState,
            subtractFn,
            keepSide,
            parentMat
          )
          if (!pieces || pieces.length === 0) {
            setCutError(t("inspector.cut.errEmpty"))
            return null
          }
          let nextSelectedIds: string[] = []
          commitObjects((prev) => {
            const { nextObjects, selectedResultIds } = applyCutPiecesToInstances(
              prev,
              selectedObj,
              pieces,
              uid
            )
            nextSelectedIds = selectedResultIds
            return nextObjects
          })
          return nextSelectedIds
        }

        const results = await splitObjectByPlaneAsync(
          selectedObj,
          cutPlaneState,
          uid,
          subtractFn,
          keepSide,
          parentMat
        )
        if (!results || results.length === 0) {
          setCutError(t("inspector.cut.errEmpty"))
          return null
        }
        commitObjects((prev) =>
          prev.flatMap((o) => (o.id === selectedObj.id ? results : [o]))
        )
        return results.map((r) => r.id)
      } catch (err) {
        if (err instanceof Error && /cancel/i.test(err.message)) return null
        setCutError(t("inspector.cut.errEmpty"))
        return null
      } finally {
        setLoadingText("")
      }
    },
    [commitObjects, confirmBakeModifiersIfNeeded, cutPlaneState, objects, runCsgTask, selectedObj, t]
  )

  const handleApplyCut = React.useCallback(async () => {
    const nextIds = await performCut("both")
    if (!nextIds?.length) return
    setSelectedIds(nextIds)
    setToolMode("transform")
  }, [performCut])

  const handleDeleteCut = React.useCallback(async () => {
    const nextIds = await performCut("B")
    if (!nextIds?.length) return
    setCutDeleteHover(false)
    lastCutObjectIdRef.current = nextIds[0]
    lastCutBoundsCenterRef.current = null
    setSelectedIds(nextIds)
  }, [performCut])

  const lastOrganicTargetRef = React.useRef<string | null>(null)
  const lastCurveCutRef = React.useRef<{
    objectId: string
    beforeGeometry: THREE.BufferGeometry
    state: OrganicCutState
  } | null>(null)
  React.useEffect(() => {
    const nextTarget =
      toolMode === "cut" && selectedIds.length === 1 ? selectedIds[0] : null
    const saved = lastCurveCutRef.current
    if (
      saved &&
      nextTarget === saved.objectId &&
      selectedObj?.geometry === saved.beforeGeometry
    ) {
      setCutToolMode("curve")
      setOrganicCutState(saved.state)
      setCutError(null)
      lastOrganicTargetRef.current = nextTarget
      lastCurveCutRef.current = null
      return
    }
    if (nextTarget !== lastOrganicTargetRef.current) {
      lastOrganicTargetRef.current = nextTarget
      setOrganicCutState((prev) =>
        prev.points.length === 0 && !prev.closed
          ? prev
          : { ...prev, points: [], closed: false }
      )
      setOrganicCutSelfIntersection(false)
      setCutError(null)
    }
  }, [toolMode, selectedIds, selectedObj])

  const handleApplyCurveCut = React.useCallback(
    async (mode: "both" | "deleteSmallest") => {
      if (!selectedObj || selectedObj.isAssembly) return
      if (organicCutState.points.length < 3) {
        setCutError(t("inspector.cut.curveNeedClosed"))
        return
      }
      const effectiveState: OrganicCutState = organicCutState.closed
        ? organicCutState
        : { ...organicCutState, closed: true }
      if (!organicCutState.closed) {
        setOrganicCutState(effectiveState)
      }
      if (!(await confirmBakeModifiersIfNeeded([selectedObj]))) return
      trackToolUsed("curve_cut")
      setCutError(null)
      setLoadingText("Cutting...")
      // Show overlay at once only for big meshes (blocking work); otherwise the delayed overlay avoids flicker on fast cuts.
      const bigMesh = selectedObj ? getTriangleCount(selectedObj.geometry) > 100000 : false
      if (bigMesh) setShowLoadingOverlay(true)
      await new Promise((r) => setTimeout(r, bigMesh ? 30 : 0))

      const subtractFn = async (
        solid: THREE.BufferGeometry,
        hole: THREE.BufferGeometry
      ) => {
        const res = await runCsgTask({
          type: "subtract",
          solid: packGeometry(solid),
          hole: packGeometry(hole),
        })
        return res.geometry
      }
      const intersectFn = async (
        solid: THREE.BufferGeometry,
        mask: THREE.BufferGeometry
      ) => {
        const res = await runCsgTask({
          type: "intersect",
          solid: packGeometry(solid),
          hole: packGeometry(mask),
        })
        return res.geometry
      }

      try {
        const effectiveMode =
          mode === "deleteSmallest" && effectiveState.invertDeleteSide
            ? "deleteLargest"
            : mode
        const result = await splitObjectByOrganicCurveAsync(
          selectedObj,
          effectiveState,
          subtractFn,
          effectiveMode,
          intersectFn
        )
        if ("status" in result) {
          setCutError(
            result.status === "invalid"
              ? t("inspector.cut.curveNeedClosed")
              : t("inspector.cut.curveNotSplit")
          )
          return
        }
        lastCurveCutRef.current = {
          objectId: selectedObj.id,
          beforeGeometry: selectedObj.geometry,
          state: effectiveState,
        }
        let nextSelectedIds: string[] = []
        commitObjects((prev) => {
          const { nextObjects, selectedResultIds } = applyCutPiecesToInstances(
            prev,
            selectedObj,
            result.pieces,
            uid
          )
          nextSelectedIds = selectedResultIds
          return nextObjects
        })
        setOrganicCutState((prev) => ({ ...prev, points: [], closed: false }))
        setOrganicCutSelfIntersection(false)
        if (nextSelectedIds.length > 0) setSelectedIds([nextSelectedIds[0]])
      } catch (err) {
        if (err instanceof Error && /cancel/i.test(err.message)) return
        setCutError(t("inspector.cut.errEmpty"))
      } finally {
        setLoadingText("")
      }
    },
    [
      commitObjects,
      confirmBakeModifiersIfNeeded,
      organicCutState,
      runCsgTask,
      selectedObj,
      t,
    ]
  )

  const handleResampleCurvePoints = React.useCallback(
    (targetCount: number) => {
      const clamped = Math.max(4, Math.min(32, Math.round(targetCount)))
      const mesh = selectedObj
        ? sceneRef.current?.meshMap.get(selectedObj.id)
        : undefined
      setOrganicCutState((prev) => {
        if (prev.points.length < 3) {
          return { ...prev, autoLoopPoints: clamped }
        }
        return {
          ...prev,
          autoLoopPoints: clamped,
          points: resampleAndSnapClosedLoop(
            prev.points,
            clamped,
            mesh?.geometry
          ),
        }
      })
    },
    [selectedObj]
  )

  const handleApplyLineCut = React.useCallback(
    async (mode: "both" | "deleteSmallest") => {
      if (!selectedObj || selectedObj.isAssembly) return
      if (!hasLineBlade(lineCutState)) {
        setCutError(t("inspector.cut.lineNeedPoints"))
        return
      }
      setCutError(null)
      setCutDeleteHover(false)
      const ok = await confirmBakeModifiersIfNeeded([selectedObj])
      if (!ok) return
      setLoadingText("Cutting...")
      // Show overlay at once only for big meshes (blocking work); otherwise the delayed overlay avoids flicker on fast cuts.
      const bigMesh = selectedObj ? getTriangleCount(selectedObj.geometry) > 100000 : false
      if (bigMesh) setShowLoadingOverlay(true)
      await new Promise((r) => setTimeout(r, bigMesh ? 30 : 0))
      const effectiveMode: "both" | "deleteSmallest" | "deleteLargest" =
        mode === "deleteSmallest" && lineCutState.invertDeleteSide
          ? "deleteLargest"
          : mode
      const subtractFn = async (
        solid: THREE.BufferGeometry,
        hole: THREE.BufferGeometry
      ) => {
        const res = await runCsgTask({
          type: "subtract",
          solid: packGeometry(solid),
          hole: packGeometry(hole),
        })
        return res.geometry
      }
      const intersectFn = async (
        solid: THREE.BufferGeometry,
        mask: THREE.BufferGeometry
      ) => {
        const res = await runCsgTask({
          type: "intersect",
          solid: packGeometry(solid),
          hole: packGeometry(mask),
        })
        return res.geometry
      }

      try {
        const result = await splitObjectByLineAsync(
          selectedObj,
          lineCutState,
          subtractFn,
          effectiveMode,
          intersectFn
        )
        if ("status" in result) {
          setCutError(
            result.status === "invalid"
              ? t("inspector.cut.lineNeedPoints")
              : t("inspector.cut.lineNotSplit")
          )
          return
        }
        let nextSelectedIds: string[] = []
        commitObjects((prev) => {
          const { nextObjects, selectedResultIds } = applyCutPiecesToInstances(
            prev,
            selectedObj,
            result.pieces,
            uid
          )
          nextSelectedIds = selectedResultIds
          return nextObjects
        })
        if (nextSelectedIds.length > 0) setSelectedIds([nextSelectedIds[0]])
        setLineCutState((prev) => ({
          ...prev,
          frontA: null,
          frontB: null,
          backA: null,
          backB: null,
        }))
      } catch (err) {
        if (err instanceof Error && /cancel/i.test(err.message)) return
        setCutError(t("inspector.cut.errEmpty"))
      } finally {
        setLoadingText("")
      }
    },
    [
      commitObjects,
      confirmBakeModifiersIfNeeded,
      lineCutState,
      runCsgTask,
      selectedObj,
      t,
    ]
  )

  const handleInvertCut = React.useCallback(() => {
    if (cutToolMode === "line") {
      setLineCutState((prev) => ({
        ...prev,
        invertDeleteSide: !prev.invertDeleteSide,
      }))
      return
    }
    if (cutToolMode === "curve") {
      setOrganicCutState((prev) => ({
        ...prev,
        invertDeleteSide: !prev.invertDeleteSide,
      }))
      return
    }
    setCutPlaneState((prev) => {
      const deg2rad = Math.PI / 180
      const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(
          prev.rot.x * deg2rad,
          prev.rot.y * deg2rad,
          prev.rot.z * deg2rad,
          "ZYX"
        )
      )
      q.multiply(
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)
      )
      const e = new THREE.Euler().setFromQuaternion(q, "ZYX")
      const rad2deg = 180 / Math.PI
      return {
        ...prev,
        rot: {
          x: Math.round(e.x * rad2deg * 100) / 100,
          y: Math.round(e.y * rad2deg * 100) / 100,
          z: Math.round(e.z * rad2deg * 100) / 100,
        },
      }
    })
  }, [cutToolMode])

  // ========================================================================
  // BEVEL TOOL (LIVE NON-DESTRUCTIVE EDITABLE LIST + SILENT WORKER CSG)
  // ========================================================================
  const bevelObjectId =
    toolMode === "bevel" && selectedIds.length === 1 && selectedObj && !selectedObj.isAssembly
      ? selectedObj.id
      : null
  const bevelSavedSig = React.useMemo(() => {
    const mods = selectedObj?.bevelModifiers
    if (!mods || mods.length === 0) return ""
    return JSON.stringify(mods)
  }, [selectedObj?.bevelModifiers])

  React.useEffect(() => {
    setBevelError(null)
    setBevelDragLive(false)
    setBevelDebouncing(false)
    setBevelPreviewOnlyEdges(null)
    if (bevelDebounceRef.current !== null) {
      window.clearTimeout(bevelDebounceRef.current)
      bevelDebounceRef.current = null
    }
    if (!bevelObjectId || !selectedObj) {
      if (bevelTaskRef.current) {
        bevelTaskRef.current.cancel()
        bevelTaskRef.current = null
      }
      setBevelBusy(false)
      setBevelWarnings([])
      setBevelPreviewWarnings([])
      setBevelEntries([])
      setActiveBevelEntryId(null)
      bevelLastCommittedSigRef.current = ""
      return
    }
    // Skip resetting local entries if this sig came from our own live auto-commit
    if (
      bevelSavedSig === bevelLastCommittedSigRef.current &&
      bevelEntriesRef.current.length > 0
    ) {
      return
    }
    bevelLastCommittedSigRef.current = bevelSavedSig
    if (selectedObj.bevelModifiers && selectedObj.bevelModifiers.length > 0) {
      const cloned = selectedObj.bevelModifiers.map((m, idx) => ({
        ...m,
        colorIndex: m.colorIndex ?? idx,
        edges: m.edges.map((e) => ({ ...e })),
      }))
      setBevelEntries(cloned)
      setActiveBevelEntryId(cloned[0].id)
    } else {
      const initial: BevelModifierEntry = {
        id: uid("bvl"),
        colorIndex: 0,
        enabled: true,
        profile: "chamfer",
        sizeMm: 1,
        edges: [],
      }
      setBevelEntries([initial])
      setActiveBevelEntryId(initial.id)
    }
  }, [bevelObjectId, bevelSavedSig])

  const runLiveBevelCompute = React.useCallback(
    async (nextEntries: BevelModifierEntry[]) => {
      if (bevelDebounceRef.current !== null) {
        window.clearTimeout(bevelDebounceRef.current)
        bevelDebounceRef.current = null
      }
      setBevelDebouncing(false)
      const currentObj = objectsRef.current.find((o) => o.id === bevelObjectId)
      if (!currentObj || currentObj.isAssembly) return
      const targetId = currentObj.id

      if (bevelTaskRef.current) {
        bevelTaskRef.current.cancel()
        bevelTaskRef.current = null
      }

      const nonEmpty = nextEntries.filter((e) => e.edges.length > 0)
      const enabledEntries = nonEmpty.filter((e) => e.enabled && e.sizeMm >= 0.05)
      setBevelError(null)

      if (enabledEntries.length === 0) {
        setBevelBusy(false)
        setBevelWarnings([])
        setBevelPreviewWarnings([])
        const nextMods = nonEmpty.length > 0 ? nonEmpty : undefined
        bevelLastCommittedSigRef.current = nextMods ? JSON.stringify(nextMods) : ""
        if (currentObj.bevelBaseGeometry) {
          const restored = currentObj.bevelBaseGeometry.clone()
          restored.computeBoundingBox()
          restored.computeBoundingSphere()
          const stacked = applyBevelResultWithStack(
            currentObj,
            restored,
            nextMods ? currentObj.bevelBaseGeometry : undefined,
            nextMods,
            { skipHollow: true }
          )
          if (stacked.pendingHollowBase) {
            const hollowBase = stacked.pendingHollowBase
            const hollowTask = createGroupCsgTask({
              type: "hollow",
              geometry: packGeometry(hollowBase),
              scale: { ...currentObj.scale },
              rot: { ...currentObj.rot },
              thicknessMm: currentObj.hollowMm!,
              openTop: Boolean(currentObj.hollowOpenTop),
              openBottom: Boolean(currentObj.hollowOpenBottom),
              openTopMm: currentObj.hollowOpenTopMm ?? 1,
              openBottomMm: currentObj.hollowOpenBottomMm ?? 1,
              tryFastCore: !hasCurvedDeform(currentObj.deform),
            })
            bevelTaskRef.current = hollowTask
            setBevelBusy(true)
            try {
              const { geometry: hollowed, partCount } = await hollowTask.promise
              if (bevelTaskRef.current !== hollowTask) {
                hollowed.dispose()
                return
              }
              bevelTaskRef.current = null
              patchObject(
                targetId,
                () => ({
                  ...stacked.object,
                  geometry: hollowed,
                  hollowBaseGeometry: hollowBase,
                  partCount: Math.max(1, partCount),
                  baseDim: baseDimCmFromGeometry(hollowed),
                }),
                true
              )
            } catch (err) {
              if (err instanceof Error && (err.name === "AbortError" || /cancel/i.test(err.message))) {
                return
              }
              patchObject(
                targetId,
                () => ({
                  ...stacked.object,
                  partCount: Math.max(1, connectedComponentCount(stacked.object.geometry)),
                  baseDim: baseDimCmFromGeometry(stacked.object.geometry),
                }),
                true
              )
            } finally {
              setBevelBusy(false)
              setBevelPreviewOnlyEdges(null)
            }
          } else {
            patchObject(
              targetId,
              () => ({
                ...stacked.object,
                partCount: Math.max(1, connectedComponentCount(stacked.object.geometry)),
                baseDim: baseDimCmFromGeometry(stacked.object.geometry),
              }),
              true
            )
          }
        } else if (nextMods || currentObj.bevelModifiers?.length) {
          patchObject(
            targetId,
            (o) => ({
              ...o,
              bevelModifiers: nextMods,
            }),
            true
          )
        }
        return
      }

      if (!(await confirmBakeModifiersIfNeeded([currentObj], ["Bevel", "Deform", "Hollow"]))) {
        if (currentObj.bevelModifiers && currentObj.bevelModifiers.length > 0) {
          const restored = currentObj.bevelModifiers.map((m, idx) => ({
            ...m,
            colorIndex: m.colorIndex ?? idx,
            edges: m.edges.map((e) => ({ ...e })),
          }))
          setBevelEntries(restored)
          setActiveBevelEntryId(restored[0].id)
        } else {
          const fresh: BevelModifierEntry = {
            id: uid("bvl"),
            colorIndex: 0,
            enabled: true,
            profile: "chamfer",
            sizeMm: 1,
            edges: [],
          }
          setBevelEntries([fresh])
          setActiveBevelEntryId(fresh.id)
        }
        return
      }

      const baseGeomSource = getStageInputGeometry(currentObj, "bevel")
      const task = createGroupCsgTask({
        type: "bevel",
        geometry: packGeometry(baseGeomSource),
        scale: { ...currentObj.scale },
        entries: enabledEntries,
      })
      bevelTaskRef.current = task
      setBevelBusy(true)

      try {
        const { geometry, partCount, bevelWarnings: workerWarnings } = await task.promise
        if (bevelTaskRef.current !== task) {
          geometry.dispose()
          return
        }
        bevelTaskRef.current = null
        if (workerWarnings) {
          setBevelWarnings(workerWarnings)
        }
        const storedBase = currentObj.bevelBaseGeometry
          ? currentObj.bevelBaseGeometry
          : compactIndexedGeometry(baseGeomSource.clone(), true)
        const nextMods = nonEmpty.map((m) => ({
          ...m,
          edges: m.edges.map((e) => ({ ...e })),
        }))
        bevelLastCommittedSigRef.current = JSON.stringify(nextMods)
        const latestObj = objectsRef.current.find((o) => o.id === targetId) ?? currentObj
        const stacked = applyBevelResultWithStack(
          latestObj,
          geometry,
          storedBase,
          nextMods,
          { skipHollow: true }
        )
        if (stacked.pendingHollowBase) {
          const hollowBase = stacked.pendingHollowBase
          const hollowTask = createGroupCsgTask({
            type: "hollow",
            geometry: packGeometry(hollowBase),
            scale: { ...latestObj.scale },
            rot: { ...latestObj.rot },
            thicknessMm: latestObj.hollowMm!,
            openTop: Boolean(latestObj.hollowOpenTop),
            openBottom: Boolean(latestObj.hollowOpenBottom),
            openTopMm: latestObj.hollowOpenTopMm ?? 1,
            openBottomMm: latestObj.hollowOpenBottomMm ?? 1,
            tryFastCore: !hasCurvedDeform(latestObj.deform),
          })
          bevelTaskRef.current = hollowTask
          const { geometry: hollowed, partCount: hollowPartCount } = await hollowTask.promise
          if (bevelTaskRef.current !== hollowTask) {
            hollowed.dispose()
            return
          }
          bevelTaskRef.current = null
          patchObject(
            targetId,
            (o) => ({
              ...o,
              geometry: hollowed,
              bevelBaseGeometry: stacked.object.bevelBaseGeometry,
              bevelModifiers: stacked.object.bevelModifiers,
              deformBaseGeometry: stacked.object.deformBaseGeometry,
              hollowBaseGeometry: hollowBase,
              partCount: Math.max(1, hollowPartCount),
              baseDim: baseDimCmFromGeometry(hollowed),
              inflateBaseGeometry: undefined,
              inflateMm: undefined,
              primitiveKind: undefined,
              ...clearedPrimitiveEdgeFields(),
            }),
            true
          )
        } else {
          patchObject(
            targetId,
            (o) => ({
              ...o,
              geometry: stacked.object.geometry,
              bevelBaseGeometry: stacked.object.bevelBaseGeometry,
              bevelModifiers: stacked.object.bevelModifiers,
              deformBaseGeometry: stacked.object.deformBaseGeometry,
              hollowBaseGeometry: stacked.object.hollowBaseGeometry,
              partCount: Math.max(1, partCount),
              baseDim: baseDimCmFromGeometry(stacked.object.geometry),
              inflateBaseGeometry: undefined,
              inflateMm: undefined,
              primitiveKind: undefined,
              ...clearedPrimitiveEdgeFields(),
            }),
            true
          )
        }
      } catch (err) {
        if (err instanceof Error && (err.name === "AbortError" || /cancel/i.test(err.message))) {
          return
        }
        const msg = err instanceof Error ? err.message : ""
        if (msg.includes("BEVEL_NON_MANIFOLD")) {
          setBevelError(t("inspector.bevel.errNonManifold"))
        } else if (msg.includes("BEVEL_TOO_DENSE")) {
          setBevelError(t("inspector.bevel.errTooDense"))
        } else if (msg.includes("BEVEL_EMPTY_RESULT")) {
          setBevelError(t("inspector.bevel.errEmpty"))
        } else {
          setBevelError(t("inspector.bevel.errFailed"))
        }
      } finally {
        if (bevelTaskRef.current === task || bevelTaskRef.current === null) {
          setBevelBusy(false)
          setBevelPreviewOnlyEdges(null)
        }
      }
    },
    [bevelObjectId, confirmBakeModifiersIfNeeded, patchObject, t]
  )

  const handleBevelAddEntry = React.useCallback(() => {
    setBevelError(null)
    const emptyExisting = bevelEntriesRef.current.find((e) => e.edges.length === 0)
    if (emptyExisting) {
      setActiveBevelEntryId(emptyExisting.id)
      return
    }
    setBevelEntries((prev) => {
      const existingInPrev = prev.find((e) => e.edges.length === 0)
      if (existingInPrev) {
        setActiveBevelEntryId(existingInPrev.id)
        return prev
      }
      const next: BevelModifierEntry = {
        id: uid("bvl"),
        colorIndex: nextBevelColorIndex(prev),
        enabled: true,
        profile: "chamfer",
        sizeMm: 1,
        edges: [],
      }
      setActiveBevelEntryId(next.id)
      return [...prev, next]
    })
  }, [])

  const handleBevelUpdateEntry = React.useCallback(
    (
      id: string,
      patch: Partial<
        Pick<
          BevelModifierEntry,
          "name" | "enabled" | "profile" | "sizeMm" | "edges"
        >
      >,
      commitImmediate = true
    ) => {
      setBevelError(null)
      setBevelPreviewOnlyEdges(null)
      const next = bevelEntriesRef.current.map((entry) =>
        entry.id === id ? { ...entry, ...patch } : entry
      )
      setBevelEntries(next)
      if ("name" in patch) {
        if (bevelObjectId) {
          patchObject(bevelObjectId, (obj) =>
            obj.bevelModifiers
              ? {
                  ...obj,
                  bevelModifiers: obj.bevelModifiers.map((entry) =>
                    entry.id === id ? { ...entry, name: patch.name } : entry
                  ),
                }
              : obj
          )
        }
        return
      }
      if (!commitImmediate) return
      if (patch.sizeMm !== undefined && patch.edges === undefined) {
        setBevelDebouncing(true)
        if (bevelDebounceRef.current !== null) {
          window.clearTimeout(bevelDebounceRef.current)
        }
        bevelDebounceRef.current = window.setTimeout(() => {
          bevelDebounceRef.current = null
          setBevelDebouncing(false)
          void runLiveBevelCompute(bevelEntriesRef.current)
        }, 220)
      } else {
        if (bevelDebounceRef.current !== null) {
          window.clearTimeout(bevelDebounceRef.current)
          bevelDebounceRef.current = null
          setBevelDebouncing(false)
        }
        void runLiveBevelCompute(next)
      }
    },
    [bevelObjectId, patchObject, runLiveBevelCompute]
  )

  const handleBevelDragSizeLive = React.useCallback(
    (entryId: string, sizeMm: number, profile?: BevelProfile) => {
      setBevelDragLive(true)
      setBevelPreviewOnlyEdges(null)
      setBevelError(null)
      setBevelEntries((prev) =>
        prev.map((entry) =>
          entry.id === entryId
            ? { ...entry, sizeMm, ...(profile ? { profile } : {}) }
            : entry
        )
      )
    },
    []
  )

  const handleBevelSizeDragStart = React.useCallback(() => {
    setBevelPreviewOnlyEdges(null)
    setBevelDragLive(true)
  }, [])

  const handleBevelSizeDragEnd = React.useCallback(() => {
    setBevelDragLive(false)
    void runLiveBevelCompute(bevelEntriesRef.current)
  }, [runLiveBevelCompute])

  const handleBevelDeleteEntry = React.useCallback(
    (id: string) => {
      setBevelError(null)
      setBevelPreviewOnlyEdges(null)
      const prev = bevelEntriesRef.current
      const remaining = prev.filter((e) => e.id !== id)
      let next: BevelModifierEntry[]
      if (remaining.length === 0) {
        const fresh: BevelModifierEntry = {
          id: uid("bvl"),
          enabled: true,
          profile: "chamfer",
          sizeMm: 1,
          edges: [],
        }
        setActiveBevelEntryId(fresh.id)
        next = [fresh]
      } else {
        if (activeBevelEntryId === id) {
          setActiveBevelEntryId(remaining[0].id)
        }
        next = remaining
      }
      setBevelEntries(next)
      void runLiveBevelCompute(next)
    },
    [activeBevelEntryId, runLiveBevelCompute]
  )

  const handleBevelToggleAllEnabled = React.useCallback(
    (enabled: boolean) => {
      const prev = bevelEntriesRef.current
      if (!prev.some((entry) => entry.enabled !== enabled)) return
      setBevelError(null)
      setBevelPreviewOnlyEdges(null)
      if (bevelDebounceRef.current !== null) {
        window.clearTimeout(bevelDebounceRef.current)
        bevelDebounceRef.current = null
        setBevelDebouncing(false)
      }
      const next = prev.map((entry) => ({ ...entry, enabled }))
      setBevelEntries(next)
      void runLiveBevelCompute(next)
    },
    [runLiveBevelCompute]
  )

  const handleBevelReorderEntries = React.useCallback(
    (fromId: string, targetId: string, placement: "before" | "after") => {
      if (fromId === targetId) return
      const prev = bevelEntriesRef.current
      const fromIdx = prev.findIndex((e) => e.id === fromId)
      if (fromIdx < 0) return
      const moved = prev[fromIdx]
      const without = prev.filter((e) => e.id !== fromId)
      const targetIdx = without.findIndex((e) => e.id === targetId)
      if (targetIdx < 0) return
      const insertIdx = placement === "before" ? targetIdx : targetIdx + 1
      const next = [
        ...without.slice(0, insertIdx),
        moved,
        ...without.slice(insertIdx),
      ]
      if (next.every((e, idx) => e.id === prev[idx]?.id)) return
      setBevelError(null)
      setBevelPreviewOnlyEdges(null)
      setBevelEntries(next)
      if (next.some((e) => e.enabled && e.edges.length > 0)) {
        void runLiveBevelCompute(next)
      } else if (bevelObjectId) {
        patchObject(bevelObjectId, (obj) =>
          obj.bevelModifiers ? { ...obj, bevelModifiers: next } : obj
        )
      }
    },
    [bevelObjectId, patchObject, runLiveBevelCompute]
  )

  const handleBevelToggleEdges = React.useCallback(
    (descriptors: BevelEdgeDescriptor[], shiftKey = false) => {
      if (!descriptors.length) return
      setBevelError(null)
      const sameDesc = (a: BevelEdgeDescriptor, b: BevelEdgeDescriptor) =>
        a.closed === b.closed &&
        a.sign === b.sign &&
        Math.hypot(
          a.mid[0] - b.mid[0],
          a.mid[1] - b.mid[1],
          a.mid[2] - b.mid[2]
        ) < 0.12

      let list = bevelEntriesRef.current
      if (shiftKey) {
        const owner = list.find((entry) =>
          descriptors.some((d) => entry.edges.some((e) => sameDesc(e, d)))
        )
        if (owner) {
          setActiveBevelEntryId(owner.id)
        }
        return
      }
      let targetId = activeBevelEntryId
      if (!list.length) {
        const fresh: BevelModifierEntry = {
          id: uid("bvl"),
          enabled: true,
          profile: "chamfer",
          sizeMm: 1,
          edges: [],
        }
        list = [fresh]
        targetId = fresh.id
        setActiveBevelEntryId(fresh.id)
      }
      const activeIdx = Math.max(
        0,
        list.findIndex((e) => e.id === targetId)
      )
      const active = list[activeIdx]
      const allPresentInActive = descriptors.every((d) =>
        active.edges.some((e) => sameDesc(e, d))
      )

      const next = list.map((entry, idx) => {
        if (idx === activeIdx) {
          if (allPresentInActive) {
            return {
              ...entry,
              edges: entry.edges.filter(
                (e) => !descriptors.some((d) => sameDesc(e, d))
              ),
            }
          }
          const nextEdges = [...entry.edges]
          for (const d of descriptors) {
            if (!nextEdges.some((e) => sameDesc(e, d))) {
              nextEdges.push(d)
            }
          }
          return { ...entry, edges: nextEdges }
        }
        if (allPresentInActive) return entry
        return {
          ...entry,
          edges: entry.edges.filter(
            (e) => !descriptors.some((d) => sameDesc(e, d))
          ),
        }
      })

      if (allPresentInActive) {
        setBevelPreviewOnlyEdges([])
      } else {
        const addedDescriptors = descriptors.filter(
          (d) => !active.edges.some((e) => sameDesc(e, d))
        )
        setBevelPreviewOnlyEdges(addedDescriptors)
      }
      setBevelEntries(next)
      void runLiveBevelCompute(next)
    },
    [activeBevelEntryId, runLiveBevelCompute]
  )

  const handleBevelSelectEdgesForDrag = React.useCallback(
    (
      descriptors: BevelEdgeDescriptor[]
    ): { entryId: string; sizeMm: number } | null => {
      if (!descriptors.length) return null
      setBevelError(null)
      const sameDesc = (a: BevelEdgeDescriptor, b: BevelEdgeDescriptor) =>
        a.closed === b.closed &&
        a.sign === b.sign &&
        Math.hypot(
          a.mid[0] - b.mid[0],
          a.mid[1] - b.mid[1],
          a.mid[2] - b.mid[2]
        ) < 0.12

      let list = bevelEntriesRef.current
      let targetId = activeBevelEntryId
      if (!list.length) {
        const fresh: BevelModifierEntry = {
          id: uid("bvl"),
          enabled: true,
          profile: "chamfer",
          sizeMm: 1,
          edges: [],
        }
        list = [fresh]
        targetId = fresh.id
        setActiveBevelEntryId(fresh.id)
      }
      const activeIdx = Math.max(
        0,
        list.findIndex((e) => e.id === targetId)
      )
      const active = list[activeIdx]
      const allPresentInActive = descriptors.every((d) =>
        active.edges.some((e) => sameDesc(e, d))
      )

      if (!allPresentInActive) {
        const next = list.map((entry, idx) => {
          if (idx === activeIdx) {
            const nextEdges = [...entry.edges]
            for (const d of descriptors) {
              if (!nextEdges.some((e) => sameDesc(e, d))) {
                nextEdges.push(d)
              }
            }
            return { ...entry, edges: nextEdges }
          }
          return {
            ...entry,
            edges: entry.edges.filter(
              (e) => !descriptors.some((d) => sameDesc(e, d))
            ),
          }
        })
        setBevelEntries(next)
      }
      setBevelPreviewOnlyEdges(null)
      setBevelDragLive(true)
      return { entryId: active.id, sizeMm: active.sizeMm }
    },
    [activeBevelEntryId]
  )

  const handleBakeBevel = React.useCallback(() => {
    if (!selectedObj) return
    setBevelError(null)
    if (bevelDebounceRef.current !== null) {
      window.clearTimeout(bevelDebounceRef.current)
      bevelDebounceRef.current = null
    }
    setBevelDebouncing(false)
    if (bevelTaskRef.current) {
      bevelTaskRef.current.cancel()
      bevelTaskRef.current = null
    }
    setBevelBusy(false)
    setBevelPreviewOnlyEdges(null)
    bevelLastCommittedSigRef.current = ""
    if (selectedObj.bevelBaseGeometry || selectedObj.bevelModifiers?.length) {
      patchObject(
        selectedObj.id,
        (o) => ({
          ...o,
          bevelBaseGeometry: undefined,
          bevelModifiers: undefined,
        }),
        true
      )
    }
    const fresh: BevelModifierEntry = {
      id: uid("bvl"),
      enabled: true,
      profile: "chamfer",
      sizeMm: 1,
      edges: [],
    }
    setBevelEntries([fresh])
    setActiveBevelEntryId(fresh.id)
  }, [patchObject, selectedObj])

  const executeResetBevel = React.useCallback(() => {
    if (!selectedObj) return
    setBevelError(null)
    if (bevelDebounceRef.current !== null) {
      window.clearTimeout(bevelDebounceRef.current)
      bevelDebounceRef.current = null
    }
    setBevelDebouncing(false)
    if (bevelTaskRef.current) {
      bevelTaskRef.current.cancel()
      bevelTaskRef.current = null
    }
    setBevelBusy(false)
    setBevelPreviewOnlyEdges(null)
    bevelLastCommittedSigRef.current = ""
    if (selectedObj.bevelBaseGeometry) {
      const restored = selectedObj.bevelBaseGeometry.clone()
      restored.computeBoundingBox()
      restored.computeBoundingSphere()
      const stacked = applyBevelResultWithStack(
        selectedObj,
        restored,
        undefined,
        undefined,
        { skipHollow: false }
      )
      patchObject(
        selectedObj.id,
        () => ({
          ...stacked.object,
          partCount: Math.max(1, connectedComponentCount(stacked.object.geometry)),
          baseDim: baseDimCmFromGeometry(stacked.object.geometry),
        }),
        true
      )
    }
    const fresh: BevelModifierEntry = {
      id: uid("bvl"),
      enabled: true,
      profile: "chamfer",
      sizeMm: 1,
      edges: [],
    }
    setBevelEntries([fresh])
    setActiveBevelEntryId(fresh.id)
  }, [patchObject, selectedObj])

  const handleResetBevel = React.useCallback(() => {
    if (!selectedObj) return
    const count = bevelEntriesRef.current.length
    if (count > 1) {
      setConfirmDialog({
        title: t("app.confirm.deleteBevelsTitle"),
        message: t("app.confirm.deleteBevelsMsg", { count }),
        confirmLabel: t("app.confirm.deleteAll"),
        onConfirm: () => {
          executeResetBevel()
          setConfirmDialog(null)
        },
      })
      return
    }
    executeResetBevel()
  }, [executeResetBevel, selectedObj, t])

  const handleSplitSelected = async () => {
    if (!selectedObj || !sceneRef.current) return
    if (
      !(await confirmBakeModifiersIfNeeded(
        selectedObj.isAssembly
          ? [selectedObj, ...descendantsOf(objects, selectedObj.id)]
          : [selectedObj]
      ))
    ) {
      return
    }
    const makeSplitItems = (
      parts: THREE.BufferGeometry[],
      source: {
        name: string
        color: string
        opacity?: number
        isHole: boolean
        visible: boolean
        parentId?: string | null
      }
    ): SceneObject[] =>
      parts.map((partGeom, idx) => {
        partGeom.computeBoundingBox()
        const bb = partGeom.boundingBox!
        const cx = (bb.min.x + bb.max.x) / 2
        const cy = (bb.min.y + bb.max.y) / 2
        const minZ = bb.min.z
        partGeom.translate(-cx, -cy, -minZ)
        partGeom.computeBoundingBox()
        const b2 = partGeom.boundingBox!
        const suffix = parts.length > 1 ? ` #${idx + 1}` : ""
        return {
          id: uid("split"),
          name: `${source.name.replace(/\.[^/.]+$/, "")}${suffix}`,
          color: source.color,
          opacity: source.opacity ?? 1,
          isHole: source.isHole,
          partCount: 1,
          visible: source.visible,
          parentId: source.parentId ?? null,
          geometry: partGeom,
          baseDim: {
            x: Math.max(0.01, (b2.max.x - b2.min.x) / 10),
            y: Math.max(0.01, (b2.max.y - b2.min.y) / 10),
            z: Math.max(0.01, (b2.max.z - b2.min.z) / 10),
          },
          scale: { sx: 1, sy: 1, sz: 1 },
          pos: {
            x: Number((cx / 10).toFixed(2)),
            y: Number((cy / 10).toFixed(2)),
            z: Number((minZ / 10).toFixed(2)),
          },
          rot: { x: 0, y: 0, z: 0 },
        }
      })

    if (selectedObj.isAssembly) {
      const descendants = selectedAssemblyDescendants
      const childMeshes = descendants.filter((o) => !o.isAssembly)
      const parentId = selectedObj.parentId ?? null
      const parentInverse = parentWorldMatrix(objects, parentId).invert()
      let newItems: SceneObject[] = []
      try {
        if (!assemblyHasVisibleHole(objects, selectedObj.id)) {
          for (const source of childMeshes) {
            const visible = Boolean(
              selectedObj.visible &&
                isVisibleWithinAssembly(objects, source, selectedObj.id) &&
                !isHoleWithinAssembly(objects, source, selectedObj.id)
            )
            if (!visible && isHoleWithinAssembly(objects, source, selectedObj.id)) {
              continue
            }
            const baked = source.geometry
              .clone()
              .applyMatrix4(
                parentInverse.clone().multiply(worldMatrixOf(objects, source))
              )
            newItems.push(
              ...makeSplitItems(splitGeometryIntoParts(baked), {
                name: source.name,
                color: source.color,
                opacity: source.opacity,
                isHole: isHoleWithinAssembly(objects, source, selectedObj.id),
                visible,
                parentId,
              })
            )
          }
        } else {
          const evaluated = evaluateAssemblyCsg(objects, selectedObj)
          if (evaluated) {
            evaluated.applyMatrix4(objectLocalMatrix(selectedObj))
            newItems = makeSplitItems(splitGeometryIntoParts(evaluated), {
              name: selectedObj.name,
              color: selectedObj.color,
              opacity: selectedObj.opacity,
              isHole: selectedObj.isHole,
              visible: selectedObj.visible,
              parentId,
            })
          }
          for (const source of childMeshes) {
            if (
              selectedObj.visible &&
              isVisibleWithinAssembly(objects, source, selectedObj.id)
            ) {
              continue
            }
            const baked = source.geometry
              .clone()
              .applyMatrix4(
                parentInverse.clone().multiply(worldMatrixOf(objects, source))
              )
            newItems.push(
              ...makeSplitItems(splitGeometryIntoParts(baked), {
                name: source.name,
                color: source.color,
                opacity: source.opacity,
                isHole: isHoleWithinAssembly(objects, source, selectedObj.id),
                visible: false,
                parentId,
              })
            )
          }
        }
      } catch (error) {
        alert(error instanceof Error ? error.message : t("app.err.splitGroup"))
        return
      }

      if (!newItems.length) return
      const removedIds = new Set([
        selectedObj.id,
        ...descendants.map((o) => o.id),
      ])
      commitObjects((prev) => {
        const groupIndex = prev.findIndex((o) => o.id === selectedObj.id)
        if (groupIndex < 0) return prev
        const remaining = prev.filter((o) => !removedIds.has(o.id))
        const insertionIndex = prev
          .slice(0, groupIndex)
          .filter((o) => !removedIds.has(o.id)).length
        return [
          ...remaining.slice(0, insertionIndex),
          ...newItems,
          ...remaining.slice(insertionIndex),
        ]
      })
      setSelectedIds(newItems.map((o) => o.id))
      return
    }
    if (selectedObj.groupChildren?.length) {
      const parentId = selectedObj.parentId ?? null
      const { cx, cy, minZ } = selectedObj.groupOriginWorld || {
        cx: 0,
        cy: 0,
        minZ: 0,
      }
      const fullDelta = parentWorldMatrix(objects, parentId)
        .invert()
        .multiply(worldMatrixOf(objects, selectedObj))
        .multiply(new THREE.Matrix4().makeTranslation(-cx, -cy, -minZ))
      const transformedChildren = selectedObj.groupChildren.map((child) => ({
        ...child,
        geometry: child.geometry.clone().applyMatrix4(fullDelta),
      }))
      const visibleChildren = transformedChildren.filter(
        (child) => selectedObj.visible && child.visible !== false
      )
      const solids = visibleChildren.filter((child) => !child.isHole)
      const holes = visibleChildren.filter((child) => child.isHole)
      let newItems: SceneObject[] = []

      if (solids.length && holes.length) {
        try {
          const result = evaluateCsgUnion(
            solids.map((child) => ({ geometry: child.geometry })),
            holes.map((child) => ({ geometry: child.geometry }))
          )
          result.computeBoundingBox()
          if (!result.boundingBox || result.boundingBox.isEmpty()) {
            alert(t("app.err.splitEmpty"))
            return
          }
          newItems = makeSplitItems(splitGeometryIntoParts(result), {
            name: solids[0].name,
            color: solids[0].color,
            opacity: solids[0].opacity,
            isHole: false,
            visible: true,
            parentId,
          })
          transformedChildren
            .filter((child) => !visibleChildren.includes(child))
            .forEach((child) => {
              newItems.push(
                ...makeSplitItems(splitGeometryIntoParts(child.geometry), {
                  name: child.name,
                  color: child.color,
                  opacity: child.opacity,
                  isHole: child.isHole,
                  visible: false,
                  parentId,
                })
              )
            })
        } catch (error) {
          alert(
            error instanceof Error ? error.message : t("app.err.splitGroup")
          )
          return
        }
      } else {
        transformedChildren.forEach((child) => {
          newItems.push(
            ...makeSplitItems(splitGeometryIntoParts(child.geometry), {
              name: child.name,
              color: child.color,
              opacity: child.opacity,
              isHole: child.isHole,
              visible: selectedObj.visible && child.visible !== false,
              parentId,
            })
          )
        })
      }

      if (!newItems.length) return
      commitObjects((prev) => {
        const groupIndex = prev.findIndex((o) => o.id === selectedObj.id)
        if (groupIndex < 0) return prev
        const remaining = prev.filter((o) => o.id !== selectedObj.id)
        return [
          ...remaining.slice(0, groupIndex),
          ...newItems,
          ...remaining.slice(groupIndex),
        ]
      })
      setSelectedIds(newItems.map((o) => o.id))
      return
    }
    const mesh = sceneRef.current.meshMap.get(selectedObj.id)
    if (!mesh) return
    mesh.updateMatrixWorld(true)
    const baked = selectedObj.geometry.clone()
    baked.applyMatrix4(mesh.matrixWorld)
    const parts = splitGeometryIntoParts(baked)
    if (parts.length <= 1) return
    const newItems = makeSplitItems(parts, {
      name: selectedObj.name,
      color: selectedObj.color,
      opacity: selectedObj.opacity,
      isHole: selectedObj.isHole,
      visible: true,
    })

    commitObjects((prev) => {
      const sourceIndex = prev.findIndex((o) => o.id === selectedObj.id)
      if (sourceIndex < 0) return prev
      const remaining = prev.filter((o) => o.id !== selectedObj.id)
      return [
        ...remaining.slice(0, sourceIndex),
        ...newItems,
        ...remaining.slice(sourceIndex),
      ]
    })
    setSelectedIds(newItems.map((n) => n.id))
  }

  const handleUnifyGroup = async (groupId: string) => {
    const group = objects.find((object) => object.id === groupId)
    if (!group || (!group.isAssembly && !group.groupChildren?.length)) return
    const descendants = group.isAssembly ? descendantsOf(objects, group.id) : []
    const solids = group.isAssembly
      ? descendants.filter(
          (object) =>
            !object.isAssembly &&
            !isHoleWithinAssembly(objects, object, group.id) &&
            isVisibleWithinAssembly(objects, object, group.id)
        )
      : (group.groupChildren || []).filter(
          (child) => !child.isHole && child.visible !== false
        )
    if (!solids.length) return
    if (
      !(await confirmBakeModifiersIfNeeded(
        group.isAssembly ? descendants : [group]
      ))
    ) {
      return
    }

    setLoadingText("Unifying group...")
    await new Promise((resolve) => setTimeout(resolve, 20))
    try {
      const { geometry: resultGeom, partCount } = await runCsgTask({
        type: "unify",
        objects: (group.isAssembly ? objects : [group]).map(packSceneObject),
        groupId: group.id,
      })
      if (!isGroupColorTransparent(group.color)) {
        resultGeom.deleteAttribute("color")
      }
      resultGeom.computeBoundingBox()
      const bounds = resultGeom.boundingBox
      if (!bounds || bounds.isEmpty() || !Number.isFinite(bounds.min.x)) {
        throw new Error("Unify produced empty geometry.")
      }

      const displayColor = unifiedGroupDisplayColor(objects, group, solids)
      const displayOpacity = group.opacity ?? solids[0].opacity ?? 1
      const displayMaterialType = group.materialType ?? solids[0]?.materialType
      const displayBaseDim = baseDimCmFromGeometry(resultGeom)
      const makeUnifiedForGroup = (targetGroup: SceneObject, id: string): SceneObject => ({
        id,
        name: targetGroup.name,
        color: displayColor,
        opacity: displayOpacity,
        materialType: displayMaterialType,
        isHole: targetGroup.isHole,
        type: "mesh",
        parentId: targetGroup.parentId ?? null,
        partCount,
        visible: targetGroup.visible,
        isGhostContext: targetGroup.isGhostContext,
        instanceGroupId: targetGroup.instanceGroupId,
        geometry: resultGeom,
        baseDim: { ...displayBaseDim },
        scale: { ...targetGroup.scale },
        pos: { ...targetGroup.pos },
        rot: { ...targetGroup.rot },
      })

      const unifiedId = uid("unify")
      const unified = makeUnifiedForGroup(group, unifiedId)
      const siblingGroups = group.instanceGroupId
        ? objects.filter(
            (o) =>
              o.isAssembly &&
              o.instanceGroupId === group.instanceGroupId &&
              o.id !== group.id
          )
        : []
      const removedIds = new Set([
        group.id,
        ...descendants.map((object) => object.id),
        ...siblingGroups.flatMap((sib) => [
          sib.id,
          ...descendantsOf(objects, sib.id).map((d) => d.id),
        ]),
      ])
      const replacementByGroupId = new Map<string, SceneObject>([[group.id, unified]])
      for (const sib of siblingGroups) {
        replacementByGroupId.set(sib.id, makeUnifiedForGroup(sib, uid("unify")))
      }

      commitObjects((prev) => {
        if (!prev.some((o) => o.id === group.id)) return prev
        return prev.flatMap((o) => {
          const replacement = replacementByGroupId.get(o.id)
          if (replacement) return [replacement]
          if (removedIds.has(o.id)) return []
          return [o]
        })
      })
      const groupWorld = worldMatrixOf(objects, group)
      const groupWorldInv = groupWorld.clone().invert()
      const remapEndpoint = (
        objId: string | undefined,
        localPt: [number, number, number] | undefined,
        worldFallback: [number, number, number]
      ): {
        objectId: string | undefined
        localPoint: [number, number, number] | undefined
        point: [number, number, number]
      } => {
        if (!objId || !removedIds.has(objId)) {
          return { objectId: objId, localPoint: localPt, point: worldFallback }
        }
        if (objId === group.id) {
          if (!localPt) {
            return { objectId: unified.id, localPoint: undefined, point: worldFallback }
          }
          const worldPt = new THREE.Vector3(localPt[0], localPt[1], localPt[2]).applyMatrix4(
            groupWorld
          )
          return {
            objectId: unified.id,
            localPoint: localPt,
            point: [worldPt.x, worldPt.y, worldPt.z],
          }
        }
        if (!localPt) {
          return { objectId: unified.id, localPoint: undefined, point: worldFallback }
        }
        const srcObj = objects.find((o) => o.id === objId)
        if (!srcObj) {
          return { objectId: unified.id, localPoint: localPt, point: worldFallback }
        }
        const worldPt = new THREE.Vector3(localPt[0], localPt[1], localPt[2]).applyMatrix4(
          worldMatrixOf(objects, srcObj)
        )
        const nextLocal = worldPt.clone().applyMatrix4(groupWorldInv)
        return {
          objectId: unified.id,
          localPoint: [nextLocal.x, nextLocal.y, nextLocal.z],
          point: [worldPt.x, worldPt.y, worldPt.z],
        }
      }
      setMeasurements((prev) =>
        prev.map((m) => {
          const hitA = Boolean(m.objectIdA && removedIds.has(m.objectIdA))
          const hitB = Boolean(m.objectIdB && removedIds.has(m.objectIdB))
          if (!hitA && !hitB) return m
          const nextA = remapEndpoint(m.objectIdA, m.localPointA, m.pointA)
          const nextB = remapEndpoint(m.objectIdB, m.localPointB, m.pointB)
          return {
            ...m,
            pointA: nextA.point,
            objectIdA: nextA.objectId,
            localPointA: nextA.localPoint,
            pointB: nextB.point,
            objectIdB: nextB.objectId,
            localPointB: nextB.localPoint,
          }
        })
      )
      setSelectedIds([unified.id])
    } catch (error) {
      if (!(error instanceof Error && error.name === "AbortError")) {
        console.error(error)
        alert(
          `Unify failed Ă˘â‚¬â€ť ${error instanceof Error ? error.message : "ensure the solid and hole meshes are valid."}`
        )
      }
    } finally {
      setLoadingText("")
    }
  }

  const handleUnifySelected = () => {
    if (selectedObj) void handleUnifyGroup(selectedObj.id)
  }

  const handleMirrorAxis = async (
    axis: "x" | "y" | "z",
    space: "local" | "global" = "local"
  ) => {
    if (!selectedIds.length) return
    const snapshot = objectsRef.current
    const targetIds = [...selectedIds]
    const targets = snapshot.filter((o) => targetIds.includes(o.id))
    if (!(await confirmBakeModifiersIfNeeded(targets))) return
    setLoadingText("Mirroring...")
    await new Promise((r) => setTimeout(r, 20))
    try {
      if (space === "global") {
        const axisIdx = axis === "x" ? 0 : axis === "y" ? 1 : 2
        const nextObjects = snapshot.map((orig) => {
          if (!targetIds.includes(orig.id) || orig.isAssembly || !orig.geometry?.attributes.position?.count) return orig
          const g = orig.geometry.clone()
          const rotQuat = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              THREE.MathUtils.degToRad(orig.rot.x),
              THREE.MathUtils.degToRad(orig.rot.y),
              THREE.MathUtils.degToRad(orig.rot.z),
              "ZYX"
            )
          )
          const mat = new THREE.Matrix4().compose(
            new THREE.Vector3(
              axis === "x" ? orig.pos.x * 10 : 0,
              axis === "y" ? orig.pos.y * 10 : 0,
              axis === "z" ? orig.pos.z * 10 : 0
            ),
            rotQuat,
            new THREE.Vector3(orig.scale.sx, orig.scale.sy, orig.scale.sz)
          )
          g.applyMatrix4(mat)
          const gNonIdx = g.index ? g.toNonIndexed() : g.clone()
          g.dispose()
          if (!gNonIdx.getAttribute("normal")) gNonIdx.computeVertexNormals()
          const posAttr = gNonIdx.getAttribute("position") as THREE.BufferAttribute
          const normAttr = gNonIdx.getAttribute("normal") as THREE.BufferAttribute
          for (let i = 0; i < posAttr.count; i++) {
            posAttr.setComponent(i, axisIdx, -posAttr.getComponent(i, axisIdx))
            normAttr.setComponent(i, axisIdx, -normAttr.getComponent(i, axisIdx))
          }
          for (let i = 0; i + 2 < posAttr.count; i += 3) {
            const x1 = posAttr.getX(i + 1), y1 = posAttr.getY(i + 1), z1 = posAttr.getZ(i + 1)
            const x2 = posAttr.getX(i + 2), y2 = posAttr.getY(i + 2), z2 = posAttr.getZ(i + 2)
            posAttr.setXYZ(i + 1, x2, y2, z2)
            posAttr.setXYZ(i + 2, x1, y1, z1)
            const nx1 = normAttr.getX(i + 1), ny1 = normAttr.getY(i + 1), nz1 = normAttr.getZ(i + 1)
            const nx2 = normAttr.getX(i + 2), ny2 = normAttr.getY(i + 2), nz2 = normAttr.getZ(i + 2)
            normAttr.setXYZ(i + 1, nx2, ny2, nz2)
            normAttr.setXYZ(i + 2, nx1, ny1, nz1)
          }
          posAttr.needsUpdate = true
          normAttr.needsUpdate = true
          gNonIdx.computeBoundingBox()
          const bb = gNonIdx.boundingBox
          const center = new THREE.Vector3()
          const size = new THREE.Vector3()
          if (bb && !bb.isEmpty()) {
            bb.getCenter(center)
            bb.getSize(size)
            // Recenter geometry on the flipped axis so pos[axis] reflects cleanly
            gNonIdx.translate(
              axis === "x" ? -center.x : 0,
              axis === "y" ? -center.y : 0,
              axis === "z" ? -center.z : 0
            )
          }
          return {
            ...applyBakedMeshResult(orig, gNonIdx, orig.partCount ?? 1),
            pos: { ...orig.pos, [axis]: center[axis] / 10 },
            rot: { x: 0, y: 0, z: 0 },
            scale: { sx: 1, sy: 1, sz: 1 },
          }
        })
        commitObjects(() => nextObjects)
        return
      }
      const mirrored = await mirrorSceneObjectsAsync(
        snapshot,
        targetIds,
        axis,
        async (geometry, ax, recenter) => {
          const res = await runCsgTask({
            type: "mirror",
            geometry: packGeometry(geometry),
            axis: ax,
            recenter,
          })
          return res.geometry
        }
      )
      commitObjects(() => mirrored)
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        alert(err instanceof Error ? err.message : "Mirror failed.")
      }
    } finally {
      setLoadingText("")
    }
  }

  const handleSymmetrizeAxis = async (
    axis: "x" | "y" | "z",
    space: "local" | "global" = "local"
  ) => {
    if (!selectedIds.length) return
    const snapshot = objectsRef.current
    const targetIds = [...selectedIds]
    const targets = snapshot.filter((o) => targetIds.includes(o.id))
    if (!(await confirmBakeModifiersIfNeeded(targets))) return
    setLoadingText("Symmetrizing...")
    await new Promise((r) => setTimeout(r, 20))
    try {
      if (space === "global") {
        let changed = false
        const nextObjects: SceneObject[] = []
        for (const orig of snapshot) {
          if (!targetIds.includes(orig.id) || orig.isAssembly || !orig.geometry?.attributes.position?.count) {
            nextObjects.push(orig)
            continue
          }
          const a = orig.geometry.clone()
          const rotQuat = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              THREE.MathUtils.degToRad(orig.rot.x),
              THREE.MathUtils.degToRad(orig.rot.y),
              THREE.MathUtils.degToRad(orig.rot.z),
              "ZYX"
            )
          )
          const mat = new THREE.Matrix4().compose(
            new THREE.Vector3(
              axis === "x" ? orig.pos.x * 10 : 0,
              axis === "y" ? orig.pos.y * 10 : 0,
              axis === "z" ? orig.pos.z * 10 : 0
            ),
            rotQuat,
            new THREE.Vector3(orig.scale.sx, orig.scale.sy, orig.scale.sz)
          )
          a.applyMatrix4(mat)
          const aNonIdx = a.index ? a.toNonIndexed() : a.clone()
          a.dispose()
          if (!aNonIdx.getAttribute("normal")) aNonIdx.computeVertexNormals()

          let aHalf = aNonIdx
          aHalf.computeBoundingBox()
          const bb = aHalf.boundingBox
          if (bb && !bb.isEmpty() && bb.min[axis] < -1e-4 && bb.max[axis] > 1e-4) {
            const size = new THREE.Vector3()
            bb.getSize(size)
            const center = new THREE.Vector3()
            bb.getCenter(center)
            const margin = Math.max(size.x, size.y, size.z, 1) * 0.5 + 10
            const keepNegative = false
            const span = (keepNegative ? bb.max[axis] : -bb.min[axis]) + margin
            const boxW = axis === "x" ? span : size.x + margin * 2
            const boxH = axis === "y" ? span : size.y + margin * 2
            const boxD = axis === "z" ? span : size.z + margin * 2
            const cutBox = new THREE.BoxGeometry(boxW, boxH, boxD)
            cutBox.translate(
              axis === "x" ? (keepNegative ? span / 2 : -span / 2) : center.x,
              axis === "y" ? (keepNegative ? span / 2 : -span / 2) : center.y,
              axis === "z" ? (keepNegative ? span / 2 : -span / 2) : center.z
            )
            try {
              const cutRes = await runCsgTask({
                type: "update",
                solids: [{ geometry: packGeometry(aHalf), color: orig.color }],
                holes: [{ geometry: packGeometry(cutBox) }],
              })
              const nextHalf = cutRes.geometry.index
                ? cutRes.geometry.toNonIndexed()
                : cutRes.geometry
              if (cutRes.geometry.index) cutRes.geometry.dispose()
              if (!nextHalf.getAttribute("normal")) nextHalf.computeVertexNormals()
              aHalf.dispose()
              aHalf = nextHalf
            } finally {
              cutBox.dispose()
            }
          }

          const bNonIdx = aHalf.clone()
          const posAttr = bNonIdx.getAttribute("position") as THREE.BufferAttribute
          const normAttr = bNonIdx.getAttribute("normal") as THREE.BufferAttribute
          const axisIdx = axis === "x" ? 0 : axis === "y" ? 1 : 2
          for (let i = 0; i < posAttr.count; i++) {
            posAttr.setComponent(i, axisIdx, -posAttr.getComponent(i, axisIdx))
            normAttr.setComponent(i, axisIdx, -normAttr.getComponent(i, axisIdx))
          }
          // Reverse triangle winding so mirrored faces point outward
          for (let i = 0; i + 2 < posAttr.count; i += 3) {
            const x1 = posAttr.getX(i + 1), y1 = posAttr.getY(i + 1), z1 = posAttr.getZ(i + 1)
            const x2 = posAttr.getX(i + 2), y2 = posAttr.getY(i + 2), z2 = posAttr.getZ(i + 2)
            posAttr.setXYZ(i + 1, x2, y2, z2)
            posAttr.setXYZ(i + 2, x1, y1, z1)
            const nx1 = normAttr.getX(i + 1), ny1 = normAttr.getY(i + 1), nz1 = normAttr.getZ(i + 1)
            const nx2 = normAttr.getX(i + 2), ny2 = normAttr.getY(i + 2), nz2 = normAttr.getZ(i + 2)
            normAttr.setXYZ(i + 1, nx2, ny2, nz2)
            normAttr.setXYZ(i + 2, nx1, ny1, nz1)
          }
          posAttr.needsUpdate = true
          normAttr.needsUpdate = true

          let unified: THREE.BufferGeometry | null = null
          try {
            const res = await runCsgTask({
              type: "update",
              solids: [
                { geometry: packGeometry(aHalf), color: orig.color },
                { geometry: packGeometry(bNonIdx), color: orig.color },
              ],
              holes: [],
            })
            unified = res.geometry
          } catch {
            unified = mergeGeometries([aHalf, bNonIdx], false)
          }
          aHalf.dispose()
          bNonIdx.dispose()
          if (!unified) {
            nextObjects.push(orig)
            continue
          }
          unified.computeBoundingBox()
          const mergedSize = new THREE.Vector3()
          unified.boundingBox?.getSize(mergedSize)
          changed = true
          nextObjects.push({
            ...applyBakedMeshResult(orig, unified, orig.partCount ?? 1),
            pos: { ...orig.pos, [axis]: 0 },
            rot: { x: 0, y: 0, z: 0 },
            scale: { sx: 1, sy: 1, sz: 1 },
          })
        }
        if (changed) {
          commitObjects(() => nextObjects)
        }
        return
      }
      const nextObjects = await symmetrizeSceneObjectsAsync(
        snapshot,
        targetIds,
        axis,
        async (geometry, ax) => {
          const res = await runCsgTask({
            type: "symmetrize",
            geometry: packGeometry(geometry),
            axis: ax,
          })
          return res.geometry
        }
      )
      commitObjects(() => nextObjects)
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        alert(err instanceof Error ? err.message : "Symmetrize failed.")
      }
    } finally {
      setLoadingText("")
    }
  }

  const positionInCurrentFolder = (position: {
    x: number
    y: number
    z: number
  }) => {
    const parentId = editingGroupState ? null : currentFolderId
    if (!parentId) return position
    const localPosition = new THREE.Vector3(
      position.x * 10,
      position.y * 10,
      position.z * 10
    ).applyMatrix4(parentWorldMatrix(objects, parentId).invert())
    return {
      x: localPosition.x / 10,
      y: localPosition.y / 10,
      z: localPosition.z / 10,
    }
  }

  const handleAddPrimitive = (
    kind: PrimitiveKind,
    label: string,
    position = getPlacementPosition(),
    isHole = false
  ) => {
    recordDiagnosticEvent("add_primitive", `${kind}${isHole ? " (hole)" : ""}`)
    trackToolUsed(isHole ? "primitive_hole" : "primitive")
    if (kind === "roundedBox") {
      setAddMenuOpen(false)
      setRoundedBoxModalOpen(true)
      return
    }
    const isLargePlate = Math.max(gridSizeCm, gridDepthCm) > 50
    const primScale = isLargePlate ? 10 : 1
    if (kind === "text") {
      setAddMenuOpen(false)
      const textData = {
        ...DEFAULT_TEXT_SHAPE_DATA,
        sizeMm: DEFAULT_TEXT_SHAPE_DATA.sizeMm * primScale,
        heightMm: DEFAULT_TEXT_SHAPE_DATA.heightMm * primScale,
      }
      const geometry = createTextShapeGeometry(textData)
      const item = addSceneObject(
        geometry,
        label,
        defaultModelHex,
        positionInCurrentFolder(position),
        kind,
        undefined,
        textData,
        isHole
      )
      setInspectorCollapsed(false)
      setEditingTextId(item.id)
      return
    }
    const geometry = createPrimitiveGeometry(kind)
    if (primScale !== 1) {
      geometry.scale(primScale, primScale, primScale)
      geometry.computeBoundingBox()
      geometry.computeBoundingSphere()
    }
    addSceneObject(
      geometry,
      label,
      defaultModelHex,
      positionInCurrentFolder(position),
      kind,
      undefined,
      undefined,
      isHole
    )
    setAddMenuOpen(false)
  }

  const handleAddVector = (position = getPlacementPosition()) => {
    setAddMenuOpen(false)
    setPlacementPreview({
      kind: "vector",
      position: positionInCurrentFolder(position),
    })
    setEditingVectorId("__new_vector_draft__")
    setVectorDraftPoints([])
    setVectorDraftClosed(false)
    setVectorDraftStyle("fill")
    setVectorDraftBorderWidth(2)
    setVectorDraftBorderAlignment("center")
    setVectorPreviousIsOrtho(isOrtho)
    setToolMode("pen")
    setSelectedIds([])
    setIsOrtho(true)
    sceneRef.current?.setOrthoMode(true)
    sceneRef.current?.setViewPreset(0, -0.001, 1)
  }

  const confirmAddRoundedBox = () => {
    const label = bevelMode === "chamfer" ? "Chamfer Box" : "Fillet Box"
    const dimMm = {
      x: Math.max(1, (parseFloat(rbDimCm.x) || 2) * 10),
      y: Math.max(1, (parseFloat(rbDimCm.y) || 2) * 10),
      z: Math.max(1, (parseFloat(rbDimCm.z) || 2) * 10),
    }
    addSceneObject(
      createPrimitiveGeometry("roundedBox", {
        dimMm,
        sizeMm: bevelRadiusMm,
        mode: bevelMode,
      }),
      label,
      defaultModelHex,
      positionInCurrentFolder(getPlacementPosition())
    )
    setRoundedBoxModalOpen(false)
  }

  const handleSaveProjectFile = () => {
    recordDiagnosticEvent("save_project", `${objects.length} objects`)
    trackProjectSave()
    saveProjectToFile({
      objects,
      gridSizeCm,
      gridDepthCm,
      gridStepCm,
      plateName,
      printerLabel: platePrinterLabel,
      plateAxes,
      measurements,
    })
    setSavedBadge(true)
    setTimeout(() => setSavedBadge(false), 1600)
  }

  const clearProject = React.useCallback(() => {
    disposeFutureStack(historyRef.current.past)
    disposeFutureStack(historyRef.current.future)
    historyRef.current = { past: [], future: [] }
    for (const obj of clipboardRef.current) {
      releaseSceneObjectGeometrySlots(obj)
    }
    clearClipboardCsg()
    objectsRef.current = []
    selectedIdsRef.current = []
    editingGroupStateRef.current = null
    syncLiveGeometries([], null)
    setObjects([])
    setSceneStructureRevision((revision) => revision + 1)
    setSelectedIds([])
    clipboardRef.current = []
    setHasClipboard(false)
    setEditingGroupState(null)
    setColorPopoverId(null)
    setContextMenu(null)
    setLayOnFaceMode(false)
    setRenamingId(null)
    setMeasurements([])
    syncHistFlags()
    setPlateName("Plate")
    void saveIncrementalAutosaveToIdb(
      [],
      gridSizeCm,
      gridStepCm,
      "Plate",
      plateAxes,
      [],
      gridDepthCm,
      platePrinterLabel
    )
  }, [gridSizeCm, gridDepthCm, gridStepCm, platePrinterLabel, plateAxes, syncHistFlags])

  const requestNewProject = React.useCallback(() => {
    const hasWork =
      objectsRef.current.some((o) => !o.isGhostContext) ||
      historyRef.current.past.length > 0 ||
      historyRef.current.future.length > 0
    if (!hasWork) {
      clearProject()
      return
    }
    setConfirmDialog({
      title: t("menu.newProject"),
      message: t("app.confirm.newProjMsg"),
      confirmLabel: t("menu.newProject"),
      onConfirm: () => {
        clearProject()
        setConfirmDialog(null)
      },
    })
  }, [clearProject])

  const getPlacementPosition = () => {
    const roots = selectionRoots(objects, selectedIds).filter(
      (object) => !object.isGhostContext
    )
    if (!roots.length) return { x: 0, y: 0, z: 0 }

    const position =
      selectedIds.length > 1
        ? selectionBBoxCenterInParent(
            objects,
            roots.map((object) => object.id),
            null
          )
        : new THREE.Vector3()
            .setFromMatrixPosition(worldMatrixOf(objects, roots[0]))

    return { x: position.x / 10, y: position.y / 10, z: position.z / 10 }
  }

  const triggerFileInput = () => fileInputRef.current?.click()
  const triggerReplaceModelInput = (targetId: string) => {
    replaceTargetIdRef.current = targetId
    replaceFileInputRef.current?.click()
  }

  const parseMeshBufferToGeometry = async (
    buf: ArrayBuffer,
    fileName: string,
    ext: string,
    signal: AbortSignal
  ): Promise<THREE.BufferGeometry> => {
    if (ext === "step" || ext === "stp") {
      const { parseStepToGeometry } = await import("./utils/fileLoaders")
      return parseStepToGeometry(buf)
    }
    if (ext === "3mf") {
      const { parse3mfToGeometry } = await import("./utils/fileLoaders")
      return parse3mfToGeometry(buf, {
        signal,
        onProgress: (pct, msg) => {
          setLoadingProgress(pct)
          if (msg) setLoadingText(`${msg} (${fileName})`)
        },
      })
    }
    if (ext === "obj") {
      const { parseObjToGeometry } = await import("./utils/objFormat")
      return parseObjToGeometry(new TextDecoder().decode(buf), fileName)
    }
    if (ext === "glb" || ext === "gltf") {
      const { parseGlbToGeometry } = await import("./utils/glbFormat")
      return parseGlbToGeometry(buf, fileName)
    }
    const { STLLoader } = await import("three/examples/jsm/loaders/STLLoader.js")
    return compactIndexedGeometry(new STLLoader().parse(buf), true)
  }

  const handleReplaceModelFile = async (file: File) => {
    const targetId = replaceTargetIdRef.current
    replaceTargetIdRef.current = null
    if (!targetId) return

    const ext = file.name.split(".").pop()?.toLowerCase() || ""
    if (!["stl", "3mf", "obj", "glb", "gltf", "step", "stp"].includes(ext)) {
      alert(t("app.err.unsupportedFormat", { name: file.name }))
      return
    }

    setLoadingText(t("app.loading.file", { name: file.name }))
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => setTimeout(resolve, 0))
    )

    const abortController = new AbortController()
    activeImportAbortRef.current = abortController
    setCanCancelImportTask(true)
    setLoadingProgress(null)
    try {
      const buf = await file.arrayBuffer()
      if (abortController.signal.aborted) return
      const geom = await parseMeshBufferToGeometry(
        buf,
        file.name,
        ext,
        abortController.signal
      )
      if (abortController.signal.aborted) return
      if ((geom.getAttribute("position")?.count ?? 0) > 0) {
        normalizeBottomCenter(geom)
      }
      geom.computeBoundingBox()
      patchObject(targetId, (o) => ({
        ...o,
        geometry: geom,
        baseDim: baseDimCmFromGeometry(geom),
        partCount: connectedComponentCount(geom),
        primitiveKind: undefined,
        vectorData: undefined,
        textData: undefined,
        pipeDimensions: undefined,
        torusDimensions: undefined,
        prismWalls: undefined,
        edgeTreatment: undefined,
        edgeSizeMm: undefined,
        boxEdgeTreatment: undefined,
        boxEdgeSizeMm: undefined,
        cylinderEdgeTreatment: undefined,
        cylinderEdgeSizeMm: undefined,
      }))
    } catch (e: any) {
      if (e?.name !== "AbortError") {
        alert(e?.message || t("app.err.loadFile", { name: file.name }))
      }
    } finally {
      if (activeImportAbortRef.current === abortController) {
        activeImportAbortRef.current = null
      }
      setCanCancelImportTask(false)
      setLoadingProgress(null)
      setLoadingText("")
    }
  }

  const handleFiles = async (
    fileList: FileList | File[],
    importPosition = getPlacementPosition()
  ) => {
    for (const file of Array.from(fileList || [])) {
      const ext = file.name.split(".").pop()?.toLowerCase() || ""
      recordDiagnosticEvent(
        "import_file",
        `${ext || "unknown"} (${Math.max(1, Math.round(file.size / 1024))} KB)`
      )
      if (
        ![
          "stl",
          "3mf",
          "obj",
          "glb",
          "gltf",
          "step",
          "stp",
          "svg",
          "png",
          "jpg",
          "jpeg",
          "webp",
          "aho",
          "ah3d",
          "adiv",
          "adivi",
          "json",
        ].includes(ext)
      ) {
        alert(t("app.err.unsupportedFormat", { name: file.name }))
        continue
      }
      const importFormat =
        ext === "stl"
          ? "stl"
          : ext === "3mf"
            ? "3mf"
            : ext === "obj"
              ? "obj"
              : ext === "glb" || ext === "gltf"
                ? "glb"
                : ext === "step" || ext === "stp"
                  ? "step"
                  : ext === "svg"
                    ? "svg"
                    : ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "webp"
                      ? "image"
                      : "aho"
      trackImport(importFormat, file.size)
      const isMeshImport = ["stl", "3mf", "obj", "glb", "gltf", "step", "stp"].includes(ext)
      const isProjectImport =
        ext === "ah3d" ||
        ext === "aho" ||
        ext === "adiv" ||
        ext === "adivi" ||
        ext === "json"
      if (isMeshImport || isProjectImport) {
        setLoadingText(t("app.loading.file", { name: file.name }))
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => setTimeout(resolve, 0))
        )
      }

      if (isProjectImport) {
        const abortController = new AbortController()
        activeImportAbortRef.current = abortController
        setCanCancelImportTask(true)
        setLoadingProgress(null)
        try {
          if (abortController.signal.aborted) continue
          const buf = await file.arrayBuffer()
          if (abortController.signal.aborted) continue
          const restored = deserializeProjectPayload(
            JSON.parse(new TextDecoder().decode(buf))
          )
          if (abortController.signal.aborted) continue
          setEditingGroupState(null)
          setCurrentFolderId(null)
          setGridSizeCm(restored.gridSizeCm)
          setGridDepthCm(restored.gridDepthCm)
          setGridStepCm(restored.gridStepCm)
          setPlateAxes(restored.plateAxes)
          setPlateSizeText(String(restored.gridSizeCm))
          setPlateDepthText(String(restored.gridDepthCm))
          setPlateStepText(String(restored.gridStepCm))
          setPlatePrinterLabel(restored.printerLabel)
          setPlatePrinterLabelDraft(restored.printerLabel)
          setPlateName(restored.plateName)
          setMeasurements(restored.measurements)
          commitObjects(() => restored.objects)
          setSelectedIds(restored.objects[0] ? [restored.objects[0].id] : [])
        } catch (e: any) {
          if (e?.name !== "AbortError") {
            alert(e?.message || t("app.err.loadProject"))
          }
        } finally {
          if (activeImportAbortRef.current === abortController) {
            activeImportAbortRef.current = null
          }
          setCanCancelImportTask(false)
          setLoadingProgress(null)
          setLoadingText("")
        }
        continue
      }

      let buf: ArrayBuffer
      try {
        buf = await file.arrayBuffer()
      } catch (e: any) {
        if (isMeshImport) setLoadingText("")
        alert(e?.message || t("app.err.loadFile", { name: file.name }))
        continue
      }

      if (ext === "png" || ext === "jpg" || ext === "jpeg" || ext === "webp") {
        try {
          const { loadImageFromBuffer } = await import("./three/imageTo3d")
          const image = await loadImageFromBuffer(buf, file.type || `image/${ext === "jpg" ? "jpeg" : ext}`)
          setImageModal({ fileName: file.name, image })
        } catch (e: any) {
          alert(e?.message || t("app.err.loadImage"))
        }
        continue
      }

      if (ext === "svg") {
        try {
          const { analyzeSvg } = await import("./utils/fileLoaders")
          const an = analyzeSvg(new TextDecoder().decode(buf), file.name)
          const asp = an.spanY / an.spanX
          setSvgModal({
            an,
            dimX: fmt(asp <= 1 ? svgLongCm : svgLongCm / asp),
            dimY: fmt(asp <= 1 ? svgLongCm * asp : svgLongCm),
            dimZ: fmt(svgHeightCm),
            lockXY: true,
            splitByColor: true,
            layers: an.layers,
          })
        } catch (e: any) {
          alert(e?.message || t("app.err.parseSvg"))
        }
        continue
      }

      const abortController = new AbortController()
      activeImportAbortRef.current = abortController
      setCanCancelImportTask(true)
      setLoadingProgress(null)
      try {
        if (abortController.signal.aborted) continue
        if (ext === "3mf" || ext === "obj" || ext === "glb" || ext === "gltf") {
          let partsResult: {
            parts: import("./utils/threemfFormat").ImportedMeshPart[]
            rootName?: string
          }
          if (ext === "3mf") {
            const { parse3mfToParts } = await import("./utils/fileLoaders")
            partsResult = await parse3mfToParts(buf, {
              signal: abortController.signal,
              onProgress: (pct, msg) => {
                setLoadingProgress(pct)
                if (msg) setLoadingText(`${msg} (${file.name})`)
              },
            })
          } else if (ext === "obj") {
            const { parseObjToParts } = await import("./utils/objFormat")
            partsResult = {
              parts: parseObjToParts(
                new TextDecoder().decode(buf),
                file.name.replace(/\.[^/.]+$/, ""),
                defaultModelHex
              ),
            }
          } else {
            const { parseGlbToParts } = await import("./utils/glbFormat")
            partsResult = {
              parts: await parseGlbToParts(
                buf,
                file.name.replace(/\.[^/.]+$/, ""),
                defaultModelHex
              ),
            }
          }
          if (abortController.signal.aborted) {
            for (const p of partsResult.parts) p.geometry.dispose()
            continue
          }
          const { buildSceneObjectsFromImportedParts } = await import(
            "./utils/importPartsHelper"
          )
          const { objectsToAdd, selectIds } = buildSceneObjectsFromImportedParts({
            parts: partsResult.parts,
            fileName: file.name,
            rootName: partsResult.rootName,
            defaultColor: defaultModelHex,
            placementPos: positionInCurrentFolder(importPosition),
            parentId: editingGroupState ? null : currentFolderId,
            isEditingGroup: Boolean(editingGroupState),
            currentDepth: editingGroupState ? 0 : groupDepth(objects, currentFolderId),
            uid,
          })
          commitObjects((prev) => [...prev, ...objectsToAdd])
          setSelectedIds(selectIds)
          continue
        }
        const geom = await parseMeshBufferToGeometry(
          buf,
          file.name,
          ext,
          abortController.signal
        )
        if (abortController.signal.aborted) continue
        addSceneObject(
          geom,
          file.name,
          defaultModelHex,
          positionInCurrentFolder(importPosition)
        )
      } catch (e: any) {
        if (e?.name !== "AbortError") {
          alert(e?.message || t("app.err.loadFile", { name: file.name }))
        }
      } finally {
        if (activeImportAbortRef.current === abortController) {
          activeImportAbortRef.current = null
        }
        setCanCancelImportTask(false)
        setLoadingProgress(null)
        setLoadingText("")
      }
    }
  }

  const confirmSvgImport = async () => {
    if (!svgModal) return
    const active = svgModal.layers.filter((l) => l.included)
    if (!active.length) return
    const b = svgModal.an.getBounds(active)
    const sx =
      Math.max(2, (parseFloat(svgModal.dimX) || svgLongCm) * 10) /
      Math.max(1e-3, b.maxX - b.minX)
    const sy =
      Math.max(2, (parseFloat(svgModal.dimY) || svgLongCm) * 10) /
      Math.max(1e-3, b.maxY - b.minY)
    const zMm = Math.max(0.5, (parseFloat(svgModal.dimZ) || svgHeightCm) * 10)
    const cleanSvgTitle = svgModal.an.fileName.replace(/\.svg$/i, "")
    const position = positionInCurrentFolder(getPlacementPosition())
    const { buildGeometryFromContourGroups } = await import("./utils/fileLoaders")

    if (!svgModal.splitByColor || active.length === 1) {
      addSceneObject(
        buildGeometryFromContourGroups(
          active.flatMap((l) => l.contourGroups),
          b.minX,
          b.minY,
          sx,
          sy,
          zMm
        ),
        cleanSvgTitle,
        active[0]?.color || defaultModelHex,
        position
      )
    } else {
      const children = active.map((l) => ({
        name: `${cleanSvgTitle} (${l.color})`,
        color: l.color,
        opacity: 1,
        isHole: false,
        visible: true,
        geometry: buildGeometryFromContourGroups(
          l.contourGroups,
          b.minX,
          b.minY,
          sx,
          sy,
          zMm
        ),
      }))
      setLoadingText("Grouping SVG layers...")
      await new Promise((resolve) => setTimeout(resolve, 20))
      try {
        const { geometry: resultGeom, partCount } = await runCsgTask({
          type: "update",
          solids: children.map((child) => ({
            geometry: packGeometry(child.geometry),
            color: child.color,
          })),
          holes: [],
        })
        if (!isGroupColorTransparent(active[0]?.color || defaultModelHex)) {
        resultGeom.deleteAttribute("color")
      }
      resultGeom.computeBoundingBox()
        const bb = resultGeom.boundingBox!
        const cx = (bb.min.x + bb.max.x) / 2
        const cy = (bb.min.y + bb.max.y) / 2
        const minZ = bb.min.z
        resultGeom.translate(-cx, -cy, -minZ)
        if (!isGroupColorTransparent(active[0]?.color || defaultModelHex)) {
        resultGeom.deleteAttribute("color")
      }
      resultGeom.computeBoundingBox()
        const b2 = resultGeom.boundingBox!

        const svgGroupObj: SceneObject = {
          id: uid("svg"),
          name: cleanSvgTitle,
          color: active[0]?.color || defaultModelHex,
          opacity: 1,
          isHole: false,
          isGroupMember: Boolean(editingGroupState),
          partCount,
          groupChildren: children,
          groupOriginWorld: { cx, cy, minZ },
          visible: true,
          geometry: resultGeom,
          baseDim: {
            x: Math.max(0.01, (b2.max.x - b2.min.x) / 10),
            y: Math.max(0.01, (b2.max.y - b2.min.y) / 10),
            z: Math.max(0.01, (b2.max.z - b2.min.z) / 10),
          },
          scale: { sx: 1, sy: 1, sz: 1 },
          pos: position,
          rot: { x: 0, y: 0, z: 0 },
        }
        commitObjects((prev) => [...prev, svgGroupObj])
        setSelectedIds([svgGroupObj.id])
      } catch (error) {
        if (!(error instanceof Error && error.name === "AbortError")) {
          console.error(error)
          alert(t("app.err.groupSvg"))
        }
        return
      } finally {
        setLoadingText("")
      }
    }
    setSvgModal(null)
  }

  const getExportRoots = (hasSelection: boolean) => {
    if (hasSelection) {
      return selectionRoots(objects, selectedIds).filter(
        (object) => object.visible && !object.isHole && !object.isGhostContext
      )
    }
    return objects.filter((object) => {
      if (!object.visible || object.isHole || object.isGhostContext) return false
      const parent = object.parentId
        ? objects.find((item) => item.id === object.parentId)
        : undefined
      return !parent?.isAssembly
    })
  }

  const prepareExportParts = async (roots: SceneObject[]) => {
    setLoadingText(t("app.loading.export"))
    await new Promise((resolve) => setTimeout(resolve, 20))
    return runCsgExportTask({
      type: "export",
      objects: objects.map(packSceneObject),
      objectIds: roots.map((object) => object.id),
    })
  }

  const handleExportStl = async (hasSel = selectedIds.length > 0) => {
    const roots = getExportRoots(hasSel)
    if (!roots.length) return
    recordDiagnosticEvent("export_stl", `${roots.length} roots${hasSel ? " (selected)" : ""}`)

    try {
      const parts = await prepareExportParts(roots)
      if (!parts.length) throw new Error(t("app.err.noExportGeom"))
      downloadBlob(
        await exportPartsToStlBlob(parts),
        buildExportFilename(roots, hasSel, "stl")
      )
      trackExport("stl", { multi: roots.length > 1 })
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return
      trackAppError("export_fail")
      console.error(error)
      alert(
        error instanceof Error
          ? t("app.err.exportStlMsg", { msg: error.message })
          : t("app.err.exportStl")
      )
    } finally {
      setLoadingText("")
    }
  }

  const handleExport3mf = async (hasSel = selectedIds.length > 0) => {
    const roots = getExportRoots(hasSel)
    if (!roots.length) return
    recordDiagnosticEvent("export_3mf", `${roots.length} roots${hasSel ? " (selected)" : ""}`)
    try {
      const parts = await prepareExportParts(roots)
      if (!parts.length) throw new Error(t("app.err.noExportGeom"))
      downloadBlob(
        await exportPartsTo3mfBlob(parts),
        buildExportFilename(roots, hasSel, "3mf")
      )
      trackExport("3mf", { multi: roots.length > 1 })
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return
      trackAppError("export_fail")
      console.error(error)
      alert(
        error instanceof Error
          ? t("app.err.export3mfMsg", { msg: error.message })
          : t("app.err.export3mf")
      )
    } finally {
      setLoadingText("")
    }
  }

  const handleExportZip = async (hasSel = selectedIds.length > 0) => {
    const roots = getExportRoots(hasSel)
    if (!roots.length) return
    recordDiagnosticEvent("export_zip", `${roots.length} roots${hasSel ? " (selected)" : ""}`)
    try {
      const parts = await prepareExportParts(roots)
      if (!parts.length) throw new Error(t("app.err.noExportGeom"))
      downloadBlob(
        await exportPartsToStlZipBlob(parts),
        buildExportFilename(roots, hasSel, "zip")
      )
      trackExport("stl_zip", { multi: roots.length > 1 })
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return
      trackAppError("export_fail")
      console.error(error)
      alert(
        error instanceof Error
          ? t("app.err.exportZipMsg", { msg: error.message })
          : t("app.err.exportZip")
      )
    } finally {
      setLoadingText("")
    }
  }

  const handleExportObj = async (hasSel = selectedIds.length > 0) => {
    const roots = getExportRoots(hasSel)
    if (!roots.length) return
    recordDiagnosticEvent("export_obj", `${roots.length} roots${hasSel ? " (selected)" : ""}`)
    try {
      const parts = await prepareExportParts(roots)
      if (!parts.length) throw new Error(t("app.err.noExportGeom"))
      downloadBlob(
        await exportPartsToObjBlob(parts),
        buildExportFilename(roots, hasSel, "obj")
      )
      trackExport("obj", { multi: roots.length > 1 })
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return
      trackAppError("export_fail")
      console.error(error)
      alert(
        error instanceof Error
          ? t("app.err.exportObjMsg", { msg: error.message })
          : t("app.err.exportObj")
      )
    } finally {
      setLoadingText("")
    }
  }

  const handleExportGlb = async (hasSel = selectedIds.length > 0) => {
    const roots = getExportRoots(hasSel)
    if (!roots.length) return
    recordDiagnosticEvent("export_glb", `${roots.length} roots${hasSel ? " (selected)" : ""}`)
    try {
      const parts = await prepareExportParts(roots)
      if (!parts.length) throw new Error(t("app.err.noExportGeom"))
      downloadBlob(
        await exportPartsToGlbBlob(parts),
        buildExportFilename(roots, hasSel, "glb")
      )
      trackExport("glb", { multi: roots.length > 1 })
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return
      trackAppError("export_fail")
      console.error(error)
      alert(
        error instanceof Error
          ? t("app.err.exportGlbMsg", { msg: error.message })
          : t("app.err.exportGlb")
      )
    } finally {
      setLoadingText("")
    }
  }

  const buildDrawingPartsTask = React.useCallback(
    (rootIds: string[]) => {
      if (!rootIds.length) {
        return {
          promise: Promise.resolve([]),
          cancel: () => {},
        }
      }
      return createGroupCsgExportTask({
        type: "export",
        objects: objects.map(packSceneObject),
        objectIds: rootIds,
      })
    },
    [objects]
  )

  const handleConfirmExport = (format: ExportFormat, scope: "selected" | "all") => {
    setExportModalOpen(false)
    const hasSel = scope === "selected"
    if (format === "3mf") void handleExport3mf(hasSel)
    else if (format === "zip") void handleExportZip(hasSel)
    else if (format === "obj") void handleExportObj(hasSel)
    else if (format === "glb") void handleExportGlb(hasSel)
    else void handleExportStl(hasSel)
  }

  const executeSnapshot = async () => {
    if (!sceneRef.current?.captureCustomSnapshot) return
    const blob = await sceneRef.current.captureCustomSnapshot({
      includeModel: snapIncludeModel,
      includePlate: snapIncludePlate,
      includeBg: snapIncludeBg,
    })
    setSnapshotModalOpen(false)
    if (!blob) return

    if (snapAction === "file") {
      downloadBlob(
        blob,
        `addhole_snapshot_${new Date()
          .toISOString()
          .slice(0, 19)
          .replace(/[:T]/g, "-")}.png`
      )
      setCopiedShot(true)
      setTimeout(() => setCopiedShot(false), 1600)
    } else if (navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ])
      setCopiedShot(true)
      setTimeout(() => setCopiedShot(false), 1600)
    }
  }

  const applyPlateSettings = () => {
    const s = Math.max(
      5,
      Math.min(1000, Math.round((parseFloat(plateSizeText) || 20) * 10) / 10)
    )
    const d = Math.max(
      5,
      Math.min(1000, Math.round((parseFloat(plateDepthText) || s) * 10) / 10)
    )
    const step = Math.max(
      1,
      Math.min(100, Math.round(parseFloat(plateStepText) || 5))
    )
    const nextLabel = platePrinterLabelDraft.trim()
    setGridSizeCm(s)
    setGridDepthCm(d)
    setGridStepCm(step)
    setPlatePrinterLabel(nextLabel)
    setPlateSizeText(String(s))
    setPlateDepthText(String(d))
    setPlateStepText(String(step))
    setPlatePrinterLabelDraft(nextLabel)
    setPlateSettingsOpen(false)
  }

  const topOffset = 14
  const finishVectorEditing = React.useCallback(() => {
    if (vectorDraftPoints.length < 3 || !editingVectorId) return
    const target = objects.find((object) => object.id === editingVectorId)
    const xs = vectorDraftPoints.map((point) => point.x)
    const ys = vectorDraftPoints.map((point) => point.y)
    if (!target?.vectorData) {
      if (editingVectorId !== "__new_vector_draft__") return
      const vectorData = {
        points: vectorDraftPoints,
        style: vectorDraftStyle,
        borderWidthMm: vectorDraftBorderWidth,
        borderAlignment: vectorDraftBorderAlignment,
        heightMm: 10,
        widthMm: Math.max(1, Math.max(...xs) - Math.min(...xs)),
        height2dMm: Math.max(1, Math.max(...ys) - Math.min(...ys)),
      }
      const geometry = createVectorShapeGeometry(vectorData)
      addSceneObject(
        geometry,
        "Vector Shape",
        defaultModelHex,
        positionInCurrentFolder(getPlacementPosition()),
        undefined,
        vectorData
      )
      setPlacementPreview(null)
      setEditingVectorId(null)
      setVectorDraftPoints([])
      setVectorDraftClosed(false)
      setPlacementPreview(null)
      setToolMode("transform")
      setIsOrtho(vectorPreviousIsOrtho)
      sceneRef.current?.setOrthoMode(vectorPreviousIsOrtho)
      return
    }
    const nextVectorData = {
      ...target.vectorData,
      points: vectorDraftPoints,
      widthMm: Math.max(1, Math.max(...xs) - Math.min(...xs)),
      height2dMm: Math.max(1, Math.max(...ys) - Math.min(...ys)),
    }
    const geometry = createVectorShapeGeometry(nextVectorData)
    geometry.computeBoundingBox()
    const bounds = geometry.boundingBox!
    commitObjects((prev) =>
      prev.map((object) =>
        object.id === editingVectorId
          ? {
              ...object,
              vectorData: nextVectorData,
              geometry,
              baseDim: {
                x: Math.max(0.01, (bounds.max.x - bounds.min.x) / 10),
                y: Math.max(0.01, (bounds.max.y - bounds.min.y) / 10),
                z: Math.max(0.01, (bounds.max.z - bounds.min.z) / 10),
              },
              scale: { sx: 1, sy: 1, sz: 1 },
              partCount: connectedComponentCount(geometry),
            }
          : object
      )
    )
    setEditingVectorId(null)
    setVectorDraftPoints([])
    setVectorDraftClosed(false)
    setToolMode("transform")
    setIsOrtho(vectorPreviousIsOrtho)
    sceneRef.current?.setOrthoMode(vectorPreviousIsOrtho)
  }, [
    vectorDraftPoints,
    editingVectorId,
    objects,
    commitObjects,
    vectorPreviousIsOrtho,
    vectorDraftStyle,
    vectorDraftBorderWidth,
    vectorDraftBorderAlignment,
  ])

  const cancelVectorEditing = React.useCallback(() => {
    const target = objects.find((object) => object.id === editingVectorId)
    setVectorDraftPoints(target?.vectorData?.points.map((point) => ({ ...point })) ?? [])
    setEditingVectorId(null)
    setVectorDraftClosed(false)
    setToolMode("transform")
    setPlacementPreview(null)
    setIsOrtho(vectorPreviousIsOrtho)
    sceneRef.current?.setOrthoMode(vectorPreviousIsOrtho)
  }, [objects, editingVectorId, vectorPreviousIsOrtho])

  React.useEffect(() => {
    if (!editingVectorId || editingVectorId === "__new_vector_draft__") return
    if (vectorDraftPoints.length < 3) return

    patchObject(editingVectorId, (object) => {
      if (!object.vectorData) return object
      const vectorData: SceneObject["vectorData"] = {
        ...object.vectorData,
        points: vectorDraftPoints,
        style: vectorDraftStyle,
        borderWidthMm: vectorDraftBorderWidth,
        borderAlignment: vectorDraftBorderAlignment,
      }
      const geometry = createVectorShapeGeometry(vectorData)
      geometry.computeBoundingBox()
      const bounds = geometry.boundingBox!
      return {
        ...object,
        vectorData,
        geometry,
        baseDim: {
          x: Math.max(0.01, (bounds.max.x - bounds.min.x) / 10),
          y: Math.max(0.01, (bounds.max.y - bounds.min.y) / 10),
          z: Math.max(0.01, (bounds.max.z - bounds.min.z) / 10),
        },
        scale: { sx: 1, sy: 1, sz: 1 },
        partCount: connectedComponentCount(geometry),
      }
    }, false)
  }, [
    editingVectorId,
    vectorDraftPoints,
    vectorDraftStyle,
    vectorDraftBorderWidth,
    vectorDraftBorderAlignment,
    patchObject,
  ])

  const enterVectorEditor = React.useCallback((objectId: string) => {
    const target = objects.find((object) => object.id === objectId)
    if (!target?.vectorData) return

    setEditingVectorId(objectId)
    setVectorPreviousIsOrtho(isOrtho)
    setVectorDraftPoints(
      target.vectorData.points.map((point) => ({ ...point }))
    )
    setVectorDraftClosed(target.vectorData.points.length >= 3)
    setVectorDraftStyle(target.vectorData.style ?? "fill")
    setVectorDraftBorderWidth(target.vectorData.borderWidthMm ?? 2)
    setVectorDraftBorderAlignment(
      target.vectorData.borderAlignment ?? "center"
    )
    setToolMode("pen")
    setSelectedIds([objectId])
    setIsOrtho(true)
    sceneRef.current?.setOrthoMode(true)
  }, [objects, isOrtho])

  const visibleListObjects = React.useMemo(
    () =>
      editingGroupState
        ? objects.filter((o) => !o.isGhostContext)
        : directChildrenInFolder(objects, currentFolderId),
    [objects, currentFolderId, editingGroupState]
  )
  const viewportObjects = React.useMemo(
    () =>
      editingVectorId
        ? objects.map((object) =>
            object.id === editingVectorId
              ? object
              : { ...object, isGhostContext: true }
          )
        : editingGroupState
          ? objects
          : objectsWithFolderGhost(objects, currentFolderId),
    [objects, currentFolderId, editingGroupState, editingVectorId]
  )
  const displayPlateName =
    plateName === "Plate" ? t("plate.defaultName") : plateName
  const handleRenamePlate = React.useCallback(
    (name: string) => {
      if (name === displayPlateName && plateName === "Plate") return
      setPlateName(name)
    },
    [displayPlateName, plateName]
  )
  const breadcrumbs = React.useMemo(
    () =>
      folderBreadcrumbs(objects, currentFolderId).map((crumb) =>
        crumb.id === null ? { ...crumb, name: displayPlateName } : crumb
      ),
    [objects, currentFolderId, displayPlateName]
  )
  const scaleRefLength = lengthUnit === "mm" ? bananaCm * 10 : bananaCm
  const refTooltip = customRefModel
    ? t("app.ref.custom", { name: customRefModel.name })
    : t("app.ref.banana", {
        len: fmt(scaleRefLength),
        unit: lengthUnit,
      })

  const handleResetScale = React.useCallback(() => {
    patchSelected((o) => {
      const home = getTransformHome(o).scale
      return { ...o, scale: { ...home } }
    })
  }, [patchSelected])

  const unbakedTools = React.useMemo(
    () => ({
      deform: objects.some(
        (o) =>
          selectedIds.includes(o.id) &&
          !o.isAssembly &&
          hasActiveDeform(o.deform)
      ),
      bevel:
        objects.some(
          (o) =>
            selectedIds.includes(o.id) &&
            !o.isAssembly &&
            Boolean(
              (o.bevelBaseGeometry && (o.bevelModifiers?.length ?? 0) > 0) ||
                (o.bevelModifiers ?? []).some((e) => e.edges.length > 0)
            )
        ) ||
        (Boolean(bevelObjectId) &&
          bevelEntries.some((e) => e.edges.length > 0)),
      hollow: objects.some(
        (o) =>
          selectedIds.includes(o.id) &&
          !o.isAssembly &&
          Math.abs(o.hollowMm ?? 0) > 1e-6
      ),
      inflate: objects.some(
        (o) =>
          selectedIds.includes(o.id) &&
          !o.isAssembly &&
          Math.abs(o.inflateMm ?? 0) > 1e-6
      ),
      cut: objects.some(
        (o) =>
          selectedIds.includes(o.id) &&
          !o.isAssembly &&
          hasActiveClipSection(o.clipSection)
      ),
    }),
    [objects, selectedIds, bevelObjectId, bevelEntries]
  )

  return (
    <div
      onMouseMove={(event) => {
        if (
          editingVectorId === "__new_vector_draft__" &&
          vectorDraftPoints.length === 0
        ) {
          const position = sceneRef.current?.platePositionAt(
            event.clientX,
            event.clientY
          )
          if (position) {
            setPlacementPreview({
              kind: "vector",
              position: positionInCurrentFolder(position),
            })
          }
        }
      }}
      onClick={() => {
        setColorPopoverId(null)
        setContextMenu(null)
      }}
      onDragOver={(e) => {
        e.preventDefault()
        if (
          Array.from(e.dataTransfer.types).includes(
            "application/x-addhole-primitive"
          )
        ) {
          const position = sceneRef.current?.platePositionAt(
            e.clientX,
            e.clientY
          )
          if (position) {
            setPlacementPreview((preview) =>
              preview ? { ...preview, position } : preview
            )
          }
          return
        }
        if (!isDragOver) setIsDragOver(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || e.relatedTarget === null) {
          setIsDragOver(false)
          setPlacementPreview(null)
        }
      }}
      onDrop={(e) => {
        e.preventDefault()
        setIsDragOver(false)
        const primitiveKind = e.dataTransfer.getData(
          "application/x-addhole-primitive"
        )
        if (primitiveKind) {
          setAddMenuOpen(false)
          setPlacementPreview(null)
          if (!isPrimitiveKind(primitiveKind)) return
          const position = sceneRef.current?.platePositionAt(
            e.clientX,
            e.clientY
          )
          if (position) {
            handleAddPrimitive(
              primitiveKind,
              PRIMITIVE_LABELS[primitiveKind],
              position
            )
          }
          return
        }
        setPlacementPreview(null)
        if (e.dataTransfer?.files?.length) handleFiles(e.dataTransfer.files)
      }}
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100dvh",
        backgroundColor: bgHex,
        fontFamily: "Inter, system-ui, sans-serif",
        color: "#F8FAFC",
        overflow: "hidden",
        userSelect: "none",
        zIndex: 9990,
      }}
    >
      <ViewportCanvas
        sceneRef={sceneRef}
        measureSubMode={measureSubMode}
        measurements={measurements}
        onSaveMeasurement={handleSaveMeasurement}
        onUpdateMeasurementOffset={handleUpdateMeasurementOffset}
        onSyncMeasurementDistances={handleSyncMeasurementDistances}
        onScaleMeasurement={handleScaleMeasurement}
        flashingMeasure={flashingMeasure}
        bgHex={bgHex}
        accentBorder={accentBorder}
        bananaCm={bananaCm}
        gridSizeCm={gridSizeCm}
        gridDepthCm={gridDepthCm}
        gridStepCm={gridStepCm}
        plateAxes={plateAxes}
        plateName={displayPlateName}
        printerLabel={platePrinterLabel}
        onRenamePlate={handleRenamePlate}
        placementPreview={placementPreview}
        alignPreview={alignPreview}
        mirrorPreview={mirrorPreview}
        onAlignSelect={handleAlignSelected}
        onAlignHoverChange={setAlignPreview}
        objects={viewportObjects}
        selectedIds={selectedIds}
        duplicatePulseNonce={duplicatePulseNonce}
        snapEnabled={snapEnabled}
        objectSnapEnabled={objectSnapEnabled}
        snapStepMm={snapStepMm}
        setSelectedIds={setSelectedIds}
        toolMode={toolMode}
        isOrtho={isOrtho}
        isTurntable={isTurntable}
        setIsTurntable={setIsTurntable}
        showGrid={showGrid}
        showScaleRef={showScaleRef}
        showWireframe={showWireframe}
        showQuads={showQuads}
        showOverhangs={showOverhangs}
        overhangAngleDeg={overhangAngleDeg}
        layOnFaceMode={layOnFaceMode}
        setLayOnFaceMode={setLayOnFaceMode}
        marqueeSelectMode={marqueeSelectMode}
        currentFolderId={currentFolderId}
        setCurrentFolderId={setCurrentFolderId}
        navigateFolderBack={navigateFolderBack}
        editingGroupState={editingGroupState}
        enterGroupIsolation={enterGroupIsolation}
        enterVectorEditor={enterVectorEditor}
        enterTextEditor={enterTextEditor}
        editingVectorId={editingVectorId}
        vectorDraftPoints={vectorDraftPoints}
        vectorDraftClosed={vectorDraftClosed}
        onVectorPenPoint={(point, closeRequested) => {
          if (closeRequested) {
            finishVectorEditing()
          } else {
            setVectorDraftPoints((current) => [...current, point])
          }
        }}
        onVectorPointMove={(index, point) => {
          setVectorDraftPoints((current) =>
            current.map((currentPoint, currentIndex) =>
              currentIndex === index ? point : currentPoint
            )
          )
        }}
        onVectorHandleMove={(index, handle, point) => {
          setVectorDraftPoints((current) =>
            current.map((currentPoint, currentIndex) =>
              currentIndex === index
                ? {
                    ...currentPoint,
                    [handle]: {
                      x: point.x,
                      y: point.y,
                      z: point.z,
                    },
                  }
                : currentPoint
            )
          )
        }}
        onVectorCameraRotate={() => {
          setEditingVectorId(null)
          setVectorDraftPoints([])
          setVectorDraftClosed(false)
          setPlacementPreview(null)
          setToolMode("transform")
          setIsOrtho(vectorPreviousIsOrtho)
          sceneRef.current?.setOrthoMode(vectorPreviousIsOrtho)
        }}
        exitGroupIsolation={exitGroupIsolation}
        applyLayOnFace={applyLayOnFace}
        setPlateSettingsOpen={setPlateSettingsOpen}
        onAutoArrangePlate={handleAutoArrangePlate}
        setContextMenu={setContextMenu}
        setMarqueeBox={setMarqueeBox}
        customRefModel={customRefModel}
        commitObjects={commitObjects}
        historyRef={historyRef}
        captureHistoryRef={captureHistoryRef}
        syncHistFlags={syncHistFlags}
        lengthUnit={lengthUnit}
        scaleUnit={scaleUnit}
        sceneStructureRevision={sceneStructureRevision}
        objectsRef={objectsRef}
        onTransformPreview={handleTransformPreview}
        assemblyCsgCacheRef={assemblyCsgCacheRef}
        assemblyCsgVersion={assemblyCsgVersion}
        onRequestAssemblyCsg={requestAssemblyCsg}
        clippingPreview={clippingPreview}
        cutToolMode={cutToolMode}
        arrayParams={arrayParams}
        onArrayParamsChange={setArrayParamsWithHistory}
        cutPlaneState={cutPlaneState}
        cutDeleteHover={cutDeleteHover}
        onCutPlaneChange={setCutPlaneState}
        organicCutState={organicCutState}
        onOrganicCutChange={setOrganicCutState}
        lineCutState={lineCutState}
        onLineCutChange={setLineCutState}
        onOrganicCutSelfIntersectionChange={setOrganicCutSelfIntersection}
        bevelEntries={bevelEntries}
        activeBevelEntryId={activeBevelEntryId}
        bevelSelectionScope={bevelSelectionScope}
        bevelShowLiveRibbon={bevelDragLive || bevelDebouncing || bevelBusy}
        bevelPreviewOnlyEdges={bevelPreviewOnlyEdges}
        onBevelToggleEdges={handleBevelToggleEdges}
        onBevelSelectEdgesForDrag={handleBevelSelectEdgesForDrag}
        onBevelDragSizeLive={handleBevelDragSizeLive}
        onBevelDragSizeCommit={handleBevelSizeDragEnd}
        onBevelUpdateEntry={handleBevelUpdateEntry}
        onBevelStatusChange={setBevelStatus}
        onBevelWarningsChange={setBevelPreviewWarnings}
      />

      {/* RIGHT-CLICK (PPM) CONTEXT MENU */}
      {contextMenu && (
        <ContextMenu
          contextMenu={contextMenu}
          setContextMenu={setContextMenu}
          glass={glass}
          rSm={rSm}
          accentBorder={accentBorder}
          ctxMenuItemStyle={ctxMenuItemStyle}
          editingGroupState={editingGroupState}
          selectedIds={selectedIds}
          selectedObj={selectedObj}
          canGroupSelected={canGroupSelected}
          canUngroupSelected={canUngroupSelected}
          canSplitSelected={canSplitSelected}
          splitCount={selectedSplitCount}
          handleGroupSelected={handleGroupSelected}
          handleUngroupSelected={handleUngroupSelected}
          handleSplitSelected={handleSplitSelected}
          duplicateSelected={duplicateSelected}
          onOpenArray={handleOpenArray}
          copySelected={copySelected}
          cutSelected={cutSelected}
          pasteSelected={pasteSelected}
          hasClipboard={hasClipboard}
          showDropButton={showDropButton}
          showCenterButton={isAnySelectedOffCenter}
          handleDropToPlate={handleDropToPlate}
          handleCenterOnPlate={handleCenterOnPlate}
          patchSelected={patchSelected}
          onLinkInstances={linkSelectedAsInstances}
          onRequestUnlinkInstance={requestUnlinkInstance}
          requestDeleteObjects={requestDeleteObjects}
          setAddMenuOpen={setAddMenuOpen}
          onExportModel={handleExportStl}
          onReplaceModel={triggerReplaceModelInput}
        />
      )}

      <InstanceModals
        glass={glass}
        rSm={rSm}
        linkConfirmPrompt={linkConfirmPrompt}
        onCancelLink={() => setLinkConfirmPrompt(null)}
        onConfirmLink={(targetIds) => {
          setLinkConfirmPrompt(null)
          applyLinkInstances(targetIds)
        }}
        unlinkPrompt={unlinkPrompt}
        onCancelUnlink={() => setUnlinkPrompt(null)}
        onUnlinkOne={(objectId) => {
          setUnlinkPrompt(null)
          patchObject(objectId, (o) => ({
            ...o,
            instanceGroupId: undefined,
          }))
        }}
        onUnlinkAll={(groupId) => {
          setUnlinkPrompt(null)
          commitObjects((prev) =>
            prev.map((o) =>
              o.instanceGroupId === groupId
                ? { ...o, instanceGroupId: undefined }
                : o
            )
          )
        }}
      />

      {/* MARQUEE SELECTION RECTANGLE */}
      {marqueeBox && (marqueeBox.w > 4 || marqueeBox.h > 4) && (
        <div
          style={{
            position: "absolute",
            left: marqueeBox.x,
            top: marqueeBox.y,
            width: marqueeBox.w,
            height: marqueeBox.h,
            border: `1px solid ${accentBorder}`,
            backgroundColor: "rgba(20, 184, 166, 0.14)",
            pointerEvents: "none",
            zIndex: 20,
          }}
        />
      )}

      {editingVectorId && (
        <div
          style={{
            ...glass,
            position: "absolute",
            top: topOffset,
            right: 14,
            width: 280,
            maxWidth: "calc(100vw - 28px)",
            borderRadius: rSm,
            padding: 11,
            display: "flex",
            flexDirection: "column",
            gap: 10,
            zIndex: 14,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: "#94A3B8" }}>Vector</span>
            <Icon name="vector" size={14} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            {(["fill", "outline"] as const).map((style) => (
              <button
                key={style}
                type="button"
                onClick={() => {
                  setVectorDraftStyle(style)
                  if (editingVectorId !== "__new_vector_draft__") {
                    patchObject(editingVectorId, (object) => {
                      if (!object.vectorData) return object
                      const vectorData = { ...object.vectorData, style }
                      const geometry = createVectorShapeGeometry(vectorData)
                      geometry.computeBoundingBox()
                      const bounds = geometry.boundingBox!
                      return {
                        ...object,
                        vectorData,
                        geometry,
                        baseDim: {
                          x: Math.max(0.01, (bounds.max.x - bounds.min.x) / 10),
                          y: Math.max(0.01, (bounds.max.y - bounds.min.y) / 10),
                          z: Math.max(0.01, (bounds.max.z - bounds.min.z) / 10),
                        },
                        scale: { sx: 1, sy: 1, sz: 1 },
                        partCount: findConnectedComponents(geometry).length,
                      }
                    })
                  }
                }}
                style={{
                  height: 30,
                  borderRadius: rSm,
                  border: vectorDraftStyle === style
                    ? `1px solid ${accentBorder}`
                    : "1px solid rgba(255,255,255,0.12)",
                  background: vectorDraftStyle === style
                    ? "rgba(13,148,136,0.18)"
                    : "rgba(255,255,255,0.04)",
                  color: "#F8FAFC",
                  fontSize: 11.5,
                  cursor: "pointer",
                }}
              >
                {style === "fill" ? "Shape" : "Border"}
              </button>
            ))}
          </div>
          {vectorDraftStyle === "outline" && (
            <>
              <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#CBD5E1" }}>
                  <span>Border width</span>
                  <strong style={{ color: accentBorder }}>{fmt(vectorDraftBorderWidth)} mm</strong>
                </span>
                <input
                  type="range"
                  min={0.2}
                  max={10}
                  step={0.2}
                  value={vectorDraftBorderWidth}
                  onChange={(event) => {
                    const value = Number(event.currentTarget.value)
                    setVectorDraftBorderWidth(value)
                    if (editingVectorId !== "__new_vector_draft__") {
                      patchObject(editingVectorId, (object) => {
                        if (!object.vectorData) return object
                        const vectorData = { ...object.vectorData, borderWidthMm: value }
                        const geometry = createVectorShapeGeometry(vectorData)
                        geometry.computeBoundingBox()
                        const bounds = geometry.boundingBox!
                        return {
                          ...object,
                          vectorData,
                          geometry,
                          baseDim: {
                            x: Math.max(0.01, (bounds.max.x - bounds.min.x) / 10),
                            y: Math.max(0.01, (bounds.max.y - bounds.min.y) / 10),
                            z: Math.max(0.01, (bounds.max.z - bounds.min.z) / 10),
                          },
                          scale: { sx: 1, sy: 1, sz: 1 },
                          partCount: findConnectedComponents(geometry).length,
                        }
                      })
                    }
                  }}
                  style={{
                    width: "100%",
                    accentColor: accent,
                    ...rangePctStyle(vectorDraftBorderWidth, 0.2, 10),
                  }}
                />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 5 }}>
                {(["inside", "center", "outside"] as const).map((alignment) => (
                  <button
                    key={alignment}
                    type="button"
                    onClick={() => {
                      setVectorDraftBorderAlignment(alignment)
                      if (editingVectorId !== "__new_vector_draft__") {
                        patchObject(editingVectorId, (object) => {
                          if (!object.vectorData) return object
                          const vectorData = {
                            ...object.vectorData,
                            borderAlignment: alignment,
                          }
                          const geometry = createVectorShapeGeometry(vectorData)
                          geometry.computeBoundingBox()
                          const bounds = geometry.boundingBox!
                          return {
                            ...object,
                            vectorData,
                            geometry,
                            baseDim: {
                              x: Math.max(0.01, (bounds.max.x - bounds.min.x) / 10),
                              y: Math.max(0.01, (bounds.max.y - bounds.min.y) / 10),
                              z: Math.max(0.01, (bounds.max.z - bounds.min.z) / 10),
                            },
                            scale: { sx: 1, sy: 1, sz: 1 },
                            partCount: findConnectedComponents(geometry).length,
                          }
                        })
                      }
                    }}
                    style={{
                      height: 28,
                      borderRadius: rSm,
                      border: vectorDraftBorderAlignment === alignment
                        ? `1px solid ${accentBorder}`
                        : "1px solid rgba(255,255,255,0.12)",
                      background: vectorDraftBorderAlignment === alignment
                        ? "rgba(13,148,136,0.18)"
                        : "rgba(255,255,255,0.04)",
                      color: "#F8FAFC",
                      fontSize: 10.5,
                      textTransform: "capitalize",
                      cursor: "pointer",
                    }}
                  >
                    {alignment}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {autosaveQuotaWarn && (
        <AutosaveQuotaBanner
          glass={glass}
          rSm={rSm}
          bottom={(watertightIssue ? 104 : 58) + (highPolyObj ? 46 : 0)}
          onSaveProject={handleSaveProjectFile}
          onClose={() => {
            quotaWarnDismissedRef.current = true
            setAutosaveQuotaWarn(false)
          }}
        />
      )}

      {highPolyObj && (
        <HighPolyBanner
          triangles={getTriangleCount(highPolyObj.geometry)}
          busy={Boolean(loadingText)}
          glass={glass}
          rSm={rSm}
          bottom={watertightIssue ? 104 : 58}
          onReduce={() => void handleSimplifySelected(Math.min(90, (1 - 250000 / getTriangleCount(highPolyObj.geometry)) * 100), highPolyObj)}
          onClose={() =>
            setDismissedHighPolyIds((prev) => new Set(prev).add(highPolyObj.id))
          }
        />
      )}

      <ModeBanners
        glass={glass}
        accent={accent}
        accentBorder={accentBorder}
        rSm={rSm}
        editingVectorId={editingVectorId}
        vectorDraftPointCount={vectorDraftPoints.length}
        cancelVectorEditing={cancelVectorEditing}
        finishVectorEditing={finishVectorEditing}
        currentFolderId={currentFolderId}
        editingGroupState={editingGroupState}
        breadcrumbs={breadcrumbs}
        setCurrentFolderId={setCurrentFolderId}
        setSelectedIds={setSelectedIds}
        navigateFolderBack={navigateFolderBack}
        cancelGroupIsolation={cancelGroupIsolation}
        exitGroupIsolation={exitGroupIsolation}
        canGroupSelected={canGroupSelected}
        selectedCount={selectedIds.length}
        layOnFaceMode={layOnFaceMode}
        setLayOnFaceMode={setLayOnFaceMode}
        handleGroupSelected={handleGroupSelected}
        watertightIssue={watertightIssue}
        repairingMesh={repairingMesh}
        onRepairWatertight={(obj) => {
          void handleAutoRepairMesh(obj)
        }}
      />

      {/* ALL MODALS */}
      <EditorModals
        glass={glass}
        radius={radius}
        rSm={rSm}
        accent={accent}
        accentBorder={accentBorder}
        lengthUnit={lengthUnit}
        aboutModalOpen={aboutModalOpen}
        setAboutModalOpen={setAboutModalOpen}
        changelogModalOpen={changelogModalOpen}
        setChangelogModalOpen={setChangelogModalOpen}
        addMenuOpen={addMenuOpen}
        setAddMenuOpen={setAddMenuOpen}
        handleAddPrimitive={handleAddPrimitive}
        onPrimitiveDragStart={(kind, x, y, isHole) => {
          setAddMenuOpen(false)
          setPlacementPreview({
            kind,
            position:
              sceneRef.current?.platePositionAt(x, y) ??
              getPlacementPosition(),
            isHole,
          })
        }}
        onPrimitiveDragMove={(x, y) => {
          const position = sceneRef.current?.platePositionAt(x, y)
          if (position) {
            setPlacementPreview((preview) =>
              preview ? { ...preview, position } : preview
            )
          }
        }}
        onPrimitiveDragEnd={(kind, x, y, isHole) => {
          const position = sceneRef.current?.platePositionAt(x, y)
          if (position) {
            handleAddPrimitive(kind, PRIMITIVE_LABELS[kind], position, isHole)
          }
          setPlacementPreview(null)
        }}
        onPrimitiveDragCancel={() => setPlacementPreview(null)}
        onTriggerFileInput={() => triggerFileInput()}
        onTriggerSvgInput={() => svgInputRef.current?.click()}
        onAddVector={() => handleAddVector()}
        roundedBoxModalOpen={roundedBoxModalOpen}
        setRoundedBoxModalOpen={setRoundedBoxModalOpen}
        rbDimCm={rbDimCm}
        setRbDimCm={setRbDimCm}
        rbLockProp={rbLockProp}
        setRbLockProp={setRbLockProp}
        bevelRadiusMm={bevelRadiusMm}
        setBevelRadiusMm={setBevelRadiusMm}
        bevelMode={bevelMode}
        setBevelMode={setBevelMode}
        confirmAddRoundedBox={confirmAddRoundedBox}
        snapshotModalOpen={snapshotModalOpen}
        setSnapshotModalOpen={setSnapshotModalOpen}
        snapIncludeModel={snapIncludeModel}
        setSnapIncludeModel={setSnapIncludeModel}
        snapIncludePlate={snapIncludePlate}
        setSnapIncludePlate={setSnapIncludePlate}
        snapIncludeBg={snapIncludeBg}
        setSnapIncludeBg={setSnapIncludeBg}
        snapAction={snapAction}
        setSnapAction={setSnapAction}
        plateSettingsOpen={plateSettingsOpen}
        setPlateSettingsOpen={setPlateSettingsOpen}
        plateSizeText={plateSizeText}
        setPlateSizeText={setPlateSizeText}
        plateDepthText={plateDepthText}
        setPlateDepthText={setPlateDepthText}
        plateStepText={plateStepText}
        setPlateStepText={setPlateStepText}
        platePrinterLabel={platePrinterLabelDraft}
        setPlatePrinterLabel={setPlatePrinterLabelDraft}
        plateAxes={plateAxes}
        setPlateAxes={setPlateAxes}
        setLengthUnit={setLengthUnit}
        snapEnabled={snapEnabled}
        setSnapEnabled={setSnapEnabled}
        objectSnapEnabled={objectSnapEnabled}
        setObjectSnapEnabled={setObjectSnapEnabled}
        snapStepMm={snapStepMm}
        setSnapStepMm={setSnapStepMm}
        showOverhangs={showOverhangs}
        setShowOverhangs={setShowOverhangs}
        overhangAngleDeg={overhangAngleDeg}
        setOverhangAngleDeg={setOverhangAngleDeg}
        applyPlateSettings={applyPlateSettings}
        confirmDialog={confirmDialog}
        setConfirmDialog={setConfirmDialog}
        svgModal={svgModal}
        setSvgModal={setSvgModal}
        confirmSvgImport={confirmSvgImport}
        exportModalOpen={exportModalOpen}
        setExportModalOpen={setExportModalOpen}
        objects={objects}
        selectedIds={selectedIds}
        assemblyCsgCacheRef={assemblyCsgCacheRef}
        getExportRoots={getExportRoots}
        measurements={measurements}
        plateName={plateName}
        buildDrawingPartsTask={buildDrawingPartsTask}
        onConfirmExport={handleConfirmExport}
      />

      {/* HIDDEN FILE INPUTS */}
      <HiddenFileInputs
        fileInputRef={fileInputRef}
        replaceFileInputRef={replaceFileInputRef}
        svgInputRef={svgInputRef}
        refModelInputRef={refModelInputRef}
        handleFiles={handleFiles}
        handleReplaceModelFile={handleReplaceModelFile}
        handleImportRefModel={handleImportRefModel}
      />

      {/* TOP CENTER: MOVE / ROTATE / SCALE + CONTEXTUAL TOOLS */}
      {selectedIds.length > 0 && !editingVectorId && (
        <TransformBar
          topOffset={topOffset}
          objectsCollapsed={objectsCollapsed}
          inspectorCollapsed={inspectorCollapsed}
          glass={glass}
          rSm={rSm}
          accent={accent}
          accentBorder={accentBorder}
          toolMode={toolMode}
          setToolMode={selectToolMode}
          showDropButton={showDropButton}
          showCenterButton={isAnySelectedOffCenter}
          showResetScaleButton={objects.some((o) => {
            if (!selectedIds.includes(o.id)) return false
            const home = getTransformHome(o).scale
            return (
              Math.abs(o.scale.sx - home.sx) > 1e-4 ||
              Math.abs(o.scale.sy - home.sy) > 1e-4 ||
              Math.abs(o.scale.sz - home.sz) > 1e-4
            )
          })}
          handleDropToPlate={handleDropToPlate}
          handleCenterOnPlate={handleCenterOnPlate}
        onApplyCut={handleApplyCut}
        onDeleteCut={handleDeleteCut}
        onDeleteCutHoverChange={setCutDeleteHover}
        onInvertCut={handleInvertCut}
        cutToolMode={cutToolMode}
        onApplyCurveCut={handleApplyCurveCut}
        canApplyCurveCut={organicCutState.points.length >= 3}
        bevelProfile={
          bevelObjectId
            ? (
                bevelEntries.find((e) => e.id === activeBevelEntryId) ??
                bevelEntries[0]
              )?.profile ?? "chamfer"
            : undefined
        }
        onBevelProfileChange={(profile) => {
          const active =
            bevelEntries.find((e) => e.id === activeBevelEntryId) ?? bevelEntries[0]
          if (active) {
            handleBevelUpdateEntry(active.id, { profile }, true)
          }
        }}
        onBevelAddEntry={handleBevelAddEntry}
        canBevelAddEntry={
          Boolean(bevelObjectId) && bevelEntries.every((e) => e.edges.length > 0)
        }
        onBevelResetActiveEntry={() => {
          const active =
            bevelEntries.find((e) => e.id === activeBevelEntryId) ?? bevelEntries[0]
          if (active) {
            handleBevelDeleteEntry(active.id)
          }
        }}
        canBevelResetActiveEntry={Boolean(bevelObjectId && bevelEntries.length > 0)}
          handleResetScale={handleResetScale}
          handleMirrorAxis={handleMirrorAxis}
          handleSymmetrizeAxis={handleSymmetrizeAxis}
          onMirrorHoverChange={setMirrorPreview}
          mirrorSpace={mirrorSpace}
          layOnFaceMode={layOnFaceMode}
          setLayOnFaceMode={setLayOnFaceMode}
          contextualBtnStyle={contextualBtnStyle}
          showTextTool={Boolean(selectedObj && isTextSceneObject(selectedObj))}
          textToolActive={Boolean(
            editingTextId &&
              selectedObj &&
              editingTextId === selectedObj.id
          )}
          onTextTool={() => {
            if (!selectedObj || !isTextSceneObject(selectedObj)) return
            if (editingTextId === selectedObj.id) {
              exitTextEditor()
            } else {
              enterTextEditor(selectedObj.id)
            }
          }}
          objectsPanelWidth={objectsPanelWidth}
          inspectorPanelWidth={inspectorPanelWidth}
          arrayMode={arrayParams.mode}
          onToggleArray={handleToggleArray}
          onApplyArray={handleApplyArray}
          onResetArray={handleResetArray}
          canApplyArray={arrayCopyInfo.copies > 0}
          measureSubMode={measureSubMode}
          onMeasureSubModeChange={setMeasureSubMode}
          unbakedTools={unbakedTools}
        />
      )}

      {/* EMPTY SCENE DROP ZONE */}
      {objects.length === 0 &&
        !loadingText &&
        !addMenuOpen &&
        !editingVectorId &&
        !placementPreview && (
        <div
          className="addhole-empty-scene-drop"
          onClick={() => setAddMenuOpen(true)}
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            transform: "translate(-50%, -50%)",
            padding: "clamp(18px, 2.2vw, 24px) clamp(24px, 4vw, 40px) clamp(24px, 3vw, 32px)",
            minWidth: "min(420px, calc(100vw - 32px))",
            boxSizing: "border-box",
            borderRadius: radius,
            border: `2px dashed ${isDragOver ? accentBorder : "rgba(255,255,255,0.28)"}`,
            backgroundColor: isDragOver
              ? hexToRgba(accent, 0.24)
              : hexToRgba(surfaceHex, DEFAULT_SURFACE_OPACITY),
            backdropFilter: "blur(6px)",
            textAlign: "center",
            cursor: "pointer",
            zIndex: 8,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 12,
              marginBottom: "clamp(18px, 2.4vw, 24px)",
              transform: "translateX(-4px)",
            }}
          >
            <img
              src="/addhole-logo-128.png"
              alt="Addhole"
              style={{
                width: "clamp(36px, 4.5vw, 44px)",
                height: "clamp(36px, 4.5vw, 44px)",
                display: "block",
              }}
            />
            <div style={{ textAlign: "left", lineHeight: 1.05 }}>
              <div
                style={{
                  fontSize: "clamp(18px, 2.2vw, 22px)",
                  fontWeight: 800,
                  color: "#F8FAFC",
                }}
              >
                Addhole
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  marginTop: 2,
                }}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setChangelogModalOpen(true)
                  }}
                  title={t("modal.changelog.openHint")}
                  style={{
                    background: "none",
                    border: "none",
                    padding: 0,
                    margin: 0,
                    cursor: "pointer",
                    fontSize: "clamp(10px, 1.1vw, 12px)",
                    fontWeight: 600,
                    fontFamily: '"JetBrains Mono", "Fira Code", "Consolas", monospace',
                    letterSpacing: "0.02em",
                    display: "block",
                    textAlign: "left",
                    color: accentBorder,
                  }}
                >
                  {APP_VERSION}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setLang(lang === "pl" ? "en" : "pl")
                  }}
                  title={lang === "pl" ? "Switch to English (EN)" : "PrzeĹ‚Ä…cz na polski (PL)"}
                  aria-label={lang === "pl" ? "Switch to English (EN)" : "PrzeĹ‚Ä…cz na polski (PL)"}
                  style={{
                    background: "none",
                    border: "1px solid rgba(255,255,255,0.16)",
                    borderRadius: 3,
                    padding: 0,
                    margin: 0,
                    width: 16,
                    height: 11,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    overflow: "hidden",
                    opacity: 0.9,
                  }}
                >
                  {lang !== "pl" ? (
                    <svg width="16" height="11" viewBox="0 0 16 11" aria-hidden="true">
                      <rect width="16" height="5.5" y="0" fill="#F8FAFC" />
                      <rect width="16" height="5.5" y="5.5" fill="#E05A6D" />
                    </svg>
                  ) : (
                    <svg width="16" height="11" viewBox="0 0 16 11" aria-hidden="true">
                      <rect width="16" height="11" fill="#1E3A8A" />
                      <path d="M0 0L16 11M16 0L0 11" stroke="#F8FAFC" strokeWidth="2.2" />
                      <path d="M0 0L16 11M16 0L0 11" stroke="#DC2626" strokeWidth="1" />
                      <path d="M8 0V11M0 5.5H16" stroke="#F8FAFC" strokeWidth="3.2" />
                      <path d="M8 0V11M0 5.5H16" stroke="#DC2626" strokeWidth="1.8" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          </div>
          <TypewriterGreeting accentColor={accentBorder} lang={lang} />
          <div
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "rgba(148,163,184,0.18)"
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "rgba(148,163,184,0.12)"
            }}
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              textAlign: "center",
              padding: "clamp(16px, 2.2vw, 22px) clamp(18px, 2.5vw, 26px)",
              borderRadius: rSm,
              backgroundColor: "rgba(148,163,184,0.12)",
              color: accentBorder,
              transition: "background-color 0.15s ease",
            }}
          >
            <Icon name="upload" size={22} />
            <div style={{ fontSize: 15, fontWeight: 700, marginTop: 8, color: "#F8FAFC" }}>
              {t("app.dropzone.title")}
            </div>
            <div
              style={{
                fontSize: 13,
                color: "#94A3B8",
                marginTop: 12,
                fontFamily: '"JetBrains Mono", "Fira Code", "Consolas", monospace',
              }}
            >
              STL, 3MF, STEP, SVG, PNG, JPG
              <br />
              {t("app.dropzone.orClick")}
            </div>
          </div>
        </div>
      )}

      {isDragOver && (
        <div
          style={{
            position: "absolute",
            inset: 10,
            borderRadius: radius,
            border: `2px dashed ${accentBorder}`,
            backgroundColor: hexToRgba(accent, 0.16),
            pointerEvents: "none",
            zIndex: 35,
          }}
        />
      )}

      {/* TOP-LEFT PANEL: TOOLBAR + OBJECTS HIERARCHY */}
      <TopToolbar
        topOffset={topOffset}
        lengthUnit={lengthUnit}
        measurements={measurements}
        measureProportional={measureProportional}
        onToggleMeasureProportional={() => setMeasureProportional((v) => !v)}
        onScaleMeasurement={handleScaleMeasurement}
        onToggleMeasurementVisible={handleToggleMeasurementVisible}
        onDeleteMeasurement={handleDeleteMeasurement}
        onClearMeasurements={handleClearMeasurements}
        onFlashMeasurement={handleFlashMeasurement}
        glass={glass}
        radius={radius}
        rSm={rSm}
        accent={accent}
        accentBorder={accentBorder}
        sqToolBtn={sqToolBtn}
        setAboutModalOpen={setAboutModalOpen}
        onOpenChangelog={() => setChangelogModalOpen(true)}
        onNewProject={requestNewProject}
        onSaveProject={handleSaveProjectFile}
        onExport={() => setExportModalOpen(true)}
        onSnapshot={executeSnapshot}
        onSnapshotSettings={() => setSnapshotModalOpen(true)}
        canSaveProject={objects.length > 0}
        uiTheme={uiTheme}
        onChangeUiTheme={patchUiTheme}
        onResetUiTheme={handleResetUiAll}
        onTriggerFileInput={() => triggerFileInput()}
        addMenuOpen={addMenuOpen}
        setAddMenuOpen={setAddMenuOpen}
        marqueeSelectMode={marqueeSelectMode}
        setMarqueeSelectMode={setMarqueeSelectMode}
        allObjects={objects}
        gridSizeCm={gridSizeCm}
        gridDepthCm={gridDepthCm}
        currentFolderId={currentFolderId}
        setCurrentFolderId={setCurrentFolderId}
        navigateFolderBack={navigateFolderBack}
        breadcrumbs={breadcrumbs}
        canGroupSelected={canGroupSelected}
        editingGroupState={editingGroupState}
        exitGroupIsolation={exitGroupIsolation}
        histFlags={effectiveHistFlags}
        handleUndo={effectiveHandleUndo}
        handleRedo={effectiveHandleRedo}
        copySelected={copySelected}
        cutSelected={cutSelected}
        pasteSelected={pasteSelected}
        duplicateSelected={duplicateSelected}
        hasClipboard={hasClipboard}
        visibleListObjects={visibleListObjects}
        onOpenContextMenu={(x, y) => setContextMenu({ x, y })}
        objectsCollapsed={objectsCollapsed}
        inspectorCollapsed={inspectorCollapsed}
        setObjectsCollapsed={setObjectsCollapsedMobile}
        selectedIds={selectedIds}
        setSelectedIds={setSelectedIds}
        handleGroupSelected={handleGroupSelected}
        canUngroupSelected={canUngroupSelected}
        handleUngroupSelected={handleUngroupSelected}
        canSplitSelected={canSplitSelected}
        splitCount={selectedSplitCount}
        handleSplitSelected={handleSplitSelected}
        canUnifySelected={canUnifySelected}
        handleUnifySelected={handleUnifySelected}
        selectedObj={selectedObj}
        objectsListHeight={objectsListHeight}
        setObjectsListHeight={setObjectsListHeight}
        objectsPanelWidth={objectsPanelWidth}
        setObjectsPanelWidth={setObjectsPanelWidth}
        collapsedGroups={collapsedGroups}
        setCollapsedGroups={setCollapsedGroups}
        enterGroupIsolation={enterGroupIsolation}
        enterVectorEditor={enterVectorEditor}
        enterTextEditor={enterTextEditor}
        editingTextId={editingTextId}
        colorPopoverId={colorPopoverId}
        setColorPopoverId={setColorPopoverId}
        renamingId={renamingId}
        setRenamingId={setRenamingId}
        renameText={renameText}
        setRenameText={setRenameText}
        patchObject={patchObject}
        onLinkInstances={linkSelectedAsInstances}
        onRequestUnlinkInstance={requestUnlinkInstance}
        beginHistorySession={beginHistorySession}
        sceneRef={sceneRef}
        moveObjectInList={moveObjectInList}
        moveObjectInHierarchy={moveObjectInHierarchy}
        requestDeleteObjects={requestDeleteObjects}
      />

      {/* TOP-RIGHT PANEL: ALIGN TOOL & TRANSFORM & MESH INSPECTOR */}
      {inspectorSelectedObj && !editingVectorId && (
        <InspectorPanel
          topOffset={topOffset}
          objectsCollapsed={objectsCollapsed}
          inspectorPanelWidth={inspectorPanelWidth}
          setInspectorPanelWidth={setInspectorPanelWidth}
          glass={glass}
          radius={radius}
          rSm={rSm}
          accent={accent}
          accentBorder={accentBorder}
          toolMode={toolMode}
          selectedObj={inspectorSelectedObj}
          snapEnabled={snapEnabled}
          setSnapEnabled={setSnapEnabled}
          snapStepMm={snapStepMm}
          setSnapStepMm={setSnapStepMm}
          selectedIds={selectedIds}
          selectedTriCount={selectedTriCount}
          inspectorCollapsed={inspectorCollapsed}
          setInspectorCollapsed={setInspectorCollapsedMobile}
          handleAlignSelected={handleAlignSelected}
          handleDistributeSelected={handleDistributeSelected}
          onAlignHoverChange={setAlignPreview}
          handleMirrorAxis={handleMirrorAxis}
          handleSymmetrizeAxis={handleSymmetrizeAxis}
          onMirrorHoverChange={setMirrorPreview}
          mirrorSpace={mirrorSpace}
          setMirrorSpace={setMirrorSpace}
          isScaleModified={isScaleModified}
          isPosModified={isPosModified}
          isRotModified={isRotModified}
          onAcceptScale={handleAcceptScale}
          onAcceptPos={handleAcceptPos}
          onAcceptRot={handleAcceptRot}
          lengthUnit={lengthUnit}
          setLengthUnit={setLengthUnit}
          scaleUnit={scaleUnit}
          setScaleUnit={setScaleUnit}
          lockProp={lockProp}
          setLockProp={setLockProp}
          dimInputs={dimInputs}
          setDimInputs={setDimInputs}
          posInputs={posInputs}
          setPosInputs={setPosInputs}
          rotInputs={rotInputs}
          setRotInputs={setRotInputs}
          patchObject={patchObject}
          patchSelected={patchSelected}
          beginHistorySession={beginHistorySession}
          sceneRef={sceneRef}
          applyTextShapeData={applyTextShapeData}
          syncTextObjectNameFromContent={syncTextObjectNameFromContent}
          editingTextId={editingTextId}
          exitTextEditor={exitTextEditor}
          showWireframe={showWireframe}
          setShowWireframe={setShowWireframe}
          showQuads={showQuads}
          setShowQuads={setShowQuads}
          simplifyOpen={simplifyOpen}
          setSimplifyOpen={setSimplifyOpen}
          simplifyPercent={simplifyPercent}
          setSimplifyPercent={setSimplifyPercent}
          handleSimplifySelected={handleSimplifySelected}
          handleRemeshSelected={handleRemeshSelected}
          onConfirmBakeModifiers={confirmBakeModifiersIfNeeded}
          handleClayPolishSelected={handleClayPolishSelected}
          clippingPreview={clippingPreview}
          setClippingPreview={setClippingPreview}
          cutToolMode={cutToolMode}
          setCutToolMode={(mode) => {
            setCutToolMode(mode)
            if (mode !== "section") {
              setObjects((prev) =>
                prev.some((o) => hasActiveClipSection(o.clipSection))
                  ? prev.map((o) =>
                      hasActiveClipSection(o.clipSection)
                        ? { ...o, clipSection: { x: 0, y: 0, z: 0 } }
                        : o
                    )
                  : prev
              )
            }
            setCutError(null)
            setCutDeleteHover(false)
          }}
          cutPlaneState={cutPlaneState}
          setCutPlaneState={setCutPlaneState}
          organicCutState={organicCutState}
          setOrganicCutState={setOrganicCutState}
          organicCutSelfIntersection={organicCutSelfIntersection}
          onApplyCurveCut={handleApplyCurveCut}
          onResampleCurvePoints={handleResampleCurvePoints}
          lineCutState={lineCutState}
          setLineCutState={setLineCutState}
          onApplyLineCut={handleApplyLineCut}
          cutBoundsCm={cutBoundsCm}
          onResetCutPlane={resetCutPlaneToSelected}
          onApplyCut={handleApplyCut}
          onDeleteCut={handleDeleteCut}
          onInvertCut={handleInvertCut}
          onDeleteCutHoverChange={setCutDeleteHover}
          cutError={cutError}
          bevelProps={{
            entries: bevelEntries,
            activeEntryId: activeBevelEntryId,
            setActiveEntryId: setActiveBevelEntryId,
            selectionScope: bevelSelectionScope,
            setSelectionScope: setBevelSelectionScope,
            status: bevelStatus,
            warnings: bevelDragLive ? bevelPreviewWarnings : bevelWarnings,
            error: bevelError,
            isBusy: bevelBusy,
            onAddEntry: handleBevelAddEntry,
            onUpdateEntry: handleBevelUpdateEntry,
            onSizeDragStart: handleBevelSizeDragStart,
            onSizeDragEnd: handleBevelSizeDragEnd,
            onDeleteEntry: handleBevelDeleteEntry,
            onToggleAllEnabled: handleBevelToggleAllEnabled,
            onReorderEntries: handleBevelReorderEntries,
            onBake: handleBakeBevel,
            onReset: handleResetBevel,
          }}
          arrayParams={arrayParams}
          setArrayParams={setArrayParamsWithHistory}
          onApplyArray={handleApplyArray}
          onResetArray={handleResetArray}
          canGroupArray={!editingGroupState}
          arrayCopyInfo={arrayCopyInfo}
        />
      )}

      {/* BOTTOM BAR */}
      <BottomBar
        glass={glass}
        rSm={rSm}
        accent={accent}
        accentBorder={accentBorder}
        subtleSqBtn={subtleSqBtn}
        isOrtho={isOrtho}
        setIsOrtho={setIsOrtho}
        showScaleRef={showScaleRef}
        setShowScaleRef={setShowScaleRef}
        refTooltip={refTooltip}
        onTriggerRefModelInput={() => refModelInputRef.current?.click()}
        showGrid={showGrid}
        setShowGrid={setShowGrid}
        showOverhangs={showOverhangs}
        setShowOverhangs={setShowOverhangs}
        overhangAngleDeg={overhangAngleDeg}
        showWireframe={showWireframe}
        setShowWireframe={setShowWireframe}
        sceneRef={sceneRef}
        isTurntable={isTurntable}
        setIsTurntable={setIsTurntable}
        primarySelectedId={primarySelectedId}
        snapAction={snapAction}
        executeSnapshot={executeSnapshot}
        copiedShot={copiedShot}
        setSnapshotModalOpen={setSnapshotModalOpen}
        objects={objects}
        handleSaveProjectFile={handleSaveProjectFile}
        savedBadge={savedBadge}
        onOpenExportModal={() => setExportModalOpen(true)}
        selectedIds={selectedIds}
        selectedTriCount={selectedTriCount}
      />

      {imageModal && (
        <React.Suspense fallback={null}>
          <ImageImportModal
            modal={imageModal}
            onClose={() => setImageModal(null)}
            onConfirm={(geometry, name) => {
              addSceneObject(
                geometry,
                name,
                defaultModelHex,
                positionInCurrentFolder(getPlacementPosition())
              )
              setImageModal(null)
            }}
            glass={glass}
            radius={radius}
            rSm={rSm}
            accent={accent}
            accentBorder={accentBorder}
            lengthUnit={lengthUnit}
            defaultHeightCm={svgHeightCm}
          />
        </React.Suspense>
      )}

      <LoadingOverlay
        loadingText={loadingText}
        showLoadingOverlay={showLoadingOverlay}
        loadingProgress={loadingProgress}
        loadingStage={loadingStage}
        accentBorder={accentBorder}
        canCancel={canCancelCsgTask || canCancelImportTask}
        onCancel={cancelActiveTask}
      />
    </div>
  )
}

export default AddHoleModelViewer

