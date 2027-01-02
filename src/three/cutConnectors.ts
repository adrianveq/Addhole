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
  resampleClosedLoop3D,
  signedMeshVolume,
  type CutFrame,
} from "./organicCutOps"
import { getLineControlPairs, sampleLineBladeStrip } from "./lineCutOps"
import {
  canonicalizeCutNormal,
  classifyCutPiecesByNormal,
} from "./cutClassification"

export const FIXED_KEY_TAPER_DEG = 22
export const DEFAULT_MAGNET_DEPTH_MM = 2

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
    ? roundHalfMm(minDist * 0.78, 3, 40)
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
  return roundHalfMm(Math.min(f0.distanceTo(f1), f0.distanceTo(b0)) * 0.36, 3, 40)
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

function buildLoftedPrism(
  sections: Array<{ z: number; poly: Array<{ x: number; y: number }> }>,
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
    const { z, poly } = sections[s]
    for (let i = 0; i < pCount; i++) write(s * pCount + i, poly[i].x, poly[i].y, z)
  }
  write(botC, 0, 0, sections[0].z)
  write(topC, 0, 0, sections[sCount - 1].z)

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

function buildConnector(
  frame: CutFrame,
  config: CutConnectorConfig,
  autoSize: number,
  autoHeight: number
) {
  const effectiveSizeMm = config.sizeMm > 0 ? config.sizeMm : autoSize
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
        return { previewGeometries, toleranceGeometries, frame, pegDir }
      },
    }
  }

  // Tapered square key (embed generously so corners seat cleanly on curved cut planes)
  const halfTop = Math.max(
    0.6,
    halfBase - height * Math.tan(THREE.MathUtils.degToRad(FIXED_KEY_TAPER_DEG))
  )
  const embedMm = THREE.MathUtils.clamp(Math.min(height * 0.4, 2.0), 0.8, 2.0)
  const previewEmbedMm = Math.min(embedMm, 1.2)
  const pegBase = squareProfile(halfBase)
  const pegTop = squareProfile(halfTop)
  const sockBase = squareProfile(halfBase + tol)
  const sockTop = squareProfile(halfTop + tol)

  // CSG-only gentle corner & top chamfer so the printed key slides smoothly into the socket
  const cornerCh = THREE.MathUtils.clamp(effectiveSizeMm * 0.04, 0.15, 0.45)
  const topCh = Math.min(cornerCh * 0.7, height * 0.12, Math.max(0.1, halfTop * 0.2))
  const pegChBase = chamferedSquareProfile(halfBase, cornerCh)
  const pegChTopShoulder = chamferedSquareProfile(Math.max(0.5, halfTop), cornerCh)
  const pegChTop = chamferedSquareProfile(Math.max(0.35, halfTop - topCh), cornerCh)
  const sockChBase = chamferedSquareProfile(halfBase + tol, cornerCh)
  const sockChTopShoulder = chamferedSquareProfile(Math.max(0.5, halfTop) + tol, cornerCh)
  const sockChTop = chamferedSquareProfile(Math.max(0.35, halfTop - topCh) + tol, cornerCh)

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
          { z: -embedMm, poly: pegChBase },
          { z: 0, poly: pegChBase },
          { z: height - topCh, poly: pegChTopShoulder },
          { z: height, poly: pegChTop },
        ],
        frame,
        pegDir
      ),
      cutFromPegSide: null,
      cutFromSocketSide: buildLoftedPrism(
        [
          { z: -embedMm, poly: sockChBase },
          { z: 0, poly: sockChBase },
          { z: height - topCh, poly: sockChTopShoulder },
          { z: height + tol, poly: sockChTop },
        ],
        frame,
        pegDir
      ),
      separatePart: null,
      previewGeometry: buildLoftedPrism(
        [{ z: 0, poly: pegBase }, { z: height, poly: pegTop }],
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
          pegDir === 1
            ? [{ z: -previewEmbedMm, poly: pegBase }, { z: 0, poly: pegBase }, { z: height, poly: pegTop }]
            : [{ z: 0, poly: pegBase }, { z: height, poly: pegTop }],
          frame,
          pegDir
        ),
      ],
      toleranceGeometries:
        showTol && tol > 0.01
          ? [buildLoftedPrism([{ z: 0, poly: sockBase }, { z: height + tol, poly: sockTop }], frame, pegDir)]
          : [],
      frame,
      pegDir,
    }),
  }
}

export function buildCutConnectorPreview(
  points: OrganicCutPoint[],
  config: CutConnectorConfig,
  showTolerance = false
): CutConnectorPreview | null {
  if (config.type === "none" || points.length < 3) return null
  return buildConnector(
    canonicalizeFrame(computeBestFitFrame(points)),
    config,
    computeAutoConnectorSizeMm(points),
    computeAutoConnectorHeightMm(points)
  ).makePreview(showTolerance)
}

export function buildLineCutConnectorPreview(
  state: LineCutState,
  config: CutConnectorConfig,
  showTolerance = false
): CutConnectorPreview | null {
  if (config.type === "none") return null
  const frame = computeLineCutFrame(state)
  if (!frame) return null
  return buildConnector(
    frame,
    config,
    computeAutoLineConnectorSizeMm(state),
    computeAutoLineConnectorHeightMm(state)
  ).makePreview(showTolerance)
}

export function buildCutConnectorGeometries(
  points: OrganicCutPoint[],
  config: CutConnectorConfig
): CutConnectorGeometries | null {
  if (config.type === "none" || points.length < 3) return null
  return buildConnector(
    canonicalizeFrame(computeBestFitFrame(points)),
    config,
    computeAutoConnectorSizeMm(points),
    computeAutoConnectorHeightMm(points)
  ).makeCsg()
}

export function buildLineCutConnectorGeometries(
  state: LineCutState,
  config: CutConnectorConfig
): CutConnectorGeometries | null {
  if (config.type === "none") return null
  const frame = computeLineCutFrame(state)
  if (!frame) return null
  return buildConnector(
    frame,
    config,
    computeAutoLineConnectorSizeMm(state),
    computeAutoLineConnectorHeightMm(state)
  ).makeCsg()
}

export function disposeCutConnectorGeometries(conn: CutConnectorGeometries): void {
  conn.addToPegSide?.dispose()
  conn.cutFromPegSide?.dispose()
  conn.cutFromSocketSide?.dispose()
  conn.separatePart?.dispose()
  conn.previewGeometry.dispose()
}

function recenterPieceGeometry(piece: LocalCutPiece, updated: THREE.BufferGeometry): void {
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
  ) => Promise<THREE.BufferGeometry>
): Promise<void> {
  const pegAddBox = conn.addToPegSide
    ? (conn.addToPegSide.computeBoundingBox(), conn.addToPegSide.boundingBox?.clone().expandByScalar(1) ?? null)
    : null
  const pegCutBox = conn.cutFromPegSide
    ? (conn.cutFromPegSide.computeBoundingBox(), conn.cutFromPegSide.boundingBox?.clone().expandByScalar(1) ?? null)
    : null
  const sockBox = conn.cutFromSocketSide
    ? (conn.cutFromSocketSide.computeBoundingBox(), conn.cutFromSocketSide.boundingBox?.clone().expandByScalar(1) ?? null)
    : null

  const { isPositive } = classifyCutPiecesByNormal(
    pieces.map((p) => p.geometry),
    conn.frame.origin,
    conn.frame.normal,
    false,
    pieces.map((p) => p.localOffsetMm)
  )
  const pieceBox = new THREE.Box3()
  let maxX = -Infinity
  let minY = 0
  let minZ = 0

  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]
    piece.geometry.computeBoundingBox()
    if (!piece.geometry.boundingBox || piece.geometry.boundingBox.isEmpty()) continue
    pieceBox.copy(piece.geometry.boundingBox).translate(piece.localOffsetMm)
    if (pieceBox.max.x > maxX) {
      maxX = pieceBox.max.x
      minY = (pieceBox.min.y + pieceBox.max.y) * 0.5
      minZ = pieceBox.min.z
    }
    const sideSign = isPositive[i] ? 1 : -1
    const isPegSide = sideSign === -conn.pegDir

    const targetGeom = isPegSide
      ? conn.addToPegSide ?? conn.cutFromPegSide
      : conn.cutFromSocketSide
    const targetBox = isPegSide ? (conn.addToPegSide ? pegAddBox : pegCutBox) : sockBox
    if (!targetGeom || !targetBox || !pieceBox.intersectsBox(targetBox)) continue

    const local = targetGeom.clone()
    local.translate(-piece.localOffsetMm.x, -piece.localOffsetMm.y, -piece.localOffsetMm.z)
    try {
      const updated =
        isPegSide && conn.addToPegSide
          ? await unionFn(piece.geometry, local)
          : await subtractFn(piece.geometry, local)
      recenterPieceGeometry(piece, updated)
    } finally {
      local.dispose()
    }
  }

  if (conn.separatePart) {
    const radius = Math.max(1, conn.effectiveSizeMm * 0.5)
    const totalHeight = Math.max(1, conn.effectiveHeightMm * 2)
    const upright = new THREE.CylinderGeometry(radius, radius, totalHeight, 24)
    upright.rotateX(Math.PI / 2)
    upright.translate(0, 0, totalHeight * 0.5)
    const creased = toCreasedNormals(upright, Math.PI / 6)
    upright.dispose()
    creased.computeBoundingBox()
    creased.computeBoundingSphere()
    pieces.push({
      geometry: creased,
      localOffsetMm: new THREE.Vector3(Number.isFinite(maxX) ? maxX + radius + 8 : 0, minY, minZ),
      suffix: " Dowel",
    })
  }
}
