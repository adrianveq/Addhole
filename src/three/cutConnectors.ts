import * as THREE from "three"
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type {
  CutConnectorConfig,
  LineCutState,
  OrganicCutPoint,
} from "../types/editor"
import type { LocalCutPiece } from "./cutPlaneOps"
import {
  computeBestFitFrame,
  createOrganicSurfaceHeightFn,
  resampleClosedLoop3D,
  signedMeshVolume,
  type CutFrame,
} from "./organicCutOps"
import { getLineControlPairs, sampleLineBladeStrip } from "./lineCutOps"
import {
  canonicalizeCutNormal,
  classifyCutPiecesByNormal,
} from "./cutClassification"
import {
  buildSnapConnectorGeometries,
  buildSnapConnectorPreviewGeometries,
} from "./snapConnector"

export const FIXED_KEY_TAPER_DEG = 22
export const DEFAULT_MAGNET_SIZE_MM = 6
export const DEFAULT_MAGNET_DEPTH_MM = 3

type ConnectorLiveListener = (
  config: CutConnectorConfig,
  showTolerance: boolean
) => void
const livePreviewListeners = new Set<ConnectorLiveListener>()

export function emitConnectorLivePreview(
  config: CutConnectorConfig,
  showTolerance = false
): void {
  for (const fn of livePreviewListeners) fn(config, showTolerance)
}

export function subscribeConnectorLivePreview(
  fn: ConnectorLiveListener
): () => void {
  livePreviewListeners.add(fn)
  return () => {
    livePreviewListeners.delete(fn)
  }
}

export interface CutConnectorPreview {
  previewGeometries: THREE.BufferGeometry[]
  toleranceGeometries: THREE.BufferGeometry[]
  frame: CutFrame
  pegDir: 1 | -1
  /** True when the connector extends into both cut halves (magnet pockets, dowel). */
  twoSided?: boolean
}

export interface CutConnectorGeometries {
  addToPegSide: THREE.BufferGeometry | null
  cutFromPegSide: THREE.BufferGeometry | null
  cutFromSocketSide: THREE.BufferGeometry | null
  separatePart: THREE.BufferGeometry | null
  previewGeometry: THREE.BufferGeometry
  pegDir: 1 | -1
  frame: CutFrame
  effectiveSizeMm: number
  effectiveHeightMm: number
}

function roundHalfMm(val: number, min: number, max: number): number {
  return Math.round(THREE.MathUtils.clamp(val, min, max) * 2) / 2
}

function pointToSegmentDist2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax
  const aby = by - ay
  const lenSq = abx * abx + aby * aby
  if (lenSq < 1e-8) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq))
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby))
}

export function computeAutoConnectorSizeMm(points: OrganicCutPoint[]): number {
  if (points.length < 3) return 6
  const frame = computeBestFitFrame(points)
  // Sample the smoothed closed curve at a fixed count so changing control
  // point density does not jump the auto-fitted connector size.
  const sampled = resampleClosedLoop3D(points, 32)
  const rel = new THREE.Vector3()
  const poly = sampled.map((p) => {
    rel.copy(p).sub(frame.origin)
    return { x: rel.dot(frame.u), y: rel.dot(frame.v) }
  })
  let minDist = Infinity
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    minDist = Math.min(minDist, pointToSegmentDist2D(0, 0, a.x, a.y, b.x, b.y))
  }
  return Number.isFinite(minDist) && minDist > 0
    ? roundHalfMm(minDist * 0.5, 3, 12)
    : 6
}

export function computeAutoConnectorHeightMm(points: OrganicCutPoint[]): number {
  return roundHalfMm(computeAutoConnectorSizeMm(points) * 0.7, 2, 20)
}

export function computeLineCutFrame(state: LineCutState): CutFrame | null {
  const strip = sampleLineBladeStrip(state, 1)
  if (!strip) return null
  const n = strip.fronts.length
  const midF = (n - 1) * 0.5
  const i0 = Math.floor(midF)
  const i1 = Math.min(n - 1, i0 + 1)
  const t = midF - i0
  const fMid = strip.fronts[i0].clone().lerp(strip.fronts[i1], t)
  const bMid = strip.backs[i0].clone().lerp(strip.backs[i1], t)
  const canonPlaneNormal = canonicalizeCutNormal(strip.planeNormal)
  const normal =
    n === 2
      ? canonPlaneNormal.clone()
      : strip.normals[i0].clone().lerp(strip.normals[i1], t)
  if (normal.lengthSq() < 1e-8) normal.copy(canonPlaneNormal)
  normal.normalize()
  // Align local midpoint normal directly to the canonical blade plane normal so
  // connector +normal always matches the gray/discarded side even on bent cuts.
  if (normal.dot(canonPlaneNormal) < 0) normal.negate()

  const origin = fMid.clone().add(bMid).multiplyScalar(0.5)
  const depth = bMid.clone().sub(fMid)
  let v = depth.sub(normal.clone().multiplyScalar(depth.dot(normal)))
  if (v.lengthSq() < 1e-8) {
    const fb =
      Math.abs(normal.z) < 0.9
        ? new THREE.Vector3(0, 0, 1)
        : new THREE.Vector3(0, 1, 0)
    v = fb.sub(normal.clone().multiplyScalar(fb.dot(normal)))
  }
  v.normalize()
  const u = new THREE.Vector3().crossVectors(v, normal).normalize()
  return { origin, u, v, normal }
}

export function computeAutoLineConnectorSizeMm(state: LineCutState): number {
  const pairs = getLineControlPairs(state)
  if (pairs.length < 2) return 6
  const f0 = new THREE.Vector3(pairs[0].front.x, pairs[0].front.y, pairs[0].front.z)
  const b0 = new THREE.Vector3(pairs[0].back.x, pairs[0].back.y, pairs[0].back.z)
  const last = pairs[pairs.length - 1]
  const f1 = new THREE.Vector3(last.front.x, last.front.y, last.front.z)
  return roundHalfMm(Math.min(f0.distanceTo(f1), f0.distanceTo(b0)) * 0.25, 3, 12)
}

export function computeAutoLineConnectorHeightMm(state: LineCutState): number {
  return roundHalfMm(computeAutoLineConnectorSizeMm(state) * 0.7, 2, 20)
}

const squareProfile = (h: number) => [
  { x: -h, y: -h },
  { x: h, y: -h },
  { x: h, y: h },
  { x: -h, y: h },
]

const chamferedSquareProfile = (h: number, chamfer: number) => {
  const k = Math.min(chamfer, h * 0.35)
  return [
    { x: -h + k, y: -h },
    { x: h - k, y: -h },
    { x: h, y: -h + k },
    { x: h, y: h - k },
    { x: h - k, y: h },
    { x: -h + k, y: h },
    { x: -h, y: h - k },
    { x: -h, y: -h + k },
  ]
}

const circleProfile = (r: number, segs = 24) =>
  Array.from({ length: segs }, (_, i) => {
    const a = (i / segs) * Math.PI * 2
    return { x: Math.cos(a) * r, y: Math.sin(a) * r }
  })

function subdivideProfile(
  poly: Array<{ x: number; y: number }>,
  steps: number
): Array<{ x: number; y: number }> {
  if (steps <= 1) return poly
  const out: Array<{ x: number; y: number }> = []
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    for (let s = 0; s < steps; s++) {
      const t = s / steps
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
    }
  }
  return out
}

function createLineBladeHeightFn(
  state: LineCutState,
  frame: CutFrame
): ((x: number) => number) | null {
  const strip = sampleLineBladeStrip(state, 1)
  if (!strip || strip.fronts.length < 3) return null
  const tmp = new THREE.Vector3()
  const samples: Array<{ u: number; h: number }> = []
  for (let i = 0; i < strip.fronts.length; i++) {
    tmp.copy(strip.fronts[i]).add(strip.backs[i]).multiplyScalar(0.5).sub(frame.origin)
    samples.push({ u: tmp.dot(frame.u), h: tmp.dot(frame.normal) })
  }
  samples.sort((a, b) => a.u - b.u)
  let maxAbsH = 0
  for (const s of samples) {
    if (Math.abs(s.h) > maxAbsH) maxAbsH = Math.abs(s.h)
  }
  if (maxAbsH < 0.02) return null
  return (x: number): number => {
    if (x <= samples[0].u) return samples[0].h
    const last = samples[samples.length - 1]
    if (x >= last.u) return last.h
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i]
      const b = samples[i + 1]
      if (x >= a.u && x <= b.u) {
        const span = b.u - a.u
        const t = span > 1e-6 ? (x - a.u) / span : 0
        return a.h + (b.h - a.h) * t
      }
    }
    return 0
  }
}

function buildLoftedPrism(
  sections: Array<{
    z: number
    poly: Array<{ x: number; y: number }>
    zFn?: (x: number, y: number) => number
  }>,
  frame: CutFrame,
  pegDir: 1 | -1
): THREE.BufferGeometry {
  const sCount = sections.length
  const pCount = sections[0].poly.length
  const botC = sCount * pCount
  const topC = botC + 1
  const positions = new Float32Array((sCount * pCount + 2) * 3)
  const tmp = new THREE.Vector3()
  const write = (idx: number, x: number, y: number, z: number) => {
    tmp
      .copy(frame.origin)
      .addScaledVector(frame.u, x)
      .addScaledVector(frame.v, y)
      .addScaledVector(frame.normal, z * pegDir)
    positions[idx * 3] = tmp.x
    positions[idx * 3 + 1] = tmp.y
    positions[idx * 3 + 2] = tmp.z
  }
  for (let s = 0; s < sCount; s++) {
    const { z, poly, zFn } = sections[s]
    for (let i = 0; i < pCount; i++) {
      const p = poly[i]
      write(s * pCount + i, p.x, p.y, zFn ? zFn(p.x, p.y) : z)
    }
  }
  const s0 = sections[0]
  const sLast = sections[sCount - 1]
  write(botC, 0, 0, s0.zFn ? s0.zFn(0, 0) : s0.z)
  write(topC, 0, 0, sLast.zFn ? sLast.zFn(0, 0) : sLast.z)

  const indices: number[] = []
  for (let i = 0; i < pCount; i++) indices.push(botC, (i + 1) % pCount, i)
  for (let s = 0; s < sCount - 1; s++) {
    const r0 = s * pCount
    const r1 = (s + 1) * pCount
    for (let i = 0; i < pCount; i++) {
      const nx = (i + 1) % pCount
      indices.push(r0 + i, r0 + nx, r1 + nx, r0 + i, r1 + nx, r1 + i)
    }
  }
  const topBase = (sCount - 1) * pCount
  for (let i = 0; i < pCount; i++) {
    indices.push(topC, topBase + i, topBase + ((i + 1) % pCount))
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geom.setIndex(indices)
  if (signedMeshVolume(geom) < 0) {
    const arr = geom.index!.array as Uint16Array | Uint32Array
    for (let i = 0; i < arr.length; i += 3) {
      const swap = arr[i + 1]
      arr[i + 1] = arr[i + 2]
      arr[i + 2] = swap
    }
  }
  geom.computeVertexNormals()
  geom.computeBoundingBox()
  geom.computeBoundingSphere()
  return geom
}

function canonicalizeFrame(raw: CutFrame): CutFrame {
  const normal = canonicalizeCutNormal(raw.normal)
  const ref =
    Math.abs(normal.z) < 0.9
      ? new THREE.Vector3(0, 0, 1)
      : new THREE.Vector3(1, 0, 0)
  const u = new THREE.Vector3().crossVectors(ref, normal).normalize()
  const v = new THREE.Vector3().crossVectors(normal, u).normalize()
  return { origin: raw.origin.clone(), u, v, normal }
}

/** Builds a watertight upright dowel along +Z (0..totalHeight) with gentle 45° lead-in chamfers on both ends. */
export function buildChamferedDowelGeometry(
  radius: number,
  totalHeight: number,
  segs = 24
): THREE.BufferGeometry {
  const ch = Math.min(
    THREE.MathUtils.clamp(radius * 0.14, 0.25, 0.6),
    radius * 0.3,
    totalHeight * 0.2
  )
  const frame: CutFrame = {
    origin: new THREE.Vector3(0, 0, 0),
    u: new THREE.Vector3(1, 0, 0),
    v: new THREE.Vector3(0, 1, 0),
    normal: new THREE.Vector3(0, 0, 1),
  }
  const outer = circleProfile(radius, segs)
  const sections =
    ch >= 0.05
      ? [
          { z: 0, poly: circleProfile(radius - ch, segs) },
          { z: ch, poly: outer },
          { z: totalHeight - ch, poly: outer },
          { z: totalHeight, poly: circleProfile(radius - ch, segs) },
        ]
      : [
          { z: 0, poly: outer },
          { z: totalHeight, poly: outer },
        ]
  const raw = buildLoftedPrism(sections, frame, 1)
  const creased = toCreasedNormals(raw, Math.PI / 6)
  raw.dispose()
  creased.computeBoundingBox()
  creased.computeBoundingSphere()
  return creased
}

export function buildConnector(
  frame: CutFrame,
  config: CutConnectorConfig,
  autoSize: number,
  autoHeight: number,
  surfaceHeightFn: ((x: number, y: number) => number) | null = null
) {
  const effectiveSizeMm =
    config.sizeMm > 0
      ? config.sizeMm
      : config.type === "magnet"
        ? DEFAULT_MAGNET_SIZE_MM
        : autoSize
  const effectiveHeightMm =
    config.heightMm > 0
      ? config.heightMm
      : config.type === "magnet"
        ? DEFAULT_MAGNET_DEPTH_MM
        : autoHeight
  const halfBase = Math.max(1, effectiveSizeMm * 0.5)
  const height = Math.max(0.5, effectiveHeightMm)
  const tol = Math.max(0, config.toleranceMm)
  // Default +1: peg protrudes toward canonical +normal (the gray/upper side),
  // matching the kept blue/lower piece receiving the peg.
  const pegDir: 1 | -1 = config.flipSide ? -1 : 1

  if (config.type === "magnet" || config.type === "dowel") {
    const overlap = Math.max(0.8, effectiveSizeMm * 0.25)
    const pProf = circleProfile(halfBase + tol, 24)
    const vProf = circleProfile(halfBase, 24)
    return {
      effectiveSizeMm,
      effectiveHeightMm: height,
      halfBase,
      height,
      tol,
      pegDir,
      makeCsg: (): CutConnectorGeometries => {
        const cutFromPegSide = buildLoftedPrism(
          [{ z: -height - tol, poly: pProf }, { z: overlap, poly: pProf }],
          frame,
          pegDir
        )
        const cutFromSocketSide = buildLoftedPrism(
          [{ z: -overlap, poly: pProf }, { z: height + tol, poly: pProf }],
          frame,
          pegDir
        )
        const separatePart =
          config.type === "dowel"
            ? buildLoftedPrism([{ z: -height, poly: vProf }, { z: height, poly: vProf }], frame, pegDir)
            : null
        const previewGeometry = buildLoftedPrism(
          [{ z: -height, poly: vProf }, { z: height, poly: vProf }],
          frame,
          pegDir
        )
        return {
          addToPegSide: null,
          cutFromPegSide,
          cutFromSocketSide,
          separatePart,
          previewGeometry,
          pegDir,
          frame,
          effectiveSizeMm,
          effectiveHeightMm: height,
        }
      },
      makePreview: (showTol: boolean): CutConnectorPreview => {
        const previewGeometries =
          config.type === "magnet"
            ? [
                buildLoftedPrism([{ z: -height, poly: vProf }, { z: -0.15, poly: vProf }], frame, pegDir),
                buildLoftedPrism([{ z: 0.15, poly: vProf }, { z: height, poly: vProf }], frame, pegDir),
              ]
            : [buildLoftedPrism([{ z: -height, poly: vProf }, { z: height, poly: vProf }], frame, pegDir)]
        const toleranceGeometries =
          showTol && tol > 0.01
            ? [
                buildLoftedPrism(
                  [{ z: -height - tol, poly: pProf }, { z: height + tol, poly: pProf }],
                  frame,
                  pegDir
                ),
              ]
            : []
        return { previewGeometries, toleranceGeometries, frame, pegDir, twoSided: true }
      },
    }
  }

  if (config.type === "snap") {
    return {
      effectiveSizeMm,
      effectiveHeightMm: height,
      halfBase,
      height,
      tol,
      pegDir,
      makeCsg: (): CutConnectorGeometries => {
        const snap = buildSnapConnectorGeometries(frame, effectiveSizeMm, height, tol, pegDir)
        return {
          addToPegSide: snap.addToPegSide,
          cutFromPegSide: null,
          cutFromSocketSide: snap.cutFromSocketSide,
          separatePart: null,
          previewGeometry: snap.previewGeometry,
          pegDir,
          frame,
          effectiveSizeMm,
          effectiveHeightMm: height,
        }
      },
      makePreview: (showTol: boolean): CutConnectorPreview => {
        const prev = buildSnapConnectorPreviewGeometries(
          frame,
          effectiveSizeMm,
          height,
          tol,
          pegDir,
          showTol
        )
        return {
          previewGeometries: prev.previewGeometries,
          toleranceGeometries: prev.toleranceGeometries,
          frame,
          pegDir,
          twoSided: false,
        }
      },
    }
  }

  // Tapered square key (embed generously so corners seat cleanly on curved cut planes)
  const halfTop = Math.max(
    0.6,
    halfBase - height * Math.tan(THREE.MathUtils.degToRad(FIXED_KEY_TAPER_DEG))
  )
  const embedMm = THREE.MathUtils.clamp(Math.min(height * 0.4, 2.0), 0.8, 2.0)
  const curveSubdiv = surfaceHeightFn ? 4 : 1
  const pegBase = subdivideProfile(squareProfile(halfBase), curveSubdiv)
  const pegTop = subdivideProfile(squareProfile(halfTop), curveSubdiv)
  const sockBase = subdivideProfile(squareProfile(halfBase + tol), curveSubdiv)
  const sockTop = subdivideProfile(squareProfile(halfTop + tol), curveSubdiv)

  const baseZFn = surfaceHeightFn
    ? (x: number, y: number) => surfaceHeightFn(x, y) * pegDir
    : undefined
  const embedZFn = baseZFn
    ? (x: number, y: number) => baseZFn(x, y) - embedMm
    : undefined
  let maxBaseZ = 0
  if (baseZFn) {
    for (const p of pegBase) maxBaseZ = Math.max(maxBaseZ, baseZFn(p.x, p.y))
    maxBaseZ = Math.max(maxBaseZ, baseZFn(0, 0))
  }
  const topZ = Math.max(height, maxBaseZ + 0.6)

  // CSG-only gentle corner & top chamfer so the printed key slides smoothly into the socket
  const cornerCh = THREE.MathUtils.clamp(effectiveSizeMm * 0.04, 0.15, 0.45)
  const topCh = Math.min(cornerCh * 0.7, height * 0.12, Math.max(0.1, halfTop * 0.2))
  const pegChBase = subdivideProfile(chamferedSquareProfile(halfBase, cornerCh), curveSubdiv)
  const pegChTopShoulder = subdivideProfile(
    chamferedSquareProfile(Math.max(0.5, halfTop), cornerCh),
    curveSubdiv
  )
  const pegChTop = subdivideProfile(
    chamferedSquareProfile(Math.max(0.35, halfTop - topCh), cornerCh),
    curveSubdiv
  )
  const sockChBase = subdivideProfile(chamferedSquareProfile(halfBase + tol, cornerCh), curveSubdiv)
  const sockChTopShoulder = subdivideProfile(
    chamferedSquareProfile(Math.max(0.5, halfTop) + tol, cornerCh),
    curveSubdiv
  )
  const sockChTop = subdivideProfile(
    chamferedSquareProfile(Math.max(0.35, halfTop - topCh) + tol, cornerCh),
    curveSubdiv
  )

  return {
    effectiveSizeMm,
    effectiveHeightMm: height,
    halfBase,
    height,
    tol,
    pegDir,
    makeCsg: (): CutConnectorGeometries => ({
      addToPegSide: buildLoftedPrism(
        [
          { z: -embedMm, poly: pegChBase, zFn: embedZFn },
          { z: 0, poly: pegChBase, zFn: baseZFn },
          { z: topZ - topCh, poly: pegChTopShoulder },
          { z: topZ, poly: pegChTop },
        ],
        frame,
        pegDir
      ),
      cutFromPegSide: null,
      cutFromSocketSide: buildLoftedPrism(
        [
          { z: -embedMm, poly: sockChBase, zFn: embedZFn },
          { z: 0, poly: sockChBase, zFn: baseZFn },
          { z: topZ - topCh, poly: sockChTopShoulder },
          { z: topZ + tol, poly: sockChTop },
        ],
        frame,
        pegDir
      ),
      separatePart: null,
      previewGeometry: buildLoftedPrism(
        [{ z: 0, poly: pegBase, zFn: baseZFn }, { z: topZ, poly: pegTop }],
        frame,
        pegDir
      ),
      pegDir,
      frame,
      effectiveSizeMm,
      effectiveHeightMm: height,
    }),
    makePreview: (showTol: boolean): CutConnectorPreview => ({
      previewGeometries: [
        buildLoftedPrism(
          [{ z: 0, poly: pegBase, zFn: baseZFn }, { z: topZ, poly: pegTop }],
          frame,
          pegDir
        ),
      ],
      toleranceGeometries:
        showTol && tol > 0.01
          ? [
              buildLoftedPrism(
                [{ z: 0, poly: sockBase, zFn: baseZFn }, { z: topZ + tol, poly: sockTop }],
                frame,
                pegDir
              ),
            ]
          : [],
      frame,
      pegDir,
      twoSided: false,
    }),
  }
}

function hasNonIdentityScale(m?: THREE.Matrix4): boolean {
  if (!m) return false
  const s = new THREE.Vector3()
  m.decompose(new THREE.Vector3(), new THREE.Quaternion(), s)
  return (
    Math.abs(s.x - 1) > 1e-4 ||
    Math.abs(s.y - 1) > 1e-4 ||
    Math.abs(s.z - 1) > 1e-4
  )
}

function mapOrganicPoints(
  points: OrganicCutPoint[],
  mat: THREE.Matrix4
): OrganicCutPoint[] {
  return points.map((p) => {
    const v = new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z).applyMatrix4(mat)
    return { ...p, pos: { x: v.x, y: v.y, z: v.z } }
  })
}

function mapLineState(state: LineCutState, mat: THREE.Matrix4): LineCutState {
  const mv = (v: { x: number; y: number; z: number } | null) => {
    if (!v) return null
    const p = new THREE.Vector3(v.x, v.y, v.z).applyMatrix4(mat)
    return { x: p.x, y: p.y, z: p.z }
  }
  return {
    ...state,
    frontA: mv(state.frontA),
    frontB: mv(state.frontB),
    backA: mv(state.backA),
    backB: mv(state.backB),
    points: state.points?.map((pt) => ({
      ...pt,
      front: mv(pt.front)!,
      back: mv(pt.back)!,
    })),
  }
}

function transformFrame(frame: CutFrame, mat: THREE.Matrix4): CutFrame {
  return {
    origin: frame.origin.clone().applyMatrix4(mat),
    u: frame.u.clone().transformDirection(mat).normalize(),
    v: frame.v.clone().transformDirection(mat).normalize(),
    normal: frame.normal.clone().transformDirection(mat).normalize(),
  }
}

function buildOrganicScaled(
  points: OrganicCutPoint[],
  config: CutConnectorConfig,
  flatnessPct: number,
  objWorldMatrix?: THREE.Matrix4
) {
  if (config.type === "none" || points.length < 3) return null
  const useWorld = hasNonIdentityScale(objWorldMatrix)
  const pts = useWorld ? mapOrganicPoints(points, objWorldMatrix!) : points
  const frame = canonicalizeFrame(computeBestFitFrame(pts))
  const built = buildConnector(
    frame,
    config,
    computeAutoConnectorSizeMm(pts),
    computeAutoConnectorHeightMm(pts),
    config.type === "key" ? createOrganicSurfaceHeightFn(pts, frame, flatnessPct) : null
  )
  return { built, inv: useWorld ? objWorldMatrix!.clone().invert() : null }
}

function buildLineScaled(
  state: LineCutState,
  config: CutConnectorConfig,
  objWorldMatrix?: THREE.Matrix4
) {
  if (config.type === "none") return null
  const useWorld = hasNonIdentityScale(objWorldMatrix)
  const st = useWorld ? mapLineState(state, objWorldMatrix!) : state
  const frame = computeLineCutFrame(st)
  if (!frame) return null
  const lineH = config.type === "key" ? createLineBladeHeightFn(st, frame) : null
  const built = buildConnector(
    frame,
    config,
    computeAutoLineConnectorSizeMm(st),
    computeAutoLineConnectorHeightMm(st),
    lineH ? (x) => lineH(x) : null
  )
  return { built, inv: useWorld ? objWorldMatrix!.clone().invert() : null }
}

function finalizePreview(
  res: ReturnType<typeof buildOrganicScaled>,
  showTolerance: boolean
): CutConnectorPreview | null {
  if (!res) return null
  const preview = res.built.makePreview(showTolerance)
  if (!res.inv) return preview
  for (const g of preview.previewGeometries) g.applyMatrix4(res.inv)
  for (const g of preview.toleranceGeometries) g.applyMatrix4(res.inv)
  return { ...preview, frame: transformFrame(preview.frame, res.inv) }
}

function finalizeCsg(
  res: ReturnType<typeof buildOrganicScaled>
): CutConnectorGeometries | null {
  if (!res) return null
  const conn = res.built.makeCsg()
  if (!res.inv) return conn
  conn.addToPegSide?.applyMatrix4(res.inv)
  conn.cutFromPegSide?.applyMatrix4(res.inv)
  conn.cutFromSocketSide?.applyMatrix4(res.inv)
  conn.previewGeometry.applyMatrix4(res.inv)
  return { ...conn, frame: transformFrame(conn.frame, res.inv) }
}

export function buildCutConnectorPreview(
  points: OrganicCutPoint[],
  config: CutConnectorConfig,
  showTolerance = false,
  flatnessPct = 0,
  objWorldMatrix?: THREE.Matrix4
): CutConnectorPreview | null {
  return finalizePreview(buildOrganicScaled(points, config, flatnessPct, objWorldMatrix), showTolerance)
}

export function buildLineCutConnectorPreview(
  state: LineCutState,
  config: CutConnectorConfig,
  showTolerance = false,
  objWorldMatrix?: THREE.Matrix4
): CutConnectorPreview | null {
  return finalizePreview(buildLineScaled(state, config, objWorldMatrix), showTolerance)
}

export function buildCutConnectorGeometries(
  points: OrganicCutPoint[],
  config: CutConnectorConfig,
  flatnessPct = 0,
  objWorldMatrix?: THREE.Matrix4
): CutConnectorGeometries | null {
  return finalizeCsg(buildOrganicScaled(points, config, flatnessPct, objWorldMatrix))
}

export function buildLineCutConnectorGeometries(
  state: LineCutState,
  config: CutConnectorConfig,
  objWorldMatrix?: THREE.Matrix4
): CutConnectorGeometries | null {
  return finalizeCsg(buildLineScaled(state, config, objWorldMatrix))
}

export function disposeCutConnectorGeometries(conn: CutConnectorGeometries): void {
  conn.addToPegSide?.dispose()
  conn.cutFromPegSide?.dispose()
  conn.cutFromSocketSide?.dispose()
  conn.separatePart?.dispose()
  conn.previewGeometry.dispose()
}

export function recenterCutPiece(piece: LocalCutPiece, updated: THREE.BufferGeometry): void {
  updated.computeBoundingBox()
  const bb = updated.boundingBox
  if (bb && !bb.isEmpty()) {
    const cx = (bb.min.x + bb.max.x) / 2
    const cy = (bb.min.y + bb.max.y) / 2
    const minZ = bb.min.z
    updated.translate(-cx, -cy, -minZ)
    updated.computeVertexNormals()
    updated.computeBoundingBox()
    updated.computeBoundingSphere()
    piece.localOffsetMm.x += cx
    piece.localOffsetMm.y += cy
    piece.localOffsetMm.z += minZ
    piece.geometry.dispose()
    piece.geometry = updated
  } else {
    updated.dispose()
  }
}

export async function applyCutConnectorToPieces(
  pieces: LocalCutPiece[],
  conn: CutConnectorGeometries,
  subtractFn: (
    solid: THREE.BufferGeometry,
    hole: THREE.BufferGeometry
  ) => Promise<THREE.BufferGeometry>,
  unionFn: (
    solidA: THREE.BufferGeometry,
    solidB: THREE.BufferGeometry
  ) => Promise<THREE.BufferGeometry>,
  knownIsPositive?: boolean[],
  originalSolid?: THREE.BufferGeometry,
  intersectFn?: (
    solid: THREE.BufferGeometry,
    mask: THREE.BufferGeometry
  ) => Promise<THREE.BufferGeometry>
): Promise<void> {
  // Clip the key peg against the pre-cut solid so it never protrudes outside
  // thin parts, curved cuts, or near model edges while staying fused across kerf.
  let clippedPegAdd: THREE.BufferGeometry | null = null
  if (conn.addToPegSide && originalSolid && intersectFn) {
    try {
      const inter = await intersectFn(conn.addToPegSide, originalSolid)
      const count = inter.index
        ? inter.index.count
        : inter.getAttribute("position")?.count ?? 0
      if (count >= 12 && Math.abs(signedMeshVolume(inter)) > 1e-4) {
        clippedPegAdd = inter
      } else {
        inter.dispose()
      }
    } catch {
      clippedPegAdd = null
    }
  }
  const effectivePegAdd = clippedPegAdd ?? conn.addToPegSide

  const pegAddBox = effectivePegAdd
    ? (effectivePegAdd.computeBoundingBox(), effectivePegAdd.boundingBox?.clone().expandByScalar(1) ?? null)
    : null
  const pegCutBox = conn.cutFromPegSide
    ? (conn.cutFromPegSide.computeBoundingBox(), conn.cutFromPegSide.boundingBox?.clone().expandByScalar(1) ?? null)
    : null
  const sockBox = conn.cutFromSocketSide
    ? (conn.cutFromSocketSide.computeBoundingBox(), conn.cutFromSocketSide.boundingBox?.clone().expandByScalar(1) ?? null)
    : null

  const isPositive =
    knownIsPositive && knownIsPositive.length === pieces.length
      ? knownIsPositive
      : classifyCutPiecesByNormal(
          pieces.map((p) => p.geometry),
          conn.frame.origin,
          conn.frame.normal,
          false,
          pieces.map((p) => p.localOffsetMm)
        ).isPositive
  const pieceBox = new THREE.Box3()
  let maxX = -Infinity
  let minY = 0
  let minZ = Infinity

  try {
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i]
      piece.geometry.computeBoundingBox()
      if (!piece.geometry.boundingBox || piece.geometry.boundingBox.isEmpty()) continue
      pieceBox.copy(piece.geometry.boundingBox).translate(piece.localOffsetMm)
      if (pieceBox.max.x > maxX) {
        maxX = pieceBox.max.x
        minY = (pieceBox.min.y + pieceBox.max.y) * 0.5
      }
      if (pieceBox.min.z < minZ) minZ = pieceBox.min.z
      const sideSign = isPositive[i] ? 1 : -1
      const isPegSide = sideSign === -conn.pegDir

      const targetGeom = isPegSide
        ? effectivePegAdd ?? conn.cutFromPegSide
        : conn.cutFromSocketSide
      const targetBox = isPegSide ? (effectivePegAdd ? pegAddBox : pegCutBox) : sockBox
      if (!targetGeom || !targetBox || !pieceBox.intersectsBox(targetBox)) continue

      const local = targetGeom.clone()
      local.translate(-piece.localOffsetMm.x, -piece.localOffsetMm.y, -piece.localOffsetMm.z)
      try {
        const updated =
          isPegSide && effectivePegAdd
            ? await unionFn(piece.geometry, local)
            : await subtractFn(piece.geometry, local)
        recenterCutPiece(piece, updated)
      } finally {
        local.dispose()
      }
    }
  } finally {
    clippedPegAdd?.dispose()
  }

  if (conn.separatePart && pieces.length >= 2) {
    const radius = Math.max(1, conn.effectiveSizeMm * 0.5)
    const totalHeight = Math.max(1, conn.effectiveHeightMm * 2)
    const dowel = buildChamferedDowelGeometry(radius, totalHeight)
    pieces.push({
      geometry: dowel,
      localOffsetMm: new THREE.Vector3(
        Number.isFinite(maxX) ? maxX + radius + 8 : 0,
        minY,
        Number.isFinite(minZ) ? minZ : 0
      ),
      suffix: " Dowel",
      unscaledPart: true,
    })
  }
}
