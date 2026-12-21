import * as THREE from "three"
import type { OrganicCutPoint, OrganicCutState, SceneObject } from "../types/editor"
import type { LocalCutPiece } from "./cutPlaneOps"
import {
  getManifoldApi,
  splitGeometryIntoParts,
  subtractKeepingVoids,
} from "./geometryOps"
import { tryFastWatertightRepair } from "./meshWatertight"

export interface CutFrame {
  origin: THREE.Vector3
  u: THREE.Vector3
  v: THREE.Vector3
  normal: THREE.Vector3
}

export interface OrganicCutterOptions {
  marginMm: number
  /** 0 = full curved spline through loop points, 100 = flat best-fit plane. */
  flatnessPct: number
  /** Total thickness of the cutting ribbon (mm). */
  kerfMm: number
  /** Vertical deflection of the outer margin skirt along the loop normal (mm). */
  edgeBendMm?: number
  /** Number of resampled points along the smoothed closed curve. */
  curveSamples?: number
  /** Triangle edge-midpoint subdivision passes for smooth interior curvature (0..2). */
  subdivisions?: number
}

export interface OrganicCutBuildResult {
  geometry: THREE.BufferGeometry
  frame: CutFrame
  outerLoop3D: THREE.Vector3[]
  hasSelfIntersection: boolean
}

function toVec3(v: { x: number; y: number; z: number }): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.y, v.z)
}

/**
 * Computes a local orthonormal frame (origin, u, v, normal) for an ordered 3D loop.
 * Uses Newell's method for stable orientation on non-planar closed loops, with a fallback
 * to averaged surface normals / arbitrary perpendicular axis if degenerate.
 */
export function computeBestFitFrame(points: OrganicCutPoint[]): CutFrame {
  const n = points.length
  const origin = new THREE.Vector3()
  if (n === 0) {
    return {
      origin,
      u: new THREE.Vector3(1, 0, 0),
      v: new THREE.Vector3(0, 1, 0),
      normal: new THREE.Vector3(0, 0, 1),
    }
  }

  for (let i = 0; i < n; i++) {
    origin.x += points[i].pos.x
    origin.y += points[i].pos.y
    origin.z += points[i].pos.z
  }
  origin.divideScalar(n)

  const newell = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    const a = points[i].pos
    const b = points[(i + 1) % n].pos
    newell.x += (a.y - b.y) * (a.z + b.z)
    newell.y += (a.z - b.z) * (a.x + b.x)
    newell.z += (a.x - b.x) * (a.y + b.y)
  }

  const normal = new THREE.Vector3()
  if (newell.lengthSq() > 1e-8) {
    normal.copy(newell).normalize()
  } else if (n >= 3) {
    const e1 = toVec3(points[1].pos).sub(toVec3(points[0].pos))
    const e2 = toVec3(points[2].pos).sub(toVec3(points[0].pos))
    normal.crossVectors(e1, e2)
    if (normal.lengthSq() > 1e-8) {
      normal.normalize()
    } else {
      normal.set(0, 0, 1)
    }
  } else {
    normal.set(0, 0, 1)
  }

  const ref = Math.abs(normal.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
  const u = new THREE.Vector3().crossVectors(ref, normal).normalize()
  const v = new THREE.Vector3().crossVectors(normal, u).normalize()
  return { origin, u, v, normal }
}

export function resampleClosedLoop3D(
  points: OrganicCutPoint[],
  samples = 48
): THREE.Vector3[] {
  if (points.length < 3) return points.map((p) => toVec3(p.pos))
  const control = points.map((p) => toVec3(p.pos))
  const curve = new THREE.CatmullRomCurve3(control, true, "centripetal", 0.5)
  const count = Math.max(3, Math.min(128, Math.round(samples)))
  const out: THREE.Vector3[] = []
  for (let i = 0; i < count; i++) {
    out.push(curve.getPoint(i / count))
  }
  return out
}

function signedArea2D(contour: THREE.Vector2[]): number {
  let area = 0
  const n = contour.length
  for (let i = 0; i < n; i++) {
    const a = contour[i]
    const b = contour[(i + 1) % n]
    area += a.x * b.y - b.x * a.y
  }
  return area * 0.5
}

function segmentsIntersect2D(
  a: THREE.Vector2,
  b: THREE.Vector2,
  c: THREE.Vector2,
  d: THREE.Vector2
): boolean {
  const cross = (p: THREE.Vector2, q: THREE.Vector2, r: THREE.Vector2) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x)
  const d1 = cross(a, b, c)
  const d2 = cross(a, b, d)
  const d3 = cross(c, d, a)
  const d4 = cross(c, d, b)
  return (
    ((d1 > 1e-7 && d2 < -1e-7) || (d1 < -1e-7 && d2 > 1e-7)) &&
    ((d3 > 1e-7 && d4 < -1e-7) || (d3 < -1e-7 && d4 > 1e-7))
  )
}

export function hasSelfIntersection2D(contour: THREE.Vector2[]): boolean {
  const n = contour.length
  if (n < 4) return false
  for (let i = 0; i < n; i++) {
    const a = contour[i]
    const b = contour[(i + 1) % n]
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue
      const c = contour[j]
      const d = contour[(j + 1) % n]
      if (segmentsIntersect2D(a, b, c, d)) return true
    }
  }
  return false
}

/**
 * Expands a 2D closed contour outward by `marginMm` using miter-clamped edge normals.
 * Preserves CCW winding in the returned contour.
 */
export function offsetContour2D(
  contour: THREE.Vector2[],
  marginMm: number
): THREE.Vector2[] {
  const n = contour.length
  if (n < 3) return contour.map((p) => p.clone())

  const ccw = signedArea2D(contour) >= 0 ? contour : [...contour].reverse()
  if (Math.abs(marginMm) < 1e-5) return ccw.map((p) => p.clone())

  const edgeNormals: THREE.Vector2[] = []
  for (let i = 0; i < n; i++) {
    const a = ccw[i]
    const b = ccw[(i + 1) % n]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len = Math.hypot(dx, dy)
    if (len < 1e-6) {
      edgeNormals.push(new THREE.Vector2(0, 0))
    } else {
      // Right-hand outward normal for CCW contour
      edgeNormals.push(new THREE.Vector2(dy / len, -dx / len))
    }
  }

  const maxMiter = Math.abs(marginMm) * 2.5
  const out: THREE.Vector2[] = []
  for (let i = 0; i < n; i++) {
    const nPrev = edgeNormals[(i - 1 + n) % n]
    const nCurr = edgeNormals[i]
    const avg = new THREE.Vector2(nPrev.x + nCurr.x, nPrev.y + nCurr.y)
    const avgLen = avg.length()
    if (avgLen < 1e-5) {
      out.push(ccw[i].clone().addScaledVector(nCurr, marginMm))
      continue
    }
    avg.divideScalar(avgLen)
    const denom = Math.max(0.35, avg.dot(nCurr))
    const dist = Math.max(-maxMiter, Math.min(maxMiter, marginMm / denom))
    out.push(ccw[i].clone().addScaledVector(avg, dist))
  }

  if (hasSelfIntersection2D(out)) {
    // Safe fallback for tight concavities: radial expansion around centroid
    const c = new THREE.Vector2()
    for (const p of ccw) c.add(p)
    c.divideScalar(n)
    return ccw.map((p) => {
      const dir = p.clone().sub(c)
      const len = dir.length()
      if (len < 1e-6) return p.clone()
      return p.clone().addScaledVector(dir, marginMm / len)
    })
  }

  return out
}

interface LoopSample2D {
  u: number
  v: number
  h: number
}

function interpolateHeightIDW(
  u: number,
  v: number,
  samples: LoopSample2D[],
  flatness: number,
  epsSq: number
): number {
  if (flatness >= 0.999 || samples.length === 0) return 0
  let num = 0
  let den = 0
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]
    const du = u - s.u
    const dv = v - s.v
    const dSq = du * du + dv * dv
    if (dSq < 1e-8) {
      return s.h * (1 - flatness)
    }
    const w = 1 / (dSq + epsSq)
    num += w * s.h
    den += w
  }
  const h = den > 1e-12 ? num / den : 0
  return h * (1 - flatness)
}

/**
 * Signed volume of a closed triangle mesh (positive when outward normals point out).
 */
export function signedMeshVolume(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute("position")
  if (!pos) return 0
  const idx = geometry.index
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3)
  let vol = 0
  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
    const x0 = pos.getX(i0), y0 = pos.getY(i0), z0 = pos.getZ(i0)
    const x1 = pos.getX(i1), y1 = pos.getY(i1), z1 = pos.getZ(i1)
    const x2 = pos.getX(i2), y2 = pos.getY(i2), z2 = pos.getZ(i2)
    vol +=
      x0 * (y1 * z2 - z1 * y2) -
      y0 * (x1 * z2 - z1 * x2) +
      z0 * (x1 * y2 - y1 * x2)
  }
  return vol / 6
}

function subdivideTriangulatedContour(
  pts: THREE.Vector2[],
  tris: number[][],
  boundaryLoop: number[],
  passes: number
): { pts: THREE.Vector2[]; tris: number[][]; boundaryLoop: number[] } {
  let curPts = pts.map((p) => p.clone())
  let curTris = tris.map((t) => [t[0], t[1], t[2]])
  let curBoundary = [...boundaryLoop]

  for (let pass = 0; pass < passes; pass++) {
    const edgeMid = new Map<string, number>()
    const getMid = (a: number, b: number): number => {
      const key = a < b ? `${a}_${b}` : `${b}_${a}`
      const existing = edgeMid.get(key)
      if (existing !== undefined) return existing
      const pa = curPts[a]
      const pb = curPts[b]
      const idx = curPts.length
      curPts.push(new THREE.Vector2((pa.x + pb.x) * 0.5, (pa.y + pb.y) * 0.5))
      edgeMid.set(key, idx)
      return idx
    }

    const nextTris: number[][] = []
    for (let i = 0; i < curTris.length; i++) {
      const [a, b, c] = curTris[i]
      const ab = getMid(a, b)
      const bc = getMid(b, c)
      const ca = getMid(c, a)
      nextTris.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca])
    }

    const nextBoundary: number[] = []
    for (let i = 0; i < curBoundary.length; i++) {
      const a = curBoundary[i]
      const b = curBoundary[(i + 1) % curBoundary.length]
      nextBoundary.push(a, getMid(a, b))
    }

    curTris = nextTris
    curBoundary = nextBoundary
  }

  return { pts: curPts, tris: curTris, boundaryLoop: curBoundary }
}

function buildOrganicPatchData(
  points: OrganicCutPoint[],
  options: OrganicCutterOptions
): {
  frame: CutFrame
  pts2D: THREE.Vector2[]
  heights: number[]
  tris: number[][]
  boundaryLoop: number[]
  outerLoop3D: THREE.Vector3[]
  hasSelfIntersection: boolean
} | null {
  if (points.length < 3) return null
  const frame = computeBestFitFrame(points)
  const curveSamples = options.curveSamples ?? 40
  const smoothed3D = resampleClosedLoop3D(points, curveSamples)

  const rel = new THREE.Vector3()
  const raw2D: THREE.Vector2[] = []
  const loopSamples: LoopSample2D[] = []
  let maxRadiusSq = 0

  for (let i = 0; i < smoothed3D.length; i++) {
    rel.copy(smoothed3D[i]).sub(frame.origin)
    const u = rel.dot(frame.u)
    const v = rel.dot(frame.v)
    const h = rel.dot(frame.normal)
    raw2D.push(new THREE.Vector2(u, v))
    loopSamples.push({ u, v, h })
    const rSq = u * u + v * v
    if (rSq > maxRadiusSq) maxRadiusSq = rSq
  }

  const hasSelf = hasSelfIntersection2D(raw2D)
  // Ensure CCW winding on the exact inner contour
  const ccwInner = signedArea2D(raw2D) >= 0 ? raw2D : [...raw2D].reverse()
  if (Math.abs(signedArea2D(ccwInner)) < 1e-4) return null

  const rawInnerTris = THREE.ShapeUtils.triangulateShape(ccwInner, [])
  if (rawInnerTris.length === 0) return null

  const marginMm = Math.max(0, options.marginMm)
  const edgeBendMm = options.edgeBendMm ?? 0
  const flatness = Math.max(0, Math.min(1, options.flatnessPct / 100))
  const epsSq = Math.max(0.25, maxRadiusSq * 0.01)

  if (marginMm > 1e-4) {
    // Explicit 2-zone mesh:
    // 1) Inner cap strictly inside the clicked loop (NEVER affected by edgeBendMm)
    // 2) Outer margin collar strip stitched from inner boundary to offset outer boundary
    //    (ONLY the outer ring deflects by edgeBendMm!)
    const outer2D = offsetContour2D(ccwInner, marginMm)
    const ringLen = ccwInner.length

    const innerPts = ccwInner.map((p) => p.clone())
    const outerPts = outer2D.map((p) => p.clone())
    const pts2D: THREE.Vector2[] = [...innerPts, ...outerPts]
    const heights: number[] = []

    // Inner loop heights strictly follow the clicked curve points
    for (let i = 0; i < ringLen; i++) {
      heights.push(
        interpolateHeightIDW(innerPts[i].x, innerPts[i].y, loopSamples, flatness, epsSq)
      )
    }
    // Outer margin ring heights match corresponding boundary point + edgeBendMm
    for (let i = 0; i < ringLen; i++) {
      heights.push(heights[i] + edgeBendMm)
    }

    const tris: number[][] = rawInnerTris.map((t) => [t[0], t[1], t[2]])
    // Stitch outer collar quad strip (CCW winding matching top cap normal)
    for (let i = 0; i < ringLen; i++) {
      const next = (i + 1) % ringLen
      const i0 = i
      const i1 = next
      const o0 = ringLen + i
      const o1 = ringLen + next
      tris.push([i0, o0, o1], [i0, o1, i1])
    }

    const boundaryLoop: number[] = []
    for (let i = 0; i < ringLen; i++) boundaryLoop.push(ringLen + i)

    const outerLoop3D = boundaryLoop.map((idx) => {
      const p = pts2D[idx]
      const h = heights[idx]
      return frame.origin
        .clone()
        .addScaledVector(frame.u, p.x)
        .addScaledVector(frame.v, p.y)
        .addScaledVector(frame.normal, h)
    })

    return {
      frame,
      pts2D,
      heights,
      tris,
      boundaryLoop,
      outerLoop3D,
      hasSelfIntersection: hasSelf,
    }
  }

  // Zero-margin fallback: subdivide interior cleanly for smooth curvature
  const initBoundary = ccwInner.map((_, idx) => idx)
  const subPasses = Math.max(0, Math.min(2, options.subdivisions ?? 1))
  const { pts: pts2D, tris, boundaryLoop } = subdivideTriangulatedContour(
    ccwInner,
    rawInnerTris,
    initBoundary,
    subPasses
  )

  const heights = pts2D.map((p) =>
    interpolateHeightIDW(p.x, p.y, loopSamples, flatness, epsSq)
  )

  const outerLoop3D = boundaryLoop.map((idx) => {
    const p = pts2D[idx]
    const h = heights[idx]
    return frame.origin
      .clone()
      .addScaledVector(frame.u, p.x)
      .addScaledVector(frame.v, p.y)
      .addScaledVector(frame.normal, h)
  })

  return {
    frame,
    pts2D,
    heights,
    tris,
    boundaryLoop,
    outerLoop3D,
    hasSelfIntersection: hasSelf,
  }
}

/**
 * Builds a single-sided translucent preview surface for the viewport.
 */
export function buildOrganicPreviewPatchGeometry(
  points: OrganicCutPoint[],
  options: OrganicCutterOptions
): OrganicCutBuildResult | null {
  const data = buildOrganicPatchData(points, options)
  if (!data) return null
  const { frame, pts2D, heights, tris, outerLoop3D, hasSelfIntersection } = data

  const positions = new Float32Array(pts2D.length * 3)
  const tmp = new THREE.Vector3()
  for (let i = 0; i < pts2D.length; i++) {
    tmp
      .copy(frame.origin)
      .addScaledVector(frame.u, pts2D[i].x)
      .addScaledVector(frame.v, pts2D[i].y)
      .addScaledVector(frame.normal, heights[i])
    positions[i * 3] = tmp.x
    positions[i * 3 + 1] = tmp.y
    positions[i * 3 + 2] = tmp.z
  }

  const indices = new Uint32Array(tris.length * 3)
  for (let i = 0; i < tris.length; i++) {
    indices[i * 3] = tris[i][0]
    indices[i * 3 + 1] = tris[i][1]
    indices[i * 3 + 2] = tris[i][2]
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()

  return { geometry, frame, outerLoop3D, hasSelfIntersection }
}

/**
 * Builds a watertight closed thin ribbon cutter in the object's local coordinate space.
 * Verified to have positive signed volume (outward normals) for Manifold CSG.
 */
export function buildOrganicCutterGeometry(
  points: OrganicCutPoint[],
  options: OrganicCutterOptions
): OrganicCutBuildResult | null {
  const data = buildOrganicPatchData(points, options)
  if (!data) return null
  const { frame, pts2D, heights, tris, boundaryLoop, outerLoop3D, hasSelfIntersection } = data

  const halfKerf = Math.max(0.005, options.kerfMm * 0.5)
  const vCount = pts2D.length
  const positions = new Float32Array(vCount * 2 * 3)
  const tmp = new THREE.Vector3()

  for (let i = 0; i < vCount; i++) {
    // Top sheet (+halfKerf * normal)
    tmp
      .copy(frame.origin)
      .addScaledVector(frame.u, pts2D[i].x)
      .addScaledVector(frame.v, pts2D[i].y)
      .addScaledVector(frame.normal, heights[i] + halfKerf)
    positions[i * 3] = tmp.x
    positions[i * 3 + 1] = tmp.y
    positions[i * 3 + 2] = tmp.z

    // Bottom sheet (-halfKerf * normal)
    tmp.addScaledVector(frame.normal, -2 * halfKerf)
    const bOff = (vCount + i) * 3
    positions[bOff] = tmp.x
    positions[bOff + 1] = tmp.y
    positions[bOff + 2] = tmp.z
  }

  const totalTris = tris.length * 2 + boundaryLoop.length * 2
  const indices = new Uint32Array(totalTris * 3)
  let ptr = 0

  // Top cap (CCW looking from +normal)
  for (let i = 0; i < tris.length; i++) {
    const [a, b, c] = tris[i]
    indices[ptr++] = a
    indices[ptr++] = b
    indices[ptr++] = c
  }

  // Bottom cap (reversed winding looking from -normal)
  for (let i = 0; i < tris.length; i++) {
    const [a, b, c] = tris[i]
    indices[ptr++] = vCount + a
    indices[ptr++] = vCount + c
    indices[ptr++] = vCount + b
  }

  // Outer boundary skirt quads stitching top & bottom sheets
  const bLen = boundaryLoop.length
  for (let i = 0; i < bLen; i++) {
    const a = boundaryLoop[i]
    const b = boundaryLoop[(i + 1) % bLen]
    const aBot = vCount + a
    const bBot = vCount + b
    indices[ptr++] = a
    indices[ptr++] = aBot
    indices[ptr++] = b
    indices[ptr++] = b
    indices[ptr++] = aBot
    indices[ptr++] = bBot
  }

  const indexed = new THREE.BufferGeometry()
  indexed.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  indexed.setIndex(new THREE.BufferAttribute(indices, 1))

  // Guarantee outward winding for Manifold
  if (signedMeshVolume(indexed) < 0) {
    const idxArr = indexed.index!.array as Uint32Array
    for (let i = 0; i < idxArr.length; i += 3) {
      const swap = idxArr[i + 1]
      idxArr[i + 1] = idxArr[i + 2]
      idxArr[i + 2] = swap
    }
  }

  indexed.computeVertexNormals()
  indexed.computeBoundingBox()
  indexed.computeBoundingSphere()

  return { geometry: indexed, frame, outerLoop3D, hasSelfIntersection }
}

function geometryBboxVolume(geom: THREE.BufferGeometry): number {
  geom.computeBoundingBox()
  const bb = geom.boundingBox
  if (!bb || bb.isEmpty()) return 0
  const s = new THREE.Vector3()
  bb.getSize(s)
  return s.x * s.y * s.z
}

function toLocalCutPieces(
  subtracted: THREE.BufferGeometry,
  sourcePartCount: number,
  mode: "both" | "deleteSmallest" | "deleteLargest"
): { pieces: LocalCutPiece[] } | { status: "not_split" } {
  const parts = splitGeometryIntoParts(subtracted)
  if (parts.length < 2 || parts.length <= sourcePartCount) {
    for (const p of parts) p.dispose()
    return { status: "not_split" }
  }

  // Order largest first so "(A)" / body is consistently first
  const ranked = parts
    .map((geometry) => ({ geometry, vol: geometryBboxVolume(geometry) }))
    .sort((a, b) => b.vol - a.vol)

  const keep =
    mode === "deleteSmallest" && ranked.length > 1
      ? ranked.slice(0, ranked.length - 1)
      : mode === "deleteLargest" && ranked.length > 1
        ? ranked.slice(1)
        : ranked

  if (mode === "deleteSmallest" && ranked.length > 1) {
    ranked[ranked.length - 1].geometry.dispose()
  } else if (mode === "deleteLargest" && ranked.length > 1) {
    ranked[0].geometry.dispose()
  }

  const pieces: LocalCutPiece[] = []
  for (let i = 0; i < keep.length; i++) {
    let geom = keep[i].geometry
    const repaired = tryFastWatertightRepair(geom, { manifoldApi: getManifoldApi() })
    if (repaired.repaired && repaired.geometry !== geom) {
      geom.dispose()
      geom = repaired.geometry
    }
    geom.computeBoundingBox()
    const bb = geom.boundingBox
    if (!bb || bb.isEmpty()) {
      geom.dispose()
      continue
    }
    const cx = (bb.min.x + bb.max.x) / 2
    const cy = (bb.min.y + bb.max.y) / 2
    const minZ = bb.min.z
    geom.translate(-cx, -cy, -minZ)
    geom.computeVertexNormals()
    geom.computeBoundingBox()
    geom.computeBoundingSphere()

    const suffix =
      keep.length === 1
        ? ""
        : `(${String.fromCharCode(65 + (i % 26))})`
    pieces.push({
      geometry: geom,
      localOffsetMm: new THREE.Vector3(cx, cy, minZ),
      suffix,
    })
  }

  return pieces.length > 0 ? { pieces } : { status: "not_split" }
}

/**
 * Synchronous helper (used by unit tests) to split a single geometry by an organic curve loop.
 */
export function splitGeometryByOrganicCurve(
  sourceGeometry: THREE.BufferGeometry,
  state: OrganicCutState,
  mode: "both" | "deleteSmallest" | "deleteLargest" = "both"
): { pieces: LocalCutPiece[] } | { status: "not_split" | "invalid" } {
  const built = buildOrganicCutterGeometry(state.points, {
    marginMm: state.marginMm,
    flatnessPct: state.flatnessPct,
    kerfMm: state.kerfMm,
    edgeBendMm: state.edgeBendMm ?? 0,
  })
  if (!built) return { status: "invalid" }

  const beforeParts = Math.max(1, splitGeometryIntoParts(sourceGeometry).length)
  let subtracted: THREE.BufferGeometry
  try {
    subtracted = subtractKeepingVoids(sourceGeometry, [{ geometry: built.geometry }])
  } catch {
    built.geometry.dispose()
    return { status: "not_split" }
  } finally {
    built.geometry.dispose()
  }

  const out = toLocalCutPieces(subtracted, beforeParts, mode)
  subtracted.dispose()
  return out
}

/**
 * Async worker-backed organic curve split for a SceneObject.
 * Returns LocalCutPiece[] compatible with `applyCutPiecesToInstances()`.
 */
export async function splitObjectByOrganicCurveAsync(
  obj: SceneObject,
  state: OrganicCutState,
  subtractFn: (
    solid: THREE.BufferGeometry,
    hole: THREE.BufferGeometry
  ) => Promise<THREE.BufferGeometry>,
  mode: "both" | "deleteSmallest" | "deleteLargest" = "both"
): Promise<{ pieces: LocalCutPiece[] } | { status: "not_split" | "invalid" }> {
  if (obj.isAssembly || !obj.geometry || !state.closed || state.points.length < 3) {
    return { status: "invalid" }
  }

  const built = buildOrganicCutterGeometry(state.points, {
    marginMm: state.marginMm,
    flatnessPct: state.flatnessPct,
    kerfMm: state.kerfMm,
    edgeBendMm: state.edgeBendMm ?? 0,
  })
  if (!built) return { status: "invalid" }

  const beforeParts = Math.max(1, obj.partCount || 1)
  let subtracted: THREE.BufferGeometry
  try {
    subtracted = await subtractFn(obj.geometry, built.geometry)
  } finally {
    built.geometry.dispose()
  }

  const out = toLocalCutPieces(subtracted, beforeParts, mode)
  subtracted.dispose()
  return out
}
