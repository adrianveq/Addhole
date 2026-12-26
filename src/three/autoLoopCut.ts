import * as THREE from "three"
import { INTERSECTED, NOT_INTERSECTED } from "three-mesh-bvh"
import type { OrganicCutPoint } from "../types/editor"
import { ensureMeshBvh } from "./meshBvh"
import { hasSelfIntersection2D } from "./organicCutOps"

export interface AutoLoopResult {
  points: OrganicCutPoint[]
  /** Full dense contour for smooth hover preview. */
  rawLoop: THREE.Vector3[]
  perimeterMm: number
  bestAngleRad: number
  planeNormal: THREE.Vector3
  isClosed: boolean
}

export interface AutoLoopOptions {
  /** Desired number of editable control points sampled around the detected loop. */
  targetPoints?: number
  /** Manual angle offset (radians) added around hitNormal (e.g. via Alt+Scroll). */
  tiltAngleRad?: number
  /** Number of coarse angles scanned in [0, π). */
  coarseSteps?: number
  /** When set, slices strictly with this local-space plane normal (e.g. Shift horizontal lock). */
  forcedNormalLocal?: THREE.Vector3
}

interface Segment2Vertex {
  a: number
  b: number
}

function quantKey(v: THREE.Vector3): string {
  const s = 1000 // 0.001 mm quantization for robust segment stitching
  return `${Math.round(v.x * s)},${Math.round(v.y * s)},${Math.round(v.z * s)}`
}

function intersectEdgeWithPlane(
  p0: THREE.Vector3,
  p1: THREE.Vector3,
  d0: number,
  d1: number,
  out: THREE.Vector3
): void {
  const denom = d0 - d1
  const t = Math.abs(denom) > 1e-12 ? d0 / denom : 0.5
  out.copy(p0).lerp(p1, Math.max(0, Math.min(1, t)))
}

/**
 * Slices `geometry` with the plane `(planeOrigin, planeNormal)` using MeshBVH pruning,
 * stitches intersection segments into polylines, and returns the closed loop closest
 * to `planeOrigin` (discarding unrelated slices across other limbs/torso).
 */
export function sliceMeshLoopClosestToPoint(
  geometry: THREE.BufferGeometry,
  planeOrigin: THREE.Vector3,
  planeNormal: THREE.Vector3
): { points: THREE.Vector3[]; isClosed: boolean; perimeter: number; distToOrigin: number } | null {
  const bvh = ensureMeshBvh(geometry, 64)
  const pos = geometry.getAttribute("position")
  if (!pos || pos.count < 3) return null

  const normal = planeNormal.clone().normalize()
  const planeOffset = normal.dot(planeOrigin)

  const vertices: THREE.Vector3[] = []
  const keyToIdx = new Map<string, number>()
  const segments: Segment2Vertex[] = []
  const adjacency = new Map<number, number[]>()

  const addVert = (v: THREE.Vector3): number => {
    const k = quantKey(v)
    const found = keyToIdx.get(k)
    if (found !== undefined) return found
    const idx = vertices.length
    vertices.push(v.clone())
    keyToIdx.set(k, idx)
    return idx
  }

  const addSeg = (ia: number, ib: number) => {
    if (ia === ib) return
    segments.push({ a: ia, b: ib })
    let listA = adjacency.get(ia)
    if (!listA) {
      listA = []
      adjacency.set(ia, listA)
    }
    listA.push(ib)
    let listB = adjacency.get(ib)
    if (!listB) {
      listB = []
      adjacency.set(ib, listB)
    }
    listB.push(ia)
  }

  const p0 = new THREE.Vector3()
  const p1 = new THREE.Vector3()
  const p2 = new THREE.Vector3()
  const hitA = new THREE.Vector3()
  const hitB = new THREE.Vector3()

  const processTriangle = (a: number, b: number, c: number) => {
    p0.fromBufferAttribute(pos, a)
    p1.fromBufferAttribute(pos, b)
    p2.fromBufferAttribute(pos, c)
    const d0 = p0.dot(normal) - planeOffset
    const d1 = p1.dot(normal) - planeOffset
    const d2 = p2.dot(normal) - planeOffset

    const eps = 1e-6
    const pos0 = d0 >= -eps
    const pos1 = d1 >= -eps
    const pos2 = d2 >= -eps
    const neg0 = d0 <= eps
    const neg1 = d1 <= eps
    const neg2 = d2 <= eps
    if ((pos0 && pos1 && pos2) || (neg0 && neg1 && neg2)) return

    let count = 0
    const tryEdge = (
      pa: THREE.Vector3,
      pb: THREE.Vector3,
      da: number,
      db: number
    ) => {
      if ((da > 0 && db < 0) || (da < 0 && db > 0) || (Math.abs(da) <= eps && Math.abs(db) > eps)) {
        const target = count === 0 ? hitA : hitB
        if (Math.abs(da) <= eps) {
          target.copy(pa)
        } else {
          intersectEdgeWithPlane(pa, pb, da, db, target)
        }
        count++
      }
    }

    tryEdge(p0, p1, d0, d1)
    if (count < 2) tryEdge(p1, p2, d1, d2)
    if (count < 2) tryEdge(p2, p0, d2, d0)

    if (count === 2) {
      const ia = addVert(hitA)
      const ib = addVert(hitB)
      addSeg(ia, ib)
    }
  }

  if (bvh) {
    const nx = normal.x
    const ny = normal.y
    const nz = normal.z
    bvh.shapecast({
      intersectsBounds: (box) => {
        const minX = nx >= 0 ? box.min.x : box.max.x
        const maxX = nx >= 0 ? box.max.x : box.min.x
        const minY = ny >= 0 ? box.min.y : box.max.y
        const maxY = ny >= 0 ? box.max.y : box.min.y
        const minZ = nz >= 0 ? box.min.z : box.max.z
        const maxZ = nz >= 0 ? box.max.z : box.min.z
        const dMin = minX * nx + minY * ny + minZ * nz - planeOffset
        const dMax = maxX * nx + maxY * ny + maxZ * nz - planeOffset
        if (dMin > 1e-5 || dMax < -1e-5) return NOT_INTERSECTED
        return INTERSECTED
      },
      intersectsTriangle: (_tri, _idx, _contained, _depth) => {
        // Fallback: use exact indices via tri vertices directly
        p0.copy(_tri.a)
        p1.copy(_tri.b)
        p2.copy(_tri.c)
        const d0 = p0.dot(normal) - planeOffset
        const d1 = p1.dot(normal) - planeOffset
        const d2 = p2.dot(normal) - planeOffset
        const eps = 1e-6
        if (
          (d0 > eps && d1 > eps && d2 > eps) ||
          (d0 < -eps && d1 < -eps && d2 < -eps)
        ) {
          return false
        }
        const hits: THREE.Vector3[] = []
        const addHit = (pa: THREE.Vector3, pb: THREE.Vector3, da: number, db: number) => {
          if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
            const v = new THREE.Vector3()
            intersectEdgeWithPlane(pa, pb, da, db, v)
            hits.push(v)
          } else if (Math.abs(da) <= eps) {
            hits.push(pa.clone())
          }
        }
        addHit(p0, p1, d0, d1)
        addHit(p1, p2, d1, d2)
        addHit(p2, p0, d2, d0)

        // Dedupe co-located edge hits within same triangle
        if (hits.length >= 2) {
          const ia = addVert(hits[0])
          let ib = -1
          for (let h = 1; h < hits.length; h++) {
            const cand = addVert(hits[h])
            if (cand !== ia) {
              ib = cand
              break
            }
          }
          if (ib !== -1) addSeg(ia, ib)
        }
        return false
      },
    })
  } else {
    const idx = geometry.index
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3)
    for (let t = 0; t < triCount; t++) {
      const a = idx ? idx.getX(t * 3) : t * 3
      const b = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
      const c = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
      processTriangle(a, b, c)
    }
  }

  if (segments.length < 3) return null

  // Stitch graph into connected polylines / closed loops
  const visited = new Set<number>()
  let best: {
    points: THREE.Vector3[]
    isClosed: boolean
    perimeter: number
    distToOrigin: number
  } | null = null

  const walkComponent = (start: number) => {
    const compVerts: number[] = []
    const queue = [start]
    visited.add(start)
    while (queue.length) {
      const cur = queue.pop()!
      compVerts.push(cur)
      const nbrs = adjacency.get(cur)
      if (!nbrs) continue
      for (const nb of nbrs) {
        if (!visited.has(nb)) {
          visited.add(nb)
          queue.push(nb)
        }
      }
    }
    if (compVerts.length < 3) return

    // Fast distance check to planeOrigin before ordering
    let minDistSq = Infinity
    for (const vi of compVerts) {
      const d = vertices[vi].distanceToSquared(planeOrigin)
      if (d < minDistSq) minDistSq = d
    }

    // Order vertices into a single loop/chain starting from an endpoint if open
    const startVert =
      compVerts.find((vi) => (adjacency.get(vi)?.length ?? 0) === 1) ?? compVerts[0]
    const ordered: number[] = [startVert]
    const used = new Set<number>([startVert])
    let cur = startVert
    let prev = -1

    while (ordered.length <= compVerts.length) {
      const nbrs = adjacency.get(cur) ?? []
      let next = -1
      let bestDot = -2
      for (const nb of nbrs) {
        if (nb === prev || used.has(nb)) continue
        if (prev === -1) {
          next = nb
          break
        }
        // Prefer straightest continuation at branch/crease vertices (prevents twisted loops)
        const pvx = vertices[cur].x - vertices[prev].x
        const pvy = vertices[cur].y - vertices[prev].y
        const pvz = vertices[cur].z - vertices[prev].z
        const nvx = vertices[nb].x - vertices[cur].x
        const nvy = vertices[nb].y - vertices[cur].y
        const nvz = vertices[nb].z - vertices[cur].z
        const pLen = Math.hypot(pvx, pvy, pvz)
        const nLen = Math.hypot(nvx, nvy, nvz)
        const dot =
          pLen > 1e-8 && nLen > 1e-8
            ? (pvx * nvx + pvy * nvy + pvz * nvz) / (pLen * nLen)
            : 0
        if (dot > bestDot) {
          bestDot = dot
          next = nb
        }
      }
      if (next === -1) break
      used.add(next)
      ordered.push(next)
      prev = cur
      cur = next
    }

    if (ordered.length < 3) return

    const pts = ordered.map((vi) => vertices[vi])
    let perimeter = 0
    for (let i = 0; i < pts.length - 1; i++) {
      perimeter += pts[i].distanceTo(pts[i + 1])
    }
    const closeGap = pts[pts.length - 1].distanceTo(pts[0])
    const firstNbrs = adjacency.get(startVert) ?? []
    const isClosed =
      ordered.length >= 3 &&
      (firstNbrs.includes(cur) || closeGap < Math.max(0.3, perimeter * 0.02))
    if (isClosed) {
      perimeter += closeGap
    }

    const cand = {
      points: pts,
      isClosed,
      perimeter,
      distToOrigin: Math.sqrt(minDistSq),
    }

    if (!best) {
      best = cand
      return
    }
    // Strongly prefer closed loops closest to the clicked point
    if (cand.isClosed !== best.isClosed) {
      if (cand.isClosed) best = cand
      return
    }
    if (cand.distToOrigin < best.distToOrigin - 0.1) {
      best = cand
    } else if (
      Math.abs(cand.distToOrigin - best.distToOrigin) <= 0.1 &&
      cand.perimeter < best.perimeter
    ) {
      best = cand
    }
  }

  for (const vi of adjacency.keys()) {
    if (!visited.has(vi)) walkComponent(vi)
  }

  return best
}

/**
 * Rejects self-intersecting bowtie loops and pinched flat slits (e.g. inside elbow folds).
 * Circle = 1.0, normal oval arm = 0.45..0.9, pinched crease slit < 0.08.
 */
function isSimpleCompactLoop(
  points: THREE.Vector3[],
  planeNormal: THREE.Vector3,
  perimeter: number
): boolean {
  const n = points.length
  if (n < 3 || perimeter < 1e-3) return false
  const c = new THREE.Vector3()
  for (let i = 0; i < n; i++) c.add(points[i])
  c.divideScalar(n)

  const ref =
    Math.abs(planeNormal.z) < 0.9
      ? new THREE.Vector3(0, 0, 1)
      : new THREE.Vector3(1, 0, 0)
  const u = new THREE.Vector3().crossVectors(ref, planeNormal).normalize()
  const v = new THREE.Vector3().crossVectors(planeNormal, u).normalize()

  // Downsample to <= 48 points so self-intersection check stays O(48^2) (< 0.1 ms)
  const stride = Math.max(1, Math.floor(n / 48))
  const poly: THREE.Vector2[] = []
  const rel = new THREE.Vector3()
  for (let i = 0; i < n; i += stride) {
    rel.copy(points[i]).sub(c)
    poly.push(new THREE.Vector2(rel.dot(u), rel.dot(v)))
  }
  if (poly.length < 3) return false

  let twiceArea = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    twiceArea += a.x * b.y - b.x * a.y
  }
  const area = Math.abs(twiceArea) * 0.5
  const compactness = (4 * Math.PI * area) / (perimeter * perimeter)
  if (compactness < 0.09) return false

  return !hasSelfIntersection2D(poly)
}

function resampleClosedPolyline(
  rawLoop: THREE.Vector3[],
  targetCount: number,
  planeNormal: THREE.Vector3
): OrganicCutPoint[] {
  const n = rawLoop.length
  if (n === 0) return []
  const count = Math.max(4, Math.min(32, Math.round(targetCount)))

  const cumLen: number[] = [0]
  let total = 0
  for (let i = 0; i < n; i++) {
    total += rawLoop[i].distanceTo(rawLoop[(i + 1) % n])
    cumLen.push(total)
  }
  if (total < 1e-6) return []

  const centroid = new THREE.Vector3()
  for (const p of rawLoop) centroid.add(p)
  centroid.divideScalar(n)

  const out: OrganicCutPoint[] = []
  let segIdx = 0
  for (let k = 0; k < count; k++) {
    const targetDist = (k / count) * total
    while (segIdx < n - 1 && cumLen[segIdx + 1] < targetDist) segIdx++
    const segStart = cumLen[segIdx]
    const segLen = Math.max(1e-8, cumLen[segIdx + 1] - segStart)
    const t = Math.max(0, Math.min(1, (targetDist - segStart) / segLen))
    const p = rawLoop[segIdx].clone().lerp(rawLoop[(segIdx + 1) % n], t)

    // Estimate outward normal perpendicular to the slice plane normal
    const radial = p.clone().sub(centroid)
    radial.addScaledVector(planeNormal, -radial.dot(planeNormal))
    if (radial.lengthSq() > 1e-8) {
      radial.normalize()
    } else {
      radial.set(0, 0, 1)
    }
    out.push({
      pos: { x: p.x, y: p.y, z: p.z },
      normal: { x: radial.x, y: radial.y, z: radial.z },
    })
  }

  return out
}

/**
 * Automatically finds the tightest closed cross-section loop around a cylinder/limb
 * passing through `hitPointLocal`.
 *
 * Scans cutting planes whose normals lie in the tangent plane at `hitPointLocal`
 * and selects the closed loop containing `hitPointLocal` with minimum perimeter.
 */
export function detectAutoLoopOnMesh(
  geometry: THREE.BufferGeometry,
  hitPointLocal: THREE.Vector3,
  hitNormalLocal: THREE.Vector3,
  options: AutoLoopOptions = {}
): AutoLoopResult | null {
  const posAttr = geometry.getAttribute("position")
  const triCount = geometry.index
    ? Math.floor(geometry.index.count / 3)
    : posAttr
      ? Math.floor(posAttr.count / 3)
      : 0
  const isDense = triCount > 40_000
  const targetPoints = options.targetPoints ?? 12
  const tiltAngleRad = options.tiltAngleRad ?? 0
  const coarseSteps = isDense
    ? Math.min(10, Math.max(8, options.coarseSteps ?? 10))
    : Math.max(8, Math.min(24, options.coarseSteps ?? 16))

  // Ensure BVH once upfront instead of inside every candidate angle slice
  ensureMeshBvh(geometry, 64)

  const hitN = hitNormalLocal.clone().normalize()
  if (hitN.lengthSq() < 1e-6) return null

  // Orthonormal tangent basis (t1, t2) at hitPointLocal
  const ref = Math.abs(hitN.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
  const t1 = new THREE.Vector3().crossVectors(ref, hitN).normalize()
  const t2 = new THREE.Vector3().crossVectors(hitN, t1).normalize()

  geometry.computeBoundingBox()
  const maxDim = geometry.boundingBox
    ? geometry.boundingBox.getSize(new THREE.Vector3()).length()
    : 100
  const maxHitDist = Math.max(1.5, maxDim * 0.03)

  const planeNormalAt = (angle: number) =>
    t1.clone().multiplyScalar(Math.cos(angle)).addScaledVector(t2, Math.sin(angle)).normalize()

  const evaluateNormal = (normal: THREE.Vector3, angle: number) => {
    const n = normal.clone().normalize()
    const slice = sliceMeshLoopClosestToPoint(geometry, hitPointLocal, n)
    if (!slice || !slice.isClosed || slice.distToOrigin > maxHitDist) return null
    if (!isSimpleCompactLoop(slice.points, n, slice.perimeter)) return null
    return { angle, normal: n, slice }
  }

  // Optional strict plane normal lock (e.g. Shift = horizontal world-Z cross-section)
  if (options.forcedNormalLocal && options.forcedNormalLocal.lengthSq() > 1e-6) {
    const forced = options.forcedNormalLocal.clone().normalize()
    const slice = sliceMeshLoopClosestToPoint(geometry, hitPointLocal, forced)
    if (!slice || !slice.isClosed || slice.distToOrigin > maxHitDist) return null
    const points = resampleClosedPolyline(slice.points, targetPoints, forced)
    return {
      points,
      rawLoop: slice.points,
      perimeterMm: slice.perimeter,
      bestAngleRad: 0,
      planeNormal: forced,
      isClosed: slice.isClosed,
    }
  }

  const evaluateAngle = (angle: number) => evaluateNormal(planeNormalAt(angle), angle)

  let best: ReturnType<typeof evaluateNormal> = null

  // Stage 1a: always test cardinal axes (X, Y, Z) so faceted low-poly necks/limbs catch cleanly
  const cardinalNormals = [
    new THREE.Vector3(0, 0, 1),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(1, 0, 0),
  ]
  for (const cn of cardinalNormals) {
    const cand = evaluateNormal(cn, 0)
    if (!cand) continue
    if (!best || cand.slice.perimeter < best.slice.perimeter) {
      best = cand
    }
  }

  // Stage 1b: coarse angular sweep in tangent plane [0, π)
  const step = Math.PI / coarseSteps
  for (let i = 0; i < coarseSteps; i++) {
    const cand = evaluateAngle(i * step)
    if (!cand) continue
    if (!best || cand.slice.perimeter < best.slice.perimeter) {
      best = cand
    }
  }

  // Stage 1c: add tilted hemisphere candidates around cardinal axes (±22°, ±40°)
  // so diagonal necks/arms/collars never get trapped in a horizontal chin/torso slice
  // (skipped on very dense sculpts >40k tris to keep hover responsive)
  if (!isDense) {
    const tiltDegs = [-40, -22, 22, 40]
    const hemiAxes = [
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
    ]
    for (const ax of hemiAxes) {
      for (const deg of tiltDegs) {
        const n = new THREE.Vector3(0, 0, 1).applyAxisAngle(
          ax,
          (deg * Math.PI) / 180
        )
        const cand = evaluateNormal(n, 0)
        if (!cand) continue
        if (!best || cand.slice.perimeter < best.slice.perimeter) {
          best = cand
        }
      }
    }
  }

  if (!best) return null

  // Stage 2: 2-axis fine refinement around minimum perimeter plane
  for (const fineRad of [(12 * Math.PI) / 180, (5 * Math.PI) / 180, (2 * Math.PI) / 180]) {
    const bestBasisRef =
      Math.abs(best.normal.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
    const b1 = new THREE.Vector3().crossVectors(bestBasisRef, best.normal).normalize()
    const b2 = new THREE.Vector3().crossVectors(best.normal, b1).normalize()
    const axes = [b1, b2]
    let improved = true
    let guard = 0
    while (improved && guard < 3) {
      improved = false
      guard++
      for (const axis of axes) {
        for (const sign of [-1, 1]) {
          const tilted = best.normal.clone().applyAxisAngle(axis, sign * fineRad)
          const cand = evaluateNormal(tilted, best.angle + sign * fineRad)
          if (cand && cand.slice.perimeter < best.slice.perimeter - 1e-3) {
            best = cand
            improved = true
          }
        }
      }
    }
  }

  let chosen = best
  if (Math.abs(tiltAngleRad) > 1e-4) {
    const tilted = best.normal.clone().applyAxisAngle(hitN, tiltAngleRad)
    const cand = evaluateNormal(tilted, best.angle + tiltAngleRad)
    if (cand) chosen = cand
  }

  const points = resampleClosedPolyline(
    chosen.slice.points,
    targetPoints,
    chosen.normal
  )

  return {
    points,
    rawLoop: chosen.slice.points,
    perimeterMm: chosen.slice.perimeter,
    bestAngleRad: chosen.angle,
    planeNormal: chosen.normal,
    isClosed: chosen.slice.isClosed,
  }
}
