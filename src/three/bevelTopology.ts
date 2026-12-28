import * as THREE from "three"
import type {
  BevelChainKind,
  BevelEdgeDescriptor,
  BevelEdgeSign,
  Scale3,
} from "../types/editor"

export const BEVEL_MAX_TRIANGLES = 60_000
export const BEVEL_MAX_SHARP_SEGMENTS = 8_000
export const BEVEL_MIN_DIHEDRAL_RAD = THREE.MathUtils.degToRad(20)
export const BEVEL_MAX_DIHEDRAL_RAD = THREE.MathUtils.degToRad(155)

const COLLINEAR_DIR_COS = Math.cos(THREE.MathUtils.degToRad(1.5))
const COLLINEAR_NORMAL_COS = Math.cos(THREE.MathUtils.degToRad(2.5))
const SMOOTH_TURN_COS = Math.cos(THREE.MathUtils.degToRad(26))
const SMOOTH_FACE_COS = Math.cos(THREE.MathUtils.degToRad(28))
const COPLANAR_PATCH_COS = Math.cos(THREE.MathUtils.degToRad(2.5))

export type BevelEndpointType = "free" | "wall"

/**
 * Half-space clipping plane in scaled local mm space.
 * `normal` points into the FORBIDDEN region; kept points satisfy `dot(p, normal) <= originOffset`.
 */
export interface BevelClipPlane {
  normal: THREE.Vector3
  originOffset: number
}

export function dedupeClipPlanes(planes: BevelClipPlane[]): BevelClipPlane[] {
  if (planes.length <= 1) return planes
  const out: BevelClipPlane[] = []
  for (const pl of planes) {
    let merged = false
    for (let i = 0; i < out.length; i++) {
      if (out[i].normal.dot(pl.normal) > 0.99) {
        if (pl.originOffset < out[i].originOffset) {
          out[i] = {
            normal: out[i].normal.clone(),
            originOffset: pl.originOffset,
          }
        }
        merged = true
        break
      }
    }
    if (!merged) {
      out.push({
        normal: pl.normal.clone(),
        originOffset: pl.originOffset,
      })
    }
  }
  return out
}

function isRayInsideVertexTriangle(
  vx: number,
  vy: number,
  vz: number,
  p1x: number,
  p1y: number,
  p1z: number,
  p2x: number,
  p2y: number,
  p2z: number,
  outDir: THREE.Vector3,
  uDir: THREE.Vector3
): boolean {
  const e1x = p1x - vx, e1y = p1y - vy, e1z = p1z - vz
  const e2x = p2x - vx, e2y = p2y - vy, e2z = p2z - vz
  const ax = e1x * outDir.x + e1y * outDir.y + e1z * outDir.z
  const ay = e1x * uDir.x + e1y * uDir.y + e1z * uDir.z
  const bx = e2x * outDir.x + e2y * outDir.y + e2z * outDir.z
  const by = e2x * uDir.x + e2y * uDir.y + e2z * uDir.z
  const det = ax * by - ay * bx
  if (Math.abs(det) <= 1e-12) return false
  // Slight offset into +uDir avoids lying exactly on the edge ray between two triangles
  const dx = 1
  const dy = 0.04
  const alpha = (dx * by - dy * bx) / det
  const beta = (ax * dy - ay * dx) / det
  return alpha >= -1e-4 && beta >= -1e-4 && alpha + beta > 0
}

function clipTriangleToSlab(
  verts: Array<[number, number, number]>,
  dir: THREE.Vector3,
  spanMin: number,
  spanMax: number
): Array<[number, number, number]> {
  const clipHalf = (
    poly: Array<[number, number, number]>,
    limit: number,
    sign: 1 | -1
  ): Array<[number, number, number]> => {
    if (poly.length === 0) return []
    const out: Array<[number, number, number]> = []
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i]
      const next = poly[(i + 1) % poly.length]
      const dCur = sign * (cur[0] * dir.x + cur[1] * dir.y + cur[2] * dir.z - limit)
      const dNext = sign * (next[0] * dir.x + next[1] * dir.y + next[2] * dir.z - limit)
      const curIn = dCur >= -1e-6
      const nextIn = dNext >= -1e-6
      if (curIn) out.push(cur)
      if (curIn !== nextIn) {
        const denom = dCur - dNext
        const t = Math.abs(denom) > 1e-12 ? Math.max(0, Math.min(1, dCur / denom)) : 0.5
        out.push([
          cur[0] + (next[0] - cur[0]) * t,
          cur[1] + (next[1] - cur[1]) * t,
          cur[2] + (next[2] - cur[2]) * t,
        ])
      }
    }
    return out
  }
  const afterMin = clipHalf(verts, spanMin, 1)
  return clipHalf(afterMin, spanMax, -1)
}

export interface BevelSharpSegment {
  id: string
  /** Welded vertex indices of endpoints. */
  vStart: number
  vEnd: number
  /** Start and end points in scaled local mm space. */
  start: THREE.Vector3
  end: THREE.Vector3
  /** Unit direction from start -> end. */
  dir: THREE.Vector3
  /** Outward unit normals of left and right incident faces. */
  normalL: THREE.Vector3
  normalR: THREE.Vector3
  /** Representative triangle indices for face-loop flood fill. */
  triL: number
  triR: number
  dihedralRad: number
  sign: BevelEdgeSign
  lengthMm: number
  chainId: string
}

export interface BevelEndWallProfile {
  origin: THREE.Vector3
  outDir: THREE.Vector3
  downDir: THREE.Vector3
  extrudeDir: THREE.Vector3
  /** Monotone 2D polyline in (outDir, downDir) starting at [0, 0] for curved/sloped end walls. */
  points2D: Array<[number, number]>
}

export interface BevelEdgeChain {
  id: string
  kind: BevelChainKind
  sign: BevelEdgeSign
  closed: boolean
  /** Welded vertex indices along the chain (length N for closed, M+1 for open). */
  vertexIds: number[]
  /** Points in scaled local mm space (length N for closed, M+1 for open). */
  points: THREE.Vector3[]
  /** Per-segment left face outward normal (length N for closed, M for open). */
  segNormalsL: THREE.Vector3[]
  /** Per-segment right face outward normal (length N for closed, M for open). */
  segNormalsR: THREE.Vector3[]
  /** Per-segment representative triangle indices for face-loop lookup. */
  segTriL: number[]
  segTriR: number[]
  /** Constituent merged segment IDs. */
  segmentIds: string[]
  /** Total arc length in mm. */
  totalLengthMm: number
  /** Minimum local curvature radius in mm (Infinity for straight lines). */
  minCurvatureRadiusMm: number
  /** Safe maximum bevel size in mm before local ring inversion on curves. */
  maxSafeSizeMm: number
  /** Endpoint classification for open chains ("free" allows small end overhang; "wall" stops flush). */
  startEndType: BevelEndpointType
  endEndType: BevelEndpointType
  /** Extra outward overhang ratio (relative to sizeMm) needed to clear sloped faces at free convex ends. */
  startSlopeRatio?: number
  endSlopeRatio?: number
  /** Optional curved/sloped end-wall profile used to trim open convex bevels flush via boolean difference. */
  startWallProfile?: BevelEndWallProfile
  endWallProfile?: BevelEndWallProfile
  /** Optional clipping planes at the start endpoint (for open chains). */
  startClipPlanes?: BevelClipPlane[]
  /** Optional clipping planes at the end endpoint (for open chains). */
  endClipPlanes?: BevelClipPlane[]
  /** Optional lateral clipping planes (face extents for concave chains; rising walls for convex chains). */
  lateralClipPlanes?: BevelClipPlane[]
  /** Optional world/scaled clipping planes for concave chains so unions never stick out past adjacent faces. */
  concaveClipPlanes?: BevelClipPlane[]
}

export interface BevelTopology {
  tooDense: boolean
  denseReason?: "triangles" | "segments"
  triCount: number
  sharpSegmentCount: number
  scale: Scale3
  flipped: boolean
  /** Welded vertices in scaled local mm space (flat xyz). */
  weldedPos: Float64Array
  weldedCount: number
  /** Merged straight segments (for "edge" selection scope). */
  segments: BevelSharpSegment[]
  segmentMap: Map<string, BevelSharpSegment>
  /** Chained lines/arcs/circles/curves (for "chain" selection scope). */
  chains: BevelEdgeChain[]
  chainMap: Map<string, BevelEdgeChain>
  /** Pre-packed flat buffers for fast screen-space picking in viewport (scaled local mm). */
  pickPositions: Float32Array
  pickNormalsA: Float32Array
  pickNormalsB: Float32Array
  pickChainIndex: Int32Array
  pickSegmentIndex: Int32Array
  pickSegmentCount: number
  /** Internal mesh adjacency for face-loop queries. */
  getFaceLoopChainIds: (chainId: string, preferredNormal?: THREE.Vector3) => string[]
}

function nextPow2(minItems: number): number {
  const target = Math.max(16, Math.ceil(minItems * 1.6))
  let size = 16
  while (size < target && size < 1 << 26) size <<= 1
  return size
}

function safeScaleAxis(v: number): number {
  return Math.abs(v) > 1e-6 ? v : 1
}

function emptyTopology(
  triCount: number,
  scale: Scale3,
  flipped: boolean,
  tooDense = false,
  denseReason?: "triangles" | "segments"
): BevelTopology {
  return {
    tooDense,
    denseReason,
    triCount,
    sharpSegmentCount: 0,
    scale,
    flipped,
    weldedPos: new Float64Array(0),
    weldedCount: 0,
    segments: [],
    segmentMap: new Map(),
    chains: [],
    chainMap: new Map(),
    pickPositions: new Float32Array(0),
    pickNormalsA: new Float32Array(0),
    pickNormalsB: new Float32Array(0),
    pickChainIndex: new Int32Array(0),
    pickSegmentIndex: new Int32Array(0),
    pickSegmentCount: 0,
    getFaceLoopChainIds: () => [],
  }
}

/**
 * Extracts sharp manifold edges, classifies convex vs concave sign, merges
 * collinear segments, chains smooth arcs/circles/curves, and computes curvature
 * limits and endpoint wall-termination status in true scaled mm space.
 */
export function extractBevelTopology(
  geometry: THREE.BufferGeometry,
  scaleInput: Scale3 = { sx: 1, sy: 1, sz: 1 }
): BevelTopology {
  const sx = safeScaleAxis(scaleInput.sx)
  const sy = safeScaleAxis(scaleInput.sy)
  const sz = safeScaleAxis(scaleInput.sz)
  const scale: Scale3 = { sx, sy, sz }
  const flipped = sx * sy * sz < 0

  const posAttr = geometry.getAttribute("position")
  if (!posAttr) return emptyTopology(0, scale, flipped)

  const indexAttr = geometry.index
  const rawTriCount = indexAttr
    ? Math.floor(indexAttr.count / 3)
    : Math.floor(posAttr.count / 3)

  if (rawTriCount <= 0) return emptyTopology(0, scale, flipped)
  if (rawTriCount > BEVEL_MAX_TRIANGLES) {
    return emptyTopology(rawTriCount, scale, flipped, true, "triangles")
  }

  // 1. Quantized spatial welding in scaled mm space (1e-4 mm tolerance)
  const posCount = posAttr.count
  const vBucketCount = nextPow2(posCount)
  const vBucketMask = vBucketCount - 1
  const vBuckets = new Int32Array(vBucketCount).fill(-1)
  const vNext = new Int32Array(posCount)
  const qxArr = new Float64Array(posCount)
  const qyArr = new Float64Array(posCount)
  const qzArr = new Float64Array(posCount)
  const sumX = new Float64Array(posCount)
  const sumY = new Float64Array(posCount)
  const sumZ = new Float64Array(posCount)
  const sumCnt = new Int32Array(posCount)
  const posToWelded = new Int32Array(posCount)
  let weldedCount = 0

  for (let i = 0; i < posCount; i++) {
    const rx = posAttr.getX(i) * sx
    const ry = posAttr.getY(i) * sy
    const rz = posAttr.getZ(i) * sz
    const x = Number.isFinite(rx) ? rx : 0
    const y = Number.isFinite(ry) ? ry : 0
    const z = Number.isFinite(rz) ? rz : 0
    const qx = Math.round(x * 1e4)
    const qy = Math.round(y * 1e4)
    const qz = Math.round(z * 1e4)
    let h =
      Math.imul(qx | 0, 73856093) ^
      Math.imul(qy | 0, 19349663) ^
      Math.imul(qz | 0, 83492791)
    h ^= h >>> 16
    const slot = h & vBucketMask
    let wid = vBuckets[slot]
    while (wid !== -1) {
      if (qxArr[wid] === qx && qyArr[wid] === qy && qzArr[wid] === qz) break
      wid = vNext[wid]
    }
    if (wid === -1) {
      wid = weldedCount++
      qxArr[wid] = qx
      qyArr[wid] = qy
      qzArr[wid] = qz
      vNext[wid] = vBuckets[slot]
      vBuckets[slot] = wid
    }
    sumX[wid] += x
    sumY[wid] += y
    sumZ[wid] += z
    sumCnt[wid]++
    posToWelded[i] = wid
  }

  const weldedPos = new Float64Array(weldedCount * 3)
  for (let w = 0; w < weldedCount; w++) {
    const inv = 1 / Math.max(1, sumCnt[w])
    weldedPos[w * 3] = sumX[w] * inv
    weldedPos[w * 3 + 1] = sumY[w] * inv
    weldedPos[w * 3 + 2] = sumZ[w] * inv
  }

  // 2. Build clean triangle list & normalize winding if signed volume < 0
  const triVerts = new Int32Array(rawTriCount * 3)
  let triCount = 0
  let signedSixVol = 0

  for (let t = 0; t < rawTriCount; t++) {
    const t3 = t * 3
    const ia = posToWelded[indexAttr ? indexAttr.getX(t3) : t3]
    const ib = posToWelded[indexAttr ? indexAttr.getX(t3 + 1) : t3 + 1]
    const ic = posToWelded[indexAttr ? indexAttr.getX(t3 + 2) : t3 + 2]
    if (ia === ib || ib === ic || ic === ia) continue

    const ax = weldedPos[ia * 3], ay = weldedPos[ia * 3 + 1], az = weldedPos[ia * 3 + 2]
    const bx = weldedPos[ib * 3], by = weldedPos[ib * 3 + 1], bz = weldedPos[ib * 3 + 2]
    const cx = weldedPos[ic * 3], cy = weldedPos[ic * 3 + 1], cz = weldedPos[ic * 3 + 2]

    const abx = bx - ax, aby = by - ay, abz = bz - az
    const acx = cx - ax, acy = cy - ay, acz = cz - az
    const nx = aby * acz - abz * acy
    const ny = abz * acx - abx * acz
    const nz = abx * acy - aby * acx
    if (nx * nx + ny * ny + nz * nz <= 1e-16) continue

    signedSixVol += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)

    const out3 = triCount * 3
    triVerts[out3] = ia
    triVerts[out3 + 1] = ib
    triVerts[out3 + 2] = ic
    triCount++
  }

  if (triCount === 0) return emptyTopology(0, scale, flipped)

  if (signedSixVol < 0) {
    for (let t = 0; t < triCount; t++) {
      const o = t * 3
      const tmp = triVerts[o + 1]
      triVerts[o + 1] = triVerts[o + 2]
      triVerts[o + 2] = tmp
    }
  }

  // 3. Compute unit face normals & vertex-to-triangle incidence
  const triNormals = new Float64Array(triCount * 3)
  const vTriHead = new Int32Array(weldedCount).fill(-1)
  const vTriNext = new Int32Array(triCount * 3)

  for (let t = 0; t < triCount; t++) {
    const o = t * 3
    const ia = triVerts[o], ib = triVerts[o + 1], ic = triVerts[o + 2]
    const ax = weldedPos[ia * 3], ay = weldedPos[ia * 3 + 1], az = weldedPos[ia * 3 + 2]
    const bx = weldedPos[ib * 3], by = weldedPos[ib * 3 + 1], bz = weldedPos[ib * 3 + 2]
    const cx = weldedPos[ic * 3], cy = weldedPos[ic * 3 + 1], cz = weldedPos[ic * 3 + 2]
    const abx = bx - ax, aby = by - ay, abz = bz - az
    const acx = cx - ax, acy = cy - ay, acz = cz - az
    const nx = aby * acz - abz * acy
    const ny = abz * acx - abx * acz
    const nz = abx * acy - aby * acx
    const invLen = 1 / Math.hypot(nx, ny, nz)
    triNormals[o] = nx * invLen
    triNormals[o + 1] = ny * invLen
    triNormals[o + 2] = nz * invLen

    for (let k = 0; k < 3; k++) {
      const wid = triVerts[o + k]
      vTriNext[o + k] = vTriHead[wid]
      vTriHead[wid] = o + k
    }
  }

  // 4. Undirected edge hash table for half-edge pairing
  const maxEdges = triCount * 3
  const eBucketCount = nextPow2(Math.ceil(triCount * 1.6))
  const eBucketMask = eBucketCount - 1
  const eBuckets = new Int32Array(eBucketCount).fill(-1)
  const eNext = new Int32Array(maxEdges)
  const eV0 = new Int32Array(maxEdges)
  const eV1 = new Int32Array(maxEdges)
  const eTri0 = new Int32Array(maxEdges)
  const eTri1 = new Int32Array(maxEdges).fill(-1)
  const eDir0 = new Int8Array(maxEdges) // +1 if tri0 has (v0->v1), -1 if (v1->v0)
  const eDir1 = new Int8Array(maxEdges)
  const eCount = new Uint8Array(maxEdges)
  let edgeCount = 0

  for (let t = 0; t < triCount; t++) {
    const o = t * 3
    for (let k = 0; k < 3; k++) {
      const a = triVerts[o + k]
      const b = triVerts[o + ((k + 1) % 3)]
      const lo = a < b ? a : b
      const hi = a < b ? b : a
      const dir: 1 | -1 = a < b ? 1 : -1

      let h = Math.imul(lo, 73856093) ^ Math.imul(hi, 19349663)
      h ^= h >>> 16
      const slot = h & eBucketMask
      let eid = eBuckets[slot]
      while (eid !== -1) {
        if (eV0[eid] === lo && eV1[eid] === hi) break
        eid = eNext[eid]
      }
      if (eid === -1) {
        eid = edgeCount++
        eV0[eid] = lo
        eV1[eid] = hi
        eTri0[eid] = t
        eDir0[eid] = dir
        eCount[eid] = 1
        eNext[eid] = eBuckets[slot]
        eBuckets[slot] = eid
      } else {
        const c = eCount[eid]
        if (c === 1) {
          eTri1[eid] = t
          eDir1[eid] = dir
        }
        if (c < 255) eCount[eid] = c + 1
      }
    }
  }

  // 5. Extract raw sharp manifold edges
  type RawSharpEdge = {
    vA: number
    vB: number
    triL: number
    triR: number
    nL: THREE.Vector3
    nR: THREE.Vector3
    dir: THREE.Vector3
    dihedralRad: number
    sign: BevelEdgeSign
    lengthMm: number
  }

  const rawEdges: RawSharpEdge[] = []
  const tmpCross = new THREE.Vector3()

  for (let e = 0; e < edgeCount; e++) {
    if (eCount[e] !== 2) continue
    if (eDir0[e] === eDir1[e]) continue // non-consistently oriented

    const tL = eDir0[e] === 1 ? eTri0[e] : eTri1[e]
    const tR = eDir0[e] === 1 ? eTri1[e] : eTri0[e]
    const vA = eV0[e]
    const vB = eV1[e]

    const nLx = triNormals[tL * 3], nLy = triNormals[tL * 3 + 1], nLz = triNormals[tL * 3 + 2]
    const nRx = triNormals[tR * 3], nRy = triNormals[tR * 3 + 1], nRz = triNormals[tR * 3 + 2]
    const cosTheta = Math.max(-1, Math.min(1, nLx * nRx + nLy * nRy + nLz * nRz))
    const dihedralRad = Math.acos(cosTheta)
    if (dihedralRad < BEVEL_MIN_DIHEDRAL_RAD || dihedralRad > BEVEL_MAX_DIHEDRAL_RAD) {
      continue
    }

    const dx = weldedPos[vB * 3] - weldedPos[vA * 3]
    const dy = weldedPos[vB * 3 + 1] - weldedPos[vA * 3 + 1]
    const dz = weldedPos[vB * 3 + 2] - weldedPos[vA * 3 + 2]
    const len = Math.hypot(dx, dy, dz)
    if (len < 1e-4) continue

    const dir = new THREE.Vector3(dx / len, dy / len, dz / len)
    const nL = new THREE.Vector3(nLx, nLy, nLz)
    const nR = new THREE.Vector3(nRx, nRy, nRz)
    tmpCross.crossVectors(nL, nR)
    const crossDot = tmpCross.dot(dir)
    if (Math.abs(crossDot) < 1e-6) continue

    rawEdges.push({
      vA,
      vB,
      triL: tL,
      triR: tR,
      nL,
      nR,
      dir,
      dihedralRad,
      sign: crossDot > 0 ? "convex" : "concave",
      lengthMm: len,
    })

    if (rawEdges.length > BEVEL_MAX_SHARP_SEGMENTS) {
      return emptyTopology(triCount, scale, flipped, true, "segments")
    }
  }

  if (rawEdges.length === 0) {
    return emptyTopology(triCount, scale, flipped)
  }

  // 6. Stage A: Merge collinear adjacent sharp edges of same sign & matching face normals
  const vertToRaw = new Map<number, number[]>()
  const addVertRaw = (v: number, idx: number) => {
    let arr = vertToRaw.get(v)
    if (!arr) {
      arr = []
      vertToRaw.set(v, arr)
    }
    arr.push(idx)
  }
  for (let i = 0; i < rawEdges.length; i++) {
    addVertRaw(rawEdges[i].vA, i)
    addVertRaw(rawEdges[i].vB, i)
  }

  const rawUsed = new Uint8Array(rawEdges.length)
  const segments: BevelSharpSegment[] = []

  const getOrientedRaw = (idx: number, fromVert: number) => {
    const r = rawEdges[idx]
    if (r.vA === fromVert) {
      return {
        toVert: r.vB,
        dir: r.dir,
        nL: r.nL,
        nR: r.nR,
        triL: r.triL,
        triR: r.triR,
        sign: r.sign,
        dihedralRad: r.dihedralRad,
        lengthMm: r.lengthMm,
      }
    }
    return {
      toVert: r.vA,
      dir: r.dir.clone().negate(),
      nL: r.nR,
      nR: r.nL,
      triL: r.triR,
      triR: r.triL,
      sign: r.sign,
      dihedralRad: r.dihedralRad,
      lengthMm: r.lengthMm,
    }
  }

  const findCollinearNext = (
    curVert: number,
    curDir: THREE.Vector3,
    curNL: THREE.Vector3,
    curNR: THREE.Vector3,
    sign: BevelEdgeSign
  ): number => {
    const inc = vertToRaw.get(curVert)
    if (!inc) return -1
    let bestIdx = -1
    let bestScore = -Infinity
    for (const cand of inc) {
      if (rawUsed[cand]) continue
      if (rawEdges[cand].sign !== sign) continue
      const o = getOrientedRaw(cand, curVert)
      const dirDot = curDir.dot(o.dir)
      if (dirDot < COLLINEAR_DIR_COS) continue
      if (curNL.dot(o.nL) < COLLINEAR_NORMAL_COS) continue
      if (curNR.dot(o.nR) < COLLINEAR_NORMAL_COS) continue
      if (dirDot > bestScore) {
        bestScore = dirDot
        bestIdx = cand
      }
    }
    return bestIdx
  }

  for (let i = 0; i < rawEdges.length; i++) {
    if (rawUsed[i]) continue
    rawUsed[i] = 1
    const seed = rawEdges[i]
    let vStart = seed.vA
    let vEnd = seed.vB
    const sumNL = seed.nL.clone().multiplyScalar(seed.lengthMm)
    const sumNR = seed.nR.clone().multiplyScalar(seed.lengthMm)
    let totalLen = seed.lengthMm
    let weightedDihedral = seed.dihedralRad * seed.lengthMm
    const triL = seed.triL
    const triR = seed.triR

    // Extend forward from vEnd
    while (true) {
      const next = findCollinearNext(vEnd, seed.dir, seed.nL, seed.nR, seed.sign)
      if (next === -1) break
      rawUsed[next] = 1
      const o = getOrientedRaw(next, vEnd)
      vEnd = o.toVert
      sumNL.addScaledVector(o.nL, o.lengthMm)
      sumNR.addScaledVector(o.nR, o.lengthMm)
      totalLen += o.lengthMm
      weightedDihedral += o.dihedralRad * o.lengthMm
      if (vEnd === vStart) break
    }

    // Extend backward from vStart
    const negDir = seed.dir.clone().negate()
    while (vEnd !== vStart) {
      const prev = findCollinearNext(vStart, negDir, seed.nR, seed.nL, seed.sign)
      if (prev === -1) break
      rawUsed[prev] = 1
      const o = getOrientedRaw(prev, vStart)
      vStart = o.toVert
      sumNL.addScaledVector(o.nR, o.lengthMm)
      sumNR.addScaledVector(o.nL, o.lengthMm)
      totalLen += o.lengthMm
      weightedDihedral += o.dihedralRad * o.lengthMm
    }

    const start = new THREE.Vector3(
      weldedPos[vStart * 3],
      weldedPos[vStart * 3 + 1],
      weldedPos[vStart * 3 + 2]
    )
    const end = new THREE.Vector3(
      weldedPos[vEnd * 3],
      weldedPos[vEnd * 3 + 1],
      weldedPos[vEnd * 3 + 2]
    )
    const dir = end.clone().sub(start)
    const segLen = dir.length()
    if (segLen < 1e-4) continue
    dir.multiplyScalar(1 / segLen)
    const nL = sumNL.normalize()
    const nR = sumNR.normalize()

    segments.push({
      id: `seg_${segments.length}`,
      vStart,
      vEnd,
      start,
      end,
      dir,
      normalL: nL,
      normalR: nR,
      triL,
      triR,
      dihedralRad: weightedDihedral / Math.max(1e-6, totalLen),
      sign: seed.sign,
      lengthMm: segLen,
      chainId: "",
    })
  }

  // 7. Stage B: Chain smooth curves / arcs / circles across shared vertices
  const vertToSeg = new Map<number, number[]>()
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]
    let a = vertToSeg.get(s.vStart)
    if (!a) {
      a = []
      vertToSeg.set(s.vStart, a)
    }
    a.push(i)
    let b = vertToSeg.get(s.vEnd)
    if (!b) {
      b = []
      vertToSeg.set(s.vEnd, b)
    }
    b.push(i)
  }

  const getOrientedSeg = (segIdx: number, fromVert: number) => {
    const s = segments[segIdx]
    if (s.vStart === fromVert) {
      return {
        segIdx,
        id: s.id,
        fromVert: s.vStart,
        toVert: s.vEnd,
        dir: s.dir,
        nL: s.normalL,
        nR: s.normalR,
        triL: s.triL,
        triR: s.triR,
        sign: s.sign,
        lengthMm: s.lengthMm,
      }
    }
    return {
      segIdx,
      id: s.id,
      fromVert: s.vEnd,
      toVert: s.vStart,
      dir: s.dir.clone().negate(),
      nL: s.normalR,
      nR: s.normalL,
      triL: s.triR,
      triR: s.triL,
      sign: s.sign,
      lengthMm: s.lengthMm,
    }
  }

  const segUsed = new Uint8Array(segments.length)
  const chains: BevelEdgeChain[] = []

  const findSmoothNext = (
    curVert: number,
    curDir: THREE.Vector3,
    curNL: THREE.Vector3,
    curNR: THREE.Vector3,
    sign: BevelEdgeSign
  ): number => {
    const inc = vertToSeg.get(curVert)
    if (!inc) return -1
    let bestIdx = -1
    let bestScore = -Infinity
    for (const cand of inc) {
      if (segUsed[cand]) continue
      if (segments[cand].sign !== sign) continue
      const o = getOrientedSeg(cand, curVert)
      const dirDot = curDir.dot(o.dir)
      if (dirDot < SMOOTH_TURN_COS) continue
      const nLDot = curNL.dot(o.nL)
      const nRDot = curNR.dot(o.nR)
      if (Math.min(nLDot, nRDot) < SMOOTH_FACE_COS) continue
      const score = dirDot * 2 + nLDot + nRDot
      if (score > bestScore) {
        bestScore = score
        bestIdx = cand
      }
    }
    return bestIdx
  }

  // Helper to compute the maximum coplanar patch projection along `dir` starting from `seedTri`,
  // optionally clipped to the chain's longitudinal slab `[spanMin, spanMax]` along `chainDir`.
  const computeCoplanarMaxProj = (
    seedTri: number,
    refNormal: THREE.Vector3,
    dir: THREE.Vector3,
    chainDir?: THREE.Vector3,
    spanMin?: number,
    spanMax?: number,
    maxVisited = 4096
  ): number => {
    if (seedTri < 0 || seedTri >= triCount) return Infinity
    const visited = new Set<number>([seedTri])
    const queue: number[] = [seedTri]
    const useSlab =
      Boolean(chainDir) &&
      spanMin !== undefined &&
      spanMax !== undefined &&
      Number.isFinite(spanMin) &&
      Number.isFinite(spanMax)
    let maxProj = -Infinity
    let unclippedMaxProj = -Infinity
    while (queue.length > 0) {
      const cur = queue.pop()!
      const o = cur * 3
      const v0 = triVerts[o] * 3
      const v1 = triVerts[o + 1] * 3
      const v2 = triVerts[o + 2] * 3
      const p0: [number, number, number] = [weldedPos[v0], weldedPos[v0 + 1], weldedPos[v0 + 2]]
      const p1: [number, number, number] = [weldedPos[v1], weldedPos[v1 + 1], weldedPos[v1 + 2]]
      const p2: [number, number, number] = [weldedPos[v2], weldedPos[v2 + 1], weldedPos[v2 + 2]]

      for (const p of [p0, p1, p2]) {
        const proj = p[0] * dir.x + p[1] * dir.y + p[2] * dir.z
        if (proj > unclippedMaxProj) unclippedMaxProj = proj
      }

      if (useSlab && chainDir) {
        const clipped = clipTriangleToSlab([p0, p1, p2], chainDir, spanMin! - 0.1, spanMax! + 0.1)
        for (const p of clipped) {
          const proj = p[0] * dir.x + p[1] * dir.y + p[2] * dir.z
          if (proj > maxProj) maxProj = proj
        }
      } else {
        maxProj = unclippedMaxProj
      }

      if (visited.size >= maxVisited) continue
      for (let k = 0; k < 3; k++) {
        let corner = vTriHead[triVerts[o + k]]
        while (corner !== -1) {
          const nb = (corner / 3) | 0
          if (!visited.has(nb)) {
            const n3 = nb * 3
            const dot =
              refNormal.x * triNormals[n3] +
              refNormal.y * triNormals[n3 + 1] +
              refNormal.z * triNormals[n3 + 2]
            if (dot >= COPLANAR_PATCH_COS) {
              visited.add(nb)
              queue.push(nb)
              if (visited.size >= maxVisited) break
            }
          }
          corner = vTriNext[corner]
        }
        if (visited.size >= maxVisited) break
      }
    }
    return Number.isFinite(maxProj) ? maxProj : unclippedMaxProj
  }

  // Helper to detect rising concave walls across a coplanar patch adjacent to a straight convex chain
  // so oversized convex bevels stop flush against rising walls instead of undercutting them.
  const computeRisingWallClipPlanes = (
    seedTri: number,
    refNormal: THREE.Vector3,
    uDir: THREE.Vector3,
    edgeOrigin: THREE.Vector3,
    chainDir: THREE.Vector3,
    spanMin: number,
    spanMax: number,
    maxVisited = 4096
  ): BevelClipPlane[] => {
    const spanLen = spanMax - spanMin
    if (seedTri < 0 || seedTri >= triCount || spanLen <= 1e-4) return []

    const visited = new Set<number>([seedTri])
    const queue: number[] = [seedTri]
    while (queue.length > 0 && visited.size < maxVisited) {
      const cur = queue.pop()!
      const o = cur * 3
      for (let k = 0; k < 3; k++) {
        let corner = vTriHead[triVerts[o + k]]
        while (corner !== -1) {
          const nb = (corner / 3) | 0
          if (!visited.has(nb)) {
            const n3 = nb * 3
            const dot =
              refNormal.x * triNormals[n3] +
              refNormal.y * triNormals[n3 + 1] +
              refNormal.z * triNormals[n3 + 2]
            if (dot >= COPLANAR_PATCH_COS) {
              visited.add(nb)
              queue.push(nb)
              if (visited.size >= maxVisited) break
            }
          }
          corner = vTriNext[corner]
        }
        if (visited.size >= maxVisited) break
      }
    }

    const buckets: Array<{
      normal: THREE.Vector3
      offset: number
      intervals: Array<[number, number]>
    }> = []

    for (const cur of visited) {
      const o = cur * 3
      for (let k = 0; k < 3; k++) {
        const a = triVerts[o + k]
        const b = triVerts[o + ((k + 1) % 3)]
        const ax = weldedPos[a * 3], ay = weldedPos[a * 3 + 1], az = weldedPos[a * 3 + 2]
        const bx = weldedPos[b * 3], by = weldedPos[b * 3 + 1], bz = weldedPos[b * 3 + 2]
        const mx = 0.5 * (ax + bx) - edgeOrigin.x
        const my = 0.5 * (ay + by) - edgeOrigin.y
        const mz = 0.5 * (az + bz) - edgeOrigin.z
        if (mx * uDir.x + my * uDir.y + mz * uDir.z <= 0.05) continue

        let corner = vTriHead[a]
        while (corner !== -1) {
          const nb = (corner / 3) | 0
          if (nb !== cur && !visited.has(nb)) {
            const no = nb * 3
            const na = triVerts[no]
            const nbv = triVerts[no + 1]
            const nc = triVerts[no + 2]
            let opp = -1
            if (na === b) opp = nbv === a ? nc : nbv
            else if (nbv === b) opp = na === a ? nc : na
            else if (nc === b) opp = na === a ? nbv : na

            if (opp !== -1) {
              const ox = weldedPos[opp * 3] - ax
              const oy = weldedPos[opp * 3 + 1] - ay
              const oz = weldedPos[opp * 3 + 2] - az
              const rise = ox * refNormal.x + oy * refNormal.y + oz * refNormal.z
              if (rise > 0.05) {
                const wnx = triNormals[no], wny = triNormals[no + 1], wnz = triNormals[no + 2]
                const facingDot = wnx * uDir.x + wny * uDir.y + wnz * uDir.z
                if (facingDot < -0.95) {
                  const sA = ax * chainDir.x + ay * chainDir.y + az * chainDir.z
                  const sB = bx * chainDir.x + by * chainDir.y + bz * chainDir.z
                  const lo = Math.max(spanMin, Math.min(sA, sB))
                  const hi = Math.min(spanMax, Math.max(sA, sB))
                  if (hi - lo > 1e-4) {
                    const offset = wnx * ax + wny * ay + wnz * az
                    let bucket = buckets.find(
                      (bk) =>
                        bk.normal.x * wnx + bk.normal.y * wny + bk.normal.z * wnz > 0.995 &&
                        Math.abs(bk.offset - offset) < 0.05
                    )
                    if (!bucket) {
                      bucket = {
                        normal: new THREE.Vector3(wnx, wny, wnz),
                        offset,
                        intervals: [],
                      }
                      buckets.push(bucket)
                    }
                    bucket.intervals.push([lo, hi])
                  }
                }
              }
            }
          }
          corner = vTriNext[corner]
        }
      }
    }

    const planes: BevelClipPlane[] = []
    for (const bk of buckets) {
      bk.intervals.sort((x, y) => x[0] - y[0])
      let covered = 0
      let curLo = bk.intervals[0][0]
      let curHi = bk.intervals[0][1]
      for (let i = 1; i < bk.intervals.length; i++) {
        const [lo, hi] = bk.intervals[i]
        if (lo <= curHi + 0.05) {
          if (hi > curHi) curHi = hi
        } else {
          covered += curHi - curLo
          curLo = lo
          curHi = hi
        }
      }
      covered += curHi - curLo
      if (covered >= spanLen * 0.8) {
        // Forbidden half-space is behind the wall (opposite wall normal)
        planes.push({
          normal: bk.normal.clone().negate(),
          originOffset: -bk.offset,
        })
      }
    }
    return dedupeClipPlanes(planes)
  }

  // Extracts a monotone 2D boundary profile along a non-flat end wall (e.g. barrel, fillet, chamfered jaw)
  // so open convex bevel cutters can be trimmed flush with the exact curved/sloped surface.
  const extractEndWallProfile = (
    vertId: number,
    seedTri: number,
    nStop: THREE.Vector3,
    nCont: THREE.Vector3,
    outwardTangent: THREE.Vector3,
    uStop: THREE.Vector3
  ): BevelEndWallProfile | undefined => {
    if (seedTri < 0 || seedTri >= triCount || uStop.lengthSq() < 1e-10) return undefined
    const patchTris = new Set<number>([seedTri])
    const queue: number[] = [seedTri]
    const maxVisited = 4096
    while (queue.length > 0 && patchTris.size < maxVisited) {
      const cur = queue.pop()!
      const o = cur * 3
      for (let k = 0; k < 3; k++) {
        let corner = vTriHead[triVerts[o + k]]
        while (corner !== -1) {
          const nb = (corner / 3) | 0
          if (!patchTris.has(nb)) {
            const n3 = nb * 3
            const dot =
              nStop.x * triNormals[n3] +
              nStop.y * triNormals[n3 + 1] +
              nStop.z * triNormals[n3 + 2]
            if (dot >= COPLANAR_PATCH_COS) {
              patchTris.add(nb)
              queue.push(nb)
              if (patchTris.size >= maxVisited) break
            }
          }
          corner = vTriNext[corner]
        }
        if (patchTris.size >= maxVisited) break
      }
    }

    const adj = new Map<number, number[]>()
    const addAdj = (a: number, b: number) => {
      let arr = adj.get(a)
      if (!arr) {
        arr = []
        adj.set(a, arr)
      }
      if (!arr.includes(b)) arr.push(b)
    }

    for (const cur of patchTris) {
      const o = cur * 3
      for (let k = 0; k < 3; k++) {
        const a = triVerts[o + k]
        const b = triVerts[o + ((k + 1) % 3)]
        let corner = vTriHead[a]
        while (corner !== -1) {
          const nb = (corner / 3) | 0
          if (nb !== cur && !patchTris.has(nb)) {
            const no = nb * 3
            const na = triVerts[no], nbv = triVerts[no + 1], nc = triVerts[no + 2]
            if (na === b || nbv === b || nc === b) {
              const wnx = triNormals[no], wny = triNormals[no + 1], wnz = triNormals[no + 2]
              const sameCont =
                wnx * nCont.x + wny * nCont.y + wnz * nCont.z >= COPLANAR_PATCH_COS
              const outDot =
                wnx * outwardTangent.x +
                wny * outwardTangent.y +
                wnz * outwardTangent.z
              if (!sameCont && outDot < -0.02) {
                addAdj(a, b)
                addAdj(b, a)
              }
            }
          }
          corner = vTriNext[corner]
        }
      }
    }

    if (!adj.has(vertId)) return undefined
    const origin = new THREE.Vector3(
      weldedPos[vertId * 3],
      weldedPos[vertId * 3 + 1],
      weldedPos[vertId * 3 + 2]
    )
    const points2D: Array<[number, number]> = [[0, 0]]
    const visited = new Set<number>([vertId])
    let curV = vertId
    let curY = 0
    for (let step = 0; step < 512; step++) {
      const nbs = adj.get(curV)
      if (!nbs) break
      let bestV = -1
      let bestDy = Infinity
      let bestX = 0
      let bestY = 0
      for (const nb of nbs) {
        if (visited.has(nb)) continue
        const dx = weldedPos[nb * 3] - origin.x
        const dy = weldedPos[nb * 3 + 1] - origin.y
        const dz = weldedPos[nb * 3 + 2] - origin.z
        const x2 = dx * outwardTangent.x + dy * outwardTangent.y + dz * outwardTangent.z
        const y2 = dx * uStop.x + dy * uStop.y + dz * uStop.z
        const adv = y2 - curY
        if (adv > 1e-4 && adv < bestDy) {
          bestDy = adv
          bestV = nb
          bestX = x2
          bestY = y2
        }
      }
      if (bestV === -1) break
      visited.add(bestV)
      points2D.push([bestX, bestY])
      curV = bestV
      curY = bestY
    }

    if (points2D.length < 2) return undefined
    let maxAbsX = 0
    for (const [x2] of points2D) {
      if (Math.abs(x2) > maxAbsX) maxAbsX = Math.abs(x2)
    }
    if (maxAbsX <= 1e-3) return undefined
    return {
      origin,
      outDir: outwardTangent.clone(),
      downDir: uStop.clone(),
      extrudeDir: nStop.clone(),
      points2D,
    }
  }

  // Helper to classify open chain endpoint ("free" vs "wall") and compute slope overhang / endpoint clip planes
  const classifyEndpoint = (
    vertId: number,
    outwardTangent: THREE.Vector3,
    segDir: THREE.Vector3,
    nL: THREE.Vector3,
    nR: THREE.Vector3,
    sign: BevelEdgeSign
  ): {
    endType: BevelEndpointType
    slopeRatio: number
    clipPlanes: BevelClipPlane[]
    continuingSide: "L" | "R" | "both" | "none"
  } => {
    const vx = weldedPos[vertId * 3]
    const vy = weldedPos[vertId * 3 + 1]
    const vz = weldedPos[vertId * 3 + 2]
    const bisector = nL.clone().add(nR)
    if (bisector.lengthSq() < 1e-8) {
      return { endType: "free", slopeRatio: 0, clipPlanes: [], continuingSide: "none" }
    }
    bisector.normalize()
    const uL = new THREE.Vector3().crossVectors(nL, segDir)
    if (uL.lengthSq() > 1e-10) uL.normalize()
    const uR = new THREE.Vector3().crossVectors(segDir, nR)
    if (uR.lengthSq() > 1e-10) uR.normalize()

    let isWall = false
    let hasContinuingL = false
    let hasContinuingR = false
    let hasOutwardSlope = false
    let maxSlopeRatio = 0
    const freeClipPlanes: BevelClipPlane[] = []

    // Iterate ALL incident triangles without early return so every relevant clip plane is collected
    let corner = vTriHead[vertId]
    while (corner !== -1) {
      const t = (corner / 3) | 0
      const o = t * 3
      const tnx = triNormals[o], tny = triNormals[o + 1], tnz = triNormals[o + 2]
      const sameAsL = tnx * nL.x + tny * nL.y + tnz * nL.z > COPLANAR_PATCH_COS
      const sameAsR = tnx * nR.x + tny * nR.y + tnz * nR.z > COPLANAR_PATCH_COS

      if (sign === "convex" && (sameAsL || sameAsR)) {
        // Check whether either adjacent face continues past this endpoint along +outwardTangent
        const others: number[] = []
        for (let k = 0; k < 3; k++) {
          const ov = triVerts[o + k]
          if (ov !== vertId) others.push(ov)
        }
        if (others.length === 2) {
          const a = others[0] * 3
          const b = others[1] * 3
          const uCheck = sameAsL ? uL : uR
          if (
            isRayInsideVertexTriangle(
              vx, vy, vz,
              weldedPos[a], weldedPos[a + 1], weldedPos[a + 2],
              weldedPos[b], weldedPos[b + 1], weldedPos[b + 2],
              outwardTangent,
              uCheck
            )
          ) {
            if (sameAsL) hasContinuingL = true
            if (sameAsR) hasContinuingR = true
          }
        }
      } else if (!sameAsL && !sameAsR) {
        const outDot =
          tnx * outwardTangent.x +
          tny * outwardTangent.y +
          tnz * outwardTangent.z
        if (sign === "convex") {
          if (outDot < -0.1) {
            isWall = true
          }
          if (outDot > 0.05) {
            hasOutwardSlope = true
            const inL = -(uL.x * tnx + uL.y * tny + uL.z * tnz)
            const inR = -(uR.x * tnx + uR.y * tny + uR.z * tnz)
            const need = Math.max(0, inL, inR) / outDot
            if (need > maxSlopeRatio) {
              maxSlopeRatio = Math.min(3.0, need)
            }
          }
          for (let k = 0; k < 3; k++) {
            const ov = triVerts[o + k]
            if (ov === vertId) continue
            const dx = weldedPos[ov * 3] - vx
            const dy = weldedPos[ov * 3 + 1] - vy
            const dz = weldedPos[ov * 3 + 2] - vz
            const projBis = dx * bisector.x + dy * bisector.y + dz * bisector.z
            const projOut = dx * outwardTangent.x + dy * outwardTangent.y + dz * outwardTangent.z
            if (projBis > 0.05 && projOut > -0.15) {
              isWall = true
            }
          }
        } else {
          // Concave edge meeting a sloped/free face facing outwardTangent: record ALL clip planes
          if (outDot > 0.05 && outDot < 0.999) {
            const nVec = new THREE.Vector3(tnx, tny, tnz).normalize()
            freeClipPlanes.push({
              normal: nVec,
              originOffset: nVec.x * vx + nVec.y * vy + nVec.z * vz,
            })
            const inL = -(uL.x * tnx + uL.y * tny + uL.z * tnz)
            const inR = -(uR.x * tnx + uR.y * tny + uR.z * tnz)
            const need = Math.max(0, inL, inR) / outDot
            if (need > maxSlopeRatio) {
              maxSlopeRatio = Math.min(3.0, need)
            }
          }
          // Concave edge meeting an angled wall facing opposite to outwardTangent: compute slope overhang
          if (outDot < -0.05) {
            const inL = uL.x * tnx + uL.y * tny + uL.z * tnz
            const inR = uR.x * tnx + uR.y * tny + uR.z * tnz
            const need = Math.max(0, inL, inR) / Math.abs(outDot)
            if (need > maxSlopeRatio) {
              maxSlopeRatio = Math.min(3.0, need)
            }
          }
          for (let k = 0; k < 3; k++) {
            const ov = triVerts[o + k]
            if (ov === vertId) continue
            const dx = weldedPos[ov * 3] - vx
            const dy = weldedPos[ov * 3 + 1] - vy
            const dz = weldedPos[ov * 3 + 2] - vz
            const projBis = dx * bisector.x + dy * bisector.y + dz * bisector.z
            if (outDot < -0.2 && projBis > 0.05) {
              isWall = true
            }
          }
        }
      }
      corner = vTriNext[corner]
    }

    if (sign === "convex") {
      const hasContinuingCoplanar = hasContinuingL || hasContinuingR
      const continuingSide: "L" | "R" | "both" | "none" =
        hasContinuingL && hasContinuingR
          ? "both"
          : hasContinuingL
            ? "L"
            : hasContinuingR
              ? "R"
              : "none"
      // A continuing coplanar face indicates a non-free junction (notch/step/slot) UNLESS
      // the adjacent end actually drops away outward (e.g. meeting a prior convex fillet/chamfer).
      if (hasContinuingCoplanar && !hasOutwardSlope) {
        isWall = true
      }
      if (isWall) {
        return {
          endType: "wall",
          slopeRatio: 0,
          clipPlanes: [],
          continuingSide,
        }
      }
      return {
        endType: "free",
        slopeRatio: maxSlopeRatio,
        clipPlanes: [],
        continuingSide,
      }
    }
    if (isWall) {
      return { endType: "wall", slopeRatio: maxSlopeRatio, clipPlanes: [], continuingSide: "none" }
    }
    return {
      endType: "free",
      slopeRatio: maxSlopeRatio,
      clipPlanes: dedupeClipPlanes(freeClipPlanes),
      continuingSide: "none",
    }
  }

  for (let i = 0; i < segments.length; i++) {
    if (segUsed[i]) continue
    segUsed[i] = 1
    const seed = segments[i]
    const ordered: Array<ReturnType<typeof getOrientedSeg>> = [
      getOrientedSeg(i, seed.vStart),
    ]

    // Extend forward
    while (true) {
      const tail = ordered[ordered.length - 1]
      if (tail.toVert === ordered[0].fromVert) break
      const next = findSmoothNext(tail.toVert, tail.dir, tail.nL, tail.nR, seed.sign)
      if (next === -1) break
      segUsed[next] = 1
      ordered.push(getOrientedSeg(next, tail.toVert))
    }

    // Extend backward if not already closed
    while (ordered[ordered.length - 1].toVert !== ordered[0].fromVert) {
      const head = ordered[0]
      const negDir = head.dir.clone().negate()
      const prev = findSmoothNext(head.fromVert, negDir, head.nR, head.nL, seed.sign)
      if (prev === -1) break
      segUsed[prev] = 1
      const rev = getOrientedSeg(prev, head.fromVert)
      // Reverse `rev` so it points into head.fromVert
      ordered.unshift({
        segIdx: rev.segIdx,
        id: rev.id,
        fromVert: rev.toVert,
        toVert: rev.fromVert,
        dir: rev.dir.clone().negate(),
        nL: rev.nR,
        nR: rev.nL,
        triL: rev.triR,
        triR: rev.triL,
        sign: rev.sign,
        lengthMm: rev.lengthMm,
      })
    }

    const closed = ordered.length >= 3 && ordered[ordered.length - 1].toVert === ordered[0].fromVert
    const vertexIds: number[] = []
    const points: THREE.Vector3[] = []
    const segNormalsL: THREE.Vector3[] = []
    const segNormalsR: THREE.Vector3[] = []
    const segTriL: number[] = []
    const segTriR: number[] = []
    const segmentIds: string[] = []
    let totalLengthMm = 0

    for (let k = 0; k < ordered.length; k++) {
      const item = ordered[k]
      vertexIds.push(item.fromVert)
      points.push(
        new THREE.Vector3(
          weldedPos[item.fromVert * 3],
          weldedPos[item.fromVert * 3 + 1],
          weldedPos[item.fromVert * 3 + 2]
        )
      )
      segNormalsL.push(item.nL.clone())
      segNormalsR.push(item.nR.clone())
      segTriL.push(item.triL)
      segTriR.push(item.triR)
      segmentIds.push(item.id)
      totalLengthMm += item.lengthMm
    }
    if (!closed) {
      const lastVert = ordered[ordered.length - 1].toVert
      vertexIds.push(lastVert)
      points.push(
        new THREE.Vector3(
          weldedPos[lastVert * 3],
          weldedPos[lastVert * 3 + 1],
          weldedPos[lastVert * 3 + 2]
        )
      )
    }

    const { kind, minCurvatureRadiusMm } = classifyChainGeometry(
      points,
      ordered,
      closed
    )

    const maxSafeSizeMm =
      Number.isFinite(minCurvatureRadiusMm) &&
      (kind === "circle" || seed.sign === "concave")
        ? Math.max(0.15, minCurvatureRadiusMm * 0.9)
        : Infinity

    let startEndType: BevelEndpointType = "free"
    let endEndType: BevelEndpointType = "free"
    let startSlopeRatio = 0
    let endSlopeRatio = 0
    let startWallProfile: BevelEndWallProfile | undefined
    let endWallProfile: BevelEndWallProfile | undefined
    let startClipPlanes: BevelClipPlane[] = []
    let endClipPlanes: BevelClipPlane[] = []
    let lateralClipPlanes: BevelClipPlane[] = []
    if (!closed) {
      const first = ordered[0]
      const last = ordered[ordered.length - 1]
      const startOutDir = first.dir.clone().negate()
      const startInfo = classifyEndpoint(
        first.fromVert,
        startOutDir,
        first.dir,
        first.nL,
        first.nR,
        seed.sign
      )
      startEndType = startInfo.endType
      startSlopeRatio = startInfo.slopeRatio
      startClipPlanes = startInfo.clipPlanes
      if (seed.sign === "convex" && startInfo.endType === "wall") {
        if (startInfo.continuingSide === "L") {
          const uR0 = new THREE.Vector3().crossVectors(first.dir, first.nR)
          if (uR0.lengthSq() > 1e-10) uR0.normalize()
          startWallProfile = extractEndWallProfile(
            first.fromVert,
            first.triR,
            first.nR,
            first.nL,
            startOutDir,
            uR0
          )
        } else if (startInfo.continuingSide === "R") {
          const uL0 = new THREE.Vector3().crossVectors(first.nL, first.dir)
          if (uL0.lengthSq() > 1e-10) uL0.normalize()
          startWallProfile = extractEndWallProfile(
            first.fromVert,
            first.triL,
            first.nL,
            first.nR,
            startOutDir,
            uL0
          )
        }
      }

      const endInfo = classifyEndpoint(
        last.toVert,
        last.dir,
        last.dir,
        last.nL,
        last.nR,
        seed.sign
      )
      endEndType = endInfo.endType
      endSlopeRatio = endInfo.slopeRatio
      endClipPlanes = endInfo.clipPlanes
      if (seed.sign === "convex" && endInfo.endType === "wall") {
        if (endInfo.continuingSide === "L") {
          const uRLast = new THREE.Vector3().crossVectors(last.dir, last.nR)
          if (uRLast.lengthSq() > 1e-10) uRLast.normalize()
          endWallProfile = extractEndWallProfile(
            last.toVert,
            last.triR,
            last.nR,
            last.nL,
            last.dir,
            uRLast
          )
        } else if (endInfo.continuingSide === "R") {
          const uLLast = new THREE.Vector3().crossVectors(last.nL, last.dir)
          if (uLLast.lengthSq() > 1e-10) uLLast.normalize()
          endWallProfile = extractEndWallProfile(
            last.toVert,
            last.triL,
            last.nL,
            last.nR,
            last.dir,
            uLLast
          )
        }
      }
    }

    // Determine consistent longitudinal axis for slab-clipped face extents & rising-wall detection
    const spanAxis =
      !closed && points.length >= 2
        ? points[points.length - 1].clone().sub(points[0])
        : null
    let isStraightChain = false
    if (spanAxis && spanAxis.lengthSq() > 1e-8) {
      spanAxis.normalize()
      isStraightChain = ordered.every((item) => item.dir.dot(spanAxis) > 0.99)
    }
    let spanMin: number | undefined
    let spanMax: number | undefined
    if (isStraightChain && spanAxis) {
      spanMin = Infinity
      spanMax = -Infinity
      for (const p of points) {
        const s = p.dot(spanAxis)
        if (s < spanMin) spanMin = s
        if (s > spanMax) spanMax = s
      }
    }

    // For concave chains, compute coplanar face extent clip planes along any consistent uL/uR direction
    // so oversized fillets/chamfers are trimmed flush with the top of walls or edges of shelves.
    if (ordered.length > 0) {
      const uL0 = new THREE.Vector3().crossVectors(ordered[0].nL, ordered[0].dir)
      const uR0 = new THREE.Vector3().crossVectors(ordered[0].dir, ordered[0].nR)
      const uLValid = uL0.lengthSq() > 1e-10
      const uRValid = uR0.lengthSq() > 1e-10
      if (uLValid) uL0.normalize()
      if (uRValid) uR0.normalize()

      let consistentL = uLValid
      let consistentR = uRValid
      for (let k = 1; k < ordered.length; k++) {
        const item = ordered[k]
        if (consistentL) {
          const uk = new THREE.Vector3().crossVectors(item.nL, item.dir)
          if (uk.lengthSq() <= 1e-10 || uk.normalize().dot(uL0) < 0.99) {
            consistentL = false
          }
        }
        if (consistentR) {
          const uk = new THREE.Vector3().crossVectors(item.dir, item.nR)
          if (uk.lengthSq() <= 1e-10 || uk.normalize().dot(uR0) < 0.99) {
            consistentR = false
          }
        }
        if (!consistentL && !consistentR) break
      }

      if (seed.sign === "concave") {
        if (consistentL) {
          let minLimitL = Infinity
          for (let k = 0; k < ordered.length; k++) {
            const lim = computeCoplanarMaxProj(
              ordered[k].triL,
              ordered[k].nL,
              uL0,
              isStraightChain && spanAxis ? spanAxis : undefined,
              spanMin,
              spanMax
            )
            if (lim < minLimitL) minLimitL = lim
          }
          if (Number.isFinite(minLimitL)) {
            lateralClipPlanes.push({ normal: uL0, originOffset: minLimitL })
          }
        }
        if (consistentR) {
          let minLimitR = Infinity
          for (let k = 0; k < ordered.length; k++) {
            const lim = computeCoplanarMaxProj(
              ordered[k].triR,
              ordered[k].nR,
              uR0,
              isStraightChain && spanAxis ? spanAxis : undefined,
              spanMin,
              spanMax
            )
            if (lim < minLimitR) minLimitR = lim
          }
          if (Number.isFinite(minLimitR)) {
            lateralClipPlanes.push({ normal: uR0, originOffset: minLimitR })
          }
        }
        lateralClipPlanes = dedupeClipPlanes(lateralClipPlanes)
      } else if (
        isStraightChain &&
        spanAxis &&
        spanMin !== undefined &&
        spanMax !== undefined
      ) {
        // Straight convex chains: detect rising concave walls so oversized bevels stop flush instead of undercutting
        if (consistentL) {
          lateralClipPlanes.push(
            ...computeRisingWallClipPlanes(
              ordered[0].triL,
              ordered[0].nL,
              uL0,
              points[0],
              spanAxis,
              spanMin,
              spanMax
            )
          )
        }
        if (consistentR) {
          lateralClipPlanes.push(
            ...computeRisingWallClipPlanes(
              ordered[0].triR,
              ordered[0].nR,
              uR0,
              points[0],
              spanAxis,
              spanMin,
              spanMax
            )
          )
        }
        lateralClipPlanes = dedupeClipPlanes(lateralClipPlanes)
      }
    }

    const concaveClipPlanes =
      seed.sign === "concave"
        ? dedupeClipPlanes([...lateralClipPlanes, ...startClipPlanes, ...endClipPlanes])
        : []

    const chainId = `chain_${chains.length}`
    for (const item of ordered) {
      segments[item.segIdx].chainId = chainId
    }

    chains.push({
      id: chainId,
      kind,
      sign: seed.sign,
      closed,
      vertexIds,
      points,
      segNormalsL,
      segNormalsR,
      segTriL,
      segTriR,
      segmentIds,
      totalLengthMm,
      minCurvatureRadiusMm,
      maxSafeSizeMm,
      startEndType,
      endEndType,
      startSlopeRatio,
      endSlopeRatio,
      startWallProfile,
      endWallProfile,
      startClipPlanes: startClipPlanes.length > 0 ? startClipPlanes : undefined,
      endClipPlanes: endClipPlanes.length > 0 ? endClipPlanes : undefined,
      lateralClipPlanes: lateralClipPlanes.length > 0 ? lateralClipPlanes : undefined,
      concaveClipPlanes: concaveClipPlanes.length > 0 ? concaveClipPlanes : undefined,
    })
  }

  const segmentMap = new Map<string, BevelSharpSegment>()
  for (const s of segments) segmentMap.set(s.id, s)
  const chainMap = new Map<string, BevelEdgeChain>()
  const chainIdxMap = new Map<string, number>()
  for (let i = 0; i < chains.length; i++) {
    chainMap.set(chains[i].id, chains[i])
    chainIdxMap.set(chains[i].id, i)
  }

  // 8. Pre-pack flat pick buffers (one entry per sharp segment)
  const pickSegmentCount = segments.length
  const pickPositions = new Float32Array(pickSegmentCount * 6)
  const pickNormalsA = new Float32Array(pickSegmentCount * 3)
  const pickNormalsB = new Float32Array(pickSegmentCount * 3)
  const pickChainIndex = new Int32Array(pickSegmentCount)
  const pickSegmentIndex = new Int32Array(pickSegmentCount)

  for (let i = 0; i < pickSegmentCount; i++) {
    const s = segments[i]
    const p6 = i * 6
    pickPositions[p6] = s.start.x
    pickPositions[p6 + 1] = s.start.y
    pickPositions[p6 + 2] = s.start.z
    pickPositions[p6 + 3] = s.end.x
    pickPositions[p6 + 4] = s.end.y
    pickPositions[p6 + 5] = s.end.z
    const n3 = i * 3
    pickNormalsA[n3] = s.normalL.x
    pickNormalsA[n3 + 1] = s.normalL.y
    pickNormalsA[n3 + 2] = s.normalL.z
    pickNormalsB[n3] = s.normalR.x
    pickNormalsB[n3 + 1] = s.normalR.y
    pickNormalsB[n3 + 2] = s.normalR.z
    pickChainIndex[i] = chainIdxMap.get(s.chainId) ?? -1
    pickSegmentIndex[i] = i
  }

  // 9. Face-loop lookup (coplanar flood-fill on incident face -> all bordering same-sign chains)
  const triToChains = new Map<number, Set<string>>()
  const registerTriChain = (tri: number, cid: string) => {
    let set = triToChains.get(tri)
    if (!set) {
      set = new Set()
      triToChains.set(tri, set)
    }
    set.add(cid)
  }
  for (const ch of chains) {
    for (let k = 0; k < ch.segTriL.length; k++) {
      registerTriChain(ch.segTriL[k], ch.id)
      registerTriChain(ch.segTriR[k], ch.id)
    }
  }

  const floodCoplanarChains = (seedTri: number, targetSign: BevelEdgeSign): string[] => {
    if (seedTri < 0 || seedTri >= triCount) return []
    const snx = triNormals[seedTri * 3]
    const sny = triNormals[seedTri * 3 + 1]
    const snz = triNormals[seedTri * 3 + 2]
    const visited = new Uint8Array(triCount)
    const queue = new Int32Array(triCount)
    let qH = 0
    let qT = 0
    visited[seedTri] = 1
    queue[qT++] = seedTri
    const foundChains = new Set<string>()

    while (qH < qT) {
      const cur = queue[qH++]
      const linked = triToChains.get(cur)
      if (linked) {
        for (const cid of linked) {
          const ch = chainMap.get(cid)
          if (ch && ch.sign === targetSign) foundChains.add(cid)
        }
      }
      const o = cur * 3
      for (let k = 0; k < 3; k++) {
        let corner = vTriHead[triVerts[o + k]]
        while (corner !== -1) {
          const nb = (corner / 3) | 0
          if (!visited[nb]) {
            const n3 = nb * 3
            if (snx * triNormals[n3] + sny * triNormals[n3 + 1] + snz * triNormals[n3 + 2] >= COPLANAR_PATCH_COS) {
              visited[nb] = 1
              queue[qT++] = nb
            }
          }
          corner = vTriNext[corner]
        }
      }
    }
    return Array.from(foundChains)
  }

  const filterConnectedLoop = (chainIds: string[], startId: string): string[] => {
    if (chainIds.length <= 1) return chainIds
    const allowed = new Set(chainIds)
    if (!allowed.has(startId)) return [startId]
    const vertToChains = new Map<number, string[]>()
    for (const cid of chainIds) {
      const c = chainMap.get(cid)
      if (!c || c.vertexIds.length === 0) continue
      const v0 = c.vertexIds[0]
      const v1 = c.vertexIds[c.vertexIds.length - 1]
      const arr0 = vertToChains.get(v0)
      if (arr0) arr0.push(cid)
      else vertToChains.set(v0, [cid])
      if (v1 !== v0) {
        const arr1 = vertToChains.get(v1)
        if (arr1) arr1.push(cid)
        else vertToChains.set(v1, [cid])
      }
    }
    const visited = new Set<string>([startId])
    const q = [startId]
    for (let i = 0; i < q.length; i++) {
      const c = chainMap.get(q[i])
      if (!c || c.vertexIds.length === 0) continue
      const endpoints = [c.vertexIds[0], c.vertexIds[c.vertexIds.length - 1]]
      for (const vid of endpoints) {
        const nbs = vertToChains.get(vid)
        if (!nbs) continue
        for (const nb of nbs) {
          if (!visited.has(nb) && allowed.has(nb)) {
            visited.add(nb)
            q.push(nb)
          }
        }
      }
    }
    return q
  }

  const getFaceLoopChainIds = (
    chainId: string,
    preferredNormal?: THREE.Vector3
  ): string[] => {
    const ch = chainMap.get(chainId)
    if (!ch) return []
    if (ch.closed) return [ch.id]
    const loopL = filterConnectedLoop(
      floodCoplanarChains(ch.segTriL[0], ch.sign),
      ch.id
    )
    const loopR = filterConnectedLoop(
      floodCoplanarChains(ch.segTriR[0], ch.sign),
      ch.id
    )
    if (loopL.length >= 2 && loopR.length >= 2) {
      if (preferredNormal) {
        const dotL = ch.segNormalsL[0].dot(preferredNormal)
        const dotR = ch.segNormalsR[0].dot(preferredNormal)
        if (Math.abs(dotL - dotR) > 0.05) {
          return dotL >= dotR ? loopL : loopR
        }
      }
      return loopL.length <= loopR.length ? loopL : loopR
    }
    if (loopL.length >= 2) return loopL
    if (loopR.length >= 2) return loopR
    return [ch.id]
  }

  return {
    tooDense: false,
    triCount,
    sharpSegmentCount: segments.length,
    scale,
    flipped,
    weldedPos,
    weldedCount,
    segments,
    segmentMap,
    chains,
    chainMap,
    pickPositions,
    pickNormalsA,
    pickNormalsB,
    pickChainIndex,
    pickSegmentIndex,
    pickSegmentCount,
    getFaceLoopChainIds,
  }
}

function classifyChainGeometry(
  points: THREE.Vector3[],
  ordered: Array<{ dir: THREE.Vector3; lengthMm: number }>,
  closed: boolean
): { kind: BevelChainKind; minCurvatureRadiusMm: number } {
  if (!closed && ordered.length === 1) {
    return { kind: "line", minCurvatureRadiusMm: Infinity }
  }

  // Estimate minimum discrete local curvature radius along consecutive segment pairs
  let minRadius = Infinity
  const segCount = ordered.length
  const pairCount = closed ? segCount : segCount - 1
  for (let i = 0; i < pairCount; i++) {
    const a = ordered[i]
    const b = ordered[(i + 1) % segCount]
    const cosTurn = Math.max(-1, Math.min(1, a.dir.dot(b.dir)))
    const turn = Math.acos(cosTurn)
    if (turn > 1e-3) {
      const avgLen = 0.5 * (a.lengthMm + b.lengthMm)
      const r = avgLen / (2 * Math.sin(turn * 0.5))
      if (r < minRadius) minRadius = r
    }
  }

  // Check if planar & circular
  if (points.length >= 4) {
    const centroid = new THREE.Vector3()
    for (const p of points) centroid.add(p)
    centroid.multiplyScalar(1 / points.length)

    // Estimate plane normal from first non-collinear triplet
    const planeNormal = new THREE.Vector3()
    for (let i = 0; i < segCount - 1; i++) {
      const c = new THREE.Vector3().crossVectors(ordered[i].dir, ordered[i + 1].dir)
      if (c.lengthSq() > 1e-6) {
        planeNormal.copy(c).normalize()
        break
      }
    }

    if (planeNormal.lengthSq() > 0.5) {
      let maxPlaneDev = 0
      for (const p of points) {
        const dev = Math.abs(p.clone().sub(centroid).dot(planeNormal))
        if (dev > maxPlaneDev) maxPlaneDev = dev
      }

      if (maxPlaneDev <= 0.08) {
        if (closed && points.length >= 8) {
          let sumR = 0
          for (const p of points) sumR += p.distanceTo(centroid)
          const meanR = sumR / points.length
          let maxRDev = 0
          for (const p of points) {
            const dev = Math.abs(p.distanceTo(centroid) - meanR)
            if (dev > maxRDev) maxRDev = dev
          }
          if (meanR > 0.1 && maxRDev <= Math.max(0.06, meanR * 0.02)) {
            return { kind: "circle", minCurvatureRadiusMm: meanR }
          }
        } else if (!closed && points.length >= 4) {
          // 3-point circle fit on start, mid, end
          const p0 = points[0]
          const pm = points[Math.floor(points.length / 2)]
          const p1 = points[points.length - 1]
          const u = p1.clone().sub(p0)
          const uLen = u.length()
          if (uLen > 0.1) {
            const center = circumcenter3D(p0, pm, p1)
            if (center) {
              const fitR = center.distanceTo(p0)
              let maxRDev = 0
              for (const p of points) {
                const dev = Math.abs(p.distanceTo(center) - fitR)
                if (dev > maxRDev) maxRDev = dev
              }
              if (fitR > 0.1 && maxRDev <= Math.max(0.06, fitR * 0.025)) {
                return { kind: "arc", minCurvatureRadiusMm: fitR }
              }
            }
          }
        }
      }
    }
  }

  return { kind: "curve", minCurvatureRadiusMm: minRadius }
}

function circumcenter3D(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3
): THREE.Vector3 | null {
  const ab = b.clone().sub(a)
  const ac = c.clone().sub(a)
  const abXac = new THREE.Vector3().crossVectors(ab, ac)
  const denom = 2 * abXac.lengthSq()
  if (denom < 1e-8) return null
  const term1 = new THREE.Vector3().crossVectors(abXac, ab).multiplyScalar(ac.lengthSq())
  const term2 = new THREE.Vector3().crossVectors(ac, abXac).multiplyScalar(ab.lengthSq())
  return a.clone().add(term1.add(term2).divideScalar(denom))
}

function unscalePoint(p: THREE.Vector3, scale: Scale3): [number, number, number] {
  return [
    Math.round((p.x / scale.sx) * 1e4) / 1e4,
    Math.round((p.y / scale.sy) * 1e4) / 1e4,
    Math.round((p.z / scale.sz) * 1e4) / 1e4,
  ]
}

function unscaleNormal(n: THREE.Vector3, scale: Scale3): [number, number, number] {
  const v = new THREE.Vector3(n.x * scale.sx, n.y * scale.sy, n.z * scale.sz)
  if (v.lengthSq() > 1e-12) v.normalize()
  return [
    Math.round(v.x * 1e4) / 1e4,
    Math.round(v.y * 1e4) / 1e4,
    Math.round(v.z * 1e4) / 1e4,
  ]
}

/**
 * Converts a resolved chain in `BevelTopology` into a persistent local-space
 * `BevelEdgeDescriptor` that survives scale changes, Undo/Redo, and reload.
 */
export function chainToDescriptor(
  chain: BevelEdgeChain,
  scale: Scale3
): BevelEdgeDescriptor {
  const mid = new THREE.Vector3()
  if (chain.closed) {
    for (const p of chain.points) mid.add(p)
    mid.multiplyScalar(1 / Math.max(1, chain.points.length))
  } else {
    const midIdx = Math.floor(chain.points.length / 2)
    if (chain.points.length === 2) {
      mid.addVectors(chain.points[0], chain.points[1]).multiplyScalar(0.5)
    } else {
      mid.copy(chain.points[midIdx])
    }
  }
  const avgNL = new THREE.Vector3()
  const avgNR = new THREE.Vector3()
  for (let i = 0; i < chain.segNormalsL.length; i++) {
    avgNL.add(chain.segNormalsL[i])
    avgNR.add(chain.segNormalsR[i])
  }
  if (avgNL.lengthSq() > 1e-8) avgNL.normalize()
  else avgNL.copy(chain.segNormalsL[0] ?? new THREE.Vector3(0, 0, 1))
  if (avgNR.lengthSq() > 1e-8) avgNR.normalize()
  else avgNR.copy(chain.segNormalsR[0] ?? new THREE.Vector3(1, 0, 0))

  return {
    mid: unscalePoint(mid, scale),
    start: unscalePoint(chain.points[0], scale),
    end: unscalePoint(chain.points[chain.points.length - 1], scale),
    normalA: unscaleNormal(avgNL, scale),
    normalB: unscaleNormal(avgNR, scale),
    closed: chain.closed,
    sign: chain.sign,
    kind: chain.kind,
  }
}

/**
 * Converts a single merged segment into a persistent local-space descriptor.
 */
export function segmentToDescriptor(
  seg: BevelSharpSegment,
  scale: Scale3
): BevelEdgeDescriptor {
  const mid = new THREE.Vector3().addVectors(seg.start, seg.end).multiplyScalar(0.5)
  return {
    mid: unscalePoint(mid, scale),
    start: unscalePoint(seg.start, scale),
    end: unscalePoint(seg.end, scale),
    normalA: unscaleNormal(seg.normalL, scale),
    normalB: unscaleNormal(seg.normalR, scale),
    closed: false,
    sign: seg.sign,
    kind: "line",
  }
}

/**
 * Checks whether a pair of face normals `(nL, nR)` in scaled local mm space
 * matches the saved unscaled descriptor normals `(normalA, normalB)` (in either order).
 */
export function normalsMatchDescriptor(
  nL: THREE.Vector3,
  nR: THREE.Vector3,
  desc: BevelEdgeDescriptor,
  scale: Scale3,
  minDot = 0.7
): boolean {
  if (!desc.normalA || !desc.normalB) return true
  const sA = new THREE.Vector3(
    desc.normalA[0] / scale.sx,
    desc.normalA[1] / scale.sy,
    desc.normalA[2] / scale.sz
  )
  const sB = new THREE.Vector3(
    desc.normalB[0] / scale.sx,
    desc.normalB[1] / scale.sy,
    desc.normalB[2] / scale.sz
  )
  if (sA.lengthSq() <= 1e-12 || sB.lengthSq() <= 1e-12) return true
  sA.normalize()
  sB.normalize()
  const direct = nL.dot(sA) >= minDot && nR.dot(sB) >= minDot
  const swapped = nL.dot(sB) >= minDot && nR.dot(sA) >= minDot
  return direct || swapped
}

/**
 * Looser face-normal check for stage-2+ subsegment matching where one adjacent
 * face may already have been beveled while the other stays intact.
 */
export function normalsMatchSubsegment(
  nL: THREE.Vector3,
  nR: THREE.Vector3,
  desc: BevelEdgeDescriptor,
  scale: Scale3
): boolean {
  if (!desc.normalA || !desc.normalB) return true
  if (normalsMatchDescriptor(nL, nR, desc, scale, 0.65)) return true
  const sA = new THREE.Vector3(
    desc.normalA[0] / scale.sx,
    desc.normalA[1] / scale.sy,
    desc.normalA[2] / scale.sz
  )
  const sB = new THREE.Vector3(
    desc.normalB[0] / scale.sx,
    desc.normalB[1] / scale.sy,
    desc.normalB[2] / scale.sz
  )
  if (sA.lengthSq() <= 1e-12 || sB.lengthSq() <= 1e-12) return true
  sA.normalize()
  sB.normalize()
  const dLA = nL.dot(sA), dRB = nR.dot(sB)
  const dLB = nL.dot(sB), dRA = nR.dot(sA)
  const bestPair =
    Math.min(dLA, dRB) >= Math.min(dLB, dRA) ? [dLA, dRB] : [dLB, dRA]
  return Math.max(bestPair[0], bestPair[1]) >= 0.85 && Math.min(bestPair[0], bestPair[1]) >= 0.3
}

function chainAverageNormals(ch: BevelEdgeChain): { avgL: THREE.Vector3; avgR: THREE.Vector3 } {
  const avgL = new THREE.Vector3()
  const avgR = new THREE.Vector3()
  for (let i = 0; i < ch.segNormalsL.length; i++) {
    avgL.add(ch.segNormalsL[i])
    avgR.add(ch.segNormalsR[i])
  }
  if (avgL.lengthSq() > 1e-8) avgL.normalize()
  else avgL.copy(ch.segNormalsL[0] ?? new THREE.Vector3(0, 0, 1))
  if (avgR.lengthSq() > 1e-8) avgR.normalize()
  else avgR.copy(ch.segNormalsR[0] ?? new THREE.Vector3(1, 0, 0))
  return { avgL, avgR }
}

/**
 * Checks whether two open segments are collinear and overlap along their shared
 * infinite line (handles shortened sub-segments, extended super-segments, and
 * partial overlaps). Returns squared perpendicular distance at the overlap
 * midpoint, or `null` if they do not match within `maxPerpDistMm`.
 */
export function matchCollinearSegmentDistSq(
  segStart: THREE.Vector3,
  segEnd: THREE.Vector3,
  targetStart: THREE.Vector3,
  targetEnd: THREE.Vector3,
  maxPerpDistMm = 0.15
): number | null {
  const dx = targetEnd.x - targetStart.x
  const dy = targetEnd.y - targetStart.y
  const dz = targetEnd.z - targetStart.z
  const descLenSq = dx * dx + dy * dy + dz * dz
  if (descLenSq <= 1e-8) return null
  const descLen = Math.sqrt(descLenSq)
  const ux = dx / descLen
  const uy = dy / descLen
  const uz = dz / descLen

  const sx = segEnd.x - segStart.x
  const sy = segEnd.y - segStart.y
  const sz = segEnd.z - segStart.z
  const segLenSq = sx * sx + sy * sy + sz * sz
  if (segLenSq <= 1e-12) return null
  const segLen = Math.sqrt(segLenSq)

  if (Math.abs((sx * ux + sy * uy + sz * uz) / segLen) < 0.95) return null

  const p0 =
    (segStart.x - targetStart.x) * ux +
    (segStart.y - targetStart.y) * uy +
    (segStart.z - targetStart.z) * uz
  const p1 =
    (segEnd.x - targetStart.x) * ux +
    (segEnd.y - targetStart.y) * uy +
    (segEnd.z - targetStart.z) * uz

  const ovStart = Math.max(0, Math.min(p0, p1))
  const ovEnd = Math.min(descLen, Math.max(p0, p1))
  const overlap = ovEnd - ovStart
  const minOverlap = Math.min(0.1, descLen * 0.25, segLen * 0.25)
  if (overlap <= minOverlap) return null

  const ovMid = 0.5 * (ovStart + ovEnd)
  const span = p1 - p0
  const tSeg =
    Math.abs(span) > 1e-8
      ? Math.max(0, Math.min(1, (ovMid - p0) / span))
      : 0.5

  const rx = segStart.x + tSeg * sx - (targetStart.x + ovMid * ux)
  const ry = segStart.y + tSeg * sy - (targetStart.y + ovMid * uy)
  const rz = segStart.z + tSeg * sz - (targetStart.z + ovMid * uz)
  const distSq = rx * rx + ry * ry + rz * rz
  return distSq < maxPerpDistMm * maxPerpDistMm ? distSq : null
}

function minDistSqPointToClosedPolyline(
  pt: THREE.Vector3,
  pts: THREE.Vector3[]
): number {
  const n = pts.length
  if (n === 0) return Infinity
  if (n === 1) return pt.distanceToSquared(pts[0])
  let best = Infinity
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    const abx = b.x - a.x
    const aby = b.y - a.y
    const abz = b.z - a.z
    const abLenSq = abx * abx + aby * aby + abz * abz
    let t = 0
    if (abLenSq > 1e-12) {
      t =
        ((pt.x - a.x) * abx + (pt.y - a.y) * aby + (pt.z - a.z) * abz) /
        abLenSq
      if (t < 0) t = 0
      else if (t > 1) t = 1
    }
    const dx = pt.x - (a.x + abx * t)
    const dy = pt.y - (a.y + aby * t)
    const dz = pt.z - (a.z + abz * t)
    const dSq = dx * dx + dy * dy + dz * dz
    if (dSq < best) best = dSq
  }
  return best
}

/**
 * Matches a saved `BevelEdgeDescriptor` back to either a chain or a single segment
 * in `topology`. Returns `{ kind: "chain", chain }` or `{ kind: "segment", segment }`.
 */
export function resolveEdgeDescriptor(
  topology: BevelTopology,
  desc: BevelEdgeDescriptor,
  allowSubsegmentMatch = false
):
  | { target: "chain"; chain: BevelEdgeChain }
  | { target: "segment"; segment: BevelSharpSegment }
  | null {
  const { sx, sy, sz } = topology.scale
  const targetMid = new THREE.Vector3(desc.mid[0] * sx, desc.mid[1] * sy, desc.mid[2] * sz)
  const targetStart = new THREE.Vector3(desc.start[0] * sx, desc.start[1] * sy, desc.start[2] * sz)
  const targetEnd = new THREE.Vector3(desc.end[0] * sx, desc.end[1] * sy, desc.end[2] * sz)
  const hasDistinctStart = targetStart.distanceToSquared(targetMid) > 1e-6

  const tolSq = 0.25 * 0.25 // 0.25 mm tolerance in scaled space

  // 1. Try matching a full chain first (preferring face-normal agreement)
  let bestChain: BevelEdgeChain | null = null
  let bestChainDistSq = tolSq
  let bestChainFallback: BevelEdgeChain | null = null
  let bestChainFallbackDistSq = tolSq
  for (const ch of topology.chains) {
    if (ch.closed !== desc.closed) continue
    if (ch.sign !== desc.sign) continue
    let dMatch: number
    if (ch.closed) {
      const mid = new THREE.Vector3()
      for (const p of ch.points) mid.add(p)
      mid.multiplyScalar(1 / Math.max(1, ch.points.length))
      const dMid = mid.distanceToSquared(targetMid)
      const dLoop = hasDistinctStart
        ? minDistSqPointToClosedPolyline(targetStart, ch.points)
        : 0
      dMatch = Math.max(dMid, dLoop)
    } else {
      const p0 = ch.points[0]
      const p1 = ch.points[ch.points.length - 1]
      const dFwd = Math.max(p0.distanceToSquared(targetStart), p1.distanceToSquared(targetEnd))
      const dRev = Math.max(p0.distanceToSquared(targetEnd), p1.distanceToSquared(targetStart))
      const dEnd = Math.min(dFwd, dRev)
      // Include midpoint distance so open chains sharing endpoints (e.g. inner vs outer arcs)
      // are disambiguated properly.
      const mid =
        ch.points.length === 2
          ? new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5)
          : ch.points[Math.floor(ch.points.length / 2)]
      const dMid = mid.distanceToSquared(targetMid)
      dMatch = Math.max(dEnd, dMid)
    }
    if (dMatch >= Math.max(bestChainDistSq, bestChainFallbackDistSq)) continue
    const { avgL, avgR } = chainAverageNormals(ch)
    if (normalsMatchDescriptor(avgL, avgR, desc, topology.scale, 0.7)) {
      if (dMatch < bestChainDistSq) {
        bestChainDistSq = dMatch
        bestChain = ch
      }
    } else if (normalsMatchDescriptor(avgL, avgR, desc, topology.scale, 0.5)) {
      if (dMatch < bestChainFallbackDistSq) {
        bestChainFallbackDistSq = dMatch
        bestChainFallback = ch
      }
    }
  }
  if (bestChain) return { target: "chain", chain: bestChain }
  if (bestChainFallback) return { target: "chain", chain: bestChainFallback }

  // 2. Fallback: match a single segment (when user selected with "edge" scope)
  if (!desc.closed) {
    let bestSeg: BevelSharpSegment | null = null
    let bestSegDistSq = tolSq
    let bestSegFallback: BevelSharpSegment | null = null
    let bestSegFallbackDistSq = tolSq
    for (const seg of topology.segments) {
      if (seg.sign !== desc.sign) continue
      const dFwd = Math.max(
        seg.start.distanceToSquared(targetStart),
        seg.end.distanceToSquared(targetEnd)
      )
      const dRev = Math.max(
        seg.start.distanceToSquared(targetEnd),
        seg.end.distanceToSquared(targetStart)
      )
      const dEnd = Math.min(dFwd, dRev)
      if (dEnd >= Math.max(bestSegDistSq, bestSegFallbackDistSq)) continue
      if (normalsMatchDescriptor(seg.normalL, seg.normalR, desc, topology.scale, 0.7)) {
        if (dEnd < bestSegDistSq) {
          bestSegDistSq = dEnd
          bestSeg = seg
        }
      } else if (normalsMatchDescriptor(seg.normalL, seg.normalR, desc, topology.scale, 0.5)) {
        if (dEnd < bestSegFallbackDistSq) {
          bestSegFallbackDistSq = dEnd
          bestSegFallback = seg
        }
      }
    }
    if (bestSeg) return { target: "segment", segment: bestSeg }
    if (bestSegFallback) return { target: "segment", segment: bestSegFallback }
  }

  // 3. Sequential-stage fallback: match a shortened/extended/merged edge on a derived mesh
  if (allowSubsegmentMatch && !desc.closed) {
    let bestSeg: BevelSharpSegment | null = null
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
    if (bestSeg) {
      const parent = topology.chainMap.get(bestSeg.chainId)
      if (parent) return { target: "chain", chain: parent }
      return { target: "segment", segment: bestSeg }
    }
  }

  // 4. Sequential-stage fallback for closed loops whose centroid slightly shifted after stage 1
  if (allowSubsegmentMatch && desc.closed) {
    const maxShift = 2.0
    const maxShiftSq = maxShift * maxShift
    let bestClosed: BevelEdgeChain | null = null
    let bestClosedScore = maxShiftSq
    for (const ch of topology.chains) {
      if (!ch.closed || ch.sign !== desc.sign) continue
      const { avgL, avgR } = chainAverageNormals(ch)
      if (!normalsMatchDescriptor(avgL, avgR, desc, topology.scale, 0.7)) continue
      const mid = new THREE.Vector3()
      for (const p of ch.points) mid.add(p)
      mid.multiplyScalar(1 / Math.max(1, ch.points.length))
      const dMid = mid.distanceToSquared(targetMid)
      const dLoop = hasDistinctStart
        ? minDistSqPointToClosedPolyline(targetStart, ch.points)
        : 0
      const dSq = Math.max(dMid, dLoop)
      if (dSq < bestClosedScore) {
        bestClosedScore = dSq
        bestClosed = ch
      }
    }
    if (bestClosed) return { target: "chain", chain: bestClosed }
  }

  return null
}

/**
 * Wraps a single `BevelSharpSegment` as a 1-segment `BevelEdgeChain` so both
 * chains and single segments run through the exact same preview & CSG pipeline.
 */
export function segmentAsChain(
  seg: BevelSharpSegment,
  topology: BevelTopology
): BevelEdgeChain {
  const parent = topology.chainMap.get(seg.chainId)
  const pFirst = parent && !parent.closed ? parent.vertexIds[0] : -1
  const pLast =
    parent && !parent.closed ? parent.vertexIds[parent.vertexIds.length - 1] : -1

  let startEndType: BevelEndpointType = "wall"
  let endEndType: BevelEndpointType = "wall"
  let startSlopeRatio = 0
  let endSlopeRatio = 0
  let startWallProfile: BevelEndWallProfile | undefined
  let endWallProfile: BevelEndWallProfile | undefined
  let startClipPlanes: BevelClipPlane[] | undefined
  let endClipPlanes: BevelClipPlane[] | undefined

  if (parent) {
    if (seg.vStart === pFirst) {
      startEndType = parent.startEndType
      startSlopeRatio = parent.startSlopeRatio ?? 0
      startWallProfile = parent.startWallProfile
      startClipPlanes = parent.startClipPlanes
    } else if (seg.vStart === pLast) {
      startEndType = parent.endEndType
      startSlopeRatio = parent.endSlopeRatio ?? 0
      startWallProfile = parent.endWallProfile
      startClipPlanes = parent.endClipPlanes
    }
    if (seg.vEnd === pLast) {
      endEndType = parent.endEndType
      endSlopeRatio = parent.endSlopeRatio ?? 0
      endWallProfile = parent.endWallProfile
      endClipPlanes = parent.endClipPlanes
    } else if (seg.vEnd === pFirst) {
      endEndType = parent.startEndType
      endSlopeRatio = parent.startSlopeRatio ?? 0
      endWallProfile = parent.startWallProfile
      endClipPlanes = parent.startClipPlanes
    }
  } else {
    startEndType = "free"
    endEndType = "free"
  }

  return {
    id: seg.id,
    kind: "line",
    sign: seg.sign,
    closed: false,
    vertexIds: [seg.vStart, seg.vEnd],
    points: [seg.start.clone(), seg.end.clone()],
    segNormalsL: [seg.normalL.clone()],
    segNormalsR: [seg.normalR.clone()],
    segTriL: [seg.triL],
    segTriR: [seg.triR],
    segmentIds: [seg.id],
    totalLengthMm: seg.lengthMm,
    minCurvatureRadiusMm: Infinity,
    maxSafeSizeMm: Infinity,
    startEndType,
    endEndType,
    startSlopeRatio,
    endSlopeRatio,
    startWallProfile,
    endWallProfile,
    startClipPlanes,
    endClipPlanes,
    lateralClipPlanes: parent?.lateralClipPlanes,
    concaveClipPlanes: parent?.concaveClipPlanes,
  }
}
