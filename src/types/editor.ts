import * as THREE from "three"
import * as React from "react"
import type { MaterialType } from "../three/materialTypes"

export type ToolMode = "transform" | "move" | "rotate" | "scale" | "inflate" | "hollow" | "deform" | "cut" | "bevel" | "pen" | "measure"

export interface CutPlaneState {
  /** World-space plane origin in cm. */
  pos: Vec3
  /** World-space plane Euler rotation in degrees (ZYX). */
  rot: Vec3
}

export const DEFAULT_CUT_PLANE_STATE: CutPlaneState = {
  pos: { x: 0, y: 0, z: 0 },
  rot: { x: 0, y: 0, z: 0 },
}

export type CutToolMode = "plane" | "section" | "curve" | "line"

export type CutConnectorType = "none" | "key" | "snap" | "magnet" | "dowel"

export interface CutConnectorConfig {
  type: CutConnectorType
  /** Key base diameter in mm (0 = auto-fit from loop cross-section). */
  sizeMm: number
  /** Protrusion height along cut normal in mm (0 = auto-fit from loop cross-section). */
  heightMm: number
  /** Draft/taper angle in degrees (unused when fixed taper is active). */
  taperDeg: number
  /** Clearance added radially and axially to the socket (mm). */
  toleranceMm: number
  /** Flip which side receives the peg vs socket. */
  flipSide: boolean
}

export const DEFAULT_CUT_CONNECTOR: CutConnectorConfig = {
  type: "none",
  sizeMm: 0,
  heightMm: 0,
  taperDeg: 22,
  toleranceMm: 0.2,
  flipSide: false,
}

export interface CutConnectorPlacement {
  id: string
  /** Position along the cut plane local +X axis in mm (relative to plane origin). */
  u: number
  /** Position along the cut plane local +Y axis in mm (relative to plane origin). */
  v: number
}

export interface PlaneCutConnectorState {
  config: CutConnectorConfig
  placements: CutConnectorPlacement[]
  selectedId?: string | null
  autoSizeMm?: number
  autoHeightMm?: number
}

export const DEFAULT_PLANE_CUT_CONNECTOR_STATE: PlaneCutConnectorState = {
  config: DEFAULT_CUT_CONNECTOR,
  placements: [],
  selectedId: null,
  autoSizeMm: 6,
  autoHeightMm: 4,
}

export interface LineCutPoint {
  /** Local-space (mm) front/back pair along the camera-projected cut blade. */
  front: Vec3
  back: Vec3
  /** When true, creates a sharp corner at this control point instead of a smooth curve. */
  sharp?: boolean
}

export interface LineCutState {
  /** Local-space (mm) front/back endpoints of the camera-projected cut blade. */
  frontA: Vec3 | null
  frontB: Vec3 | null
  backA: Vec3 | null
  backB: Vec3 | null
  /** Optional polyline control pairs from A to B (supports bending the line). */
  points?: LineCutPoint[]
  /** Outward extension beyond endpoints A and B along the cut line (mm). */
  marginMm: number
  /** Thickness of the watertight cutting blade (mm). */
  kerfMm: number
  /** When true, Delete Cut removes the larger side instead of the smaller side. */
  invertDeleteSide?: boolean
  /** Optional connector (key, magnet pockets, or dowel) placed at the center of the cut. */
  connector?: CutConnectorConfig
}

export const DEFAULT_LINE_CUT_STATE: LineCutState = {
  frontA: null,
  frontB: null,
  backA: null,
  backB: null,
  marginMm: 5,
  kerfMm: 0.04,
  invertDeleteSide: false,
  connector: DEFAULT_CUT_CONNECTOR,
}

export interface OrganicCutPoint {
  /** Point position in the target object's local geometry space (mm). */
  pos: Vec3
  /** Surface normal in the target object's local geometry space (unit vector). */
  normal: Vec3
  /** When true, creates a sharp corner at this control point instead of a smooth curve. */
  sharp?: boolean
}

export interface OrganicCutState {
  points: OrganicCutPoint[]
  closed: boolean
  /** Outward expansion of the cutting loop beyond the clicked contour (mm). */
  marginMm: number
  /** 0 = full curved spline through points, 100 = flat best-fit plane (%). */
  flatnessPct: number
  /** Thickness of the watertight cutting ribbon (mm). */
  kerfMm: number
  /** Number of control points produced by Alt+Click auto-loop. */
  autoLoopPoints: number
  /** When true, Delete Cut removes the larger side instead of the smaller side. */
  invertDeleteSide?: boolean
  /** Active picking mode in Curve Cut: manual points or direct loop detection. */
  selectionMode?: "point" | "loop"
  /** Vertical bend of the outer margin skirt along loop normal (mm). Negative curves downward, positive upward. */
  edgeBendMm?: number
  /** Optional connector (e.g. D-key peg + socket) placed at the center of the cut cross-section. */
  connector?: CutConnectorConfig
}

export const DEFAULT_ORGANIC_CUT_STATE: OrganicCutState = {
  points: [],
  closed: false,
  marginMm: 5,
  flatnessPct: 0,
  kerfMm: 0.04,
  autoLoopPoints: 12,
  invertDeleteSide: false,
  selectionMode: "point",
  edgeBendMm: 0,
  connector: DEFAULT_CUT_CONNECTOR,
}
export type DeformAxis = "x" | "y" | "z"
export type DeformMode = "top" | "bottom" | "middle" | "both"
export type DeformCurve = "linear" | "smooth"

export interface DeformParams {
  /** Legacy/default local axis (used as fallback when per-transform axes are omitted). */
  axis: DeformAxis
  /** Local axis for taper deformation. Falls back to `axis` when omitted. */
  taperAxis?: DeformAxis
  /** Local axis for twist deformation. Falls back to `axis` when omitted. */
  twistAxis?: DeformAxis
  /** Local axis for bend deformation. Falls back to `axis` when omitted. */
  bendAxis?: DeformAxis
  /** Affected region/anchor mode for taper. Defaults to "top". */
  taperMode?: DeformMode
  /** Affected region/anchor mode for twist. Defaults to "top". */
  twistMode?: DeformMode
  /** Affected region/anchor mode for bend. Defaults to "both". */
  bendMode?: DeformMode
  /** Profile curve for taper middle / top-and-bottom modes (undefined = default: smooth for middle, linear for both). */
  taperCurve?: DeformCurve
  /** Linear taper factor (-1 to +1, where 0 = no taper, +1 = 2x at max end, -1 = 0x at max end). */
  taper: number
  /** Twist angle in degrees across the active zone. */
  twistDeg: number
  /** Bend angle in degrees across the active zone (-360..360). */
  bendDeg?: number
  /** Perpendicular axis selector for bend direction (0 = first perp axis, 1 = second). */
  bendDir?: 0 | 1
  /** Normalized start/end of deformation zone along local axis (0..1) — legacy shared fallback. */
  rangeMin: number
  rangeMax: number
  /** Per-transform normalized start/end zones (0..1). Fall back to rangeMin/rangeMax when omitted. */
  taperRangeMin?: number
  taperRangeMax?: number
  twistRangeMin?: number
  twistRangeMax?: number
  bendRangeMin?: number
  bendRangeMax?: number
}

export const DEFAULT_DEFORM_PARAMS: DeformParams = {
  axis: "z",
  taperAxis: "z",
  twistAxis: "z",
  bendAxis: "y",
  taperMode: "top",
  twistMode: "top",
  bendMode: "both",
  taper: 0,
  twistDeg: 0,
  bendDeg: 0,
  bendDir: 0,
  rangeMin: 0,
  rangeMax: 1,
  taperRangeMin: 0,
  taperRangeMax: 1,
  twistRangeMin: 0,
  twistRangeMax: 1,
  bendRangeMin: 0,
  bendRangeMax: 1,
}

export type ArrayToolMode = "off" | "linear" | "grid" | "radial"
export type ArraySpacingMode = "gap" | "step" | "total"
export type ArrayAxis = "x" | "y" | "z"
export type ArrayPivotMode = "radius" | "plateCenter"

export interface ArrayParams {
  mode: ArrayToolMode
  // Linear (simple free/diagonal 3D line)
  linearCount: number
  linearSpacingMode: "total" | "step"
  linearOffsetMm: Vec3
  // Grid (orthogonal 2D/3D matrix)
  countX: number
  countY: number
  countZ: number
  spacingMode: ArraySpacingMode
  offsetMm: Vec3
  stagger: boolean
  space: "global" | "local"
  // Radial
  radialCount: number
  radialAxis: ArrayAxis
  radialRadiusMm: number
  radialAngleDeg: number
  radialRotateItems: boolean
  radialPivot: ArrayPivotMode
  radialDirDeg?: number
  radialHelixMm: number
  linkInstances: boolean
  groupResult: boolean
}

export const DEFAULT_ARRAY_PARAMS: ArrayParams = {
  mode: "off",
  linearCount: 4,
  linearSpacingMode: "total",
  linearOffsetMm: { x: 60, y: 0, z: 0 },
  countX: 3,
  countY: 2,
  countZ: 1,
  spacingMode: "total",
  offsetMm: { x: 60, y: 30, z: 30 },
  stagger: false,
  space: "global",
  radialCount: 6,
  radialAxis: "z",
  radialRadiusMm: 25,
  radialAngleDeg: 360,
  radialRotateItems: true,
  radialPivot: "radius",
  radialDirDeg: 0,
  radialHelixMm: 0,
  linkInstances: true,
  groupResult: true,
}
export type LengthUnit = "cm" | "mm"
export type ScaleDimUnit = LengthUnit | "%"
/** Scale can use %; position and mesh size use {@link LengthUnit}. */
export type DimUnit = ScaleDimUnit
export type BevelMode = "fillet" | "chamfer"
export type BoxEdgeTreatment = BevelMode | "none"
export type BevelProfile = "chamfer" | "fillet"
export type BevelSelectionScope = "chain" | "loop" | "edge"
export type BevelEdgeSign = "convex" | "concave"
export type BevelChainKind = "line" | "circle" | "arc" | "curve"

/**
 * Stable geometric descriptor for a selected edge/chain on `bevelBaseGeometry`
 * in unscaled local geometry space (mm).
 */
export interface BevelEdgeDescriptor {
  mid: [number, number, number]
  start: [number, number, number]
  end: [number, number, number]
  normalA: [number, number, number]
  normalB: [number, number, number]
  closed: boolean
  sign: BevelEdgeSign
  kind?: BevelChainKind
}

export const BEVEL_PASTEL_COLORS = [
  "#FDBA74", // warm peach
  "#C4B5FD", // lavender
  "#F9A8D4", // rose
  "#86EFAC", // mint
  "#FDE047", // soft yellow
  "#93C5FD", // sky blue
  "#FCA5A5", // coral
] as const

export function bevelEntryColor(index: number, accentHex: string): string {
  if (index <= 0) return accentHex || "#22D3EE"
  return BEVEL_PASTEL_COLORS[(index - 1) % BEVEL_PASTEL_COLORS.length]
}

export function resolveBevelEntryColor(
  entry: Pick<BevelModifierEntry, "colorIndex"> | null | undefined,
  fallbackIndex: number,
  accentHex: string
): string {
  const idx = entry?.colorIndex ?? fallbackIndex
  return bevelEntryColor(idx, accentHex)
}

export function nextBevelColorIndex(
  entries: Array<Pick<BevelModifierEntry, "colorIndex">>
): number {
  const used = new Set<number>()
  entries.forEach((e, idx) => used.add(e.colorIndex ?? idx))
  let candidate = 0
  while (used.has(candidate)) candidate++
  return candidate
}

export interface BevelModifierEntry {
  id: string
  name?: string
  colorIndex?: number
  enabled: boolean
  profile: BevelProfile
  sizeMm: number
  edges: BevelEdgeDescriptor[]
}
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

export interface PrimitiveParams {
  /** Radial sides/segments (cylinder, cone, pyramid, pipe, torus main ring). */
  sides?: number
  /** Secondary smoothness steps (sphere/hemisphere resolution, arch arc segments). */
  segments?: number
  /** Torus tube cross-section segments (4–32). */
  tubeSegments?: number
  /** Top radius ratio for cone/pyramid (0 = sharp tip, 1 = flat prism/cylinder). */
  topRatio?: number
  /** Arch cutout width ratio relative to full width (0.2–0.85). */
  archRatio?: number
}

export function getPrimitiveParamDefaults(kind?: PrimitiveKind): Required<PrimitiveParams> {
  return {
    sides:
      kind === "pyramid"
        ? 4
        : kind === "pipe"
          ? 48
          : kind === "torus"
            ? 40
            : 36,
    segments: kind === "arch" ? 24 : 32,
    tubeSegments: 18,
    topRatio: 0,
    archRatio: 0.52,
  }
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
  | "fredoka_regular"
  | "fredoka_bold"
  | "nunito_regular"
  | "nunito_bold"
  | "nunito_black"
  | "rubik_regular"
  | "rubik_bold"
  | "rubik_black"
  | "varela_round"
  | "lato_regular"
  | "lato_bold"
  | "lato_black"
  | "signika_regular"
  | "signika_bold"
  | "inter_regular"
  | "inter_bold"
  | "inter_black"
  | "montserrat_regular"
  | "montserrat_bold"
  | "montserrat_black"
  | "oswald_regular"
  | "oswald_bold"
  | "playfair_regular"
  | "playfair_bold"
  | "playfair_black"
  | "jetbrains_mono_regular"
  | "jetbrains_mono_bold"
  | "jetbrains_mono_black"
  | "brygada_regular"
  | "brygada_semibold"
  | "brygada_bold"
  | "bona_nova_regular"
  | "bona_nova_bold"
  | "cyrulik_sharp"
  | "cyrulik_sharp_bold"
  | "cyrulik_rounded"
  | "cyrulik_stencil"
  | "zaklad_regular"
  | "bead_small"
  | "bead_small_cut"
  | "bead_small_open"
  | "bead_medium"
  | "bead_medium_cut"
  | "bead_medium_open"
  | "bead_large"
  | "bead_large_cut"
  | "bead_large_open"
  | "overpass_regular"
  | "overpass_bold"
  | "roboto_regular"
  | "roboto_bold"
  | "orbitron_regular"
  | "orbitron_bold"
  | "bebas_neue_regular"
  | "anton_regular"
  | "bungee_regular"
  | "pacifico_regular"
  | "baloo2_bold"
  | "baloo2_extrabold"
  | `custom:${string}`

export interface TextShapeData {
  content: string
  fontId: TextFontId
  sizeMm: number
  heightMm: number
  chamferMm?: number
  letterSpacing?: number
  /** Radial arc radius (mm) when snapped to a curved surface; 0/undefined = flat. */
  bendRadiusMm?: number
  /** Normal offset (mm) from surface (-10..+10); 0/undefined = flush. */
  surfaceOffsetMm?: number
}

export interface TextFontMeta {
  id: TextFontId
  label: string
  familyLabel: string
  variantCount: number
  isPolish?: boolean
  polishAuthor?: string
  designedFor3d?: boolean
  printFriendly?: boolean
  isStencil?: boolean
  file: string
  fontFamily: string
}

interface TextFontFamilySpec {
  familyLabel: string
  defaultId: TextFontId
  isPolish?: boolean
  polishAuthor?: string
  designedFor3d?: boolean
  printFriendly?: boolean
  isStencil?: boolean
  variants: Array<{
    id: TextFontId
    weightLabel: string
    file: string
    printFriendly?: boolean
  }>
}

const TEXT_FONT_FAMILIES: TextFontFamilySpec[] = [
  {
    familyLabel: "Fredoka",
    defaultId: "fredoka_bold",
    printFriendly: true,
    variants: [
      { id: "fredoka_regular", weightLabel: "Regular", file: "/fonts/fredoka-regular.ttf" },
      { id: "fredoka_bold", weightLabel: "Bold", file: "/fonts/fredoka-bold.ttf" },
    ],
  },
  {
    familyLabel: "Nunito",
    defaultId: "nunito_bold",
    printFriendly: true,
    variants: [
      { id: "nunito_regular", weightLabel: "Regular", file: "/fonts/nunito-regular.ttf" },
      { id: "nunito_bold", weightLabel: "Bold", file: "/fonts/nunito-bold.ttf" },
      { id: "nunito_black", weightLabel: "Black", file: "/fonts/nunito-black.ttf" },
    ],
  },
  {
    familyLabel: "Rubik",
    defaultId: "rubik_bold",
    printFriendly: true,
    variants: [
      { id: "rubik_regular", weightLabel: "Regular", file: "/fonts/rubik-regular.ttf" },
      { id: "rubik_bold", weightLabel: "Bold", file: "/fonts/rubik-bold.ttf" },
      { id: "rubik_black", weightLabel: "Black", file: "/fonts/rubik-black.ttf" },
    ],
  },
  {
    familyLabel: "Varela Round",
    defaultId: "varela_round",
    printFriendly: true,
    variants: [
      { id: "varela_round", weightLabel: "Regular", file: "/fonts/varela-round.ttf" },
    ],
  },
  {
    familyLabel: "Lato",
    defaultId: "lato_bold",
    isPolish: true,
    polishAuthor: "Polski krój: Łukasz Dziedzic (tyPoland)",
    variants: [
      { id: "lato_regular", weightLabel: "Regular", file: "/fonts/lato-regular.ttf" },
      { id: "lato_bold", weightLabel: "Bold", file: "/fonts/lato-bold.ttf" },
      { id: "lato_black", weightLabel: "Black", file: "/fonts/lato-black.ttf" },
    ],
  },
  {
    familyLabel: "Signika",
    defaultId: "signika_bold",
    isPolish: true,
    polishAuthor: "Polski krój: Anna Giedryś",
    printFriendly: true,
    variants: [
      { id: "signika_regular", weightLabel: "Regular", file: "/fonts/signika-regular.ttf" },
      { id: "signika_bold", weightLabel: "Bold", file: "/fonts/signika-bold.ttf" },
    ],
  },
  {
    familyLabel: "Inter",
    defaultId: "inter_bold",
    variants: [
      { id: "inter_regular", weightLabel: "Regular", file: "/fonts/inter-regular.ttf" },
      { id: "inter_bold", weightLabel: "Bold", file: "/fonts/inter-bold.ttf" },
      { id: "inter_black", weightLabel: "Black", file: "/fonts/inter-black.ttf" },
    ],
  },
  {
    familyLabel: "Montserrat",
    defaultId: "montserrat_black",
    variants: [
      { id: "montserrat_regular", weightLabel: "Regular", file: "/fonts/montserrat-regular.ttf" },
      { id: "montserrat_bold", weightLabel: "Bold", file: "/fonts/montserrat-bold.ttf" },
      { id: "montserrat_black", weightLabel: "Black", file: "/fonts/montserrat-black.ttf" },
    ],
  },
  {
    familyLabel: "Oswald",
    defaultId: "oswald_bold",
    variants: [
      { id: "oswald_regular", weightLabel: "Regular", file: "/fonts/oswald-regular.ttf" },
      { id: "oswald_bold", weightLabel: "Bold", file: "/fonts/oswald-bold.ttf" },
    ],
  },
  {
    familyLabel: "Playfair Display",
    defaultId: "playfair_bold",
    variants: [
      { id: "playfair_regular", weightLabel: "Regular", file: "/fonts/playfair-regular.ttf" },
      { id: "playfair_bold", weightLabel: "Bold", file: "/fonts/playfair-bold.ttf" },
      { id: "playfair_black", weightLabel: "Black", file: "/fonts/playfair-black.ttf" },
    ],
  },
  {
    familyLabel: "JetBrains Mono",
    defaultId: "jetbrains_mono_bold",
    variants: [
      { id: "jetbrains_mono_regular", weightLabel: "Regular", file: "/fonts/jetbrains-mono-regular.ttf" },
      { id: "jetbrains_mono_bold", weightLabel: "Bold", file: "/fonts/jetbrains-mono-bold.ttf" },
      { id: "jetbrains_mono_black", weightLabel: "ExtraBold", file: "/fonts/jetbrains-mono-black.ttf" },
    ],
  },
  {
    familyLabel: "Brygada 1918",
    defaultId: "brygada_bold",
    isPolish: true,
    polishAuthor: "Polski krój: Mateusz Machalski, Borys Kosmynka, Ania Wieluńska, Przemysław Hoffer",
    variants: [
      { id: "brygada_regular", weightLabel: "Regular", file: "/fonts/brygada1918-regular.ttf" },
      { id: "brygada_semibold", weightLabel: "SemiBold", file: "/fonts/brygada1918-semibold.ttf" },
      { id: "brygada_bold", weightLabel: "Bold", file: "/fonts/brygada1918-bold.ttf" },
    ],
  },
  {
    familyLabel: "Bona Nova",
    defaultId: "bona_nova_bold",
    isPolish: true,
    polishAuthor: "Polski krój: Andrzej Heidrich, Mateusz Machalski",
    variants: [
      { id: "bona_nova_regular", weightLabel: "Regular", file: "/fonts/bona-nova-regular.ttf" },
      { id: "bona_nova_bold", weightLabel: "Bold", file: "/fonts/bona-nova-bold.ttf" },
    ],
  },
  {
    familyLabel: "Cyrulik",
    defaultId: "cyrulik_stencil",
    isPolish: true,
    polishAuthor: "Polski krój: Maciej Połczyński (Warszawskie Kroje)",
    isStencil: true,
    variants: [
      { id: "cyrulik_sharp", weightLabel: "Sharp", file: "/fonts/cyrulik-sharp.ttf" },
      { id: "cyrulik_sharp_bold", weightLabel: "Bold", file: "/fonts/cyrulik-sharp-bold.ttf" },
      { id: "cyrulik_rounded", weightLabel: "Rounded", file: "/fonts/cyrulik-rounded.ttf" },
      { id: "cyrulik_stencil", weightLabel: "Stencil", file: "/fonts/cyrulik-stencil.ttf" },
    ],
  },
  {
    familyLabel: "Zakład",
    defaultId: "zaklad_regular",
    isPolish: true,
    polishAuthor: "Polski krój: Szymon Sznajder (Warszawskie Kroje)",
    variants: [
      { id: "zaklad_regular", weightLabel: "Regular", file: "/fonts/zaklad-regular.ttf" },
    ],
  },
  {
    familyLabel: "Bead",
    defaultId: "bead_small",
    designedFor3d: true,
    variants: [
      { id: "bead_small", weightLabel: "S · Raised", file: "/fonts/bead-small.ttf" },
      { id: "bead_small_cut", weightLabel: "S · Cut-in", file: "/fonts/bead-small-cut.ttf" },
      { id: "bead_small_open", weightLabel: "S · Open", file: "/fonts/bead-small-open.ttf" },
      { id: "bead_medium", weightLabel: "M · Raised", file: "/fonts/bead-medium.ttf" },
      { id: "bead_medium_cut", weightLabel: "M · Cut-in", file: "/fonts/bead-medium-cut.ttf" },
      { id: "bead_medium_open", weightLabel: "M · Open", file: "/fonts/bead-medium-open.ttf" },
      { id: "bead_large", weightLabel: "L · Raised", file: "/fonts/bead-large.ttf" },
      { id: "bead_large_cut", weightLabel: "L · Cut-in", file: "/fonts/bead-large-cut.ttf" },
      { id: "bead_large_open", weightLabel: "L · Open", file: "/fonts/bead-large-open.ttf" },
    ],
  },
  {
    familyLabel: "Overpass",
    defaultId: "overpass_regular",
    variants: [
      { id: "overpass_regular", weightLabel: "Regular", file: "/fonts/overpass-regular.ttf", printFriendly: true },
      { id: "overpass_bold", weightLabel: "Bold", file: "/fonts/overpass-bold.ttf", printFriendly: false },
    ],
  },
  {
    familyLabel: "Roboto",
    defaultId: "roboto_regular",
    variants: [
      { id: "roboto_regular", weightLabel: "Regular", file: "/fonts/roboto-regular.ttf", printFriendly: true },
      { id: "roboto_bold", weightLabel: "Bold", file: "/fonts/roboto-bold.ttf", printFriendly: false },
    ],
  },
  {
    familyLabel: "Orbitron",
    defaultId: "orbitron_regular",
    printFriendly: true,
    variants: [
      { id: "orbitron_regular", weightLabel: "Regular", file: "/fonts/orbitron-regular.ttf" },
      { id: "orbitron_bold", weightLabel: "Bold", file: "/fonts/orbitron-bold.ttf" },
    ],
  },
  {
    familyLabel: "Bebas Neue",
    defaultId: "bebas_neue_regular",
    variants: [
      { id: "bebas_neue_regular", weightLabel: "Regular", file: "/fonts/bebas-neue-regular.ttf" },
    ],
  },
  {
    familyLabel: "Anton",
    defaultId: "anton_regular",
    variants: [
      { id: "anton_regular", weightLabel: "Regular", file: "/fonts/anton-regular.ttf" },
    ],
  },
  {
    familyLabel: "Bungee",
    defaultId: "bungee_regular",
    variants: [
      { id: "bungee_regular", weightLabel: "Regular", file: "/fonts/bungee-regular.ttf" },
    ],
  },
  {
    familyLabel: "Pacifico",
    defaultId: "pacifico_regular",
    printFriendly: true,
    variants: [
      { id: "pacifico_regular", weightLabel: "Regular", file: "/fonts/pacifico-regular.ttf" },
    ],
  },
  {
    familyLabel: "Baloo 2",
    defaultId: "baloo2_bold",
    variants: [
      { id: "baloo2_bold", weightLabel: "Bold", file: "/fonts/baloo2-bold.ttf" },
      { id: "baloo2_extrabold", weightLabel: "ExtraBold", file: "/fonts/baloo2-extrabold.ttf" },
    ],
  },
]

function formatFamilyLabel(family: TextFontFamilySpec): string {
  return family.variants.length > 1
    ? `${family.familyLabel} (${family.variants.length})`
    : family.familyLabel
}

export const ALL_TEXT_FONTS: TextFontMeta[] = TEXT_FONT_FAMILIES.flatMap(
  (family) => {
    const label = formatFamilyLabel(family)
    return family.variants.map((variant) => ({
      id: variant.id,
      label,
      familyLabel: family.familyLabel,
      variantCount: family.variants.length,
      isPolish: family.isPolish,
      polishAuthor: family.polishAuthor,
      designedFor3d: family.designedFor3d,
      printFriendly:
        variant.printFriendly !== undefined
          ? variant.printFriendly
          : family.printFriendly,
      isStencil: family.isStencil,
      file: variant.file,
      fontFamily: `AddHole_${variant.id}`,
    }))
  }
)

export const TEXT_FONT_OPTIONS: TextFontMeta[] = TEXT_FONT_FAMILIES.map(
  (family) => {
    const def =
      family.variants.find((v) => v.id === family.defaultId) ??
      family.variants[0]
    return {
      id: def.id,
      label: formatFamilyLabel(family),
      familyLabel: family.familyLabel,
      variantCount: family.variants.length,
      isPolish: family.isPolish,
      polishAuthor: family.polishAuthor,
      designedFor3d: family.designedFor3d,
      printFriendly:
        def.printFriendly !== undefined
          ? def.printFriendly
          : family.printFriendly,
      isStencil: family.isStencil,
      file: def.file,
      fontFamily: `AddHole_${def.id}`,
    }
  }
)

export const TEXT_FONT_IDS = new Set<TextFontId>(
  ALL_TEXT_FONTS.map((font) => font.id)
)

export function resolveTextFontMeta(fontId: TextFontId): TextFontMeta {
  const builtIn = ALL_TEXT_FONTS.find((f) => f.id === fontId)
  if (builtIn) return builtIn
  if (typeof fontId === "string" && fontId.startsWith("custom:")) {
    const label = fontId.slice("custom:".length).replace(/[_-]+/g, " ").trim()
    return {
      id: fontId,
      label: label || "Custom Font",
      familyLabel: label || "Custom Font",
      variantCount: 1,
      file: "",
      fontFamily: `AddHole_${fontId.replace(/[^a-zA-Z0-9_]/g, "_")}`,
    }
  }
  return TEXT_FONT_OPTIONS[0]
}

export function getTextFontFamilyVariants(
  fontId: TextFontId
): Array<{ id: TextFontId; label: string }> {
  const family = TEXT_FONT_FAMILIES.find((f) =>
    f.variants.some((v) => v.id === fontId)
  )
  if (!family || family.variants.length < 2) return []
  return family.variants.map((v) => ({ id: v.id, label: v.weightLabel }))
}

const BEAD_SUPPORTED_CHARS = new Set(
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;!?'\"-_()/+=# \t\r\n"
)

export function isBeadFontId(fontId: TextFontId): boolean {
  return typeof fontId === "string" && fontId.startsWith("bead_")
}

export function getUnsupportedBeadChars(content: string): string[] {
  const missing = new Set<string>()
  for (const ch of Array.from(content)) {
    if (!BEAD_SUPPORTED_CHARS.has(ch)) missing.add(ch)
  }
  return Array.from(missing)
}

export const DEFAULT_TEXT_SHAPE_DATA: TextShapeData = {
  content: "Text",
  fontId: "lato_bold",
  sizeMm: 20,
  heightMm: 5,
  chamferMm: 0,
  letterSpacing: 0,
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
  materialType?: MaterialType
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
  materialType?: MaterialType
  isHole: boolean
  partCount: number
  visible: boolean
  geometry: THREE.BufferGeometry
  primitiveKind?: PrimitiveKind
  pipeDimensions?: PipeDimensions
  torusDimensions?: RingDimensions
  prismWalls?: number
  primitiveParams?: PrimitiveParams
  /** UI flag: primitive shape controls were applied/dismissed independently of edge bevel. */
  primitiveShapeApplied?: boolean
  /** Per-parameter UI flags: individual primitive shape sliders were accepted/dismissed. */
  primitiveAppliedParams?: Partial<Record<keyof PrimitiveParams | "prismWalls", boolean>>
  /** UI flag: primitive edge controls were applied/dismissed independently of shape params. */
  primitiveEdgesApplied?: boolean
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
  deform?: DeformParams
  deformBaseGeometry?: THREE.BufferGeometry
  /** Unaccepted hollow preview. Cleared when the shell is accepted or reset. */
  hollowMm?: number
  hollowOpenTop?: boolean
  hollowOpenBottom?: boolean
  /** Extra planar cut depth past wall thickness (mm) when opening top/bottom. */
  hollowOpenTopMm?: number
  hollowOpenBottomMm?: number
  hollowBaseGeometry?: THREE.BufferGeometry
  /** Non-destructive edge bevel modifiers & base mesh before baking. */
  bevelModifiers?: BevelModifierEntry[]
  bevelBaseGeometry?: THREE.BufferGeometry
  /** Unaccepted cross-section clip planes (-100..100%). Cleared when applied or reset. */
  clipSection?: { x: number; y: number; z: number }
  baseDim: Vec3
  scale: Scale3
  pos: Vec3
  rot: Vec3
  transformHome?: TransformHome
  /** Local parent in the scene tree (`null` = scene root). */
  parentId?: string | null
  /** Shared ID for linked instances (edits to model/geometry sync across all members). */
  instanceGroupId?: string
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

export type MeasureSubMode = "points" | "edge" | "circle"

/** One undo step: objects plus folder navigation. */
export interface SavedMeasurement {
  id: string
  pointA: [number, number, number]
  pointB: [number, number, number]
  objectIdA?: string
  localPointA?: [number, number, number]
  objectIdB?: string
  localPointB?: [number, number, number]
  offset: [number, number, number]
  axis?: "x" | "y" | "z" | null
  distanceCm: number
  visible: boolean
  label?: string
  kind?: "distance" | "edge" | "circle" | "arc"
  /** Optional local-space polyline points for rendering circle/arc/curved-edge highlights. */
  localChainPoints?: Array<[number, number, number]>
}

export interface EditorSnapshot {
  objects: SceneObject[]
  editingGroup: EditingGroupState | null
  currentFolderId?: string | null
  selectedIds: string[]
  cutPlaneState?: CutPlaneState
  onCutPlaneChange?: (next: CutPlaneState) => void
  measurements?: SavedMeasurement[]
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
  badges?: string[]
  confirmLabel: string
  confirmColor?: string
  hideCancel?: boolean
  onConfirm: () => void
  onCancel?: () => void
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
  cutPlaneState?: CutPlaneState
  onCutPlaneChange?: (next: CutPlaneState) => void
  onCutPlaneCommit?: (before: CutPlaneState) => void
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
  startKeyboardAxisTransform?: (
    axis: "x" | "y" | "z",
    planeExclude?: boolean
  ) => boolean
  isKeyboardAxisTransformActive?: () => boolean
  previewObjectAppearance?: (
    objectId: string,
    partial: Partial<
      Pick<SceneObject, "color" | "opacity" | "materialType" | "isHole">
    >
  ) => void
  /** Fast path: move/scale/rotate in Three.js without a full React mesh sync. */
  syncSceneTransforms?: (objects: SceneObject[]) => void
  requestSceneRender?: () => void
}
