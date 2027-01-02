import * as React from "react"
import { createPortal } from "react-dom"
import * as THREE from "three"
import { safeGetItemWithLegacy, safeSetItem } from "../utils/safeStorage"
import { Z } from "../styles/uiStyles"
import { isPortraitMobileViewport, useViewportLayout } from "../hooks/useViewportLayout"
import {
  DEFAULT_TEXT_SHAPE_DATA,
  isTextSceneObject,
  LengthUnit,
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
  PlaneCutConnectorState,
  Vec3,
} from "../types/editor"
import {
  remeshObject,
  clayPolishObject,
  bakeInflateModifier,
  bakeHollowModifier,
  getTriangleCount,
} from "../three/geometryOps"
import { bakeClipPlane } from "../three/clipBake"
import { injectFontFaces, loadTextFont } from "../three/textShape"
import { fmt } from "../utils/format"
import { lengthToDisplay } from "../utils/dimUnits"
import {
  isInspectorHintToolMode,
  isTransformLikeToolMode,
  PANEL_HINT_FLASH_MS,
} from "../utils/inspectorHintTools"
import { TextEditorSection } from "./inspector/TextEditorSection"
import { MeshOpRestore } from "./inspector/meshOpRestore"
import { AlignSection } from "./inspector/AlignSection"
import { FlipMirrorSection } from "./inspector/FlipMirrorSection"
import { ArraySection } from "./inspector/ArraySection"
import { ScaleSection } from "./inspector/ScaleSection"
import { PositionSection } from "./inspector/PositionSection"
import { RotationSection } from "./inspector/RotationSection"
import { EdgeBevelSection } from "./inspector/EdgeBevelSection"
import {
  hasVisiblePrimitiveShapeControls,
  PrimitiveDimensionsSection,
  type PrimitiveShapeParamKey,
} from "./inspector/PrimitiveDimensionsSection"
import { InflateSection } from "./inspector/InflateSection"
import { DeformSection } from "./inspector/DeformSection"
import { CutSection } from "./inspector/CutSection"
import { BevelSection, type BevelSectionProps } from "./inspector/BevelSection"
import { HollowSection } from "./inspector/HollowSection"
import { RemeshAndMeshSection } from "./inspector/RemeshAndMeshSection"
import { InspectorHeader } from "./inspector/InspectorHeader"
import { VectorStyleSection } from "./inspector/VectorStyleSection"
import {
  AppearanceColorPopoverPanel,
  appearanceInspectorColorPopoverStyle,
} from "./AppearancePopover"
import { useInspectorHollowPreview } from "../hooks/useInspectorHollowPreview"
import { usePrimitiveInspectorEdits } from "../hooks/usePrimitiveInspectorEdits"
import { useInspectorAppearancePopover } from "../hooks/useInspectorAppearancePopover"
import { useTransformAxisCommit } from "../hooks/useTransformAxisCommit"
import { useT } from "../i18n/LanguageContext"

export const InspectorPanel = React.memo(function InspectorPanel({
  topOffset,
  objectsCollapsed,
  mobilePanelHeight,
  setMobilePanelHeight,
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
  planeCutConnectorState,
  setPlaneCutConnectorState,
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
  mobilePanelHeight?: number
  setMobilePanelHeight?: React.Dispatch<React.SetStateAction<number>>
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
  planeCutConnectorState?: PlaneCutConnectorState
  setPlaneCutConnectorState?: React.Dispatch<React.SetStateAction<PlaneCutConnectorState>>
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
  const [inspectorListHeight, setInspectorListHeight] = React.useState<number>(() => {
    const saved = Number(
      safeGetItemWithLegacy("addhole-inspector-panel-height", "adivi-inspector-panel-height")
    )
    return Number.isFinite(saved) && saved >= 88 && saved <= 520 ? saved : 235
  })
  const [inspectorDesktopHeight, setInspectorDesktopHeight] = React.useState<number | null>(null)
  const resolvedMobileHeight = mobilePanelHeight ?? inspectorListHeight
  const updateMobileHeight = setMobilePanelHeight ?? setInspectorListHeight
  React.useEffect(() => {
    if (mobilePanelHeight !== undefined) return
    safeSetItem("addhole-inspector-panel-height", String(inspectorListHeight))
    document.documentElement.style.setProperty("--addhole-mobile-inspector-height", `${inspectorListHeight}px`)
  }, [inspectorListHeight, mobilePanelHeight])
  const [snapStepInput, setSnapStepInput] = React.useState(
    fmt(lengthToDisplay(snapStepMm / 10, lengthUnit))
  )
  const [inflateInput, setInflateInput] = React.useState(
    (selectedObj.inflateMm ?? 0).toFixed(2)
  )
  const prevInspectorHintToolRef = React.useRef(toolMode)
  const [inspectorHintFlash, setInspectorHintFlash] = React.useState(false)
  const [remeshInput, setRemeshInput] = React.useState("5")
  const remeshValue = Math.max(1, Math.min(10, parseInt(remeshInput) || 1))
  const canRemesh = remeshValue >= 1 && remeshValue <= 10
  const [polishInput, setPolishInput] = React.useState("3")
  const polishValue = Math.max(1, Math.min(5, parseInt(polishInput) || 1))
  const canPolish = polishValue >= 1 && polishValue <= 5
  const isSingleMeshSelected = selectedIds.length === 1 && !selectedObj.isAssembly
  const panelRef = React.useRef<HTMLDivElement>(null)
  const scrollRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    setShowQuads(false)
  }, [setShowQuads])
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
  const scaleBaseDim = selectedObj.baseDim

  const {
    appearanceOpen,
    setAppearanceOpen,
    appearanceAnchorRef,
    appearancePopoverRef,
    appearancePopoverPos,
    colorEditSessionRef,
    appearanceColor,
    appearanceOpacity,
    applyAppearanceLive,
    appearanceLiveRef,
    appearanceColorPickingRef,
    startColorEdit,
  } = useInspectorAppearancePopover({
    selectedObj,
    inspectorCollapsed,
    isEditingText,
    patchObject,
    beginHistorySession,
    sceneRef,
  })

  const {
    ringInputs,
    setRingInputs,
    edgeSizeInput,
    setEdgeSizeInput,
    prismWallsInput,
    setPrismWallsInput,
    ringEditSessionRef,
    edgeEditSessionRef,
    prismEditSessionRef,
    ringKind,
    ringDimensions,
    edgeKind,
    edgeTreatment,
    edgeSizeMm,
    edgeDimensionsMm,
    prismWalls,
    primitiveParams,
    updateRingDimension,
    updateEdgeSize,
    updateEdgeTreatment,
    updatePrismWalls,
    updatePrimitiveParams,
  } = usePrimitiveInspectorEdits({
    selectedObj,
    lengthUnit,
    patchObject,
  })

  const {
    wallInput,
    setWallInput,
    openTop,
    setOpenTop,
    openBottom,
    setOpenBottom,
    openTopMm,
    setOpenTopMm,
    openBottomMm,
    setOpenBottomMm,
    hollowMessage,
    setHollowMessage,
    hollowBusy,
    wallThickness,
    hollowPreviewThickness,
    hollowActive,
    canResetHollow,
    hollowEditSessionRef,
    hollowSuppressedRef,
    hollowAutoStartRef,
    hollowPendingRestoreRef,
    cancelHollowPreview,
    revertPendingHollow,
    runHollowPreview,
    queueHollowPreview,
    beginHollowEdit,
  } = useInspectorHollowPreview({
    selectedObj,
    selectedIds,
    isSingleMeshSelected,
    toolMode,
    patchObject,
  })

  const {
    scaleEditStartRef,
    fineScaleCommitRef,
    finePosCommitRef,
    getScaleEditStart,
    commitScaleAxis,
    commitPosAxis,
    commitRotAxis,
  } = useTransformAxisCommit({
    selectedObj,
    scaleBaseDim,
    scaleUnit,
    lengthUnit,
    snapEnabled,
    snapStepMm,
    lockProp,
    setDimInputs,
    setPosInputs,
    setRotInputs,
    patchObject,
  })

  React.useEffect(() => {
    setSnapStepInput(fmt(lengthToDisplay(snapStepMm / 10, lengthUnit)))
  }, [snapStepMm, lengthUnit])

  React.useEffect(() => {
    if (inflateEditSessionRef.current === selectedObj.id) return
    setInflateInput((selectedObj.inflateMm ?? 0).toFixed(2))
  }, [selectedObj.id, selectedObj.inflateMm])

  React.useEffect(() => {
    setShowRemeshReset(remeshRestoreRef.current?.objectId === selectedObj.id)
    setShowPolishReset(polishRestoreRef.current?.objectId === selectedObj.id)
  }, [selectedObj.id])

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

  const [mainPanelHeight, setMainPanelHeight] = React.useState(0)
  const { isPortraitMobile: isMobilePortrait } = useViewportLayout()
  const isMobileExpanded = isMobilePortrait && !inspectorCollapsed

  React.useLayoutEffect(() => {
    const el = panelRef.current
    if (!el || inspectorCollapsed) return
    const update = () => setMainPanelHeight(Math.round(el.getBoundingClientRect().height))
    update()
    if (typeof ResizeObserver === "undefined") return
    const ro = new ResizeObserver(update)
    ro.observe(el)
  return () => ro.disconnect()
  }, [inspectorCollapsed])

  const showPrimitiveShapeControls =
    isSingleMeshSelected && hasVisiblePrimitiveShapeControls(selectedObj)
  const showPrimitiveEdgeControls =
    isSingleMeshSelected && !selectedObj.primitiveEdgesApplied && Boolean(edgeKind)
  const hasPrimitiveSection = showPrimitiveShapeControls || showPrimitiveEdgeControls
  const isTransformLikeTool = isTransformLikeToolMode(toolMode)
  const showDockedPrimitivePanel =
    hasPrimitiveSection &&
    !inspectorCollapsed &&
    !isEditingText &&
    isTransformLikeTool &&
    !isMobilePortrait

  const handleApplyPrimitiveParam = React.useCallback(
    (key: PrimitiveShapeParamKey) => {
      patchObject(selectedObj.id, (object) => ({
        ...object,
        primitiveAppliedParams: {
          ...object.primitiveAppliedParams,
          [key]: true,
        },
      }))
    },
    [patchObject, selectedObj.id]
  )

  const handleApplyPrimitiveEdges = React.useCallback(() => {
    patchObject(selectedObj.id, (object) => ({
      ...object,
      primitiveEdgesApplied: true,
    }))
  }, [patchObject, selectedObj.id])

  const primitiveControls = hasPrimitiveSection ? (
    <>
      {showPrimitiveShapeControls && (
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
          primitiveParams={primitiveParams}
          updatePrimitiveParams={updatePrimitiveParams}
          onAcceptParam={handleApplyPrimitiveParam}
          accent={accent}
        />
      )}

      {showPrimitiveEdgeControls && edgeKind && (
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
          accent={accent}
          onBakePrimitive={handleApplyPrimitiveEdges}
          patchObject={patchObject}
        />
      )}
    </>
  ) : null

  const verticalResizeHandle = (
    <div
      className="addhole-panel-resize-handle"
      title={t("inspector.panel.resizeVert")}
      onDoubleClick={(event) => {
        event.stopPropagation()
        if (!isPortraitMobileViewport(window.innerWidth, window.innerHeight)) {
          setInspectorDesktopHeight(null)
        }
      }}
      onPointerDown={(event) => {
        event.stopPropagation()
        const isMobile = isPortraitMobileViewport(window.innerWidth, window.innerHeight)
        const startY = event.clientY
        if (isMobile) {
          const startHeight = Math.max(124, resolvedMobileHeight)
          const onMove = (moveEvent: PointerEvent) => {
            const next = startHeight + (moveEvent.clientY - startY)
            updateMobileHeight(Math.max(124, Math.min(520, next)))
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
          120,
          window.innerHeight - topOffset - 48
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
        flexShrink: 0,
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
  )

  return (
    <>
    <div
      ref={panelRef}
      className={`addhole-inspector-panel${inspectorCollapsed ? " addhole-inspector-panel-collapsed" : " addhole-inspector-panel-expanded"}${inspectorHintFlash ? " addhole-panel-hint-flash" : ""}${objectsCollapsed ? "" : " addhole-mobile-objects-open"}`}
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
        zIndex: Z.panel,
        "--addhole-mobile-panel-height": `${resolvedMobileHeight}px`,
        "--addhole-inspector-width": `${inspectorPanelWidth}px`,
      } as React.CSSProperties}
    >
      <InspectorHeader
        inspectorCollapsed={inspectorCollapsed}
        setInspectorCollapsed={setInspectorCollapsed}
        selectedIdsLength={selectedIds.length}
        isEditingText={isEditingText}
        toolMode={toolMode}
        selectedObj={selectedObj}
        rSm={rSm}
        accentBorder={accentBorder}
        appearanceColor={appearanceColor}
        appearanceAnchorRef={appearanceAnchorRef}
        setAppearanceOpen={setAppearanceOpen}
        patchSelected={patchSelected}
        containerStyle={
          isMobileExpanded
            ? {
                ...glass,
                borderRadius: radius,
              }
            : undefined
        }
      />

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

      {!inspectorCollapsed && (() => {
        const scrollContent = (
          <div
            ref={scrollRef}
            className="addhole-inspector-scroll"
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
          patchObject={patchObject}
          patchTextData={patchTextData}
          syncTextObjectNameFromContent={syncTextObjectNameFromContent}
          textEditSessionRef={textEditSessionRef}
          textContentEditStartRef={textContentEditStartRef}
        />
      )}

      {!inspectorCollapsed && !isEditingText && selectedObj.vectorData && (
        <VectorStyleSection
          selectedObj={selectedObj}
          rSm={rSm}
          accent={accent}
          accentBorder={accentBorder}
          patchObject={patchObject}
        />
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
          sceneRef={sceneRef}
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
          accent={accent}
          accentBorder={accentBorder}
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
          planeCutConnectorState={planeCutConnectorState}
          setPlaneCutConnectorState={setPlaneCutConnectorState}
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

          {hasPrimitiveSection && isTransformLikeTool && isMobilePortrait && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 10,
                paddingTop: 10,
                borderTop: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              {primitiveControls}
            </div>
          )}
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
          </div>
        )
        return isMobileExpanded ? (
          <div
            className="addhole-mobile-panel-body addhole-mobile-inspector-body"
            style={{ ...glass, borderRadius: radius }}
          >
            {scrollContent}
            {verticalResizeHandle}
          </div>
        ) : (
          <>
            {scrollContent}
            {verticalResizeHandle}
          </>
        )
      })()}

      {!inspectorCollapsed && (
        <div
          className="addhole-panel-width-resize-handle"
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

    {showDockedPrimitivePanel && mainPanelHeight > 0 && (
      <div
        className="addhole-inspector-scroll"
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        style={{
          ...glass,
          position: "absolute",
          top: topOffset + mainPanelHeight + 4,
          right: 14,
          width: inspectorPanelWidth,
          maxWidth: "calc(100vw - 28px)",
          maxHeight: `max(96px, calc(100dvh - ${topOffset + mainPanelHeight + 66}px))`,
          borderRadius: radius,
          padding: 11,
          display: "flex",
          flexDirection: "column",
          gap: 10,
          overflowY: "auto",
          overflowX: "hidden",
          zIndex: Z.panel,
        }}
      >
        {primitiveControls}
      </div>
    )}
    </>
  )
})
