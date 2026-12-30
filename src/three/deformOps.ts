import * as THREE from "three"
import { mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import {
  clearedPrimitiveEdgeFields,
  DEFAULT_DEFORM_PARAMS,
  DeformAxis,
  DeformCurve,
  DeformMode,
  DeformParams,
  SceneObject,
} from "../types/editor"
import { baseDimCmFromGeometry } from "./geometryUtils"

const MAX_DEFORM_SLICES = 64
const PLANE_EPS = 1e-5
const MERGE_TOLERANCE = 1e-5
const EDGE_KEY_STRIDE = 33554432

function firstPlaneIdx(planes: number[], minExclusive: number): number {
  let lo = 0
  let hi = planes.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (planes[mid] <= minExclusive) lo = mid + 1
    else hi = mid
  }
  return lo
}

function lastPlaneIdx(planes: number[], maxExclusive: number): number {
  let lo = 0
  let hi = planes.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (planes[mid] < maxExclusive) lo = mid + 1
    else hi = mid
  }
  return lo
}

interface EdgePairRecord {
  count: number
  t1: number
  a1: number
  b1: number
  opp1: number
  t2: number
  a2: number
  b2: number
  opp2: number
}

interface QuadCandidate {
  t1: number
  t2: number
  q0: number
  q1: number
  q2: number
  q3: number
  score: number
}

/**
 * Checks directly on raw sourceGeometry buffers whether each candidate slice plane
 * actually crosses at least one triangle taller than its threshold. Planes that only
 * touch fine triangles are pruned cleanly (all-or-nothing per plane -> 100% watertight).
 */
function pruneUnneededPlanes(
  posAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  indexAttr: THREE.BufferAttribute | null,
  axIdx: 0 | 1 | 2,
  scaleAxis: number,
  planes: number[],
  planeThresholds: Float64Array
): number[] {
  const planeCount = planes.length
  if (planeCount === 0) return planes

  let minThreshold = Infinity
  for (let k = 0; k < planeCount; k++) {
    if (planeThresholds[k] < minThreshold) minThreshold = planeThresholds[k]
  }
  const firstP = planes[0]
  const lastP = planes[planeCount - 1]
  const firstCheck = firstP + PLANE_EPS
  const lastCheck = lastP - PLANE_EPS

  const keepPlane = new Uint8Array(planeCount)
  let keptCount = 0

  const markTri = (u0: number, u1: number, u2: number): boolean => {
    const uMin = u0 < u1 ? (u0 < u2 ? u0 : u2) : u1 < u2 ? u1 : u2
    const uMax = u0 > u1 ? (u0 > u2 ? u0 : u2) : u1 > u2 ? u1 : u2
    const triSpan = uMax - uMin
    if (triSpan <= minThreshold) return false
    if (uMax <= firstCheck || uMin >= lastCheck) return false

    const pStart = firstPlaneIdx(planes, uMin + PLANE_EPS)
    const pEnd = lastPlaneIdx(planes, uMax - PLANE_EPS)
    for (let k = pStart; k < pEnd; k++) {
      if (!keepPlane[k] && triSpan > planeThresholds[k]) {
        keepPlane[k] = 1
        keptCount++
        if (keptCount === planeCount) return true
      }
    }
    return false
  }

  const isInterleaved = Boolean(
    (posAttr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute
  )
  const triCount = indexAttr
    ? Math.floor(indexAttr.count / 3)
    : Math.floor(posAttr.count / 3)

  if (!isInterleaved) {
    const rawPos = posAttr.array as ArrayLike<number>
    if (indexAttr) {
      const rawIdx = indexAttr.array as ArrayLike<number>
      const count = triCount * 3
      for (let i = 0; i < count; i += 3) {
        const u0 = rawPos[rawIdx[i] * 3 + axIdx] * scaleAxis
        const u1 = rawPos[rawIdx[i + 1] * 3 + axIdx] * scaleAxis
        const u2 = rawPos[rawIdx[i + 2] * 3 + axIdx] * scaleAxis
        if (markTri(u0, u1, u2)) break
      }
    } else {
      const count = triCount * 9
      for (let i = axIdx; i < count; i += 9) {
        const u0 = rawPos[i] * scaleAxis
        const u1 = rawPos[i + 3] * scaleAxis
        const u2 = rawPos[i + 6] * scaleAxis
        if (markTri(u0, u1, u2)) break
      }
    }
  } else {
    const readAxis = (v: number): number =>
      (axIdx === 0 ? posAttr.getX(v) : axIdx === 1 ? posAttr.getY(v) : posAttr.getZ(v)) *
      scaleAxis
    if (indexAttr) {
      const count = triCount * 3
      for (let i = 0; i < count; i += 3) {
        const u0 = readAxis(indexAttr.getX(i))
        const u1 = readAxis(indexAttr.getX(i + 1))
        const u2 = readAxis(indexAttr.getX(i + 2))
        if (markTri(u0, u1, u2)) break
      }
    } else {
      const count = triCount * 3
      for (let i = 0; i < count; i += 3) {
        const u0 = readAxis(i)
        const u1 = readAxis(i + 1)
        const u2 = readAxis(i + 2)
        if (markTri(u0, u1, u2)) break
      }
    }
  }

  if (keptCount === 0) return []
  if (keptCount === planeCount) return planes

  const active: number[] = []
  for (let k = 0; k < planeCount; k++) {
    if (keepPlane[k]) active.push(planes[k])
  }
  return active
}

/**
 * Pairs coplanar adjacent triangles into convex quads (for plane-crossing edges only)
 * and slices each polygon against all crossing planes in a single pass. Adjacent faces
 * share the exact same split vertices via a per-(edge, plane) cache so the resulting
 * mesh stays watertight with linear O(N) triangle bands instead of O(N^2) corner fans.
 */
function sliceMeshAtPlanes(
  positions: number[],
  colors: number[] | null,
  indices: number[],
  axIdx: 0 | 1 | 2,
  planes: number[]
): number[] {
  if (planes.length === 0 || indices.length === 0) return indices

  const triCount = (indices.length / 3) | 0
  const triRangeStart = new Int32Array(triCount)
  const triRangeEnd = new Int32Array(triCount)
  const edgeMap = new Map<number, EdgePairRecord>()
  const firstCheck = planes[0] + PLANE_EPS
  const lastCheck = planes[planes.length - 1] - PLANE_EPS

  // Pass 1: find plane ranges per triangle and collect only plane-crossing edges.
  for (let t = 0; t < triCount; t++) {
    const base = t * 3
    const i0 = indices[base]
    const i1 = indices[base + 1]
    const i2 = indices[base + 2]
    const u0 = positions[i0 * 3 + axIdx]
    const u1 = positions[i1 * 3 + axIdx]
    const u2 = positions[i2 * 3 + axIdx]
    const uMin = Math.min(u0, u1, u2)
    const uMax = Math.max(u0, u1, u2)
    if (uMax <= firstCheck || uMin >= lastCheck) continue
    const pStart = firstPlaneIdx(planes, uMin + PLANE_EPS)
    const pEnd = lastPlaneIdx(planes, uMax - PLANE_EPS)
    triRangeStart[t] = pStart
    triRangeEnd[t] = pEnd
    if (pStart >= pEnd) continue

    const edges: [number, number, number, number, number][] = [
      [i0, i1, i2, u0, u1],
      [i1, i2, i0, u1, u2],
      [i2, i0, i1, u2, u0],
    ]
    for (let e = 0; e < 3; e++) {
      const [a, b, opp, ua, ub] = edges[e]
      const eMin = ua < ub ? ua : ub
      const eMax = ua < ub ? ub : ua
      if (
        firstPlaneIdx(planes, eMin + PLANE_EPS) >=
        lastPlaneIdx(planes, eMax - PLANE_EPS)
      ) {
        continue
      }
      const lo = a < b ? a : b
      const hi = a < b ? b : a
      const key = lo * EDGE_KEY_STRIDE + hi
      const rec = edgeMap.get(key)
      if (!rec) {
        edgeMap.set(key, {
          count: 1,
          t1: t,
          a1: a,
          b1: b,
          opp1: opp,
          t2: -1,
          a2: -1,
          b2: -1,
          opp2: -1,
        })
      } else if (rec.count === 1) {
        rec.count = 2
        rec.t2 = t
        rec.a2 = a
        rec.b2 = b
        rec.opp2 = opp
      } else {
        rec.count++
      }
    }
  }

  // Pass 2: validate coplanar, strictly convex, matching-winding quad candidates.
  const candidates: QuadCandidate[] = []
  for (const rec of edgeMap.values()) {
    if (rec.count !== 2) continue
    if (rec.a1 !== rec.b2 || rec.b1 !== rec.a2) continue

    const q0 = rec.opp1
    const q1 = rec.a1
    const q2 = rec.opp2
    const q3 = rec.b1
    if (
      q0 === q1 || q0 === q2 || q0 === q3 ||
      q1 === q2 || q1 === q3 || q2 === q3
    ) {
      continue
    }

    const q0b = q0 * 3
    const q1b = q1 * 3
    const q2b = q2 * 3
    const q3b = q3 * 3

    // T1 normal: (b1 - a1) x (opp1 - a1) = (q3 - q1) x (q0 - q1)
    const e1x = positions[q3b] - positions[q1b]
    const e1y = positions[q3b + 1] - positions[q1b + 1]
    const e1z = positions[q3b + 2] - positions[q1b + 2]
    const f1x = positions[q0b] - positions[q1b]
    const f1y = positions[q0b + 1] - positions[q1b + 1]
    const f1z = positions[q0b + 2] - positions[q1b + 2]
    let n1x = e1y * f1z - e1z * f1y
    let n1y = e1z * f1x - e1x * f1z
    let n1z = e1x * f1y - e1y * f1x
    const len1Sq = n1x * n1x + n1y * n1y + n1z * n1z
    if (len1Sq < 1e-12) continue

    // T2 normal: (a1 - b1) x (opp2 - b1) = (q1 - q3) x (q2 - q3)
    const e2x = -e1x
    const e2y = -e1y
    const e2z = -e1z
    const f2x = positions[q2b] - positions[q3b]
    const f2y = positions[q2b + 1] - positions[q3b + 1]
    const f2z = positions[q2b + 2] - positions[q3b + 2]
    let n2x = e2y * f2z - e2z * f2y
    let n2y = e2z * f2x - e2x * f2z
    let n2z = e2x * f2y - e2y * f2x
    const len2Sq = n2x * n2x + n2y * n2y + n2z * n2z
    if (len2Sq < 1e-12) continue

    const inv1 = 1 / Math.sqrt(len1Sq)
    n1x *= inv1; n1y *= inv1; n1z *= inv1
    const inv2 = 1 / Math.sqrt(len2Sq)
    n2x *= inv2; n2y *= inv2; n2z *= inv2

    if (n1x * n2x + n1y * n2y + n1z * n2z < 0.99995) continue

    const offDist = Math.abs(
      (positions[q2b] - positions[q1b]) * n1x +
      (positions[q2b + 1] - positions[q1b + 1]) * n1y +
      (positions[q2b + 2] - positions[q1b + 2]) * n1z
    )
    if (offDist > 1e-3) continue

    let nx = n1x + n2x
    let ny = n1y + n2y
    let nz = n1z + n2z
    const nLen = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (nLen < 1e-6) continue
    nx /= nLen; ny /= nLen; nz /= nLen

    // Strict convexity test at all 4 corners relative to averaged normal.
    const qBases = [q0b, q1b, q2b, q3b]
    let convex = true
    let minSin = 1
    for (let k = 0; k < 4; k++) {
      const prevB = qBases[(k + 3) & 3]
      const curB = qBases[k]
      const nextB = qBases[(k + 1) & 3]
      const px = positions[curB] - positions[prevB]
      const py = positions[curB + 1] - positions[prevB + 1]
      const pz = positions[curB + 2] - positions[prevB + 2]
      const vx = positions[nextB] - positions[curB]
      const vy = positions[nextB + 1] - positions[curB + 1]
      const vz = positions[nextB + 2] - positions[curB + 2]
      const pLen = Math.sqrt(px * px + py * py + pz * pz)
      const vLen = Math.sqrt(vx * vx + vy * vy + vz * vz)
      if (pLen < 1e-6 || vLen < 1e-6) {
        convex = false
        break
      }
      const cx = py * vz - pz * vy
      const cy = pz * vx - px * vz
      const cz = px * vy - py * vx
      const sinVal = (cx * nx + cy * ny + cz * nz) / (pLen * vLen)
      if (sinVal <= 0.02) {
        convex = false
        break
      }
      if (sinVal < minSin) minSin = sinVal
    }
    if (!convex) continue

    if (colors) {
      let colorMismatch = false
      for (let c = 0; c < 3; c++) {
        if (
          Math.abs(
            colors[q0b + c] + colors[q2b + c] - colors[q1b + c] - colors[q3b + c]
          ) > 1e-3
        ) {
          colorMismatch = true
          break
        }
      }
      if (colorMismatch) continue
    }

    let horizEdges = 0
    for (let k = 0; k < 4; k++) {
      const uCurr = positions[qBases[k] + axIdx]
      const uNext = positions[qBases[(k + 1) & 3] + axIdx]
      if (Math.abs(uNext - uCurr) <= PLANE_EPS) horizEdges++
    }

    candidates.push({
      t1: rec.t1,
      t2: rec.t2,
      q0,
      q1,
      q2,
      q3,
      score: horizEdges * 2 + minSin,
    })
  }

  candidates.sort((a, b) => b.score - a.score)
  const triPaired = new Uint8Array(triCount)
  const pairedQuads: QuadCandidate[] = []
  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i]
    if (triPaired[cand.t1] || triPaired[cand.t2]) continue
    triPaired[cand.t1] = 1
    triPaired[cand.t2] = 1
    pairedQuads.push(cand)
  }

  // Per-plane shared edge split cache: (origEdgeKey -> vertexIdx).
  const planeCaches: Array<Map<number, number> | undefined> = new Array(planes.length)
  const getSplitVertex = (origA: number, origB: number, planeIdx: number): number => {
    const lo = origA < origB ? origA : origB
    const hi = origA < origB ? origB : origA
    const key = lo * EDGE_KEY_STRIDE + hi
    let cache = planeCaches[planeIdx]
    if (!cache) {
      cache = new Map<number, number>()
      planeCaches[planeIdx] = cache
    }
    const cached = cache.get(key)
    if (cached !== undefined) return cached

    const planeVal = planes[planeIdx]
    const aBase = origA * 3
    const bBase = origB * 3
    const uA = positions[aBase + axIdx]
    const uB = positions[bBase + axIdx]
    const denom = uB - uA
    const t =
      Math.abs(denom) > 1e-12
        ? THREE.MathUtils.clamp((planeVal - uA) / denom, 0, 1)
        : 0.5

    const newIdx = positions.length / 3
    for (let k = 0; k < 3; k++) {
      positions.push(
        k === axIdx
          ? planeVal
          : positions[aBase + k] + (positions[bBase + k] - positions[aBase + k]) * t
      )
    }
    if (colors) {
      for (let k = 0; k < 3; k++) {
        colors.push(colors[aBase + k] + (colors[bBase + k] - colors[aBase + k]) * t)
      }
    }
    cache.set(key, newIdx)
    return newIdx
  }

  const nextIndices: number[] = []

  const distSq = (ia: number, ib: number): number => {
    const ab = ia * 3
    const bb = ib * 3
    const dx = positions[ab] - positions[bb]
    const dy = positions[ab + 1] - positions[bb + 1]
    const dz = positions[ab + 2] - positions[bb + 2]
    return dx * dx + dy * dy + dz * dz
  }

  const emitConvexPolygon = (rawPoly: number[]) => {
    const poly: number[] = []
    for (let i = 0; i < rawPoly.length; i++) {
      const v = rawPoly[i]
      if (poly.length === 0 || poly[poly.length - 1] !== v) poly.push(v)
    }
    while (poly.length > 1 && poly[poly.length - 1] === poly[0]) poly.pop()

    const len = poly.length
    if (len < 3) return
    if (len === 3) {
      nextIndices.push(poly[0], poly[1], poly[2])
      return
    }
    if (len === 4) {
      const v0 = poly[0]
      const v1 = poly[1]
      const v2 = poly[2]
      const v3 = poly[3]
      const d02 = distSq(v0, v2)
      const d13 = distSq(v1, v3)
      if (d02 < d13 * 0.9999) {
        nextIndices.push(v0, v1, v2, v0, v2, v3)
      } else if (d13 < d02 * 0.9999) {
        nextIndices.push(v0, v1, v3, v1, v2, v3)
      } else {
        // Equal diagonals (rectangle): anchor diagonal to lowest horizontal edge for uniform bands.
        const u0 = positions[v0 * 3 + axIdx]
        const u1 = positions[v1 * 3 + axIdx]
        const u2 = positions[v2 * 3 + axIdx]
        const u3 = positions[v3 * 3 + axIdx]
        const uMin = Math.min(u0, u1, u2, u3)
        const us = [u0, u1, u2, u3]
        let b0 = 0
        for (let k = 0; k < 4; k++) {
          if (
            Math.abs(us[k] - uMin) <= PLANE_EPS &&
            Math.abs(us[(k + 1) & 3] - uMin) <= PLANE_EPS
          ) {
            b0 = k
            break
          }
        }
        const b1 = (b0 + 1) & 3
        const b2 = (b0 + 2) & 3
        const b3 = (b0 + 3) & 3
        nextIndices.push(
          poly[b0], poly[b1], poly[b2],
          poly[b0], poly[b2], poly[b3]
        )
      }
      return
    }

    // For convex polygons with 5+ vertices, pick pivot minimizing the longest fan diagonal.
    let bestPivot = 0
    let bestMaxDiag = Infinity
    for (let p = 0; p < len; p++) {
      let maxDiag = 0
      const pv = poly[p]
      for (let j = 2; j <= len - 2; j++) {
        const d = distSq(pv, poly[(p + j) % len])
        if (d > maxDiag) maxDiag = d
      }
      if (maxDiag < bestMaxDiag) {
        bestMaxDiag = maxDiag
        bestPivot = p
      }
    }
    const pv = poly[bestPivot]
    for (let j = 1; j <= len - 2; j++) {
      nextIndices.push(pv, poly[(bestPivot + j) % len], poly[(bestPivot + j + 1) % len])
    }
  }

  const pushUnique = (arr: number[], v: number) => {
    if (arr.length === 0 || arr[arr.length - 1] !== v) arr.push(v)
  }

  const pushAbove = (
    aVerts: number[],
    aOrigA: number[],
    aOrigB: number[],
    v: number,
    oa: number,
    ob: number
  ) => {
    if (aVerts.length > 0 && aVerts[aVerts.length - 1] === v) {
      aOrigA[aOrigA.length - 1] = oa
      aOrigB[aOrigB.length - 1] = ob
      return
    }
    aVerts.push(v)
    aOrigA.push(oa)
    aOrigB.push(ob)
  }

  const sliceConvexPolyByPlanes = (
    initialVerts: number[],
    pStart: number,
    pEnd: number
  ) => {
    let verts = initialVerts
    let origA = initialVerts.slice()
    let origB = initialVerts.map((_, idx) => initialVerts[(idx + 1) % initialVerts.length])

    for (let k = pStart; k < pEnd; k++) {
      const m = verts.length
      if (m < 3) return
      const planeVal = planes[k]
      const sides = new Int8Array(m)
      let hasNeg = false
      let hasPos = false
      for (let i = 0; i < m; i++) {
        const d = positions[verts[i] * 3 + axIdx] - planeVal
        if (d > PLANE_EPS) {
          sides[i] = 1
          hasPos = true
        } else if (d < -PLANE_EPS) {
          sides[i] = -1
          hasNeg = true
        }
      }

      if (!hasPos) {
        emitConvexPolygon(verts)
        return
      }
      if (!hasNeg) continue

      const below: number[] = []
      const aboveVerts: number[] = []
      const aboveOrigA: number[] = []
      const aboveOrigB: number[] = []

      for (let i = 0; i < m; i++) {
        const nextI = (i + 1) % m
        const a = verts[i]
        const b = verts[nextI]
        const sa = sides[i]
        const sb = sides[nextI]
        const oa = origA[i]
        const ob = origB[i]

        const crosses = (sa < 0 && sb > 0) || (sa > 0 && sb < 0)
        const p = crosses
          ? oa >= 0 && ob >= 0
            ? getSplitVertex(oa, ob, k)
            : getSplitVertex(a, b, k)
          : -1

        if (sa <= 0) pushUnique(below, a)
        if (crosses) pushUnique(below, p)

        if (sa >= 0 && sb >= 0) {
          pushAbove(aboveVerts, aboveOrigA, aboveOrigB, a, oa, ob)
        } else if (sa > 0 && sb < 0) {
          pushAbove(aboveVerts, aboveOrigA, aboveOrigB, a, oa, ob)
          pushAbove(aboveVerts, aboveOrigA, aboveOrigB, p, -1, -1)
        } else if (sa === 0 && sb < 0) {
          pushAbove(aboveVerts, aboveOrigA, aboveOrigB, a, -1, -1)
        } else if (sa < 0 && sb > 0) {
          pushAbove(aboveVerts, aboveOrigA, aboveOrigB, p, oa, ob)
        }
      }

      while (below.length > 1 && below[below.length - 1] === below[0]) below.pop()
      while (
        aboveVerts.length > 1 &&
        aboveVerts[aboveVerts.length - 1] === aboveVerts[0]
      ) {
        aboveVerts.pop()
        aboveOrigA.pop()
        aboveOrigB.pop()
      }

      emitConvexPolygon(below)
      verts = aboveVerts
      origA = aboveOrigA
      origB = aboveOrigB
      if (verts.length < 3) return
    }

    if (verts.length >= 3) emitConvexPolygon(verts)
  }

  // Emit untouched triangles that do not strictly cross any plane.
  for (let t = 0; t < triCount; t++) {
    if (triRangeStart[t] >= triRangeEnd[t]) {
      const base = t * 3
      nextIndices.push(indices[base], indices[base + 1], indices[base + 2])
    }
  }

  // Slice paired coplanar convex quads.
  for (let i = 0; i < pairedQuads.length; i++) {
    const q = pairedQuads[i]
    const pStart = Math.min(triRangeStart[q.t1], triRangeStart[q.t2])
    const pEnd = Math.max(triRangeEnd[q.t1], triRangeEnd[q.t2])
    sliceConvexPolyByPlanes([q.q0, q.q1, q.q2, q.q3], pStart, pEnd)
  }

  // Slice remaining unpaired plane-crossing triangles.
  for (let t = 0; t < triCount; t++) {
    if (triPaired[t] || triRangeStart[t] >= triRangeEnd[t]) continue
    const base = t * 3
    sliceConvexPolyByPlanes(
      [indices[base], indices[base + 1], indices[base + 2]],
      triRangeStart[t],
      triRangeEnd[t]
    )
  }

  return nextIndices
}

/**
 * Watertightly subdivides a BufferGeometry along a single local axis (0=X, 1=Y, 2=Z)
 * by welding shared vertices and slicing coplanar quads/triangles across uniform planes.
 * Produces zero T-junctions so subsequent bending/arcing keeps closed solids watertight.
 */
export function subdivideGeometryAlongAxis(
  g: THREE.BufferGeometry,
  axIdx: 0 | 1 | 2,
  maxSegmentLength: number
): THREE.BufferGeometry {
  if (!g.boundingBox) g.computeBoundingBox()
  const bb = g.boundingBox
  if (!bb || bb.isEmpty()) return g

  const minArr = [bb.min.x, bb.min.y, bb.min.z]
  const maxArr = [bb.max.x, bb.max.y, bb.max.z]
  const uMin = minArr[axIdx]
  const uMax = maxArr[axIdx]
  const span = uMax - uMin
  if (!Number.isFinite(span) || span <= 1e-6 || span <= maxSegmentLength) {
    return g
  }

  const sliceCount = Math.min(
    MAX_DEFORM_SLICES,
    Math.max(2, Math.ceil(span / Math.max(1e-4, maxSegmentLength)))
  )
  const planes: number[] = []
  for (let k = 1; k < sliceCount; k++) {
    planes.push(uMin + (span * k) / sliceCount)
  }

  const srcPos = g.getAttribute("position")
  if (!srcPos || srcPos.count < 3) return g

  const clean = new THREE.BufferGeometry()
  clean.setAttribute("position", srcPos.clone())
  if (g.index) {
    clean.setIndex(g.index.clone())
  }
  const welded = mergeVertices(clean, MERGE_TOLERANCE)
  clean.dispose()

  const wPos = welded.getAttribute("position")
  const wIdx = welded.index
  if (!wPos || !wIdx || wIdx.count < 3) {
    welded.dispose()
    return g
  }

  const positions = Array.from(wPos.array as ArrayLike<number>)
  const indices = Array.from(wIdx.array as ArrayLike<number>)
  welded.dispose()

  const nextIndices = sliceMeshAtPlanes(positions, null, indices, axIdx, planes)

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  out.setIndex(nextIndices)
  out.computeVertexNormals()
  out.computeBoundingBox()
  out.computeBoundingSphere()
  return out
}

function sanitizeAxis(value: unknown, fallback: DeformAxis): DeformAxis {
  return value === "x" || value === "y" || value === "z" ? value : fallback
}

function sanitizeMode(value: unknown, fallback: DeformMode): DeformMode {
  return value === "top" ||
    value === "bottom" ||
    value === "middle" ||
    value === "both"
    ? value
    : fallback
}

function sanitizeRange(
  minRaw: unknown,
  maxRaw: unknown,
  fallbackMin: number,
  fallbackMax: number
): [number, number] {
  let rMin = Number.isFinite(minRaw) ? Number(minRaw) : fallbackMin
  let rMax = Number.isFinite(maxRaw) ? Number(maxRaw) : fallbackMax
  rMin = THREE.MathUtils.clamp(Math.round(rMin * 1000) / 1000, 0, 1)
  rMax = THREE.MathUtils.clamp(Math.round(rMax * 1000) / 1000, 0, 1)
  if (rMin > rMax) {
    const tmp = rMin
    rMin = rMax
    rMax = tmp
  }
  return [rMin, rMax]
}

export function sanitizeDeformParams(
  params?: Partial<DeformParams> | null
): DeformParams {
  const axis = sanitizeAxis(params?.axis, DEFAULT_DEFORM_PARAMS.axis)
  const taperAxis = sanitizeAxis(params?.taperAxis, axis)
  const twistAxis = sanitizeAxis(params?.twistAxis, axis)
  const bendAxis = sanitizeAxis(
    params?.bendAxis,
    params?.axis !== undefined ? axis : (DEFAULT_DEFORM_PARAMS.bendAxis ?? "y")
  )
  const taperMode = sanitizeMode(params?.taperMode, DEFAULT_DEFORM_PARAMS.taperMode ?? "top")
  const twistMode = sanitizeMode(params?.twistMode, DEFAULT_DEFORM_PARAMS.twistMode ?? "top")
  const bendMode = sanitizeMode(params?.bendMode, DEFAULT_DEFORM_PARAMS.bendMode ?? "both")
  const taperCurve: DeformCurve | undefined =
    params?.taperCurve === "linear" || params?.taperCurve === "smooth"
      ? params.taperCurve
      : undefined
  const taperRaw = Number.isFinite(params?.taper) ? Number(params!.taper) : 0
  const twistRaw = Number.isFinite(params?.twistDeg) ? Number(params!.twistDeg) : 0
  const bendRaw = Number.isFinite(params?.bendDeg) ? Number(params!.bendDeg) : 0
  const bendDir: 0 | 1 = params?.bendDir === 1 ? 1 : 0
  const [rMin, rMax] = sanitizeRange(params?.rangeMin, params?.rangeMax, 0, 1)
  const [taperRangeMin, taperRangeMax] = sanitizeRange(
    params?.taperRangeMin,
    params?.taperRangeMax,
    rMin,
    rMax
  )
  const [twistRangeMin, twistRangeMax] = sanitizeRange(
    params?.twistRangeMin,
    params?.twistRangeMax,
    rMin,
    rMax
  )
  const [bendRangeMin, bendRangeMax] = sanitizeRange(
    params?.bendRangeMin,
    params?.bendRangeMax,
    rMin,
    rMax
  )
  return {
    axis,
    taperAxis,
    twistAxis,
    bendAxis,
    taperMode,
    twistMode,
    bendMode,
    ...(taperCurve ? { taperCurve } : {}),
    taper: THREE.MathUtils.clamp(Math.round(taperRaw * 1000) / 1000, -0.95, 2),
    twistDeg: THREE.MathUtils.clamp(Math.round(twistRaw * 10) / 10, -720, 720),
    bendDeg: THREE.MathUtils.clamp(Math.round(bendRaw * 10) / 10, -360, 360),
    bendDir,
    rangeMin: rMin,
    rangeMax: rMax,
    taperRangeMin,
    taperRangeMax,
    twistRangeMin,
    twistRangeMax,
    bendRangeMin,
    bendRangeMax,
  }
}

export function hasActiveDeform(params?: Partial<DeformParams> | null): boolean {
  if (!params) return false
  return (
    Math.abs(params.taper ?? 0) > 1e-4 ||
    Math.abs(params.twistDeg ?? 0) > 1e-3 ||
    Math.abs(params.bendDeg ?? 0) > 1e-3
  )
}

export function hasCurvedDeform(params?: Partial<DeformParams> | null): boolean {
  if (!params) return false
  return (
    Math.abs(params.twistDeg ?? 0) > 1e-3 ||
    Math.abs(params.bendDeg ?? 0) > 1e-3
  )
}

function axisIndex(axis: DeformAxis): 0 | 1 | 2 {
  return axis === "x" ? 0 : axis === "y" ? 1 : 2
}

function perpAxes(axis: DeformAxis): [0 | 1 | 2, 0 | 1 | 2] {
  if (axis === "x") return [1, 2]
  if (axis === "y") return [2, 0]
  return [0, 1]
}

function bendAxesFor(
  axis: DeformAxis,
  spans: [number, number, number]
): { lenIdx: 0 | 1 | 2; radIdx: 0 | 1 | 2 } {
  // Bend curves around the selected `axis` (like Blender Simple Deform -> Bend):
  // - X: bends Z-height around X (curves front/back in YZ)
  // - Y: bends Z-height around Y (curves left/right in XZ)
  // - Z: bends along the longer horizontal axis around Z (curves in XY)
  if (axis === "x") return { lenIdx: 2, radIdx: 1 }
  if (axis === "y") return { lenIdx: 2, radIdx: 0 }
  return spans[0] >= spans[1]
    ? { lenIdx: 0, radIdx: 1 }
    : { lenIdx: 1, radIdx: 0 }
}

function sliceSegmentBucket(maxAngle: number): number {
  if (maxAngle <= 1e-3) return 0
  if (maxAngle <= 90) return 10
  if (maxAngle <= 180) return 16
  if (maxAngle <= 360) return 24
  return Math.min(MAX_DEFORM_SLICES, 36)
}

function buildSlicePlanes(
  minCoord: number,
  maxCoord: number,
  rangeMin: number,
  rangeMax: number,
  segments: number
): number[] {
  const span = maxCoord - minCoord
  if (span <= 1e-6) return []

  const zoneStart = minCoord + rangeMin * span
  const zoneEnd = minCoord + rangeMax * span
  const zoneSpan = zoneEnd - zoneStart
  const planes: number[] = []

  const boundaryEps = span * 1e-4
  if (rangeMin > 1e-4) {
    planes.push(zoneStart)
  }
  if (rangeMax < 1 - 1e-4 && Math.abs(zoneEnd - zoneStart) > boundaryEps) {
    planes.push(zoneEnd)
  }

  if (segments > 1 && zoneSpan > boundaryEps) {
    for (let s = 1; s < segments; s++) {
      planes.push(zoneStart + (s / segments) * zoneSpan)
    }
  }

  planes.sort((a, b) => a - b)
  const deduped: number[] = []
  for (const p of planes) {
    if (p - minCoord <= boundaryEps || maxCoord - p <= boundaryEps) continue
    if (deduped.length === 0 || p - deduped[deduped.length - 1] > boundaryEps) {
      deduped.push(p)
    }
  }
  return deduped
}

interface SlicedDeformCache {
  key: string
  positions: Float32Array
  colors: Float32Array | null
  indices: Uint32Array | null
  minCoords: [number, number, number]
  maxCoords: [number, number, number]
  spans: [number, number, number]
  centers: [number, number, number]
  minCoord: number
  span: number
  centerA: number
  centerB: number
}

// Single-entry cache so dragging Taper/Twist/Bend sliders skips mergeVertices + slicing on every frame.
let slicedDeformCache: SlicedDeformCache | null = null

export interface DeformGeometryOptions {
  preScale?: { x: number; y: number; z: number }
  /** When true, skips toCreasedNormals in favor of fast computeVertexNormals during live dragging. */
  preview?: boolean
}

function getOrBuildSlicedBase(
  sourceGeometry: THREE.BufferGeometry,
  sliceAxis: DeformAxis,
  rangeMin: number,
  rangeMax: number,
  segments: number,
  preScale?: { x: number; y: number; z: number }
): SlicedDeformCache | null {
  const sKey = preScale
    ? `${preScale.x.toFixed(5)},${preScale.y.toFixed(5)},${preScale.z.toFixed(5)}`
    : "1"
  const posVersion =
    (sourceGeometry.attributes.position as THREE.BufferAttribute | undefined)?.version ?? 0
  const key = `${sourceGeometry.uuid}|${posVersion}|${sliceAxis}|${rangeMin}|${rangeMax}|${segments}|${sKey}`
  if (slicedDeformCache && slicedDeformCache.key === key) {
    return slicedDeformCache
  }

  const srcPosAttr = sourceGeometry.getAttribute("position")
  if (!srcPosAttr || srcPosAttr.count === 0) {
    return null
  }

  if (!sourceGeometry.boundingBox) sourceGeometry.computeBoundingBox()
  const srcBb = sourceGeometry.boundingBox
  if (!srcBb || srcBb.isEmpty()) {
    return null
  }

  const sx = preScale?.x ?? 1
  const sy = preScale?.y ?? 1
  const sz = preScale?.z ?? 1
  const minCoords: [number, number, number] = [
    Math.min(srcBb.min.x * sx, srcBb.max.x * sx),
    Math.min(srcBb.min.y * sy, srcBb.max.y * sy),
    Math.min(srcBb.min.z * sz, srcBb.max.z * sz),
  ]
  const maxCoords: [number, number, number] = [
    Math.max(srcBb.min.x * sx, srcBb.max.x * sx),
    Math.max(srcBb.min.y * sy, srcBb.max.y * sy),
    Math.max(srcBb.min.z * sz, srcBb.max.z * sz),
  ]
  const spans: [number, number, number] = [
    maxCoords[0] - minCoords[0],
    maxCoords[1] - minCoords[1],
    maxCoords[2] - minCoords[2],
  ]
  const centers: [number, number, number] = [
    (minCoords[0] + maxCoords[0]) * 0.5,
    (minCoords[1] + maxCoords[1]) * 0.5,
    (minCoords[2] + maxCoords[2]) * 0.5,
  ]

  const axIdx = axisIndex(sliceAxis)
  const [pA, pB] = perpAxes(sliceAxis)
  const minCoord = minCoords[axIdx]
  const maxCoord = maxCoords[axIdx]
  const span = spans[axIdx]
  if (span <= 1e-6) {
    return null
  }

  const centerA = centers[pA]
  const centerB = centers[pB]
  const scaleAxis = axIdx === 0 ? sx : axIdx === 1 ? sy : sz

  const planes = buildSlicePlanes(minCoord, maxCoord, rangeMin, rangeMax, segments)
  let activePlanes = planes
  if (planes.length > 0) {
    const zoneStart = minCoord + rangeMin * span
    const zoneEnd = minCoord + rangeMax * span
    const zoneSpan = zoneEnd - zoneStart
    const boundaryEps = span * 1e-4
    const boundaryBase = span * 0.04
    const interiorThresh =
      segments > 1 && zoneSpan > boundaryEps
        ? (zoneSpan / segments) * 1.25
        : boundaryBase
    const boundaryThresh =
      segments > 1 && zoneSpan > boundaryEps
        ? Math.min(interiorThresh, boundaryBase)
        : boundaryBase

    const planeThresholds = new Float64Array(planes.length)
    const hasMinBound = rangeMin > 1e-4
    const hasMaxBound = rangeMax < 1 - 1e-4
    for (let k = 0; k < planes.length; k++) {
      const p = planes[k]
      const isBoundary =
        (hasMinBound && Math.abs(p - zoneStart) <= boundaryEps) ||
        (hasMaxBound && Math.abs(p - zoneEnd) <= boundaryEps)
      planeThresholds[k] = isBoundary ? boundaryThresh : interiorThresh
    }

    activePlanes = pruneUnneededPlanes(
      srcPosAttr,
      sourceGeometry.index,
      axIdx,
      scaleAxis,
      planes,
      planeThresholds
    )
  }

  // Fast path: no plane needs slicing -> skip clone, mergeVertices, and sliceMeshAtPlanes completely.
  if (activePlanes.length === 0) {
    const vCount = srcPosAttr.count
    const posOut = new Float32Array(vCount * 3)
    const isPosInterleaved = Boolean(
      (srcPosAttr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute
    )
    if (!isPosInterleaved) {
      const rawPos = srcPosAttr.array as ArrayLike<number>
      if (!preScale) {
        posOut.set(rawPos as Float32Array)
      } else {
        for (let i = 0; i < vCount * 3; i += 3) {
          posOut[i] = rawPos[i] * sx
          posOut[i + 1] = rawPos[i + 1] * sy
          posOut[i + 2] = rawPos[i + 2] * sz
        }
      }
    } else {
      for (let i = 0; i < vCount; i++) {
        const base = i * 3
        posOut[base] = srcPosAttr.getX(i) * sx
        posOut[base + 1] = srcPosAttr.getY(i) * sy
        posOut[base + 2] = srcPosAttr.getZ(i) * sz
      }
    }

    const srcColorAttr = sourceGeometry.getAttribute("color")
    let colorsOut: Float32Array | null = null
    if (srcColorAttr) {
      const cCount = srcColorAttr.count
      colorsOut = new Float32Array(cCount * 3)
      const isColorInterleaved = Boolean(
        (srcColorAttr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute
      )
      if (!isColorInterleaved) {
        colorsOut.set((srcColorAttr.array as Float32Array).subarray(0, cCount * 3))
      } else {
        for (let i = 0; i < cCount; i++) {
          const base = i * 3
          colorsOut[base] = srcColorAttr.getX(i)
          colorsOut[base + 1] = srcColorAttr.getY(i)
          colorsOut[base + 2] = srcColorAttr.getZ(i)
        }
      }
    }

    const indicesOut = sourceGeometry.index
      ? new Uint32Array(sourceGeometry.index.array)
      : null

    const entry: SlicedDeformCache = {
      key,
      positions: posOut,
      colors: colorsOut,
      indices: indicesOut,
      minCoords,
      maxCoords,
      spans,
      centers,
      minCoord,
      span,
      centerA,
      centerB,
    }
    slicedDeformCache = entry
    return entry
  }

  // Weld coincident vertices first so edge-splits stay watertight on non-indexed/CSG meshes.
  const stripped = sourceGeometry.clone()
  const hasColor = Boolean(stripped.getAttribute("color"))
  for (const attrKey of Object.keys(stripped.attributes)) {
    if (attrKey !== "position" && !(hasColor && attrKey === "color")) {
      stripped.deleteAttribute(attrKey)
    }
  }
  if (preScale) {
    stripped.scale(sx, sy, sz)
  }
  const welded = mergeVertices(stripped, MERGE_TOLERANCE)
  if (welded !== stripped) stripped.dispose()

  const posAttr = welded.getAttribute("position")
  const colorAttr = welded.getAttribute("color")
  const positions = Array.from(posAttr.array as ArrayLike<number>)
  const colors = colorAttr ? Array.from(colorAttr.array as ArrayLike<number>) : null
  let indices: number[] = welded.index
    ? Array.from(welded.index.array as ArrayLike<number>)
    : Array.from({ length: posAttr.count }, (_, idx) => idx)

  welded.dispose()

  indices = sliceMeshAtPlanes(positions, colors, indices, axIdx, activePlanes)

  const entry: SlicedDeformCache = {
    key,
    positions: new Float32Array(positions),
    colors: colors ? new Float32Array(colors) : null,
    indices: new Uint32Array(indices),
    minCoords,
    maxCoords,
    spans,
    centers,
    minCoord,
    span,
    centerA,
    centerB,
  }
  slicedDeformCache = entry
  return entry
}

function deformGeometrySingleAxis(
  sourceGeometry: THREE.BufferGeometry,
  params: DeformParams,
  activeAxis: DeformAxis,
  postScale?: { x: number; y: number; z: number },
  options?: DeformGeometryOptions
): THREE.BufferGeometry {
  const hasTaper = Math.abs(params.taper) > 1e-4
  const hasTwist = Math.abs(params.twistDeg) > 1e-3
  const bendDeg = params.bendDeg ?? 0
  const hasBend = Math.abs(bendDeg) > 1e-3

  // Pick slice axis: for pure Bend, slice along the bent length axis (Z for X/Y hinge)
  // so cylinders/tall objects bend cleanly as horizontal rings instead of pinching.
  let sliceAxis: DeformAxis = activeAxis
  if (hasBend && !hasTaper && !hasTwist) {
    if (!sourceGeometry.boundingBox) sourceGeometry.computeBoundingBox()
    const sbb = sourceGeometry.boundingBox
    if (sbb && !sbb.isEmpty()) {
      const sSpans: [number, number, number] = [
        (sbb.max.x - sbb.min.x) * (options?.preScale?.x ?? 1),
        (sbb.max.y - sbb.min.y) * (options?.preScale?.y ?? 1),
        (sbb.max.z - sbb.min.z) * (options?.preScale?.z ?? 1),
      ]
      const { lenIdx } = bendAxesFor(activeAxis, sSpans)
      sliceAxis = lenIdx === 0 ? "x" : lenIdx === 1 ? "y" : "z"
    }
  }

  const taperMode: DeformMode = params.taperMode ?? "top"
  const twistMode: DeformMode = params.twistMode ?? "top"
  const bendMode: DeformMode = params.bendMode ?? "both"
  const taperCurve: DeformCurve =
    params.taperCurve === "linear" || params.taperCurve === "smooth"
      ? params.taperCurve
      : taperMode === "middle"
        ? "smooth"
        : "linear"

  const maxAngle = Math.max(Math.abs(params.twistDeg), Math.abs(bendDeg))
  let segments = sliceSegmentBucket(maxAngle)
  if (
    hasTaper &&
    (taperMode === "middle" || taperMode === "both" || taperCurve === "smooth")
  ) {
    segments = Math.max(segments, 12)
  }
  const effectiveRangeMin =
    hasBend && !hasTaper && !hasTwist && bendMode === "middle"
      ? params.rangeMin + (params.rangeMax - params.rangeMin) * 0.25
      : params.rangeMin
  const effectiveRangeMax =
    hasBend && !hasTaper && !hasTwist && bendMode === "middle"
      ? params.rangeMin + (params.rangeMax - params.rangeMin) * 0.75
      : params.rangeMax
  const cached = getOrBuildSlicedBase(
    sourceGeometry,
    sliceAxis,
    effectiveRangeMin,
    effectiveRangeMax,
    segments,
    options?.preScale
  )
  if (!cached) {
    const copy = sourceGeometry.clone()
    copy.computeVertexNormals()
    copy.computeBoundingBox()
    copy.computeBoundingSphere()
    return copy
  }

  const axIdx = axisIndex(activeAxis)
  const [pA, pB] = perpAxes(activeAxis)
  const { minCoords, spans, centers } = cached
  const positions = new Float32Array(cached.positions)
  const vertexCount = positions.length / 3

  // 1) Taper & Twist along `activeAxis`.
  if (hasTaper || hasTwist) {
    const minCoord = minCoords[axIdx]
    const span = spans[axIdx]
    const centerA = centers[pA]
    const centerB = centers[pB]
    const zoneSpan = params.rangeMax - params.rangeMin
    const twistRad = hasTwist ? THREE.MathUtils.degToRad(params.twistDeg) : 0
    const invSpan = span > 1e-6 ? 1 / span : 0
    const invZoneSpan = zoneSpan >= 1e-5 ? 1 / zoneSpan : 0

    for (let v = 0; v < vertexCount; v++) {
      const base = v * 3
      let u = (positions[base + axIdx] - minCoord) * invSpan
      if (u < 0) u = 0
      else if (u > 1) u = 1

      let s: number
      if (invZoneSpan === 0) {
        s = u >= params.rangeMin ? 1 : 0
      } else {
        s = (u - params.rangeMin) * invZoneSpan
        if (s < 0) s = 0
        else if (s > 1) s = 1
      }

      let da = positions[base + pA] - centerA
      let db = positions[base + pB] - centerB
      let changed = false

      if (hasTaper) {
        const wt =
          taperMode === "bottom"
            ? taperCurve === "smooth"
              ? Math.cos(s * Math.PI * 0.5)
              : 1 - s
            : taperMode === "middle"
              ? taperCurve === "linear"
                ? 1 - Math.abs(s * 2 - 1)
                : Math.sin(s * Math.PI)
              : taperMode === "both"
                ? taperCurve === "smooth"
                  ? 1 - Math.sin(s * Math.PI)
                  : Math.abs(s * 2 - 1)
                : taperCurve === "smooth"
                  ? Math.sin(s * Math.PI * 0.5)
                  : s
        if (wt > 1e-6) {
          const scale = 1 + params.taper * wt
          const clamped = scale < 0.02 ? 0.02 : scale
          da *= clamped
          db *= clamped
          changed = true
        }
      }

      if (hasTwist) {
        const wt =
          twistMode === "bottom"
            ? 1 - s
            : twistMode === "middle"
              ? Math.sin(s * Math.PI)
              : twistMode === "both"
                ? s - 0.5
                : s
        if (Math.abs(wt) > 1e-6) {
          const angle = twistRad * wt
          const cos = Math.cos(angle)
          const sin = Math.sin(angle)
          const ra = da * cos - db * sin
          const rb = da * sin + db * cos
          da = ra
          db = rb
          changed = true
        }
      }

      if (changed) {
        positions[base + pA] = centerA + da
        positions[base + pB] = centerB + db
      }
    }
  }

  // 2) Bend around `activeAxis` (Blender-style hinge axis).
  let closed360Indices: Uint32Array | null = null
  if (hasBend) {
    const { lenIdx, radIdx } = bendAxesFor(activeAxis, spans)
    const bMin = minCoords[lenIdx]
    const bSpan = spans[lenIdx]
    const radCenter = centers[radIdx]
    const bRangeMin =
      bendMode === "middle"
        ? params.rangeMin + (params.rangeMax - params.rangeMin) * 0.25
        : params.rangeMin
    const bRangeMax =
      bendMode === "middle"
        ? params.rangeMin + (params.rangeMax - params.rangeMin) * 0.75
        : params.rangeMax
    const zoneSpan = bRangeMax - bRangeMin
    const zoneStart = bMin + bRangeMin * bSpan
    const zoneEnd = bMin + bRangeMax * bSpan
    const zoneMid = (zoneStart + zoneEnd) * 0.5
    const zoneLen = zoneEnd - zoneStart
    const bendTheta = THREE.MathUtils.degToRad(bendDeg)
    const anchorT = bendMode === "top" ? 0 : bendMode === "bottom" ? 1 : 0.5
    const zoneAnchor =
      anchorT === 0 ? zoneStart : anchorT === 1 ? zoneEnd : zoneMid
    const headAlpha = -bendTheta * anchorT
    const tailAlpha = bendTheta * (1 - anchorT)
    const headSin = Math.sin(headAlpha)
    const headCos = Math.cos(headAlpha)
    const tailSin = Math.sin(tailAlpha)
    const tailCos = Math.cos(tailAlpha)
    const bendRadius = zoneLen > 1e-5 ? zoneLen / bendTheta : 0
    const invSpan = bSpan > 1e-6 ? 1 / bSpan : 0
    const invZoneSpan = zoneSpan >= 1e-5 ? 1 / zoneSpan : 0

    // For a closed full 360° bend, drop internal coincident end-cap triangles
    // before welding the seam so the resulting torus/ring is cleanly watertight.
    const isFull360Bend =
      Math.abs(Math.abs(bendDeg) - 360) <= 1e-2 &&
      bRangeMin <= 1e-4 &&
      bRangeMax >= 1 - 1e-4 &&
      !hasTaper &&
      !hasTwist
    if (isFull360Bend) {
      const capEps = Math.max(1e-4, bSpan * 1e-4)
      const srcIdx = cached.indices
      const triCount = srcIdx ? srcIdx.length / 3 : vertexCount / 3
      const kept: number[] = []
      for (let t = 0; t < triCount; t++) {
        const i0 = srcIdx ? srcIdx[t * 3] : t * 3
        const i1 = srcIdx ? srcIdx[t * 3 + 1] : t * 3 + 1
        const i2 = srcIdx ? srcIdx[t * 3 + 2] : t * 3 + 2
        const z0 = positions[i0 * 3 + lenIdx]
        const z1 = positions[i1 * 3 + lenIdx]
        const z2 = positions[i2 * 3 + lenIdx]
        const onStartCap =
          Math.abs(z0 - zoneStart) <= capEps &&
          Math.abs(z1 - zoneStart) <= capEps &&
          Math.abs(z2 - zoneStart) <= capEps
        const onEndCap =
          Math.abs(z0 - zoneEnd) <= capEps &&
          Math.abs(z1 - zoneEnd) <= capEps &&
          Math.abs(z2 - zoneEnd) <= capEps
        if (!onStartCap && !onEndCap) {
          kept.push(i0, i1, i2)
        }
      }
      if (kept.length > 0 && kept.length < triCount * 3) {
        closed360Indices = new Uint32Array(kept)
      }
    }

    for (let v = 0; v < vertexCount; v++) {
      const base = v * 3
      const axVal = positions[base + lenIdx]
      const dr = positions[base + radIdx] - radCenter
      const r = bendRadius - dr

      if (axVal <= zoneStart) {
        if (anchorT === 0) continue
        const sHead = axVal - zoneStart
        positions[base + lenIdx] = zoneAnchor + r * headSin + sHead * headCos
        positions[base + radIdx] = radCenter + bendRadius - r * headCos + sHead * headSin
      } else if (axVal < zoneEnd) {
        let u = (axVal - bMin) * invSpan
        if (u < 0) u = 0
        else if (u > 1) u = 1
        const t = invZoneSpan === 0 ? 1 : THREE.MathUtils.clamp((u - bRangeMin) * invZoneSpan, 0, 1)
        const alpha = bendTheta * (t - anchorT)
        positions[base + lenIdx] = zoneAnchor + r * Math.sin(alpha)
        positions[base + radIdx] = radCenter + bendRadius - r * Math.cos(alpha)
      } else {
        if (anchorT === 1) continue
        const sTail = axVal - zoneEnd
        positions[base + lenIdx] = zoneAnchor + r * tailSin + sTail * tailCos
        positions[base + radIdx] = radCenter + bendRadius - r * tailCos + sTail * tailSin
      }
    }
  }

  let out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  if (cached.colors) {
    out.setAttribute("color", new THREE.BufferAttribute(new Float32Array(cached.colors), 3))
  }
  if (closed360Indices) {
    out.setIndex(new THREE.BufferAttribute(closed360Indices, 1))
    const welded = mergeVertices(out, 1e-4)
    if (welded !== out) {
      out.dispose()
      out = welded
    }
  } else if (cached.indices) {
    out.setIndex(new THREE.BufferAttribute(cached.indices, 1))
  }
  if (postScale) {
    out.scale(postScale.x, postScale.y, postScale.z)
  }

  if (options?.preview) {
    out.computeVertexNormals()
    out.computeBoundingBox()
    out.computeBoundingSphere()
    return out
  }

  const creased = toCreasedNormals(out, Math.PI / 6)
  if (creased !== out) out.dispose()
  creased.computeBoundingBox()
  creased.computeBoundingSphere()
  return creased
}

export function deformGeometry(
  sourceGeometry: THREE.BufferGeometry,
  rawParams: DeformParams,
  postScale?: { x: number; y: number; z: number },
  options?: DeformGeometryOptions
): THREE.BufferGeometry {
  const params = sanitizeDeformParams(rawParams)
  if (!hasActiveDeform(params)) {
    const copy = sourceGeometry.clone()
    copy.computeBoundingBox()
    copy.computeBoundingSphere()
    return copy
  }

  const hasTaper = Math.abs(params.taper) > 1e-4
  const hasTwist = Math.abs(params.twistDeg) > 1e-3
  const bendDeg = params.bendDeg ?? 0
  const hasBend = Math.abs(bendDeg) > 1e-3

  const taperAxis = params.taperAxis ?? params.axis
  const twistAxis = params.twistAxis ?? params.axis
  const bendAxis = params.bendAxis ?? params.axis
  const taperRangeMin = params.taperRangeMin ?? params.rangeMin
  const taperRangeMax = params.taperRangeMax ?? params.rangeMax
  const twistRangeMin = params.twistRangeMin ?? params.rangeMin
  const twistRangeMax = params.twistRangeMax ?? params.rangeMax
  const bendRangeMin = params.bendRangeMin ?? params.rangeMin
  const bendRangeMax = params.bendRangeMax ?? params.rangeMax

  const sameRange = (aMin: number, aMax: number, bMin: number, bMax: number) =>
    Math.abs(aMin - bMin) <= 1e-6 && Math.abs(aMax - bMax) <= 1e-6

  // Build ordered list of passes grouped only when consecutive ops share axis & range.
  const passes: Array<{
    axis: DeformAxis
    rangeMin: number
    rangeMax: number
    taper: number
    twistDeg: number
    bendDeg: number
  }> = []
  const taperTwistSame =
    hasTaper &&
    hasTwist &&
    taperAxis === twistAxis &&
    sameRange(taperRangeMin, taperRangeMax, twistRangeMin, twistRangeMax)
  if (taperTwistSame) {
    if (
      hasBend &&
      bendAxis === taperAxis &&
      sameRange(taperRangeMin, taperRangeMax, bendRangeMin, bendRangeMax)
    ) {
      passes.push({
        axis: taperAxis,
        rangeMin: taperRangeMin,
        rangeMax: taperRangeMax,
        taper: params.taper,
        twistDeg: params.twistDeg,
        bendDeg,
      })
    } else {
      passes.push({
        axis: taperAxis,
        rangeMin: taperRangeMin,
        rangeMax: taperRangeMax,
        taper: params.taper,
        twistDeg: params.twistDeg,
        bendDeg: 0,
      })
      if (hasBend) {
        passes.push({
          axis: bendAxis,
          rangeMin: bendRangeMin,
          rangeMax: bendRangeMax,
          taper: 0,
          twistDeg: 0,
          bendDeg,
        })
      }
    }
  } else {
    if (hasTaper) {
      passes.push({
        axis: taperAxis,
        rangeMin: taperRangeMin,
        rangeMax: taperRangeMax,
        taper: params.taper,
        twistDeg: 0,
        bendDeg: 0,
      })
    }
    if (hasTwist) {
      if (
        hasBend &&
        bendAxis === twistAxis &&
        sameRange(twistRangeMin, twistRangeMax, bendRangeMin, bendRangeMax)
      ) {
        passes.push({
          axis: twistAxis,
          rangeMin: twistRangeMin,
          rangeMax: twistRangeMax,
          taper: 0,
          twistDeg: params.twistDeg,
          bendDeg,
        })
      } else {
        passes.push({
          axis: twistAxis,
          rangeMin: twistRangeMin,
          rangeMax: twistRangeMax,
          taper: 0,
          twistDeg: params.twistDeg,
          bendDeg: 0,
        })
        if (hasBend) {
          passes.push({
            axis: bendAxis,
            rangeMin: bendRangeMin,
            rangeMax: bendRangeMax,
            taper: 0,
            twistDeg: 0,
            bendDeg,
          })
        }
      }
    } else if (hasBend) {
      passes.push({
        axis: bendAxis,
        rangeMin: bendRangeMin,
        rangeMax: bendRangeMax,
        taper: 0,
        twistDeg: 0,
        bendDeg,
      })
    }
  }

  if (passes.length === 1) {
    const p = passes[0]
    const singleParams: DeformParams = {
      ...params,
      axis: p.axis,
      rangeMin: p.rangeMin,
      rangeMax: p.rangeMax,
    }
    return deformGeometrySingleAxis(sourceGeometry, singleParams, p.axis, postScale, options)
  }

  let current = sourceGeometry
  for (let i = 0; i < passes.length; i++) {
    const pass = passes[i]
    const isFirst = i === 0
    const isLast = i === passes.length - 1
    const passParams: DeformParams = {
      ...params,
      axis: pass.axis,
      taperAxis: pass.axis,
      twistAxis: pass.axis,
      bendAxis: pass.axis,
      rangeMin: pass.rangeMin,
      rangeMax: pass.rangeMax,
      taperRangeMin: pass.rangeMin,
      taperRangeMax: pass.rangeMax,
      twistRangeMin: pass.rangeMin,
      twistRangeMax: pass.rangeMax,
      bendRangeMin: pass.rangeMin,
      bendRangeMax: pass.rangeMax,
      taper: pass.taper,
      twistDeg: pass.twistDeg,
      bendDeg: pass.bendDeg,
    }
    const next = deformGeometrySingleAxis(
      current,
      passParams,
      pass.axis,
      isLast ? postScale : undefined,
      {
        preScale: isFirst ? options?.preScale : undefined,
        preview: isLast ? options?.preview : true,
      }
    )
    if (!isFirst && current !== sourceGeometry) {
      current.dispose()
    }
    current = next
  }
  return current
}

export function applyDeformModifier(
  obj: SceneObject,
  rawParams: DeformParams
): SceneObject {
  if (obj.isAssembly) return obj
  const params = sanitizeDeformParams(rawParams)
  const base = obj.deformBaseGeometry ?? obj.geometry

  if (!hasActiveDeform(params)) {
    const restored = base.clone()
    restored.computeBoundingBox()
    restored.computeBoundingSphere()
    const keepSettings =
      params.axis !== DEFAULT_DEFORM_PARAMS.axis ||
      params.taperAxis !== DEFAULT_DEFORM_PARAMS.taperAxis ||
      params.twistAxis !== DEFAULT_DEFORM_PARAMS.twistAxis ||
      params.bendAxis !== DEFAULT_DEFORM_PARAMS.bendAxis ||
      params.taperMode !== DEFAULT_DEFORM_PARAMS.taperMode ||
      params.twistMode !== DEFAULT_DEFORM_PARAMS.twistMode ||
      params.bendMode !== DEFAULT_DEFORM_PARAMS.bendMode ||
      params.taperCurve !== undefined ||
      params.rangeMin !== DEFAULT_DEFORM_PARAMS.rangeMin ||
      params.rangeMax !== DEFAULT_DEFORM_PARAMS.rangeMax ||
      params.taperRangeMin !== DEFAULT_DEFORM_PARAMS.taperRangeMin ||
      params.taperRangeMax !== DEFAULT_DEFORM_PARAMS.taperRangeMax ||
      params.twistRangeMin !== DEFAULT_DEFORM_PARAMS.twistRangeMin ||
      params.twistRangeMax !== DEFAULT_DEFORM_PARAMS.twistRangeMax ||
      params.bendRangeMin !== DEFAULT_DEFORM_PARAMS.bendRangeMin ||
      params.bendRangeMax !== DEFAULT_DEFORM_PARAMS.bendRangeMax
    return {
      ...obj,
      geometry: restored,
      deformBaseGeometry: undefined,
      deform: keepSettings ? params : undefined,
      baseDim: baseDimCmFromGeometry(restored),
    }
  }

  const { sx, sy, sz } = obj.scale
  const hasScale =
    Math.abs(sx - 1) > 1e-6 ||
    Math.abs(sy - 1) > 1e-6 ||
    Math.abs(sz - 1) > 1e-6

  let deformed: THREE.BufferGeometry
  if (
    hasScale &&
    Math.abs(sx) > 1e-6 &&
    Math.abs(sy) > 1e-6 &&
    Math.abs(sz) > 1e-6
  ) {
    deformed = deformGeometry(
      base,
      params,
      { x: 1 / sx, y: 1 / sy, z: 1 / sz },
      { preScale: { x: sx, y: sy, z: sz } }
    )
  } else {
    deformed = deformGeometry(base, params)
  }

  return {
    ...obj,
    geometry: deformed,
    deformBaseGeometry: base,
    deform: params,
    baseDim: baseDimCmFromGeometry(deformed),
  }
}

export function bakeDeformModifier(obj: SceneObject): SceneObject {
  if (obj.isAssembly || !obj.deform) return obj
  return {
    ...obj,
    deformBaseGeometry: undefined,
    deform: undefined,
    baseDim: baseDimCmFromGeometry(obj.geometry),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}
