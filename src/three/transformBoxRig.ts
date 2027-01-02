import * as THREE from "three"

/**
 * Oriented bounding-box manipulator for ToolMode "transform".
 * The rig follows the primary mesh quaternion, so the box and handles
 * rotate with the model. Scale signs are in {-1, 0, 1}. Top corners scale
 * X, Y, and Z; Shift pins Z to the bottom edge. ViewportCanvas freezes this
 * frame on pointerdown.
 */
export type TransformHandleAxis =
  | "sxy"
  | "sx"
  | "sy"
  | "sz"
  | "mz"
  | "rx"
  | "ry"
  | "rz"

export interface TransformFrame {
  center: THREE.Vector3
  quaternion: THREE.Quaternion
  hx: number
  hy: number
  hz: number
}

export interface TransformBoxRig {
  root: THREE.Group
  setVisible: (visible: boolean) => void
  setDashed: (dashed: boolean) => void
  setTargets: (meshes: THREE.Object3D[]) => void
  hasTargets: () => boolean
  getDimensions: () => THREE.Vector3 | null
  setHovered: (handleId: string | null) => void
  getHitTargets: () => THREE.Object3D[]
  getFrame: () => TransformFrame
  /** X/Y edges on the rig base plane for a corner handle. */
  getCornerCallout: (handleId: string) => CornerCallout | null
  /** Full height for a blue Z face handle. */
  getHeightCallout: (handleId: string) => HeightCallout | null
  /** Single X or Y span on the base plane for a side face handle. */
  getPlanarFaceCallout: (handleId: string) => PlanarFaceCallout | null
  /** World-space tip of the move arrow (for on-screen label). */
  getMoveXTipWorld: () => THREE.Vector3 | null
  getMoveYTipWorld: () => THREE.Vector3 | null
  getMoveZTipWorld: () => THREE.Vector3 | null
  /** World-space point on a rotation arc (for on-screen label). */
  getRotateAxisTipWorld: (axis: "rx" | "ry" | "rz") => THREE.Vector3 | null
  update: (camera: THREE.Camera) => void
  dispose: () => void
}

type Extents = { hx: number; hy: number; hz: number }
type Sign = -1 | 0 | 1
type ScaleKind = "corner" | "face"

type ScaleSlot = {
  id: string
  axis: "sxy" | "sx" | "sy" | "sz"
  kind: ScaleKind
  sign: { x: Sign; y: Sign; z: Sign }
  color: number
  size: number
  place: (e: Extents, out: THREE.Vector3) => void
}

type RotAxis = "rx" | "ry" | "rz"

const UP = new THREE.Vector3(0, 1, 0)
const RIG_Z = new THREE.Vector3(0, 0, 1)
const Z_SHAFT = 1.26
const Z_HEAD = 4.6
const SCALE_HIT_BOX_SIZE = 4.6
const SCALE_SIDE_HANDLE_GAP = 1.5
const MAX_MANIPULATOR_SCALE = 60
const MIN_SCALE = 0.05
const MIN_FRAME_HALF_EXTENT = 1e-4
/** Bed convention: X and Y on the plate, Z up. Shared by every gizmo mode. */
export const AXIS_COLORS = {
  x: 0xeb9090,
  y: 0x78d896,
  z: 0x55b3f5,
}
export const BED_AXIS = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
}
const axisCss = (hex: number) => `#${hex.toString(16).padStart(6, "0")}`
export const TRANSFORM_AXIS_CSS = {
  x: axisCss(AXIS_COLORS.x),
  y: axisCss(AXIS_COLORS.y),
  z: axisCss(AXIS_COLORS.z),
}

/** Lighter tint for hovered handles while keeping axis hue. */
const brightenAxis = (hex: number, mix = 0.42) => {
  const r = (hex >> 16) & 0xff
  const g = (hex >> 8) & 0xff
  const b = hex & 0xff
  const blend = (c: number) => Math.min(255, Math.round(c + (255 - c) * mix))
  return (blend(r) << 16) | (blend(g) << 8) | blend(b)
}
/** Rig space is millimetres; the UI shows centimetres. */
const DISPLAY_PER_WORLD = 0.1
/** Fixed local direction offset; final spacing is computed in screen pixels. */
const CALLOUT_OUTSET = 18

/** Flip a local offset so it points from the box center toward the edge/anchor. */
function outwardAwayFromCenter(edgeLocal: THREE.Vector3, outward: THREE.Vector3) {
  const fromCenter = edgeLocal.clone()
  if (fromCenter.lengthSq() < 1e-8) return outward
  if (outward.dot(fromCenter) < 0) outward.negate()
  return outward
}
const CORNER_COLOR = 0xf8fafc
const ARC_START = Math.PI * 0.2
const ARC_END = Math.PI * 0.8
const ARC_RADIUS = 4.35
const ARC_TUBE = 0.4
const ARC_STEPS = 16

const spanFactor = (
  active: number,
  half: number,
  delta: number,
  symmetric: boolean
) => {
  if (!active || half < 1e-4) return 1
  const span = symmetric ? half : 2 * half
  return Math.max(MIN_SCALE, (span + active * delta) / span)
}

const uniformKFromVector = (vx: number, vy: number, vz: number, localDelta: THREE.Vector3) => {
  const v = new THREE.Vector3(vx, vy, vz)
  const len = v.length()
  if (len < 1e-4) return 1
  return Math.max(MIN_SCALE, (len + localDelta.dot(v.clone().normalize())) / len)
}

/** Handle minus anchor. Same diagonal `rigScaleFactors` samples for uniform corners. */
function cornerUniformVector(
  sign: { x: number; y: number; z: number },
  half: { x: number; y: number; z: number },
  symmetric: boolean
) {
  const anchor = oppositeAnchor("corner", sign, half, true, symmetric)
  return new THREE.Vector3(
    sign.x * half.x - anchor.x,
    sign.y * half.y - anchor.y,
    sign.z * half.z - anchor.z
  )
}

/**
 * Pointer delta that makes `rigScaleFactors` scale `axis` by `factor`.
 * Uniform corner scale moves along the same diagonal the drag uses, so every
 * axis receives that factor. Anchor selection stays inside `rigScaleFactors`.
 */
export function deltaForAxisFactor(
  kind: ScaleKind,
  sign: { x: number; y: number; z: number },
  half: { x: number; y: number; z: number },
  axis: "x" | "y" | "z",
  factor: number,
  uniform: boolean,
  symmetric: boolean
) {
  const f = Math.max(MIN_SCALE, factor)
  if (uniform && kind === "corner") {
    return cornerUniformVector(sign, half, symmetric).multiplyScalar(f - 1)
  }
  const signA = axis === "x" ? sign.x : axis === "y" ? sign.y : sign.z
  const halfA = axis === "x" ? half.x : axis === "y" ? half.y : half.z
  if (!signA || halfA < 1e-4) return new THREE.Vector3()
  const span = symmetric ? halfA : 2 * halfA
  const delta = signA * (f - 1) * span
  return new THREE.Vector3(
    axis === "x" ? delta : 0,
    axis === "y" ? delta : 0,
    axis === "z" ? delta : 0
  )
}

/** Per-axis factors from the pointer-down half extents. Anchor is rig-local. */
export function rigScaleFactors(
  kind: ScaleKind,
  sign: { x: number; y: number; z: number },
  half: { x: number; y: number; z: number },
  localDelta: THREE.Vector3,
  uniform: boolean,
  symmetric: boolean
) {
  const rawX = spanFactor(sign.x, half.x, localDelta.x, symmetric)
  const rawY = spanFactor(sign.y, half.y, localDelta.y, symmetric)
  const rawZ = spanFactor(sign.z, half.z, localDelta.z, symmetric)

  let fx = 1
  let fy = 1
  let fz = 1

  const activeAxes = (sign.x ? 1 : 0) + (sign.y ? 1 : 0) + (sign.z ? 1 : 0)
  if (kind === "face" && activeAxes === 2 && !uniform) {
    const anchor = oppositeAnchor(kind, sign, half, false, symmetric)
    const probe = new THREE.Vector3(
      sign.x ? sign.x * half.x - anchor.x : 0,
      sign.y ? sign.y * half.y - anchor.y : 0,
      sign.z ? sign.z * half.z - anchor.z : 0
    )
    const k = uniformKFromVector(probe.x, probe.y, probe.z, localDelta)
    return {
      fx: sign.x ? k : 1,
      fy: sign.y ? k : 1,
      fz: sign.z ? k : 1,
      anchor,
    }
  }

  if (uniform) {
    let k = 1
    if (kind === "corner") {
      const probe = cornerUniformVector(sign, half, symmetric)
      k = uniformKFromVector(probe.x, probe.y, probe.z, localDelta)
    } else {
      k = sign.x ? rawX : sign.y ? rawY : rawZ
    }
    fx = fy = fz = k
  } else if (kind === "corner") {
    fx = spanFactor(sign.x, half.x, localDelta.x, symmetric)
    fy = spanFactor(sign.y, half.y, localDelta.y, symmetric)
    fz = sign.z > 0 ? spanFactor(sign.z, half.z, localDelta.z, symmetric) : 1
  } else {
    fx = sign.x ? rawX : 1
    fy = sign.y ? rawY : 1
    fz = sign.z ? rawZ : 1
  }

  return { fx, fy, fz, anchor: oppositeAnchor(kind, sign, half, uniform, symmetric) }
}

/**
 * Opposite X/Y corner, or the opposite face.
 * Uniform scale and top corners pin Z to the bottom edge (local -Z).
 * Symmetric keeps the center.
 */
function oppositeAnchor(
  kind: ScaleKind,
  sign: { x: number; y: number; z: number },
  half: { x: number; y: number; z: number },
  uniform: boolean,
  symmetric: boolean
) {
  if (symmetric) return new THREE.Vector3()
  const z =
    uniform || (kind === "corner" && sign.z > 0)
      ? -half.z
      : kind !== "corner" && sign.z
        ? -sign.z * half.z
        : 0
  if (kind === "corner") {
    return new THREE.Vector3(-sign.x * half.x, -sign.y * half.y, z)
  }
  return new THREE.Vector3(sign.x ? -sign.x * half.x : 0, sign.y ? -sign.y * half.y : 0, z)
}

/**
 * Dimension edit from the unrounded snapshot length.
 * `factor = newVal / prevVal` is applied directly. Shift scales the paired
 * axes by that same factor; Z stays on the bottom edge.
 */
export function dimensionEditScale(
  kind: ScaleKind,
  sign: { x: number; y: number; z: number },
  half: { x: number; y: number; z: number },
  axis: "x" | "y" | "z",
  prevVal: number,
  newVal: number,
  isProportional: boolean,
  symmetric: boolean
) {
  if (!(prevVal > 0) || !(newVal > 0)) return null
  const factor = Math.max(MIN_SCALE, newVal / prevVal)
  let fx = 1
  let fy = 1
  let fz = 1
  if (isProportional) fx = fy = fz = factor
  else if (axis === "x") fx = factor
  else if (axis === "y") fy = factor
  else fz = factor
  if (!isProportional && kind === "corner") fz = 1
  return {
    fx,
    fy,
    fz,
    factor,
    anchor: oppositeAnchor(kind, sign, half, isProportional, symmetric),
  }
}

export interface CornerEdgeMeasure {
  axis: "x" | "y"
  /** Full edge length in display centimetres. */
  length: number
  direction: THREE.Vector3
  /** Unit world vector in the base plane, pointing away from the box. */
  outward: THREE.Vector3
  /** On-box edge, base plane. */
  boxStart: THREE.Vector3
  boxEnd: THREE.Vector3
  /** Dimension segment, base plane, fixed outset from the box edge. */
  start: THREE.Vector3
  end: THREE.Vector3
  mid: THREE.Vector3
}

export interface CornerCallout {
  id: string
  sign: { x: number; y: number; z: number }
  edges: [CornerEdgeMeasure, CornerEdgeMeasure]
}

/** X and Y edges on the rig's base plane (local z = -hz). Lengths are centimetres. */
export function cornerEdgeMeasures(
  frame: TransformFrame,
  sign: { x: number; y: number; z: number }
): [CornerEdgeMeasure, CornerEdgeMeasure] {
  const { center, quaternion, hx, hy, hz } = frame
  const baseZ = -hz
  const toWorld = (x: number, y: number, z: number) =>
    new THREE.Vector3(x, y, z).applyQuaternion(quaternion).add(center)
  const measure = (axis: "x" | "y"): CornerEdgeMeasure => {
    const along = axis === "x" ? hx : hy
    const side = axis === "x" ? sign.y * hy : sign.x * hx
    const out = CALLOUT_OUTSET
    const boxStart =
      axis === "x"
        ? toWorld(sign.x * along, side, baseZ)
        : toWorld(side, sign.y * along, baseZ)
    const boxEnd =
      axis === "x"
        ? toWorld(-sign.x * along, side, baseZ)
        : toWorld(side, -sign.y * along, baseZ)
    const start =
      axis === "x"
        ? toWorld(sign.x * along, side + sign.y * out, baseZ)
        : toWorld(side + sign.x * out, sign.y * along, baseZ)
    const end =
      axis === "x"
        ? toWorld(-sign.x * along, side + sign.y * out, baseZ)
        : toWorld(side + sign.x * out, -sign.y * along, baseZ)
    const mid = start.clone().lerp(end, 0.5)
    const direction = end.clone().sub(start)
    const span = direction.length()
    if (span > 1e-8) direction.multiplyScalar(1 / span)
    const edgeLocal =
      axis === "x"
        ? new THREE.Vector3(0, sign.y * hy, 0)
        : new THREE.Vector3(sign.x * hx, 0, 0)
    const outwardLocal = outwardAwayFromCenter(
      edgeLocal,
      axis === "x" ? new THREE.Vector3(0, sign.y, 0) : new THREE.Vector3(sign.x, 0, 0)
    ).applyQuaternion(quaternion)
    return {
      axis,
      length: span * DISPLAY_PER_WORLD,
      direction,
      outward: outwardLocal,
      boxStart,
      boxEnd,
      start,
      end,
      mid,
    }
  }
  return [measure("x"), measure("y")]
}

export interface HeightEdgeMeasure {
  axis: "z"
  /** Full height in display centimetres. */
  length: number
  direction: THREE.Vector3
  /** Unit world vector in the base plane, pointing away from the box and the Z arrow. */
  outward: THREE.Vector3
  boxStart: THREE.Vector3
  boxEnd: THREE.Vector3
  start: THREE.Vector3
  end: THREE.Vector3
  mid: THREE.Vector3
}

export interface HeightCallout {
  id: string
  sign: { x: number; y: number; z: number }
  edge: HeightEdgeMeasure
}

export interface PlanarFaceCallout {
  id: string
  sign: { x: number; y: number; z: number }
  edge: CornerEdgeMeasure | HeightEdgeMeasure
}

/** One full width/depth span on an outer base edge (local z = -hz), not through the center. */
export function planarFaceEdgeMeasure(
  frame: TransformFrame,
  axis: "x" | "y",
  sign: { x: number; y: number; z: number }
): CornerEdgeMeasure {
  const { center, quaternion, hx, hy, hz } = frame
  const baseZ = -hz
  const toWorld = (x: number, y: number, z: number) =>
    new THREE.Vector3(x, y, z).applyQuaternion(quaternion).add(center)
  let start: THREE.Vector3
  let end: THREE.Vector3
  let edgeLocal: THREE.Vector3
  let outwardLocal: THREE.Vector3
  let boxStart: THREE.Vector3
  let boxEnd: THREE.Vector3
  if (axis === "x") {
    const yEdge = sign.y !== 0 ? sign.y * hy : hy
    const yOut = yEdge + Math.sign(yEdge || 1) * CALLOUT_OUTSET
    boxStart = toWorld(-hx, yEdge, baseZ)
    boxEnd = toWorld(hx, yEdge, baseZ)
    start = toWorld(-hx, yOut, baseZ)
    end = toWorld(hx, yOut, baseZ)
    edgeLocal = new THREE.Vector3(0, yEdge, 0)
    outwardLocal = outwardAwayFromCenter(edgeLocal, new THREE.Vector3(0, Math.sign(yEdge) || 1, 0))
  } else {
    const xEdge = sign.x !== 0 ? sign.x * hx : hx
    const xOut = xEdge + Math.sign(xEdge || 1) * CALLOUT_OUTSET
    boxStart = toWorld(xEdge, -hy, baseZ)
    boxEnd = toWorld(xEdge, hy, baseZ)
    start = toWorld(xOut, -hy, baseZ)
    end = toWorld(xOut, hy, baseZ)
    edgeLocal = new THREE.Vector3(xEdge, 0, 0)
    outwardLocal = outwardAwayFromCenter(edgeLocal, new THREE.Vector3(Math.sign(xEdge) || 1, 0, 0))
  }
  const mid = start.clone().lerp(end, 0.5)
  const direction = end.clone().sub(start)
  const span = direction.length()
  if (span > 1e-8) direction.multiplyScalar(1 / span)
  const outward = outwardLocal.applyQuaternion(quaternion)
  return {
    axis,
    length: span * DISPLAY_PER_WORLD,
    direction,
    outward,
    boxStart,
    boxEnd,
    start,
    end,
    mid,
  }
}

/** Vertical span on an outer corner edge, from the base plane to the top. */
export function heightEdgeMeasure(
  frame: TransformFrame,
  sign: { x: number; y: number; z: number }
): HeightEdgeMeasure {
  const { center, quaternion, hx, hy, hz } = frame
  const toWorld = (x: number, y: number, z: number) =>
    new THREE.Vector3(x, y, z).applyQuaternion(quaternion).add(center)
  const xEdge = sign.x !== 0 ? sign.x * hx : hx
  const yEdge = sign.y !== 0 ? sign.y * hy : hy
  const heightOutset = CALLOUT_OUTSET / Math.SQRT2
  const boxStart = toWorld(xEdge, yEdge, -hz)
  const boxEnd = toWorld(xEdge, yEdge, hz)
  const start = toWorld(
    xEdge + (xEdge === 0 ? 0 : Math.sign(xEdge)) * heightOutset,
    yEdge + (yEdge === 0 ? 0 : Math.sign(yEdge)) * heightOutset,
    -hz
  )
  const end = toWorld(
    xEdge + (xEdge === 0 ? 0 : Math.sign(xEdge)) * heightOutset,
    yEdge + (yEdge === 0 ? 0 : Math.sign(yEdge)) * heightOutset,
    hz
  )
  const mid = start.clone().lerp(end, 0.5)
  const direction = end.clone().sub(start)
  const span = direction.length()
  if (span > 1e-8) direction.multiplyScalar(1 / span)
  const edgeLocal = new THREE.Vector3(xEdge, yEdge, 0)
  let outwardLocal = edgeLocal.clone()
  if (outwardLocal.lengthSq() < 1e-8) outwardLocal.set(1, 0, 0)
  else outwardLocal.normalize()
  outwardLocal = outwardAwayFromCenter(edgeLocal, outwardLocal)
  const outward = outwardLocal.applyQuaternion(quaternion)
  return {
    axis: "z",
    length: span * DISPLAY_PER_WORLD,
    direction,
    outward,
    boxStart,
    boxEnd,
    start,
    end,
    mid,
  }
}

function depthPair(color: number) {
  const front = new THREE.MeshBasicMaterial({
    color,
    transparent: false,
    opacity: 1,
    depthTest: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    toneMapped: false,
  })
  const back = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity: 0.28,
    depthTest: true,
    depthWrite: false,
    depthFunc: THREE.GreaterDepth,
    toneMapped: false,
  })
  return { front, back }
}

function manipulatorScale(cam: THREE.Camera, center: THREE.Vector3) {
  const ortho = cam as THREE.OrthographicCamera
  if (ortho.isOrthographicCamera) {
    return THREE.MathUtils.clamp(
      1 / Math.max(ortho.zoom, 0.001),
      0.55,
      MAX_MANIPULATOR_SCALE
    )
  }
  return THREE.MathUtils.clamp(
    cam.position.distanceTo(center) / 360,
    0.55,
    MAX_MANIPULATOR_SCALE
  )
}

function scaleSlots(): ScaleSlot[] {
  const slots: ScaleSlot[] = []
  for (const x of [-1, 1] as const) {
    for (const y of [-1, 1] as const) {
      for (const z of [-1, 1] as const) {
        slots.push({
          id: `corner-${x}${y}${z}`,
          axis: "sxy",
          kind: "corner",
          sign: { x, y, z },
          color: CORNER_COLOR,
          size: 1,
          place: (e, out) => out.set(x * e.hx, y * e.hy, z * e.hz),
        })
      }
    }
  }
  const face = (
    id: string,
    axis: "sx" | "sy" | "sz",
    sign: { x: Sign; y: Sign; z: Sign },
    place: ScaleSlot["place"]
  ): ScaleSlot => ({
    id,
    axis,
    kind: "face",
    sign,
    color: AXIS_COLORS[axis === "sx" ? "x" : axis === "sy" ? "y" : "z"],
    size: 0.86,
    place,
  })
  slots.push(
    face("side-x+", "sx", { x: 1, y: 0, z: 0 }, (e, out) => out.set(e.hx, 0, 0)),
    face("side-x-", "sx", { x: -1, y: 0, z: 0 }, (e, out) => out.set(-e.hx, 0, 0)),
    face("side-y+", "sy", { x: 0, y: 1, z: 0 }, (e, out) => out.set(0, e.hy, 0)),
    face("side-y-", "sy", { x: 0, y: -1, z: 0 }, (e, out) => out.set(0, -e.hy, 0)),
    face("height-z+", "sz", { x: 0, y: 0, z: 1 }, (e, out) => out.set(0, 0, e.hz)),
    face("height-z-", "sz", { x: 0, y: 0, z: -1 }, (e, out) => out.set(0, 0, -e.hz))
  )
  return slots
}

/** 110Â° arch in local XY, peak toward +Y. Group rotation places it; no billboard. */
function createRotationArc(color: number, axis: RotAxis, hitMat: THREE.Material) {
  const letter = axis.slice(1) as "x" | "y" | "z"
  const meta = { gizmoAxis: axis, axis: letter, handleId: `rot-${axis}` }
  const mark = (obj: THREE.Object3D) => {
    obj.userData = meta
    obj.frustumCulled = false
  }
  const group = new THREE.Group()
  group.name = `rot-${axis}`
  const pts: THREE.Vector3[] = []
  for (let i = 0; i <= ARC_STEPS; i++) {
    const a = ARC_START + ((ARC_END - ARC_START) * i) / ARC_STEPS
    pts.push(new THREE.Vector3(Math.cos(a) * ARC_RADIUS, Math.sin(a) * ARC_RADIUS, 0))
  }
  const curve = new THREE.CatmullRomCurve3(pts)
  const mats = depthPair(color)
  const headMats = depthPair(color)
  const tubeGeo = new THREE.TubeGeometry(curve, ARC_STEPS, ARC_TUBE, 5, false)
  const hitGeo = new THREE.TubeGeometry(curve, ARC_STEPS, ARC_TUBE * 2.7, 6, false)
  const tube = new THREE.Mesh(tubeGeo, mats.front)
  const ghost = new THREE.Mesh(tubeGeo, mats.back)
  const hit = new THREE.Mesh(hitGeo, hitMat)
  tube.renderOrder = 1002
  ghost.renderOrder = 1001
  mark(tube)
  mark(hit)
  const coneGeo = new THREE.ConeGeometry(1.05, 2.6, 10)
  const heads: THREE.Mesh[] = []
  const addHead = (angle: number, dir: THREE.Vector3) => {
    const g = new THREE.Group()
    const cone = new THREE.Mesh(coneGeo, headMats.front)
    const coneGhost = new THREE.Mesh(coneGeo, headMats.back)
    cone.renderOrder = 1002
    coneGhost.renderOrder = 1001
    mark(cone)
    g.add(coneGhost, cone)
    g.position.set(Math.cos(angle) * ARC_RADIUS, Math.sin(angle) * ARC_RADIUS, 0)
    g.position.addScaledVector(dir, 0.85)
    g.quaternion.setFromUnitVectors(UP, dir)
    group.add(g)
    heads.push(cone)
  }
  addHead(
    ARC_END,
    new THREE.Vector3(-Math.sin(ARC_END), Math.cos(ARC_END), 0).normalize()
  )
  addHead(
    ARC_START,
    new THREE.Vector3(Math.sin(ARC_START), -Math.cos(ARC_START), 0).normalize()
  )
  group.add(ghost, tube, hit)
  return { axis, letter, group, mats, headMats, tube, hit, heads, tubeGeo, hitGeo, coneGeo }
}

export function createTransformBoxRig(): TransformBoxRig {
  const root = new THREE.Group()
  root.name = "transformBoxRig"
  root.renderOrder = 1000

  const disposables: Array<{ dispose: () => void }> = []
  const hitTargets: THREE.Object3D[] = []
  const targets: THREE.Object3D[] = []

  const unitBox = new THREE.BoxGeometry(1, 1, 1)
  const boxEdgeGeo = new THREE.EdgesGeometry(unitBox)
  const boxSolidMat = new THREE.LineBasicMaterial({
    color: 0xe2e8f0,
    transparent: false,
    opacity: 1,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  const boxSolidBehindMat = new THREE.LineBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.28,
    depthTest: true,
    depthWrite: false,
    depthFunc: THREE.GreaterDepth,
  })
  const boxDashedMat = new THREE.LineDashedMaterial({
    color: 0xe2e8f0,
    dashSize: 2.0,
    gapSize: 1.4,
    transparent: false,
    opacity: 1,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  const boxDashedBehindMat = new THREE.LineDashedMaterial({
    color: 0xe2e8f0,
    dashSize: 2.0,
    gapSize: 1.4,
    transparent: true,
    opacity: 0.28,
    depthTest: true,
    depthWrite: false,
    depthFunc: THREE.GreaterDepth,
  })
  let dashedBoxEdgeGeo: THREE.EdgesGeometry<THREE.BoxGeometry> | null = null
  let isDashed = false
  let dashedBoxKey = ""
  const boxLines = new THREE.LineSegments(boxEdgeGeo, boxSolidMat)
  const boxLinesBehind = new THREE.LineSegments(boxEdgeGeo, boxSolidBehindMat)
  unitBox.dispose()
  boxLines.name = "transform-box"
  boxLines.renderOrder = 1002
  boxLinesBehind.name = "transform-box-behind"
  boxLinesBehind.renderOrder = 1001
  root.add(boxLinesBehind, boxLines)

  const cubeGeo = new THREE.BoxGeometry(2.11, 2.11, 2.11)
  const cubeHitGeo = new THREE.BoxGeometry(
    SCALE_HIT_BOX_SIZE,
    SCALE_HIT_BOX_SIZE,
    SCALE_HIT_BOX_SIZE
  )
  const invisible = new THREE.MeshBasicMaterial({ visible: false })
  disposables.push(
    cubeGeo,
    cubeHitGeo,
    invisible,
    boxEdgeGeo,
    boxSolidMat,
    boxSolidBehindMat,
    boxDashedMat,
    boxDashedBehindMat
  )

  const scaleHandles = scaleSlots().map((slot) => {
    const { front, back } = depthPair(slot.color)
    const visual = new THREE.Mesh(cubeGeo, front)
    const ghost = new THREE.Mesh(cubeGeo, back)
    visual.renderOrder = 1002
    ghost.renderOrder = 1001
    visual.frustumCulled = false
    ghost.frustumCulled = false
    const hit = new THREE.Mesh(cubeHitGeo, invisible)
    hit.userData = {
      gizmoAxis: slot.axis,
      handleId: slot.id,
      handleKind: slot.kind,
      signX: slot.sign.x,
      signY: slot.sign.y,
      signZ: slot.sign.z,
    }
    const group = new THREE.Group()
    group.name = slot.id
    group.add(ghost, visual, hit)
    root.add(group)
    hitTargets.push(hit)
    disposables.push(front, back)
    return { ...slot, group, front, back }
  })

  const createMoveArrow = (axis: "x" | "y" | "z", color: number) => {
    const mats = depthPair(color)
    const arrow = new THREE.Group()
    arrow.name = `move-${axis}`
    const shaftGeo = new THREE.CylinderGeometry(0.42, 0.42, Z_SHAFT, 10)
    const headGeo = new THREE.ConeGeometry(1.65, Z_HEAD, 14)
    const arrowHitGeo = new THREE.CylinderGeometry(2.5, 2.5, Z_SHAFT + Z_HEAD, 8)
    const shaft = new THREE.Mesh(shaftGeo, mats.front)
    const shaftGhost = new THREE.Mesh(shaftGeo, mats.back)
    shaft.position.y = Z_SHAFT / 2
    shaftGhost.position.y = Z_SHAFT / 2
    shaft.renderOrder = 1002
    shaftGhost.renderOrder = 1001
    const head = new THREE.Mesh(headGeo, mats.front)
    const headGhost = new THREE.Mesh(headGeo, mats.back)
    head.position.y = Z_SHAFT + Z_HEAD / 2
    headGhost.position.y = Z_SHAFT + Z_HEAD / 2
    head.renderOrder = 1002
    headGhost.renderOrder = 1001
    const arrowHit = new THREE.Mesh(arrowHitGeo, invisible)
    arrowHit.position.y = (Z_SHAFT + Z_HEAD) / 2
    const gizmoAxis = (axis === "x" ? "mx" : axis === "y" ? "my" : "mz") as TransformHandleAxis
    arrowHit.userData = { gizmoAxis, handleId: `move-${axis}` }
    for (const mesh of [shaft, shaftGhost, head, headGhost, arrowHit]) mesh.frustumCulled = false
    arrow.add(shaftGhost, shaft, headGhost, head, arrowHit)
    
    root.add(arrow)
    hitTargets.push(arrowHit)
    disposables.push(mats.front, mats.back, shaftGeo, headGeo, arrowHitGeo)
    
    return { arrow, mats }
  }

  const { arrow: arrowX, mats: arrowXMats } = createMoveArrow("x", AXIS_COLORS.x)
  const { arrow: arrowY, mats: arrowYMats } = createMoveArrow("y", AXIS_COLORS.y)
  const { arrow: arrowZ, mats: arrowZMats } = createMoveArrow("z", AXIS_COLORS.z)

  const arcX = createRotationArc(AXIS_COLORS.x, "rx", invisible)
  const arcY = createRotationArc(AXIS_COLORS.y, "ry", invisible)
  const arcZ = createRotationArc(AXIS_COLORS.z, "rz", invisible)
  const arcs = [arcX, arcY, arcZ]
  for (const arc of arcs) {
    root.add(arc.group)
    hitTargets.push(arc.tube, arc.hit, ...arc.heads)
    disposables.push(arc.tubeGeo, arc.hitGeo, arc.coneGeo, arc.mats.front, arc.mats.back, arc.headMats.front, arc.headMats.back)
  }

  const box3 = new THREE.Box3()
  const corner = new THREE.Vector3()
  const frameCenter = new THREE.Vector3()
  const worldCenter = new THREE.Vector3()
  const size = new THREE.Vector3()
  const camLocal = new THREE.Vector3()
  const frameQuat = new THREE.Quaternion()
  const invQuat = new THREE.Quaternion()
  let boxKey = ""
  let hoveredId: string | null = null
  let hx = 1
  let hy = 1
  let hz = 1
  let hasFrame = false

  const paint = (hs: number) => {
    for (const handle of scaleHandles) {
      const hot = handle.id === hoveredId
      handle.group.scale.setScalar(hs * handle.size * (hot ? 1.22 : 1))
      const color = hot ? 0xffffff : handle.color
      handle.front.color.set(color)
      handle.back.color.set(color)
    }
    const updateArrow = (arrow: THREE.Group, mats: ReturnType<typeof depthPair>, arrowAxis: string, axisColor: number) => {
      const hot = hoveredId === `move-${arrowAxis}`
      arrow.scale.setScalar(hs * (hot ? 1.16 : 1))
      const color = hot ? brightenAxis(axisColor) : axisColor
      mats.front.color.set(color)
      mats.back.color.set(color)
    }
    updateArrow(arrowX, arrowXMats, "x", AXIS_COLORS.x)
    updateArrow(arrowY, arrowYMats, "y", AXIS_COLORS.y)
    updateArrow(arrowZ, arrowZMats, "z", AXIS_COLORS.z)
    for (const arc of arcs) {
      const hot = hoveredId === `rot-${arc.axis}`
      const axisColor = AXIS_COLORS[arc.letter]
      const color = hot ? brightenAxis(axisColor) : axisColor
      arc.mats.front.color.set(color)
      arc.mats.back.color.set(color)
      arc.headMats.front.color.set(color)
      arc.headMats.back.color.set(color)
      arc.group.scale.setScalar(hs)
    }
  }

  const syncFrame = () => {
    if (targets.length === 0) {
      hasFrame = false
      return false
    }
    let key = ""
    for (const mesh of targets) {
      const p = mesh.position
      const q = mesh.quaternion
      const sc = mesh.scale
      key += `${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)},${q.x.toFixed(3)},${q.y.toFixed(3)},${q.z.toFixed(3)},${q.w.toFixed(3)},${sc.x.toFixed(3)},${sc.y.toFixed(3)},${sc.z.toFixed(3)}|`
    }
    if (key === boxKey) return true
    const primary = targets[targets.length - 1]
    primary.updateMatrixWorld(true)
    primary.getWorldQuaternion(frameQuat)
    invQuat.copy(frameQuat).invert()
    box3.makeEmpty()
    for (const target of targets) {
      target.traverse((child) => {
        const mesh = child as THREE.Mesh
        const geom = mesh.geometry
      if (!mesh.visible || !geom || !mesh.userData?.objId) return
        if (!geom.boundingBox) geom.computeBoundingBox()
        const bb = geom.boundingBox
        if (!bb || bb.isEmpty()) return
        mesh.updateMatrixWorld(true)
        for (const x of [bb.min.x, bb.max.x]) {
          for (const y of [bb.min.y, bb.max.y]) {
            for (const z of [bb.min.z, bb.max.z]) {
              corner.set(x, y, z).applyMatrix4(mesh.matrixWorld).applyQuaternion(invQuat)
              box3.expandByPoint(corner)
            }
          }
        }
      })
    }
    if (box3.isEmpty()) {
      hasFrame = false
      return false
    }
    box3.getCenter(frameCenter)
    box3.getSize(size)
    hx = Math.max(size.x * 0.5, MIN_FRAME_HALF_EXTENT)
    hy = Math.max(size.y * 0.5, MIN_FRAME_HALF_EXTENT)
    hz = Math.max(size.z * 0.5, MIN_FRAME_HALF_EXTENT)
    worldCenter.copy(frameCenter).applyQuaternion(frameQuat)
    root.position.copy(worldCenter)
    root.quaternion.copy(frameQuat)
    root.scale.set(1, 1, 1)
    if (isDashed) {
      const nextDashedKey = `${(hx * 2).toFixed(3)}:${(hy * 2).toFixed(3)}:${(hz * 2).toFixed(3)}`
      if (!dashedBoxEdgeGeo || dashedBoxKey !== nextDashedKey) {
        dashedBoxEdgeGeo?.dispose()
        const sizedBox = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2)
        dashedBoxEdgeGeo = new THREE.EdgesGeometry(sizedBox)
        sizedBox.dispose()
        dashedBoxKey = nextDashedKey
      }
      boxLines.geometry = dashedBoxEdgeGeo
      boxLinesBehind.geometry = dashedBoxEdgeGeo
      boxLines.material = boxDashedMat
      boxLinesBehind.material = boxDashedBehindMat
      boxLines.scale.set(1, 1, 1)
      boxLinesBehind.scale.set(1, 1, 1)
      // Anchor dash phase to frame-space coordinates so dashes stay put while scaling.
      const pos = dashedBoxEdgeGeo.getAttribute("position")
      const dists = new Float32Array(pos.count)
      const c = [frameCenter.x, frameCenter.y, frameCenter.z]
      for (let i = 0; i < pos.count; i += 2) {
        const dx = Math.abs(pos.getX(i) - pos.getX(i + 1))
        const dy = Math.abs(pos.getY(i) - pos.getY(i + 1))
        const ax = dx > dy && dx > Math.abs(pos.getZ(i) - pos.getZ(i + 1)) ? 0 : dy > dx ? 1 : 2
        const get = [pos.getX, pos.getY, pos.getZ][ax]
        for (const j of [i, i + 1]) dists[j] = 100000 + c[ax] + get.call(pos, j)
      }
      dashedBoxEdgeGeo.setAttribute("lineDistance", new THREE.BufferAttribute(dists, 1))
    } else {
      boxLines.geometry = boxEdgeGeo
      boxLinesBehind.geometry = boxEdgeGeo
      boxLines.material = boxSolidMat
      boxLinesBehind.material = boxSolidBehindMat
      boxLines.scale.set(hx * 2, hy * 2, hz * 2)
      boxLinesBehind.scale.copy(boxLines.scale)
    }
    boxKey = key
    hasFrame = true
    return true
  }

  return {
    root,
    setVisible: (visible) => {
      root.visible = visible
    },
    setDashed: (dashed) => {
      if (isDashed === dashed) return
      isDashed = dashed
      boxKey = ""
    },
    setTargets: (meshes) => {
      targets.length = 0
      targets.push(...meshes)
      boxKey = ""
      hasFrame = false
      syncFrame()
    },
    hasTargets: () => targets.length > 0,
    getDimensions: () =>
      hasFrame ? new THREE.Vector3(hx * 2, hy * 2, hz * 2) : null,
    setHovered: (handleId) => {
      hoveredId = handleId
    },
    getHitTargets: () => hitTargets,
    getFrame: () => ({
      center: root.position.clone(),
      quaternion: root.quaternion.clone(),
      hx,
      hy,
      hz,
    }),
    getCornerCallout: (handleId) => {
      const handle = scaleHandles.find((slot) => slot.id === handleId && slot.kind === "corner")
      if (!handle) return null
      return {
        id: handle.id,
        sign: { x: handle.sign.x, y: handle.sign.y, z: handle.sign.z },
        edges: cornerEdgeMeasures(
          {
            center: root.position.clone(),
            quaternion: root.quaternion.clone(),
            hx,
            hy,
            hz,
          },
          handle.sign
        ),
      }
    },
    getHeightCallout: (handleId) => {
      const handle = scaleHandles.find(
        (slot) => slot.id === handleId && slot.kind === "face" && slot.axis === "sz"
      )
      if (!handle) return null
      return {
        id: handle.id,
        sign: { x: handle.sign.x, y: handle.sign.y, z: handle.sign.z },
        edge: heightEdgeMeasure(
          {
            center: root.position.clone(),
            quaternion: root.quaternion.clone(),
            hx,
            hy,
            hz,
          },
          handle.sign
        ),
      }
    },
    getPlanarFaceCallout: (handleId) => {
      const handle = scaleHandles.find(
        (slot) =>
          slot.id === handleId &&
          slot.kind === "face" &&
          (slot.axis === "sx" || slot.axis === "sy")
      )
      if (!handle) return null
      const axis = handle.axis === "sx" ? "x" : "y"
      const frame = {
        center: root.position.clone(),
        quaternion: root.quaternion.clone(),
        hx,
        hy,
        hz,
      }
      return {
        id: handle.id,
        sign: { x: handle.sign.x, y: handle.sign.y, z: handle.sign.z },
        edge: planarFaceEdgeMeasure(frame, axis, handle.sign),
      }
    },
    getMoveXTipWorld: () => {
      if (targets.length === 0) return null
      arrowX.updateMatrixWorld(true)
      const tip = new THREE.Vector3(0, Z_SHAFT + Z_HEAD * 0.95, 0)
      arrowX.localToWorld(tip)
      return tip
    },
    getMoveYTipWorld: () => {
      if (targets.length === 0) return null
      arrowY.updateMatrixWorld(true)
      const tip = new THREE.Vector3(0, Z_SHAFT + Z_HEAD * 0.95, 0)
      arrowY.localToWorld(tip)
      return tip
    },
    getMoveZTipWorld: () => {
      if (targets.length === 0) return null
      arrowZ.updateMatrixWorld(true)
      const tip = new THREE.Vector3(0, Z_SHAFT + Z_HEAD * 0.95, 0)
      arrowZ.localToWorld(tip)
      return tip
    },
    getRotateAxisTipWorld: (axis) => {
      if (targets.length === 0) return null
      const arc = arcs.find((item) => item.axis === axis)
      if (!arc) return null
      arc.group.updateMatrixWorld(true)
      const midAngle = (ARC_START + ARC_END) * 0.5
      const tip = new THREE.Vector3(
        Math.cos(midAngle) * ARC_RADIUS,
        Math.sin(midAngle) * ARC_RADIUS,
        0
      )
      arc.group.localToWorld(tip)
      return tip
    },
    update: (camera) => {
      if (!syncFrame()) return

      root.updateMatrixWorld(true)
      camLocal.copy(camera.position)
      root.worldToLocal(camLocal)

      const hsVisible = root.visible
      const hs = hsVisible ? manipulatorScale(camera, worldCenter) : 1
      const ext: Extents = { hx, hy, hz }
      if (hsVisible) {
        for (const handle of scaleHandles) {
          handle.place(ext, handle.group.position)
          const axis =
            handle.axis === "sx"
              ? "x"
              : handle.axis === "sy"
                ? "y"
                : handle.axis === "sz"
                  ? "z"
                  : null
          if (handle.kind !== "face" || !axis) continue

          const outset =
            (SCALE_HIT_BOX_SIZE * hs * handle.size) / 2 +
            SCALE_SIDE_HANDLE_GAP * hs
          handle.group.position[axis] += handle.sign[axis] * outset
        }
      }

      const signZ = camLocal.z >= 0 ? 1 : -1
      const signX = camLocal.x >= 0 ? 1 : -1
      const signY = camLocal.y >= 0 ? 1 : -1
      const gap = Math.max(hs * 5.2, 6.5) + SCALE_SIDE_HANDLE_GAP
      arrowX.position.set(signX * (hx + gap), 0, 0)
      arrowX.rotation.set(0, 0, signX > 0 ? -Math.PI / 2 : Math.PI / 2)
      arrowY.position.set(0, signY * (hy + gap), 0)
      arrowY.rotation.set(signY > 0 ? 0 : Math.PI, 0, 0)
      arrowZ.position.set(0, 0, signZ * (hz + gap))
      arrowZ.rotation.set(signZ > 0 ? Math.PI / 2 : -Math.PI / 2, 0, 0)

      if (!hsVisible) return

      const offset = Math.max(hs * 2.15, 1.6)
      arcZ.group.position.set(-hx - offset, 0, -hz)
      arcZ.group.rotation.set(0, 0, Math.PI / 2)
      arcY.group.position.set(0, -hy - offset * 0.6, hz + offset * 0.6)
      arcY.group.rotation.set(Math.PI / 2, 0, 0)
      arcX.group.position.set(hx + offset * 0.6, 0, hz + offset * 0.6)
      arcX.group.quaternion.copy(arcY.group.quaternion)
      arcX.group.rotateOnWorldAxis(RIG_Z, Math.PI / 2)

      paint(hs)
    },
    dispose: () => {
      dashedBoxEdgeGeo?.dispose()
      for (const item of disposables) item.dispose()
      root.removeFromParent()
    },
  }
}
