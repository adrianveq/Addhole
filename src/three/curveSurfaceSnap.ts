import * as THREE from "three"
import type { HitPointInfo } from "three-mesh-bvh"
import type { OrganicCutPoint } from "../types/editor"
import { ensureMeshBvh } from "./meshBvh"
import { computeBestFitFrame, resampleClosedLoop3D } from "./organicCutOps"

const _tri = new THREE.Triangle()
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _c = new THREE.Vector3()
const _candidate = new THREE.Vector3()
const _best = new THREE.Vector3()

/**
 * Projects a local-space 3D point onto the closest point on `geometry`'s triangle surface.
 * Uses cached `MeshBVH` for dense meshes and a direct triangle scan for small meshes so
 * points created by spline resampling never stay sunken inside the model.
 */
export function snapPointToMeshSurface(
  geometry: THREE.BufferGeometry,
  pointLocal: THREE.Vector3
): THREE.Vector3 {
  const pos = geometry.getAttribute("position")
  if (!pos || pos.count < 3) return pointLocal.clone()

  const bvh = ensureMeshBvh(geometry)
  if (bvh) {
    const target: HitPointInfo = {
      point: new THREE.Vector3(),
      distance: Infinity,
      faceIndex: -1,
    }
    const res = bvh.closestPointToPoint(pointLocal, target)
    if (res && Number.isFinite(res.distance) && res.faceIndex >= 0) {
      return res.point.clone()
    }
  }

  const idx = geometry.index
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3)
  if (triCount < 1) return pointLocal.clone()

  let bestDistSq = Infinity
  let found = false

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
    _a.fromBufferAttribute(pos, i0)
    _b.fromBufferAttribute(pos, i1)
    _c.fromBufferAttribute(pos, i2)
    _tri.set(_a, _b, _c)
    _tri.closestPointToPoint(pointLocal, _candidate)
    const distSq = _candidate.distanceToSquared(pointLocal)
    if (distSq < bestDistSq) {
      bestDistSq = distSq
      _best.copy(_candidate)
      found = true
    }
  }

  return found ? _best.clone() : pointLocal.clone()
}

/**
 * Computes total closed polyline perimeter length.
 */
export function computeClosedPerimeter(points: Array<{ pos: { x: number; y: number; z: number } }>): number {
  const n = points.length
  if (n < 2) return 0
  let total = 0
  for (let i = 0; i < n; i++) {
    const a = points[i].pos
    const b = points[(i + 1) % n].pos
    total += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
  }
  return total
}

/**
 * Evenly resamples a closed 3D slice polyline into `targetCount` `OrganicCutPoint`s
 * while keeping winding consistent with `preferredNormal`.
 */
export function resampleSlicePolyline(
  rawLoop: THREE.Vector3[],
  targetCount: number,
  preferredNormal: THREE.Vector3
): OrganicCutPoint[] {
  const n = rawLoop.length
  if (n < 3) return []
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

    const radial = p.clone().sub(centroid)
    radial.addScaledVector(preferredNormal, -radial.dot(preferredNormal))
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

  if (computeBestFitFrame(out).normal.dot(preferredNormal) < 0) {
    out.reverse()
  }
  return out
}

/**
 * Resamples a closed organic cut loop to `targetCount` points and snaps every
 * resulting point onto `geometry`'s outer surface (preventing chord/spline shrinkage
 * from placing added points inside the mesh).
 */
export function resampleAndSnapClosedLoop(
  points: OrganicCutPoint[],
  targetCount: number,
  geometry: THREE.BufferGeometry | null | undefined
): OrganicCutPoint[] {
  const resampled = resampleClosedLoop3D(points, targetCount)
  const frame = computeBestFitFrame(points)
  const normal = {
    x: frame.normal.x,
    y: frame.normal.y,
    z: frame.normal.z,
  }
  return resampled.map((v) => {
    const snapped = geometry ? snapPointToMeshSurface(geometry, v) : v
    return {
      pos: { x: snapped.x, y: snapped.y, z: snapped.z },
      normal: { ...normal },
    }
  })
}
