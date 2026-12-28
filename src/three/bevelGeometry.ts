import * as THREE from "three"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type {
  BevelEdgeSign,
  BevelModifierEntry,
  BevelProfile,
  Scale3,
} from "../types/editor"
import { getManifoldApi } from "./geometryOps"
import { tryFastWatertightRepair } from "./meshWatertight"
import type {
  DeletableManifold,
  ManifoldApi,
  ManifoldInstance,
} from "./manifoldTypes"
import {
  BevelClipPlane,
  BevelEdgeChain,
  BevelEndWallProfile,
  BevelTopology,
  dedupeClipPlanes,
  extractBevelTopology,
  matchCollinearSegmentDistSq,
  normalsMatchSubsegment,
  resolveEdgeDescriptor,
  segmentAsChain,
} from "./bevelTopology"

const FILLET_MIN_SEGMENTS = 5
const FILLET_TARGET_STEP_MM = 1.4
// Keep step angle below BEVEL_MIN_DIHEDRAL_RAD (20°) so baked fillets stay smooth (no phantom sharp edges).
const FILLET_MAX_STEP_RAD = THREE.MathUtils.degToRad(18)
const MITER_LIMIT = 2.2

/**
 * Computes scale-adaptive fillet arc subdivisions for a chain so small and large
 * fillets share consistent strip spacing while capping triangle growth on dense curves.
 */
export function computeFilletSegments(
  chain: BevelEdgeChain,
  sizeMm: number,
  segCount: number,
  overrideSegments?: number
): number {
  if (overrideSegments !== undefined && Number.isFinite(overrideSegments)) {
    return Math.round(clampNum(overrideSegments, 2, 32))
  }
  let maxArcLen = 0
  let maxAlpha = 0
  const count = Math.min(segCount, chain.segNormalsL.length, chain.segNormalsR.length)
  for (let i = 0; i < count; i++) {
    const cosAlpha = clampNum(chain.segNormalsL[i].dot(chain.segNormalsR[i]), -0.98, 0.98)
    const alpha = Math.acos(cosAlpha)
    const halfTan = Math.max(0.18, Math.tan(alpha * 0.5))
    const arcLen = (sizeMm / halfTan) * alpha
    if (arcLen > maxArcLen) maxArcLen = arcLen
    if (alpha > maxAlpha) maxAlpha = alpha
  }
  const bySpacing = Math.ceil(maxArcLen / FILLET_TARGET_STEP_MM)
  const byAngle = Math.ceil(maxAlpha / FILLET_MAX_STEP_RAD)
  const maxSegs = segCount > 24 ? 12 : segCount > 12 ? 16 : 24
  return Math.round(clampNum(Math.max(FILLET_MIN_SEGMENTS, bySpacing, byAngle), 4, maxSegs))
}

export interface BevelClampingWarning {
  entryId: string
  requestedMm: number
  appliedMm: number
}

export interface BevelApplyResult {
  geometry: THREE.BufferGeometry
  warnings: BevelClampingWarning[]
  appliedChains: number
  skippedChains: number
}

export interface BevelPreviewResult {
  subtractRibbon: THREE.BufferGeometry
  unionRibbon: THREE.BufferGeometry
  subtractOutline: THREE.BufferGeometry
  unionOutline: THREE.BufferGeometry
  warnings: BevelClampingWarning[]
}

export interface BevelEntryPreviewItem {
  entryId: string
  ribbon: THREE.BufferGeometry
  outline: THREE.BufferGeometry
  removedWedge: THREE.BufferGeometry
}

export interface BevelPreviewByEntryResult {
  items: BevelEntryPreviewItem[]
  warnings: BevelClampingWarning[]
}

interface ResolvedSweepChain {
  entryId: string
  profile: BevelProfile
  sizeMm: number
  chain: BevelEdgeChain
}

function safeScaleAxis(v: number): number {
  return Math.abs(v) > 1e-6 ? v : 1
}

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

/**
 * Computes the 2D cross-section offsets (relative to edge point P) for a single
 * segment with unit direction `d` and outward face normals `nL`, `nR`.
 *
 * Returns:
 * - `offsets`: full closed cross-section offsets for CSG solid (last vertex is apex/back).
 * - `ribbonOffsets`: visible bevel strip offsets from face L to face R (for 60 FPS preview).
 */
function computeSegmentProfileOffsets(
  d: THREE.Vector3,
  nL: THREE.Vector3,
  nR: THREE.Vector3,
  sizeMm: number,
  sign: BevelEdgeSign,
  profile: BevelProfile,
  filletSegments: number
): {
  offsets: THREE.Vector3[]
  ribbonOffsets: THREE.Vector3[]
  bevelNormal: THREE.Vector3
} {
  const uL = new THREE.Vector3().crossVectors(nL, d)
  if (uL.lengthSq() > 1e-10) uL.normalize()
  const uR = new THREE.Vector3().crossVectors(d, nR)
  if (uR.lengthSq() > 1e-10) uR.normalize()

  const cosAlpha = clampNum(nL.dot(nR), -0.98, 0.98)
  const alpha = Math.acos(cosAlpha)
  const halfCos = Math.max(0.22, Math.cos(alpha * 0.5))
  const bisector = nL.clone().add(nR)
  if (bisector.lengthSq() > 1e-10) bisector.normalize()
  else bisector.copy(nL)

  const qL = uL.clone().multiplyScalar(sizeMm)
  const qR = uR.clone().multiplyScalar(sizeMm)

  const eps =
    sign === "convex"
      ? clampNum(sizeMm * 0.03, 0.03, 0.12)
      : clampNum(sizeMm * 0.02, 0.02, 0.06)

  const apexDist = clampNum((2.2 * eps) / halfCos, 2 * eps, 4.5 * eps)
  const apex =
    sign === "convex"
      ? bisector.clone().multiplyScalar(apexDist)
      : bisector.clone().multiplyScalar(-apexDist)

  if (profile === "chamfer") {
    const chord = qR.clone().sub(qL)
    const chordLen = chord.length()
    const cDir = chordLen > 1e-8 ? chord.multiplyScalar(1 / chordLen) : uR.clone()
    const eL = qL.clone().addScaledVector(cDir, -eps)
    const eR = qR.clone().addScaledVector(cDir, eps)
    return {
      offsets: [eL, eR, apex],
      ribbonOffsets: [qL, qR],
      bevelNormal: bisector,
    }
  }

  // Fillet profile: circular arc tangent to both faces at distance `sizeMm` from edge
  const halfTan = Math.max(0.18, Math.tan(alpha * 0.5))
  const radius = sizeMm / halfTan
  const arcCenter =
    sign === "convex"
      ? qL.clone().addScaledVector(nL, -radius)
      : qL.clone().addScaledVector(nL, radius)

  const sinAlpha = Math.max(1e-5, Math.sin(alpha))
  const arcPoints: THREE.Vector3[] = []
  for (let j = 0; j <= filletSegments; j++) {
    const t = j / filletSegments
    const wL = Math.sin((1 - t) * alpha) / sinAlpha
    const wR = Math.sin(t * alpha) / sinAlpha
    const nInterp = new THREE.Vector3(
      nL.x * wL + nR.x * wR,
      nL.y * wL + nR.y * wR,
      nL.z * wL + nR.z * wR
    ).normalize()
    const pt =
      sign === "convex"
        ? arcCenter.clone().addScaledVector(nInterp, radius)
        : arcCenter.clone().addScaledVector(nInterp, -radius)
    arcPoints.push(pt)
  }

  const eL =
    sign === "convex"
      ? qL.clone().addScaledVector(nL, eps)
      : qL.clone().addScaledVector(nL, -eps)
  const eR =
    sign === "convex"
      ? qR.clone().addScaledVector(nR, eps)
      : qR.clone().addScaledVector(nR, -eps)

  // Star-shaped polygon with apex as the final vertex (for clean fan end-caps)
  const offsets: THREE.Vector3[] = [eL, ...arcPoints, eR, apex]
  return {
    offsets,
    ribbonOffsets: arcPoints,
    bevelNormal: bisector,
  }
}

/**
 * Computes exact 3D miter point where swept profile line along segment A
 * intersects swept profile line along segment B at shared vertex V.
 */
function intersectProfileLines(
  v: THREE.Vector3,
  offA: THREE.Vector3,
  dirA: THREE.Vector3,
  offB: THREE.Vector3,
  dirB: THREE.Vector3
): THREE.Vector3 {
  const b = dirA.dot(dirB)
  const denom = 1 - b * b
  const maxOff = Math.max(offA.length(), offB.length(), 1e-4)

  if (denom < 1e-5) {
    return v.clone().addScaledVector(offA, 0.5).addScaledVector(offB, 0.5)
  }

  const wx = offA.x - offB.x
  const wy = offA.y - offB.y
  const wz = offA.z - offB.z
  const d = dirA.x * wx + dirA.y * wy + dirA.z * wz
  const e = dirB.x * wx + dirB.y * wy + dirB.z * wz
  const t = (b * e - d) / denom
  const u = (e - b * d) / denom

  const ox = 0.5 * (offA.x + t * dirA.x + offB.x + u * dirB.x)
  const oy = 0.5 * (offA.y + t * dirA.y + offB.y + u * dirB.y)
  const oz = 0.5 * (offA.z + t * dirA.z + offB.z + u * dirB.z)
  const oLen = Math.hypot(ox, oy, oz)
  const maxAllowed = maxOff * MITER_LIMIT
  if (oLen > maxAllowed && oLen > 1e-8) {
    const s = maxAllowed / oLen
    return new THREE.Vector3(v.x + ox * s, v.y + oy * s, v.z + oz * s)
  }
  return new THREE.Vector3(v.x + ox, v.y + oy, v.z + oz)
}

function intersectTwoLines3D(
  pA: THREE.Vector3,
  dirA: THREE.Vector3,
  pB: THREE.Vector3,
  dirB: THREE.Vector3,
  fallbackRef: THREE.Vector3,
  maxOffsetLen: number
): THREE.Vector3 {
  const b = dirA.dot(dirB)
  const denom = 1 - b * b
  if (denom < 1e-5) {
    return pA.clone().lerp(pB, 0.5)
  }
  const wx = pA.x - pB.x
  const wy = pA.y - pB.y
  const wz = pA.z - pB.z
  const d = dirA.x * wx + dirA.y * wy + dirA.z * wz
  const e = dirB.x * wx + dirB.y * wy + dirB.z * wz
  const t = (b * e - d) / denom
  const u = (e - b * d) / denom
  const mid = new THREE.Vector3(
    0.5 * (pA.x + t * dirA.x + pB.x + u * dirB.x),
    0.5 * (pA.y + t * dirA.y + pB.y + u * dirB.y),
    0.5 * (pA.z + t * dirA.z + pB.z + u * dirB.z)
  )
  const maxAllowed = Math.max(maxOffsetLen, 1e-4) * MITER_LIMIT * 2.0
  if (mid.distanceTo(fallbackRef) > maxAllowed) {
    return pA.clone().lerp(pB, 0.5)
  }
  return mid
}

/**
 * Collapses local inward fold-overs along tight convex corner arcs (e.g., when
 * a chamfer/fillet size exceeds the corner fillet radius) to the miter
 * intersection of the incoming and outgoing non-inverted segments.
 * Returns a boolean mask `[seg][track]` of intentionally collapsed segments, or
 * `null` if any track is globally inverted and cannot be collapsed.
 */
function collapseInwardFolds(
  rings: THREE.Vector3[][],
  segDirs: THREE.Vector3[],
  pts: THREE.Vector3[],
  segOffsets: THREE.Vector3[][],
  closed: boolean
): boolean[][] | null {
  const segCount = segDirs.length
  const ringCount = rings.length
  const trackLen = rings[0]?.length ?? 0
  const collapsed: boolean[][] = Array.from({ length: segCount }, () =>
    new Array<boolean>(trackLen).fill(false)
  )

  for (let k = 0; k < trackLen; k++) {
    const isInv = new Array<boolean>(segCount)
    let firstNonInv = -1
    let anyInv = false
    for (let i = 0; i < segCount; i++) {
      const rA = rings[i][k]
      const rB = rings[(i + 1) % ringCount][k]
      const dir = segDirs[i]
      const adv = (rB.x - rA.x) * dir.x + (rB.y - rA.y) * dir.y + (rB.z - rA.z) * dir.z
      isInv[i] = adv <= 1e-4
      if (isInv[i]) anyInv = true
      else if (firstNonInv === -1) firstNonInv = i
    }
    if (!anyInv) continue
    if (firstNonInv === -1) return null

    const runs: Array<{ start: number; len: number }> = []
    if (closed) {
      let step = 0
      while (step < segCount) {
        const idx = (firstNonInv + step) % segCount
        if (!isInv[idx]) {
          step++
          continue
        }
        const runStart = idx
        let runLen = 0
        while (step < segCount && isInv[(firstNonInv + step) % segCount]) {
          runLen++
          step++
        }
        runs.push({ start: runStart, len: runLen })
      }
    } else {
      let i = 0
      while (i < segCount) {
        if (!isInv[i]) {
          i++
          continue
        }
        const runStart = i
        while (i < segCount && isInv[i]) i++
        const runLen = i - runStart
        if (runStart === 0 || runStart + runLen >= segCount) {
          return null
        }
        runs.push({ start: runStart, len: runLen })
      }
    }

    for (const run of runs) {
      let curStart = run.start
      let curLen = run.len
      let miter: THREE.Vector3 | null = null

      // Expand the collapsed run outward if the miter intersection overtakes
      // the adjacent incoming/outgoing segment (common on multi-segment arcs).
      while (true) {
        if (!closed && (curStart <= 0 || curStart + curLen >= segCount)) {
          return null
        }
        if (closed && curLen >= segCount - 1) {
          return null
        }
        const inSeg = (curStart - 1 + segCount) % segCount
        const outSeg = (curStart + curLen) % segCount
        const endVertIdx = (curStart + curLen) % pts.length
        const pA = pts[curStart].clone().add(segOffsets[inSeg][k])
        const pB = pts[endVertIdx].clone().add(segOffsets[outSeg][k])
        const cand = intersectTwoLines3D(
          pA,
          segDirs[inSeg],
          pB,
          segDirs[outSeg],
          pts[curStart],
          Math.max(segOffsets[inSeg][k].length(), segOffsets[outSeg][k].length())
        )

        const inStart = rings[inSeg][k]
        const inAdv =
          (cand.x - inStart.x) * segDirs[inSeg].x +
          (cand.y - inStart.y) * segDirs[inSeg].y +
          (cand.z - inStart.z) * segDirs[inSeg].z
        const outEnd = rings[(outSeg + 1) % ringCount][k]
        const outAdv =
          (outEnd.x - cand.x) * segDirs[outSeg].x +
          (outEnd.y - cand.y) * segDirs[outSeg].y +
          (outEnd.z - cand.z) * segDirs[outSeg].z

        if (!Number.isFinite(inAdv) || !Number.isFinite(outAdv)) {
          return null
        }
        if (inAdv > 1e-4 && outAdv > 1e-4) {
          miter = cand
          break
        }
        if (inAdv <= 1e-4) {
          curStart = (curStart - 1 + segCount) % segCount
          curLen++
        }
        if (outAdv <= 1e-4) {
          curLen++
        }
      }

      if (!miter) return null

      for (let j = 0; j <= curLen; j++) {
        rings[(curStart + j) % ringCount][k].copy(miter)
      }
      for (let j = 0; j < curLen; j++) {
        collapsed[(curStart + j) % segCount][k] = true
      }
    }
  }

  return collapsed
}

interface SweepRingsResult {
  rings: THREE.Vector3[][]
  ribbonRings: THREE.Vector3[][]
  ringNormals: THREE.Vector3[]
  inverted: boolean
}

function cloneWallProfile(p?: BevelEndWallProfile): BevelEndWallProfile | undefined {
  if (!p) return undefined
  return {
    origin: p.origin.clone(),
    outDir: p.outDir.clone(),
    downDir: p.downDir.clone(),
    extrudeDir: p.extrudeDir.clone(),
    points2D: p.points2D.map(([x, y]) => [x, y]),
  }
}

/**
 * Builds an extruded watertight guard solid behind a curved/sloped end wall
 * so `Manifold.difference(cutter, guard)` trims the bevel cutter flush against
 * the exact wall profile while keeping a clean full-depth corner on the continuing face.
 */
function buildEndWallGuardManifold(
  manifoldApi: ManifoldApi,
  profile: BevelEndWallProfile,
  sizeMm: number
): ManifoldInstance | null {
  const { Manifold, Mesh } = manifoldApi
  const maxY = sizeMm + 2.0
  const kept: Array<[number, number]> = []
  for (const pt of profile.points2D) {
    kept.push(pt)
    if (pt[1] >= maxY && kept.length >= 2) break
  }
  if (kept.length < 2) return null

  const yTop = -4.0
  const lastPt = kept[kept.length - 1]
  const yBot = Math.max(sizeMm + 6.0, lastPt[1] + 4.0)
  let maxX2 = 0
  for (const [x2] of kept) {
    if (x2 > maxX2) maxX2 = x2
  }
  const xBack = maxX2 + sizeMm + 8.0

  const rawPts: Array<[number, number]> = [
    [0, yTop],
    ...kept,
    [lastPt[0], yBot],
    [xBack, yBot],
    [xBack, yTop],
  ]
  const pts2D: Array<[number, number]> = []
  for (const p of rawPts) {
    const prev = pts2D[pts2D.length - 1]
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-4) {
      pts2D.push(p)
    }
  }
  if (
    pts2D.length >= 2 &&
    Math.hypot(
      pts2D[0][0] - pts2D[pts2D.length - 1][0],
      pts2D[0][1] - pts2D[pts2D.length - 1][1]
    ) <= 1e-4
  ) {
    pts2D.pop()
  }
  const n = pts2D.length
  if (n < 3) return null

  const contour = pts2D.map(([x, y]) => new THREE.Vector2(x, y))
  const capTris = THREE.ShapeUtils.triangulateShape(contour, [])
  if (capTris.length === 0) return null

  const zLo = -(sizeMm * 2 + 8.0)
  const zHi = sizeMm * 2 + 8.0
  const { origin, outDir, downDir, extrudeDir } = profile
  const vertProperties = new Float32Array(n * 2 * 3)
  for (let i = 0; i < n; i++) {
    const [x2, y2] = pts2D[i]
    const bx = origin.x + outDir.x * x2 + downDir.x * y2
    const by = origin.y + outDir.y * x2 + downDir.y * y2
    const bz = origin.z + outDir.z * x2 + downDir.z * y2
    const loOff = i * 3
    vertProperties[loOff] = bx + extrudeDir.x * zLo
    vertProperties[loOff + 1] = by + extrudeDir.y * zLo
    vertProperties[loOff + 2] = bz + extrudeDir.z * zLo
    const hiOff = (i + n) * 3
    vertProperties[hiOff] = bx + extrudeDir.x * zHi
    vertProperties[hiOff + 1] = by + extrudeDir.y * zHi
    vertProperties[hiOff + 2] = bz + extrudeDir.z * zHi
  }

  const tris: number[] = []
  for (const [a, b, c] of capTris) {
    tris.push(a, b, c)
    tris.push(a + n, c + n, b + n)
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n
    tris.push(i, next, next + n)
    tris.push(i, next + n, i + n)
  }

  let signedSixVol = 0
  for (let i = 0; i < tris.length; i += 3) {
    const ia = tris[i] * 3
    const ib = tris[i + 1] * 3
    const ic = tris[i + 2] * 3
    const ax = vertProperties[ia], ay = vertProperties[ia + 1], az = vertProperties[ia + 2]
    const bx = vertProperties[ib], by = vertProperties[ib + 1], bz = vertProperties[ib + 2]
    const cx = vertProperties[ic], cy = vertProperties[ic + 1], cz = vertProperties[ic + 2]
    signedSixVol +=
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx)
  }
  if (Math.abs(signedSixVol) < 1e-6) return null
  const triVerts = Uint32Array.from(tris)
  if (signedSixVol < 0) {
    for (let i = 0; i < triVerts.length; i += 3) {
      const tmp = triVerts[i + 1]
      triVerts[i + 1] = triVerts[i + 2]
      triVerts[i + 2] = tmp
    }
  }

  try {
    const mesh = new Mesh({ numProp: 3, vertProperties, triVerts })
    const m = new Manifold(mesh)
    if (m.status() === "NoError" && m.volume() > 1e-6) return m
    m.delete()
    mesh.merge()
    const m2 = new Manifold(mesh)
    if (m2.status() === "NoError" && m2.volume() > 1e-6) return m2
    m2.delete()
  } catch {
    return null
  }
  return null
}

function computeEndpointOverhang(
  chain: BevelEdgeChain,
  sizeMm: number,
  end: "start" | "end",
  includeEndOverhang: boolean,
  hasPartnerAtEnd = false
): number {
  if (!includeEndOverhang) return 0
  if (chain.sign !== "convex") {
    const endType = end === "start" ? chain.startEndType : chain.endEndType
    const slopeRatio =
      end === "start" ? (chain.startSlopeRatio ?? 0) : (chain.endSlopeRatio ?? 0)
    if (endType === "free") {
      const clipPlanes =
        end === "start" ? chain.startClipPlanes : chain.endClipPlanes
      if (slopeRatio > 0 && clipPlanes && clipPlanes.length > 0) {
        return Math.min(sizeMm * slopeRatio + 0.15, sizeMm * 3.0 + 0.15)
      }
      return 0
    }
    const base = clampNum(sizeMm * 0.02, 0.02, 0.06)
    if (slopeRatio <= 0) return base
    return Math.max(
      base,
      Math.min(sizeMm * slopeRatio + 0.15, Math.max(base, sizeMm * 3.0 + 0.15))
    )
  }
  const endType = end === "start" ? chain.startEndType : chain.endEndType
  if (endType !== "free") {
    if (!hasPartnerAtEnd) {
      const wallProfile = end === "start" ? chain.startWallProfile : chain.endWallProfile
      if (wallProfile) {
        let maxRecede = 0
        for (const [x2, y2] of wallProfile.points2D) {
          if (y2 <= sizeMm + 1.5 && x2 > maxRecede) maxRecede = x2
        }
        return maxRecede + 0.25
      }
    }
    return 0
  }
  const slopeRatio =
    end === "start" ? (chain.startSlopeRatio ?? 0) : (chain.endSlopeRatio ?? 0)
  if (slopeRatio > 0) {
    return Math.min(sizeMm * slopeRatio + 0.25, sizeMm * 3.0 + 0.25)
  }
  if (hasPartnerAtEnd) {
    return clampNum(sizeMm * 0.55, 0.12, 8.0)
  }
  // Lone perpendicular free endpoint: minimal coplanar clearance only (zero overshoot).
  return clampNum(sizeMm * 0.03, 0.04, 0.12)
}

function clipPolylineToHalfSpace(
  pts: THREE.Vector3[],
  normal: THREE.Vector3,
  originOffset: number
): THREE.Vector3[] {
  if (pts.length < 2) return pts
  const dists = pts.map((p) => p.dot(normal) - originOffset)
  let anyOut = false
  let anyIn = false
  for (const d of dists) {
    if (d > 1e-5) anyOut = true
    else anyIn = true
  }
  if (!anyOut) return pts
  if (!anyIn) return []
  const out: THREE.Vector3[] = []
  for (let i = 0; i < pts.length; i++) {
    const dCur = dists[i]
    const pCur = pts[i]
    if (dCur <= 1e-5) {
      out.push(pCur)
    }
    if (i + 1 < pts.length) {
      const dNext = dists[i + 1]
      const pNext = pts[i + 1]
      const curIn = dCur <= 1e-5
      const nextIn = dNext <= 1e-5
      if (curIn !== nextIn) {
        const denom = dCur - dNext
        const t = Math.abs(denom) > 1e-12 ? clampNum(dCur / denom, 0, 1) : 0.5
        out.push(pCur.clone().lerp(pNext, t))
      }
    }
  }
  return out
}

function clipRibbonRingsToPlanes(
  ribbonRings: THREE.Vector3[][],
  planes?: Array<{ normal: THREE.Vector3; originOffset: number }>
): THREE.Vector3[][] {
  if (!planes || planes.length === 0 || ribbonRings.length === 0) return ribbonRings
  const clipped: THREE.Vector3[][] = []
  // Check if any ring actually exceeds a plane
  let needsClip = false
  for (const ring of ribbonRings) {
    for (const p of ring) {
      for (const pl of planes) {
        if (p.dot(pl.normal) > pl.originOffset + 1e-4) {
          needsClip = true
          break
        }
      }
      if (needsClip) break
    }
    if (needsClip) break
  }
  if (!needsClip) return ribbonRings

  for (const ring of ribbonRings) {
    let cur = ring
    for (const pl of planes) {
      cur = clipPolylineToHalfSpace(cur, pl.normal, pl.originOffset)
      if (cur.length < 2) break
    }
    clipped.push(cur)
  }
  // Resample all rings to a uniform vertex count so quad bridging stays valid
  const targetLen = ribbonRings[0].length
  if (targetLen < 2) return ribbonRings
  return clipped.map((ring) => {
    if (ring.length === targetLen) return ring
    if (ring.length < 2) return []
    const resampled: THREE.Vector3[] = []
    const cum: number[] = [0]
    for (let i = 1; i < ring.length; i++) {
      cum.push(cum[i - 1] + ring[i].distanceTo(ring[i - 1]))
    }
    const total = cum[cum.length - 1]
    if (total <= 1e-8) return []
    for (let j = 0; j < targetLen; j++) {
      const targetD = (j / (targetLen - 1)) * total
      let idx = 0
      while (idx + 1 < cum.length - 1 && cum[idx + 1] < targetD) idx++
      const segLen = Math.max(1e-10, cum[idx + 1] - cum[idx])
      const t = clampNum((targetD - cum[idx]) / segLen, 0, 1)
      resampled.push(ring[idx].clone().lerp(ring[idx + 1], t))
    }
    return resampled
  })
}

function getValidRibbonBounds(ribbonRings: THREE.Vector3[][]): {
  ribLen: number
  firstValid: number
  lastValid: number
} {
  let ribLen = 0
  let firstValid = -1
  let lastValid = -1
  for (let i = 0; i < ribbonRings.length; i++) {
    const r = ribbonRings[i]
    if (r && r.length >= 2) {
      if (firstValid === -1) {
        firstValid = i
        ribLen = r.length
      }
      lastValid = i
    }
  }
  return { ribLen, firstValid, lastValid }
}

function cloneClipPlanes(planes?: BevelClipPlane[]): BevelClipPlane[] | undefined {
  if (!planes || planes.length === 0) return undefined
  return planes.map((pl) => ({
    normal: pl.normal.clone(),
    originOffset: pl.originOffset,
  }))
}

function mergeLateralClipPlanes(
  planesA: BevelClipPlane[] | undefined,
  ptsA: THREE.Vector3[],
  planesB: BevelClipPlane[] | undefined,
  ptsB: THREE.Vector3[]
): BevelClipPlane[] | undefined {
  const kept: BevelClipPlane[] = []
  const doesntSlice = (pl: BevelClipPlane, pts: THREE.Vector3[]) => {
    for (const p of pts) {
      if (p.dot(pl.normal) > pl.originOffset + 1e-2) return false
    }
    return true
  }
  if (planesA) {
    for (const pa of planesA) {
      if (doesntSlice(pa, ptsB)) kept.push(pa)
    }
  }
  if (planesB) {
    for (const pb of planesB) {
      if (doesntSlice(pb, ptsA)) kept.push(pb)
    }
  }
  const deduped = dedupeClipPlanes(kept)
  return deduped.length > 0 ? deduped : undefined
}

function syncConcaveClipPlanesField(chain: BevelEdgeChain): void {
  if (chain.sign !== "concave") {
    chain.concaveClipPlanes = undefined
    return
  }
  const all = dedupeClipPlanes([
    ...(chain.lateralClipPlanes ?? []),
    ...(chain.closed ? [] : chain.startClipPlanes ?? []),
    ...(chain.closed ? [] : chain.endClipPlanes ?? []),
  ])
  chain.concaveClipPlanes = all.length > 0 ? all : undefined
}

function buildOpenEndpointMap(
  items: ResolvedSweepChain[]
): Map<number, ResolvedSweepChain[]> {
  const map = new Map<number, ResolvedSweepChain[]>()
  for (const item of items) {
    if (item.chain.closed || item.chain.vertexIds.length < 2) continue
    const vStart = item.chain.vertexIds[0]
    const vEnd = item.chain.vertexIds[item.chain.vertexIds.length - 1]
    const a = map.get(vStart)
    if (a) a.push(item)
    else map.set(vStart, [item])
    if (vEnd !== vStart) {
      const b = map.get(vEnd)
      if (b) b.push(item)
      else map.set(vEnd, [item])
    }
  }
  return map
}

function hasPartnerChainAtVertex(
  item: ResolvedSweepChain,
  vertId: number,
  vertActiveChains: Map<number, ResolvedSweepChain[]>
): boolean {
  const list = vertActiveChains.get(vertId)
  if (!list || list.length < 2) return false
  return list.some((other) => other !== item)
}

function collectActiveClipPlanesForChain(
  item: ResolvedSweepChain
): BevelClipPlane[] {
  const ch = item.chain
  if (ch.sign === "concave") {
    return dedupeClipPlanes([
      ...(ch.lateralClipPlanes ?? []),
      ...(ch.closed ? [] : ch.startClipPlanes ?? []),
      ...(ch.closed ? [] : ch.endClipPlanes ?? []),
    ])
  }
  return dedupeClipPlanes(ch.lateralClipPlanes ?? [])
}

function buildRingsForChain(
  chain: BevelEdgeChain,
  sizeMm: number,
  profile: BevelProfile,
  includeEndOverhang: boolean,
  startHasPartner = false,
  endHasPartner = false
): SweepRingsResult {
  const pts = chain.points
  const segCount = chain.closed ? pts.length : pts.length - 1
  const segDirs: THREE.Vector3[] = []
  const segProfiles: Array<ReturnType<typeof computeSegmentProfileOffsets>> = []
  const filletSegments =
    profile === "fillet"
      ? computeFilletSegments(chain, sizeMm, segCount)
      : FILLET_MIN_SEGMENTS

  for (let i = 0; i < segCount; i++) {
    const p0 = pts[i]
    const p1 = pts[(i + 1) % pts.length]
    const d = p1.clone().sub(p0)
    const len = d.length()
    if (len > 1e-8) d.multiplyScalar(1 / len)
    else d.set(1, 0, 0)
    segDirs.push(d)
    segProfiles.push(
      computeSegmentProfileOffsets(
        d,
        chain.segNormalsL[i],
        chain.segNormalsR[i],
        sizeMm,
        chain.sign,
        profile,
        filletSegments
      )
    )
  }

  const rings: THREE.Vector3[][] = []
  const ribbonRings: THREE.Vector3[][] = []
  const ringNormals: THREE.Vector3[] = []
  const profLen = segProfiles[0].offsets.length
  const ribLen = segProfiles[0].ribbonOffsets.length

  const startOverhang = computeEndpointOverhang(
    chain,
    sizeMm,
    "start",
    includeEndOverhang,
    startHasPartner
  )
  const endOverhang = computeEndpointOverhang(
    chain,
    sizeMm,
    "end",
    includeEndOverhang,
    endHasPartner
  )

  if (chain.closed) {
    for (let i = 0; i < segCount; i++) {
      const prevIdx = (i - 1 + segCount) % segCount
      const p = pts[i]
      const prevProf = segProfiles[prevIdx]
      const curProf = segProfiles[i]
      const ring: THREE.Vector3[] = []
      for (let k = 0; k < profLen; k++) {
        ring.push(
          intersectProfileLines(
            p,
            prevProf.offsets[k],
            segDirs[prevIdx],
            curProf.offsets[k],
            segDirs[i]
          )
        )
      }
      const rib: THREE.Vector3[] = []
      for (let k = 0; k < ribLen; k++) {
        rib.push(
          intersectProfileLines(
            p,
            prevProf.ribbonOffsets[k],
            segDirs[prevIdx],
            curProf.ribbonOffsets[k],
            segDirs[i]
          )
        )
      }
      rings.push(ring)
      ribbonRings.push(rib)
      ringNormals.push(
        prevProf.bevelNormal.clone().add(curProf.bevelNormal).normalize()
      )
    }
  } else {
    // Open chain: pts.length = segCount + 1
    for (let i = 0; i <= segCount; i++) {
      const p = pts[i]
      if (i === 0) {
        const curProf = segProfiles[0]
        const base = p.clone().addScaledVector(segDirs[0], -startOverhang)
        rings.push(curProf.offsets.map((o) => base.clone().add(o)))
        ribbonRings.push(curProf.ribbonOffsets.map((o) => p.clone().add(o)))
        ringNormals.push(curProf.bevelNormal.clone())
      } else if (i === segCount) {
        const prevProf = segProfiles[segCount - 1]
        const base = p.clone().addScaledVector(segDirs[segCount - 1], endOverhang)
        rings.push(prevProf.offsets.map((o) => base.clone().add(o)))
        ribbonRings.push(prevProf.ribbonOffsets.map((o) => p.clone().add(o)))
        ringNormals.push(prevProf.bevelNormal.clone())
      } else {
        const prevProf = segProfiles[i - 1]
        const curProf = segProfiles[i]
        const ring: THREE.Vector3[] = []
        for (let k = 0; k < profLen; k++) {
          ring.push(
            intersectProfileLines(
              p,
              prevProf.offsets[k],
              segDirs[i - 1],
              curProf.offsets[k],
              segDirs[i]
            )
          )
        }
        const rib: THREE.Vector3[] = []
        for (let k = 0; k < ribLen; k++) {
          rib.push(
            intersectProfileLines(
              p,
              prevProf.ribbonOffsets[k],
              segDirs[i - 1],
              curProf.ribbonOffsets[k],
              segDirs[i]
            )
          )
        }
        rings.push(ring)
        ribbonRings.push(rib)
        ringNormals.push(
          prevProf.bevelNormal.clone().add(curProf.bevelNormal).normalize()
        )
      }
    }
  }

  let collapsedMask: boolean[][] | null = null
  if (chain.sign === "convex" && segCount >= 3) {
    collapsedMask = collapseInwardFolds(
      rings,
      segDirs,
      pts,
      segProfiles.map((sp) => sp.offsets),
      chain.closed
    )
    if (collapsedMask) {
      collapseInwardFolds(
        ribbonRings,
        segDirs,
        pts,
        segProfiles.map((sp) => sp.ribbonOffsets),
        chain.closed
      )
    }
  }

  // Ring-inversion self-intersection check: every swept edge must advance forward along segDir
  let inverted = false
  const ringCount = rings.length
  for (let i = 0; i < segCount; i++) {
    const rA = rings[i]
    const rB = rings[(i + 1) % ringCount]
    const dir = segDirs[i]
    for (let k = 0; k < profLen; k++) {
      if (collapsedMask?.[i][k]) continue
      const dx = rB[k].x - rA[k].x
      const dy = rB[k].y - rA[k].y
      const dz = rB[k].z - rA[k].z
      if (dx * dir.x + dy * dir.y + dz * dir.z <= 1e-4) {
        inverted = true
        break
      }
    }
    if (inverted) break
  }

  return { rings, ribbonRings, ringNormals, inverted }
}

/**
 * Computes safe non-inverting rings for a chain, clamping `sizeMm` via binary
 * search if tight curvature causes local ring fold-over.
 */
function buildSafeRingsForChain(
  chain: BevelEdgeChain,
  requestedSizeMm: number,
  profile: BevelProfile,
  includeEndOverhang: boolean,
  startHasPartner = false,
  endHasPartner = false
): { result: SweepRingsResult; appliedSizeMm: number; clamped: boolean } {
  const initialCap = Number.isFinite(chain.maxSafeSizeMm)
    ? Math.min(requestedSizeMm, chain.maxSafeSizeMm)
    : requestedSizeMm
  const trySize = Math.max(0.05, initialCap)
  const first = buildRingsForChain(
    chain,
    trySize,
    profile,
    includeEndOverhang,
    startHasPartner,
    endHasPartner
  )
  if (!first.inverted) {
    return {
      result: first,
      appliedSizeMm: trySize,
      clamped: trySize < requestedSizeMm - 1e-3,
    }
  }

  // Binary search for largest non-inverting size
  let lo = 0.05
  let hi = trySize
  let best: SweepRingsResult | null = null
  let bestSize = lo
  for (let iter = 0; iter < 8; iter++) {
    const mid = 0.5 * (lo + hi)
    const test = buildRingsForChain(
      chain,
      mid,
      profile,
      includeEndOverhang,
      startHasPartner,
      endHasPartner
    )
    if (!test.inverted) {
      best = test
      bestSize = mid
      lo = mid
    } else {
      hi = mid
    }
  }

  if (!best) {
    best = buildRingsForChain(
      chain,
      0.05,
      profile,
      includeEndOverhang,
      startHasPartner,
      endHasPartner
    )
    bestSize = 0.05
  }
  return {
    result: best,
    appliedSizeMm: Math.round(bestSize * 100) / 100,
    clamped: true,
  }
}

/**
 * Stitches adjacent open chains of the same sign, profile, and sizeMm that meet
 * at a 2-way vertex into mitered super-chains (e.g., 4 concave base edges of a
 * cube on a plate become one seamless closed mitered loop).
 */
function stitchMiteredChains(items: ResolvedSweepChain[]): ResolvedSweepChain[] {
  const result: ResolvedSweepChain[] = []
  // Partition by (entryId, sign, profile, sizeMm)
  const buckets = new Map<string, ResolvedSweepChain[]>()
  for (const item of items) {
    // Open convex chamfer segments with free endpoints intersect cleanly via Manifold CSG with endOverhang;
    // keep them separate unless at least one endpoint is a wall (e.g. square pocket corners that require mitering).
    if (
      item.chain.closed ||
      (item.chain.sign === "convex" &&
        item.profile === "chamfer" &&
        item.chain.startEndType === "free" &&
        item.chain.endEndType === "free")
    ) {
      result.push(item)
      continue
    }
    const key = `${item.entryId}|${item.chain.sign}|${item.profile}|${item.sizeMm.toFixed(4)}`
    let arr = buckets.get(key)
    if (!arr) {
      arr = []
      buckets.set(key, arr)
    }
    arr.push(item)
  }

  const orientChainFrom = (ch: BevelEdgeChain, startVert: number): BevelEdgeChain => {
    if (ch.vertexIds[0] === startVert) return ch
    const revVerts = [...ch.vertexIds].reverse()
    const revPts = [...ch.points].reverse().map((p) => p.clone())
    const revNL = [...ch.segNormalsR].reverse().map((n) => n.clone())
    const revNR = [...ch.segNormalsL].reverse().map((n) => n.clone())
    const revTriL = [...ch.segTriR].reverse()
    const revTriR = [...ch.segTriL].reverse()
    const revSegIds = [...ch.segmentIds].reverse()
    return {
      ...ch,
      vertexIds: revVerts,
      points: revPts,
      segNormalsL: revNL,
      segNormalsR: revNR,
      segTriL: revTriL,
      segTriR: revTriR,
      segmentIds: revSegIds,
      startEndType: ch.endEndType,
      endEndType: ch.startEndType,
      startSlopeRatio: ch.endSlopeRatio,
      endSlopeRatio: ch.startSlopeRatio,
      startWallProfile: cloneWallProfile(ch.endWallProfile),
      endWallProfile: cloneWallProfile(ch.startWallProfile),
      startClipPlanes: cloneClipPlanes(ch.endClipPlanes),
      endClipPlanes: cloneClipPlanes(ch.startClipPlanes),
      lateralClipPlanes: cloneClipPlanes(ch.lateralClipPlanes),
      concaveClipPlanes: cloneClipPlanes(ch.concaveClipPlanes),
    }
  }

  const canMiterJoin = (a: BevelEdgeChain, b: BevelEdgeChain): boolean => {
    // Check that tail of `a` and head of `b` share at least one nearly-coplanar face
    // so the 2D cross-section orientations (L vs R) match continuously without twisting.
    const aNL = a.segNormalsL[a.segNormalsL.length - 1]
    const aNR = a.segNormalsR[a.segNormalsR.length - 1]
    const bNL = b.segNormalsL[0]
    const bNR = b.segNormalsR[0]
    const cosL = aNL.dot(bNL)
    const cosR = aNR.dot(bNR)
    return Math.max(cosL, cosR) > 0.9
  }

  for (const group of buckets.values()) {
    if (group.length <= 1) {
      result.push(...group)
      continue
    }
    // Count endpoint vertex degrees within this group; only stitch degree-2 junctions
    const vertInc = new Map<number, number[]>()
    for (let i = 0; i < group.length; i++) {
      const ch = group[i].chain
      const v0 = ch.vertexIds[0]
      const v1 = ch.vertexIds[ch.vertexIds.length - 1]
      let a = vertInc.get(v0)
      if (!a) {
        a = []
        vertInc.set(v0, a)
      }
      a.push(i)
      let b = vertInc.get(v1)
      if (!b) {
        b = []
        vertInc.set(v1, b)
      }
      b.push(i)
    }

    const used = new Uint8Array(group.length)
    for (let i = 0; i < group.length; i++) {
      if (used[i]) continue
      used[i] = 1
      let merged: BevelEdgeChain = {
        ...group[i].chain,
        vertexIds: [...group[i].chain.vertexIds],
        points: group[i].chain.points.map((p) => p.clone()),
        segNormalsL: group[i].chain.segNormalsL.map((n) => n.clone()),
        segNormalsR: group[i].chain.segNormalsR.map((n) => n.clone()),
        segTriL: [...group[i].chain.segTriL],
        segTriR: [...group[i].chain.segTriR],
        segmentIds: [...group[i].chain.segmentIds],
        startClipPlanes: cloneClipPlanes(group[i].chain.startClipPlanes),
        endClipPlanes: cloneClipPlanes(group[i].chain.endClipPlanes),
        startWallProfile: cloneWallProfile(group[i].chain.startWallProfile),
        endWallProfile: cloneWallProfile(group[i].chain.endWallProfile),
        lateralClipPlanes: cloneClipPlanes(group[i].chain.lateralClipPlanes),
        concaveClipPlanes: cloneClipPlanes(group[i].chain.concaveClipPlanes),
      }

      // Extend forward
      while (true) {
        const tailV = merged.vertexIds[merged.vertexIds.length - 1]
        if (tailV === merged.vertexIds[0]) break
        const inc = vertInc.get(tailV)
        if (!inc || inc.length !== 2) break
        const nextIdx = inc.find((idx) => !used[idx])
        if (nextIdx === undefined) break
        const nextOriented = orientChainFrom(group[nextIdx].chain, tailV)
        if (!canMiterJoin(merged, nextOriented)) break
        used[nextIdx] = 1
        const prevPts = merged.points
        merged.lateralClipPlanes = mergeLateralClipPlanes(
          merged.lateralClipPlanes,
          prevPts,
          nextOriented.lateralClipPlanes,
          nextOriented.points
        )
        merged.vertexIds.push(...nextOriented.vertexIds.slice(1))
        merged.points.push(...nextOriented.points.slice(1))
        merged.segNormalsL.push(...nextOriented.segNormalsL)
        merged.segNormalsR.push(...nextOriented.segNormalsR)
        merged.segTriL.push(...nextOriented.segTriL)
        merged.segTriR.push(...nextOriented.segTriR)
        merged.segmentIds.push(...nextOriented.segmentIds)
        merged.totalLengthMm += nextOriented.totalLengthMm
        merged.minCurvatureRadiusMm = Math.min(
          merged.minCurvatureRadiusMm,
          nextOriented.minCurvatureRadiusMm
        )
        merged.maxSafeSizeMm = Math.min(
          merged.maxSafeSizeMm,
          nextOriented.maxSafeSizeMm
        )
        merged.endEndType = nextOriented.endEndType
        merged.endSlopeRatio = nextOriented.endSlopeRatio
        merged.endWallProfile = cloneWallProfile(nextOriented.endWallProfile)
        merged.endClipPlanes = cloneClipPlanes(nextOriented.endClipPlanes)
        syncConcaveClipPlanesField(merged)
      }

      // Extend backward if still open
      while (merged.vertexIds[merged.vertexIds.length - 1] !== merged.vertexIds[0]) {
        const headV = merged.vertexIds[0]
        const inc = vertInc.get(headV)
        if (!inc || inc.length !== 2) break
        const prevIdx = inc.find((idx) => !used[idx])
        if (prevIdx === undefined) break
        // Orient prev chain so it ENDS at headV
        const rawPrev = group[prevIdx].chain
        const prevStart =
          rawPrev.vertexIds[rawPrev.vertexIds.length - 1] === headV
            ? rawPrev.vertexIds[0]
            : rawPrev.vertexIds[rawPrev.vertexIds.length - 1]
        const prevOriented = orientChainFrom(rawPrev, prevStart)
        if (!canMiterJoin(prevOriented, merged)) break
        used[prevIdx] = 1
        const curPts = merged.points
        merged.lateralClipPlanes = mergeLateralClipPlanes(
          prevOriented.lateralClipPlanes,
          prevOriented.points,
          merged.lateralClipPlanes,
          curPts
        )
        merged.vertexIds = [
          ...prevOriented.vertexIds.slice(0, -1),
          ...merged.vertexIds,
        ]
        merged.points = [...prevOriented.points.slice(0, -1), ...merged.points]
        merged.segNormalsL = [...prevOriented.segNormalsL, ...merged.segNormalsL]
        merged.segNormalsR = [...prevOriented.segNormalsR, ...merged.segNormalsR]
        merged.segTriL = [...prevOriented.segTriL, ...merged.segTriL]
        merged.segTriR = [...prevOriented.segTriR, ...merged.segTriR]
        merged.segmentIds = [...prevOriented.segmentIds, ...merged.segmentIds]
        merged.totalLengthMm += prevOriented.totalLengthMm
        merged.minCurvatureRadiusMm = Math.min(
          merged.minCurvatureRadiusMm,
          prevOriented.minCurvatureRadiusMm
        )
        merged.maxSafeSizeMm = Math.min(
          merged.maxSafeSizeMm,
          prevOriented.maxSafeSizeMm
        )
        merged.startEndType = prevOriented.startEndType
        merged.startSlopeRatio = prevOriented.startSlopeRatio
        merged.startWallProfile = cloneWallProfile(prevOriented.startWallProfile)
        merged.startClipPlanes = cloneClipPlanes(prevOriented.startClipPlanes)
        syncConcaveClipPlanesField(merged)
      }

      // Convert to closed loop if head === tail
      if (
        merged.vertexIds.length >= 4 &&
        merged.vertexIds[0] === merged.vertexIds[merged.vertexIds.length - 1]
      ) {
        merged.vertexIds.pop()
        merged.points.pop()
        merged.closed = true
        merged.startWallProfile = undefined
        merged.endWallProfile = undefined
        merged.startClipPlanes = undefined
        merged.endClipPlanes = undefined
        syncConcaveClipPlanesField(merged)
      }

      result.push({
        entryId: group[i].entryId,
        profile: group[i].profile,
        sizeMm: group[i].sizeMm,
        chain: merged,
      })
    }
  }

  return result
}

/**
 * Resolves all enabled `BevelModifierEntry` items against `topology` and stitches
 * adjacent 2-way corners for clean miters.
 */
function resolveEnabledSweepChains(
  topology: BevelTopology,
  entries: BevelModifierEntry[],
  allowSubsegmentMatch = false
): ResolvedSweepChain[] {
  const raw: ResolvedSweepChain[] = []
  const seenChainIds = new Set<string>()
  for (const entry of entries) {
    if (!entry.enabled || !(entry.sizeMm >= 0.05) || !entry.edges.length) continue
    // First pass: resolve each descriptor (and track how many descriptors share a derived chain)
    const entryMatches: Array<{
      desc: BevelModifierEntry["edges"][number]
      match: NonNullable<ReturnType<typeof resolveEdgeDescriptor>>
    }> = []
    const parentUseCount = new Map<string, number>()
    for (const desc of entry.edges) {
      const match = resolveEdgeDescriptor(topology, desc, allowSubsegmentMatch)
      if (!match) continue
      entryMatches.push({ desc, match })
      if (match.target === "chain") {
        parentUseCount.set(
          match.chain.id,
          (parentUseCount.get(match.chain.id) ?? 0) + 1
        )
      }
    }

    for (const { desc, match } of entryMatches) {
      let chain =
        match.target === "chain"
          ? match.chain
          : segmentAsChain(match.segment, topology)

      // In sequential stages, a single straight edge can get glued onto an adjacent
      // fillet arc from a previous stage. Don't drag a lone straight bevel around an
      // unselected curve — keep only the collinear straight sub-segment instead.
      if (
        allowSubsegmentMatch &&
        desc.kind === "line" &&
        match.target === "chain" &&
        match.chain.kind !== "line" &&
        (parentUseCount.get(match.chain.id) ?? 0) <= 1
      ) {
        const segMatch = resolveSubsegmentOnly(topology, desc)
        if (segMatch) {
          chain = segmentAsChain(segMatch, topology)
          const { sx, sy, sz } = topology.scale
          const tStart = new THREE.Vector3(
            desc.start[0] * sx,
            desc.start[1] * sy,
            desc.start[2] * sz
          )
          const tEnd = new THREE.Vector3(
            desc.end[0] * sx,
            desc.end[1] * sy,
            desc.end[2] * sz
          )
          const p0 = chain.points[0]
          const p1 = chain.points[1]
          const fwdCost = p0.distanceTo(tStart) + p1.distanceTo(tEnd)
          const revCost = p0.distanceTo(tEnd) + p1.distanceTo(tStart)
          const pairedStart = fwdCost <= revCost ? tStart : tEnd
          const pairedEnd = fwdCost <= revCost ? tEnd : tStart
          const segDir = p1.clone().sub(p0)
          if (segDir.lengthSq() > 1e-10) {
            segDir.normalize()
            const shavedStart = p0.clone().sub(pairedStart).dot(segDir)
            if (shavedStart > 0.1 && chain.startEndType === "wall") {
              chain.startEndType = "free"
              chain.startClipPlanes = undefined
              chain.startSlopeRatio = Math.max(
                chain.startSlopeRatio ?? 0,
                shavedStart / Math.max(0.05, entry.sizeMm)
              )
            }
            const shavedEnd = pairedEnd.clone().sub(p1).dot(segDir)
            if (shavedEnd > 0.1 && chain.endEndType === "wall") {
              chain.endEndType = "free"
              chain.endClipPlanes = undefined
              chain.endSlopeRatio = Math.max(
                chain.endSlopeRatio ?? 0,
                shavedEnd / Math.max(0.05, entry.sizeMm)
              )
            }
          }
        }
      }

      if (seenChainIds.has(chain.id)) continue
      seenChainIds.add(chain.id)
      raw.push({
        entryId: entry.id,
        profile: entry.profile,
        sizeMm: entry.sizeMm,
        chain,
      })
    }
  }
  return stitchMiteredChains(raw)
}

function resolveSubsegmentOnly(
  topology: BevelTopology,
  desc: BevelModifierEntry["edges"][number]
) {
  if (desc.closed) return null
  const { sx, sy, sz } = topology.scale
  const targetStart = new THREE.Vector3(desc.start[0] * sx, desc.start[1] * sy, desc.start[2] * sz)
  const targetEnd = new THREE.Vector3(desc.end[0] * sx, desc.end[1] * sy, desc.end[2] * sz)
  let bestSeg = null
  let bestDistSq = 0.15 * 0.15

  for (const seg of topology.segments) {
    if (seg.sign !== desc.sign || seg.lengthMm <= 0.05) continue
    if (!normalsMatchSubsegment(seg.normalL, seg.normalR, desc, topology.scale)) {
      continue
    }
    const dSq = matchCollinearSegmentDistSq(
      seg.start,
      seg.end,
      targetStart,
      targetEnd
    )
    if (dSq !== null && dSq < bestDistSq) {
      bestDistSq = dSq
      bestSeg = seg
    }
  }
  return bestSeg
}

/**
 * Builds a watertight indexed triangle mesh from swept cross-section rings,
 * ensures positive outward signed volume, and returns `{ vertProperties, triVerts }`.
 */
function buildWatertightSweepMesh(
  rings: THREE.Vector3[][],
  closed: boolean
): { vertProperties: Float32Array; triVerts: Uint32Array } | null {
  const ringCount = rings.length
  if (ringCount < 2) return null
  const profLen = rings[0].length
  if (profLen < 3) return null

  // Deduplicate identical vertex positions (e.g. collapsed inward miter fans)
  // so Manifold receives a clean, non-degenerate watertight mesh.
  const vertIndexMap = new Uint32Array(ringCount * profLen)
  const posKeyToIdx = new Map<string, number>()
  const uniqueCoords: number[] = []
  let uniqueCount = 0
  for (let r = 0; r < ringCount; r++) {
    const ring = rings[r]
    for (let k = 0; k < profLen; k++) {
      const p = ring[k]
      const key = `${Math.round(p.x * 1e5)}_${Math.round(p.y * 1e5)}_${Math.round(p.z * 1e5)}`
      let uIdx = posKeyToIdx.get(key)
      if (uIdx === undefined) {
        uIdx = uniqueCount++
        posKeyToIdx.set(key, uIdx)
        uniqueCoords.push(p.x, p.y, p.z)
      }
      vertIndexMap[r * profLen + k] = uIdx
    }
  }
  const vertProperties = Float32Array.from(uniqueCoords)

  const tris: number[] = []
  const pushTri = (i0: number, i1: number, i2: number) => {
    if (i0 !== i1 && i1 !== i2 && i2 !== i0) {
      tris.push(i0, i1, i2)
    }
  }

  const segCount = closed ? ringCount : ringCount - 1
  for (let r = 0; r < segCount; r++) {
    const rNext = (r + 1) % ringCount
    const baseA = r * profLen
    const baseB = rNext * profLen
    for (let k = 0; k < profLen; k++) {
      const kNext = (k + 1) % profLen
      const a0 = vertIndexMap[baseA + k]
      const a1 = vertIndexMap[baseA + kNext]
      const b0 = vertIndexMap[baseB + k]
      const b1 = vertIndexMap[baseB + kNext]
      pushTri(a0, b0, b1)
      pushTri(a0, b1, a1)
    }
  }

  // End caps for open chains: star-shaped fan from last vertex (apex/back)
  // Side walls traverse ring 0 as (k+1 -> k) and last ring as (k -> k+1),
  // so cap half-edges must run opposite to keep consistent manifold orientation.
  if (!closed) {
    const apexIdx = profLen - 1
    // Start cap (ring 0): half-edge (k -> k+1)
    const startBase = 0
    for (let k = 0; k < apexIdx - 1; k++) {
      pushTri(
        vertIndexMap[startBase + apexIdx],
        vertIndexMap[startBase + k],
        vertIndexMap[startBase + k + 1]
      )
    }
    // End cap (last ring): half-edge (k+1 -> k)
    const endBase = (ringCount - 1) * profLen
    for (let k = 0; k < apexIdx - 1; k++) {
      pushTri(
        vertIndexMap[endBase + apexIdx],
        vertIndexMap[endBase + k + 1],
        vertIndexMap[endBase + k]
      )
    }
  }

  // Verify signed volume and flip winding if negative so Manifold gets outward normals
  let signedSixVol = 0
  for (let i = 0; i < tris.length; i += 3) {
    const ia = tris[i] * 3
    const ib = tris[i + 1] * 3
    const ic = tris[i + 2] * 3
    const ax = vertProperties[ia], ay = vertProperties[ia + 1], az = vertProperties[ia + 2]
    const bx = vertProperties[ib], by = vertProperties[ib + 1], bz = vertProperties[ib + 2]
    const cx = vertProperties[ic], cy = vertProperties[ic + 1], cz = vertProperties[ic + 2]
    signedSixVol +=
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx)
  }

  if (Math.abs(signedSixVol) < 1e-8) return null

  const triVerts = Uint32Array.from(tris)
  if (signedSixVol < 0) {
    for (let i = 0; i < triVerts.length; i += 3) {
      const tmp = triVerts[i + 1]
      triVerts[i + 1] = triVerts[i + 2]
      triVerts[i + 2] = tmp
    }
  }

  return { vertProperties, triVerts }
}

/**
 * Builds lightweight 60 FPS preview ribbon & outline geometries (zero CSG) in
 * local UNSCALED geometry coordinates so they attach directly to the object mesh.
 */
export function buildBevelPreviewGeometries(
  topology: BevelTopology,
  entries: BevelModifierEntry[]
): BevelPreviewResult {
  const resolved = resolveEnabledSweepChains(topology, entries)
  const vertActiveChains = buildOpenEndpointMap(resolved)
  const subRibbonCoords: number[] = []
  const uniRibbonCoords: number[] = []
  const subLineCoords: number[] = []
  const uniLineCoords: number[] = []
  const warnings: BevelClampingWarning[] = []
  const { sx, sy, sz } = topology.scale
  const invSx = 1 / sx
  const invSy = 1 / sy
  const invSz = 1 / sz

  const pushPt = (arr: number[], p: THREE.Vector3, n: THREE.Vector3, lift: number) => {
    arr.push(
      (p.x + n.x * lift) * invSx,
      (p.y + n.y * lift) * invSy,
      (p.z + n.z * lift) * invSz
    )
  }

  for (const item of resolved) {
    const startHasPartner =
      !item.chain.closed &&
      item.chain.vertexIds.length >= 2 &&
      hasPartnerChainAtVertex(item, item.chain.vertexIds[0], vertActiveChains)
    const endHasPartner =
      !item.chain.closed &&
      item.chain.vertexIds.length >= 2 &&
      hasPartnerChainAtVertex(
        item,
        item.chain.vertexIds[item.chain.vertexIds.length - 1],
        vertActiveChains
      )
    const { result, appliedSizeMm, clamped } = buildSafeRingsForChain(
      item.chain,
      item.sizeMm,
      item.profile,
      false,
      startHasPartner,
      endHasPartner
    )
    if (clamped) {
      warnings.push({
        entryId: item.entryId,
        requestedMm: item.sizeMm,
        appliedMm: appliedSizeMm,
      })
    }

    const clipPlanes = collectActiveClipPlanesForChain(item)
    const ribbonRings =
      clipPlanes.length > 0
        ? clipRibbonRingsToPlanes(result.ribbonRings, clipPlanes)
        : result.ribbonRings
    const { ringNormals } = result
    const ringCount = ribbonRings.length
    const { ribLen, firstValid, lastValid } = getValidRibbonBounds(ribbonRings)
    if (ringCount < 2 || ribLen < 2 || firstValid === -1 || firstValid === lastValid) continue

    const targetRibbon =
      item.chain.sign === "convex" ? subRibbonCoords : uniRibbonCoords
    const targetLines =
      item.chain.sign === "convex" ? subLineCoords : uniLineCoords
    const lift = 0.03
    const segCount = item.chain.closed ? ringCount : ringCount - 1

    for (let r = 0; r < segCount; r++) {
      const rNext = (r + 1) % ringCount
      const ringA = ribbonRings[r]
      const ringB = ribbonRings[rNext]
      if (!ringA || !ringB || ringA.length < ribLen || ringB.length < ribLen) continue
      const nA = ringNormals[r]
      const nB = ringNormals[rNext]

      for (let k = 0; k < ribLen - 1; k++) {
        pushPt(targetRibbon, ringA[k], nA, lift)
        pushPt(targetRibbon, ringB[k], nB, lift)
        pushPt(targetRibbon, ringB[k + 1], nB, lift)

        pushPt(targetRibbon, ringA[k], nA, lift)
        pushPt(targetRibbon, ringB[k + 1], nB, lift)
        pushPt(targetRibbon, ringA[k + 1], nA, lift)
      }

      // Boundary lines along both bevel limits (k = 0 and k = ribLen - 1)
      pushPt(targetLines, ringA[0], nA, lift * 1.4)
      pushPt(targetLines, ringB[0], nB, lift * 1.4)
      pushPt(targetLines, ringA[ribLen - 1], nA, lift * 1.4)
      pushPt(targetLines, ringB[ribLen - 1], nB, lift * 1.4)
    }

    // End cap outlines for open chains
    if (!item.chain.closed) {
      for (const rIdx of [firstValid, lastValid]) {
        const ring = ribbonRings[rIdx]
        if (!ring || ring.length < ribLen) continue
        const n = ringNormals[rIdx]
        for (let k = 0; k < ribLen - 1; k++) {
          pushPt(targetLines, ring[k], n, lift * 1.4)
          pushPt(targetLines, ring[k + 1], n, lift * 1.4)
        }
      }
    }
  }

  const makeGeom = (coords: number[], computeNormals: boolean) => {
    const g = new THREE.BufferGeometry()
    if (coords.length > 0) {
      g.setAttribute("position", new THREE.Float32BufferAttribute(coords, 3))
      if (computeNormals) g.computeVertexNormals()
    }
    return g
  }

  return {
    subtractRibbon: makeGeom(subRibbonCoords, true),
    unionRibbon: makeGeom(uniRibbonCoords, true),
    subtractOutline: makeGeom(subLineCoords, false),
    unionOutline: makeGeom(uniLineCoords, false),
    warnings,
  }
}

/**
 * Builds per-entry lightweight 60 FPS preview ribbon & outline geometries so
 * each bevel set can be rendered in its own matching color.
 */
export function buildBevelPreviewByEntry(
  topology: BevelTopology,
  entries: BevelModifierEntry[]
): BevelPreviewByEntryResult {
  const resolved = resolveEnabledSweepChains(topology, entries)
  const vertActiveChains = buildOpenEndpointMap(resolved)
  const coordsByEntry = new Map<
    string,
    { ribbon: number[]; lines: number[]; removedWedge: number[] }
  >()
  for (const e of entries) {
    coordsByEntry.set(e.id, { ribbon: [], lines: [], removedWedge: [] })
  }
  const warnings: BevelClampingWarning[] = []
  const { sx, sy, sz } = topology.scale
  const invSx = 1 / sx
  const invSy = 1 / sy
  const invSz = 1 / sz

  const pushPt = (arr: number[], p: THREE.Vector3, n: THREE.Vector3, lift: number) => {
    arr.push(
      (p.x + n.x * lift) * invSx,
      (p.y + n.y * lift) * invSy,
      (p.z + n.z * lift) * invSz
    )
  }

  for (const item of resolved) {
    const bucket = coordsByEntry.get(item.entryId)
    if (!bucket) continue
    const startHasPartner =
      !item.chain.closed &&
      item.chain.vertexIds.length >= 2 &&
      hasPartnerChainAtVertex(item, item.chain.vertexIds[0], vertActiveChains)
    const endHasPartner =
      !item.chain.closed &&
      item.chain.vertexIds.length >= 2 &&
      hasPartnerChainAtVertex(
        item,
        item.chain.vertexIds[item.chain.vertexIds.length - 1],
        vertActiveChains
      )
    const { result, appliedSizeMm, clamped } = buildSafeRingsForChain(
      item.chain,
      item.sizeMm,
      item.profile,
      false,
      startHasPartner,
      endHasPartner
    )
    if (clamped) {
      warnings.push({
        entryId: item.entryId,
        requestedMm: item.sizeMm,
        appliedMm: appliedSizeMm,
      })
    }

    const clipPlanes = collectActiveClipPlanesForChain(item)
    const ribbonRings =
      clipPlanes.length > 0
        ? clipRibbonRingsToPlanes(result.ribbonRings, clipPlanes)
        : result.ribbonRings
    const { ringNormals } = result
    const ringCount = ribbonRings.length
    const { ribLen, firstValid, lastValid } = getValidRibbonBounds(ribbonRings)
    if (ringCount < 2 || ribLen < 2 || firstValid === -1 || firstValid === lastValid) continue

    const lift = 0.03
    const segCount = item.chain.closed ? ringCount : ringCount - 1

    for (let r = 0; r < segCount; r++) {
      const rNext = (r + 1) % ringCount
      const ringA = ribbonRings[r]
      const ringB = ribbonRings[rNext]
      if (!ringA || !ringB || ringA.length < ribLen || ringB.length < ribLen) continue
      const nA = ringNormals[r]
      const nB = ringNormals[rNext]

      for (let k = 0; k < ribLen - 1; k++) {
        pushPt(bucket.ribbon, ringA[k], nA, lift)
        pushPt(bucket.ribbon, ringB[k], nB, lift)
        pushPt(bucket.ribbon, ringB[k + 1], nB, lift)

        pushPt(bucket.ribbon, ringA[k], nA, lift)
        pushPt(bucket.ribbon, ringB[k + 1], nB, lift)
        pushPt(bucket.ribbon, ringA[k + 1], nA, lift)
      }

      pushPt(bucket.lines, ringA[0], nA, lift * 1.4)
      pushPt(bucket.lines, ringB[0], nB, lift * 1.4)
      pushPt(bucket.lines, ringA[ribLen - 1], nA, lift * 1.4)
      pushPt(bucket.lines, ringB[ribLen - 1], nB, lift * 1.4)
    }

    if (!item.chain.closed) {
      for (const rIdx of [firstValid, lastValid]) {
        const ring = ribbonRings[rIdx]
        if (!ring || ring.length < ribLen) continue
        const n = ringNormals[rIdx]
        for (let k = 0; k < ribLen - 1; k++) {
          pushPt(bucket.lines, ring[k], n, lift * 1.4)
          pushPt(bucket.lines, ring[k + 1], n, lift * 1.4)
        }
      }
    }

    // Build semi-transparent removed-corner wedge preview for convex edges
    if (item.chain.sign === "convex" && item.chain.points.length >= ringCount) {
      const wedgeLift = 0.015
      const pts = item.chain.points
      for (let r = 0; r < segCount; r++) {
        const rNext = (r + 1) % ringCount
        const ringA = ribbonRings[r]
        const ringB = ribbonRings[rNext]
        if (!ringA || !ringB || ringA.length < ribLen || ringB.length < ribLen) continue
        const qLA = ringA[0]
        const qLB = ringB[0]
        const qRA = ringA[ribLen - 1]
        const qRB = ringB[ribLen - 1]
        const pA = pts[r]
        const pB = pts[rNext]
        const nA = ringNormals[r]
        const nB = ringNormals[rNext]

        // Left original face strip (qL <-> P)
        pushPt(bucket.removedWedge, qLA, nA, wedgeLift)
        pushPt(bucket.removedWedge, pA, nA, wedgeLift)
        pushPt(bucket.removedWedge, pB, nB, wedgeLift)
        pushPt(bucket.removedWedge, qLA, nA, wedgeLift)
        pushPt(bucket.removedWedge, pB, nB, wedgeLift)
        pushPt(bucket.removedWedge, qLB, nB, wedgeLift)

        // Right original face strip (P <-> qR)
        pushPt(bucket.removedWedge, pA, nA, wedgeLift)
        pushPt(bucket.removedWedge, qRA, nA, wedgeLift)
        pushPt(bucket.removedWedge, qRB, nB, wedgeLift)
        pushPt(bucket.removedWedge, pA, nA, wedgeLift)
        pushPt(bucket.removedWedge, qRB, nB, wedgeLift)
        pushPt(bucket.removedWedge, pB, nB, wedgeLift)
      }

      if (!item.chain.closed) {
        for (const rIdx of [0, ringCount - 1]) {
          const ring = ribbonRings[rIdx]
          if (!ring || ring.length < ribLen) continue
          const p = pts[rIdx]
          const n = ringNormals[rIdx]
          for (let k = 0; k < ribLen - 1; k++) {
            pushPt(bucket.removedWedge, p, n, wedgeLift)
            pushPt(bucket.removedWedge, ring[k], n, wedgeLift)
            pushPt(bucket.removedWedge, ring[k + 1], n, wedgeLift)
          }
        }
      }
    }
  }

  const makeGeom = (coords: number[], computeNormals: boolean) => {
    const g = new THREE.BufferGeometry()
    if (coords.length > 0) {
      g.setAttribute("position", new THREE.Float32BufferAttribute(coords, 3))
      if (computeNormals) g.computeVertexNormals()
    }
    return g
  }

  const items: BevelEntryPreviewItem[] = entries.map((e) => {
    const b = coordsByEntry.get(e.id)!
    return {
      entryId: e.id,
      ribbon: makeGeom(b.ribbon, true),
      outline: makeGeom(b.lines, false),
      removedWedge: makeGeom(b.removedWedge, true),
    }
  })

  return { items, warnings }
}

function repairGeometryForManifold(
  source: THREE.BufferGeometry,
  weldTolerance: number
): THREE.BufferGeometry {
  const nonIdx = source.index ? source.toNonIndexed() : source.clone()
  for (const key of Object.keys(nonIdx.attributes)) {
    if (key !== "position") nonIdx.deleteAttribute(key)
  }
  const pos = nonIdx.getAttribute("position")
  if (!pos || pos.count < 3) return nonIdx

  const cleanCoords: number[] = []
  const triCount = Math.floor(pos.count / 3)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3
    a.fromBufferAttribute(pos, i0)
    b.fromBufferAttribute(pos, i0 + 1)
    c.fromBufferAttribute(pos, i0 + 2)
    if (
      !Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(a.z) ||
      !Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.z) ||
      !Number.isFinite(c.x) || !Number.isFinite(c.y) || !Number.isFinite(c.z)
    ) {
      continue
    }
    // Do NOT drop thin/sliver triangles by area before welding — removing a sliver
    // between two valid triangles opens a hole in an otherwise watertight mesh.
    // Welding below collapses coincident vertices and drops only index-degenerate faces.
    cleanCoords.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
  }
  nonIdx.dispose()

  const cleaned = new THREE.BufferGeometry()
  cleaned.setAttribute("position", new THREE.Float32BufferAttribute(cleanCoords, 3))
  const welded = mergeVertices(cleaned, weldTolerance)
  cleaned.dispose()

  const idx = welded.index
  if (idx) {
    const arr = idx.array
    const validIdx: number[] = []
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const i0 = arr[i], i1 = arr[i + 1], i2 = arr[i + 2]
      if (i0 !== i1 && i1 !== i2 && i2 !== i0) {
        validIdx.push(i0, i1, i2)
      }
    }
    if (validIdx.length !== arr.length) {
      welded.setIndex(validIdx)
    }
  }
  return welded
}

function buildBaseManifold(
  manifoldApi: ManifoldApi,
  scaledGeometry: THREE.BufferGeometry
): ManifoldInstance {
  const { Manifold, Mesh } = manifoldApi
  for (const tol of [1e-6, 1e-4, 1e-3]) {
    const g = repairGeometryForManifold(scaledGeometry, tol)
    const p = g.getAttribute("position")
    const ix = g.index?.array
    if (!p || !ix || ix.length < 3) {
      g.dispose()
      continue
    }
    const vertProps = Float32Array.from(p.array as ArrayLike<number>)
    const triVerts = Uint32Array.from(ix as ArrayLike<number>)
    g.dispose()

    // Ensure positive overall signed volume (handles negative scale flips cleanly)
    let signedSixVol = 0
    for (let i = 0; i < triVerts.length; i += 3) {
      const ia = triVerts[i] * 3
      const ib = triVerts[i + 1] * 3
      const ic = triVerts[i + 2] * 3
      const ax = vertProps[ia], ay = vertProps[ia + 1], az = vertProps[ia + 2]
      const bx = vertProps[ib], by = vertProps[ib + 1], bz = vertProps[ib + 2]
      const cx = vertProps[ic], cy = vertProps[ic + 1], cz = vertProps[ic + 2]
      signedSixVol +=
        ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx)
    }
    if (signedSixVol < 0) {
      for (let i = 0; i < triVerts.length; i += 3) {
        const tmp = triVerts[i + 1]
        triVerts[i + 1] = triVerts[i + 2]
        triVerts[i + 2] = tmp
      }
    }

    const makeMesh = () =>
      new Mesh({
        numProp: 3,
        vertProperties: vertProps,
        triVerts,
      })

    try {
      const m = new Manifold(makeMesh())
      if (m.status() === "NoError" && !m.isEmpty()) return m
      m.delete()
    } catch {
      // retry with merge
    }
    try {
      const mergedMesh = makeMesh()
      mergedMesh.merge()
      const m = new Manifold(mergedMesh)
      if (m.status() === "NoError" && !m.isEmpty()) return m
      m.delete()
    } catch {
      // try looser tolerance
    }
  }
  // Final automatic topology + hole-cap repair before giving up.
  // Pass `force: true` because Manifold already rejected `scaledGeometry` above;
  // without it, a mesh that passes checkMeshWatertight (0 open edges) would exit early.
  const repaired = tryFastWatertightRepair(scaledGeometry, { manifoldApi, force: true })
  if (repaired.repaired && repaired.geometry !== scaledGeometry) {
    try {
      const g = repairGeometryForManifold(repaired.geometry, 1e-4)
      const p = g.getAttribute("position")
      const ix = g.index?.array
      if (p && ix && ix.length >= 12) {
        const vertProps = Float32Array.from(p.array as ArrayLike<number>)
        const triVerts = Uint32Array.from(ix as ArrayLike<number>)
        const mesh = new Mesh({ numProp: 3, vertProperties: vertProps, triVerts })
        mesh.merge()
        const m = new Manifold(mesh)
        g.dispose()
        if (m.status() === "NoError" && !m.isEmpty()) return m
        m.delete()
      } else {
        g.dispose()
      }
    } catch {
      // fall through to BEVEL_NON_MANIFOLD
    } finally {
      repaired.geometry.dispose()
    }
  }
  throw new Error("BEVEL_NON_MANIFOLD")
}

/**
 * Applies all enabled `BevelModifierEntry` items to `baseGeometry` in true
 * scaled mm space using Manifold-3D WASM (`union` first, then `subtract`),
 * then returns the unscaled local `BufferGeometry`.
 */
export function applyBevelToGeometry(
  baseGeometry: THREE.BufferGeometry,
  scaleInput: Scale3,
  entries: BevelModifierEntry[],
  manifoldApiOverride?: ManifoldApi
): BevelApplyResult {
  const manifoldApi = manifoldApiOverride ?? getManifoldApi()
  if (!manifoldApi) {
    throw new Error("Manifold CSG engine is not ready yet.")
  }

  const sx = safeScaleAxis(scaleInput.sx)
  const sy = safeScaleAxis(scaleInput.sy)
  const sz = safeScaleAxis(scaleInput.sz)
  const scale: Scale3 = { sx, sy, sz }
  const flipped = sx * sy * sz < 0

  const topology = extractBevelTopology(baseGeometry, scale)
  if (topology.tooDense) {
    throw new Error("BEVEL_TOO_DENSE")
  }

  const activeEntries = entries.filter(
    (e) => e.enabled && e.sizeMm >= 0.05 && e.edges.length > 0
  )
  const firstResolved =
    activeEntries.length > 0
      ? resolveEnabledSweepChains(topology, [activeEntries[0]], false)
      : []
  if (
    activeEntries.length === 0 ||
    (activeEntries.length === 1 && firstResolved.length === 0)
  ) {
    const cloned = baseGeometry.clone()
    cloned.computeBoundingBox()
    cloned.computeBoundingSphere()
    return {
      geometry: cloned,
      warnings: [],
      appliedChains: 0,
      skippedChains: 0,
    }
  }

  const scaledBase = baseGeometry.clone()
  scaledBase.scale(sx, sy, sz)

  const { Manifold, Mesh } = manifoldApi
  const created: DeletableManifold[] = []
  const track = <T extends DeletableManifold>(item: T): T => {
    created.push(item)
    return item
  }

  try {
    let solid = track(buildBaseManifold(manifoldApi, scaledBase))
    const warnings: BevelClampingWarning[] = []
    let appliedChains = 0
    let skippedChains = 0

    const runStageOnSolid = (
      stageTopology: BevelTopology,
      stageResolved: ResolvedSweepChain[]
    ) => {
      if (stageResolved.length === 0) return
      const unionOps: ManifoldInstance[] = []
      const subtractOps: ManifoldInstance[] = []
      const vertActiveChains = buildOpenEndpointMap(stageResolved)

      // Track open convex endpoints per welded vertex for optional unequal-size corner blends
      const concaveVertices = new Set<number>()
      for (const ch of stageTopology.chains) {
      if (ch.sign === "concave") {
        for (const vid of ch.vertexIds) concaveVertices.add(vid)
      }
    }
    const convexCornerRings = new Map<
      number,
      Array<{
        points: [number, number, number][]
        sizeMm: number
        vertex: THREE.Vector3
        dir: THREE.Vector3
        nL: THREE.Vector3
        nR: THREE.Vector3
        qL: THREE.Vector3
        qR: THREE.Vector3
      }>
    >()
    const recordCornerRing = (
      vertId: number,
      vertex: THREE.Vector3,
      ring: THREE.Vector3[],
      unshiftDir: THREE.Vector3,
      unshiftDist: number,
      dir: THREE.Vector3,
      nL: THREE.Vector3,
      nR: THREE.Vector3,
      sizeMm: number
    ) => {
      if (concaveVertices.has(vertId)) return
      let arr = convexCornerRings.get(vertId)
      if (!arr) {
        arr = []
        convexCornerRings.set(vertId, arr)
      }
      const uL = new THREE.Vector3().crossVectors(nL, dir)
      if (uL.lengthSq() > 1e-10) uL.normalize()
      const uR = new THREE.Vector3().crossVectors(dir, nR)
      if (uR.lengthSq() > 1e-10) uR.normalize()
      arr.push({
        sizeMm,
        vertex: vertex.clone(),
        dir: dir.clone(),
        nL: nL.clone(),
        nR: nR.clone(),
        qL: uL.multiplyScalar(sizeMm),
        qR: uR.multiplyScalar(sizeMm),
        points: ring.map((p) => [
          p.x + unshiftDir.x * unshiftDist,
          p.y + unshiftDir.y * unshiftDist,
          p.z + unshiftDir.z * unshiftDist,
        ]),
      })
    }

    for (const item of stageResolved) {
      const startHasPartner =
        !item.chain.closed &&
        item.chain.vertexIds.length >= 2 &&
        hasPartnerChainAtVertex(item, item.chain.vertexIds[0], vertActiveChains)
      const endHasPartner =
        !item.chain.closed &&
        item.chain.vertexIds.length >= 2 &&
        hasPartnerChainAtVertex(
          item,
          item.chain.vertexIds[item.chain.vertexIds.length - 1],
          vertActiveChains
        )
      const { result, appliedSizeMm, clamped } = buildSafeRingsForChain(
        item.chain,
        item.sizeMm,
        item.profile,
        true,
        startHasPartner,
        endHasPartner
      )
      if (clamped) {
        warnings.push({
          entryId: item.entryId,
          requestedMm: item.sizeMm,
          appliedMm: appliedSizeMm,
        })
      }

      const meshData = buildWatertightSweepMesh(result.rings, item.chain.closed)
      if (!meshData) {
        skippedChains++
        continue
      }

      if (!item.chain.closed && item.chain.sign === "convex" && result.rings.length >= 2) {
        const startOverhang = computeEndpointOverhang(
          item.chain,
          appliedSizeMm,
          "start",
          true,
          startHasPartner
        )
        const endOverhang = computeEndpointOverhang(
          item.chain,
          appliedSizeMm,
          "end",
          true,
          endHasPartner
        )
        const pts = item.chain.points
        if (item.chain.startEndType === "free") {
          const d0 = pts[1].clone().sub(pts[0]).normalize()
          recordCornerRing(
            item.chain.vertexIds[0],
            pts[0],
            result.rings[0],
            d0,
            startOverhang,
            d0,
            item.chain.segNormalsL[0],
            item.chain.segNormalsR[0],
            appliedSizeMm
          )
        }
        if (item.chain.endEndType === "free") {
          const n = pts.length
          const segIdx = item.chain.segNormalsL.length - 1
          const d1 = pts[n - 1].clone().sub(pts[n - 2]).normalize()
          recordCornerRing(
            item.chain.vertexIds[n - 1],
            pts[n - 1],
            result.rings[result.rings.length - 1],
            d1,
            -endOverhang,
            d1,
            item.chain.segNormalsL[segIdx],
            item.chain.segNormalsR[segIdx],
            appliedSizeMm
          )
        }
      }

      let toolManifold: ManifoldInstance | null = null
      try {
        const mesh = new Mesh({
          numProp: 3,
          vertProperties: meshData.vertProperties,
          triVerts: meshData.triVerts,
        })
        const m = new Manifold(mesh)
        if (m.status() === "NoError" && m.volume() > 1e-6) {
          toolManifold = track(m)
        } else {
          m.delete()
          mesh.merge()
          const m2 = new Manifold(mesh)
          if (m2.status() === "NoError" && m2.volume() > 1e-6) {
            toolManifold = track(m2)
          } else {
            m2.delete()
          }
        }
      } catch {
        toolManifold = null
      }

      if (!toolManifold) {
        skippedChains++
        continue
      }

      // Trim concave union tools and convex wall/rising-wall/sloped-end subtract tools flush
      const clipPlanes = collectActiveClipPlanesForChain(item)
      if (clipPlanes.length > 0) {
        if (item.chain.sign === "concave") {
          for (const plane of clipPlanes) {
            if (!toolManifold) break
            const n = plane.normal
            try {
              const trimmed: ManifoldInstance = track(
                toolManifold.trimByPlane([-n.x, -n.y, -n.z], -plane.originOffset)
              )
              if (
                trimmed.status() === "NoError" &&
                !trimmed.isEmpty() &&
                trimmed.volume() > 1e-6
              ) {
                toolManifold = trimmed
              } else {
                toolManifold = null
              }
            } catch {
              toolManifold = null
            }
          }
          if (!toolManifold) {
            skippedChains++
            continue
          }
        } else {
          for (const plane of clipPlanes) {
            const n = plane.normal
            try {
              const trimmed: ManifoldInstance = track(
                toolManifold.trimByPlane([-n.x, -n.y, -n.z], -plane.originOffset)
              )
              if (
                trimmed.status() === "NoError" &&
                !trimmed.isEmpty() &&
                trimmed.volume() > 1e-6
              ) {
                toolManifold = trimmed
              }
            } catch {
              // skip invalid clip plane instead of deleting the whole convex bevel
            }
          }
        }
      }

      // Trim open convex cutters against exact extruded end-wall profiles (barrel/fillet/slope)
      if (!item.chain.closed && item.chain.sign === "convex") {
        const wallGuards: BevelEndWallProfile[] = []
        if (item.chain.startWallProfile && !startHasPartner) {
          wallGuards.push(item.chain.startWallProfile)
        }
        if (item.chain.endWallProfile && !endHasPartner) {
          wallGuards.push(item.chain.endWallProfile)
        }
        for (const wp of wallGuards) {
          const guardRaw = buildEndWallGuardManifold(manifoldApi, wp, appliedSizeMm)
          if (!guardRaw) continue
          const guard = track(guardRaw)
          try {
            const trimmed: ManifoldInstance = track(
              Manifold.difference(toolManifold, guard)
            )
            if (
              trimmed.status() === "NoError" &&
              !trimmed.isEmpty() &&
              trimmed.volume() > 1e-6
            ) {
              toolManifold = trimmed
            }
          } catch {
            // keep untrimmed cutter if boolean guard trim fails
          }
        }
      }

      if (item.chain.sign === "concave") {
        unionOps.push(toolManifold)
      } else {
        subtractOps.push(toolManifold)
      }
      appliedChains++
    }

    // Corner-blend convex hull where >= 3 unequal-size open convex bevels meet at a purely-convex vertex
    for (const cornerItems of convexCornerRings.values()) {
      if (cornerItems.length < 3) continue
      let minS = Infinity
      let maxS = -Infinity
      const allPts: [number, number, number][] = []
      for (const ci of cornerItems) {
        if (ci.sizeMm < minS) minS = ci.sizeMm
        if (ci.sizeMm > maxS) maxS = ci.sizeMm
        allPts.push(...ci.points)
      }
      if (maxS - minS < 0.05) continue
      // Add exact shared-face boundary intersections so unequal bevels meet cleanly at a single point
      for (let i = 0; i < cornerItems.length; i++) {
        const a = cornerItems[i]
        const facesA = [
          { n: a.nL, q: a.qL },
          { n: a.nR, q: a.qR },
        ]
        for (let j = i + 1; j < cornerItems.length; j++) {
          const b = cornerItems[j]
          const facesB = [
            { n: b.nL, q: b.qL },
            { n: b.nR, q: b.qR },
          ]
          for (const fa of facesA) {
            for (const fb of facesB) {
              if (fa.n.dot(fb.n) > 0.9) {
                const inter = intersectProfileLines(
                  a.vertex,
                  fa.q,
                  a.dir,
                  fb.q,
                  b.dir
                )
                allPts.push([inter.x, inter.y, inter.z])
              }
            }
          }
        }
      }
      try {
        const cornerHull = Manifold.hull(allPts)
        if (cornerHull.status() === "NoError" && cornerHull.volume() > 1e-6) {
          subtractOps.push(track(cornerHull))
        } else {
          cornerHull.delete()
        }
      } catch {
        // ignore invalid corner hull
      }
    }

    // Deterministic within-stage ordering: union (concave) ops first, then subtract (convex) ops
    if (unionOps.length > 0) {
      solid = track(Manifold.union([solid, ...unionOps]))
    }
    if (subtractOps.length > 0) {
      const cutter =
        subtractOps.length === 1
          ? subtractOps[0]
          : track(Manifold.union(subtractOps))
      solid = track(Manifold.difference(solid, cutter))
    }
    }

    runStageOnSolid(topology, firstResolved)

    for (let stageIdx = 1; stageIdx < activeEntries.length; stageIdx++) {
      const entry = activeEntries[stageIdx]
      const stageMesh = solid.getMesh()
      const stageIdxGeom = new THREE.BufferGeometry()
      stageIdxGeom.setAttribute(
        "position",
        new THREE.BufferAttribute(
          Float32Array.from(stageMesh.vertProperties),
          stageMesh.numProp
        )
      )
      stageIdxGeom.setIndex(
        new THREE.BufferAttribute(Uint32Array.from(stageMesh.triVerts), 1)
      )
      const stageGeom = stageIdxGeom.toNonIndexed()
      stageIdxGeom.dispose()
      stageGeom.computeVertexNormals()

      const stageTopo = extractBevelTopology(stageGeom, { sx: 1, sy: 1, sz: 1 })
      stageGeom.dispose()
      if (stageTopo.tooDense) continue

      const scaleNormalToScaled = (
        n: [number, number, number]
      ): [number, number, number] => {
        const vx = n[0] / sx
        const vy = n[1] / sy
        const vz = n[2] / sz
        const len = Math.hypot(vx, vy, vz)
        if (len <= 1e-12) return n
        return [vx / len, vy / len, vz / len]
      }
      const scaledEntry: BevelModifierEntry = {
        ...entry,
        edges: entry.edges.map((d) => ({
          ...d,
          start: [d.start[0] * sx, d.start[1] * sy, d.start[2] * sz],
          end: [d.end[0] * sx, d.end[1] * sy, d.end[2] * sz],
          mid: [d.mid[0] * sx, d.mid[1] * sy, d.mid[2] * sz],
          normalA: scaleNormalToScaled(d.normalA),
          normalB: scaleNormalToScaled(d.normalB),
        })),
      }
      const stageResolved = resolveEnabledSweepChains(
        stageTopo,
        [scaledEntry],
        true
      )
      // Multi-segment / L-shaped chains have diagonal start->end chords, so match each base segment individually
      if (stageResolved.length === 0) {
        const seenChains = new Set<string>()
        const extraRaw: ResolvedSweepChain[] = []
        for (const desc of entry.edges) {
          const baseMatch = resolveEdgeDescriptor(topology, desc, false)
          if (!baseMatch) continue
          const basePts =
            baseMatch.target === "chain"
              ? baseMatch.chain.points
              : [baseMatch.segment.start, baseMatch.segment.end]
          const baseClosed =
            baseMatch.target === "chain" ? baseMatch.chain.closed : false
          const segCount = baseClosed ? basePts.length : basePts.length - 1
          for (let bi = 0; bi < segCount; bi++) {
            const bp0 = basePts[bi]
            const bp1 = basePts[(bi + 1) % basePts.length]
            for (const seg of stageTopo.segments) {
              if (seg.sign !== desc.sign || seg.lengthMm <= 0.05) continue
              if (!normalsMatchSubsegment(seg.normalL, seg.normalR, desc, topology.scale)) {
                continue
              }
              if (
                matchCollinearSegmentDistSq(seg.start, seg.end, bp0, bp1) !== null
              ) {
                const parent = stageTopo.chainMap.get(seg.chainId)
                const ch = parent ?? segmentAsChain(seg, stageTopo)
                if (!seenChains.has(ch.id)) {
                  seenChains.add(ch.id)
                  extraRaw.push({
                    entryId: entry.id,
                    profile: entry.profile,
                    sizeMm: entry.sizeMm,
                    chain: ch,
                  })
                }
              }
            }
          }
        }
        runStageOnSolid(stageTopo, stitchMiteredChains(extraRaw))
      } else {
        runStageOnSolid(stageTopo, stageResolved)
      }
    }

    if (solid.isEmpty() || solid.volume() <= 1e-4) {
      throw new Error("BEVEL_EMPTY_RESULT")
    }

    const outMesh = solid.getMesh()
    const out = new THREE.BufferGeometry()
    out.setAttribute(
      "position",
      new THREE.BufferAttribute(
        Float32Array.from(outMesh.vertProperties),
        outMesh.numProp
      )
    )
    out.setIndex(new THREE.BufferAttribute(Uint32Array.from(outMesh.triVerts), 1))
    const nonIndexed = out.toNonIndexed()
    out.dispose()

    nonIndexed.scale(1 / sx, 1 / sy, 1 / sz)
    if (flipped) {
      // Unscaling by negative determinant flips triangle winding; restore outward orientation
      const pos = nonIndexed.getAttribute("position") as THREE.BufferAttribute
      const arr = pos.array as Float32Array
      for (let i = 0; i + 8 < arr.length; i += 9) {
        for (let c = 0; c < 3; c++) {
          const tmp = arr[i + 3 + c]
          arr[i + 3 + c] = arr[i + 6 + c]
          arr[i + 6 + c] = tmp
        }
      }
      pos.needsUpdate = true
    }

    nonIndexed.computeVertexNormals()
    nonIndexed.computeBoundingBox()
    nonIndexed.computeBoundingSphere()

    return {
      geometry: nonIndexed,
      warnings,
      appliedChains,
      skippedChains,
    }
  } finally {
    scaledBase.dispose()
    for (const item of created) {
      try {
        item.delete()
      } catch {
        // ignore
      }
    }
  }
}
