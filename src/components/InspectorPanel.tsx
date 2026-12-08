import * as React from "react"
import * as THREE from "three"
import {
  BoxEdgeTreatment,
  DEFAULT_EDGE_SIZE_MM,
  DEFAULT_PIPE_DIMENSIONS,
  DEFAULT_PRISM_WALLS,
  DEFAULT_TORUS_DIMENSIONS,
  TEXT_FONT_OPTIONS,
  TextFontId,
  DEFAULT_TEXT_SHAPE_DATA,
  isTextSceneObject,
  LengthUnit,
  PipeDimensions,
  ScaleDimUnit,
  SceneObject,
  ToolMode,
  ClippingPreviewState,
} from "../types/editor"
import {
  applyInflateModifier,
  applyHollowModifier,
  remeshObject,
  clayPolishObject,
  bakeInflateModifier,
  bakeHollowModifier,
  createPrimitiveGeometry,
  createVectorShapeGeometry,
  createScaledEdgeGeometry,
  findConnectedComponents,
} from "../three/geometryOps"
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
import { PALETTE } from "../constants/editorConfig"
import { inp, lbl, neutralChipBtn } from "../styles/uiStyles"
import { getTransformHome } from "../utils/transformHome"
import {
  isInspectorHintToolMode,
  PANEL_HINT_FLASH_MS,
} from "../utils/inspectorHintTools"
import { Icon } from "./Icon"

const axisInk = (ax: "x" | "y" | "z") =>
  ax === "x" ? "#EB9090" : ax === "y" ? "#78D896" : "#84B4F8"

const RESET_ORANGE = "#F6C09A"
const ACCEPT_GREEN = "#9DD9B4"

function limitToTwoDecimals(value: string): string {
  const decimalIndex = value.indexOf(".")
  return decimalIndex < 0 ? value : value.slice(0, decimalIndex + 3)
}

const textFieldTitle: React.CSSProperties = {
  fontSize: 12.5,
  fontWeight: 700,
  color: "#94A3B8",
  lineHeight: "16px",
  textAlign: "left",
  alignSelf: "stretch",
}

const textStepBtn: React.CSSProperties = {
  width: 32,
  height: 28,
  borderRadius: 5,
  border: "1px solid rgba(255,255,255,0.16)",
  backgroundColor: "rgba(255,255,255,0.07)",
  color: "#F8FAFC",
  padding: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  cursor: "pointer",
  fontSize: 16,
  fontWeight: 400,
  boxSizing: "border-box",
}

function TextMmField({
  label,
  valueMm,
  lengthUnit,
  minMm,
  maxMm,
  stepMm,
  onChangeMm,
  onBlurField,
}: {
  label: string
  valueMm: number
  lengthUnit: LengthUnit
  minMm: number
  maxMm?: number
  stepMm: number
  onChangeMm: (nextMm: number) => void
  onBlurField?: () => void
}) {
  const display = fmt(lengthToDisplay(valueMm / 10, lengthUnit))
  const clamp = (mm: number) => {
    let next = Math.max(minMm, mm)
    if (maxMm !== undefined) next = Math.min(maxMm, next)
    return next
  }
  const bump = (direction: -1 | 1) => {
    onChangeMm(clamp(valueMm + direction * stepMm))
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={textFieldTitle}>{label}</span>
      <div style={{ display: "flex", alignItems: "center", width: "100%" }}>
        <button
          type="button"
          title={`Decrease ${label}`}
          aria-label={`Decrease ${label}`}
          onClick={() => bump(-1)}
          style={textStepBtn}
        >
          −
        </button>
        <input
          className="adivi-num-input"
          type="number"
          aria-label={label}
          min={lengthToDisplay(minMm / 10, lengthUnit)}
          step={lengthToDisplay(stepMm / 10, lengthUnit)}
          value={display}
          onChange={(event) => {
            const parsed = Number(event.target.value.replace(",", "."))
            if (!Number.isFinite(parsed)) return
            const mm = lengthFromDisplay(parsed, lengthUnit) * 10
            if (mm >= minMm) onChangeMm(clamp(mm))
          }}
          onBlur={onBlurField}
          style={{
            ...inp,
            flex: 1,
            minWidth: 0,
            textAlign: "center",
            margin: "0 4px",
          }}
        />
        <button
          type="button"
          title={`Increase ${label}`}
          aria-label={`Increase ${label}`}
          onClick={() => bump(1)}
          style={textStepBtn}
        >
          +
        </button>
      </div>
    </div>
  )
}

function TextFontPicker({
  value,
  onChange,
  rSm,
}: {
  value: TextFontId
  onChange: (id: TextFontId) => void
  rSm: number
}) {
  const [open, setOpen] = React.useState(false)
  const rootRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener("mousedown", close)
    return () => window.removeEventListener("mousedown", close)
  }, [open])
  const current = TEXT_FONT_OPTIONS.find((font) => font.id === value)

  return (
    <div
      ref={rootRef}
      className="adivi-text-font-picker"
      style={{ position: "relative", width: "100%" }}
    >
      <button
        type="button"
        className="adivi-text-font-picker-trigger"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        style={{
          ...inp,
          width: "100%",
          textAlign: "left",
          padding: "0 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          cursor: "pointer",
          backgroundColor: "#121923",
          color: "#F8FAFC",
        }}
      >
        <span>{current?.label ?? "Font"}</span>
        <Icon name="chevron-down" size={12} />
      </button>
      {open && (
        <div
          role="listbox"
          className="adivi-text-font-picker-menu"
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            zIndex: 40,
            padding: 4,
            borderRadius: rSm,
            border: "1px solid rgba(255,255,255,0.14)",
            backgroundColor: "#121923",
            boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
            display: "flex",
            flexDirection: "column",
            gap: 2,
            maxHeight: 220,
            overflowY: "auto",
          }}
        >
          {TEXT_FONT_OPTIONS.map((font) => {
            const active = font.id === value
            return (
              <button
                key={font.id}
                type="button"
                className="adivi-text-font-picker-option"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(font.id)
                  setOpen(false)
                }}
                style={{
                  height: 30,
                  borderRadius: Math.max(4, rSm - 1),
                  border: active
                    ? "1px solid rgba(94, 234, 212, 0.55)"
                    : "1px solid transparent",
                  background: active
                    ? "rgba(13,148,136,0.22)"
                    : "rgba(255,255,255,0.04)",
                  color: "#F8FAFC",
                  fontSize: 12.5,
                  fontWeight: active ? 700 : 600,
                  textAlign: "left",
                  padding: "0 8px",
                  cursor: "pointer",
                }}
              >
                {font.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

function StepperNumberInput({
  stepBy,
  segmented,
  style,
  className,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  stepBy?: number
  segmented?: boolean
}) {
  const inputRef = React.useRef<HTMLInputElement>(null)

  const step = (direction: -1 | 1) => {
    const input = inputRef.current
    if (!input) return
    const current = parseFloat(input.value)
    const amount = stepBy ?? (
      typeof props.step === "number" ? props.step : parseFloat(String(props.step)) || 1
    )
    const base = Number.isFinite(current) ? current : 0
    const next = base + amount * direction
    const min = typeof props.min === "number" ? props.min : parseFloat(String(props.min))
    const max = typeof props.max === "number" ? props.max : parseFloat(String(props.max))
    const clamped = Math.max(
      Number.isFinite(min) ? min : -Infinity,
      Math.min(Number.isFinite(max) ? max : Infinity, next)
    )
    const decimals = amount >= 1 ? 0 : Math.max(0, (String(amount).split(".")[1]?.length ?? 0))
    const nextValue = decimals > 0 ? clamped.toFixed(decimals) : String(clamped)
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    setter?.call(input, nextValue)
    const syntheticEvent = {
      currentTarget: input,
      target: input,
    } as unknown as React.ChangeEvent<HTMLInputElement>
    props.onChange?.(syntheticEvent)
    props.onInput?.(syntheticEvent as unknown as React.FormEvent<HTMLInputElement>)
  }

  return (
    <div
      className={`adivi-stepper-input${
        segmented ? " adivi-stepper-input--segmented" : ""
      }`}
    >
      <button type="button" aria-label="Decrease" onClick={() => step(-1)}>−</button>
      <input
        {...props}
        ref={inputRef}
        className={`adivi-num-input${className ? ` ${className}` : ""}`}
        type="number"
        style={style}
      />
      <button type="button" aria-label="Increase" onClick={() => step(1)}>+</button>
    </div>
  )
}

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
    case "pen":
      return "vector"
    default:
      return "transform"
  }
}

const REMESH_PRESETS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const
const POLISH_PRESETS = [1, 2, 3, 4, 5] as const

function getNextRemeshPreset(current: number, direction: "up" | "down"): number {
  const idx = REMESH_PRESETS.indexOf(current as typeof REMESH_PRESETS[number])
  if (idx >= 0) {
    // Current value is a preset; cycle to next/prev preset
    const nextIdx = direction === "up" ? Math.min(idx + 1, REMESH_PRESETS.length - 1) : Math.max(idx - 1, 0)
    return REMESH_PRESETS[nextIdx]
  }
  // Current value is custom; find nearest preset and step from there
  if (current < REMESH_PRESETS[0]) return REMESH_PRESETS[0]
  for (let i = 0; i < REMESH_PRESETS.length - 1; i++) {
    if (current > REMESH_PRESETS[i] && current < REMESH_PRESETS[i + 1]) {
      return direction === "up" ? REMESH_PRESETS[i + 1] : REMESH_PRESETS[i]
    }
  }
  return REMESH_PRESETS[REMESH_PRESETS.length - 1]
}

type MeshOpRestore = {
  objectId: string
  geometry: THREE.BufferGeometry
  baseDim: SceneObject["baseDim"]
  partCount: number
  primitiveKind?: SceneObject["primitiveKind"]
  boxEdgeTreatment?: SceneObject["boxEdgeTreatment"]
  boxEdgeSizeMm?: number
  cylinderEdgeTreatment?: SceneObject["cylinderEdgeTreatment"]
  cylinderEdgeSizeMm?: number
  isAssembly?: boolean
  type?: SceneObject["type"]
  groupChildren?: SceneObject["groupChildren"]
  groupOriginWorld?: SceneObject["groupOriginWorld"]
  inflateBaseGeometry?: THREE.BufferGeometry
  inflateMm?: number
  hollowBaseGeometry?: THREE.BufferGeometry
  hollowMm?: number
  hollowOpenTop?: boolean
  hollowOpenBottom?: boolean
}

function captureMeshOpRestore(o: SceneObject): MeshOpRestore {
  return {
    objectId: o.id,
    geometry: o.geometry.clone(),
    baseDim: { ...o.baseDim },
    partCount: o.partCount,
    primitiveKind: o.primitiveKind,
    boxEdgeTreatment: o.boxEdgeTreatment,
    boxEdgeSizeMm: o.boxEdgeSizeMm,
    cylinderEdgeTreatment: o.cylinderEdgeTreatment,
    cylinderEdgeSizeMm: o.cylinderEdgeSizeMm,
    isAssembly: o.isAssembly,
    type: o.type,
    groupChildren: o.groupChildren,
    groupOriginWorld: o.groupOriginWorld
      ? { ...o.groupOriginWorld }
      : undefined,
    inflateBaseGeometry: o.inflateBaseGeometry?.clone(),
    inflateMm: o.inflateMm,
    hollowBaseGeometry: o.hollowBaseGeometry?.clone(),
    hollowMm: o.hollowMm,
    hollowOpenTop: o.hollowOpenTop,
    hollowOpenBottom: o.hollowOpenBottom,
  }
}

function disposeMeshOpRestore(snap: MeshOpRestore) {
  snap.geometry.dispose()
  snap.inflateBaseGeometry?.dispose()
  snap.hollowBaseGeometry?.dispose()
}

function restoreFromMeshOp(o: SceneObject, snap: MeshOpRestore): SceneObject {
  o.geometry.dispose()
  o.inflateBaseGeometry?.dispose()
  o.hollowBaseGeometry?.dispose()
  return {
    ...o,
    geometry: snap.geometry.clone(),
    baseDim: { ...snap.baseDim },
    partCount: snap.partCount,
    primitiveKind: snap.primitiveKind,
    boxEdgeTreatment: snap.boxEdgeTreatment,
    boxEdgeSizeMm: snap.boxEdgeSizeMm,
    cylinderEdgeTreatment: snap.cylinderEdgeTreatment,
    cylinderEdgeSizeMm: snap.cylinderEdgeSizeMm,
    isAssembly: snap.isAssembly,
    type: snap.type,
    groupChildren: snap.groupChildren,
    groupOriginWorld: snap.groupOriginWorld
      ? { ...snap.groupOriginWorld }
      : undefined,
    inflateBaseGeometry: snap.inflateBaseGeometry?.clone(),
    inflateMm: snap.inflateMm,
    hollowBaseGeometry: snap.hollowBaseGeometry?.clone(),
    hollowMm: snap.hollowMm,
    hollowOpenTop: snap.hollowOpenTop,
    hollowOpenBottom: snap.hollowOpenBottom,
  }
}

function getNextPolishPreset(current: number, direction: "up" | "down"): number {
  const idx = POLISH_PRESETS.indexOf(current as typeof POLISH_PRESETS[number])
  if (idx >= 0) {
    const nextIdx = direction === "up"
      ? Math.min(idx + 1, POLISH_PRESETS.length - 1)
      : Math.max(idx - 1, 0)
    return POLISH_PRESETS[nextIdx]
  }
  if (current < POLISH_PRESETS[0]) return POLISH_PRESETS[0]
  for (let i = 0; i < POLISH_PRESETS.length - 1; i++) {
    if (current > POLISH_PRESETS[i] && current < POLISH_PRESETS[i + 1]) {
      return direction === "up" ? POLISH_PRESETS[i + 1] : POLISH_PRESETS[i]
    }
  }
  return POLISH_PRESETS[POLISH_PRESETS.length - 1]
}

const sectionHead: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  height: 16,
  minHeight: 16,
}

const sectionTitle: React.CSSProperties = {
  fontSize: 12.5,
  fontWeight: 700,
  color: "#94A3B8",
  lineHeight: "16px",
}

/** Same height as the section title so these controls never grow the panel. */
const miniChip = (active = false): React.CSSProperties => ({
  ...neutralChipBtn(active),
  height: 16,
  minWidth: 16,
  padding: 0,
  borderRadius: 4,
  flexShrink: 0,
})

function TransformSectionActions({
  modified,
  acceptTitle,
  onAccept,
  resetTitle,
  onReset,
  children,
}: {
  modified: boolean
  acceptTitle: string
  onAccept: () => void
  resetTitle: string
  onReset: () => void
  children?: React.ReactNode
}) {
  return (
    <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
      {modified && (
        <>
          <button
            type="button"
            title={acceptTitle}
            onClick={onAccept}
            style={{ ...miniChip(false), color: ACCEPT_GREEN }}
          >
            <Icon name="check" size={10} />
          </button>
          <button
            type="button"
            title={resetTitle}
            onClick={onReset}
            style={{ ...miniChip(false), color: RESET_ORANGE }}
          >
            <Icon name="reset" size={10} />
          </button>
        </>
      )}
      {children}
    </div>
  )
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
  viewportScaleBaseDim,
  selectedIds,
  selectedTriCount,
  inspectorCollapsed,
  setInspectorCollapsed,
  handleAlignSelected,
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
  clippingPreview,
  setClippingPreview,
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
  viewportScaleBaseDim: SceneObject["baseDim"] | null
  selectedIds: string[]
  selectedTriCount: number
  inspectorCollapsed: boolean
  setInspectorCollapsed: React.Dispatch<React.SetStateAction<boolean>>
  handleAlignSelected: (axis: "x" | "y" | "z", mode: "min" | "center" | "max") => void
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
  clippingPreview: ClippingPreviewState
  setClippingPreview: React.Dispatch<React.SetStateAction<ClippingPreviewState>>
}) {
  const [appearanceOpen, setAppearanceOpen] = React.useState(false)
  const [inspectorListHeight, setInspectorListHeight] = React.useState<number>(() => {
    if (typeof window === "undefined") return 235
    const saved = Number(window.localStorage.getItem("adivi-inspector-panel-height"))
    return Number.isFinite(saved) && saved >= 88 && saved <= 520 ? saved : 235
  })
  React.useEffect(() => {
    try {
      window.localStorage.setItem("adivi-inspector-panel-height", String(inspectorListHeight))
      document.documentElement.style.setProperty("--adivi-mobile-inspector-height", `${inspectorListHeight}px`)
    } catch {}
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
  const [openTop, setOpenTop] = React.useState(true)
  const [openBottom, setOpenBottom] = React.useState(false)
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
  } | null>(null)
  const hollowFrameRef = React.useRef<number | null>(null)
  const hollowAutoStartRef = React.useRef<string | null>(null)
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
  React.useEffect(() => {
    setShowQuads(false)
  }, [setShowQuads])
  const colorEditSessionRef = React.useRef<string | null>(null)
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
  const textSettings =
    selectedObj.textData ??
    (isTextSceneObject(selectedObj) ? DEFAULT_TEXT_SHAPE_DATA : null)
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
  const edgeKind =
    selectedObj.primitiveKind === "box" ||
    selectedObj.primitiveKind === "cylinder"
      ? selectedObj.primitiveKind
      : null
  const edgeTreatment =
    edgeKind === "cylinder"
      ? selectedObj.cylinderEdgeTreatment ?? "none"
      : selectedObj.boxEdgeTreatment ?? "none"
  const edgeSizeMm =
    edgeKind === "cylinder"
      ? selectedObj.cylinderEdgeSizeMm ?? DEFAULT_EDGE_SIZE_MM
      : selectedObj.boxEdgeSizeMm ?? DEFAULT_EDGE_SIZE_MM
  const edgeDimensionsMm = {
    x: selectedObj.baseDim.x * selectedObj.scale.sx * 10,
    y: selectedObj.baseDim.y * selectedObj.scale.sy * 10,
    z: selectedObj.baseDim.z * selectedObj.scale.sz * 10,
  }
  const scaleBaseDim = viewportScaleBaseDim ?? selectedObj.baseDim
  const prismWalls = selectedObj.prismWalls ?? DEFAULT_PRISM_WALLS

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
    setOpenTop(selectedObj.hollowOpenTop ?? true)
    setOpenBottom(selectedObj.hollowOpenBottom ?? false)
  }, [
    selectedObj.id,
    selectedObj.hollowMm,
    selectedObj.hollowOpenTop,
    selectedObj.hollowOpenBottom,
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
    hollowJobRef.current = null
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
    cutBottom: boolean
  ) => {
    if (thickness < 0.05) {
      const pending = hollowPendingRestoreRef.current
      const snap = pending.get(id)
      patchObject(
        id,
        (object) =>
          snap
            ? restoreFromMeshOp(object, snap)
            : applyHollowModifier(object, 0, cutTop, cutBottom).object,
        false
      )
      if (snap) {
        disposeMeshOpRestore(snap)
        pending.delete(id)
      }
      setHollowMessage(null)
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
        const result = applyHollowModifier(object, thickness, cutTop, cutBottom)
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
    cutBottom: boolean
  ) => {
    const pending = hollowJobRef.current
    hollowJobRef.current = {
      id,
      thickness,
      openTop: cutTop,
      openBottom: cutBottom,
    }
    if (hollowFrameRef.current != null) return
    hollowFrameRef.current = window.requestAnimationFrame(() => {
      hollowFrameRef.current = null
      const job = hollowJobRef.current
      hollowJobRef.current = null
      if (!job) return
      runHollowPreview(job.id, job.thickness, job.openTop, job.openBottom)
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
      revertAllPendingHollows()
      hollowEditSessionRef.current = null
      hollowAutoStartRef.current = null
      hollowSuppressedRef.current.clear()
    }
  }, [toolMode, revertAllPendingHollows])

  React.useEffect(() => {
    if (toolMode !== "hollow") return
    const keep = new Set(selectedIds)
    for (const id of [...hollowPendingRestoreRef.current.keys()]) {
      if (!keep.has(id)) revertPendingHollow(id)
    }
  }, [selectedIds, toolMode, revertPendingHollow])

  const getScaleEditStart = () => {
    if (scaleEditStartRef.current?.objectId === selectedObj.id) {
      return scaleEditStartRef.current.scale
    }
    const scale = { ...selectedObj.scale }
    scaleEditStartRef.current = { objectId: selectedObj.id, scale }
    return scale
  }

  const startColorEdit = () => {
    if (colorEditSessionRef.current === selectedObj.id) return
    colorEditSessionRef.current = selectedObj.id
    patchObject(selectedObj.id, (o) => o)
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
    const recordHistory = ringEditSessionRef.current !== selectedObj.id
    patchObject(
      selectedObj.id,
      (object) =>
        object.primitiveKind === ringKind
          ? {
              ...object,
              geometry,
              ...(ringKind === "pipe"
                ? { pipeDimensions: nextDimensions }
                : { torusDimensions: nextDimensions }),
              baseDim: {
                x: (bounds.max.x - bounds.min.x) / 10,
                y: (bounds.max.y - bounds.min.y) / 10,
                z: (bounds.max.z - bounds.min.z) / 10,
              },
            }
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
            edgeTreatment
          )
    const recordHistory = edgeEditSessionRef.current !== selectedObj.id
    const sizeProperty =
      edgeKind === "box" ? "boxEdgeSizeMm" : "cylinderEdgeSizeMm"
    patchObject(
      selectedObj.id,
      (object) =>
        object.primitiveKind === edgeKind
          ? {
              ...object,
              [sizeProperty]: sizeMm,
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
    const geometry =
      treatment === "none"
        ? createPrimitiveGeometry(edgeKind, {
            dimMm: {
              x: selectedObj.baseDim.x * 10,
              y: selectedObj.baseDim.y * 10,
              z: selectedObj.baseDim.z * 10,
            },
          })
        : createScaledEdgeGeometry(
            edgeKind,
            selectedObj.baseDim,
            selectedObj.scale,
            edgeSizeMm,
            treatment
          )
    const treatmentProperty =
      edgeKind === "box" ? "boxEdgeTreatment" : "cylinderEdgeTreatment"
    patchObject(selectedObj.id, (object) =>
      object.primitiveKind === edgeKind
        ? { ...object, geometry, [treatmentProperty]: treatment }
        : object
    )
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
    const geometry = createPrimitiveGeometry("prism", { prismWalls: walls })
    geometry.computeBoundingBox()
    const bounds = geometry.boundingBox
    if (!bounds || bounds.isEmpty()) {
      geometry.dispose()
      throw new Error("Hex prism geometry has no measurable bounds.")
    }
    const recordHistory = prismEditSessionRef.current !== selectedObj.id
    patchObject(
      selectedObj.id,
      (object) =>
        object.primitiveKind === "prism"
          ? {
              ...object,
              geometry,
              prismWalls: walls,
              baseDim: {
                x: (bounds.max.x - bounds.min.x) / 10,
                y: (bounds.max.y - bounds.min.y) / 10,
                z: (bounds.max.z - bounds.min.z) / 10,
              },
            }
          : object,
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
      if (!panelRef.current?.contains(event.target as Node)) {
        setAppearanceOpen(false)
      }
    }
    document.addEventListener("pointerdown", closePopovers)
    return () => document.removeEventListener("pointerdown", closePopovers)
  }, [])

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
    patchObject(selectedObj.id, (o) => ({
      ...o,
      rot: { ...o.rot, [ax]: rotation },
    }))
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
        borderRadius: radius,
        padding: 11,
        display: "flex",
        flexDirection: "column",
        gap: inspectorCollapsed ? 0 : 10,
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
        }}
      >
        <button
          type="button"
          title={
            inspectorCollapsed
              ? selectedIds.length > 1
                ? `Expand Align & Transform panel (${selectedIds.length} selected)`
                : "Expand Mesh panel"
              : selectedIds.length > 1
                ? `Collapse Align & Transform panel (${selectedIds.length} selected)`
                : "Collapse Mesh panel"
          }
          aria-label={
            inspectorCollapsed
              ? selectedIds.length > 1
                ? `Expand Align & Transform panel (${selectedIds.length} selected)`
                : "Expand Mesh panel"
              : selectedIds.length > 1
                ? `Collapse Align & Transform panel (${selectedIds.length} selected)`
                : "Collapse Mesh panel"
          }
          onClick={() => setInspectorCollapsed((v) => !v)}
          style={{
            background: "none",
            border: "none",
            color: "#CBD5E1",
            fontSize: 12.5,
            fontWeight: 700,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "flex-start",
            flex: 1,
            gap: 5,
            padding: 0,
            cursor: "pointer",
          }}
        >
           <Icon
             name={isEditingText ? "textShape" : inspectorPanelToolIcon(toolMode)}
             size={16}
           />
           <span>
             {isEditingText
               ? "Text"
               : toolMode === "inflate"
                 ? "Inflate & Remesh"
                 : toolMode === "hollow"
                   ? "Hollow"
                   : "Transform"}
          </span>
          <Icon
            name={inspectorCollapsed ? "chevron-right" : "chevron-down"}
            size={13}
          />
        </button>
      </div>

      {!inspectorCollapsed && isEditingText && textSettings && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            paddingBottom: 2,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              alignItems: "flex-start",
              gap: 8,
            }}
          >
            {[
              { kind: "solid", label: "Add" },
              { kind: "hole", label: "Hole" },
            ].map((option) => {
              const active =
                option.kind === "solid"
                  ? !selectedObj.isHole
                  : selectedObj.isHole
              return (
                <button
                  key={option.kind}
                  type="button"
                  title={option.kind === "solid" ? "Set as solid" : "Set as hole"}
                  aria-label={option.label}
                  onClick={() => {
                    if (option.kind === "solid") {
                      patchObject(selectedObj.id, (o) => ({ ...o, isHole: false }))
                    } else {
                      patchObject(selectedObj.id, (o) => ({ ...o, isHole: true }))
                    }
                  }}
                  style={{
                    width: 48,
                    minHeight: 44,
                    padding: "1px 4px",
                    border: "none",
                    borderRadius: rSm,
                    background: "transparent",
                    color: "#CBD5E1",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 5,
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: "50%",
                      border: active
                        ? option.kind === "hole"
                          ? "2px solid #FCA5A5"
                          : `2px solid ${accentBorder}`
                        : "2px solid transparent",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color:
                        option.kind === "hole"
                          ? "#F87171"
                          : selectedObj.color || "#E2E8F0",
                    }}
                  >
                    <Icon
                      name={option.kind === "solid" ? "solidIcon" : "holeIcon"}
                      size={24}
                    />
                  </span>
                  <span
                    style={{
                      color: active ? "#FFFFFF" : "#CBD5E1",
                      fontSize: 11,
                      fontWeight: 700,
                      lineHeight: 1,
                    }}
                  >
                    {option.label}
                  </span>
                </button>
              )
            })}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={textFieldTitle}>Content</span>
            <input
              type="text"
              value={textSettings.content}
              onFocus={() => {
                textEditSessionRef.current = selectedObj.id
                textContentEditStartRef.current = {
                  name: selectedObj.name,
                  content: textSettings.content,
                }
              }}
              onChange={(event) => {
                patchTextData({ content: event.target.value }, false)
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.currentTarget.blur()
                }
              }}
              onBlur={() => {
                const editStart = textContentEditStartRef.current
                textContentEditStartRef.current = null
                textEditSessionRef.current = null
                if (editStart) {
                  syncTextObjectNameFromContent(
                    selectedObj.id,
                    textSettings.content,
                    editStart
                  )
                }
              }}
              style={{
                ...inp,
                height: 28,
                padding: "0 8px",
                fontSize: 12.5,
                textAlign: "left",
              }}
            />
          </div>
          <TextMmField
            label={`Size (${lengthUnit})`}
            valueMm={textSettings.sizeMm}
            lengthUnit={lengthUnit}
            minMm={lengthUnit === "mm" ? 0.5 : 0.05}
            stepMm={lengthUnit === "mm" ? 0.5 : 0.05}
            onChangeMm={(sizeMm) => patchTextData({ sizeMm }, false)}
            onBlurField={() => {
              textEditSessionRef.current = null
            }}
          />
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={textFieldTitle}>Font</span>
            <TextFontPicker
              value={textSettings.fontId}
              rSm={rSm}
              onChange={(fontId) => patchTextData({ fontId })}
            />
          </div>
          <TextMmField
            label={`Height (${lengthUnit})`}
            valueMm={textSettings.heightMm}
            lengthUnit={lengthUnit}
            minMm={lengthUnit === "mm" ? 0.1 : 0.01}
            stepMm={lengthUnit === "mm" ? 0.5 : 0.05}
            onChangeMm={(heightMm) => patchTextData({ heightMm }, false)}
            onBlurField={() => {
              textEditSessionRef.current = null
            }}
          />
        </div>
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
            <span style={sectionTitle}>Vector</span>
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
              Shape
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
              Border
            </button>
          </div>
          <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={{ display: "flex", justifyContent: "space-between", fontSize: 11.5, color: "#CBD5E1" }}>
              <span>Border width</span>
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
              style={{ width: "100%", accentColor: accent }}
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
        <>
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              alignItems: "flex-start",
              gap: 8,
            }}
          >
            {[
              { kind: "solid", label: "Add" },
              { kind: "hole", label: "Hole" },
            ].map((option) => {
              const active =
                option.kind === "solid"
                  ? !selectedObj.isHole
                  : selectedObj.isHole
              return (
                <button
                  key={option.kind}
                  type="button"
                  title={option.kind === "solid" ? "Set as solid" : "Set as hole"}
                  aria-label={option.label}
                  onClick={() => {
                    if (option.kind === "solid") {
                      patchObject(selectedObj.id, (o) => ({ ...o, isHole: false }))
                      setAppearanceOpen((open) => !open || selectedObj.isHole)
                    } else {
                      patchObject(selectedObj.id, (o) => ({ ...o, isHole: true }))
                      setAppearanceOpen(false)
                    }
                  }}
                  style={{
                    width: 48,
                    minHeight: 44,
                    padding: "1px 4px",
                    border: "none",
                    borderRadius: rSm,
                    background: "transparent",
                    color: "#CBD5E1",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 5,
                    cursor: "pointer",
                  }}
                >
                  <span
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: "50%",
                      border: active
                        ? option.kind === "hole"
                          ? "2px solid #FCA5A5"
                          : `2px solid ${accentBorder}`
                        : "2px solid transparent",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color:
                        option.kind === "hole"
                          ? "#F87171"
                          : selectedObj.color || "#E2E8F0",
                    }}
                  >
                    <Icon
                      name={option.kind === "solid" ? "solidIcon" : "holeIcon"}
                      size={24}
                    />
                  </span>
                  <span
                    style={{
                      color: active ? "#FFFFFF" : "#CBD5E1",
                      fontSize: 11,
                      fontWeight: 700,
                      lineHeight: 1,
                    }}
                  >
                    {option.label}
                  </span>
                </button>
              )
            })}
          </div>
          {appearanceOpen && (
            <div
              onClick={(event) => event.stopPropagation()}
              style={{
                ...glass,
                position: "absolute",
                top: 94,
                right: 23,
                width: 244,
                maxWidth: "calc(100vw - 28px)",
                padding: 11,
                borderRadius: rSm,
                display: "flex",
                flexDirection: "column",
                gap: 10,
                zIndex: 25,
                boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  gap: 6,
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                {PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    title={`Set color ${hex}`}
                    aria-label={`Set color ${hex}`}
                    onClick={() => {
                      patchObject(selectedObj.id, (o) => ({
                        ...o,
                        color: hex,
                        isHole: false,
                      }))
                      setAppearanceOpen(false)
                    }}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 99,
                      backgroundColor: hex,
                      border:
                        selectedObj.color === hex
                          ? `2px solid ${accentBorder}`
                          : "1.5px solid rgba(255,255,255,0.5)",
                      padding: 0,
                      cursor: "pointer",
                      flexShrink: 0,
                    }}
                  />
                ))}
                <label
                  title="Custom color"
                  style={{
                    position: "relative",
                    width: 20,
                    height: 20,
                    borderRadius: 99,
                    background:
                      "conic-gradient(#EF4444, #F59E0B, #10B981, #38BDF8, #A78BFA, #EF4444)",
                    border: "1.5px solid rgba(255,255,255,0.7)",
                    cursor: "pointer",
                    overflow: "hidden",
                    flexShrink: 0,
                  }}
                >
                  <input
                    type="color"
                    value={selectedObj.color}
                    aria-label="Custom object color"
                    onPointerDown={startColorEdit}
                    onFocus={startColorEdit}
                    onBlur={() => {
                      colorEditSessionRef.current = null
                    }}
                    onChange={(event) => {
                      patchObject(selectedObj.id, (o) => ({
                        ...o,
                        color: event.target.value,
                        isHole: false,
                      }), false)
                      setAppearanceOpen(false)
                    }}
                    style={{
                      position: "absolute",
                      inset: -6,
                      width: 32,
                      height: 32,
                      opacity: 0,
                      cursor: "pointer",
                    }}
                  />
                </label>
              </div>
              {!selectedObj.isHole && (
                <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 11.5,
                      color: "#CBD5E1",
                    }}
                  >
                    <span>Opacity</span>
                    <strong style={{ color: accentBorder }}>
                      {Math.round((selectedObj.opacity ?? 1) * 100)}%
                    </strong>
                  </span>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    step={5}
                    value={Math.round((selectedObj.opacity ?? 1) * 100)}
                    onInput={(event: React.FormEvent<HTMLInputElement>) =>
                      patchObject(selectedObj.id, (o) => ({
                        ...o,
                        opacity: Number(event.currentTarget.value) / 100,
                      }), false)
                    }
                    style={{ width: "100%", accentColor: accent, cursor: "pointer", margin: 0 }}
                  />
                </label>
              )}
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={sectionHead}>
            <span style={sectionTitle}>Inflate (mm)</span>
            <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
              <button
                type="button"
                title="Apply inflate and reset to 0.00"
                aria-label="Apply inflate"
                disabled={
                  !isSingleMeshSelected ||
                  selectedObj.isAssembly ||
                  Math.abs(selectedObj.inflateMm ?? 0) <= 1e-6
                }
                onClick={() => {
                  inflateEditSessionRef.current = null
                  patchObject(selectedObj.id, (o) => bakeInflateModifier(o), true)
                }}
                style={{
                  ...miniChip(false),
                  color: ACCEPT_GREEN,
                  opacity:
                    !isSingleMeshSelected ||
                    selectedObj.isAssembly ||
                    Math.abs(selectedObj.inflateMm ?? 0) <= 1e-6
                      ? 0.4
                      : 1,
                  cursor:
                    !isSingleMeshSelected ||
                    selectedObj.isAssembly ||
                    Math.abs(selectedObj.inflateMm ?? 0) <= 1e-6
                      ? "default"
                      : "pointer",
                }}
              >
                <Icon name="check" size={10} />
              </button>
              <button
                type="button"
                title="Reset Inflate to 0.00"
                aria-label="Reset inflate"
                disabled={
                  !isSingleMeshSelected ||
                  selectedObj.isAssembly ||
                  Math.abs(selectedObj.inflateMm ?? 0) <= 1e-6
                }
                onClick={() => {
                  inflateEditSessionRef.current = null
                  setInflateInput("0.00")
                  patchObject(
                    selectedObj.id,
                    (o) => applyInflateModifier(o, 0),
                    true
                  )
                }}
                style={{
                  ...miniChip(false),
                  color: RESET_ORANGE,
                  opacity:
                    !isSingleMeshSelected ||
                    selectedObj.isAssembly ||
                    Math.abs(selectedObj.inflateMm ?? 0) <= 1e-6
                      ? 0.4
                      : 1,
                  cursor:
                    !isSingleMeshSelected ||
                    selectedObj.isAssembly ||
                    Math.abs(selectedObj.inflateMm ?? 0) <= 1e-6
                      ? "default"
                      : "pointer",
                }}
              >
                <Icon name="reset" size={10} />
              </button>
            </div>
          </div>

          {!isSingleMeshSelected ? (
            <div style={{ fontSize: 11.5, color: "#94A3B8" }}>
              Select a single object to Inflate or Remesh.
            </div>
          ) : (
            <>
              <input
                className="adivi-num-input"
                type="number"
                aria-label="Inflate (mm)"
                step={0.05}
                value={inflateInput}
                onFocus={() => {
                  inflateEditSessionRef.current = selectedObj.id
                }}
                onChange={(event) => {
                  const raw = event.currentTarget.value
                  setInflateInput(raw)
                  const parsed = parseFloat(raw.replace(",", "."))
                  if (!Number.isFinite(parsed)) return
                  const firstInSession =
                    inflateEditSessionRef.current !== `${selectedObj.id}:active`
                  if (firstInSession) {
                    inflateEditSessionRef.current = `${selectedObj.id}:active`
                  }
                  patchObject(
                    selectedObj.id,
                    (o) => applyInflateModifier(o, parsed),
                    firstInSession
                  )
                }}
                onBlur={(event) => {
                  const parsed = parseFloat(
                    event.currentTarget.value.replace(",", ".")
                  )
                  const val = Number.isFinite(parsed)
                    ? Math.round(parsed * 100) / 100
                    : selectedObj.inflateMm ?? 0
                  const firstInSession =
                    inflateEditSessionRef.current !== `${selectedObj.id}:active`
                  inflateEditSessionRef.current = null
                  setInflateInput(val.toFixed(2))
                  if (Math.abs(val - (selectedObj.inflateMm ?? 0)) > 1e-6) {
                    patchObject(
                      selectedObj.id,
                      (o) => applyInflateModifier(o, val),
                      firstInSession
                    )
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault()
                    event.currentTarget.blur()
                  }
                }}
                style={inp}
              />
              <input
                type="range"
                aria-label="Inflate (mm) slider"
                 min={-5}
                 max={5}
                 step={0.05}
                value={Math.max(-5, Math.min(5, selectedObj.inflateMm ?? 0))}
                onPointerDown={() => {
                  inflateEditSessionRef.current = selectedObj.id
                }}
                onPointerUp={() => {
                  inflateEditSessionRef.current = null
                }}
                onBlur={() => {
                  inflateEditSessionRef.current = null
                }}
                onInput={(event: React.FormEvent<HTMLInputElement>) => {
                  const val = Number(event.currentTarget.value)
                  setInflateInput(val.toFixed(2))
                  const firstInSession =
                    inflateEditSessionRef.current !== `${selectedObj.id}:active`
                  if (firstInSession) {
                    inflateEditSessionRef.current = `${selectedObj.id}:active`
                  }
                  patchObject(
                    selectedObj.id,
                    (o) => applyInflateModifier(o, val),
                    firstInSession
                  )
                }}
                onChange={() => {}}
                style={{
                  width: "100%",
                  accentColor: accent,
                  cursor: "pointer",
                  margin: 0,
                }}
              />
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 10.5,
                  color: "#64748B",
                }}
              >
                <span>-5.00 mm</span>
                <span>0.00</span>
                <span>+5.00 mm</span>
              </div>
              <div
                style={{
                  fontSize: 10.5,
                  color: "#94A3B8",
                  lineHeight: 1.35,
                }}
              >
                Be carefull. Too much inflate can destroy your model
              </div>
            </>
          )}
        </div>
        </>
      )}

      {!inspectorCollapsed && !isEditingText && toolMode === "hollow" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={sectionHead}>
            <span style={sectionTitle}>Wall Thickness (mm)</span>
            <button
              type="button"
              title="Reset hollow"
              aria-label="Reset hollow"
              disabled={!canResetHollow}
              onClick={() => {
                if (!canResetHollow) return
                cancelHollowPreview()
                hollowEditSessionRef.current = null
                hollowSuppressedRef.current.add(selectedObj.id)
                hollowAutoStartRef.current = selectedObj.id
                setWallInput("0.00")
                setOpenTop(true)
                setOpenBottom(false)
                setHollowMessage(null)
                revertPendingHollow(selectedObj.id)
              }}
              style={{
                ...miniChip(false),
                color: canResetHollow ? RESET_ORANGE : "#64748B",
                opacity: canResetHollow ? 1 : 0.45,
                cursor: canResetHollow ? "pointer" : "default",
              }}
            >
              <Icon name="reset" size={10} />
            </button>
          </div>
          {!isSingleMeshSelected ? (
            <div style={{ fontSize: 11.5, color: "#94A3B8" }}>
              Select a single object to Hollow.
            </div>
          ) : (
            <>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <div style={{ display: "flex", alignItems: "center", flex: 1 }}>
                <button
                  type="button"
                  title="Decrease wall thickness"
                  aria-label="Decrease wall thickness"
                  onClick={() => {
                    const next =
                      wallThickness <= 0.05
                        ? 0
                        : Math.max(
                            0,
                            Math.round((wallThickness - 0.1) * 100) / 100
                          )
                    setWallInput(next.toFixed(2))
                    beginHollowEdit(selectedObj.id)
                    queueHollowPreview(
                      selectedObj.id,
                      next,
                      openTop,
                      openBottom
                    )
                  }}
                  style={{
                    ...inp,
                    width: 32,
                    height: 28,
                    padding: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    cursor: "pointer",
                    fontSize: 16,
                    fontWeight: 400,
                  }}
                >
                  −
                </button>
                <input
                  className="adivi-num-input"
                  type="number"
                  aria-label="Wall Thickness (mm)"
                  min={0}
                  max={20}
                  step={0.1}
                  value={wallInput}
                  onFocus={() => {
                    hollowEditSessionRef.current = selectedObj.id
                  }}
                  onChange={(event) => {
                    const raw = limitToTwoDecimals(event.currentTarget.value)
                    setWallInput(raw)
                    const parsed = parseFloat(raw.replace(",", "."))
                    if (!Number.isFinite(parsed)) return
                    const thickness = Math.min(
                      20,
                      Math.max(0, Math.round(parsed * 100) / 100)
                    )
                    beginHollowEdit(selectedObj.id)
                    queueHollowPreview(
                      selectedObj.id,
                      thickness,
                      openTop,
                      openBottom
                    )
                  }}
                  onBlur={() => {
                    hollowEditSessionRef.current = null
                    setWallInput(wallThickness.toFixed(2))
                  }}
                  style={{
                    ...inp,
                    flex: 1,
                    minWidth: 0,
                    textAlign: "center",
                    margin: "0 4px",
                  }}
                />
                <button
                  type="button"
                  title="Increase wall thickness"
                  aria-label="Increase wall thickness"
                  onClick={() => {
                    const next = Math.min(
                      20,
                      wallThickness < 0.05
                        ? 0.1
                        : Math.round((wallThickness + 0.1) * 100) / 100
                    )
                    setWallInput(next.toFixed(2))
                    beginHollowEdit(selectedObj.id)
                    queueHollowPreview(
                      selectedObj.id,
                      next,
                      openTop,
                      openBottom
                    )
                  }}
                  style={{
                    ...inp,
                    width: 32,
                    height: 28,
                    padding: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    cursor: "pointer",
                    fontSize: 16,
                    fontWeight: 400,
                  }}
                >
                  +
                </button>
                </div>
                <button
                  type="button"
                  title="Apply hollow and keep this shell"
                  aria-label="Apply hollow"
                  disabled={
                    !isSingleMeshSelected ||
                    selectedObj.isAssembly ||
                    !hollowActive
                  }
                  onClick={() => {
                    cancelHollowPreview()
                    hollowEditSessionRef.current = null
                    const snap = hollowPendingRestoreRef.current.get(
                      selectedObj.id
                    )
                    if (snap) {
                      disposeMeshOpRestore(snap)
                      hollowPendingRestoreRef.current.delete(selectedObj.id)
                    }
                    hollowSuppressedRef.current.delete(selectedObj.id)
                    patchObject(
                      selectedObj.id,
                      (object) => bakeHollowModifier(object),
                      true
                    )
                    hollowAutoStartRef.current = selectedObj.id
                  }}
                  style={{
                    ...glass,
                    height: 32,
                    width: 74,
                    padding: 0,
                    borderRadius: rSm,
                    backgroundColor:
                      isSingleMeshSelected && !selectedObj.isAssembly && hollowActive
                        ? accent
                        : glass.backgroundColor,
                    border: `1px solid ${
                      isSingleMeshSelected && !selectedObj.isAssembly && hollowActive
                        ? accentBorder
                        : "rgba(255,255,255,0.12)"
                    }`,
                    fontWeight: 700,
                    fontSize: 12.5,
                    color: "#FFFFFF",
                    cursor:
                      isSingleMeshSelected && !selectedObj.isAssembly && hollowActive
                        ? "pointer"
                        : "not-allowed",
                    opacity:
                      isSingleMeshSelected && !selectedObj.isAssembly && hollowActive
                        ? 1
                        : 0.45,
                    flexShrink: 0,
                  }}
                >
                  Hollow
                </button>
              </div>
              <input
                type="range"
                aria-label="Wall Thickness (mm) slider"
                min={0}
                max={5}
                step={0.1}
                value={Math.min(5, wallThickness)}
                onPointerDown={() => {
                  hollowEditSessionRef.current = selectedObj.id
                }}
                onPointerUp={() => {
                  hollowEditSessionRef.current = null
                }}
                onBlur={() => {
                  hollowEditSessionRef.current = null
                }}
                onInput={(event: React.FormEvent<HTMLInputElement>) => {
                  const thickness = Math.min(
                    5,
                    Math.max(0, Number(event.currentTarget.value))
                  )
                  setWallInput(thickness.toFixed(2))
                  beginHollowEdit(selectedObj.id)
                  queueHollowPreview(
                    selectedObj.id,
                    thickness,
                    openTop,
                    openBottom
                  )
                }}
                onChange={() => {}}
                style={{
                  width: "100%",
                  accentColor: accent,
                  cursor: "pointer",
                  margin: 0,
                }}
              />
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 10.5,
                  color: "#64748B",
                }}
              >
                <span>Off</span>
                <span>5.00 mm</span>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span style={sectionTitle}>Open Top</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={openTop}
                  title="Cut through the top face for open boxes and trays"
                  onClick={() => {
                    const next = !openTop
                    setOpenTop(next)
                    cancelHollowPreview()
                    hollowEditSessionRef.current = null
                    if (hollowPreviewThickness < 0.05) return
                    beginHollowEdit(selectedObj.id)
                    runHollowPreview(
                      selectedObj.id,
                      hollowPreviewThickness,
                      next,
                      openBottom
                    )
                  }}
                  style={{
                    height: 28,
                    minWidth: 52,
                    padding: "0 10px",
                    borderRadius: rSm,
                    border: `1px solid ${openTop ? accentBorder : "rgba(255,255,255,0.16)"}`,
                    background: openTop ? accent : "rgba(255,255,255,0.06)",
                    color: openTop ? "#FFFFFF" : "#CBD5E1",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {openTop ? "On" : "Off"}
                </button>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span style={sectionTitle}>Open Bottom</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={openBottom}
                  title="Cut through the bottom face (build-plate side)"
                  onClick={() => {
                    const next = !openBottom
                    setOpenBottom(next)
                    cancelHollowPreview()
                    hollowEditSessionRef.current = null
                    if (hollowPreviewThickness < 0.05) return
                    beginHollowEdit(selectedObj.id)
                    runHollowPreview(
                      selectedObj.id,
                      hollowPreviewThickness,
                      openTop,
                      next
                    )
                  }}
                  style={{
                    height: 28,
                    minWidth: 52,
                    padding: "0 10px",
                    borderRadius: rSm,
                    border: `1px solid ${openBottom ? accentBorder : "rgba(255,255,255,0.16)"}`,
                    background: openBottom ? accent : "rgba(255,255,255,0.06)",
                    color: openBottom ? "#FFFFFF" : "#CBD5E1",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {openBottom ? "On" : "Off"}
                </button>
              </div>
              <div
                style={{
                  height: 1,
                  background: "rgba(255,255,255,0.12)",
                  margin: "4px 0 2px",
                }}
              />
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span style={sectionTitle}>Clip preview</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={clippingPreview.enabled}
                  title="Slice the view with world X / Y / Z planes"
                  onClick={() => {
                    setClippingPreview((current) => ({
                      ...current,
                      enabled: !current.enabled,
                    }))
                  }}
                  style={{
                    height: 28,
                    minWidth: 52,
                    padding: "0 10px",
                    borderRadius: rSm,
                    border: `1px solid ${clippingPreview.enabled ? accentBorder : "rgba(255,255,255,0.16)"}`,
                    background: clippingPreview.enabled ? accent : "rgba(255,255,255,0.06)",
                    color: clippingPreview.enabled ? "#FFFFFF" : "#CBD5E1",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {clippingPreview.enabled ? "On" : "Off"}
                </button>
              </div>
              {clippingPreview.enabled && isSingleMeshSelected && (
                <>
                  {(["x", "y", "z"] as const).map((axis) => (
                    <div
                      key={axis}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          fontSize: 11,
                          color: "#94A3B8",
                          fontWeight: 600,
                        }}
                      >
                        <span>{axis.toUpperCase()} plane</span>
                        <span>{`${Math.round(clippingPreview[axis])}%`}</span>
                      </div>
                      <input
                        type="range"
                        aria-label={`${axis.toUpperCase()} clip plane`}
                        min={0}
                        max={100}
                        step={1}
                        value={clippingPreview[axis]}
                        onChange={(event) => {
                          const value = Number(event.currentTarget.value)
                          setClippingPreview((current) => ({
                            ...current,
                            [axis]: value,
                          }))
                        }}
                        style={{
                          width: "100%",
                          accentColor: accent,
                          cursor: "pointer",
                          margin: 0,
                        }}
                      />
                    </div>
                  ))}
                  <div style={{ fontSize: 10.5, color: "#64748B", lineHeight: 1.35 }}>
                    0% shows the full axis. 50% shows half of the model on that axis.
                  </div>
                </>
              )}
              {hollowMessage && (
                <div
                  style={{
                    fontSize: 10.5,
                    lineHeight: 1.35,
                    color: hollowMessage.error ? "#FDBA74" : "#94A3B8",
                  }}
                >
                  {hollowMessage.text}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {!inspectorCollapsed && !isEditingText && toolMode !== "inflate" && toolMode !== "hollow" && (
        <>
          {selectedIds.length >= 2 && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                paddingBottom: 10,
                borderBottom: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 700, color: "#94A3B8" }}>
                Align Selection
              </span>
              {(["x", "y", "z"] as const).map((ax) => (
                <div
                  key={ax}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "24px repeat(3, 1fr)",
                    gap: 4,
                    alignItems: "center",
                  }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      color: axisInk(ax),
                      textTransform: "uppercase",
                    }}
                  >
                    {ax}
                  </span>
                  {(["min", "center", "max"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      title={`Align ${ax.toUpperCase()} ${mode}`}
                      onClick={() => handleAlignSelected(ax, mode)}
                      style={{
                        height: 26,
                        borderRadius: Math.min(4, rSm),
                        border: "1px solid rgba(255,255,255,0.14)",
                        backgroundColor: "rgba(255,255,255,0.06)",
                        color: "#E2E8F0",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        padding: 0,
                      }}
                    >
                      <Icon
                        name={`align-${ax}-${mode}`}
                        size={16}
                        accent={accentBorder}
                      />
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          {!inspectorCollapsed && !selectedObj.vectorData && (
            <div
              style={{
                display: "flex",
                justifyContent: "center",
                alignItems: "flex-start",
                gap: 8,
              }}
            >
              {[
                { kind: "solid", label: "Add" },
                { kind: "hole", label: "Hole" },
              ].map((option) => {
                const active =
                  option.kind === "solid"
                    ? !selectedObj.isHole
                    : selectedObj.isHole
                return (
                  <button
                    key={option.kind}
                    type="button"
                    title={option.kind === "solid" ? "Set as solid" : "Set as hole"}
                    aria-label={option.label}
                    onClick={() => {
                      if (option.kind === "solid") {
                        patchObject(selectedObj.id, (o) => ({ ...o, isHole: false }))
                        setAppearanceOpen((open) => !open || selectedObj.isHole)
                      } else {
                        patchObject(selectedObj.id, (o) => ({ ...o, isHole: true }))
                        setAppearanceOpen(false)
                      }
                    }}
                    style={{
                      width: 48,
                      minHeight: 44,
                      padding: "1px 4px",
                      border: "none",
                      borderRadius: rSm,
                      background: "transparent",
                      color: "#CBD5E1",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      gap: 5,
                      cursor: "pointer",
                    }}
                  >
                    <span
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: "50%",
                        border: active
                          ? option.kind === "hole"
                            ? "2px solid #FCA5A5"
                            : `2px solid ${accentBorder}`
                          : "2px solid transparent",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        color:
                          option.kind === "hole"
                            ? "#F87171"
                            : selectedObj.color || "#E2E8F0",
                      }}
                    >
                      <Icon
                        name={option.kind === "solid" ? "solidIcon" : "holeIcon"}
                        size={24}
                      />
                    </span>
                    <span
                      style={{
                        color: active ? "#FFFFFF" : "#CBD5E1",
                        fontSize: 11,
                        fontWeight: 700,
                        lineHeight: 1,
                      }}
                    >
                      {option.label}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          {!inspectorCollapsed && appearanceOpen && (
            <div
              onClick={(event) => event.stopPropagation()}
              style={{
                ...glass,
                position: "absolute",
                top: 94,
                right: 23,
                width: 244,
                maxWidth: "calc(100vw - 28px)",
                padding: 11,
                borderRadius: rSm,
                display: "flex",
                flexDirection: "column",
                gap: 10,
                zIndex: 25,
                boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
              }}
            >
              <div
                style={{
                  display: "flex",
                  gap: 6,
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                {PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    title={`Set color ${hex}`}
                    aria-label={`Set color ${hex}`}
                    onClick={() => {
                      patchObject(selectedObj.id, (o) => ({
                        ...o,
                        color: hex,
                        isHole: false,
                      }))
                      setAppearanceOpen(false)
                    }}
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 99,
                      backgroundColor: hex,
                      border:
                        selectedObj.color === hex
                          ? `2px solid ${accentBorder}`
                          : "1.5px solid rgba(255,255,255,0.5)",
                      padding: 0,
                      cursor: "pointer",
                      flexShrink: 0,
                    }}
                  />
                ))}
                <label
                  title="Custom color"
                  style={{
                    position: "relative",
                    width: 20,
                    height: 20,
                    borderRadius: 99,
                    background:
                      "conic-gradient(#EF4444, #F59E0B, #10B981, #38BDF8, #A78BFA, #EF4444)",
                    border: "1.5px solid rgba(255,255,255,0.7)",
                    cursor: "pointer",
                    overflow: "hidden",
                    flexShrink: 0,
                  }}
                >
                  <input
                    type="color"
                    value={selectedObj.color}
                    aria-label="Custom object color"
                    onPointerDown={startColorEdit}
                    onFocus={startColorEdit}
                    onBlur={() => {
                      colorEditSessionRef.current = null
                    }}
                    onChange={(event) => {
                      patchObject(selectedObj.id, (o) => ({
                        ...o,
                        color: event.target.value,
                        isHole: false,
                      }), false)
                      setAppearanceOpen(false)
                    }}
                    style={{
                      position: "absolute",
                      inset: -6,
                      width: 32,
                      height: 32,
                      opacity: 0,
                      cursor: "pointer",
                    }}
                  />
                </label>
              </div>
              {!selectedObj.isHole && (
                <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <span
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 11.5,
                      color: "#CBD5E1",
                    }}
                  >
                    <span>Opacity</span>
                    <strong style={{ color: accentBorder }}>
                      {Math.round((selectedObj.opacity ?? 1) * 100)}%
                    </strong>
                  </span>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    step={5}
                    value={Math.round((selectedObj.opacity ?? 1) * 100)}
                    onInput={(event: React.FormEvent<HTMLInputElement>) =>
                      patchObject(selectedObj.id, (o) => ({
                        ...o,
                        opacity: Number(event.currentTarget.value) / 100,
                      }), false)
                    }
                    style={{ width: "100%", accentColor: accent, cursor: "pointer", margin: 0 }}
                  />
                </label>
              )}
            </div>
          )}

          {/* SCALE SECTION */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={sectionHead}>
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span style={sectionTitle}>Scale</span>
                <button
                  type="button"
                  title="Lock Proportions"
                  onClick={() => setLockProp((v) => !v)}
                  style={{
                    ...miniChip(false),
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: lockProp ? accentBorder : "#F0A8A8",
                    backgroundColor: lockProp
                      ? "rgba(94, 234, 212, 0.14)"
                      : "rgba(248, 113, 113, 0.1)",
                    border: lockProp
                      ? `1px solid ${accentBorder}`
                      : "1px solid rgba(248, 113, 113, 0.45)",
                  }}
                >
                  <Icon name={lockProp ? "lock" : "unlock"} size={9} />
                </button>
              </div>
              <TransformSectionActions
                modified={isScaleModified}
                acceptTitle="Apply scale and reset to 100%"
                onAccept={onAcceptScale}
                resetTitle="Reset Scale"
                onReset={() =>
                  patchObject(selectedObj.id, (o) => {
                    const home = getTransformHome(o).scale
                    return { ...o, scale: { ...home } }
                  })
                }
              />
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 6,
              }}
            >
              {(["x", "y", "z"] as const).map((ax) => (
                <label key={ax} style={lbl}>
                  <span style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ color: axisInk(ax) }}>{ax.toUpperCase()}</span>
                    <span style={{ position: "relative", marginLeft: 2 }}>
                      <button
                        type="button"
                        title="Cycle scale units; cm and mm also change position units"
                        aria-label={`Scale unit for ${ax.toUpperCase()}: ${scaleUnit}. Click to change`}
                        onClick={() => {
                          const nextUnit =
                            scaleUnit === "cm"
                              ? "mm"
                              : scaleUnit === "mm"
                                ? "%"
                                : "cm"
                          setScaleUnit(nextUnit)
                          if (nextUnit !== "%") setLengthUnit(nextUnit)
                        }}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#94A3B8",
                          padding: 0,
                          font: "inherit",
                          fontWeight: 400,
                          cursor: "pointer",
                        }}
                      >
                        ({scaleUnit})
                      </button>
                    </span>
                  </span>
                  <StepperNumberInput
                    className="adivi-num-input"
                    type="number"
                    data-transform-kind="scale"
                    data-transform-axis={ax}
                    stepBy={
                      scaleUnit === "%"
                        ? scaleBaseDim[ax] > 0
                          ? (0.05 / scaleBaseDim[ax]) * 100
                          : 1
                        : lengthToDisplay(0.05, scaleUnit)
                    }
                    step={
                      scaleUnit === "%"
                        ? scaleBaseDim[ax] > 0
                          ? (0.05 / scaleBaseDim[ax]) * 100
                          : "any"
                        : lengthToDisplay(0.05, scaleUnit)
                    }
                    value={dimInputs[ax]}
                    onChange={(e) => {
                      const raw = e.target.value
                      const num = parseFloat(raw)
                      const k = `s${ax}` as "sx" | "sy" | "sz"
                      if (!lockProp || isNaN(num) || num <= 0) {
                        setDimInputs((p) => ({
                          ...p,
                          [ax]: raw,
                        }))
                        if (!isNaN(num) && num > 0) {
                          const s = scaleFactorFromDisplay(
                            num,
                            scaleBaseDim[ax],
                            scaleUnit
                          )
                          patchObject(
                            selectedObj.id,
                            (o) => ({
                              ...o,
                              scale: { ...o.scale, [k]: s },
                            }),
                            false
                          )
                        }
                      } else {
                        const targetScale = scaleFactorFromDisplay(
                          num,
                          scaleBaseDim[ax],
                          scaleUnit
                        )
                        const startScale = getScaleEditStart()
                        const factor = targetScale / startScale[k]
                        const nextScale = {
                          sx: startScale.sx * factor,
                          sy: startScale.sy * factor,
                          sz: startScale.sz * factor,
                        }
                        setDimInputs({
                          x:
                            ax === "x"
                              ? raw
                              : fmtTransform(
                                  scaleSizeToDisplay(
                                    scaleBaseDim.x * nextScale.sx,
                                    scaleBaseDim.x,
                                    scaleUnit
                                  )
                                ),
                          y:
                            ax === "y"
                              ? raw
                              : fmtTransform(
                                  scaleSizeToDisplay(
                                    scaleBaseDim.y * nextScale.sy,
                                    scaleBaseDim.y,
                                    scaleUnit
                                  )
                                ),
                          z:
                            ax === "z"
                              ? raw
                              : fmtTransform(
                                  scaleSizeToDisplay(
                                    scaleBaseDim.z * nextScale.sz,
                                    scaleBaseDim.z,
                                    scaleUnit
                                  )
                                ),
                        })
                        patchObject(
                          selectedObj.id,
                          (o) => ({
                            ...o,
                            scale: nextScale,
                          }),
                          false
                        )
                      }
                    }}
                    onFocus={() => {
                      scaleEditStartRef.current = {
                        objectId: selectedObj.id,
                        scale: { ...selectedObj.scale },
                      }
                      fineScaleCommitRef.current = false
                    }}
                    onBlur={(e) => {
                      commitScaleAxis(
                        ax,
                        e.currentTarget.value,
                        fineScaleCommitRef.current
                      )
                      fineScaleCommitRef.current = false
                      scaleEditStartRef.current = null
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()
                        fineScaleCommitRef.current = e.altKey || e.ctrlKey
                        e.currentTarget.blur()
                      }
                    }}
                    style={inp}
                  />
                </label>
              ))}
            </div>
          </div>

          {!selectedObj.vectorData && (
          <>
          {/* POSITION SECTION */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              paddingTop: 10,
              borderTop: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            <div style={sectionHead}>
              <span style={sectionTitle}>Position</span>
              <TransformSectionActions
                modified={isPosModified}
                acceptTitle="Apply position and reset to X=0, Y=0, Z=0"
                onAccept={onAcceptPos}
                resetTitle="Reset Position"
                onReset={() =>
                  patchObject(selectedObj.id, (o) => ({
                    ...o,
                    pos: { ...getTransformHome(o).pos },
                  }))
                }
              />
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 6,
              }}
            >
              {(["x", "y", "z"] as const).map((ax) => (
                <label key={ax} style={lbl}>
                  <span>
                    <span style={{ color: axisInk(ax) }}>{ax.toUpperCase()}</span> (
                    {lengthUnit})
                  </span>
                  <StepperNumberInput
                    className="adivi-num-input"
                    type="number"
                    data-transform-kind="position"
                    data-transform-axis={ax}
                    stepBy={lengthToDisplay(0.05, lengthUnit)}
                    step={lengthToDisplay(0.05, lengthUnit)}
                    value={posInputs[ax]}
                    onChange={(e) => {
                      const raw = e.target.value
                      const num = parseFloat(raw)
                      setPosInputs((p) => ({
                        ...p,
                        [ax]: raw,
                      }))
                      if (!isNaN(num)) {
                        patchObject(
                          selectedObj.id,
                          (o) => ({
                            ...o,
                            pos: {
                              ...o.pos,
                              [ax]: lengthFromDisplay(num, lengthUnit),
                            },
                          }),
                          false
                        )
                      }
                    }}
                    onBlur={(e) => {
                      commitPosAxis(
                        ax,
                        e.currentTarget.value,
                        finePosCommitRef.current
                      )
                      finePosCommitRef.current = false
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()
                        finePosCommitRef.current = e.altKey || e.ctrlKey
                        e.currentTarget.blur()
                      }
                    }}
                    style={inp}
                  />
                </label>
              ))}
            </div>
          </div>

          {/* ROTATION SECTION */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              paddingTop: 10,
              borderTop: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            <div style={sectionHead}>
              <span style={sectionTitle}>Rotation</span>
              <TransformSectionActions
                modified={isRotModified}
                acceptTitle="Apply rotation and reset to X=0°, Y=0°, Z=0°"
                onAccept={onAcceptRot}
                resetTitle="Reset Rotation"
                onReset={() =>
                  patchObject(selectedObj.id, (o) => ({
                    ...o,
                    rot: { ...getTransformHome(o).rot },
                  }))
                }
              />
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 6,
              }}
            >
              {(["x", "y", "z"] as const).map((ax) => (
                <label key={ax} style={lbl}>
                  <span>
                    <span style={{ color: axisInk(ax) }}>{ax.toUpperCase()}</span> (°)
                  </span>
                  <StepperNumberInput
                    className="adivi-num-input"
                    type="number"
                    data-transform-kind="rotation"
                    data-transform-axis={ax}
                    stepBy={SNAP_ROTATION_DEG_STEP}
                    step={SNAP_ROTATION_DEG_STEP}
                    value={rotInputs[ax]}
                    onChange={(e) => {
                      const raw = e.target.value
                      const num = parseFloat(raw.replace(",", "."))
                      setRotInputs((p) => ({
                        ...p,
                        [ax]: Number.isFinite(num) ? fmt(num) : raw,
                      }))
                    }}
                    onBlur={(e) => commitRotAxis(ax, e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()
                        e.currentTarget.blur()
                      }
                    }}
                    style={inp}
                  />
                </label>
              ))}
            </div>
          </div>

          </>
          )}

          {edgeKind && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                paddingTop: 10,
                borderTop: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              <div style={sectionHead}>
                <span style={sectionTitle}>
                  {edgeKind === "box" ? "Box" : "Cylinder"} edges
                </span>
                <TransformSectionActions
                  modified={edgeTreatment !== "none"}
                  acceptTitle="Accept edge treatment as mesh"
                  onAccept={() =>
                    patchObject(selectedObj.id, (object) => ({
                      ...object,
                      primitiveKind: undefined,
                      boxEdgeTreatment: undefined,
                      boxEdgeSizeMm: undefined,
                      cylinderEdgeTreatment: undefined,
                      cylinderEdgeSizeMm: undefined,
                    }))
                  }
                  resetTitle="Reset edge treatment"
                  onReset={() => updateEdgeTreatment("none")}
                />
              </div>
              <div style={{ display: "flex", gap: 5 }}>
                {(
                  [
                    { value: "none", label: "None" },
                    { value: "chamfer", label: "Chamfer" },
                    { value: "fillet", label: "Fillet" },
                  ] as const
                ).map(({ value, label }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={edgeTreatment === value}
                    onClick={() => updateEdgeTreatment(value)}
                    style={{
                      ...neutralChipBtn(edgeTreatment === value),
                      height: 25,
                      flex: 1,
                      fontSize: 11.5,
                      fontWeight: 700,
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {edgeTreatment !== "none" && (
                <label style={lbl}>
                  <span>Edge size ({lengthUnit})</span>
                  <StepperNumberInput
                    segmented
                    className="adivi-num-input"
                    type="number"
                    aria-label={`Edge size (${lengthUnit})`}
                    min={lengthUnit === "mm" ? 0.5 : 0.05}
                    max={lengthToDisplay(
                      Math.max(
                        0.1,
                        Math.min(
                          edgeDimensionsMm.x,
                          edgeDimensionsMm.y,
                          edgeDimensionsMm.z
                        ) /
                          2 -
                          0.1
                      ) / 10,
                      lengthUnit
                    )}
                    step={lengthUnit === "mm" ? 0.5 : 0.05}
                    stepBy={lengthUnit === "mm" ? 0.5 : 0.05}
                    value={edgeSizeInput}
                    onChange={(event) => {
                      event.currentTarget.setCustomValidity("")
                      const value = limitToTwoDecimals(event.currentTarget.value)
                      const parsed = Number(value.replace(",", "."))
                      const formatted = Number.isFinite(parsed) ? fmt(parsed) : value
                      event.currentTarget.value = formatted
                      setEdgeSizeInput(formatted)
                      updateEdgeSize(event.currentTarget)
                    }}
                    onBlur={(event) => {
                      const valid = updateEdgeSize(event.currentTarget, true)
                      edgeEditSessionRef.current = null
                      if (valid) {
                        const parsed = Number(event.currentTarget.value.replace(",", "."))
                        setEdgeSizeInput(fmt(parsed))
                      } else {
                        event.currentTarget.setCustomValidity("")
                        setEdgeSizeInput(
                          fmt(lengthToDisplay(edgeSizeMm / 10, lengthUnit))
                        )
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault()
                        event.currentTarget.blur()
                      }
                    }}
                    style={inp}
                  />
                </label>
              )}
            </div>
          )}

          {selectedObj.primitiveKind === "prism" && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                paddingTop: 10,
                borderTop: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              <span style={sectionTitle}>Hex Prism</span>
              <label style={lbl}>
                <span>Walls</span>
                <div style={{ display: "flex", alignItems: "center", width: "100%" }}>
                  <button
                    type="button"
                    title="Decrease walls"
                    disabled={prismWalls <= 3}
                    onClick={() => updatePrismWalls(Math.max(3, prismWalls - 1))}
                    style={{
                      ...inp,
                      width: 32,
                      height: 28,
                      padding: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      cursor: prismWalls <= 3 ? "default" : "pointer",
                      fontSize: 16,
                      fontWeight: 400,
                    }}
                  >
                    −
                  </button>
                  <input
                    className="adivi-num-input"
                    type="number"
                    aria-label="Hex prism walls"
                    min={3}
                    max={64}
                    step={1}
                    value={prismWallsInput}
                    onChange={(event) => {
                      event.currentTarget.setCustomValidity("")
                      setPrismWallsInput(event.target.value)
                      updatePrismWalls(event.currentTarget)
                    }}
                    onBlur={(event) => {
                      const valid = updatePrismWalls(event.currentTarget, true)
                      prismEditSessionRef.current = null
                      if (!valid) {
                        event.currentTarget.setCustomValidity("")
                        setPrismWallsInput(String(prismWalls))
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault()
                        event.currentTarget.blur()
                      }
                    }}
                    style={{ ...inp, flex: 1, minWidth: 0, margin: "0 4px" }}
                  />
                  <button
                    type="button"
                    title="Increase walls"
                    disabled={prismWalls >= 64}
                    onClick={() => updatePrismWalls(Math.min(64, prismWalls + 1))}
                    style={{
                      ...inp,
                      width: 32,
                      height: 28,
                      padding: 0,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      flexShrink: 0,
                      cursor: prismWalls >= 64 ? "default" : "pointer",
                      fontSize: 16,
                      fontWeight: 400,
                    }}
                  >
                    +
                  </button>
                </div>
              </label>
            </div>
          )}

          {ringKind && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                paddingTop: 10,
                borderTop: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              <span style={sectionTitle}>
                {ringKind === "pipe" ? "Pipe" : "Torus"} dimensions
              </span>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: 6,
                }}
              >
                {(
                  [
                    {
                      key: "outerDiameter" as const,
                      dimension: "outerDiameterMm" as const,
                      label: "Outer",
                    },
                    {
                      key: "holeDiameter" as const,
                      dimension: "holeDiameterMm" as const,
                      label: "Hole",
                    },
                  ] as const
                ).map(({ key, dimension, label }) => {
                  const minMm =
                    dimension === "outerDiameterMm"
                      ? ringDimensions.holeDiameterMm + 1
                      : 1
                  const maxMm =
                    dimension === "holeDiameterMm"
                      ? ringDimensions.outerDiameterMm - 1
                      : undefined
                  const minDisplay = lengthToDisplay(minMm / 10, lengthUnit)
                  const maxDisplay =
                    maxMm === undefined
                      ? undefined
                      : lengthToDisplay(maxMm / 10, lengthUnit)
                  return (
                    <label key={key} style={lbl}>
                      <span>
                        {label} ({lengthUnit})
                      </span>
                      <input
                        className="adivi-num-input"
                        type="number"
                        aria-label={`${label} (${lengthUnit})`}
                        min={
                          dimension === "outerDiameterMm"
                            ? minDisplay
                            : 0
                        }
                        max={maxDisplay}
                        step={1}
                        value={ringInputs[key]}
                        onChange={(event) => {
                          event.currentTarget.setCustomValidity("")
                          const value = limitToTwoDecimals(
                            event.currentTarget.value
                          )
                          const parsed = Number(value.replace(",", "."))
                          const formatted = Number.isFinite(parsed) ? fmt(parsed) : value
                          event.currentTarget.value = formatted
                          setRingInputs((current) => ({
                            ...current,
                            [key]: formatted,
                          }))
                          updateRingDimension(dimension, event.currentTarget)
                        }}
                        onBlur={(event) => {
                          const valid = updateRingDimension(
                            dimension,
                            event.currentTarget,
                            true
                          )
                          ringEditSessionRef.current = null
                          if (valid) {
                            const parsed = Number(
                              event.currentTarget.value.replace(",", ".")
                            )
                            setRingInputs((current) => ({
                              ...current,
                              [key]: fmt(parsed),
                            }))
                          } else {
                            event.currentTarget.setCustomValidity("")
                            setRingInputs((current) => ({
                              ...current,
                              [key]: fmt(
                                lengthToDisplay(
                                  ringDimensions[dimension] / 10,
                                  lengthUnit
                                )
                              ),
                            }))
                          }
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault()
                            event.currentTarget.blur()
                          }
                        }}
                        style={inp}
                      />
                    </label>
                  )
                })}
              </div>
            </div>
          )}

        </>
      )}

      {!inspectorCollapsed && !isEditingText && toolMode === "inflate" && (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              paddingTop: 10,
              borderTop: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            {isSingleMeshSelected && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  paddingBottom: 10,
                  borderBottom: "1px solid rgba(255,255,255,0.12)",
                }}
              >
                <div style={sectionHead}>
                  <span style={sectionTitle}>Remesh resolution</span>
                  {showRemeshReset && (
                    <button
                      type="button"
                      title="Revert last Remesh on this object"
                      aria-label="Reset remesh"
                      onClick={() => {
                        const snap = remeshRestoreRef.current
                        if (!snap || snap.objectId !== selectedObj.id) return
                        inflateEditSessionRef.current = null
                        patchObject(
                          selectedObj.id,
                          (object) => restoreFromMeshOp(object, snap),
                          true
                        )
                        disposeMeshOpRestore(snap)
                        remeshRestoreRef.current = null
                        setShowRemeshReset(false)
                      }}
                      style={{
                        ...miniChip(false),
                        color: RESET_ORANGE,
                      }}
                    >
                      <Icon name="reset" size={10} />
                    </button>
                  )}
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", flex: 1 }}>
                    <button
                      type="button"
                      title="Decrease remesh level"
                      onClick={() => setRemeshInput(String(getNextRemeshPreset(remeshValue, "down")))}
                      style={{
                        ...inp,
                        width: 32,
                        height: 28,
                        padding: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        cursor: "pointer",
                        fontSize: 16,
                        fontWeight: 400,
                      }}
                    >
                      −
                    </button>
                    <input
                      className="adivi-num-input"
                      type="number"
                      aria-label="Remesh resolution"
                      min={1}
                      max={10}
                      value={remeshInput}
                      onChange={(event) => {
                        const parsed = parseInt(event.currentTarget.value, 10)
                        if (Number.isFinite(parsed)) {
                          setRemeshInput(String(Math.max(1, Math.min(10, parsed))))
                        }
                      }}
                      onBlur={() => {
                        const parsed = parseInt(remeshInput, 10)
                        setRemeshInput(
                          Number.isFinite(parsed)
                            ? String(Math.max(1, Math.min(10, parsed)))
                            : "1"
                        )
                      }}
                      style={{ ...inp, flex: 1, minWidth: 0, textAlign: "center", margin: "0 4px" }}
                    />
                    <button
                      type="button"
                      title="Increase remesh level"
                      onClick={() => setRemeshInput(String(getNextRemeshPreset(remeshValue, "up")))}
                      style={{
                        ...inp,
                        width: 32,
                        height: 28,
                        padding: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        cursor: "pointer",
                        fontSize: 16,
                        fontWeight: 400,
                      }}
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    title="Rebuild the mesh at this level"
                    disabled={!canRemesh}
                    onClick={() => {
                      inflateEditSessionRef.current = null
                      if (remeshRestoreRef.current) {
                        disposeMeshOpRestore(remeshRestoreRef.current)
                      }
                      remeshRestoreRef.current = captureMeshOpRestore(selectedObj)
                      setShowRemeshReset(true)
                      patchObject(
                        selectedObj.id,
                        (o) => remeshObject(o, remeshValue, false),
                        true
                      )
                    }}
                    style={{
                      ...glass,
                      height: 32,
                      width: 74,
                      padding: 0,
                      borderRadius: rSm,
                      backgroundColor: canRemesh ? accent : glass.backgroundColor,
                      border: `1px solid ${canRemesh ? accentBorder : "rgba(255,255,255,0.12)"}`,
                      fontWeight: 700,
                      fontSize: 12.5,
                      cursor: canRemesh ? "pointer" : "not-allowed",
                      opacity: canRemesh ? 1 : 0.45,
                      flexShrink: 0,
                    }}
                  >
                    Remesh
                  </button>
                </div>
                <div style={{ fontSize: 10.5, color: "#94A3B8", lineHeight: 1.35 }}>
                  Remesh the model. Try to keep it as low as possible.
                </div>
                {remeshValue >= 8 && (
                  <div
                    style={{
                      fontSize: 10.5,
                      lineHeight: 1.35,
                      color: "#FDBA74",
                      borderRadius: 4,
                      border: "1px solid rgba(251,146,60,0.35)",
                      backgroundColor: "rgba(251,146,60,0.08)",
                      padding: "6px 7px",
                    }}
                  >
                    High resolution may use a lot of memory and could freeze or crash the app/device.
                  </div>
                )}
              </div>
            )}
            {isSingleMeshSelected && (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                  paddingBottom: 10,
                  borderBottom: "1px solid rgba(255,255,255,0.12)",
                }}
              >
                <div style={sectionHead}>
                  <span style={sectionTitle}>Clay Polish</span>
                  {showPolishReset && (
                    <button
                      type="button"
                      title="Revert last Clay Polish on this object"
                      aria-label="Reset polish"
                      onClick={() => {
                        const snap = polishRestoreRef.current
                        if (!snap || snap.objectId !== selectedObj.id) return
                        inflateEditSessionRef.current = null
                        patchObject(
                          selectedObj.id,
                          (object) => restoreFromMeshOp(object, snap),
                          true
                        )
                        disposeMeshOpRestore(snap)
                        polishRestoreRef.current = null
                        setShowPolishReset(false)
                      }}
                      style={{
                        ...miniChip(false),
                        color: RESET_ORANGE,
                      }}
                    >
                      <Icon name="reset" size={10} />
                    </button>
                  )}
                </div>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", flex: 1 }}>
                    <button
                      type="button"
                      title="Decrease clay polish level"
                      onClick={() => setPolishInput(String(getNextPolishPreset(polishValue, "down")))}
                      style={{
                        ...inp,
                        width: 32,
                        height: 28,
                        padding: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        cursor: "pointer",
                        fontSize: 16,
                        fontWeight: 400,
                      }}
                    >
                      −
                    </button>
                    <input
                      className="adivi-num-input"
                      type="number"
                      aria-label="Clay Polish level"
                      min={1}
                      max={5}
                      value={polishInput}
                      onChange={(event) => {
                        const parsed = parseInt(event.currentTarget.value, 10)
                        if (Number.isFinite(parsed)) {
                          setPolishInput(String(Math.max(1, Math.min(5, parsed))))
                        }
                      }}
                      onBlur={() => {
                        const parsed = parseInt(polishInput, 10)
                        setPolishInput(
                          Number.isFinite(parsed)
                            ? String(Math.max(1, Math.min(5, parsed)))
                            : "1"
                        )
                      }}
                      style={{ ...inp, flex: 1, minWidth: 0, textAlign: "center", margin: "0 4px" }}
                    />
                    <button
                      type="button"
                      title="Increase clay polish level"
                      onClick={() => setPolishInput(String(getNextPolishPreset(polishValue, "up")))}
                      style={{
                        ...inp,
                        width: 32,
                        height: 28,
                        padding: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                        cursor: "pointer",
                        fontSize: 16,
                        fontWeight: 400,
                      }}
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    title="Polish the selected mesh"
                    disabled={!canPolish}
                    onClick={() => {
                      inflateEditSessionRef.current = null
                      if (polishRestoreRef.current) {
                        disposeMeshOpRestore(polishRestoreRef.current)
                      }
                      polishRestoreRef.current = captureMeshOpRestore(selectedObj)
                      setShowPolishReset(true)
                      patchObject(
                        selectedObj.id,
                        (o) => clayPolishObject(o, polishValue),
                        true
                      )
                    }}
                    style={{
                      ...glass,
                      height: 32,
                      width: 74,
                      padding: 0,
                      borderRadius: rSm,
                      backgroundColor: canPolish ? accent : glass.backgroundColor,
                      border: `1px solid ${canPolish ? accentBorder : "rgba(255,255,255,0.12)"}`,
                      fontWeight: 700,
                      fontSize: 12.5,
                      cursor: canPolish ? "pointer" : "not-allowed",
                      opacity: canPolish ? 1 : 0.45,
                      flexShrink: 0,
                    }}
                  >
                    Polish
                  </button>
                </div>
                <div style={{ fontSize: 10.5, color: "#94A3B8", lineHeight: 1.35 }}>
                  Smooth voxel bumps while preserving edges and volume.
                </div>
              </div>
            )}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "88px 26px 1fr",
                gap: 6,
                alignItems: "stretch",
              }}
            >
              <span
                title={`${selectedTriCount.toLocaleString()} triangles`}
                style={{
                  height: 26,
                  minWidth: 0,
                  borderRadius: Math.min(5, rSm),
                  border: "1px solid rgba(255,255,255,0.14)",
                  backgroundColor: "rgba(255,255,255,0.04)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "0 4px",
                  fontSize: 11.5,
                  fontWeight: 700,
                  fontVariantNumeric: "tabular-nums",
                  color: accentBorder,
                  whiteSpace: "nowrap",
                  cursor: "help",
                }}
              >
                {selectedTriCount.toLocaleString()}
              </span>
              <div
                style={{
                  height: 26,
                  display: "grid",
                  gridTemplateColumns: "1fr",
                }}
              >
                <button
                  type="button"
                  title="Show triangle wireframe"
                  aria-label="Show triangle wireframe"
                  onClick={() => {
                    setShowQuads(false)
                    setShowWireframe((value) => !value)
                  }}
                  style={{
                    height: 26,
                    minWidth: 0,
                    padding: 0,
                    borderRadius: Math.min(5, rSm),
                    border: `1px solid ${showWireframe ? accentBorder : "rgba(255,255,255,0.14)"}`,
                    backgroundColor: showWireframe ? accent : "rgba(255,255,255,0.06)",
                    color: "#FFF",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                >
                  <Icon name="tris" size={12} />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setSimplifyOpen((v) => !v)}
                style={{
                  height: 26,
                  width: "100%",
                  minWidth: 0,
                  boxSizing: "border-box",
                  borderRadius: Math.min(5, rSm),
                  border: `1px solid ${simplifyOpen ? accentBorder : "rgba(255,255,255,0.14)"}`,
                  backgroundColor: simplifyOpen
                    ? accent
                    : "rgba(255,255,255,0.06)",
                  color: "#FFF",
                  fontSize: 11.5,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                  cursor: "pointer",
                }}
              >
                <Icon name="simplify" size={13} />
                <span>Simplify</span>
              </button>
            </div>

            {simplifyOpen && (
              <div
                style={{
                  padding: 8,
                  borderRadius: Math.min(5, rSm),
                  backgroundColor: "rgba(0, 0, 0, 0.55)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 11.5,
                    color: "#CBD5E1",
                  }}
                >
                  <span>Reduce Triangles</span>
                  <strong style={{ color: accentBorder }}>{simplifyPercent}%</strong>
                </div>
                <input
                  type="range"
                  min={10}
                  max={85}
                  step={5}
                  value={simplifyPercent}
                  onChange={(e) => setSimplifyPercent(Number(e.target.value))}
                  style={{ width: "100%", accentColor: accent, cursor: "pointer" }}
                />
                <button
                  type="button"
                  onClick={handleSimplifySelected}
                  style={{
                    height: 26,
                    borderRadius: 4,
                    border: "none",
                    backgroundColor: accent,
                    color: "#FFF",
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Apply Decimation
                </button>
              </div>
            )}
          </div>
      )}

      {!inspectorCollapsed && !isEditingText && toolMode !== "inflate" && toolMode !== "hollow" && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "auto auto minmax(0, 1fr) auto",
              alignItems: "center",
              gap: 7,
              width: "100%",
              paddingTop: 8,
              borderTop: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            <span style={sectionTitle}>Snapping:</span>
            <input
              type="checkbox"
              checked={snapEnabled}
              onChange={(event) =>
                setSnapEnabled(event.currentTarget.checked)
              }
              aria-label="Enable snapping"
              title="Snap position and scale"
              style={{
                margin: 0,
                accentColor: accentBorder,
                cursor: "pointer",
              }}
            />
            <StepperNumberInput
              className="adivi-num-input"
              type="number"
              min={lengthToDisplay(0.001, lengthUnit)}
              step={lengthToDisplay(0.05, lengthUnit)}
              stepBy={lengthToDisplay(0.05, lengthUnit)}
              value={snapStepInput}
              aria-label={`Snap interval in ${lengthUnit}`}
              title={`Snap interval in ${lengthUnit}`}
              onChange={(event) => {
                const raw = limitToTwoDecimals(event.currentTarget.value)
                const value = Number(raw.replace(",", "."))
                const formatted = Number.isFinite(value) ? fmt(value) : raw
                event.currentTarget.value = formatted
                setSnapStepInput(formatted)
                const valueMm = lengthFromDisplay(value, lengthUnit) * 10
                if (Number.isFinite(valueMm) && valueMm >= 0.01) {
                  setSnapStepMm(Math.round(valueMm * 100) / 100)
                }
              }}
              onBlur={(event) => {
                const value = Number(
                  event.currentTarget.value.replace(",", ".")
                )
                const valueMm = lengthFromDisplay(value, lengthUnit) * 10
                if (!Number.isFinite(valueMm) || valueMm < 0.01) {
                  setSnapStepInput(
                    fmt(lengthToDisplay(snapStepMm / 10, lengthUnit))
                  )
                  return
                }
                const normalizedMm = Math.max(
                  0.01,
                  Math.round(valueMm * 100) / 100
                )
                setSnapStepMm(normalizedMm)
                setSnapStepInput(
                  fmt(lengthToDisplay(normalizedMm / 10, lengthUnit))
                )
              }}
              style={{ ...inp, minWidth: 0 }}
            />
            <span
              style={{
                color: "#CBD5E1",
                fontSize: 12,
                fontWeight: 400,
                whiteSpace: "nowrap",
              }}
            >
              {lengthUnit}
            </span>
          </div>
        </>
      )}

      {!inspectorCollapsed && (
        <div
          className="adivi-panel-resize-handle"
          title="Drag vertically to resize Mesh panel"
          onPointerDown={(event) => {
            event.stopPropagation()
            const startY = event.clientY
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
          }}
          style={{
            height: 11,
            minHeight: 11,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "ns-resize",
            touchAction: "none",
          }}
        >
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
          title="Drag horizontally to resize Mesh panel"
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
