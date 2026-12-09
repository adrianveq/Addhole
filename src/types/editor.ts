import * as THREE from "three"
import * as React from "react"

export type ToolMode = "transform" | "move" | "rotate" | "scale" | "inflate" | "hollow" | "pen"
export type LengthUnit = "cm" | "mm"
export type ScaleDimUnit = LengthUnit | "%"
/** Scale can use %; position and mesh size use {@link LengthUnit}. */
export type DimUnit = ScaleDimUnit
export type BevelMode = "fillet" | "chamfer"
export type BoxEdgeTreatment = BevelMode | "none"
export type SnapAction = "clipboard" | "file"

/** World-space clip sliders. 0% shows the full axis, 50% shows half. */
export type ClippingPreviewState = {
  enabled: boolean
  x: number
  y: number
  z: number
}

export const DEFAULT_CLIPPING_PREVIEW: ClippingPreviewState = {
  enabled: false,
  x: 0,
  y: 0,
  z: 50,
}

export interface PlateAxisVisibility {
  x: boolean
  y: boolean
  z: boolean
}

export const DEFAULT_EDGE_SIZE_MM = 1
export const DEFAULT_PRISM_WALLS = 6

/** Primitives that support chamfer/fillet on their vertical edges (not pipe/torus/sphere/text). */
export const EDGE_BEVEL_PRIMITIVE_KINDS = [
  "box",
  "cylinder",
  "prism",
  "cone",
  "pyramid",
  "arch",
  "wedge",
] as const

export type EdgeBevelPrimitiveKind = (typeof EDGE_BEVEL_PRIMITIVE_KINDS)[number]

export const PRIMITIVE_EDGE_SECTION_LABELS: Record<EdgeBevelPrimitiveKind, string> = {
  box: "Box",
  cylinder: "Cylinder",
  prism: "Prism",
  cone: "Cone",
  pyramid: "Pyramid",
  arch: "Arch",
  wedge: "Wedge",
}

export function primitiveSupportsEdgeBevel(
  kind?: PrimitiveKind
): kind is EdgeBevelPrimitiveKind {
  return (
    kind !== undefined &&
    (EDGE_BEVEL_PRIMITIVE_KINDS as readonly string[]).includes(kind)
  )
}

export function readPrimitiveEdgeTreatment(
  object: Pick<SceneObject, "primitiveKind" | "edgeTreatment" | "boxEdgeTreatment" | "cylinderEdgeTreatment">
): BoxEdgeTreatment {
  if (object.edgeTreatment !== undefined) return object.edgeTreatment
  if (object.primitiveKind === "cylinder") {
    return object.cylinderEdgeTreatment ?? "none"
  }
  if (object.primitiveKind === "box") {
    return object.boxEdgeTreatment ?? "none"
  }
  return "none"
}

export function readPrimitiveEdgeSizeMm(
  object: Pick<
    SceneObject,
    "primitiveKind" | "edgeSizeMm" | "boxEdgeSizeMm" | "cylinderEdgeSizeMm"
  >
): number {
  if (object.edgeSizeMm !== undefined) return object.edgeSizeMm
  if (object.primitiveKind === "cylinder") {
    return object.cylinderEdgeSizeMm ?? DEFAULT_EDGE_SIZE_MM
  }
  if (object.primitiveKind === "box") {
    return object.boxEdgeSizeMm ?? DEFAULT_EDGE_SIZE_MM
  }
  return DEFAULT_EDGE_SIZE_MM
}

export function primitiveHasActiveEdgeBevel(
  object: Pick<SceneObject, "primitiveKind" | "edgeTreatment" | "boxEdgeTreatment" | "cylinderEdgeTreatment">
): boolean {
  const treatment = readPrimitiveEdgeTreatment(object)
  return treatment === "fillet" || treatment === "chamfer"
}

export function primitiveEdgeStatePatch(
  kind: PrimitiveKind,
  treatment: BoxEdgeTreatment,
  sizeMm: number
): Partial<SceneObject> {
  const active = treatment === "fillet" || treatment === "chamfer"
  const patch: Partial<SceneObject> = {
    edgeTreatment: active ? treatment : undefined,
    edgeSizeMm: active ? sizeMm : undefined,
  }
  if (kind === "box") {
    patch.boxEdgeTreatment = active ? treatment : undefined
    patch.boxEdgeSizeMm = active ? sizeMm : undefined
  }
  if (kind === "cylinder") {
    patch.cylinderEdgeTreatment = active ? treatment : undefined
    patch.cylinderEdgeSizeMm = active ? sizeMm : undefined
  }
  return patch
}

export function clearedPrimitiveEdgeFields(): Partial<SceneObject> {
  return {
    edgeTreatment: undefined,
    edgeSizeMm: undefined,
    boxEdgeTreatment: undefined,
    boxEdgeSizeMm: undefined,
    cylinderEdgeTreatment: undefined,
    cylinderEdgeSizeMm: undefined,
  }
}

export type PrimitiveKind =
  | "box"
  | "roundedBox"
  | "cylinder"
  | "sphere"
  | "hemisphere"
  | "cone"
  | "pyramid"
  | "prism"
  | "torus"
  | "pipe"
  | "wedge"
  | "arch"
  | "text"

export interface RingDimensions {
  outerDiameterMm: number
  holeDiameterMm: number
}

export type PipeDimensions = RingDimensions

export const DEFAULT_PIPE_DIMENSIONS: RingDimensions = {
  outerDiameterMm: 20,
  holeDiameterMm: 10,
}

export const DEFAULT_TORUS_DIMENSIONS: RingDimensions = {
  outerDiameterMm: 20,
  holeDiameterMm: 10,
}

export interface Vec3 {
  x: number
  y: number
  z: number
}

export interface VectorPoint extends Vec3 {
  inHandle?: Vec3
  outHandle?: Vec3
}

export interface VectorShapeData {
  points: VectorPoint[]
  style: "fill" | "outline"
  borderWidthMm: number
  borderAlignment: "inside" | "outside" | "center"
  heightMm: number
  widthMm: number
  height2dMm: number
}

export type TextFontId =
  | "helvetiker_regular"
  | "helvetiker_bold"
  | "gentilis_regular"
  | "gentilis_bold"
  | "optimer_regular"
  | "optimer_bold"
  | "droid_sans_regular"
  | "droid_sans_bold"
  | "droid_serif_regular"
  | "droid_serif_bold"
  | "droid_sans_mono_regular"

export interface TextShapeData {
  content: string
  fontId: TextFontId
  sizeMm: number
  heightMm: number
}

export const TEXT_FONT_OPTIONS: Array<{ id: TextFontId; label: string }> = [
  { id: "helvetiker_regular", label: "Helvetiker" },
  { id: "helvetiker_bold", label: "Helvetiker Bold" },
  { id: "gentilis_regular", label: "Gentilis" },
  { id: "gentilis_bold", label: "Gentilis Bold" },
  { id: "optimer_regular", label: "Optimer" },
  { id: "optimer_bold", label: "Optimer Bold" },
  { id: "droid_sans_regular", label: "Droid Sans" },
  { id: "droid_sans_bold", label: "Droid Sans Bold" },
  { id: "droid_serif_regular", label: "Droid Serif" },
  { id: "droid_serif_bold", label: "Droid Serif Bold" },
  { id: "droid_sans_mono_regular", label: "Droid Sans Mono" },
]

export const TEXT_FONT_IDS = new Set<TextFontId>(
  TEXT_FONT_OPTIONS.map((font) => font.id)
)

export const DEFAULT_TEXT_SHAPE_DATA: TextShapeData = {
  content: "Text",
  fontId: "helvetiker_bold",
  sizeMm: 20,
  heightMm: 5,
}

export interface Scale3 {
  sx: number
  sy: number
  sz: number
}

/** Reset targets after “accept as default”; defaults to identity when unset. */
export interface TransformHome {
  scale: Scale3
  pos: Vec3
  rot: Vec3
}

export interface GroupChild {
  name: string
  color: string
  opacity?: number
  isHole: boolean
  visible?: boolean
  geometry: THREE.BufferGeometry
}

export function isTextSceneObject(object: SceneObject): boolean {
  return Boolean(object.textData) || object.primitiveKind === "text"
}

export interface SceneObject {
  id: string
  name: string
  color: string
  opacity?: number
  isHole: boolean
  partCount: number
  visible: boolean
  geometry: THREE.BufferGeometry
  primitiveKind?: PrimitiveKind
  pipeDimensions?: PipeDimensions
  torusDimensions?: RingDimensions
  prismWalls?: number
  vectorData?: VectorShapeData
  textData?: TextShapeData
  boxEdgeTreatment?: BoxEdgeTreatment
  boxEdgeSizeMm?: number
  cylinderEdgeTreatment?: BoxEdgeTreatment
  cylinderEdgeSizeMm?: number
  /** Chamfer/fillet on supported primitives (see {@link EDGE_BEVEL_PRIMITIVE_KINDS}). */
  edgeTreatment?: BoxEdgeTreatment
  edgeSizeMm?: number
  inflateMm?: number
  inflateBaseGeometry?: THREE.BufferGeometry
  /** Unaccepted hollow preview. Cleared when the shell is accepted or reset. */
  hollowMm?: number
  hollowOpenTop?: boolean
  hollowOpenBottom?: boolean
  hollowBaseGeometry?: THREE.BufferGeometry
  baseDim: Vec3
  scale: Scale3
  pos: Vec3
  rot: Vec3
  transformHome?: TransformHome
  /** Local parent in the scene tree (`null` = scene root). */
  parentId?: string | null
  /** Pure transform container (no visible shell mesh). */
  isAssembly?: boolean
  type?: "group" | "mesh"
  isGroupMember?: boolean
  isGhostContext?: boolean
  groupChildren?: GroupChild[]
  groupOriginWorld?: { cx: number; cy: number; minZ: number }
}

export interface EditingGroupState {
  groupId: string
  groupName: string
  groupIndex: number
  isHole: boolean
  originalGroup: SceneObject
  children: SceneObject[]
  otherObjects: SceneObject[]
}

/** One undo step: objects plus folder navigation. */
export interface EditorSnapshot {
  objects: SceneObject[]
  editingGroup: EditingGroupState | null
  currentFolderId?: string | null
  selectedIds: string[]
}

export interface SvgLayerInfo {
  id: string
  name: string
  color: string
  isBg: boolean
  included: boolean
  contourGroups: THREE.Vector2[][][]
  bounds: { minX: number; maxX: number; minY: number; maxY: number }
}

export interface SvgAnalysis {
  fileName: string
  vb: string
  layers: SvgLayerInfo[]
  getBounds: (active: SvgLayerInfo[]) => {
    minX: number
    maxX: number
    minY: number
    maxY: number
  }
  spanX: number
  spanY: number
}

export interface SvgModalState {
  an: SvgAnalysis
  dimX: string
  dimY: string
  dimZ: string
  lockXY: boolean
  splitByColor: boolean
  layers: SvgLayerInfo[]
}

export interface ConfirmDialogState {
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
}

export interface AdiviEditorProps {
  colors?: {
    accentColor?: string
    accentBorder?: string
    bgColor?: string
    modelColor?: string
    borderRadius?: number
  }
  initialModel?: {
    file?: string
    name?: string
  }
  scaleRefModel?: {
    file?: string
    name?: string
  }
  svgDefaults?: {
    longestSideCm?: number
    heightCm?: number
  }
  viewerDefaults?: {
    gridSizeCm?: number
    bananaLengthCm?: number
    showGrid?: boolean
    showBanana?: boolean
    autoRotate?: boolean
  }
  texts?: {
    importButtonLabel?: string
    exportButtonLabel?: string
    emptyTitle?: string
  }
  embedded?: boolean
  style?: React.CSSProperties
}

export interface SceneControllerHandle {
  scene: THREE.Scene
  renderer: THREE.WebGLRenderer
  updateThemeColors?: (colors: {
    background: string
    accentBorder: string
  }) => void
  meshMap: Map<string, THREE.Mesh>
  objectMap: Map<string, THREE.Object3D>
  currentFolderId: string | null
  selectedIds: string[]
  toolMode: ToolMode
  latestObjects: SceneObject[]
  isTurntable: boolean
  showScaleRef?: boolean
  layOnFaceMode: boolean
  marqueeSelectMode: boolean
  isEditingGroup: boolean
  isEditingVector: boolean
  onVectorPenPoint?: (point: Vec3, closeRequested: boolean) => void
  onVectorPointMove?: (index: number, point: Vec3) => void
  onVectorHandleMove?: (
    index: number,
    handle: "inHandle" | "outHandle",
    point: Vec3
  ) => void
  onVectorCameraRotate?: () => void
  enterGroupIsolation: (groupId: string, initialChildIndex?: number) => void
  exitGroupIsolation: () => void
  enterVectorEditor?: (objectId: string) => void
  enterTextEditor?: (objectId: string) => void
  setCurrentFolderId: (id: string | null) => void
  navigateFolderBack: () => void
  applyLayOnFace: (id: string, normal: THREE.Vector3) => void
  captureCustomSnapshot: (opts: {
    includeModel: boolean
    includePlate: boolean
    includeBg: boolean
  }) => Promise<Blob | null>
  setOrthoMode: (ortho: boolean) => void
  setCameraZoom: (factor: number) => void
  panCamera: (deltaClientX: number, deltaClientY: number) => void
  /** Screen-right / screen-up nudge on the build plane (cm), from the active camera. */
  planarNudgeDelta: (screenRight: number, screenUp: number) => {
    dx: number
    dy: number
  }
  platePositionAt: (clientX: number, clientY: number) => Vec3 | null
  vectorPointAt: (clientX: number, clientY: number) => VectorPoint | null
  vectorPointToScreen: (point: VectorPoint) => { x: number; y: number } | null
  focusObject: (id: string | null) => void
  setViewPreset: (x: number, y: number, z: number) => void
  previewObjectAppearance?: (
    objectId: string,
    partial: Partial<Pick<SceneObject, "color" | "opacity" | "isHole">>
  ) => void
  /** Fast path: move/scale/rotate in Three.js without a full React mesh sync. */
  syncSceneTransforms?: (objects: SceneObject[]) => void
}
