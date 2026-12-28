import * as THREE from "three"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { ManifoldApi, ManifoldInstance } from "./manifoldTypes"

export interface WatertightReport {
  isWatertight: boolean
  openEdgeCount: number
  nonManifoldEdgeCount: number
  degenerateTriCount: number
  duplicateTriCount: number
  invertedVolume: boolean
  windingMismatchCount: number
  triCount: number
}

const watertightCache = new WeakMap<THREE.BufferGeometry, WatertightReport>()

function defectScore(r: WatertightReport): number {
  return (
    r.openEdgeCount +
    r.nonManifoldEdgeCount * 3 +
    r.windingMismatchCount * 2 +
    r.duplicateTriCount * 2 +
    (r.invertedVolume ? 1 : 0)
  )
}

function getQuantizedVertexIdMap(
  pos: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
  tolerance: number
): { vertIds: Int32Array; uniquePos: Float64Array; uniqueCount: number } {
  const count = pos.count
  const invTol = 1 / Math.max(tolerance, 1e-8)
  const map = new Map<string, number>()
  const vertIds = new Int32Array(count)
  const coords: number[] = []
  let uniqueCount = 0

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      vertIds[i] = -1
      continue
    }
    const qx = Math.round(x * invTol)
    const qy = Math.round(y * invTol)
    const qz = Math.round(z * invTol)
    const key = `${qx},${qy},${qz}`
    let id = map.get(key)
    if (id === undefined) {
      id = uniqueCount++
      map.set(key, id)
      coords.push(x, y, z)
    }
    vertIds[i] = id
  }

  return {
    vertIds,
    uniquePos: Float64Array.from(coords),
    uniqueCount,
  }
}

function edgeKeyPair(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`
}

/**
 * Checks whether a BufferGeometry forms a closed, watertight, 2-manifold solid.
 * Uses quantized vertex welding so non-indexed meshes (e.g. STL / Manifold output)
 * are inspected accurately. Results are WeakMap-cached per BufferGeometry instance.
 */
export function checkMeshWatertight(
  geometry: THREE.BufferGeometry,
  weldTolerance = 1e-4
): WatertightReport {
  if (weldTolerance === 1e-4) {
    const cached = watertightCache.get(geometry)
    if (cached) return cached
  }

  const pos = geometry.getAttribute("position")
  const index = geometry.index
  const triCount = pos
    ? index
      ? Math.floor(index.count / 3)
      : Math.floor(pos.count / 3)
    : 0

  if (!pos || triCount === 0) {
    const empty: WatertightReport = {
      isWatertight: false,
      openEdgeCount: 0,
      nonManifoldEdgeCount: 0,
      degenerateTriCount: 0,
      duplicateTriCount: 0,
      invertedVolume: false,
      windingMismatchCount: 0,
      triCount: 0,
    }
    if (weldTolerance === 1e-4) watertightCache.set(geometry, empty)
    return empty
  }

  const { vertIds, uniquePos } = getQuantizedVertexIdMap(pos, weldTolerance)

  const undirectedCounts = new Map<string, number>()
  const directedCounts = new Map<string, number>()
  const seenTris = new Set<string>()
  let degenerateTriCount = 0
  let duplicateTriCount = 0
  let signedSixVol = 0

  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3
    const rawA = index ? index.getX(t3) : t3
    const rawB = index ? index.getX(t3 + 1) : t3 + 1
    const rawC = index ? index.getX(t3 + 2) : t3 + 2
    const ia = vertIds[rawA]
    const ib = vertIds[rawB]
    const ic = vertIds[rawC]

    if (ia < 0 || ib < 0 || ic < 0 || ia === ib || ib === ic || ic === ia) {
      degenerateTriCount++
      continue
    }

    const ax = uniquePos[ia * 3]
    const ay = uniquePos[ia * 3 + 1]
    const az = uniquePos[ia * 3 + 2]
    const bx = uniquePos[ib * 3]
    const by = uniquePos[ib * 3 + 1]
    const bz = uniquePos[ib * 3 + 2]
    const cx = uniquePos[ic * 3]
    const cy = uniquePos[ic * 3 + 1]
    const cz = uniquePos[ic * 3 + 2]

    signedSixVol +=
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx)

    let s0 = ia
    let s1 = ib
    let s2 = ic
    if (s0 > s1) { const tmp = s0; s0 = s1; s1 = tmp }
    if (s1 > s2) { const tmp = s1; s1 = s2; s2 = tmp }
    if (s0 > s1) { const tmp = s0; s0 = s1; s1 = tmp }
    const triKey = `${s0},${s1},${s2}`
    if (seenTris.has(triKey)) {
      duplicateTriCount++
      continue
    }
    seenTris.add(triKey)

    const edges: Array<[number, number]> = [
      [ia, ib],
      [ib, ic],
      [ic, ia],
    ]
    for (const [u, v] of edges) {
      const uk = edgeKeyPair(u, v)
      undirectedCounts.set(uk, (undirectedCounts.get(uk) ?? 0) + 1)
      const dk = `${u}>${v}`
      directedCounts.set(dk, (directedCounts.get(dk) ?? 0) + 1)
    }
  }

  let openEdgeCount = 0
  let nonManifoldEdgeCount = 0
  let windingMismatchCount = 0

  for (const [uk, count] of undirectedCounts) {
    if (count === 1) {
      openEdgeCount++
    } else if (count > 2) {
      nonManifoldEdgeCount++
    } else if (count === 2) {
      const sep = uk.indexOf(":")
      const a = Number(uk.slice(0, sep))
      const b = Number(uk.slice(sep + 1))
      const ab = directedCounts.get(`${a}>${b}`) ?? 0
      const ba = directedCounts.get(`${b}>${a}`) ?? 0
      if (ab !== 1 || ba !== 1) {
        windingMismatchCount++
      }
    }
  }

  const invertedVolume = signedSixVol < -1e-6
  const isWatertight =
    seenTris.size >= 4 &&
    openEdgeCount === 0 &&
    nonManifoldEdgeCount === 0 &&
    windingMismatchCount === 0 &&
    duplicateTriCount === 0

  const report: WatertightReport = {
    isWatertight,
    openEdgeCount,
    nonManifoldEdgeCount,
    degenerateTriCount,
    duplicateTriCount,
    invertedVolume,
    windingMismatchCount,
    triCount: seenTris.size,
  }

  if (weldTolerance === 1e-4) {
    watertightCache.set(geometry, report)
  }
  return report
}

export function invalidateWatertightCache(geometry: THREE.BufferGeometry): void {
  watertightCache.delete(geometry)
}

/**
 * Computes total signed volume of a BufferGeometry (positive for outward CCW winding).
 */
export function computeSignedVolume(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute("position")
  if (!pos) return 0
  const index = geometry.index
  const triCount = index
    ? Math.floor(index.count / 3)
    : Math.floor(pos.count / 3)
  let signedSixVol = 0
  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3
    const ia = index ? index.getX(t3) : t3
    const ib = index ? index.getX(t3 + 1) : t3 + 1
    const ic = index ? index.getX(t3 + 2) : t3 + 2
    const ax = pos.getX(ia), ay = pos.getY(ia), az = pos.getZ(ia)
    const bx = pos.getX(ib), by = pos.getY(ib), bz = pos.getZ(ib)
    const cx = pos.getX(ic), cy = pos.getY(ic), cz = pos.getZ(ic)
    signedSixVol +=
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx)
  }
  return signedSixVol / 6
}

function flipWindingNonIndexed(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = source.index ? source.toNonIndexed() : source.clone()
  const pos = nonIdx.getAttribute("position") as THREE.BufferAttribute
  const arr = pos.array as Float32Array
  for (let i = 0; i + 8 < arr.length; i += 9) {
    const x1 = arr[i + 3], y1 = arr[i + 4], z1 = arr[i + 5]
    arr[i + 3] = arr[i + 6]
    arr[i + 4] = arr[i + 7]
    arr[i + 5] = arr[i + 8]
    arr[i + 6] = x1
    arr[i + 7] = y1
    arr[i + 8] = z1
  }
  pos.needsUpdate = true
  nonIdx.computeVertexNormals()
  nonIdx.computeBoundingBox()
  nonIdx.computeBoundingSphere()
  return nonIdx
}

/**
 * Strips extra attributes, drops NaN/Inf/zero-area triangles, welds vertices at
 * `weldTolerance`, removes post-weld degenerates and exact duplicate triangles.
 */
export function cleanAndWeldGeometry(
  source: THREE.BufferGeometry,
  weldTolerance: number,
  _areaEpsSq = 1e-16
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
    // Keep finite sliver triangles until after vertex welding; deleting them
    // before welding rips holes (open edges) into watertight meshes.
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
    const seen = new Set<string>()
    const validIdx: number[] = []
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const i0 = arr[i]
      const i1 = arr[i + 1]
      const i2 = arr[i + 2]
      if (i0 === i1 || i1 === i2 || i2 === i0) continue
      let s0 = i0
      let s1 = i1
      let s2 = i2
      if (s0 > s1) { const tmp = s0; s0 = s1; s1 = tmp }
      if (s1 > s2) { const tmp = s1; s1 = s2; s2 = tmp }
      if (s0 > s1) { const tmp = s0; s0 = s1; s1 = tmp }
      const key = `${s0},${s1},${s2}`
      if (seen.has(key)) continue
      seen.add(key)
      validIdx.push(i0, i1, i2)
    }
    if (validIdx.length !== arr.length) {
      welded.setIndex(validIdx)
    }
  }
  return welded
}

/**
 * Splits open-edge triangles at collinear T-junction vertices lying directly on the edge.
 * Strictly preserves exact surface geometry and vertex positions.
 */
function splitTJunctions(
  positions: number[],
  indices: number[],
  eps: number
): number {
  const triCount = Math.floor(indices.length / 3)
  if (triCount === 0) return 0

  const edgeTris = new Map<string, Array<{ tri: number; a: number; b: number; opp: number }>>()
  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3]
    const i1 = indices[t * 3 + 1]
    const i2 = indices[t * 3 + 2]
    const edges: Array<[number, number, number]> = [
      [i0, i1, i2],
      [i1, i2, i0],
      [i2, i0, i1],
    ]
    for (const [a, b, opp] of edges) {
      const uk = edgeKeyPair(a, b)
      let list = edgeTris.get(uk)
      if (!list) {
        list = []
        edgeTris.set(uk, list)
      }
      list.push({ tri: t, a, b, opp })
    }
  }

  const openVertsSet = new Set<number>()
  const openEdges: Array<{ tri: number; a: number; b: number; opp: number }> = []
  for (const list of edgeTris.values()) {
    if (list.length === 1) {
      openEdges.push(list[0])
      openVertsSet.add(list[0].a)
      openVertsSet.add(list[0].b)
    }
  }

  // Only practical when open boundary is reasonably sized
  if (openEdges.length === 0 || openEdges.length > 8000 || openVertsSet.size > 8000) {
    return 0
  }

  const openVerts = Array.from(openVertsSet)
  const epsSq = eps * eps
  const triSplit = new Uint8Array(triCount)
  let splitCount = 0

  for (const e of openEdges) {
    if (triSplit[e.tri]) continue
    const ax = positions[e.a * 3], ay = positions[e.a * 3 + 1], az = positions[e.a * 3 + 2]
    const bx = positions[e.b * 3], by = positions[e.b * 3 + 1], bz = positions[e.b * 3 + 2]
    const abx = bx - ax, aby = by - ay, abz = bz - az
    const abLenSq = abx * abx + aby * aby + abz * abz
    if (abLenSq <= epsSq * 4) continue

    const minX = Math.min(ax, bx) - eps, maxX = Math.max(ax, bx) + eps
    const minY = Math.min(ay, by) - eps, maxY = Math.max(ay, by) + eps
    const minZ = Math.min(az, bz) - eps, maxZ = Math.max(az, bz) + eps

    let bestV = -1
    let bestDistSq = epsSq

    for (let k = 0; k < openVerts.length; k++) {
      const v = openVerts[k]
      if (v === e.a || v === e.b || v === e.opp) continue
      const vx = positions[v * 3], vy = positions[v * 3 + 1], vz = positions[v * 3 + 2]
      if (vx < minX || vx > maxX || vy < minY || vy > maxY || vz < minZ || vz > maxZ) continue
      const t = ((vx - ax) * abx + (vy - ay) * aby + (vz - az) * abz) / abLenSq
      if (t <= 1e-4 || t >= 1 - 1e-4) continue
      const px = ax + t * abx
      const py = ay + t * aby
      const pz = az + t * abz
      const dx = vx - px, dy = vy - py, dz = vz - pz
      const dSq = dx * dx + dy * dy + dz * dz
      if (dSq < bestDistSq) {
        bestDistSq = dSq
        bestV = v
      }
    }

    if (bestV !== -1) {
      // Replace triangle (a, b, opp) with (a, bestV, opp) and (bestV, b, opp)
      const base = e.tri * 3
      indices[base] = e.a
      indices[base + 1] = bestV
      indices[base + 2] = e.opp
      indices.push(bestV, e.b, e.opp)
      triSplit[e.tri] = 1
      splitCount++
    }
  }

  return splitCount
}

/**
 * Removes dangling fin triangles attached along a non-manifold edge (count > 2)
 * whose other edges are open (count === 1). Preserves the valid shell untouched.
 */
function removeDanglingFins(indices: number[]): number {
  let removedTotal = 0
  for (let pass = 0; pass < 4; pass++) {
    const triCount = Math.floor(indices.length / 3)
    const edgeCounts = new Map<string, number>()
    for (let t = 0; t < triCount; t++) {
      const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2]
      edgeCounts.set(edgeKeyPair(a, b), (edgeCounts.get(edgeKeyPair(a, b)) ?? 0) + 1)
      edgeCounts.set(edgeKeyPair(b, c), (edgeCounts.get(edgeKeyPair(b, c)) ?? 0) + 1)
      edgeCounts.set(edgeKeyPair(c, a), (edgeCounts.get(edgeKeyPair(c, a)) ?? 0) + 1)
    }

    const keep: number[] = []
    let removedThisPass = 0
    for (let t = 0; t < triCount; t++) {
      const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2]
      const c0 = edgeCounts.get(edgeKeyPair(a, b)) ?? 0
      const c1 = edgeCounts.get(edgeKeyPair(b, c)) ?? 0
      const c2 = edgeCounts.get(edgeKeyPair(c, a)) ?? 0
      const hasNonManifold = c0 > 2 || c1 > 2 || c2 > 2
      const openCount = (c0 === 1 ? 1 : 0) + (c1 === 1 ? 1 : 0) + (c2 === 1 ? 1 : 0)
      if (hasNonManifold && openCount >= 1) {
        removedThisPass++
        continue
      }
      keep.push(a, b, c)
    }
    if (removedThisPass === 0) break
    removedTotal += removedThisPass
    indices.length = 0
    for (let i = 0; i < keep.length; i++) indices.push(keep[i])
  }
  return removedTotal
}

/**
 * Removes degenerate (repeated vertex) and exact duplicate triangles (regardless
 * of winding order) in place. Safe to run after splitting or capping steps.
 */
function dedupAndCleanIndicesInPlace(indices: number[]): number {
  const seen = new Set<string>()
  let write = 0
  let removed = 0
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i]
    const b = indices[i + 1]
    const c = indices[i + 2]
    if (a === b || b === c || c === a) {
      removed++
      continue
    }
    let s0 = a
    let s1 = b
    let s2 = c
    if (s0 > s1) { const tmp = s0; s0 = s1; s1 = tmp }
    if (s1 > s2) { const tmp = s1; s1 = s2; s2 = tmp }
    if (s0 > s1) { const tmp = s0; s0 = s1; s1 = tmp }
    const key = `${s0},${s1},${s2}`
    if (seen.has(key)) {
      removed++
      continue
    }
    seen.add(key)
    indices[write++] = a
    indices[write++] = b
    indices[write++] = c
  }
  indices.length = write
  return removed
}

function triangleAreaSq(positions: number[], a: number, b: number, c: number): number {
  const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2]
  const abx = positions[b * 3] - ax, aby = positions[b * 3 + 1] - ay, abz = positions[b * 3 + 2] - az
  const acx = positions[c * 3] - ax, acy = positions[c * 3 + 1] - ay, acz = positions[c * 3 + 2] - az
  const cx = aby * acz - abz * acy
  const cy = abz * acx - abx * acz
  const cz = abx * acy - aby * acx
  return cx * cx + cy * cy + cz * cz
}

/**
 * Removes extra internal/non-manifold triangles whose ALL 3 edges have count > 2.
 * Updates live edge counts after each removal so it NEVER opens a hole or breaks
 * a valid 2-manifold face.
 */
function removeInternalNonManifoldTris(
  positions: number[],
  indices: number[]
): number {
  const triCount = Math.floor(indices.length / 3)
  if (triCount === 0) return 0

  const edgeCounts = new Map<string, number>()
  const addEdge = (u: number, v: number, delta: number) => {
    const k = edgeKeyPair(u, v)
    edgeCounts.set(k, (edgeCounts.get(k) ?? 0) + delta)
  }
  for (let t = 0; t < triCount; t++) {
    const b = t * 3
    addEdge(indices[b], indices[b + 1], 1)
    addEdge(indices[b + 1], indices[b + 2], 1)
    addEdge(indices[b + 2], indices[b], 1)
  }

  // Collect candidate triangles whose 3 edges are all non-manifold (> 2).
  // Sort smallest-area first so slivers/internal bridges are stripped before large faces.
  const candidates: Array<{ tri: number; areaSq: number }> = []
  for (let t = 0; t < triCount; t++) {
    const b = t * 3
    const i0 = indices[b], i1 = indices[b + 1], i2 = indices[b + 2]
    if (
      (edgeCounts.get(edgeKeyPair(i0, i1)) ?? 0) > 2 &&
      (edgeCounts.get(edgeKeyPair(i1, i2)) ?? 0) > 2 &&
      (edgeCounts.get(edgeKeyPair(i2, i0)) ?? 0) > 2
    ) {
      candidates.push({ tri: t, areaSq: triangleAreaSq(positions, i0, i1, i2) })
    }
  }
  if (candidates.length === 0) return 0
  candidates.sort((a, b) => a.areaSq - b.areaSq)

  const deleted = new Uint8Array(triCount)
  let removed = 0
  for (const cand of candidates) {
    const b = cand.tri * 3
    const i0 = indices[b], i1 = indices[b + 1], i2 = indices[b + 2]
    // Re-check live counts so removing an earlier candidate never causes a hole.
    if (
      (edgeCounts.get(edgeKeyPair(i0, i1)) ?? 0) > 2 &&
      (edgeCounts.get(edgeKeyPair(i1, i2)) ?? 0) > 2 &&
      (edgeCounts.get(edgeKeyPair(i2, i0)) ?? 0) > 2
    ) {
      deleted[cand.tri] = 1
      addEdge(i0, i1, -1)
      addEdge(i1, i2, -1)
      addEdge(i2, i0, -1)
      removed++
    }
  }

  if (removed === 0) return 0
  let write = 0
  for (let t = 0; t < triCount; t++) {
    if (deleted[t]) continue
    const b = t * 3
    indices[write++] = indices[b]
    indices[write++] = indices[b + 1]
    indices[write++] = indices[b + 2]
  }
  indices.length = write
  return removed
}

/**
 * Local strip-and-cap fallback for remaining odd non-manifold edges (e.g. count === 3
 * from CSG/Twist). Iteratively deletes the worst incident triangle on a non-manifold
 * edge (preferring triangles with more non-manifold edges, then smallest area),
 * removes any exposed dangling fins, deduplicates, harmonizes winding, and caps
 * resulting boundary loops via ear-clipping.
 */
function stripWorstNonManifoldAndCap(
  positions: number[],
  indices: number[],
  maxSteps = 48
): number {
  let stripped = 0
  for (let step = 0; step < maxSteps; step++) {
    const triCount = Math.floor(indices.length / 3)
    if (triCount < 4) break

    const edgeTris = new Map<string, number[]>()
    for (let t = 0; t < triCount; t++) {
      const b = t * 3
      const i0 = indices[b], i1 = indices[b + 1], i2 = indices[b + 2]
      for (const k of [edgeKeyPair(i0, i1), edgeKeyPair(i1, i2), edgeKeyPair(i2, i0)]) {
        let list = edgeTris.get(k)
        if (!list) {
          list = []
          edgeTris.set(k, list)
        }
        list.push(t)
      }
    }

    let targetEdgeTris: number[] | null = null
    for (const list of edgeTris.values()) {
      if (list.length > 2) {
        targetEdgeTris = list
        break
      }
    }
    if (!targetEdgeTris) break

    // Score incident triangles: prefer those with MORE non-manifold edges,
    // fewer valid 2-manifold edges (so we avoid opening healthy faces), and smaller area.
    let worstTri = -1
    let worstNmCount = -1
    let worstOpenDelta = Infinity
    let worstAreaSq = Infinity

    for (const t of targetEdgeTris) {
      const b = t * 3
      const i0 = indices[b], i1 = indices[b + 1], i2 = indices[b + 2]
      const c0 = edgeTris.get(edgeKeyPair(i0, i1))?.length ?? 0
      const c1 = edgeTris.get(edgeKeyPair(i1, i2))?.length ?? 0
      const c2 = edgeTris.get(edgeKeyPair(i2, i0))?.length ?? 0
      const nmCount = (c0 > 2 ? 1 : 0) + (c1 > 2 ? 1 : 0) + (c2 > 2 ? 1 : 0)
      const openDelta = (c0 === 2 ? 1 : 0) + (c1 === 2 ? 1 : 0) + (c2 === 2 ? 1 : 0)
      const areaSq = triangleAreaSq(positions, i0, i1, i2)

      if (
        nmCount > worstNmCount ||
        (nmCount === worstNmCount && openDelta < worstOpenDelta) ||
        (nmCount === worstNmCount && openDelta === worstOpenDelta && areaSq < worstAreaSq)
      ) {
        worstTri = t
        worstNmCount = nmCount
        worstOpenDelta = openDelta
        worstAreaSq = areaSq
      }
    }

    if (worstTri < 0) break
    indices.splice(worstTri * 3, 3)
    stripped++
    removeDanglingFins(indices)
  }

  if (stripped === 0) return 0
  dedupAndCleanIndicesInPlace(indices)
  harmonizeComponentWinding(positions, indices)
  capBoundaryLoopsInPlace(positions, indices)
  removeDanglingFins(indices)
  dedupAndCleanIndicesInPlace(indices)
  harmonizeComponentWinding(positions, indices)
  return stripped
}

/**
 * Splits non-manifold pinched edges (4, 6, ... incident triangles) into clean
 * 2-manifold edge pairs by duplicating the shared edge vertices for each extra pair
 * and nudging them by `nudgeDist` (sub-micron, e.g. 0.0005 mm) toward their sheet.
 * Preserves every single triangle and the exact shape of the model.
 */
function splitNonManifoldEdges(
  positions: number[],
  indices: number[],
  nudgeDist = 5e-4
): number {
  const triCount = Math.floor(indices.length / 3)
  if (triCount === 0) return 0

  type Inc = { tri: number; a: number; b: number; opp: number; forward: boolean }
  const edgeMap = new Map<string, Inc[]>()

  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3]
    const i1 = indices[t * 3 + 1]
    const i2 = indices[t * 3 + 2]
    const triples: Array<[number, number, number]> = [
      [i0, i1, i2],
      [i1, i2, i0],
      [i2, i0, i1],
    ]
    for (const [u, v, opp] of triples) {
      const a = Math.min(u, v)
      const b = Math.max(u, v)
      const uk = `${a}:${b}`
      let list = edgeMap.get(uk)
      if (!list) {
        list = []
        edgeMap.set(uk, list)
      }
      list.push({ tri: t, a, b, opp, forward: u === a })
    }
  }

  let splitEdges = 0
  const edgeDir = new THREE.Vector3()
  const tmpOpp = new THREE.Vector3()
  const perp = new THREE.Vector3()

  const perpDirFor = (inc: Inc): THREE.Vector3 => {
    const ax = positions[inc.a * 3], ay = positions[inc.a * 3 + 1], az = positions[inc.a * 3 + 2]
    const bx = positions[inc.b * 3], by = positions[inc.b * 3 + 1], bz = positions[inc.b * 3 + 2]
    const ox = positions[inc.opp * 3], oy = positions[inc.opp * 3 + 1], oz = positions[inc.opp * 3 + 2]
    edgeDir.set(bx - ax, by - ay, bz - az)
    const lenSq = edgeDir.lengthSq()
    tmpOpp.set(ox - ax, oy - ay, oz - az)
    if (lenSq > 1e-12) {
      const proj = tmpOpp.dot(edgeDir) / lenSq
      perp.copy(tmpOpp).addScaledVector(edgeDir, -proj)
    } else {
      perp.copy(tmpOpp)
    }
    if (perp.lengthSq() > 1e-12) perp.normalize()
    return perp.clone()
  }

  // Group vertex replacements per (edge pair) so adjacent non-manifold edges keep continuity
  const duplicateVert = (v: number, dir: THREE.Vector3): number => {
    const newIdx = positions.length / 3
    positions.push(
      positions[v * 3] + dir.x * nudgeDist,
      positions[v * 3 + 1] + dir.y * nudgeDist,
      positions[v * 3 + 2] + dir.z * nudgeDist
    )
    return newIdx
  }

  const replaceVertInTri = (tri: number, oldV: number, newV: number) => {
    const base = tri * 3
    if (indices[base] === oldV) indices[base] = newV
    else if (indices[base + 1] === oldV) indices[base + 1] = newV
    else if (indices[base + 2] === oldV) indices[base + 2] = newV
  }

  // Only split non-manifold edges whose incident triangles form clean pairs
  for (const list of edgeMap.values()) {
    if (list.length <= 2) continue
    const forwards = list.filter((x) => x.forward)
    const backwards = list.filter((x) => !x.forward)
    if (forwards.length < 2 || forwards.length !== backwards.length) continue

    const fDirs = forwards.map(perpDirFor)
    const bDirs = backwards.map(perpDirFor)
    const usedB = new Uint8Array(backwards.length)
    const pairs: Array<{ f: Inc; b: Inc; dir: THREE.Vector3 }> = []

    for (let i = 0; i < forwards.length; i++) {
      let bestJ = -1
      let bestDot = -2
      for (let j = 0; j < backwards.length; j++) {
        if (usedB[j]) continue
        const d = fDirs[i].dot(bDirs[j])
        if (d > bestDot) {
          bestDot = d
          bestJ = j
        }
      }
      if (bestJ === -1) break
      usedB[bestJ] = 1
      const avgDir = fDirs[i].clone().add(bDirs[bestJ])
      if (avgDir.lengthSq() > 1e-12) avgDir.normalize()
      else avgDir.copy(fDirs[i])
      pairs.push({ f: forwards[i], b: backwards[bestJ], dir: avgDir })
    }

    if (pairs.length < 2) continue
    const edgeA = list[0].a
    const edgeB = list[0].b

    // Keep pair 0 on original (edgeA, edgeB). Duplicate vertices for pairs 1..k-1.
    for (let p = 1; p < pairs.length; p++) {
      const pair = pairs[p]
      const newA = duplicateVert(edgeA, pair.dir)
      const newB = duplicateVert(edgeB, pair.dir)

      // Update BOTH triangles of this pair, AND any other triangles of the same
      // connected sheet around `edgeA` / `edgeB` sharing `pair.f.opp` or `pair.b.opp`
      // — updating just the pair keeps both sides of the edge manifold with zero cracks
      // only if we also propagate across the shared fan around edgeA/edgeB.
      // For the simple pinch-edge case (4 triangles on edge, each vertex shared by fan):
      // propagate via BFS over triangles incident to `edgeA` / `edgeB` starting from pair.f/pair.b
      // without crossing the opposite sheet.
      const sheetTris = new Set<number>([pair.f.tri, pair.b.tri])
      const replaceAroundVertex = (oldV: number, newV: number) => {
        // Walk triangles sharing oldV that are connected to sheetTris via edges not in `edgeA-edgeB`
        const vTris: number[] = []
        for (let t = 0; t < triCount; t++) {
          const b = t * 3
          if (indices[b] === oldV || indices[b + 1] === oldV || indices[b + 2] === oldV) {
            vTris.push(t)
          }
        }
        const otherEnd = oldV === edgeA ? edgeB : edgeA
        const isPair0Tri = (t: number) => t === pairs[0].f.tri || t === pairs[0].b.tri
        const visited = new Set<number>([pair.f.tri, pair.b.tri])
        const queue: number[] = [pair.f.tri, pair.b.tri]
        while (queue.length > 0) {
          const cur = queue.shift()!
          const cb = cur * 3
          const cv = [indices[cb], indices[cb + 1], indices[cb + 2]]
          const spokeVerts = cv.filter((v) => v !== oldV && v !== otherEnd)
          for (const sv of spokeVerts) {
            for (const nb of vTris) {
              if (visited.has(nb) || isPair0Tri(nb)) continue
              const nbB = nb * 3
              const hasSv =
                indices[nbB] === sv || indices[nbB + 1] === sv || indices[nbB + 2] === sv
              if (hasSv) {
                visited.add(nb)
                sheetTris.add(nb)
                queue.push(nb)
              }
            }
          }
        }
        for (const t of sheetTris) {
          replaceVertInTri(t, oldV, newV)
        }
      }

      replaceAroundVertex(edgeA, newA)
      replaceAroundVertex(edgeB, newB)
      splitEdges++
    }
  }

  return splitEdges
}

/**
 * Propagates consistent half-edge winding across every edge-connected component using BFS,
 * then ensures each component has positive outward signed volume.
 */
function harmonizeComponentWinding(positions: number[], indices: number[]): number {
  const triCount = Math.floor(indices.length / 3)
  if (triCount === 0) return 0

  type EdgeRef = { tri: number; u: number; v: number }
  const edgeMap = new Map<string, EdgeRef[]>()

  for (let t = 0; t < triCount; t++) {
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2]
    const pairs: Array<[number, number]> = [[a, b], [b, c], [c, a]]
    for (const [u, v] of pairs) {
      const uk = edgeKeyPair(u, v)
      let list = edgeMap.get(uk)
      if (!list) {
        list = []
        edgeMap.set(uk, list)
      }
      list.push({ tri: t, u, v })
    }
  }

  const visited = new Uint8Array(triCount)
  let flippedTotal = 0

  type CompInfo = {
    comp: number[]
    signedSixVol: number
    minX: number
    maxX: number
    minY: number
    maxY: number
    minZ: number
    maxZ: number
    px: number
    py: number
    pz: number
  }
  const components: CompInfo[] = []

  const isPointInsideComponent = (
    px: number,
    py: number,
    pz: number,
    otherComp: number[]
  ): boolean => {
    // Slightly tilted +X ray to avoid hitting box edges/vertices squarely
    const dx = 1
    const dy = 1.13e-4
    const dz = 1.37e-4
    let hits = 0
    for (const t of otherComp) {
      const ia = indices[t * 3] * 3
      const ib = indices[t * 3 + 1] * 3
      const ic = indices[t * 3 + 2] * 3
      const v0x = positions[ia], v0y = positions[ia + 1], v0z = positions[ia + 2]
      const e1x = positions[ib] - v0x, e1y = positions[ib + 1] - v0y, e1z = positions[ib + 2] - v0z
      const e2x = positions[ic] - v0x, e2y = positions[ic + 1] - v0y, e2z = positions[ic + 2] - v0z
      const hx = dy * e2z - dz * e2y
      const hy = dz * e2x - dx * e2z
      const hz = dx * e2y - dy * e2x
      const a = e1x * hx + e1y * hy + e1z * hz
      if (Math.abs(a) < 1e-12) continue
      const f = 1 / a
      const sx = px - v0x, sy = py - v0y, sz = pz - v0z
      const u = f * (sx * hx + sy * hy + sz * hz)
      if (u < 0 || u > 1) continue
      const qx = sy * e1z - sz * e1y
      const qy = sz * e1x - sx * e1z
      const qz = sx * e1y - sy * e1x
      const v = f * (dx * qx + dy * qy + dz * qz)
      if (v < 0 || u + v > 1) continue
      const rayT = f * (e2x * qx + e2y * qy + e2z * qz)
      if (rayT > 1e-9) hits++
    }
    return (hits & 1) === 1
  }

  for (let start = 0; start < triCount; start++) {
    if (visited[start]) continue
    const comp: number[] = []
    const queue: number[] = [start]
    visited[start] = 1

    let head = 0
    while (head < queue.length) {
      const t = queue[head++]
      comp.push(t)
      const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2]
      const pairs: Array<[number, number]> = [[a, b], [b, c], [c, a]]
      for (const [u, v] of pairs) {
        const list = edgeMap.get(edgeKeyPair(u, v))
        if (!list || list.length !== 2) continue
        const other = list[0].tri === t ? list[1] : list[0]
        if (visited[other.tri]) continue
        // For consistent manifold winding, neighbor must traverse edge in opposite direction (v->u).
        // If it traverses u->v (same direction), flip the neighbor triangle!
        if (other.u === u && other.v === v) {
          const base = other.tri * 3
          const tmp = indices[base + 1]
          indices[base + 1] = indices[base + 2]
          indices[base + 2] = tmp
          // Update stored edge orientations for this flipped triangle
          const fa = indices[base], fb = indices[base + 1], fc = indices[base + 2]
          const fpairs: Array<[number, number]> = [[fa, fb], [fb, fc], [fc, fa]]
          for (const [fu, fv] of fpairs) {
            const flist = edgeMap.get(edgeKeyPair(fu, fv))
            if (!flist) continue
            for (const item of flist) {
              if (item.tri === other.tri) {
                item.u = fu
                item.v = fv
              }
            }
          }
          flippedTotal++
        }
        visited[other.tri] = 1
        queue.push(other.tri)
      }
    }

    let signedSixVol = 0
    let minX = Infinity, maxX = -Infinity
    let minY = Infinity, maxY = -Infinity
    let minZ = Infinity, maxZ = -Infinity
    let px = 0, py = 0, pz = 0
    let pickedPoint = false
    for (const t of comp) {
      const ia = indices[t * 3] * 3
      const ib = indices[t * 3 + 1] * 3
      const ic = indices[t * 3 + 2] * 3
      const ax = positions[ia], ay = positions[ia + 1], az = positions[ia + 2]
      const bx = positions[ib], by = positions[ib + 1], bz = positions[ib + 2]
      const cx = positions[ic], cy = positions[ic + 1], cz = positions[ic + 2]
      signedSixVol +=
        ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx)
      if (ax < minX) minX = ax; if (ax > maxX) maxX = ax
      if (bx < minX) minX = bx; if (bx > maxX) maxX = bx
      if (cx < minX) minX = cx; if (cx > maxX) maxX = cx
      if (ay < minY) minY = ay; if (ay > maxY) maxY = ay
      if (by < minY) minY = by; if (by > maxY) maxY = by
      if (cy < minY) minY = cy; if (cy > maxY) maxY = cy
      if (az < minZ) minZ = az; if (az > maxZ) maxZ = az
      if (bz < minZ) minZ = bz; if (bz > maxZ) maxZ = bz
      if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz
      if (!pickedPoint) {
        const e1x = bx - ax, e1y = by - ay, e1z = bz - az
        const e2x = cx - ax, e2y = cy - ay, e2z = cz - az
        const nx = e1y * e2z - e1z * e2y
        const ny = e1z * e2x - e1x * e2z
        const nz = e1x * e2y - e1y * e2x
        if (nx * nx + ny * ny + nz * nz > 1e-12) {
          px = (ax + bx + cx) / 3
          py = (ay + by + cy) / 3
          pz = (az + bz + cz) / 3
          pickedPoint = true
        }
      }
    }
    components.push({
      comp,
      signedSixVol,
      minX, maxX, minY, maxY, minZ, maxZ,
      px, py, pz,
    })
  }

  for (let i = 0; i < components.length; i++) {
    const ci = components[i]
    let depth = 0
    if (components.length > 1) {
      const absVolI = Math.abs(ci.signedSixVol)
      for (let j = 0; j < components.length; j++) {
        if (i === j) continue
        const cj = components[j]
        if (Math.abs(cj.signedSixVol) <= absVolI + 1e-6) continue
        if (
          ci.px < cj.minX || ci.px > cj.maxX ||
          ci.py < cj.minY || ci.py > cj.maxY ||
          ci.pz < cj.minZ || ci.pz > cj.maxZ
        ) {
          continue
        }
        if (isPointInsideComponent(ci.px, ci.py, ci.pz, cj.comp)) {
          depth++
        }
      }
    }
    const wantInward = (depth & 1) === 1
    const shouldFlip = wantInward
      ? ci.signedSixVol > 1e-6
      : ci.signedSixVol < -1e-6
    if (shouldFlip) {
      for (const t of ci.comp) {
        const base = t * 3
        const tmp = indices[base + 1]
        indices[base + 1] = indices[base + 2]
        indices[base + 2] = tmp
      }
      flippedTotal += ci.comp.length
    }
  }

  return flippedTotal
}

function triangulateLoopOnBestFitPlane(
  positions: number[],
  loop: number[]
): Array<[number, number, number]> | null {
  const n = loop.length
  if (n < 3) return null
  if (n === 3) return [[loop[0], loop[1], loop[2]]]
  if (n === 4) {
    const distSq = (i: number, j: number) => {
      const dx = positions[i * 3] - positions[j * 3]
      const dy = positions[i * 3 + 1] - positions[j * 3 + 1]
      const dz = positions[i * 3 + 2] - positions[j * 3 + 2]
      return dx * dx + dy * dy + dz * dz
    }
    // Split quad along shorter diagonal (zero added vertices)
    if (distSq(loop[0], loop[2]) <= distSq(loop[1], loop[3])) {
      return [
        [loop[0], loop[1], loop[2]],
        [loop[0], loop[2], loop[3]],
      ]
    }
    return [
      [loop[1], loop[2], loop[3]],
      [loop[1], loop[3], loop[0]],
    ]
  }

  // Newell normal for best-fit plane
  let nx = 0, ny = 0, nz = 0
  let cx = 0, cy = 0, cz = 0
  for (let i = 0; i < n; i++) {
    const a = loop[i]
    const b = loop[(i + 1) % n]
    const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2]
    const bx = positions[b * 3], by = positions[b * 3 + 1], bz = positions[b * 3 + 2]
    cx += ax; cy += ay; cz += az
    nx += (ay - by) * (az + bz)
    ny += (az - bz) * (ax + bx)
    nz += (ax - bx) * (ay + by)
  }
  cx /= n; cy /= n; cz /= n
  const normal = new THREE.Vector3(nx, ny, nz)
  if (normal.lengthSq() < 1e-10) return null
  normal.normalize()

  const ref = Math.abs(normal.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
  const u = new THREE.Vector3().crossVectors(ref, normal).normalize()
  const v = new THREE.Vector3().crossVectors(normal, u).normalize()

  const pts2d: THREE.Vector2[] = []
  for (let i = 0; i < n; i++) {
    const vi = loop[i]
    const dx = positions[vi * 3] - cx
    const dy = positions[vi * 3 + 1] - cy
    const dz = positions[vi * 3 + 2] - cz
    pts2d.push(new THREE.Vector2(dx * u.x + dy * u.y + dz * u.z, dx * v.x + dy * v.y + dz * v.z))
  }

  // Compute signed 2D area to verify orientation matches normal
  const area2d = THREE.ShapeUtils.area(pts2d)
  try {
    const faces = THREE.ShapeUtils.triangulateShape(pts2d, [])
    if (faces.length === n - 2) {
      const out: Array<[number, number, number]> = []
      for (const [f0, f1, f2] of faces) {
        // ShapeUtils returns CCW faces; match loop winding direction
        if (area2d >= 0) {
          out.push([loop[f0], loop[f1], loop[f2]])
        } else {
          out.push([loop[f0], loop[f2], loop[f1]])
        }
      }
      return out
    }
  } catch {
    // fall through to centroid fan
  }
  return null
}

/**
 * Caps closed boundary loops using exact ear-clipping on the best-fit plane
 * (shortest diagonal for quads, single tri for 3-loops, centroid fan fallback).
 * Strictly leaves all existing triangles and vertices untouched.
 */
function capBoundaryLoopsInPlace(positions: number[], indices: number[]): number {
  const directed = new Set<string>()
  const undirectedCounts = new Map<string, number>()

  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2]
    const edges: Array<[number, number]> = [[a, b], [b, c], [c, a]]
    for (const [u, v] of edges) {
      const uk = edgeKeyPair(u, v)
      undirectedCounts.set(uk, (undirectedCounts.get(uk) ?? 0) + 1)
      directed.add(`${u}>${v}`)
    }
  }

  const nextAdj = new Map<number, number[]>()
  let openCount = 0
  for (const [uk, count] of undirectedCounts) {
    if (count !== 1) continue
    openCount++
    const sep = uk.indexOf(":")
    const a = Number(uk.slice(0, sep))
    const b = Number(uk.slice(sep + 1))
    const hasAB = directed.has(`${a}>${b}`)
    const capFrom = hasAB ? b : a
    const capTo = hasAB ? a : b
    let list = nextAdj.get(capFrom)
    if (!list) {
      list = []
      nextAdj.set(capFrom, list)
    }
    list.push(capTo)
  }

  if (openCount === 0 || openCount > 40000) return 0

  const usedEdges = new Set<string>()
  let cappedLoops = 0

  for (const [start, neighbors] of nextAdj) {
    for (const firstNext of neighbors) {
      const startKey = `${start}>${firstNext}`
      if (usedEdges.has(startKey)) continue

      const loop: number[] = [start]
      let prev = start
      let curr = firstNext
      let closed = false
      usedEdges.add(startKey)

      const maxSteps = openCount + 2
      for (let step = 0; step < maxSteps; step++) {
        if (curr === start) {
          closed = true
          break
        }
        loop.push(curr)
        const nexts = nextAdj.get(curr)
        if (!nexts || nexts.length === 0) break
        const avail = nexts.filter((n) => !usedEdges.has(`${curr}>${n}`) && n !== prev)
        if (avail.length === 0) break
        // Prefer returning to start on pinch vertices to close smallest simple cycle first
        const candidate = avail.includes(start) ? start : avail[0]
        usedEdges.add(`${curr}>${candidate}`)
        prev = curr
        curr = candidate
      }

      if (!closed || loop.length < 3) continue

      const earTris = triangulateLoopOnBestFitPlane(positions, loop)
      if (earTris && earTris.length > 0) {
        for (const [t0, t1, t2] of earTris) {
          indices.push(t0, t1, t2)
        }
        cappedLoops++
      } else {
        // Fallback centroid fan
        let cx = 0, cy = 0, cz = 0
        for (const vi of loop) {
          cx += positions[vi * 3]
          cy += positions[vi * 3 + 1]
          cz += positions[vi * 3 + 2]
        }
        cx /= loop.length
        cy /= loop.length
        cz /= loop.length
        const centerIdx = positions.length / 3
        positions.push(cx, cy, cz)
        for (let k = 0; k < loop.length; k++) {
          indices.push(loop[k], loop[(k + 1) % loop.length], centerIdx)
        }
        cappedLoops++
      }
    }
  }

  return cappedLoops
}

function buildGeometryFromArrays(positions: number[], indices: number[]): THREE.BufferGeometry {
  const idxGeom = new THREE.BufferGeometry()
  idxGeom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  idxGeom.setIndex(indices)
  const out = idxGeom.toNonIndexed()
  idxGeom.dispose()
  out.computeVertexNormals()
  out.computeBoundingBox()
  out.computeBoundingSphere()
  return out
}

function tryManifoldRepair(
  manifoldApi: ManifoldApi,
  geometry: THREE.BufferGeometry,
  tolerances: number[]
): THREE.BufferGeometry | null {
  const { Manifold, Mesh } = manifoldApi
  for (const tol of tolerances) {
    const g = cleanAndWeldGeometry(geometry, tol)
    const p = g.getAttribute("position")
    const ix = g.index?.array
    if (!p || !ix || ix.length < 12) {
      g.dispose()
      continue
    }
    const vertProps = Float32Array.from(p.array as ArrayLike<number>)
    const triVerts = Uint32Array.from(ix as ArrayLike<number>)
    g.dispose()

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

    const attempt = (doMerge: boolean): ManifoldInstance | null => {
      try {
        const mesh = new Mesh({ numProp: 3, vertProperties: vertProps, triVerts })
        if (doMerge) mesh.merge()
        const m = new Manifold(mesh)
        if (m.status() === "NoError" && !m.isEmpty()) return m
        m.delete()
        return null
      } catch {
        return null
      }
    }

    const m = attempt(false) ?? attempt(true)
    if (!m) continue
    try {
      const outMesh = m.getMesh()
      const idxGeom = new THREE.BufferGeometry()
      idxGeom.setAttribute(
        "position",
        new THREE.BufferAttribute(Float32Array.from(outMesh.vertProperties), outMesh.numProp)
      )
      idxGeom.setIndex(new THREE.BufferAttribute(Uint32Array.from(outMesh.triVerts), 1))
      const out = idxGeom.toNonIndexed()
      idxGeom.dispose()
      out.computeVertexNormals()
      out.computeBoundingBox()
      out.computeBoundingSphere()
      return out
    } finally {
      m.delete()
    }
  }
  return null
}

/**
 * Geometry-preserving watertight repair — never voxelizes or remeshes the shape.
 * Progressively applies:
 * 1. Exact duplicate & zero-area removal + minimal vertex welding
 * 2. Dangling non-manifold fin removal
 * 3. Collinear T-junction edge splitting (exact geometry preservation)
 * 4. Connected-component BFS winding harmonization + outward orientation
 * 5. Ear-clipping hole capping on best-fit plane (exact quad/tri/concave caps)
 * 6. Optional Manifold merge validation (no voxelization)
 *
 * Returns the watertight mesh if achieved, or the best-effort improved geometry
 * when `allowPartial` is true.
 */
export function tryFastWatertightRepair(
  source: THREE.BufferGeometry,
  options?: { manifoldApi?: ManifoldApi | null; allowPartial?: boolean; force?: boolean }
): { geometry: THREE.BufferGeometry; repaired: boolean; report: WatertightReport } {
  const initialReport = checkMeshWatertight(source)
  if (!options?.force && initialReport.isWatertight && !initialReport.invertedVolume) {
    return { geometry: source, repaired: false, report: initialReport }
  }

  if (initialReport.isWatertight && initialReport.invertedVolume) {
    const flipped = flipWindingNonIndexed(source)
    const flippedReport = checkMeshWatertight(flipped)
    return { geometry: flipped, repaired: true, report: flippedReport }
  }

  const tolerances = [1e-6, 1e-5, 1e-4, 5e-4, 1e-3, 2e-3, 5e-3, 1e-2]
  let bestGeom: THREE.BufferGeometry | null = null
  let bestReport: WatertightReport = initialReport
  let bestScore = defectScore(initialReport)

  for (const tol of tolerances) {
    const areaEpsSq = tol >= 1e-3 ? 1e-10 : tol >= 1e-4 ? 1e-12 : 1e-16
    const welded = cleanAndWeldGeometry(source, tol, areaEpsSq)
    const posAttr = welded.getAttribute("position")
    const idxAttr = welded.index
    if (!posAttr || !idxAttr || idxAttr.count < 12) {
      welded.dispose()
      continue
    }

    const positions = Array.from(posAttr.array as ArrayLike<number>)
    const indices = Array.from(idxAttr.array as ArrayLike<number>)
    welded.dispose()

    // Check right after welding
    let candGeom = buildGeometryFromArrays(positions, indices)
    let candReport = checkMeshWatertight(candGeom)
    if (candReport.isWatertight && !candReport.invertedVolume) {
      if (bestGeom) bestGeom.dispose()
      return { geometry: candGeom, repaired: true, report: candReport }
    }
    const ws = defectScore(candReport)
    if (ws < bestScore) {
      if (bestGeom) bestGeom.dispose()
      bestGeom = candGeom
      bestReport = candReport
      bestScore = ws
    } else {
      candGeom.dispose()
    }

    // 1. Remove dangling non-manifold fin triangles
    removeDanglingFins(indices)
    // 2. Remove internal/extra non-manifold triangles whose edges are all > 2 (never opens holes)
    removeInternalNonManifoldTris(positions, indices)
    // 3. Split collinear T-junctions along open seams (multi-pass for edges with 2+ verts)
    const tEps = Math.max(tol * 2.5, 2e-4)
    for (let tp = 0; tp < 3; tp++) {
      if (splitTJunctions(positions, indices, tEps) === 0) break
    }
    dedupAndCleanIndicesInPlace(indices)
    // 4. Split pinched non-manifold edges (4+ incident tris on closed creases)
    splitNonManifoldEdges(positions, indices, Math.max(tol * 2, 5e-4))
    // 5. Harmonize triangle winding via BFS per connected component
    harmonizeComponentWinding(positions, indices)
    // 6. Cap closed boundary loops using ear-clipping on best-fit plane
    capBoundaryLoopsInPlace(positions, indices)
    // 7. Remove any dangling fins / internal nm tris / duplicates exposed after capping
    removeDanglingFins(indices)
    removeInternalNonManifoldTris(positions, indices)
    dedupAndCleanIndicesInPlace(indices)
    // 8. Re-orient any newly capped shells consistently outward
    harmonizeComponentWinding(positions, indices)

    candGeom = buildGeometryFromArrays(positions, indices)
    candReport = checkMeshWatertight(candGeom)
    if (candReport.isWatertight && !candReport.invertedVolume) {
      if (bestGeom) bestGeom.dispose()
      return { geometry: candGeom, repaired: true, report: candReport }
    }
    let fs = defectScore(candReport)
    if (fs < bestScore) {
      if (bestGeom) bestGeom.dispose()
      bestGeom = candGeom
      bestReport = candReport
      bestScore = fs
    } else {
      candGeom.dispose()
    }

    // 9. Local strip-and-cap fallback for remaining odd non-manifold edges (e.g. count === 3)
    if (candReport.nonManifoldEdgeCount > 0 && candReport.nonManifoldEdgeCount <= 64) {
      const stripPositions = positions.slice()
      const stripIndices = indices.slice()
      if (stripWorstNonManifoldAndCap(stripPositions, stripIndices) > 0) {
        const stripGeom = buildGeometryFromArrays(stripPositions, stripIndices)
        const stripReport = checkMeshWatertight(stripGeom)
        if (stripReport.isWatertight && !stripReport.invertedVolume) {
          if (bestGeom) bestGeom.dispose()
          return { geometry: stripGeom, repaired: true, report: stripReport }
        }
        const ss = defectScore(stripReport)
        if (ss < bestScore) {
          if (bestGeom) bestGeom.dispose()
          bestGeom = stripGeom
          bestReport = stripReport
          bestScore = ss
        } else {
          stripGeom.dispose()
        }
      }
    }
  }

  // Try lossless Manifold merge reconstruction if available
  const api = options?.manifoldApi
  if (api) {
    const candidateInput = bestGeom ?? source
    const manifoldOut = tryManifoldRepair(api, candidateInput, [1e-6, 1e-4, 1e-3])
    if (manifoldOut) {
      const mr = checkMeshWatertight(manifoldOut)
      if (mr.isWatertight && !mr.invertedVolume) {
        if (bestGeom) bestGeom.dispose()
        return { geometry: manifoldOut, repaired: true, report: mr }
      }
      const ms = defectScore(mr)
      if (ms < bestScore) {
        if (bestGeom) bestGeom.dispose()
        bestGeom = manifoldOut
        bestReport = mr
        bestScore = ms
      } else {
        manifoldOut.dispose()
      }
    }
  }

  if (options?.allowPartial && bestGeom && bestScore < defectScore(initialReport)) {
    return { geometry: bestGeom, repaired: true, report: bestReport }
  }

  if (bestGeom) bestGeom.dispose()
  return { geometry: source, repaired: false, report: initialReport }
}

/**
 * If source was watertight but esult (e.g. after mirror/simplify) is not,
 * try to repair esult. Returns the best available geometry.
 */
export function preserveWatertight(
  source: THREE.BufferGeometry,
  result: THREE.BufferGeometry
): THREE.BufferGeometry {
  try {
    if (!checkMeshWatertight(source).isWatertight) return result
    const rep = checkMeshWatertight(result)
    if (rep.isWatertight && !rep.invertedVolume) return result
    const fixed = tryFastWatertightRepair(result, { allowPartial: false })
    if (fixed.report.isWatertight && !fixed.report.invertedVolume) {
      if (fixed.geometry !== result) result.dispose()
      return fixed.geometry
    }
    if (fixed.geometry !== result) fixed.geometry.dispose()
  } catch (err) {
    console.warn("preserveWatertight failed", err)
  }
  return result
}
