import * as THREE from "three"
import { isTextSceneObject, SceneObject } from "../types/editor"

export type SnapAxis = "x" | "y" | "z"
export type SnapGuideKind = "face" | "edge" | "center" | "point" | "plate"

export const MAGNETIC_SNAP_THRESHOLD_MM = 2.0
export const MAGNETIC_SNAP_PLATE_THRESHOLD_MM = 1.5
const PERP_BONUS_MARGIN_MM = 5.0
const MAX_PERP_DISTANCE_MM = 200.0
const POINT_SNAP_PERP_RADIUS_MM = 14.0

export interface CachedSnapMesh {
  mesh: THREE.Mesh
  startWorldMatrix: THREE.Matrix4
}

export interface MagneticSnapTarget {
  id: string
  box: THREE.Box3
  points: THREE.Vector3[]
  meshes?: CachedSnapMesh[]
}

export interface MagneticSnapContext {
  movingBox: THREE.Box3
  movingPoints: THREE.Vector3[]
  movingMeshes?: CachedSnapMesh[]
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
  /** Optional real-geometry coplanar triangle positions (flat xyz triples). */
  contactTris?: number[]
  /** Optional real-geometry outer boundary / seam line positions (flat xyz pairs). */
  contactEdges?: number[]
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
  maxPoints = 64,
  outMeshes?: CachedSnapMesh[]
): void {
  root.updateMatrixWorld(true)
  const v = new THREE.Vector3()
  const meshes: THREE.Mesh[] = []

  root.traverse((child) => {
    if (isRealModelMesh(child)) meshes.push(child)
  })
  if (meshes.length === 0) return
  if (outMeshes) {
    for (const m of meshes) {
      // Snapshot matrixWorld at pointer-down so live Three.js drag updates never double-shift the overlay!
      outMeshes.push({ mesh: m, startWorldMatrix: m.matrixWorld.clone() })
    }
  }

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

      if (maxPoints > 0 && outPoints.length < maxPoints && seenVerts % pointStride === 0) {
        outPoints.push(v.clone())
      }
      seenVerts += boundsStride
    }

    // Always include true extreme surface vertices for accurate rotated/curved snapping
    if (maxPoints > 0) {
      for (const ep of [minXPt, maxXPt, minYPt, maxYPt, minZPt, maxZPt]) {
        if (ep && outPoints.length < maxPoints + 12) {
          outPoints.push(ep)
        }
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
  const byId = new Map(objects.map((o) => [o.id, o]))
  const movingBox = new THREE.Box3()
  const movingPoints: THREE.Vector3[] = []
  const movingMeshes: CachedSnapMesh[] = []

  for (const id of selectedIds) {
    const obj = objectMap.get(id) || meshMap.get(id)
    if (!obj) continue
    const sceneObj = byId.get(id)
    const maxPts = sceneObj && isTextSceneObject(sceneObj) ? 0 : 48
    extractRealGeometryBoundsAndPoints(obj, movingBox, movingPoints, maxPts, movingMeshes)
  }

  if (movingBox.isEmpty()) return null

  const targets: MagneticSnapTarget[] = []

  const isVisibleInTree = (o: SceneObject): boolean => {
    let cur: SceneObject | undefined = o
    const seen = new Set<string>()
    while (cur && !seen.has(cur.id)) {
      if (cur.visible === false) return false
      const node = objectMap.get(cur.id) || meshMap.get(cur.id)
      if (node && !node.visible) return false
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
    const meshes: CachedSnapMesh[] = []
    const maxPts = isTextSceneObject(o) ? 0 : 64
    extractRealGeometryBoundsAndPoints(obj, box, points, maxPts, meshes)
    if (box.isEmpty()) continue
    targets.push({ id: o.id, box, points, meshes })
  }

  return { movingBox, movingPoints, movingMeshes, targets, excludeIds }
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

interface Pt2 {
  u: number
  v: number
}

type Tri2 = [Pt2, Pt2, Pt2]

function ensureCCW(tri: Tri2): Tri2 {
  const [a, b, c] = tri
  const signedArea2 = (b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v)
  return signedArea2 < 0 ? [a, c, b] : tri
}

function tri2Area(tri: Tri2): number {
  const [a, b, c] = tri
  return Math.abs((b.u - a.u) * (c.v - a.v) - (c.u - a.u) * (b.v - a.v)) * 0.5
}

/** Sutherland-Hodgman clip of a 2D polygon against a CCW directed edge (p0 -> p1). */
function clipPolygonAgainstEdge(poly: Pt2[], p0: Pt2, p1: Pt2): Pt2[] {
  if (poly.length === 0) return poly
  const ex = p1.u - p0.u
  const ey = p1.v - p0.v
  const inside = (pt: Pt2) => ex * (pt.v - p0.v) - ey * (pt.u - p0.u) >= -1e-6
  const out: Pt2[] = []

  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i]
    const prev = poly[(i + poly.length - 1) % poly.length]
    const curIn = inside(cur)
    const prevIn = inside(prev)

    if (curIn !== prevIn) {
      const dx = cur.u - prev.u
      const dy = cur.v - prev.v
      const denom = ex * dy - ey * dx
      if (Math.abs(denom) > 1e-10) {
        const t = ((p0.u - prev.u) * ey - (p0.v - prev.v) * ex) / -denom
        const tc = Math.max(0, Math.min(1, t))
        out.push({ u: prev.u + dx * tc, v: prev.v + dy * tc })
      }
    }
    if (curIn) {
      out.push(cur)
    }
  }
  return out
}

function intersectTri2(subject: Tri2, clipper: Tri2): Pt2[] {
  const ccwClip = ensureCCW(clipper)
  let poly: Pt2[] = [...ensureCCW(subject)]
  for (let i = 0; i < 3; i++) {
    poly = clipPolygonAgainstEdge(poly, ccwClip[i], ccwClip[(i + 1) % 3])
    if (poly.length < 3) return []
  }
  return poly
}

function pt2ToVec3(u: number, v: number, axis: SnapAxis, posMm: number): THREE.Vector3 {
  const [p1, p2] = perpAxes(axis)
  const out = new THREE.Vector3()
  out[axis] = posMm
  out[p1] = u
  out[p2] = v
  return out
}

function pointInConvexCCWPoly(pt: Pt2, poly: readonly Pt2[], eps = 1e-5): boolean {
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const cross = (b.u - a.u) * (pt.v - a.v) - (b.v - a.v) * (pt.u - a.u)
    if (cross < -eps) return false
  }
  return true
}

function pointStrictlyInAnyPoly(
  pt: Pt2,
  polys: readonly Pt2[][],
  polyBoxes: readonly { minU: number; maxU: number; minV: number; maxV: number }[]
): boolean {
  for (let i = 0; i < polys.length; i++) {
    const box = polyBoxes[i]
    if (pt.u < box.minU - 1e-5 || pt.u > box.maxU + 1e-5 || pt.v < box.minV - 1e-5 || pt.v > box.maxV + 1e-5) {
      continue
    }
    if (pointInConvexCCWPoly(pt, polys[i], 1e-5)) {
      return true
    }
  }
  return false
}

function ensurePolyCCW(poly: readonly Pt2[]): Pt2[] {
  let area2 = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    area2 += a.u * b.v - b.u * a.v
  }
  return area2 < 0 ? [...poly].reverse() : [...poly]
}

interface Seg2 {
  a: Pt2
  b: Pt2
  len: number
}

function isDuplicateOuterSegment(seg: Seg2, kept: readonly Seg2[]): boolean {
  const dx = seg.b.u - seg.a.u
  const dy = seg.b.v - seg.a.v
  const ux = dx / seg.len
  const uy = dy / seg.len
  const midU = (seg.a.u + seg.b.u) * 0.5
  const midV = (seg.a.v + seg.b.v) * 0.5
  for (let i = 0; i < kept.length; i++) {
    const k = kept[i]
    const kdx = k.b.u - k.a.u
    const kdy = k.b.v - k.a.v
    const kux = kdx / k.len
    const kuy = kdy / k.len
    // Same direction only (opposite directions would be internal and already filtered)
    if (ux * kux + uy * kuy < 0.999) continue
    // Midpoint distance to line of k
    const dist = Math.abs((midU - k.a.u) * kuy - (midV - k.a.v) * kux)
    if (dist > 1e-3) continue
    // Projection within k
    const proj = (midU - k.a.u) * kux + (midV - k.a.v) * kuy
    if (proj >= -1e-3 && proj <= k.len + 1e-3) {
      return true
    }
  }
  return false
}

function buildPatchFromPolygons(
  rawPolys: readonly Pt2[][],
  axis: SnapAxis,
  posMm: number
): Omit<ExtractedPlanePatch, "tris2d"> {
  const tris: number[] = []
  const polys: Pt2[][] = []
  const polyBoxes: { minU: number; maxU: number; minV: number; maxV: number }[] = []
  const rawEdges: Seg2[] = []
  let area = 0

  for (const rawPoly of rawPolys) {
    if (rawPoly.length < 3) continue
    const poly = ensurePolyCCW(rawPoly)
    let minU = Infinity, maxU = -Infinity
    let minV = Infinity, maxV = -Infinity
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]
      if (p.u < minU) minU = p.u
      if (p.u > maxU) maxU = p.u
      if (p.v < minV) minV = p.v
      if (p.v > maxV) maxV = p.v
    }
    polys.push(poly)
    polyBoxes.push({ minU, maxU, minV, maxV })

    // Fan triangulate convex polygon
    const v0 = pt2ToVec3(poly[0].u, poly[0].v, axis, posMm)
    for (let i = 1; i < poly.length - 1; i++) {
      const v1 = pt2ToVec3(poly[i].u, poly[i].v, axis, posMm)
      const v2 = pt2ToVec3(poly[i + 1].u, poly[i + 1].v, axis, posMm)
      tris.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z)
      area += tri2Area([poly[0], poly[i], poly[i + 1]])
    }

    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % poly.length]
      const len = Math.hypot(b.u - a.u, b.v - a.v)
      if (len > 1e-4) {
        rawEdges.push({ a, b, len })
      }
    }
  }

  // First cancel exact opposite-direction shared edges (a->b vs b->a) in O(E)
  // so internal triangulation diagonals never enter collinear splitting or leak out.
  const qPtKey = (p: Pt2) => `${Math.round(p.u * 1000)},${Math.round(p.v * 1000)}`
  const edgeBuckets = new Map<string, Seg2[]>()
  for (let i = 0; i < rawEdges.length; i++) {
    const e = rawEdges[i]
    const ka = qPtKey(e.a)
    const kb = qPtKey(e.b)
    if (ka === kb) continue
    const oppKey = `${kb}>${ka}`
    const oppList = edgeBuckets.get(oppKey)
    if (oppList && oppList.length > 0) {
      oppList.pop()
      if (oppList.length === 0) edgeBuckets.delete(oppKey)
      continue
    }
    const dirKey = `${ka}>${kb}`
    const list = edgeBuckets.get(dirKey)
    if (list) list.push(e)
    else edgeBuckets.set(dirKey, [e])
  }
  const unmatchedEdges: Seg2[] = []
  for (const list of edgeBuckets.values()) {
    for (let i = 0; i < list.length; i++) {
      unmatchedEdges.push(list[i])
    }
  }

  // Extract ONLY the true outer boundary edges:
  // split each unmatched edge at any collinear endpoint (resolves T-junctions & quantization drift),
  // then keep only sub-segments whose outward (right-hand) side is not inside any polygon.
  const keptSegs: Seg2[] = []
  const edges: number[] = []
  const LINE_TOL = 2e-3
  const PROBE_EPS = 2e-3

  for (let i = 0; i < unmatchedEdges.length; i++) {
    const e = unmatchedEdges[i]
    const dx = e.b.u - e.a.u
    const dy = e.b.v - e.a.v
    const ux = dx / e.len
    const uy = dy / e.len
    const ts: number[] = [0, 1]

    for (let j = 0; j < polys.length; j++) {
      const box = polyBoxes[j]
      const eMinU = Math.min(e.a.u, e.b.u)
      const eMaxU = Math.max(e.a.u, e.b.u)
      const eMinV = Math.min(e.a.v, e.b.v)
      const eMaxV = Math.max(e.a.v, e.b.v)
      if (
        eMaxU < box.minU - LINE_TOL ||
        eMinU > box.maxU + LINE_TOL ||
        eMaxV < box.minV - LINE_TOL ||
        eMinV > box.maxV + LINE_TOL
      ) {
        continue
      }
      const p = polys[j]
      for (let k = 0; k < p.length; k++) {
        const pt = p[k]
        const dist = Math.abs((pt.u - e.a.u) * uy - (pt.v - e.a.v) * ux)
        if (dist > LINE_TOL) continue
        const proj = (pt.u - e.a.u) * ux + (pt.v - e.a.v) * uy
        if (proj > 1e-4 && proj < e.len - 1e-4) {
          ts.push(proj / e.len)
        }
      }
    }

    ts.sort((a, b) => a - b)
    // Right-hand outward normal for CCW polygon edge (ux, uy) is (uy, -ux)
    const nx = uy
    const ny = -ux

    for (let s = 0; s < ts.length - 1; s++) {
      const t0 = ts[s]
      const t1 = ts[s + 1]
      if ((t1 - t0) * e.len <= 1e-3) continue
      const a: Pt2 = { u: e.a.u + dx * t0, v: e.a.v + dy * t0 }
      const b: Pt2 = { u: e.a.u + dx * t1, v: e.a.v + dy * t1 }
      const mid: Pt2 = {
        u: (a.u + b.u) * 0.5 + nx * PROBE_EPS,
        v: (a.v + b.v) * 0.5 + ny * PROBE_EPS,
      }
      if (pointStrictlyInAnyPoly(mid, polys, polyBoxes)) continue

      const subSeg: Seg2 = { a, b, len: (t1 - t0) * e.len }
      if (isDuplicateOuterSegment(subSeg, keptSegs)) continue
      keptSegs.push(subSeg)

      const va = pt2ToVec3(a.u, a.v, axis, posMm)
      const vb = pt2ToVec3(b.u, b.v, axis, posMm)
      edges.push(va.x, va.y, va.z, vb.x, vb.y, vb.z)
    }
  }

  return { tris, edges, area }
}

function extractOuterSegments2d(
  tris: readonly Tri2[]
): Array<Seg2 & { minU: number; maxU: number; minV: number; maxV: number }> {
  const qPtKey = (p: Pt2) => `${Math.round(p.u * 1000)},${Math.round(p.v * 1000)}`
  const edgeBuckets = new Map<string, Seg2[]>()
  for (let i = 0; i < tris.length; i++) {
    const poly = ensureCCW(tris[i])
    for (let k = 0; k < 3; k++) {
      const a = poly[k]
      const b = poly[(k + 1) % 3]
      const len = Math.hypot(b.u - a.u, b.v - a.v)
      if (len <= 1e-4) continue
      const ka = qPtKey(a)
      const kb = qPtKey(b)
      if (ka === kb) continue
      const oppKey = `${kb}>${ka}`
      const oppList = edgeBuckets.get(oppKey)
      if (oppList && oppList.length > 0) {
        oppList.pop()
        if (oppList.length === 0) edgeBuckets.delete(oppKey)
        continue
      }
      const dirKey = `${ka}>${kb}`
      const seg: Seg2 = { a, b, len }
      const list = edgeBuckets.get(dirKey)
      if (list) list.push(seg)
      else edgeBuckets.set(dirKey, [seg])
    }
  }
  const out: Array<Seg2 & { minU: number; maxU: number; minV: number; maxV: number }> = []
  for (const list of edgeBuckets.values()) {
    for (let i = 0; i < list.length; i++) {
      const s = list[i]
      out.push({
        ...s,
        minU: Math.min(s.a.u, s.b.u),
        maxU: Math.max(s.a.u, s.b.u),
        minV: Math.min(s.a.v, s.b.v),
        maxV: Math.max(s.a.v, s.b.v),
      })
    }
  }
  return out
}

function pointInSegsEvenOdd(pt: Pt2, segs: readonly Seg2[]): boolean {
  let inside = false
  for (let i = 0; i < segs.length; i++) {
    const a = segs[i].a
    const b = segs[i].b
    const intersects =
      a.v > pt.v !== b.v > pt.v &&
      pt.u < ((b.u - a.u) * (pt.v - a.v)) / (b.v - a.v) + a.u
    if (intersects) inside = !inside
  }
  return inside
}

function intersectCoplanarTriLists(
  movTris: readonly Tri2[],
  tgtTris: readonly Tri2[],
  axis: SnapAxis,
  posMm: number
): Omit<ExtractedPlanePatch, "tris2d"> {
  const polys: Pt2[][] = []
  const tgtOuterSegs = extractOuterSegments2d(tgtTris)
  const tgtBoxes = tgtTris.map((t) => ({
    minU: Math.min(t[0].u, t[1].u, t[2].u),
    maxU: Math.max(t[0].u, t[1].u, t[2].u),
    minV: Math.min(t[0].v, t[1].v, t[2].v),
    maxV: Math.max(t[0].v, t[1].v, t[2].v),
  }))

  for (let mi = 0; mi < movTris.length; mi++) {
    const m = movTris[mi]
    const mMinU = Math.min(m[0].u, m[1].u, m[2].u)
    const mMaxU = Math.max(m[0].u, m[1].u, m[2].u)
    const mMinV = Math.min(m[0].v, m[1].v, m[2].v)
    const mMaxV = Math.max(m[0].v, m[1].v, m[2].v)

    let touchesOuter = false
    for (let si = 0; si < tgtOuterSegs.length; si++) {
      const s = tgtOuterSegs[si]
      if (
        mMaxU >= s.minU - 1e-4 &&
        mMinU <= s.maxU + 1e-4 &&
        mMaxV >= s.minV - 1e-4 &&
        mMinV <= s.maxV + 1e-4
      ) {
        touchesOuter = true
        break
      }
    }

    if (!touchesOuter) {
      const centroid: Pt2 = {
        u: (m[0].u + m[1].u + m[2].u) / 3,
        v: (m[0].v + m[1].v + m[2].v) / 3,
      }
      if (pointInSegsEvenOdd(centroid, tgtOuterSegs)) {
        polys.push([m[0], m[1], m[2]])
      }
      continue
    }

    for (let ti = 0; ti < tgtTris.length; ti++) {
      const tb = tgtBoxes[ti]
      if (mMaxU < tb.minU - 1e-4 || mMinU > tb.maxU + 1e-4 || mMaxV < tb.minV - 1e-4 || mMinV > tb.maxV + 1e-4) {
        continue
      }
      const clipped = intersectTri2(m, tgtTris[ti])
      if (clipped.length >= 3) {
        // Compute polygon area to skip degenerate slivers
        let polyArea = 0
        for (let i = 1; i < clipped.length - 1; i++) {
          polyArea += tri2Area([clipped[0], clipped[i], clipped[i + 1]])
        }
        if (polyArea > 1e-6) {
          polys.push(clipped)
        }
      }
    }
  }
  return buildPatchFromPolygons(polys, axis, posMm)
}

interface ExtractedPlanePatch {
  tris: number[]
  edges: number[]
  area: number
  tris2d: Tri2[]
}

/**
 * Extracts real coplanar triangles + outer boundary edges on `axis = posMm`
 * clipped/filtered to the perpendicular overlap box. Avoids drawing square AABBs
 * for cylinders, rounded boxes, cones, or text.
 */
function extractCoplanarPatch(
  meshes: readonly CachedSnapMesh[],
  axis: SnapAxis,
  posMm: number,
  ovMin1: number,
  ovMax1: number,
  ovMin2: number,
  ovMax2: number,
  shift: { x: number; y: number; z: number }
): ExtractedPlanePatch {
  const [p1, p2] = perpAxes(axis)
  const PLANE_TOL_MM = 0.08
  const MAX_TRIS = 6000
  const tris2d: Tri2[] = []

  const va = new THREE.Vector3()
  const vb = new THREE.Vector3()
  const vc = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const triNormal = new THREE.Vector3()

  for (const { mesh, startWorldMatrix: mat } of meshes) {
    const pos = mesh.geometry?.attributes?.position
    if (!pos || pos.count < 3) continue
    const index = mesh.geometry.index
    const rawTriCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3)
    if (rawTriCount > MAX_TRIS) continue

    for (let t = 0; t < rawTriCount; t++) {
      const i0 = index ? index.getX(t * 3) : t * 3
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2

      va.fromBufferAttribute(pos, i0).applyMatrix4(mat)
      vb.fromBufferAttribute(pos, i1).applyMatrix4(mat)
      vc.fromBufferAttribute(pos, i2).applyMatrix4(mat)

      va.x += shift.x; va.y += shift.y; va.z += shift.z
      vb.x += shift.x; vb.y += shift.y; vb.z += shift.z
      vc.x += shift.x; vc.y += shift.y; vc.z += shift.z

      if (
        Math.abs(va[axis] - posMm) > PLANE_TOL_MM ||
        Math.abs(vb[axis] - posMm) > PLANE_TOL_MM ||
        Math.abs(vc[axis] - posMm) > PLANE_TOL_MM
      ) {
        continue
      }

      // Skip degenerate or slanted triangles (e.g. curved/bevel strips near the flat face)
      ab.subVectors(vb, va)
      ac.subVectors(vc, va)
      triNormal.crossVectors(ab, ac)
      const nLen = triNormal.length()
      if (nLen < 1e-6 || Math.abs(triNormal[axis]) / nLen < 0.995) {
        continue
      }

      // Skip triangles completely outside the overlap region
      const tMin1 = Math.min(va[p1], vb[p1], vc[p1])
      const tMax1 = Math.max(va[p1], vb[p1], vc[p1])
      const tMin2 = Math.min(va[p2], vb[p2], vc[p2])
      const tMax2 = Math.max(va[p2], vb[p2], vc[p2])
      if (tMax1 < ovMin1 - 0.1 || tMin1 > ovMax1 + 0.1 || tMax2 < ovMin2 - 0.1 || tMin2 > ovMax2 + 0.1) {
        continue
      }

      tris2d.push([
        { u: va[p1], v: va[p2] },
        { u: vb[p1], v: vb[p2] },
        { u: vc[p1], v: vc[p2] },
      ])
    }
  }

  const patch = buildPatchFromPolygons(tris2d, axis, posMm)
  return { ...patch, tris2d }
}

/**
 * Extracts a clean contact seam segment for curved-to-curved or curved-to-flat contacts
 * (e.g. cylinder side wall touching another cylinder's side wall) where 0 flat triangles exist.
 */
function extractCurvedSeamEdges(
  meshes: readonly CachedSnapMesh[],
  axis: SnapAxis,
  posMm: number,
  ovMin1: number,
  ovMax1: number,
  ovMin2: number,
  ovMax2: number,
  shift: { x: number; y: number; z: number }
): number[] {
  const [p1, p2] = perpAxes(axis)
  const SEAM_TOL_MM = 0.55
  const v = new THREE.Vector3()
  let min1 = Infinity, max1 = -Infinity
  let min2 = Infinity, max2 = -Infinity
  let count = 0
  let sum1 = 0, sum2 = 0

  for (const { mesh, startWorldMatrix: mat } of meshes) {
    const pos = mesh.geometry?.attributes?.position
    if (!pos) continue
    const stride = pos.count > 8000 ? Math.ceil(pos.count / 8000) : 1
    for (let i = 0; i < pos.count; i += stride) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mat)
      v.x += shift.x; v.y += shift.y; v.z += shift.z
      if (Math.abs(v[axis] - posMm) > SEAM_TOL_MM) continue
      const c1 = v[p1]
      const c2 = v[p2]
      if (c1 < ovMin1 - 0.5 || c1 > ovMax1 + 0.5 || c2 < ovMin2 - 0.5 || c2 > ovMax2 + 0.5) continue
      if (c1 < min1) min1 = c1
      if (c1 > max1) max1 = c1
      if (c2 < min2) min2 = c2
      if (c2 > max2) max2 = c2
      sum1 += c1
      sum2 += c2
      count++
    }
  }

  if (count < 2) return []
  const span1 = max1 - min1
  const span2 = max2 - min2
  if (span1 < 0.1 && span2 < 0.1) return []

  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  a[axis] = posMm
  b[axis] = posMm
  if (span2 >= span1) {
    const mid1 = sum1 / count
    a[p1] = mid1; a[p2] = min2
    b[p1] = mid1; b[p2] = max2
  } else {
    const mid2 = sum2 / count
    a[p1] = min1; a[p2] = mid2
    b[p1] = max1; b[p2] = mid2
  }
  return [a.x, a.y, a.z, b.x, b.y, b.z]
}

function attachRealContactGeometry(
  guide: MagneticSnapGuide,
  movingMeshes: readonly CachedSnapMesh[] | undefined,
  targetMeshes: readonly CachedSnapMesh[] | undefined,
  deltaMm: { x: number; y: number; z: number }
): void {
  const rect = guide.contactRect
  if (!rect) return
  if ((!movingMeshes || movingMeshes.length === 0) && (!targetMeshes || targetMeshes.length === 0)) {
    return
  }

  const zeroShift = { x: 0, y: 0, z: 0 }
  const movPatch =
    movingMeshes && movingMeshes.length > 0
      ? extractCoplanarPatch(
          movingMeshes,
          rect.axis,
          rect.posMm,
          rect.min1,
          rect.max1,
          rect.min2,
          rect.max2,
          deltaMm
        )
      : { tris: [], edges: [], area: 0, tris2d: [] }

  if (guide.kind === "plate") {
    if (movPatch.tris.length > 0) {
      guide.contactTris = movPatch.tris
      guide.contactEdges = movPatch.edges
    }
    return
  }

  const tgtPatch =
    targetMeshes && targetMeshes.length > 0
      ? extractCoplanarPatch(
          targetMeshes,
          rect.axis,
          rect.posMm,
          rect.min1,
          rect.max1,
          rect.min2,
          rect.max2,
          zeroShift
        )
      : { tris: [], edges: [], area: 0, tris2d: [] }

  // Compute the EXACT 2D intersection of the two coplanar face shapes (Sutherland-Hodgman)
  // so overhanging parts (e.g. a pillar overhanging a bar, or a cylinder overlapping a box) are NEVER highlighted!
  if (movPatch.tris2d.length > 0 && tgtPatch.tris2d.length > 0) {
    const intersection = intersectCoplanarTriLists(
      movPatch.tris2d,
      tgtPatch.tris2d,
      rect.axis,
      rect.posMm
    )
    if (intersection.tris.length > 0) {
      guide.contactTris = intersection.tris
      guide.contactEdges = intersection.edges
      return
    }
    guide.contactRect = undefined
    return
  }

  // If only one object has a coplanar face on this plane (e.g. a mesh's AABB grazes a flat top/side
  // without actually having a flush coplanar face touching it), never highlight the other object's whole face.
  if (movPatch.tris2d.length > 0 || tgtPatch.tris2d.length > 0) {
    guide.contactRect = undefined
    return
  }

  // Curved-to-curved contact (e.g. cylinder side wall to cylinder side wall): show only the clean seam line!
  const seam =
    movingMeshes && movingMeshes.length > 0
      ? extractCurvedSeamEdges(
          movingMeshes,
          rect.axis,
          rect.posMm,
          rect.min1,
          rect.max1,
          rect.min2,
          rect.max2,
          deltaMm
        )
      : []
  if (seam.length > 0) {
    guide.contactTris = []
    guide.contactEdges = seam
    // Suppress the fallback rectangle since we found the exact curved seam
    guide.contactRect = undefined
  } else {
    guide.contactRect = undefined
  }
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
      const g = buildGuideForCandidate(winner, finalMin, finalMax)
      if (g.contactRect) {
        const tgt = context.targets.find((t) => t.box === winner.targetBox)
        attachRealContactGeometry(g, context.movingMeshes, tgt?.meshes, deltaMm)
      }
      guides.push(g)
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

      const g: MagneticSnapGuide = {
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
      }
      attachRealContactGeometry(g, context.movingMeshes, target.meshes, deltaMm)
      guides.push(g)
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
      if (g.contactTris && g.contactTris.length > 0) {
        planeTris.push(...g.contactTris)
        if (g.contactEdges && g.contactEdges.length > 0) {
          facePos.push(...g.contactEdges)
        }
      } else if (g.contactEdges && g.contactEdges.length > 0) {
        facePos.push(...g.contactEdges)
      } else if (g.contactRect) {
        this.pushContactRect(planeTris, facePos, g.contactRect)
      }
    }

    if (planeTris.length === 0 && facePos.length === 0) {
      this.group.visible = false
      this.lastSnapKey = ""
      this.pulseStartMs = 0
      return
    }

    const snapKey = guides
      .filter((g) => (g.contactTris && g.contactTris.length > 0) || (g.contactEdges && g.contactEdges.length > 0) || g.contactRect)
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
