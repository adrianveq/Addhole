import * as THREE from "three"
import { SceneObject } from "../types/editor"

export type SnapAxis = "x" | "y" | "z"
export type SnapGuideKind = "face" | "edge" | "center" | "point" | "plate"

export const MAGNETIC_SNAP_THRESHOLD_MM = 2.0
export const MAGNETIC_SNAP_PLATE_THRESHOLD_MM = 1.5
const PERP_BONUS_MARGIN_MM = 5.0
const MAX_PERP_DISTANCE_MM = 200.0
const POINT_SNAP_PERP_RADIUS_MM = 14.0

export interface MagneticSnapTarget {
  id: string
  box: THREE.Box3
  points: THREE.Vector3[]
}

export interface MagneticSnapContext {
  movingBox: THREE.Box3
  movingPoints: THREE.Vector3[]
  targets: MagneticSnapTarget[]
  excludeIds: Set<string>
}

export interface MagneticSnapGuide {
  kind: SnapGuideKind
  axis: SnapAxis
  positionMm: number
  from: THREE.Vector3
  to: THREE.Vector3
  point?: THREE.Vector3
  contactRect?: {
    axis: SnapAxis
    posMm: number
    min1: number
    max1: number
    min2: number
    max2: number
  }
}

export interface MagneticSnapResult {
  deltaMm: { x: number; y: number; z: number }
  snappedAxes: Partial<Record<SnapAxis, boolean>>
  guides: MagneticSnapGuide[]
}

interface SnapCandidate {
  axis: SnapAxis
  kind: SnapGuideKind
  errorMm: number
  score: number
  targetPosMm: number
  targetBox: THREE.Box3 | null
  snapPoint?: THREE.Vector3
  targetPoint?: THREE.Vector3
}

const AXES: SnapAxis[] = ["x", "y", "z"]

function perpAxes(axis: SnapAxis): [SnapAxis, SnapAxis] {
  if (axis === "x") return ["y", "z"]
  if (axis === "y") return ["x", "z"]
  return ["x", "y"]
}

function intervalGap(minA: number, maxA: number, minB: number, maxB: number): number {
  if (maxA < minB) return minB - maxA
  if (maxB < minA) return minA - maxB
  return 0
}

function boxPerpGap(
  aMin: THREE.Vector3,
  aMax: THREE.Vector3,
  b: THREE.Box3,
  axis: SnapAxis
): number {
  const [p1, p2] = perpAxes(axis)
  const g1 = intervalGap(aMin[p1], aMax[p1], b.min[p1], b.max[p1])
  const g2 = intervalGap(aMin[p2], aMax[p2], b.min[p2], b.max[p2])
  return Math.hypot(g1, g2)
}

/** Returns selected IDs together with all descendants so groups never snap to their own children. */
export function collectDraggedFamilyIds(
  objects: readonly Pick<SceneObject, "id" | "parentId">[],
  selectedIds: readonly string[]
): Set<string> {
  const family = new Set<string>(selectedIds)
  let added = true
  while (added) {
    added = false
    for (const o of objects) {
      if (o.parentId && family.has(o.parentId) && !family.has(o.id)) {
        family.add(o.id)
        added = true
      }
    }
  }
  return family
}

const IGNORED_CHILD_NAMES = new Set(["bed_contact", "selection_outline", "wireframe"])

function isRealModelMesh(child: THREE.Object3D): child is THREE.Mesh {
  if (!(child as THREE.Mesh).isMesh) return false
  if (IGNORED_CHILD_NAMES.has(child.name)) return false
  if (!child.visible) return false
  const mesh = child as THREE.Mesh
  const pos = mesh.geometry?.attributes?.position
  return Boolean(pos && pos.count > 0)
}

/**
 * Computes tight world-space bounds and sampled corner/extreme vertices strictly from
 * real mesh geometry positions (never inflated transformed Box3 or helper children).
 */
function extractRealGeometryBoundsAndPoints(
  root: THREE.Object3D,
  outBox: THREE.Box3,
  outPoints: THREE.Vector3[],
  maxPoints = 64
): void {
  root.updateMatrixWorld(true)
  const v = new THREE.Vector3()
  const meshes: THREE.Mesh[] = []

  root.traverse((child) => {
    if (isRealModelMesh(child)) meshes.push(child)
  })
  if (meshes.length === 0) return

  let totalVerts = 0
  for (const m of meshes) {
    totalVerts += m.geometry.attributes.position.count
  }

  // Keep point sampling bounded and uniform across the model
  const pointStride = totalVerts > maxPoints ? Math.ceil(totalVerts / maxPoints) : 1
  const boundsStride = totalVerts > 12000 ? Math.ceil(totalVerts / 12000) : 1

  let seenVerts = 0
  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position
    const matrix = mesh.matrixWorld
    let minXPt: THREE.Vector3 | null = null
    let maxXPt: THREE.Vector3 | null = null
    let minYPt: THREE.Vector3 | null = null
    let maxYPt: THREE.Vector3 | null = null
    let minZPt: THREE.Vector3 | null = null
    let maxZPt: THREE.Vector3 | null = null

    for (let i = 0; i < pos.count; i += boundsStride) {
      v.fromBufferAttribute(pos, i).applyMatrix4(matrix)
      outBox.expandByPoint(v)

      if (!minXPt || v.x < minXPt.x) minXPt = v.clone()
      if (!maxXPt || v.x > maxXPt.x) maxXPt = v.clone()
      if (!minYPt || v.y < minYPt.y) minYPt = v.clone()
      if (!maxYPt || v.y > maxYPt.y) maxYPt = v.clone()
      if (!minZPt || v.z < minZPt.z) minZPt = v.clone()
      if (!maxZPt || v.z > maxZPt.z) maxZPt = v.clone()

      if (outPoints.length < maxPoints && seenVerts % pointStride === 0) {
        outPoints.push(v.clone())
      }
      seenVerts += boundsStride
    }

    // Always include true extreme surface vertices for accurate rotated/curved snapping
    for (const ep of [minXPt, maxXPt, minYPt, maxYPt, minZPt, maxZPt]) {
      if (ep && outPoints.length < maxPoints + 12) {
        outPoints.push(ep)
      }
    }
  }
}

export function getAllowedWorldAxes(vectors: readonly THREE.Vector3[]): SnapAxis[] {
  const allowed: SnapAxis[] = []
  for (const axis of AXES) {
    if (vectors.some((v) => Math.abs(v[axis]) > 1e-4)) {
      allowed.push(axis)
    }
  }
  return allowed
}

export function captureMagneticSnapContext(
  selectedIds: readonly string[],
  objects: readonly SceneObject[],
  objectMap: Map<string, THREE.Object3D>,
  meshMap: Map<string, THREE.Mesh>
): MagneticSnapContext | null {
  if (selectedIds.length === 0) return null
  const excludeIds = collectDraggedFamilyIds(objects, selectedIds)
  const movingBox = new THREE.Box3()
  const movingPoints: THREE.Vector3[] = []

  for (const id of selectedIds) {
    const obj = objectMap.get(id) || meshMap.get(id)
    if (!obj) continue
    extractRealGeometryBoundsAndPoints(obj, movingBox, movingPoints, 48)
  }

  if (movingBox.isEmpty()) return null

  const targets: MagneticSnapTarget[] = []
  const byId = new Map(objects.map((o) => [o.id, o]))

  const isVisibleInTree = (o: SceneObject): boolean => {
    let cur: SceneObject | undefined = o
    const seen = new Set<string>()
    while (cur && !seen.has(cur.id)) {
      if (cur.visible === false) return false
      seen.add(cur.id)
      cur = cur.parentId ? byId.get(cur.parentId) : undefined
    }
    return true
  }

  for (const o of objects) {
    if (excludeIds.has(o.id)) continue
    if (o.isGhostContext) continue
    if (!isVisibleInTree(o)) continue
    const obj = objectMap.get(o.id) || meshMap.get(o.id)
    if (!obj) continue
    const box = new THREE.Box3()
    const points: THREE.Vector3[] = []
    extractRealGeometryBoundsAndPoints(obj, box, points, 64)
    if (box.isEmpty()) continue
    targets.push({ id: o.id, box, points })
  }

  return { movingBox, movingPoints, targets, excludeIds }
}

function buildGuideForCandidate(
  candidate: SnapCandidate,
  shiftedMin: THREE.Vector3,
  shiftedMax: THREE.Vector3
): MagneticSnapGuide {
  const { axis, kind, targetPosMm, targetBox, snapPoint, targetPoint } = candidate
  const [p1, p2] = perpAxes(axis)

  if (kind === "point" && snapPoint && targetPoint) {
    const from = snapPoint.clone()
    from[axis] = targetPosMm
    const to = targetPoint.clone()
    return { kind, axis, positionMm: targetPosMm, from, to, point: to.clone() }
  }

  if (kind === "plate") {
    const from = new THREE.Vector3(shiftedMin.x, shiftedMin.y, 0)
    const to = new THREE.Vector3(shiftedMax.x, shiftedMax.y, 0)
    return {
      kind,
      axis,
      positionMm: 0,
      from,
      to,
      contactRect: {
        axis: "z",
        posMm: 0,
        min1: shiftedMin.x,
        max1: shiftedMax.x,
        min2: shiftedMin.y,
        max2: shiftedMax.y,
      },
    }
  }

  const from = new THREE.Vector3()
  const to = new THREE.Vector3()
  from[axis] = targetPosMm
  to[axis] = targetPosMm

  let contactRect: MagneticSnapGuide["contactRect"]
  if (targetBox) {
    // Draw a subtle line spanning the combined perpendicular extent of both objects along the contact plane
    from[p1] = Math.min(shiftedMin[p1], targetBox.min[p1])
    to[p1] = Math.max(shiftedMax[p1], targetBox.max[p1])
    const midP2 =
      (Math.max(shiftedMin[p2], targetBox.min[p2]) +
        Math.min(shiftedMax[p2], targetBox.max[p2])) /
      2
    const safeP2 = Number.isFinite(midP2)
      ? midP2
      : ((shiftedMin[p2] + shiftedMax[p2]) / 2 + (targetBox.min[p2] + targetBox.max[p2]) / 2) / 2
    from[p2] = safeP2
    to[p2] = safeP2

    if (kind === "face") {
      const ovMin1 = Math.max(shiftedMin[p1], targetBox.min[p1])
      const ovMax1 = Math.min(shiftedMax[p1], targetBox.max[p1])
      const ovMin2 = Math.max(shiftedMin[p2], targetBox.min[p2])
      const ovMax2 = Math.min(shiftedMax[p2], targetBox.max[p2])
      if (ovMax1 > ovMin1 + 0.05 && ovMax2 > ovMin2 + 0.05) {
        contactRect = {
          axis,
          posMm: targetPosMm,
          min1: ovMin1,
          max1: ovMax1,
          min2: ovMin2,
          max2: ovMax2,
        }
      }
    }
  } else {
    from[p1] = shiftedMin[p1]
    to[p1] = shiftedMax[p1]
    const midP2 = (shiftedMin[p2] + shiftedMax[p2]) / 2
    from[p2] = midP2
    to[p2] = midP2
  }

  return { kind, axis, positionMm: targetPosMm, from, to, contactRect }
}

/**
 * Computes subtle magnetic snap offsets (in world mm) for the allowed move axes.
 * Prioritizes:
 * 1) Face-to-face flush (moving min -> target max, moving max -> target min)
 * 2) Build plate flush (Z min -> 0)
 * 3) Coplanar edge/face alignment (min -> min, max -> max)
 * 4) Oriented corner/point alignment (for rotated shapes)
 * 5) Center-to-center alignment
 */
export function resolveMagneticSnap(
  context: MagneticSnapContext,
  rawDeltaMm: { x: number; y: number; z: number },
  allowedAxes: readonly SnapAxis[],
  thresholdMm = MAGNETIC_SNAP_THRESHOLD_MM
): MagneticSnapResult {
  const deltaMm = { x: rawDeltaMm.x, y: rawDeltaMm.y, z: rawDeltaMm.z }
  const snappedAxes: Partial<Record<SnapAxis, boolean>> = {}
  const guides: MagneticSnapGuide[] = []

  if (thresholdMm <= 0 || allowedAxes.length === 0) {
    return { deltaMm, snappedAxes, guides }
  }

  const shiftedMin = new THREE.Vector3(
    context.movingBox.min.x + rawDeltaMm.x,
    context.movingBox.min.y + rawDeltaMm.y,
    context.movingBox.min.z + rawDeltaMm.z
  )
  const shiftedMax = new THREE.Vector3(
    context.movingBox.max.x + rawDeltaMm.x,
    context.movingBox.max.y + rawDeltaMm.y,
    context.movingBox.max.z + rawDeltaMm.z
  )
  const shiftedCenter = new THREE.Vector3(
    (shiftedMin.x + shiftedMax.x) / 2,
    (shiftedMin.y + shiftedMax.y) / 2,
    (shiftedMin.z + shiftedMax.z) / 2
  )
  const winners: SnapCandidate[] = []

  for (const axis of allowedAxes) {
    let best: SnapCandidate | null = null
    const consider = (cand: SnapCandidate) => {
      if (Math.abs(cand.errorMm) > thresholdMm) return
      if (!best || cand.score < best.score) best = cand
    }

    // Build plate Z=0 flush
    if (axis === "z") {
      const err = 0 - shiftedMin.z
      if (Math.abs(err) <= MAGNETIC_SNAP_PLATE_THRESHOLD_MM) {
        consider({
          axis: "z",
          kind: "plate",
          errorMm: err,
          score: Math.abs(err) + 0.12,
          targetPosMm: 0,
          targetBox: null,
        })
      }
    }

    const [p1, p2] = perpAxes(axis)

    for (const target of context.targets) {
      const perpGap = boxPerpGap(shiftedMin, shiftedMax, target.box, axis)
      if (perpGap > MAX_PERP_DISTANCE_MM) continue
      const perpPenalty =
        perpGap <= PERP_BONUS_MARGIN_MM ? 0 : Math.min(perpGap / 200, 0.8)

      const tMin = target.box.min[axis]
      const tMax = target.box.max[axis]
      const tCenter = (tMin + tMax) / 2

      // Face-to-face flush (highest priority)
      const errMinToMax = tMax - shiftedMin[axis]
      consider({
        axis,
        kind: "face",
        errorMm: errMinToMax,
        score: Math.abs(errMinToMax) + perpPenalty,
        targetPosMm: tMax,
        targetBox: target.box,
      })

      const errMaxToMin = tMin - shiftedMax[axis]
      consider({
        axis,
        kind: "face",
        errorMm: errMaxToMin,
        score: Math.abs(errMaxToMin) + perpPenalty,
        targetPosMm: tMin,
        targetBox: target.box,
      })

      // Coplanar wall / edge alignment
      const errMinToMin = tMin - shiftedMin[axis]
      consider({
        axis,
        kind: "edge",
        errorMm: errMinToMin,
        score: Math.abs(errMinToMin) + 0.22 + perpPenalty,
        targetPosMm: tMin,
        targetBox: target.box,
      })

      const errMaxToMax = tMax - shiftedMax[axis]
      consider({
        axis,
        kind: "edge",
        errorMm: errMaxToMax,
        score: Math.abs(errMaxToMax) + 0.22 + perpPenalty,
        targetPosMm: tMax,
        targetBox: target.box,
      })

      // Center-to-center alignment
      const errCenter = tCenter - shiftedCenter[axis]
      consider({
        axis,
        kind: "center",
        errorMm: errCenter,
        score: Math.abs(errCenter) + 0.35 + perpPenalty,
        targetPosMm: tCenter,
        targetBox: target.box,
      })

      // Oriented corner/point alignment (for close vertices, e.g. rotated cubes)
      if (context.movingPoints.length > 0 && target.points.length > 0) {
        for (const mp of context.movingPoints) {
          const mpAxis = mp[axis] + rawDeltaMm[axis]
          const mp1 = mp[p1] + rawDeltaMm[p1]
          const mp2 = mp[p2] + rawDeltaMm[p2]
          for (const tp of target.points) {
            const err = tp[axis] - mpAxis
            if (Math.abs(err) > thresholdMm) continue
            const perpDist = Math.hypot(tp[p1] - mp1, tp[p2] - mp2)
            if (perpDist > POINT_SNAP_PERP_RADIUS_MM) continue
            consider({
              axis,
              kind: "point",
              errorMm: err,
              score: Math.abs(err) + 0.18 + Math.min(perpDist / 40, 0.35),
              targetPosMm: tp[axis],
              targetBox: target.box,
              snapPoint: new THREE.Vector3(
                mp.x + rawDeltaMm.x,
                mp.y + rawDeltaMm.y,
                mp.z + rawDeltaMm.z
              ),
              targetPoint: tp,
            })
          }
        }
      }
    }

    if (best !== null) {
      const winner = best as SnapCandidate
      deltaMm[axis] = rawDeltaMm[axis] + winner.errorMm
      snappedAxes[axis] = true
      winners.push(winner)
    }
  }

  const finalMin = new THREE.Vector3(
    context.movingBox.min.x + deltaMm.x,
    context.movingBox.min.y + deltaMm.y,
    context.movingBox.min.z + deltaMm.z
  )
  const finalMax = new THREE.Vector3(
    context.movingBox.max.x + deltaMm.x,
    context.movingBox.max.y + deltaMm.y,
    context.movingBox.max.z + deltaMm.z
  )
  if (winners.length > 0) {
    for (const winner of winners) {
      guides.push(buildGuideForCandidate(winner, finalMin, finalMax))
    }
  }

  // Also emit contact planes for any real flush face-to-face touch (e.g. sliding a cube on top of another in move free)
  const CONTACT_EPS_MM = 0.08
  const seenRectKeys = new Set<string>()
  for (const g of guides) {
    if (g.contactRect) {
      seenRectKeys.add(
        `${g.contactRect.axis}:${Math.round(g.contactRect.posMm * 10)}:${Math.round(g.contactRect.min1)}:${Math.round(g.contactRect.min2)}`
      )
    }
  }
  for (const axis of AXES) {
    const [p1, p2] = perpAxes(axis)
    for (const target of context.targets) {
      const ovMin1 = Math.max(finalMin[p1], target.box.min[p1])
      const ovMax1 = Math.min(finalMax[p1], target.box.max[p1])
      const ovMin2 = Math.max(finalMin[p2], target.box.min[p2])
      const ovMax2 = Math.min(finalMax[p2], target.box.max[p2])
      if (ovMax1 <= ovMin1 + 0.05 || ovMax2 <= ovMin2 + 0.05) continue

      const touchesMinToMax = Math.abs(finalMin[axis] - target.box.max[axis]) <= CONTACT_EPS_MM
      const touchesMaxToMin = Math.abs(finalMax[axis] - target.box.min[axis]) <= CONTACT_EPS_MM
      if (!touchesMinToMax && !touchesMaxToMin) continue

      const posMm = touchesMinToMax ? target.box.max[axis] : target.box.min[axis]
      const key = `${axis}:${Math.round(posMm * 10)}:${Math.round(ovMin1)}:${Math.round(ovMin2)}`
      if (seenRectKeys.has(key)) continue
      seenRectKeys.add(key)

      guides.push({
        kind: "face",
        axis,
        positionMm: posMm,
        from: new THREE.Vector3(),
        to: new THREE.Vector3(),
        contactRect: {
          axis,
          posMm,
          min1: ovMin1,
          max1: ovMax1,
          min2: ovMin2,
          max2: ovMax2,
        },
      })
    }
  }

  return { deltaMm, snappedAxes, guides }
}

/** Lightweight Three.js overlay showing only a delicate accent-colored flash on the contact plane. */
export class MagneticSnapGuideVisual {
  readonly group = new THREE.Group()
  private baseColor = new THREE.Color(0x5399a2)
  private whiteColor = new THREE.Color(0xffffff)
  private tempColor = new THREE.Color()
  private faceLines: THREE.LineSegments
  private faceLineMat: THREE.LineBasicMaterial
  private contactPlanes: THREE.Mesh
  private contactPlaneMat: THREE.MeshBasicMaterial
  private lastSnapKey = ""
  private pulseStartMs = 0
  private readonly pulseDurationMs = 460

  constructor(accentColor = "#5399A2") {
    this.baseColor.set(accentColor)
    this.group.name = "magnetic-snap-guides"
    this.group.renderOrder = 2000
    this.group.visible = false

    const faceGeo = new THREE.BufferGeometry()
    this.faceLineMat = new THREE.LineBasicMaterial({
      color: this.baseColor.clone(),
      transparent: true,
      opacity: 0.72,
      depthTest: false,
      depthWrite: false,
      fog: false,
    })
    this.faceLines = new THREE.LineSegments(faceGeo, this.faceLineMat)
    this.faceLines.renderOrder = 2002
    this.faceLines.frustumCulled = false

    const planeGeo = new THREE.BufferGeometry()
    this.contactPlaneMat = new THREE.MeshBasicMaterial({
      color: this.baseColor.clone(),
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      fog: false,
    })
    this.contactPlanes = new THREE.Mesh(planeGeo, this.contactPlaneMat)
    this.contactPlanes.renderOrder = 2001
    this.contactPlanes.frustumCulled = false

    this.group.add(this.contactPlanes, this.faceLines)
  }

  setColor(accentColor: string): void {
    this.baseColor.set(accentColor)
    this.faceLineMat.color.copy(this.baseColor)
    this.contactPlaneMat.color.copy(this.baseColor)
  }

  private pushContactRect(
    outTris: number[],
    outEdges: number[],
    rect: NonNullable<MagneticSnapGuide["contactRect"]>
  ): void {
    const { axis, posMm, min1, max1, min2, max2 } = rect
    const [p1, p2] = perpAxes(axis)
    const makeV = (a: number, b: number): [number, number, number] => {
      const v: [number, number, number] = [0, 0, 0]
      v[axis === "x" ? 0 : axis === "y" ? 1 : 2] = posMm
      v[p1 === "x" ? 0 : p1 === "y" ? 1 : 2] = a
      v[p2 === "x" ? 0 : p2 === "y" ? 1 : 2] = b
      return v
    }
    const c00 = makeV(min1, min2)
    const c10 = makeV(max1, min2)
    const c11 = makeV(max1, max2)
    const c01 = makeV(min1, max2)
    outTris.push(...c00, ...c10, ...c11, ...c00, ...c11, ...c01)
    outEdges.push(
      ...c00, ...c10,
      ...c10, ...c11,
      ...c11, ...c01,
      ...c01, ...c00
    )
  }

  update(guides: readonly MagneticSnapGuide[]): void {
    const planeTris: number[] = []
    const facePos: number[] = []

    for (const g of guides) {
      if (g.contactRect) {
        this.pushContactRect(planeTris, facePos, g.contactRect)
      }
    }

    if (planeTris.length === 0) {
      this.group.visible = false
      this.lastSnapKey = ""
      this.pulseStartMs = 0
      return
    }

    const snapKey = guides
      .filter((g) => g.contactRect)
      .map((g) => `${g.axis}:${g.kind}:${Math.round(g.positionMm * 10)}`)
      .sort()
      .join("|")
    if (snapKey !== this.lastSnapKey) {
      this.lastSnapKey = snapKey
      this.pulseStartMs = typeof performance !== "undefined" ? performance.now() : Date.now()
    }

    this.faceLines.geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(facePos, 3)
    )
    this.faceLines.geometry.computeBoundingSphere()
    this.faceLines.visible = facePos.length > 0

    this.contactPlanes.geometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(planeTris, 3)
    )
    this.contactPlanes.geometry.computeBoundingSphere()
    this.contactPlanes.visible = planeTris.length > 0

    this.group.visible = true
    this.tick()
  }

  /** Advances the delicate accent flash pulse. Returns true while animating. */
  tick(): boolean {
    if (!this.group.visible || this.pulseStartMs <= 0) return false
    const now = typeof performance !== "undefined" ? performance.now() : Date.now()
    const elapsed = Math.max(0, now - this.pulseStartMs)
    const t = Math.min(1, elapsed / this.pulseDurationMs)
    // Smooth ease-out flash: 1 -> 0
    const pulse = (1 - t) * (1 - t)

    this.tempColor.copy(this.baseColor).lerp(this.whiteColor, pulse * 0.45)
    this.faceLineMat.color.copy(this.tempColor)
    this.contactPlaneMat.color.copy(this.baseColor).lerp(this.whiteColor, pulse * 0.3)

    this.faceLineMat.opacity = 0.72 + pulse * 0.28
    this.contactPlaneMat.opacity = 0.18 + pulse * 0.34
    if (t >= 1) {
      this.pulseStartMs = 0
      return false
    }
    return true
  }

  clear(): void {
    this.group.visible = false
    this.lastSnapKey = ""
    this.pulseStartMs = 0
  }

  dispose(): void {
    this.faceLines.geometry.dispose()
    this.faceLineMat.dispose()
    this.contactPlanes.geometry.dispose()
    this.contactPlaneMat.dispose()
  }
}
