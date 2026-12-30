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
  const hitC = new THREE.Vector3()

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
        let hitCount = 0
        const addHit = (pa: THREE.Vector3, pb: THREE.Vector3, da: number, db: number) => {
          const target = hitCount === 0 ? hitA : hitCount === 1 ? hitB : hitC
          if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
            intersectEdgeWithPlane(pa, pb, da, db, target)
            hitCount++
          } else if (Math.abs(da) <= eps) {
            target.copy(pa)
            hitCount++
          }
        }
        addHit(p0, p1, d0, d1)
        addHit(p1, p2, d1, d2)
        addHit(p2, p0, d2, d0)

        // Dedupe co-located edge hits within same triangle
        if (hitCount >= 2) {
          const ia = addVert(hitA)
          let ib = -1
          for (let h = 1; h < hitCount; h++) {
            const cand = addVert(h === 1 ? hitB : hitC)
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
 * Estimates a smooth macroscopic surface normal around `hitPointLocal` using
 * BVH radius query so sculpting details (eyes, wrinkles, cloth folds) don't
 * tilt the tangent plane away from the true arm/leg/neck axis.
 */
function computeSmoothedLocalNormal(
  geometry: THREE.BufferGeometry,
  hitPointLocal: THREE.Vector3,
  fallbackNormal: THREE.Vector3,
  radius: number
): THREE.Vector3 {
  const bvh = ensureMeshBvh(geometry, 64)
  if (!bvh) return fallbackNormal.clone().normalize()

  const rSq = radius * radius
  const sum = new THREE.Vector3()
  const triN = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const c = new THREE.Vector3()
  const searchBox = new THREE.Box3(
    new THREE.Vector3(hitPointLocal.x - radius, hitPointLocal.y - radius, hitPointLocal.z - radius),
    new THREE.Vector3(hitPointLocal.x + radius, hitPointLocal.y + radius, hitPointLocal.z + radius)
  )

  bvh.shapecast({
    intersectsBounds: (box) => box.intersectsBox(searchBox),
    intersectsTriangle: (tri) => {
      c.copy(tri.a).add(tri.b).add(tri.c).multiplyScalar(1 / 3)
      const distSq = c.distanceToSquared(hitPointLocal)
      if (distSq > rSq) return false
      e1.subVectors(tri.b, tri.a)
      e2.subVectors(tri.c, tri.a)
      triN.crossVectors(e1, e2)
      const area = triN.length()
      if (area < 1e-8) return false
      // Weight by area and closeness; ignore opposite-facing inner/back triangles
      const w = area * (1 - Math.sqrt(distSq) / (radius * 1.05))
      triN.multiplyScalar(1 / area)
      if (triN.dot(fallbackNormal) > 0.1) {
        sum.addScaledVector(triN, w)
      }
      return false
    },
  })

  if (sum.lengthSq() > 1e-8) return sum.normalize()
  return fallbackNormal.clone().normalize()
}

/**
 * Automatically finds the tightest closed cross-section loop around a cylinder/limb
 * passing through `hitPointLocal` — including diagonal arms, legs, and necks.
 *
 * Uses a BVH-smoothed local surface normal so the candidate tangent plane follows
 * the macroscopic body/limb surface rather than micro-relief, rejects grazing
 * slivers whose centroid lies outside the surface, and falls back to the best
 * closed loop when sculpted creases trigger strict compactness/self-intersection.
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
  const isUltraDense = triCount > 100_000
  const targetPoints = options.targetPoints ?? 12
  const tiltAngleRad = options.tiltAngleRad ?? 0
  const coarseSteps = isUltraDense
    ? 12
    : isDense
      ? Math.min(14, Math.max(10, options.coarseSteps ?? 12))
      : Math.max(10, Math.min(24, options.coarseSteps ?? 16))

  // Ensure BVH once upfront instead of inside every candidate angle slice
  ensureMeshBvh(geometry, 64)

  const rawHitN = hitNormalLocal.clone().normalize()
  if (rawHitN.lengthSq() < 1e-6) return null

  geometry.computeBoundingBox()
  const maxDim = geometry.boundingBox
    ? geometry.boundingBox.getSize(new THREE.Vector3()).length()
    : 100
  const maxHitDist = Math.max(1.5, maxDim * 0.03)
  const minLoopPerimeter = Math.max(3.0, maxDim * 0.035)

  // Smooth the local normal over a small patch so sculpting details don't skew the loop plane
  const hitN = computeSmoothedLocalNormal(
    geometry,
    hitPointLocal,
    rawHitN,
    Math.max(1.2, maxDim * 0.025)
  )

  // Orthonormal tangent basis (t1, t2) perpendicular to smoothed surface normal
  const ref = Math.abs(hitN.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
  const t1 = new THREE.Vector3().crossVectors(ref, hitN).normalize()
  const t2 = new THREE.Vector3().crossVectors(hitN, t1).normalize()

  const planeNormalAt = (angle: number) =>
    t1.clone().multiplyScalar(Math.cos(angle)).addScaledVector(t2, Math.sin(angle)).normalize()

  const computeCentroid = (pts: THREE.Vector3[]) => {
    const c = new THREE.Vector3()
    for (let i = 0; i < pts.length; i++) c.add(pts[i])
    return c.multiplyScalar(1 / pts.length)
  }

  const evaluateNormal = (normal: THREE.Vector3, angle: number, strict = true) => {
    const n = normal.clone().normalize()
    const slice = sliceMeshLoopClosestToPoint(geometry, hitPointLocal, n)
    if (!slice || !slice.isClosed || slice.distToOrigin > maxHitDist) return null
    if (slice.perimeter < minLoopPerimeter) return null
    // Reject grazing/vertical skin slices whose loop centroid sits outside or flush with the surface
    const centroid = computeCentroid(slice.points)
    const inwardDepth = -centroid.sub(hitPointLocal).dot(hitN)
    if (inwardDepth <= Math.max(0.2, maxDim * 0.004)) return null
    // Mildly reject planes nearly parallel to the surface normal (skimming instead of wrapping)
    if (Math.abs(n.dot(hitN)) > 0.55) return null
    if (strict && !isSimpleCompactLoop(slice.points, n, slice.perimeter)) return null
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

  const runSearch = (strict: boolean) => {
    let best: ReturnType<typeof evaluateNormal> = null

    // Stage 1: uniform angular sweep in the smoothed tangent plane [0, π)
    // (no cardinal X/Y/Z bias so diagonal arms/legs/necks wrap perpendicular to their true axis)
    const step = Math.PI / coarseSteps
    for (let i = 0; i < coarseSteps; i++) {
      const ang = i * step
      const cand = evaluateNormal(planeNormalAt(ang), ang, strict)
      if (!cand) continue
      if (!best || cand.slice.perimeter < best.slice.perimeter) {
        best = cand
      }
    }

    // Stage 1b: cardinal fallback only if the tangent-plane sweep found nothing
    if (!best) {
      const cardinalNormals = [
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(1, 0, 0),
      ]
      for (const cn of cardinalNormals) {
        const cand = evaluateNormal(cn, 0, strict)
        if (!cand) continue
        if (!best || cand.slice.perimeter < best.slice.perimeter) {
          best = cand
        }
      }
    }

    // Stage 1c: tilted hemisphere candidates on lighter meshes (<40k tris)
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
          const cand = evaluateNormal(n, 0, strict)
          if (!cand) continue
          if (!best || cand.slice.perimeter < best.slice.perimeter) {
            best = cand
          }
        }
      }
    }

    return best
  }

  let best = runSearch(true) ?? runSearch(false)
  if (!best) return null

  // Gentle bias toward clean horizontal bands (e.g. skirt/waist stripes) when
  // horizontal cross-section perimeter is within 12% of the best angled loop.
  // True diagonal limbs (arms/legs/necks) have much smaller cross-sections than
  // horizontal slices, so they still snap cleanly perpendicular to the limb axis.
  const horizCand = evaluateNormal(new THREE.Vector3(0, 0, 1), 0, false)
  if (
    horizCand &&
    horizCand.slice.perimeter <= best.slice.perimeter * 1.12
  ) {
    best = horizCand
  }

  // Stage 2: 2-axis fine refinement around minimum perimeter plane
  for (const fineRad of [(10 * Math.PI) / 180, (4 * Math.PI) / 180, (1.5 * Math.PI) / 180]) {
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
          const cand = evaluateNormal(tilted, best.angle + sign * fineRad, false)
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
    const cand = evaluateNormal(tilted, best.angle + tiltAngleRad, false)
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
