import * as React from "react"
import { createPortal } from "react-dom"
import * as THREE from "three"
import { safeGetItem, safeSetItem } from "../utils/safeStorage"
import {
  BoxEdgeTreatment,
  DEFAULT_EDGE_SIZE_MM,
  DEFAULT_PIPE_DIMENSIONS,
  DEFAULT_PRISM_WALLS,
  DEFAULT_TORUS_DIMENSIONS,
  clearedPrimitiveEdgeFields,
  PRIMITIVE_EDGE_SECTION_LABELS,
  primitiveEdgeStatePatch,
  primitiveSupportsEdgeBevel,
  readPrimitiveEdgeSizeMm,
  readPrimitiveEdgeTreatment,
  TEXT_FONT_OPTIONS,
  TextFontId,
  DEFAULT_TEXT_SHAPE_DATA,
  isTextSceneObject,
  LengthUnit,
  PipeDimensions,
  ScaleDimUnit,
  SceneControllerHandle,
  SceneObject,
  ToolMode,
  ArrayParams,
  ClippingPreviewState,
  CutToolMode,
  CutPlaneState,
  OrganicCutState,
  LineCutState,
  Vec3,
} from "../types/editor"
import {
  applyDeformModifier,
  applyInflateModifier,
  applyHollowModifier,
  hasCurvedDeform,
  baseDimCmFromGeometry,
  remeshObject,
  clayPolishObject,
  bakeInflateModifier,
  bakeHollowModifier,
  createPrimitiveGeometry,
  createVectorShapeGeometry,
  createScaledEdgeGeometry,
  findConnectedComponents,
  getTriangleCount,
} from "../three/geometryOps"
import { createGroupCsgTask, packGeometry } from "../three/groupCsgWorker"
import { bakeClipPlane } from "../three/clipBake"
import { injectFontFaces, loadTextFont } from "../three/textShape"
import { fmt, fmtTransform } from "../utils/format"
import {
  lengthFromDisplay,
  lengthToDisplay,
  scaleFactorFromDisplay,
  scaleSizeToDisplay,
} from "../utils/dimUnits"
import {
  SNAP_ROTATION_DEG_STEP,
  snapCm,
  snapPositiveCm,
  wrapRotationDegrees,
} from "../utils/transformSnap"
import { inp, lbl, neutralChipBtn, rangePctStyle } from "../styles/uiStyles"
import { getTransformHome } from "../utils/transformHome"
import {
  isInspectorHintToolMode,
  PANEL_HINT_FLASH_MS,
} from "../utils/inspectorHintTools"
import { Icon } from "./Icon"
import { TextEditorSection } from "./inspector/TextEditorSection"
import {
  MeshOpRestore,
  captureMeshOpRestore,
  disposeMeshOpRestore,
  restoreFromMeshOp,
} from "./inspector/meshOpRestore"
import {
  axisInk,
  RESET_ORANGE,
  ACCEPT_GREEN,
  limitToTwoDecimals,
  sectionHead,
  sectionTitle,
  miniChip,
  TransformSectionActions,
} from "./inspector/shared"
import { AlignSection } from "./inspector/AlignSection"
import { FlipMirrorSection } from "./inspector/FlipMirrorSection"
import { ArraySection } from "./inspector/ArraySection"
import { ScaleSection } from "./inspector/ScaleSection"
import { PositionSection } from "./inspector/PositionSection"
import { RotationSection, rotateObjectAroundCenter } from "./inspector/RotationSection"
import { EdgeBevelSection } from "./inspector/EdgeBevelSection"
import { PrimitiveDimensionsSection } from "./inspector/PrimitiveDimensionsSection"
import { InflateSection } from "./inspector/InflateSection"
import { DeformSection } from "./inspector/DeformSection"
import { CutSection } from "./inspector/CutSection"
import { BevelSection, type BevelSectionProps } from "./inspector/BevelSection"
import { HollowSection, SHOW_OPEN_FACES } from "./inspector/HollowSection"
import { RemeshAndMeshSection } from "./inspector/RemeshAndMeshSection"
import { SnappingSection } from "./inspector/SnappingSection"
import { StepperNumberInput } from "./StepperNumberInput"
import {
  AppearanceAddHoleRow,
  AppearanceColorPopoverPanel,
  AppearanceModeIcon,
  appearanceInspectorColorPopoverStyle,
  useAppearanceLiveEdit,
} from "./AppearancePopover"
import { useT } from "../i18n/LanguageContext"

function inspectorPanelToolIcon(toolMode: ToolMode): string {
  switch (toolMode) {
    case "move":
      return "move"
    case "rotate":
      return "rotate"
    case "scale":
      return "scale"
    case "transform":
      return "transform"
    case "inflate":
      return "inflate"
    case "hollow":
      return "hollow"
    case "deform":
      return "deform"
    case "cut":
      return "planeCut"
    case "bevel":
      return "bevel"
    case "measure":
      return "measure"
    case "pen":
      return "vector"
    default:
      return "transform"
  }
}

const FLAT_TOP_PRIMITIVES = new Set(["box", "cylinder", "prism", "pipe", "text"])
const FLAT_BOTTOM_PRIMITIVES = new Set([
  "box",
  "cylinder",
  "prism",
  "pipe",
  "text",
  "hemisphere",
  "cone",
  "pyramid",
  "wedge",
])

function defaultOpenOffsetMm(obj: SceneObject, side: "top" | "bottom"): number {
  const upright =
    Math.abs(obj.rot.x) < 1e-2 && Math.abs(obj.rot.y) < 1e-2
  if (upright && obj.primitiveKind) {
    const flatSet = side === "top" ? FLAT_TOP_PRIMITIVES : FLAT_BOTTOM_PRIMITIVES
    if (flatSet.has(obj.primitiveKind)) return 0
  }
  return 1
}

export function InspectorPanel({
  topOffset,
  objectsCollapsed,
  inspectorPanelWidth,
  setInspectorPanelWidth,
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  toolMode,
  selectedObj,
  snapEnabled,
  setSnapEnabled,
  snapStepMm,
  setSnapStepMm,
  selectedIds,
  selectedTriCount,
  inspectorCollapsed,
  setInspectorCollapsed,
  handleAlignSelected,
  handleDistributeSelected,
  onAlignHoverChange,
  handleMirrorAxis,
  handleSymmetrizeAxis,
  onMirrorHoverChange,
  mirrorSpace,
  setMirrorSpace,
  isScaleModified,
  isPosModified,
  isRotModified,
  onAcceptScale,
  onAcceptPos,
  onAcceptRot,
  lengthUnit,
  setLengthUnit,
  scaleUnit,
  setScaleUnit,
  lockProp,
  setLockProp,
  dimInputs,
  setDimInputs,
  posInputs,
  setPosInputs,
  rotInputs,
  setRotInputs,
  patchObject,
  patchSelected,
  beginHistorySession,
  sceneRef,
  applyTextShapeData,
  syncTextObjectNameFromContent,
  editingTextId,
  exitTextEditor,
  showWireframe,
  setShowWireframe,
  showQuads,
  setShowQuads,
  simplifyOpen,
  setSimplifyOpen,
  simplifyPercent,
  setSimplifyPercent,
  handleSimplifySelected,
  handleRemeshSelected,
  onConfirmBakeModifiers,
  handleClayPolishSelected,
  clippingPreview,
  setClippingPreview,
  cutToolMode,
  setCutToolMode,
  cutPlaneState,
  setCutPlaneState,
  organicCutState,
  setOrganicCutState,
  organicCutSelfIntersection,
  onApplyCurveCut,
  onResampleCurvePoints,
  lineCutState,
  setLineCutState,
  onApplyLineCut,
  cutBoundsCm,
  onResetCutPlane,
  onApplyCut,
  onDeleteCut,
  onInvertCut,
  onDeleteCutHoverChange,
  cutError,
  bevelProps,
  arrayParams,
  setArrayParams,
  onApplyArray,
  onResetArray,
  canGroupArray = false,
  arrayCopyInfo,
}: {
  topOffset: number
  objectsCollapsed: boolean
  inspectorPanelWidth: number
  setInspectorPanelWidth: React.Dispatch<React.SetStateAction<number>>
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  toolMode: ToolMode
  selectedObj: SceneObject
  snapEnabled: boolean
  setSnapEnabled: React.Dispatch<React.SetStateAction<boolean>>
  snapStepMm: number
  setSnapStepMm: React.Dispatch<React.SetStateAction<number>>
  selectedIds: string[]
  selectedTriCount: number
  inspectorCollapsed: boolean
  setInspectorCollapsed: React.Dispatch<React.SetStateAction<boolean>>
  handleAlignSelected: (axis: "x" | "y" | "z", mode: "min" | "center" | "max") => void
  handleDistributeSelected?: (axis: "x" | "y" | "z") => void
  onAlignHoverChange?: (
    preview: { axis: "x" | "y" | "z"; mode: "min" | "center" | "max" | "distribute" } | null
  ) => void
  handleMirrorAxis?: (axis: "x" | "y" | "z", space?: "local" | "global") => void
  handleSymmetrizeAxis?: (axis: "x" | "y" | "z", space?: "local" | "global") => void
  onMirrorHoverChange?: (
    preview: { mode: "mirror" | "flip"; axis: "x" | "y" | "z"; space?: "local" | "global" } | null
  ) => void
  mirrorSpace?: "local" | "global"
  setMirrorSpace?: (space: "local" | "global") => void
  isScaleModified: boolean
  isPosModified: boolean
  isRotModified: boolean
  onAcceptScale: () => void
  onAcceptPos: () => void
  onAcceptRot: () => void
  lengthUnit: LengthUnit
  setLengthUnit: React.Dispatch<React.SetStateAction<LengthUnit>>
  scaleUnit: ScaleDimUnit
  setScaleUnit: React.Dispatch<React.SetStateAction<ScaleDimUnit>>
  lockProp: boolean
  setLockProp: React.Dispatch<React.SetStateAction<boolean>>
  dimInputs: { x: string; y: string; z: string }
  setDimInputs: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  posInputs: { x: string; y: string; z: string }
  setPosInputs: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  rotInputs: { x: string; y: string; z: string }
  setRotInputs: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  patchObject: (id: string, fn: (o: SceneObject) => SceneObject, recordHistory?: boolean) => void
  patchSelected: (fn: (o: SceneObject) => SceneObject, recordHistory?: boolean) => void
  beginHistorySession: () => void
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  applyTextShapeData: (
    objectId: string,
    textData: NonNullable<SceneObject["textData"]>,
    recordHistory?: boolean
  ) => void
  syncTextObjectNameFromContent: (
    objectId: string,
    content: string,
    editStart: { name: string; content: string }
  ) => void
  editingTextId: string | null
  exitTextEditor: () => void
  showWireframe: boolean
  setShowWireframe: React.Dispatch<React.SetStateAction<boolean>>
  showQuads: boolean
  setShowQuads: React.Dispatch<React.SetStateAction<boolean>>
  simplifyOpen: boolean
  setSimplifyOpen: React.Dispatch<React.SetStateAction<boolean>>
  simplifyPercent: number
  setSimplifyPercent: React.Dispatch<React.SetStateAction<number>>
  handleSimplifySelected: () => void
  handleRemeshSelected?: (obj: SceneObject, targetTriangleLevel: number) => Promise<boolean>
  onConfirmBakeModifiers?: (targets: SceneObject[]) => Promise<boolean>
  handleClayPolishSelected?: (obj: SceneObject, strength: number) => Promise<boolean>
  clippingPreview: ClippingPreviewState
  setClippingPreview: React.Dispatch<React.SetStateAction<ClippingPreviewState>>
  cutToolMode?: CutToolMode
  setCutToolMode?: (mode: CutToolMode) => void
  cutPlaneState: CutPlaneState
  setCutPlaneState: React.Dispatch<React.SetStateAction<CutPlaneState>>
  organicCutState?: OrganicCutState
  setOrganicCutState?: React.Dispatch<React.SetStateAction<OrganicCutState>>
  organicCutSelfIntersection?: boolean
  onApplyCurveCut?: (mode: "both" | "deleteSmallest") => void
  onResampleCurvePoints?: (targetCount: number) => void
  lineCutState?: LineCutState
  setLineCutState?: React.Dispatch<React.SetStateAction<LineCutState>>
  onApplyLineCut?: (mode: "both" | "deleteSmallest") => void
  cutBoundsCm: { min: Vec3; max: Vec3 }
  onResetCutPlane: () => void
  onApplyCut: () => void
  onDeleteCut: () => void
  onInvertCut: () => void
  onDeleteCutHoverChange: (hovered: boolean) => void
  cutError: string | null
  bevelProps?: Omit<
    BevelSectionProps,
    "selectedObj" | "isSingleMeshSelected" | "lengthUnit" | "rSm" | "accent" | "accentBorder"
  >
  arrayParams?: ArrayParams
  setArrayParams?: React.Dispatch<React.SetStateAction<ArrayParams>>
  onApplyArray?: () => void
  onResetArray?: () => void
  canGroupArray?: boolean
  arrayCopyInfo?: {
    copies: number
    total: number
    capped: boolean
    effectiveRadiusMm?: number
    selectionSizeMm?: Vec3
  }
}) {
  const t = useT()
  const [appearanceOpen, setAppearanceOpen] = React.useState(false)
  const appearanceAnchorRef = React.useRef<HTMLDivElement | null>(null)
  const appearancePopoverRef = React.useRef<HTMLDivElement | null>(null)
  const [appearancePopoverPos, setAppearancePopoverPos] = React.useState<{
    left: number
    top: number
  } | null>(null)
  const [inspectorListHeight, setInspectorListHeight] = React.useState<number>(() => {
    const saved = Number(safeGetItem("adivi-inspector-panel-height"))
    return Number.isFinite(saved) && saved >= 88 && saved <= 520 ? saved : 235
  })
  const [inspectorDesktopHeight, setInspectorDesktopHeight] = React.useState<number | null>(null)
  React.useEffect(() => {
    safeSetItem("adivi-inspector-panel-height", String(inspectorListHeight))
    document.documentElement.style.setProperty("--adivi-mobile-inspector-height", `${inspectorListHeight}px`)
  }, [inspectorListHeight])
  const [ringInputs, setRingInputs] = React.useState({
    outerDiameter: "",
    holeDiameter: "",
  })
  const [edgeSizeInput, setEdgeSizeInput] = React.useState("")
  const [prismWallsInput, setPrismWallsInput] = React.useState("")
  const [snapStepInput, setSnapStepInput] = React.useState(
    fmt(lengthToDisplay(snapStepMm / 10, lengthUnit))
  )
  const [inflateInput, setInflateInput] = React.useState(
    (selectedObj.inflateMm ?? 0).toFixed(2)
  )
  const [wallInput, setWallInput] = React.useState("0.00")
  const [openTop, setOpenTop] = React.useState(false)
  const [openBottom, setOpenBottom] = React.useState(false)
  const [openTopMm, setOpenTopMm] = React.useState(() =>
    defaultOpenOffsetMm(selectedObj, "top")
  )
  const [openBottomMm, setOpenBottomMm] = React.useState(() =>
    defaultOpenOffsetMm(selectedObj, "bottom")
  )
  const [hollowMessage, setHollowMessage] = React.useState<{
    text: string
    error: boolean
  } | null>(null)
  const hollowEditSessionRef = React.useRef<string | null>(null)
  const hollowJobRef = React.useRef<{
    id: string
    thickness: number
    openTop: boolean
    openBottom: boolean
    openTopMm: number
    openBottomMm: number
  } | null>(null)
  const hollowFrameRef = React.useRef<number | null>(null)
  const hollowWorkerTaskRef = React.useRef<ReturnType<
    typeof createGroupCsgTask
  > | null>(null)
  const hollowAutoStartRef = React.useRef<string | null>(null)
  const [hollowBusy, setHollowBusy] = React.useState<{
    progress: number
    startedAt: number
  } | null>(null)
  const hollowPendingRestoreRef = React.useRef<Map<string, MeshOpRestore>>(
    new Map()
  )
  const hollowSuppressedRef = React.useRef<Set<string>>(new Set())
  const prevToolModeRef = React.useRef(toolMode)
  const prevInspectorHintToolRef = React.useRef(toolMode)
  const [inspectorHintFlash, setInspectorHintFlash] = React.useState(false)
  const wallThickness = (() => {
    const parsed = parseFloat(wallInput.replace(",", "."))
    if (!Number.isFinite(parsed)) return 0
    return Math.min(20, Math.max(0, Math.round(parsed * 100) / 100))
  })()
  const hollowPreviewThickness = wallThickness >= 0.05 ? wallThickness : 0
  const hollowActive = Math.abs(selectedObj.hollowMm ?? 0) > 1e-6
  const [remeshInput, setRemeshInput] = React.useState("5")
  const remeshValue = Math.max(1, Math.min(10, parseInt(remeshInput) || 1))
  const canRemesh = remeshValue >= 1 && remeshValue <= 10
  const [polishInput, setPolishInput] = React.useState("3")
  const polishValue = Math.max(1, Math.min(5, parseInt(polishInput) || 1))
  const canPolish = polishValue >= 1 && polishValue <= 5
  const isSingleMeshSelected = selectedIds.length === 1 && !selectedObj.isAssembly
  const canResetHollow = isSingleMeshSelected && hollowActive
  const showRemeshWarning = false
  const panelRef = React.useRef<HTMLDivElement>(null)
  const scrollRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    setShowQuads(false)
  }, [setShowQuads])
  const colorEditSessionRef = React.useRef<string | null>(null)
  const {
    appearanceColor,
    appearanceOpacity,
    applyAppearanceLive,
    appearanceLiveRef,
    appearanceColorPickingRef,
    startColorEdit,
  } = useAppearanceLiveEdit(
    selectedObj,
    patchObject,
    beginHistorySession,
    sceneRef,
    colorEditSessionRef,
    appearanceOpen
  )
  const ringEditSessionRef = React.useRef<string | null>(null)
  const edgeEditSessionRef = React.useRef<string | null>(null)
  const prismEditSessionRef = React.useRef<string | null>(null)
  const textEditSessionRef = React.useRef<string | null>(null)
  const textContentEditStartRef = React.useRef<{
    name: string
    content: string
  } | null>(null)
  const inflateEditSessionRef = React.useRef<string | null>(null)
  const remeshRestoreRef = React.useRef<MeshOpRestore | null>(null)
  const polishRestoreRef = React.useRef<MeshOpRestore | null>(null)
  const [showRemeshReset, setShowRemeshReset] = React.useState(false)
  const [showPolishReset, setShowPolishReset] = React.useState(false)
  const scaleEditStartRef = React.useRef<{
    objectId: string
    scale: SceneObject["scale"]
  } | null>(null)
  const fineScaleCommitRef = React.useRef(false)
  const finePosCommitRef = React.useRef(false)
  const isEditingText =
    editingTextId === selectedObj.id && isTextSceneObject(selectedObj)
  const textSettings = React.useMemo(() => {
    const raw =
      selectedObj.textData ??
      (isTextSceneObject(selectedObj) ? DEFAULT_TEXT_SHAPE_DATA : null)
    if (!raw) return null
    const hasBend = Math.abs(raw.bendRadiusMm ?? 0) >= 1
    const effectiveHeightMm = Math.max(
      0.1,
      Math.round(
        (hasBend
          ? raw.heightMm * Math.abs(selectedObj.scale.sz)
          : selectedObj.baseDim.z * Math.abs(selectedObj.scale.sz) * 10) * 1000
      ) / 1000
    )
    return Math.abs(effectiveHeightMm - raw.heightMm) > 1e-3
      ? { ...raw, heightMm: effectiveHeightMm }
      : raw
  }, [selectedObj])
  React.useEffect(() => {
    if (!isEditingText) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") exitTextEditor()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [isEditingText, exitTextEditor])
  const ringKind =
    selectedObj.primitiveKind === "pipe" || selectedObj.primitiveKind === "torus"
      ? selectedObj.primitiveKind
      : null
  const ringDimensions =
    ringKind === "torus"
      ? selectedObj.torusDimensions ?? DEFAULT_TORUS_DIMENSIONS
      : selectedObj.pipeDimensions ?? DEFAULT_PIPE_DIMENSIONS
  const edgeKind = primitiveSupportsEdgeBevel(selectedObj.primitiveKind)
    ? selectedObj.primitiveKind
    : null
  const edgeTreatment = readPrimitiveEdgeTreatment(selectedObj)
  const edgeSizeMm = readPrimitiveEdgeSizeMm(selectedObj)
  const edgeDimensionsMm = {
    x: selectedObj.baseDim.x * selectedObj.scale.sx * 10,
    y: selectedObj.baseDim.y * selectedObj.scale.sy * 10,
    z: selectedObj.baseDim.z * selectedObj.scale.sz * 10,
  }
  const scaleBaseDim = selectedObj.baseDim
  const prismWalls = selectedObj.prismWalls ?? DEFAULT_PRISM_WALLS

  React.useEffect(() => {
    ringEditSessionRef.current = null
    edgeEditSessionRef.current = null
  }, [lengthUnit])

  React.useEffect(() => {
    if (ringEditSessionRef.current === selectedObj.id) return
    setRingInputs({
      outerDiameter: String(
        fmt(lengthToDisplay(ringDimensions.outerDiameterMm / 10, lengthUnit))
      ),
      holeDiameter: String(
        fmt(lengthToDisplay(ringDimensions.holeDiameterMm / 10, lengthUnit))
      ),
    })
  }, [
    selectedObj.id,
    selectedObj.primitiveKind,
    ringDimensions.outerDiameterMm,
    ringDimensions.holeDiameterMm,
    lengthUnit,
  ])

  React.useEffect(() => {
    if (edgeEditSessionRef.current === selectedObj.id) return
    setEdgeSizeInput(fmt(lengthToDisplay(edgeSizeMm / 10, lengthUnit)))
  }, [
    selectedObj.id,
    selectedObj.primitiveKind,
    edgeSizeMm,
    edgeTreatment,
    lengthUnit,
  ])

  React.useEffect(() => {
    if (prismEditSessionRef.current === selectedObj.id) return
    setPrismWallsInput(String(prismWalls))
  }, [
    selectedObj.id,
    selectedObj.primitiveKind,
    prismWalls,
    lengthUnit,
  ])

  React.useEffect(() => {
    setSnapStepInput(fmt(lengthToDisplay(snapStepMm / 10, lengthUnit)))
  }, [snapStepMm, lengthUnit])

  React.useEffect(() => {
    if (inflateEditSessionRef.current === selectedObj.id) return
    setInflateInput((selectedObj.inflateMm ?? 0).toFixed(2))
  }, [selectedObj.id, selectedObj.inflateMm])

  React.useEffect(() => {
    if (hollowEditSessionRef.current === `${selectedObj.id}:active`) return
    setWallInput((selectedObj.hollowMm ?? 0).toFixed(2))
    setOpenTop(selectedObj.hollowOpenTop ?? false)
    setOpenBottom(selectedObj.hollowOpenBottom ?? false)
    setOpenTopMm(
      selectedObj.hollowOpenTopMm ?? defaultOpenOffsetMm(selectedObj, "top")
    )
    setOpenBottomMm(
      selectedObj.hollowOpenBottomMm ?? defaultOpenOffsetMm(selectedObj, "bottom")
    )
  }, [
    selectedObj.id,
    selectedObj.hollowMm,
    selectedObj.hollowOpenTop,
    selectedObj.hollowOpenBottom,
    selectedObj.hollowOpenTopMm,
    selectedObj.hollowOpenBottomMm,
  ])

  React.useEffect(() => {
    setShowRemeshReset(remeshRestoreRef.current?.objectId === selectedObj.id)
    setShowPolishReset(polishRestoreRef.current?.objectId === selectedObj.id)
  }, [selectedObj.id])

  React.useEffect(() => {
    return () => {
      if (hollowFrameRef.current != null) {
        window.cancelAnimationFrame(hollowFrameRef.current)
      }
    }
  }, [])

  const cancelHollowPreview = () => {
    if (hollowFrameRef.current != null) {
      window.cancelAnimationFrame(hollowFrameRef.current)
      hollowFrameRef.current = null
    }
    hollowWorkerTaskRef.current?.cancel()
    hollowWorkerTaskRef.current = null
    hollowJobRef.current = null
    setHollowBusy(null)
  }

  const revertPendingHollow = React.useCallback(
    (id: string) => {
      const map = hollowPendingRestoreRef.current
      const snap = map.get(id)
      if (!snap) return
      patchObject(id, (object) => restoreFromMeshOp(object, snap), false)
      disposeMeshOpRestore(snap)
      map.delete(id)
      if (hollowAutoStartRef.current === id) {
        hollowAutoStartRef.current = null
      }
    },
    [patchObject]
  )

  const revertAllPendingHollows = React.useCallback(() => {
    for (const id of [...hollowPendingRestoreRef.current.keys()]) {
      revertPendingHollow(id)
    }
  }, [revertPendingHollow])

  const runHollowPreview = (
    id: string,
    thickness: number,
    cutTop: boolean,
    cutBottom: boolean,
    cutTopMm = openTopMm,
    cutBottomMm = openBottomMm
  ) => {
    hollowWorkerTaskRef.current?.cancel()
    hollowWorkerTaskRef.current = null

    if (thickness < 0.05) {
      const pending = hollowPendingRestoreRef.current
      const snap = pending.get(id)
      patchObject(
        id,
        (object) => applyHollowModifier(object, 0, cutTop, cutBottom, cutTopMm, cutBottomMm).object,
        false
      )
      if (snap) {
        disposeMeshOpRestore(snap)
        pending.delete(id)
      }
      setHollowMessage(null)
      return
    }

    const baseGeom = selectedObj.hollowBaseGeometry ?? selectedObj.geometry
    if (selectedObj.id === id) {
      const pending = hollowPendingRestoreRef.current
      if (!pending.has(id)) {
        pending.set(id, captureMeshOpRestore(selectedObj))
      }
      const roundedThickness = Math.round(thickness * 100) / 100
      const roundedTopMm = Math.round(cutTopMm * 100) / 100
      const roundedBottomMm = Math.round(cutBottomMm * 100) / 100
      setHollowMessage(null)
      const startedAt = performance.now()
      setHollowBusy({ progress: 0.05, startedAt })
      const task = createGroupCsgTask(
        {
          type: "hollow",
          geometry: packGeometry(baseGeom),
          scale: { ...selectedObj.scale },
          rot: { ...selectedObj.rot },
          thicknessMm: roundedThickness,
          openTop: SHOW_OPEN_FACES && cutTop,
          openBottom: SHOW_OPEN_FACES && cutBottom,
          openTopMm: roundedTopMm,
          openBottomMm: roundedBottomMm,
          tryFastCore:
            !hasCurvedDeform(selectedObj.deform) &&
            Boolean(
              selectedObj.primitiveKind || (selectedObj.bevelModifiers?.length ?? 0) > 0
            ),
        },
        (progress) =>
          setHollowBusy((cur) =>
            cur && cur.startedAt === startedAt
              ? { ...cur, progress: Math.max(cur.progress, progress) }
              : cur
          )
      )
      hollowWorkerTaskRef.current = task
      task.promise
        .then(({ geometry, partCount }) => {
          if (hollowWorkerTaskRef.current !== task) {
            geometry.dispose()
            return
          }
          hollowWorkerTaskRef.current = null
          setHollowBusy(null)
          patchObject(
            id,
            (object) => ({
              ...object,
              geometry,
              hollowBaseGeometry: baseGeom,
              hollowMm: roundedThickness,
              hollowOpenTop: SHOW_OPEN_FACES && cutTop,
              hollowOpenBottom: SHOW_OPEN_FACES && cutBottom,
              hollowOpenTopMm: SHOW_OPEN_FACES && cutTop ? roundedTopMm : undefined,
              hollowOpenBottomMm: SHOW_OPEN_FACES && cutBottom ? roundedBottomMm : undefined,
              partCount,
              baseDim: baseDimCmFromGeometry(geometry),
            }),
            false
          )
          setHollowMessage(null)
        })
        .catch((err: unknown) => {
          if (hollowWorkerTaskRef.current === task) {
            hollowWorkerTaskRef.current = null
            setHollowBusy(null)
          }
          if (err instanceof Error && err.name === "AbortError") return
          setHollowMessage({
            text: err instanceof Error ? err.message : "Hollow failed.",
            error: true,
          })
        })
      return
    }

    let message: { text: string; error: boolean } | null = null
    patchObject(
      id,
      (object) => {
        if (thickness >= 0.05) {
          const pending = hollowPendingRestoreRef.current
          if (!pending.has(id)) {
            pending.set(id, captureMeshOpRestore(object))
          }
        }
        const result = applyHollowModifier(
          object,
          thickness,
          SHOW_OPEN_FACES && cutTop,
          SHOW_OPEN_FACES && cutBottom,
          cutTopMm,
          cutBottomMm
        )
        if (result.error) {
          message = { text: result.error, error: true }
        } else if (
          result.wallThicknessMm > 0 &&
          result.wallThicknessMm < thickness - 0.049
        ) {
          message = {
            text: `Thickness reduced to ${result.wallThicknessMm.toFixed(2)} mm so the cavity stays open.`,
            error: false,
          }
        }
        return result.object
      },
      false
    )
    setHollowMessage(message)
  }

  const queueHollowPreview = (
    id: string,
    thickness: number,
    cutTop: boolean,
    cutBottom: boolean,
    cutTopMm = openTopMm,
    cutBottomMm = openBottomMm
  ) => {
    hollowJobRef.current = {
      id,
      thickness,
      openTop: cutTop,
      openBottom: cutBottom,
      openTopMm: cutTopMm,
      openBottomMm: cutBottomMm,
    }
    if (hollowFrameRef.current != null) return
    hollowFrameRef.current = window.requestAnimationFrame(() => {
      hollowFrameRef.current = null
      const job = hollowJobRef.current
      hollowJobRef.current = null
      if (!job) return
      runHollowPreview(
        job.id,
        job.thickness,
        job.openTop,
        job.openBottom,
        job.openTopMm,
        job.openBottomMm
      )
    })
  }

  const beginHollowEdit = (id: string) => {
    hollowSuppressedRef.current.delete(id)
    const first = hollowEditSessionRef.current !== `${id}:active`
    if (first) hollowEditSessionRef.current = `${id}:active`
    return first
  }

  React.useEffect(() => {
    if (toolMode !== "hollow") {
      hollowAutoStartRef.current = null
      return
    }
    if (!isSingleMeshSelected) return
    const id = selectedObj.id
    if (hollowSuppressedRef.current.has(id) || hollowActive) return
    if (hollowEditSessionRef.current === `${id}:active`) return
    setWallInput("0.00")
  }, [toolMode, selectedObj.id, isSingleMeshSelected, hollowActive])

  React.useEffect(() => {
    if (!inspectorCollapsed) setInspectorHintFlash(false)
  }, [inspectorCollapsed])

  React.useEffect(() => {
    const prev = prevInspectorHintToolRef.current
    prevInspectorHintToolRef.current = toolMode
    if (
      !inspectorCollapsed ||
      toolMode === prev ||
      !isInspectorHintToolMode(toolMode)
    ) {
      return
    }
    setInspectorHintFlash(true)
    const timer = window.setTimeout(() => setInspectorHintFlash(false), PANEL_HINT_FLASH_MS)
    return () => window.clearTimeout(timer)
  }, [toolMode, inspectorCollapsed])

  React.useEffect(() => {
    const prev = prevToolModeRef.current
    prevToolModeRef.current = toolMode
    if (prev === "hollow" && toolMode !== "hollow") {
      cancelHollowPreview()
      for (const snap of hollowPendingRestoreRef.current.values()) {
        disposeMeshOpRestore(snap)
      }
      hollowPendingRestoreRef.current.clear()
      hollowEditSessionRef.current = null
      hollowAutoStartRef.current = null
      hollowSuppressedRef.current.clear()
    }
  }, [toolMode])

  React.useEffect(() => {
    if (toolMode !== "hollow") return
    const keep = new Set(selectedIds)
    for (const [id, snap] of [...hollowPendingRestoreRef.current.entries()]) {
      if (!keep.has(id)) {
        disposeMeshOpRestore(snap)
        hollowPendingRestoreRef.current.delete(id)
      }
    }
  }, [selectedIds, toolMode])

  const getScaleEditStart = () => {
    if (scaleEditStartRef.current?.objectId === selectedObj.id) {
      return scaleEditStartRef.current.scale
    }
    const scale = { ...selectedObj.scale }
    scaleEditStartRef.current = { objectId: selectedObj.id, scale }
    return scale
  }

  const updateRingDimension = (
    field: keyof PipeDimensions,
    input: HTMLInputElement,
    reportInvalid = false
  ): boolean => {
    if (!ringKind) return false
    const parsed = Number(input.value.replace(",", "."))
    const valueMm = Math.round(lengthFromDisplay(parsed, lengthUnit) * 1000) / 100
    const nextDimensions = {
      ...ringDimensions,
      [field]: valueMm,
    }
    const valid =
      Number.isFinite(parsed) &&
      valueMm > 0 &&
      nextDimensions.outerDiameterMm - nextDimensions.holeDiameterMm >= 1
    input.setCustomValidity(
      valid
        ? ""
        : field === "outerDiameterMm"
          ? "Outer diameter must be at least 1 mm larger than the hole."
          : "Hole must be at least 1 mm smaller than the outer diameter."
    )
    if (!valid) {
      if (reportInvalid) input.reportValidity()
      return false
    }

    input.setCustomValidity("")
    const unchanged =
      Math.abs(
        nextDimensions.outerDiameterMm - ringDimensions.outerDiameterMm
      ) < 1e-6 &&
      Math.abs(nextDimensions.holeDiameterMm - ringDimensions.holeDiameterMm) <
        1e-6
    if (unchanged) return true

    const geometry =
      ringKind === "pipe"
        ? createPrimitiveGeometry("pipe", { pipeDimensions: nextDimensions })
        : createPrimitiveGeometry("torus", { torusDimensions: nextDimensions })
    geometry.computeBoundingBox()
    const bounds = geometry.boundingBox
    if (!bounds || bounds.isEmpty()) {
      geometry.dispose()
      throw new Error(`${ringKind} geometry has no measurable bounds.`)
    }
    const applyModifiersOnBase = (object: SceneObject, baseGeometry: THREE.BufferGeometry): SceneObject => {
      let next: SceneObject = {
        ...object,
        geometry: baseGeometry,
        inflateBaseGeometry: undefined,
        deformBaseGeometry: undefined,
        hollowBaseGeometry: undefined,
      }
      if (object.inflateMm) {
        next = applyInflateModifier(
          { ...next, inflateMm: undefined, inflateBaseGeometry: undefined },
          object.inflateMm
        )
      }
      if (object.deform) {
        next = applyDeformModifier(
          { ...next, deform: undefined, deformBaseGeometry: undefined },
          object.deform
        )
      }
      return next
    }
    const recordHistory = ringEditSessionRef.current !== selectedObj.id
    patchObject(
      selectedObj.id,
      (object) =>
        object.primitiveKind === ringKind
          ? applyModifiersOnBase(
              {
                ...object,
                ...(ringKind === "pipe"
                  ? { pipeDimensions: nextDimensions }
                  : { torusDimensions: nextDimensions }),
                baseDim: {
                  x: (bounds.max.x - bounds.min.x) / 10,
                  y: (bounds.max.y - bounds.min.y) / 10,
                  z: (bounds.max.z - bounds.min.z) / 10,
                },
              },
              geometry
            )
          : object,
      recordHistory
    )
    ringEditSessionRef.current = selectedObj.id
    return true
  }

  const updateEdgeSize = (
    input: HTMLInputElement,
    reportInvalid = false
  ): boolean => {
    if (!edgeKind) return false
    const parsed = Number(input.value.replace(",", "."))
    const sizeMm = Math.round(lengthFromDisplay(parsed, lengthUnit) * 1000) / 100
    const maxSizeMm = Math.max(
      0.1,
      Math.min(edgeDimensionsMm.x, edgeDimensionsMm.y, edgeDimensionsMm.z) / 2 -
        0.1
    )
    const valid =
      Number.isFinite(parsed) && sizeMm >= 0.5 && sizeMm <= maxSizeMm
    input.setCustomValidity(
      valid
        ? ""
        : `Edge size must be between 0.5 and ${fmt(lengthToDisplay(maxSizeMm / 10, lengthUnit))} ${lengthUnit}.`
    )
    if (!valid) {
      if (reportInvalid) input.reportValidity()
      return false
    }

    input.setCustomValidity("")
    if (Math.abs(sizeMm - edgeSizeMm) < 1e-6) return true
    const geometry =
      edgeTreatment === "none"
        ? undefined
        : createScaledEdgeGeometry(
            edgeKind,
            selectedObj.baseDim,
            selectedObj.scale,
            sizeMm,
            edgeTreatment,
            edgeKind === "prism" ? { prismWalls } : undefined
          )
    const recordHistory = edgeEditSessionRef.current !== selectedObj.id
    patchObject(
      selectedObj.id,
      (object) =>
        object.primitiveKind === edgeKind
          ? {
              ...object,
              ...primitiveEdgeStatePatch(edgeKind, edgeTreatment, sizeMm),
              ...(geometry ? { geometry } : {}),
            }
          : object,
      recordHistory
    )
    edgeEditSessionRef.current = selectedObj.id
    return true
  }

  const updateEdgeTreatment = (treatment: BoxEdgeTreatment) => {
    if (!edgeKind || edgeTreatment === treatment) return
    const dimMm = {
      x: selectedObj.baseDim.x * 10,
      y: selectedObj.baseDim.y * 10,
      z: selectedObj.baseDim.z * 10,
    }
    const geometry =
      treatment === "none"
        ? createPrimitiveGeometry(edgeKind, {
            dimMm,
            ...(edgeKind === "prism" ? { prismWalls } : {}),
          })
        : createScaledEdgeGeometry(
            edgeKind,
            selectedObj.baseDim,
            selectedObj.scale,
            edgeSizeMm,
            treatment,
            edgeKind === "prism" ? { prismWalls } : undefined
          )
    patchObject(selectedObj.id, (object) => {
      if (object.primitiveKind !== edgeKind) return object
      let next: SceneObject = {
        ...object,
        geometry,
        inflateBaseGeometry: undefined,
        deformBaseGeometry: undefined,
        hollowBaseGeometry: undefined,
        ...primitiveEdgeStatePatch(edgeKind, treatment, edgeSizeMm),
      }
      if (object.inflateMm) {
        next = applyInflateModifier(
          { ...next, inflateMm: undefined, inflateBaseGeometry: undefined },
          object.inflateMm
        )
      }
      if (object.deform) {
        next = applyDeformModifier(
          { ...next, deform: undefined, deformBaseGeometry: undefined },
          object.deform
        )
      }
      return next
    })
    edgeEditSessionRef.current = null
  }

  const updatePrismWalls = (
    input: HTMLInputElement | number,
    reportInvalid = false
  ): boolean => {
    const walls = typeof input === "number" ? input : Number(input.value)
    const valid = Number.isInteger(walls) && walls >= 3 && walls <= 64
    if (typeof input !== "number") {
      input.setCustomValidity(
        valid ? "" : "Walls must be a whole number between 3 and 64."
      )
    }
    if (!valid) {
      if (reportInvalid && typeof input !== "number") input.reportValidity()
      return false
    }

    if (typeof input !== "number") input.setCustomValidity("")
    setPrismWallsInput(String(walls))
    if (walls === prismWalls) return true
    const edgeActive =
      readPrimitiveEdgeTreatment(selectedObj) === "fillet" ||
      readPrimitiveEdgeTreatment(selectedObj) === "chamfer"
    const geometry = edgeActive
      ? createScaledEdgeGeometry(
          "prism",
          selectedObj.baseDim,
          selectedObj.scale,
          readPrimitiveEdgeSizeMm(selectedObj),
          readPrimitiveEdgeTreatment(selectedObj) as "fillet" | "chamfer",
          { prismWalls: walls }
        )
      : createPrimitiveGeometry("prism", { prismWalls: walls })
    geometry.computeBoundingBox()
    const bounds = geometry.boundingBox
    if (!bounds || bounds.isEmpty()) {
      geometry.dispose()
      throw new Error("Hex prism geometry has no measurable bounds.")
    }
    const recordHistory = prismEditSessionRef.current !== selectedObj.id
    patchObject(
      selectedObj.id,
      (object) => {
        if (object.primitiveKind !== "prism") return object
        let next: SceneObject = {
          ...object,
          geometry,
          inflateBaseGeometry: undefined,
          deformBaseGeometry: undefined,
          hollowBaseGeometry: undefined,
          prismWalls: walls,
          baseDim: {
            x: (bounds.max.x - bounds.min.x) / 10,
            y: (bounds.max.y - bounds.min.y) / 10,
            z: (bounds.max.z - bounds.min.z) / 10,
          },
        }
        if (object.inflateMm) {
          next = applyInflateModifier(
            { ...next, inflateMm: undefined, inflateBaseGeometry: undefined },
            object.inflateMm
          )
        }
        if (object.deform) {
          next = applyDeformModifier(
            { ...next, deform: undefined, deformBaseGeometry: undefined },
            object.deform
          )
        }
        return next
      },
      recordHistory
    )
    prismEditSessionRef.current = selectedObj.id
    return true
  }

  const patchTextData = (
    partial: Partial<NonNullable<SceneObject["textData"]>>,
    recordHistory = textEditSessionRef.current !== selectedObj.id
  ) => {
    if (!textSettings) return
    applyTextShapeData(
      selectedObj.id,
      { ...textSettings, ...partial },
      recordHistory
    )
    textEditSessionRef.current = selectedObj.id
  }

  React.useEffect(() => {
    const closePopovers = (event: PointerEvent) => {
      if (panelRef.current?.contains(event.target as Node)) return
      if (appearancePopoverRef.current?.contains(event.target as Node)) return
      if (appearanceColorPickingRef.current) {
        appearanceColorPickingRef.current = false
        colorEditSessionRef.current = null
        return
      }
      setAppearanceOpen(false)
    }
    document.addEventListener("pointerdown", closePopovers)
    return () => document.removeEventListener("pointerdown", closePopovers)
  }, [])

  const updateAppearancePopoverPosition = React.useCallback(() => {
    const anchor = appearanceAnchorRef.current
    const popover = appearancePopoverRef.current
    if (!anchor || !popover) return

    const anchorRect = anchor.getBoundingClientRect()
    const popoverRect = popover.getBoundingClientRect()
    const margin = 14

    let top = anchorRect.bottom + 6
    if (top + popoverRect.height > window.innerHeight - margin) {
      const aboveTop = anchorRect.top - popoverRect.height - 6
      top =
        aboveTop >= margin
          ? aboveTop
          : Math.max(margin, window.innerHeight - margin - popoverRect.height)
    }

    const maxLeft = Math.max(margin, window.innerWidth - margin - popoverRect.width)
    const desiredLeft = anchorRect.right - popoverRect.width
    const left = Math.min(Math.max(margin, desiredLeft), maxLeft)

    setAppearancePopoverPos((prev) =>
      prev && prev.left === left && prev.top === top ? prev : { left, top }
    )
  }, [])

  React.useLayoutEffect(() => {
    if (!appearanceOpen) {
      setAppearancePopoverPos(null)
      return
    }
    updateAppearancePopoverPosition()
    window.addEventListener("scroll", updateAppearancePopoverPosition, true)
    window.addEventListener("resize", updateAppearancePopoverPosition)
    return () => {
      window.removeEventListener("scroll", updateAppearancePopoverPosition, true)
      window.removeEventListener("resize", updateAppearancePopoverPosition)
    }
  }, [
    appearanceOpen,
    inspectorCollapsed,
    selectedObj.id,
    selectedObj.isHole,
    selectedObj.vectorData,
    isEditingText,
    updateAppearancePopoverPosition,
  ])

  const commitScaleAxis = (
    ax: "x" | "y" | "z",
    raw: string,
    fine: boolean
  ) => {
    const num = parseFloat(raw.replace(",", "."))
    if (!Number.isFinite(num) || num <= 0) return
    const k = `s${ax}` as "sx" | "sy" | "sz"
    const sizeCm =
      scaleUnit === "%"
        ? (num / 100) * scaleBaseDim[ax]
        : lengthFromDisplay(num, scaleUnit)
    const snappedCm =
      fine || !snapEnabled ? sizeCm : snapPositiveCm(sizeCm, snapStepMm / 10)
    const targetScale = snappedCm / scaleBaseDim[ax]
    if (lockProp) {
      const startScale = getScaleEditStart()
      const factor = targetScale / startScale[k]
      const nextScale = {
        sx: startScale.sx * factor,
        sy: startScale.sy * factor,
        sz: startScale.sz * factor,
      }
      setDimInputs({
        x: fmtTransform(scaleSizeToDisplay(scaleBaseDim.x * nextScale.sx, scaleBaseDim.x, scaleUnit)),
        y: fmtTransform(scaleSizeToDisplay(scaleBaseDim.y * nextScale.sy, scaleBaseDim.y, scaleUnit)),
        z: fmtTransform(scaleSizeToDisplay(scaleBaseDim.z * nextScale.sz, scaleBaseDim.z, scaleUnit)),
      })
      patchObject(selectedObj.id, (o) => ({
        ...o,
        scale: nextScale,
      }))
    } else {
      setDimInputs((p) => ({
        ...p,
        [ax]: fmtTransform(
          scaleSizeToDisplay(
            scaleBaseDim[ax] * targetScale,
            scaleBaseDim[ax],
            scaleUnit
          )
        ),
      }))
      patchObject(selectedObj.id, (o) => ({
        ...o,
        scale: { ...o.scale, [k]: targetScale },
      }))
    }
  }

  const commitPosAxis = (ax: "x" | "y" | "z", raw: string, fine: boolean) => {
    const num = parseFloat(raw.replace(",", "."))
    if (!Number.isFinite(num)) return
    const cm = lengthFromDisplay(num, lengthUnit)
    const snapped = fine || !snapEnabled ? cm : snapCm(cm, snapStepMm / 10)
    setPosInputs((p) => ({
      ...p,
      [ax]: fmtTransform(lengthToDisplay(snapped, lengthUnit)),
    }))
    patchObject(selectedObj.id, (o) => ({
      ...o,
      pos: { ...o.pos, [ax]: snapped },
    }))
  }

  const commitRotAxis = (ax: "x" | "y" | "z", raw: string) => {
    const num = parseFloat(raw.replace(",", "."))
    if (!Number.isFinite(num)) {
      setRotInputs((p) => ({
        ...p,
        [ax]: fmt(wrapRotationDegrees(selectedObj.rot[ax])),
      }))
      return
    }
    const rotation = wrapRotationDegrees(num)
    setRotInputs((p) => ({ ...p, [ax]: fmt(rotation) }))
    patchObject(selectedObj.id, (o) =>
      rotateObjectAroundCenter(o, { ...o.rot, [ax]: rotation })
    )
  }

  return (
    <div
      ref={panelRef}
      className={`adivi-inspector-panel${inspectorCollapsed ? " adivi-inspector-panel-collapsed" : " adivi-inspector-panel-expanded"}${inspectorHintFlash ? " adivi-panel-hint-flash" : ""}${objectsCollapsed ? "" : " adivi-mobile-objects-open"}`}
      style={{
        ...glass,
        position: "absolute",
        top: topOffset,
        right: 14,
        width: inspectorCollapsed ? undefined : inspectorPanelWidth,
        maxWidth: "calc(100vw - 28px)",
        maxHeight:
          inspectorDesktopHeight !== null
            ? `min(${inspectorDesktopHeight}px, calc(100dvh - ${topOffset + 62}px))`
            : `calc(100dvh - ${topOffset + 62}px)`,
        borderRadius: radius,
        padding: inspectorCollapsed ? 11 : "11px 3px 4px 11px",
        display: "flex",
        flexDirection: "column",
        gap: inspectorCollapsed ? 0 : 16,
        zIndex: 13,
        "--adivi-mobile-panel-height": `${inspectorListHeight}px`,
      } as React.CSSProperties}
    >
      <div
        style={{
          position: "relative",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexShrink: 0,
          paddingRight: inspectorCollapsed ? 0 : 8,
        }}
      >
        <button
          type="button"
          title={
            inspectorCollapsed
              ? selectedIds.length > 1
                ? t("inspector.panel.expandAlign", { count: selectedIds.length })
                : t("inspector.panel.expandMesh")
              : selectedIds.length > 1
                ? t("inspector.panel.collapseAlign", { count: selectedIds.length })
                : t("inspector.panel.collapseMesh")
          }
          aria-label={
            inspectorCollapsed
              ? selectedIds.length > 1
                ? t("inspector.panel.expandAlign", { count: selectedIds.length })
                : t("inspector.panel.expandMesh")
              : selectedIds.length > 1
                ? t("inspector.panel.collapseAlign", { count: selectedIds.length })
                : t("inspector.panel.collapseMesh")
          }
          onClick={() => setInspectorCollapsed((v) => !v)}
          style={{
            background: "none",
            border: "none",
            color: "#94A3B8",
            fontFamily: "inherit",
            fontSize: 12.5,
            fontWeight: 700,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "flex-start",
            flex: 1,
            minWidth: 0,
            gap: 5,
            padding: 0,
            cursor: "pointer",
          }}
        >
           <span style={{ display: "inline-flex", flexShrink: 0 }}>
             <Icon
               name={isEditingText ? "textShape" : inspectorPanelToolIcon(toolMode)}
               size={16}
             />
           </span>
           <span
             style={{
               fontSize: 12.5,
               fontWeight: 700,
               color: "#94A3B8",
               lineHeight: "16px",
               minWidth: 0,
               overflow: "hidden",
               textOverflow: "ellipsis",
               whiteSpace: "nowrap",
             }}
           >
             {isEditingText
               ? t("transform.text")
               : toolMode === "move"
                 ? t("transform.move")
                 : toolMode === "rotate"
                   ? t("transform.rotate")
                   : toolMode === "scale"
                     ? t("transform.scale")
                     : toolMode === "measure"
                       ? t("transform.measure")
                       : toolMode === "inflate"
                         ? t("transform.inflate")
                         : toolMode === "hollow"
                           ? t("transform.hollow")
                           : toolMode === "deform"
                             ? t("transform.deform")
                             : toolMode === "cut"
                               ? t("transform.cut")
                               : toolMode === "bevel"
                                 ? t("transform.bevel")
                                 : t("transform.transform")}
          </span>
          <span style={{ display: "inline-flex", flexShrink: 0 }}>
            <Icon
              name={inspectorCollapsed ? "chevron-right" : "chevron-down"}
              size={13}
            />
          </span>
        </button>

        {!isEditingText && !selectedObj.vectorData && (
          <div ref={appearanceAnchorRef} style={{ flexShrink: 0 }}>
            <AppearanceAddHoleRow
              rSm={rSm}
              accentBorder={accentBorder}
              appearanceColor={appearanceColor}
              appearanceMaterialType={selectedObj.materialType}
              isAssembly={selectedObj.isAssembly}
              isHole={selectedObj.isHole}
              showLabels={false}
              compact
              onSelectKind={(kind) => {
                if (kind === "solid") {
                  if (selectedObj.isHole) {
                    patchSelected((o) => ({ ...o, isHole: false }))
                  }
                } else {
                  if (!selectedObj.isHole) {
                    patchSelected((o) => ({ ...o, isHole: true }))
                  }
                  setAppearanceOpen(false)
                }
              }}
              onSolidIconClick={() => {
                setAppearanceOpen((open) => !open)
              }}
            />
          </div>
        )}
      </div>

      {!isEditingText && !selectedObj.vectorData && appearanceOpen &&
        createPortal(
          <div
            ref={appearancePopoverRef}
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            style={{
              ...appearanceInspectorColorPopoverStyle(glass, rSm),
              left: appearancePopoverPos?.left ?? -9999,
              top: appearancePopoverPos?.top ?? -9999,
              visibility: appearancePopoverPos ? "visible" : "hidden",
            }}
          >
            <AppearanceColorPopoverPanel
              accent={accent}
              accentBorder={accentBorder}
              appearanceColor={appearanceColor}
              appearanceOpacity={appearanceOpacity}
              appearanceMaterialType={selectedObj.materialType}
              isHole={selectedObj.isHole}
              isAssembly={selectedObj.isAssembly}
              applyAppearanceLive={applyAppearanceLive}
              startColorEdit={startColorEdit}
              appearanceColorPickingRef={appearanceColorPickingRef}
              appearanceLiveRef={appearanceLiveRef}
              colorEditSessionRef={colorEditSessionRef}
            />
          </div>,
          document.body
        )}

      {!inspectorCollapsed && (
        <div
          ref={scrollRef}
          className="adivi-inspector-scroll"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 12,
            flex: "1 1 auto",
            minHeight: 0,
            overflowY: "auto",
            overscrollBehavior: "contain",
            paddingTop: 8,
            paddingBottom: 8,
            paddingRight: 6,
          }}
        >
      {isEditingText && textSettings && (
        <TextEditorSection
          selectedObj={selectedObj}
          textSettings={textSettings}
          lengthUnit={lengthUnit}
          rSm={rSm}
          accentBorder={accentBorder}
          appearanceColor={appearanceColor}
          patchObject={patchObject}
          patchTextData={patchTextData}
          syncTextObjectNameFromContent={syncTextObjectNameFromContent}
          textEditSessionRef={textEditSessionRef}
          textContentEditStartRef={textContentEditStartRef}
        />
      )}

      {!inspectorCollapsed && !isEditingText && selectedObj.vectorData && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            paddingBottom: 2,
          }}
        >
          <div style={sectionHead}>
            <span style={sectionTitle}>{t("inspector.vector.title")}</span>
            <Icon name="vector" size={14} />
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <button
              type="button"
              onClick={() => patchObject(selectedObj.id, (object) => {
                if (!object.vectorData) return object
                const vectorData = { ...object.vectorData, style: "fill" as const }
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
              })}
              style={{
                height: 30,
                borderRadius: rSm,
                border: selectedObj.vectorData.style === "fill"
                  ? `1px solid ${accentBorder}`
                  : "1px solid rgba(255,255,255,0.12)",
                background: selectedObj.vectorData.style === "fill"
                  ? "rgba(13,148,136,0.18)"
                  : "rgba(255,255,255,0.04)",
                color: "#F8FAFC",
                fontSize: 11.5,
                cursor: "pointer",
              }}
            >
              {t("inspector.vector.shape")}
            </button>
            <button
              type="button"
              onClick={() => patchObject(selectedObj.id, (object) => {
                if (!object.vectorData) return object
                const vectorData = { ...object.vectorData, style: "outline" as const }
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
              })}
              style={{
                height: 30,
                borderRadius: rSm,
                border: selectedObj.vectorData.style === "outline"
                  ? `1px solid ${accentBorder}`
                  : "1px solid rgba(255,255,255,0.12)",
                background: selectedObj.vectorData.style === "outline"
                  ? "rgba(13,148,136,0.18)"
                  : "rgba(255,255,255,0.04)",
                color: "#F8FAFC",
                fontSize: 11.5,
                cursor: "pointer",
              }}
            >
              {t("inspector.vector.border")}
            </button>
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#CBD5E1" }}>
              <span>{t("inspector.vector.borderWidth")}</span>
              <strong style={{ color: accentBorder }}>{fmt(selectedObj.vectorData.borderWidthMm)} mm</strong>
            </span>
            <input
              type="range"
              min={0.2}
              max={10}
              step={0.2}
              value={selectedObj.vectorData.borderWidthMm}
              disabled={selectedObj.vectorData.style !== "outline"}
              onChange={(event) =>
                patchObject(selectedObj.id, (object) => {
                  if (!object.vectorData) return object
                  const vectorData = {
                    ...object.vectorData,
                    borderWidthMm: Number(event.currentTarget.value),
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
              style={{
                width: "100%",
                accentColor: accent,
                ...rangePctStyle(selectedObj.vectorData.borderWidthMm, 0.2, 10),
              }}
            />
          </label>
          {selectedObj.vectorData.style === "outline" && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 5 }}>
              {(["inside", "center", "outside"] as const).map((alignment) => (
                <button
                  key={alignment}
                  type="button"
                  onClick={() =>
                    patchObject(selectedObj.id, (object) => {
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
                  style={{
                    height: 28,
                    borderRadius: rSm,
                    border: selectedObj.vectorData?.borderAlignment === alignment
                      ? `1px solid ${accentBorder}`
                      : "1px solid rgba(255,255,255,0.12)",
                    background: selectedObj.vectorData?.borderAlignment === alignment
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
          )}
        </div>
      )}

      {!inspectorCollapsed && !isEditingText && toolMode === "inflate" && (
        <InflateSection
          selectedObj={selectedObj}
          isSingleMeshSelected={isSingleMeshSelected}
          rSm={rSm}
          glass={glass}
          accent={accent}
          accentBorder={accentBorder}
          appearanceColor={appearanceColor}
          appearanceOpacity={appearanceOpacity}
          appearanceOpen={appearanceOpen}
          setAppearanceOpen={setAppearanceOpen}
          applyAppearanceLive={applyAppearanceLive}
          startColorEdit={startColorEdit}
          appearanceColorPickingRef={appearanceColorPickingRef}
          appearanceLiveRef={appearanceLiveRef}
          colorEditSessionRef={colorEditSessionRef}
          inflateInput={inflateInput}
          setInflateInput={setInflateInput}
          inflateEditSessionRef={inflateEditSessionRef}
          onConfirmBakeModifiers={onConfirmBakeModifiers}
          patchObject={patchObject}
        />
      )}

      {!inspectorCollapsed && !isEditingText && toolMode === "hollow" && (
        <HollowSection
          selectedObj={selectedObj}
          isSingleMeshSelected={isSingleMeshSelected}
          rSm={rSm}
          glass={glass}
          accent={accent}
          accentBorder={accentBorder}
          canResetHollow={canResetHollow}
          hollowActive={hollowActive}
          wallThickness={wallThickness}
          wallInput={wallInput}
          setWallInput={setWallInput}
          openTop={openTop}
          setOpenTop={setOpenTop}
          openBottom={openBottom}
          setOpenBottom={setOpenBottom}
          openTopMm={openTopMm}
          setOpenTopMm={setOpenTopMm}
          openBottomMm={openBottomMm}
          setOpenBottomMm={setOpenBottomMm}
          hollowPreviewThickness={hollowPreviewThickness}
          hollowMessage={hollowMessage}
          hollowBusy={hollowBusy}
          setHollowMessage={setHollowMessage}
          cancelHollowPreview={cancelHollowPreview}
          revertPendingHollow={revertPendingHollow}
          beginHollowEdit={beginHollowEdit}
          queueHollowPreview={queueHollowPreview}
          runHollowPreview={runHollowPreview}
          hollowEditSessionRef={hollowEditSessionRef}
          hollowSuppressedRef={hollowSuppressedRef}
          hollowAutoStartRef={hollowAutoStartRef}
          hollowPendingRestoreRef={hollowPendingRestoreRef}
          onConfirmBakeModifiers={onConfirmBakeModifiers}
          patchObject={patchObject}
        />
      )}

      {!inspectorCollapsed && !isEditingText && toolMode === "deform" && (
        <DeformSection
          selectedObj={selectedObj}
          isSingleMeshSelected={isSingleMeshSelected}
          lengthUnit={lengthUnit}
          rSm={rSm}
          glass={glass}
          accent={accent}
          accentBorder={accentBorder}
          appearanceColor={appearanceColor}
          appearanceOpacity={appearanceOpacity}
          appearanceOpen={appearanceOpen}
          setAppearanceOpen={setAppearanceOpen}
          applyAppearanceLive={applyAppearanceLive}
          startColorEdit={startColorEdit}
          appearanceColorPickingRef={appearanceColorPickingRef}
          appearanceLiveRef={appearanceLiveRef}
          colorEditSessionRef={colorEditSessionRef}
          patchObject={patchObject}
        />
      )}

      {!inspectorCollapsed && !isEditingText && toolMode === "cut" && (
        <CutSection
          rSm={rSm}
          accent={accent}
          accentBorder={accentBorder}
          lengthUnit={lengthUnit}
          isSingleMeshSelected={isSingleMeshSelected}
          cutToolMode={cutToolMode}
          setCutToolMode={setCutToolMode}
          cutPlaneState={cutPlaneState}
          setCutPlaneState={setCutPlaneState}
          organicCutState={organicCutState}
          setOrganicCutState={setOrganicCutState}
          organicCutSelfIntersection={organicCutSelfIntersection}
          onApplyCurveCut={onApplyCurveCut}
          onResampleCurvePoints={onResampleCurvePoints}
          lineCutState={lineCutState}
          setLineCutState={setLineCutState}
          onApplyLineCut={onApplyLineCut}
          cutBoundsCm={cutBoundsCm}
          onResetCutPlane={onResetCutPlane}
          onApplyCut={onApplyCut}
          onDeleteCut={onDeleteCut}
          onInvertCut={onInvertCut}
          onDeleteCutHoverChange={onDeleteCutHoverChange}
          cutError={cutError}
          selectedObj={selectedObj ?? undefined}
          clippingPreview={clippingPreview}
          setClippingPreview={setClippingPreview}
          onConfirmBakeModifiers={onConfirmBakeModifiers}
          patchObject={patchObject}
        />
      )}

      {!inspectorCollapsed && !isEditingText && toolMode === "bevel" && bevelProps && (
        <BevelSection
          selectedObj={selectedObj}
          isSingleMeshSelected={isSingleMeshSelected}
          lengthUnit={lengthUnit}
          rSm={rSm}
          accent={accent}
          accentBorder={accentBorder}
          {...bevelProps}
        />
      )}

      {!inspectorCollapsed &&
        !isEditingText &&
        toolMode !== "inflate" &&
        toolMode !== "hollow" &&
        toolMode !== "deform" &&
        toolMode !== "cut" &&
        toolMode !== "bevel" && (
        <>
          {selectedIds.length >= 2 && (
            <AlignSection
              rSm={rSm}
              accentBorder={accentBorder}
              handleAlignSelected={handleAlignSelected}
              handleDistributeSelected={handleDistributeSelected}
              canDistribute={selectedIds.length >= 3}
              onAlignHoverChange={onAlignHoverChange}
            />
          )}

          {toolMode !== "rotate" && toolMode !== "move" && (
            <ScaleSection
              selectedObj={selectedObj}
              lockProp={lockProp}
              setLockProp={setLockProp}
              accentBorder={accentBorder}
              isScaleModified={isScaleModified}
              onAcceptScale={onAcceptScale}
              scaleUnit={scaleUnit}
              setScaleUnit={setScaleUnit}
              setLengthUnit={setLengthUnit}
              scaleBaseDim={scaleBaseDim}
              dimInputs={dimInputs}
              setDimInputs={setDimInputs}
              getScaleEditStart={getScaleEditStart}
              scaleEditStartRef={scaleEditStartRef}
              fineScaleCommitRef={fineScaleCommitRef}
              commitScaleAxis={commitScaleAxis}
              patchObject={patchObject}
            />
          )}

          {!selectedObj.vectorData && (
            <>
              {toolMode !== "rotate" && (
                <PositionSection
                  selectedObj={selectedObj}
                  lengthUnit={lengthUnit}
                  posInputs={posInputs}
                  setPosInputs={setPosInputs}
                  isPosModified={isPosModified}
                  onAcceptPos={onAcceptPos}
                  commitPosAxis={commitPosAxis}
                  finePosCommitRef={finePosCommitRef}
                  hideTopBorder={toolMode === "move" && selectedIds.length < 2}
                  patchObject={patchObject}
                />
              )}
              {toolMode !== "move" && (
                <RotationSection
                  selectedObj={selectedObj}
                  rotInputs={rotInputs}
                  setRotInputs={setRotInputs}
                  isRotModified={isRotModified}
                  onAcceptRot={onAcceptRot}
                  commitRotAxis={commitRotAxis}
                  patchObject={patchObject}
                  hideTopBorder={toolMode === "rotate"}
                />
              )}
            </>
          )}

          {toolMode === "move" &&
            arrayParams &&
            setArrayParams &&
            onApplyArray &&
            onResetArray && (
              <ArraySection
                arrayParams={arrayParams}
                setArrayParams={setArrayParams}
                onApplyArray={onApplyArray}
                onResetArray={onResetArray}
                lengthUnit={lengthUnit}
                setLengthUnit={setLengthUnit}
                snapEnabled={snapEnabled}
                snapStepMm={snapStepMm}
                rSm={rSm}
                accent={accent}
                accentBorder={accentBorder}
                canGroup={canGroupArray}
                copyCountInfo={arrayCopyInfo ?? { copies: 0, total: 0, capped: false }}
                effectiveRadiusMm={arrayCopyInfo?.effectiveRadiusMm}
                selectionSizeMm={arrayCopyInfo?.selectionSizeMm}
              />
            )}

          {toolMode === "rotate" && handleMirrorAxis && handleSymmetrizeAxis && (
            <FlipMirrorSection
              rSm={rSm}
              handleMirrorAxis={handleMirrorAxis}
              handleSymmetrizeAxis={handleSymmetrizeAxis}
              onMirrorHoverChange={onMirrorHoverChange}
              mirrorSpace={mirrorSpace}
              setMirrorSpace={setMirrorSpace}
            />
          )}

          {edgeKind && (
            <EdgeBevelSection
              selectedObj={selectedObj}
              edgeKind={edgeKind}
              edgeTreatment={edgeTreatment}
              edgeSizeMm={edgeSizeMm}
              edgeDimensionsMm={edgeDimensionsMm}
              lengthUnit={lengthUnit}
              edgeSizeInput={edgeSizeInput}
              setEdgeSizeInput={setEdgeSizeInput}
              edgeEditSessionRef={edgeEditSessionRef}
              updateEdgeTreatment={updateEdgeTreatment}
              updateEdgeSize={updateEdgeSize}
              patchObject={patchObject}
            />
          )}

          <PrimitiveDimensionsSection
            selectedObj={selectedObj}
            lengthUnit={lengthUnit}
            prismWalls={prismWalls}
            prismWallsInput={prismWallsInput}
            setPrismWallsInput={setPrismWallsInput}
            prismEditSessionRef={prismEditSessionRef}
            updatePrismWalls={updatePrismWalls}
            ringKind={ringKind}
            ringDimensions={ringDimensions}
            ringInputs={ringInputs}
            setRingInputs={setRingInputs}
            ringEditSessionRef={ringEditSessionRef}
            updateRingDimension={updateRingDimension}
          />
        </>
      )}

      {!inspectorCollapsed && !isEditingText && toolMode === "inflate" && (
        <RemeshAndMeshSection
          selectedObj={selectedObj}
          isSingleMeshSelected={isSingleMeshSelected}
          selectedTriCount={selectedTriCount}
          rSm={rSm}
          glass={glass}
          accent={accent}
          accentBorder={accentBorder}
          remeshValue={remeshValue}
          remeshInput={remeshInput}
          setRemeshInput={setRemeshInput}
          canRemesh={canRemesh}
          showRemeshReset={showRemeshReset}
          setShowRemeshReset={setShowRemeshReset}
          remeshRestoreRef={remeshRestoreRef}
          polishValue={polishValue}
          polishInput={polishInput}
          setPolishInput={setPolishInput}
          canPolish={canPolish}
          showPolishReset={showPolishReset}
          setShowPolishReset={setShowPolishReset}
          polishRestoreRef={polishRestoreRef}
          inflateEditSessionRef={inflateEditSessionRef}
          showWireframe={showWireframe}
          setShowWireframe={setShowWireframe}
          setShowQuads={setShowQuads}
          simplifyOpen={simplifyOpen}
          setSimplifyOpen={setSimplifyOpen}
          simplifyPercent={simplifyPercent}
          setSimplifyPercent={setSimplifyPercent}
          handleSimplifySelected={handleSimplifySelected}
          onConfirmBakeModifiers={onConfirmBakeModifiers}
          handleRemeshSelected={handleRemeshSelected}
          handleClayPolishSelected={handleClayPolishSelected}
          patchObject={patchObject}
        />
      )}

      {!inspectorCollapsed &&
        !isEditingText &&
        toolMode !== "move" &&
        toolMode !== "inflate" &&
        toolMode !== "hollow" &&
        toolMode !== "deform" &&
        toolMode !== "cut" &&
        toolMode !== "bevel" && (
        <SnappingSection
          snapEnabled={snapEnabled}
          setSnapEnabled={setSnapEnabled}
          snapStepMm={snapStepMm}
          setSnapStepMm={setSnapStepMm}
          snapStepInput={snapStepInput}
          setSnapStepInput={setSnapStepInput}
          lengthUnit={lengthUnit}
          accentBorder={accentBorder}
        />
      )}
        </div>
      )}

      {!inspectorCollapsed && (
        <div
          className="adivi-panel-resize-handle"
          title={t("inspector.panel.resizeVert")}
          onDoubleClick={(event) => {
            event.stopPropagation()
            if (!window.matchMedia("(max-width: 900px)").matches) {
              setInspectorDesktopHeight(null)
            }
          }}
          onPointerDown={(event) => {
            event.stopPropagation()
            const isMobile = window.matchMedia("(max-width: 900px)").matches
            const startY = event.clientY
            if (isMobile) {
              const startHeight = inspectorListHeight
              const onMove = (moveEvent: PointerEvent) => {
                const next = startHeight + (moveEvent.clientY - startY)
                setInspectorListHeight(Math.max(88, Math.min(520, next)))
              }
              const onUp = () => {
                window.removeEventListener("pointermove", onMove)
                window.removeEventListener("pointerup", onUp)
              }
              window.addEventListener("pointermove", onMove)
              window.addEventListener("pointerup", onUp)
              return
            }

            const panelEl = panelRef.current
            const scrollEl = scrollRef.current
            const startHeight = panelEl
              ? panelEl.getBoundingClientRect().height
              : inspectorListHeight
            const naturalHeight =
              panelEl && scrollEl
                ? panelEl.getBoundingClientRect().height -
                  scrollEl.clientHeight +
                  scrollEl.scrollHeight
                : Number.POSITIVE_INFINITY
            const maxViewportHeight = Math.max(
              140,
              window.innerHeight - topOffset - 14
            )
            const onMove = (moveEvent: PointerEvent) => {
              const next = startHeight + (moveEvent.clientY - startY)
              if (next >= naturalHeight - 4 && next <= maxViewportHeight) {
                setInspectorDesktopHeight(null)
                return
              }
              setInspectorDesktopHeight(
                Math.max(120, Math.min(maxViewportHeight, Math.round(next)))
              )
            }
            const onUp = () => {
              window.removeEventListener("pointermove", onMove)
              window.removeEventListener("pointerup", onUp)
            }
            window.addEventListener("pointermove", onMove)
            window.addEventListener("pointerup", onUp)
          }}
          style={{
            position: "relative",
            height: 11,
            minHeight: 11,
            marginTop: -4,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "ns-resize",
            touchAction: "none",
            zIndex: 5,
          }}
        >
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              left: 0,
              right: 0,
              top: -10,
              bottom: -10,
            }}
          />
          <div
            style={{
              width: 32,
              height: 3,
              borderRadius: 99,
              backgroundColor: "rgba(148, 163, 184, 0.36)",
            }}
          />
        </div>
      )}

      {!inspectorCollapsed && (
        <div
          className="adivi-panel-width-resize-handle"
          title={t("inspector.panel.resizeHoriz")}
          style={{ left: -5, right: "auto" }}
          onPointerDown={(event) => {
            event.stopPropagation()
            const startX = event.clientX
            const startWidth = inspectorPanelWidth
            const onMove = (moveEvent: PointerEvent) => {
              setInspectorPanelWidth(
                 Math.max(220, Math.min(520, startWidth - (moveEvent.clientX - startX)))
              )
            }
            const onUp = () => {
              window.removeEventListener("pointermove", onMove)
              window.removeEventListener("pointerup", onUp)
            }
            window.addEventListener("pointermove", onMove)
            window.addEventListener("pointerup", onUp)
          }}
        >
          <div />
        </div>
      )}
    </div>
  )
}
