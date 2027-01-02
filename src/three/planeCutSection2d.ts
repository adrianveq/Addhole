import * as THREE from "three"
import type { CutConnectorPlacement, CutConnectorType } from "../types/editor"
import { DEFAULT_MAGNET_DEPTH_MM } from "./cutConnectors"

export interface Segment2D {
  ax: number
  ay: number
  bx: number
  by: number
}

export interface PlaneSection2D {
  segments: Segment2D[]
  bounds: { minU: number; maxU: number; minV: number; maxV: number }
  /** Guaranteed interior point (bbox center when inside material, else deepest grid sample). */
  seed: { u: number; v: number }
  /** Auto-fitted connector size in mm derived from clearance around `seed`. */
  autoSizeMm: number
  isInside: (u: number, v: number) => boolean
  distToEdge: (u: number, v: number) => number
}

export interface PlacementValidation {
  valid: boolean
  reason?: "outside" | "overlap"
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
  if (lenSq < 1e-10) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq))
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby))
}

function makeSectionFromSegments(segments: Segment2D[]): PlaneSection2D {
  let minU = Infinity
  let maxU = -Infinity
  let minV = Infinity
  let maxV = -Infinity
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]
    if (s.ax < minU) minU = s.ax
    if (s.bx < minU) minU = s.bx
    if (s.ax > maxU) maxU = s.ax
    if (s.bx > maxU) maxU = s.bx
    if (s.ay < minV) minV = s.ay
    if (s.by < minV) minV = s.by
    if (s.ay > maxV) maxV = s.ay
    if (s.by > maxV) maxV = s.by
  }

  const distToEdge = (u: number, v: number): number => {
    let best = Infinity
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i]
      const d = pointToSegmentDist2D(u, v, s.ax, s.ay, s.bx, s.by)
      if (d < best) best = d
    }
    return best
  }

  // Even-odd horizontal raycast handles segment soup, multi-island, and hollow rings/tubes.
  // Offset the test ordinate slightly to avoid exact vertex hits and ±1e-15 seam noise at y = 0.
  const isInside = (u: number, v: number): boolean => {
    if (segments.length === 0) return false
    if (u < minU - 1e-4 || u > maxU + 1e-4 || v < minV - 1e-4 || v > maxV + 1e-4) {
      return false
    }
    const testV = v + 1.137e-3
    let crossings = 0
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i]
      const aAbove = s.ay > testV
      const bAbove = s.by > testV
      if (aAbove === bAbove) continue
      const t = (testV - s.ay) / (s.by - s.ay)
      const xCross = s.ax + t * (s.bx - s.ax)
      if (xCross > u) crossings++
    }
    return (crossings & 1) === 1
  }

  if (segments.length === 0 || !Number.isFinite(minU)) {
    return {
      segments: [],
      bounds: { minU: 0, maxU: 0, minV: 0, maxV: 0 },
      seed: { u: 0, v: 0 },
      autoSizeMm: 6,
      isInside: () => false,
      distToEdge: () => Infinity,
    }
  }

  const cx = (minU + maxU) * 0.5
  const cy = (minV + maxV) * 0.5
  let seed = { u: cx, v: cy }
  let bestEdgeDist = isInside(cx, cy) ? distToEdge(cx, cy) : -1

  // If bbox center is in a hole or outside (rings, C/U shapes), sample a 11x11 grid
  // and pick the interior point furthest from any edge.
  if (bestEdgeDist < 0) {
    const steps = 11
    for (let iy = 1; iy < steps; iy++) {
      const v = minV + ((maxV - minV) * iy) / steps
      for (let ix = 1; ix < steps; ix++) {
        const u = minU + ((maxU - minU) * ix) / steps
        if (!isInside(u, v)) continue
        const d = distToEdge(u, v)
        if (d > bestEdgeDist) {
          bestEdgeDist = d
          seed = { u, v }
        }
      }
    }
    if (bestEdgeDist < 0) {
      bestEdgeDist = distToEdge(cx, cy)
    }
  }

  const autoSizeMm =
    Number.isFinite(bestEdgeDist) && bestEdgeDist > 0
      ? roundHalfMm(bestEdgeDist * 0.5, 3, 12)
      : 6

  return {
    segments,
    bounds: { minU, maxU, minV, maxV },
    seed: { u: Number(seed.u.toFixed(2)), v: Number(seed.v.toFixed(2)) },
    autoSizeMm,
    isInside,
    distToEdge,
  }
}

/**
 * Extracts the 2D cross-section of `geometry` (transformed by `matrixWorld`)
 * intersected with the plane defined by `(planeOrigin, planeQuat)` in world mm.
 */
export function extractPlaneSection2D(
  geometry: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4,
  planeOrigin: THREE.Vector3,
  planeQuat: THREE.Quaternion
): PlaneSection2D {
  const pos = geometry.getAttribute("position")
  if (!pos || pos.count < 3) return makeSectionFromSegments([])

  const uAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(planeQuat).normalize()
  const vAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(planeQuat).normalize()
  const nAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(planeQuat).normalize()

  const worldPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(nAxis, planeOrigin)
  const invWorld = new THREE.Matrix4().copy(matrixWorld).invert()
  const localPlane = worldPlane.clone().applyMatrix4(invWorld)

  // Map local vertices directly to plane (u, v) via combined matrix rows
  const idx = geometry.getIndex()
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3)
  const e = matrixWorld.elements
  const vA = new THREE.Vector3()
  const vB = new THREE.Vector3()
  const vC = new THREE.Vector3()
  const hitW = new THREE.Vector3()

  const toUV = (localPt: THREE.Vector3): [number, number] => {
    const wx = e[0] * localPt.x + e[4] * localPt.y + e[8] * localPt.z + e[12] - planeOrigin.x
    const wy = e[1] * localPt.x + e[5] * localPt.y + e[9] * localPt.z + e[13] - planeOrigin.y
    const wz = e[2] * localPt.x + e[6] * localPt.y + e[10] * localPt.z + e[14] - planeOrigin.z
    return [
      wx * uAxis.x + wy * uAxis.y + wz * uAxis.z,
      wx * vAxis.x + wy * vAxis.y + wz * vAxis.z,
    ]
  }

  const segments: Segment2D[] = []
  let hits: Array<[number, number]> = []

  const pushEdgeHit = (p1: THREE.Vector3, d1: number, p2: THREE.Vector3, d2: number) => {
    if ((d1 >= 0) === (d2 >= 0)) return
    const denom = d1 - d2
    const alpha = Math.abs(denom) < 1e-9 ? 0.5 : d1 / denom
    hitW.set(
      p1.x + (p2.x - p1.x) * alpha,
      p1.y + (p2.y - p1.y) * alpha,
      p1.z + (p2.z - p1.z) * alpha
    )
    hits.push(toUV(hitW))
  }

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
    vA.fromBufferAttribute(pos, i0)
    vB.fromBufferAttribute(pos, i1)
    vC.fromBufferAttribute(pos, i2)

    const dA = localPlane.distanceToPoint(vA)
    const dB = localPlane.distanceToPoint(vB)
    const dC = localPlane.distanceToPoint(vC)

    const sA = dA >= 0
    const sB = dB >= 0
    const sC = dC >= 0
    if (sA === sB && sB === sC) continue

    hits = []
    pushEdgeHit(vA, dA, vB, dB)
    pushEdgeHit(vB, dB, vC, dC)
    pushEdgeHit(vC, dC, vA, dA)
    if (hits.length === 2) {
      const [ax, ay] = hits[0]
      const [bx, by] = hits[1]
      if ((ax - bx) * (ax - bx) + (ay - by) * (ay - by) > 1e-6) {
        segments.push({ ax, ay, bx, by })
      }
    }
  }

  return makeSectionFromSegments(segments)
}

/**
 * Validates whether a connector placement fits cleanly inside the cross-section
 * without overlapping neighboring connectors.
 */
export function validatePlaneCutPlacement(
  section: PlaneSection2D,
  target: CutConnectorPlacement,
  all: CutConnectorPlacement[],
  effectiveSizeMm: number,
  minEdgeMarginMm = 0.25,
  minGapMm = 0.8
): PlacementValidation {
  if (section.segments.length > 0) {
    if (!section.isInside(target.u, target.v)) {
      return { valid: false, reason: "outside" }
    }
    if (section.distToEdge(target.u, target.v) < effectiveSizeMm * 0.5 + minEdgeMarginMm) {
      return { valid: false, reason: "outside" }
    }
  }
  const minCenterDist = effectiveSizeMm + minGapMm
  const minSq = minCenterDist * minCenterDist
  for (let i = 0; i < all.length; i++) {
    const other = all[i]
    if (other.id === target.id) continue
    const du = other.u - target.u
    const dv = other.v - target.v
    if (du * du + dv * dv < minSq) {
      return { valid: false, reason: "overlap" }
    }
  }
  return { valid: true }
}

/**
 * Computes auto connector size (mm) suitable for a given cross-section.
 */
export function computeAutoPlaneConnectorHeightMm(
  autoSizeMm: number,
  type: CutConnectorType
): number {
  if (type === "magnet") return DEFAULT_MAGNET_DEPTH_MM
  return roundHalfMm(autoSizeMm * 0.7, 2, 20)
}

export interface PlaneCutSnapResult {
  u: number
  v: number
  snapU: number | null
  snapV: number | null
}

/**
 * Subtle magnetic snapping for Plane Cut connectors:
 * - section 1/4, 1/2 (center), 3/4 axes
 * - existing connectors' U/V axes
 * - mirrored distance from opposite section edges relative to existing connectors
 */
export function snapPlaneCutUV(
  rawU: number,
  rawV: number,
  section: PlaneSection2D | null,
  others: CutConnectorPlacement[],
  skipId: string | null,
  thresholdMm = 1.0
): PlaneCutSnapResult {
  const candidatesU: number[] = []
  const candidatesV: number[] = []
  const hasBounds = Boolean(section && section.segments.length > 0)

  if (hasBounds && section) {
    const { minU, maxU, minV, maxV } = section.bounds
    const spanU = maxU - minU
    const spanV = maxV - minV
    if (spanU > 1e-3) {
      candidatesU.push(minU + spanU * 0.25, minU + spanU * 0.5, minU + spanU * 0.75)
    }
    if (spanV > 1e-3) {
      candidatesV.push(minV + spanV * 0.25, minV + spanV * 0.5, minV + spanV * 0.75)
    }
  }

  for (let i = 0; i < others.length; i++) {
    const other = others[i]
    if (other.id === skipId) continue
    candidatesU.push(other.u)
    candidatesV.push(other.v)
    if (hasBounds && section) {
      candidatesU.push(section.bounds.minU + section.bounds.maxU - other.u)
      candidatesV.push(section.bounds.minV + section.bounds.maxV - other.v)
    }
  }

  let snapU: number | null = null
  let bestDU = thresholdMm
  for (let i = 0; i < candidatesU.length; i++) {
    const c = candidatesU[i]
    const d = Math.abs(rawU - c)
    if (d <= bestDU) {
      bestDU = d
      snapU = c
    }
  }

  let snapV: number | null = null
  let bestDV = thresholdMm
  for (let i = 0; i < candidatesV.length; i++) {
    const c = candidatesV[i]
    const d = Math.abs(rawV - c)
    if (d <= bestDV) {
      bestDV = d
      snapV = c
    }
  }

  return {
    u: snapU !== null ? snapU : rawU,
    v: snapV !== null ? snapV : rawV,
    snapU,
    snapV,
  }
}
