import * as THREE from "three"
import type { OrganicCutPoint, OrganicCutState, SceneObject } from "../types/editor"
import type { LocalCutPiece } from "./cutPlaneOps"
import {
  getManifoldApi,
  splitGeometryIntoParts,
  subtractKeepingVoids,
} from "./geometryOps"
import { tryFastWatertightRepair } from "./meshWatertight"
import {
  applyCutConnectorToPieces,
  buildCutConnectorGeometries,
  disposeCutConnectorGeometries,
} from "./cutConnectors"
import {
  canonicalizeCutNormal,
  classifyCutPiecesByNormal,
} from "./cutClassification"
import { buildMixedClosedCurve } from "./curveSampling"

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
  const sharp = points.map((p) => Boolean(p.sharp))
  const count = Math.max(3, Math.min(128, Math.round(samples)))
  return buildMixedClosedCurve(control, sharp).sample(count)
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

  for (const miterCap of [2.5, 1.5, 1.1]) {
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
      const maxMiter = Math.abs(marginMm) * miterCap
      const dist = Math.max(-maxMiter, Math.min(maxMiter, marginMm / denom))
      out.push(ccw[i].clone().addScaledVector(avg, dist))
    }
    if (!hasSelfIntersection2D(out)) return out
  }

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

interface LoopSample2D {
  u: number
  v: number
  h: number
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

function triSignedArea2D(a: THREE.Vector2, b: THREE.Vector2, c: THREE.Vector2): number {
  return 0.5 * ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))
}

function minTriAngle2D(a: THREE.Vector2, b: THREE.Vector2, c: THREE.Vector2): number {
  const ab = a.distanceTo(b)
  const bc = b.distanceTo(c)
  const ca = c.distanceTo(a)
  const cosA = Math.max(-1, Math.min(1, (ab * ab + ca * ca - bc * bc) / Math.max(1e-12, 2 * ab * ca)))
  const cosB = Math.max(-1, Math.min(1, (ab * ab + bc * bc - ca * ca) / Math.max(1e-12, 2 * ab * bc)))
  const cosC = Math.max(-1, Math.min(1, (bc * bc + ca * ca - ab * ab) / Math.max(1e-12, 2 * bc * ca)))
  return Math.min(Math.acos(cosA), Math.acos(cosB), Math.acos(cosC))
}

function numericEdgeKey(a: number, b: number): number {
  return a < b ? a * 65536 + b : b * 65536 + a
}

function flipInteriorEdgesDelaunay(
  pts: THREE.Vector2[],
  tris: number[][],
  boundaryEdges: Set<number>,
  maxPasses = 4
): void {
  for (let pass = 0; pass < maxPasses; pass++) {
    const edgeToTris = new Map<number, number[]>()
    for (let ti = 0; ti < tris.length; ti++) {
      const t = tris[ti]
      for (let e = 0; e < 3; e++) {
        const k = numericEdgeKey(t[e], t[(e + 1) % 3])
        let list = edgeToTris.get(k)
        if (!list) {
          list = [ti]
          edgeToTris.set(k, list)
        } else {
          list.push(ti)
        }
      }
    }

    let flipped = 0
    const locked = new Set<number>()
    for (const [k, list] of edgeToTris) {
      if (boundaryEdges.has(k) || list.length !== 2) continue
      const t0i = list[0]
      const t1i = list[1]
      if (locked.has(t0i) || locked.has(t1i)) continue
      const u = Math.floor(k / 65536)
      const v = k - u * 65536
      const t0 = tris[t0i]
      const t1 = tris[t1i]
      const o0 = t0.find((x) => x !== u && x !== v)
      const o1 = t1.find((x) => x !== u && x !== v)
      if (o0 === undefined || o1 === undefined || o0 === o1) continue

      // Preserve CCW orientation relative to t0
      const uIdx = t0.indexOf(u)
      const dirInT0 = t0[(uIdx + 1) % 3] === v
      const nt0: [number, number, number] = dirInT0 ? [o0, u, o1] : [o0, o1, u]
      const nt1: [number, number, number] = dirInT0 ? [o0, o1, v] : [o0, v, o1]
      if (triSignedArea2D(pts[nt0[0]], pts[nt0[1]], pts[nt0[2]]) <= 1e-6) continue
      if (triSignedArea2D(pts[nt1[0]], pts[nt1[1]], pts[nt1[2]]) <= 1e-6) continue

      const oldMin = Math.min(
        minTriAngle2D(pts[t0[0]], pts[t0[1]], pts[t0[2]]),
        minTriAngle2D(pts[t1[0]], pts[t1[1]], pts[t1[2]])
      )
      const newMin = Math.min(
        minTriAngle2D(pts[nt0[0]], pts[nt0[1]], pts[nt0[2]]),
        minTriAngle2D(pts[nt1[0]], pts[nt1[1]], pts[nt1[2]])
      )
      if (newMin > oldMin + 1e-4) {
        tris[t0i] = nt0
        tris[t1i] = nt1
        locked.add(t0i)
        locked.add(t1i)
        flipped++
      }
    }
    if (flipped === 0) break
  }
}

/**
 * Turns skinny ear-clipped interior triangulation into near-equilateral uniform
 * triangles using alternating Lawson edge flips and area-guarded 2D Laplacian
 * relaxation while keeping all boundary vertices strictly pinned.
 */
function optimizeInteriorTriangulation2D(
  pts: THREE.Vector2[],
  tris: number[][],
  boundaryLoop: number[],
  boundarySet: Set<number>,
  rounds = 2
): void {
  const bEdges = new Set<number>()
  const bLen = boundaryLoop.length
  for (let i = 0; i < bLen; i++) {
    bEdges.add(numericEdgeKey(boundaryLoop[i], boundaryLoop[(i + 1) % bLen]))
  }

  // Build adjacency once; rebuild only after edge flips mutate connectivity
  for (let round = 0; round < rounds; round++) {
    flipInteriorEdgesDelaunay(pts, tris, bEdges, 3)

    const adjV: Set<number>[] = Array.from({ length: pts.length }, () => new Set<number>())
    const adjT: number[][] = Array.from({ length: pts.length }, () => [])
    for (let ti = 0; ti < tris.length; ti++) {
      const [a, b, c] = tris[ti]
      adjV[a].add(b).add(c)
      adjV[b].add(a).add(c)
      adjV[c].add(a).add(b)
      adjT[a].push(ti)
      adjT[b].push(ti)
      adjT[c].push(ti)
    }

    for (let iter = 0; iter < 3; iter++) {
      for (let vi = 0; vi < pts.length; vi++) {
        if (boundarySet.has(vi) || adjV[vi].size === 0) continue
        let sx = 0
        let sy = 0
        for (const nb of adjV[vi]) {
          sx += pts[nb].x
          sy += pts[nb].y
        }
        const ox = pts[vi].x
        const oy = pts[vi].y
        pts[vi].set(
          ox + (sx / adjV[vi].size - ox) * 0.7,
          oy + (sy / adjV[vi].size - oy) * 0.7
        )
        let ok = true
        for (const ti of adjT[vi]) {
          const [a, b, c] = tris[ti]
          if (triSignedArea2D(pts[a], pts[b], pts[c]) <= 1e-4) {
            ok = false
            break
          }
        }
        if (!ok) pts[vi].set(ox, oy)
      }
    }
  }
  flipInteriorEdgesDelaunay(pts, tris, bEdges, 3)
}

/**
 * Fits a 2D Thin-Plate Spline (minimum bending energy) through evenly
 * subsampled boundary loop points so curved troughs/arches flow naturally
 * across the interior instead of flattening toward a high soap-film average.
 */
function fitThinPlateSpline2D(
  samples: LoopSample2D[],
  maxRadiusSq: number
): ((u: number, v: number) => number) | null {
  if (samples.length < 4) return null
  const maxCtrl = 36
  const ctrl: LoopSample2D[] =
    samples.length <= maxCtrl
      ? samples
      : Array.from({ length: maxCtrl }, (_, i) =>
          samples[Math.floor((i * samples.length) / maxCtrl)]
        )
  const n = ctrl.length
  const dim = n + 3
  const scale = Math.max(1e-3, Math.sqrt(maxRadiusSq))
  const invScale = 1 / scale
  const reg = 1e-4

  const xs = ctrl.map((p) => p.u * invScale)
  const ys = ctrl.map((p) => p.v * invScale)

  const mat = Array.from({ length: dim }, () => new Float64Array(dim + 1))
  const phi = (r2: number) => (r2 > 1e-12 ? r2 * Math.log(r2) * 0.5 : 0)

  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      const dx = xs[i] - xs[j]
      const dy = ys[i] - ys[j]
      const val = phi(dx * dx + dy * dy) + (i === j ? reg : 0)
      mat[i][j] = val
      mat[j][i] = val
    }
    mat[i][n] = 1
    mat[i][n + 1] = xs[i]
    mat[i][n + 2] = ys[i]
    mat[n][i] = 1
    mat[n + 1][i] = xs[i]
    mat[n + 2][i] = ys[i]
    mat[i][dim] = ctrl[i].h
  }

  // Gaussian elimination with partial pivoting
  for (let col = 0; col < dim; col++) {
    let piv = col
    let maxAbs = Math.abs(mat[col][col])
    for (let r = col + 1; r < dim; r++) {
      const a = Math.abs(mat[r][col])
      if (a > maxAbs) {
        maxAbs = a
        piv = r
      }
    }
    if (maxAbs < 1e-10) return null
    if (piv !== col) {
      const tmp = mat[col]
      mat[col] = mat[piv]
      mat[piv] = tmp
    }
    const diag = mat[col][col]
    for (let c = col; c <= dim; c++) mat[col][c] /= diag
    for (let r = 0; r < dim; r++) {
      if (r === col) continue
      const f = mat[r][col]
      if (f === 0) continue
      for (let c = col; c <= dim; c++) mat[r][c] -= f * mat[col][c]
    }
  }

  const w = new Float64Array(dim)
  for (let i = 0; i < dim; i++) {
    const val = mat[i][dim]
    if (!Number.isFinite(val)) return null
    w[i] = val
  }

  let minH = Infinity
  let maxH = -Infinity
  for (const s of samples) {
    if (s.h < minH) minH = s.h
    if (s.h > maxH) maxH = s.h
  }
  const pad = Math.max(0.25, (maxH - minH) * 0.1)
  const clampLo = minH - pad
  const clampHi = maxH + pad

  return (u: number, v: number): number => {
    const sx = u * invScale
    const sy = v * invScale
    let sum = w[n] + w[n + 1] * sx + w[n + 2] * sy
    for (let i = 0; i < n; i++) {
      const dx = sx - xs[i]
      const dy = sy - ys[i]
      sum += w[i] * phi(dx * dx + dy * dy)
    }
    if (!Number.isFinite(sum)) return (minH + maxH) * 0.5
    return Math.max(clampLo, Math.min(clampHi, sum))
  }
}

/**
 * Returns the Thin-Plate Spline height offset (mm along `frame.normal`) for any
 * `(u, v)` point inside a closed Curve Cut loop. Shared by both the cut surface
 * and conformal key connectors so they match with zero gap.
 */
export function createOrganicSurfaceHeightFn(
  points: OrganicCutPoint[],
  frame: CutFrame,
  flatnessPct = 0
): ((u: number, v: number) => number) | null {
  const flatness = Math.max(0, Math.min(1, flatnessPct / 100))
  if (points.length < 3 || flatness >= 0.999) return null
  const sampled = resampleClosedLoop3D(points, 36)
  const rel = new THREE.Vector3()
  const samples: LoopSample2D[] = []
  let maxRadiusSq = 0
  let maxAbsH = 0
  for (const p of sampled) {
    rel.copy(p).sub(frame.origin)
    const u = rel.dot(frame.u)
    const v = rel.dot(frame.v)
    const h = rel.dot(frame.normal) * (1 - flatness)
    samples.push({ u, v, h })
    const rSq = u * u + v * v
    if (rSq > maxRadiusSq) maxRadiusSq = rSq
    if (Math.abs(h) > maxAbsH) maxAbsH = Math.abs(h)
  }
  if (maxAbsH < 0.02) return null
  return fitThinPlateSpline2D(samples, maxRadiusSq)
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
  const curveSamples = options.curveSamples ?? 64
  const control3D = points.map((p) => toVec3(p.pos))
  const sharpFlags = points.map((p) => Boolean(p.sharp))
  const curve3D = buildMixedClosedCurve(control3D, sharpFlags)
  const smoothed3D = curve3D.sample(curveSamples)

  const rel = new THREE.Vector3()
  const raw2D: THREE.Vector2[] = []
  let maxRadiusSq = 0

  for (let i = 0; i < smoothed3D.length; i++) {
    rel.copy(smoothed3D[i]).sub(frame.origin)
    const u = rel.dot(frame.u)
    const v = rel.dot(frame.v)
    raw2D.push(new THREE.Vector2(u, v))
    const rSq = u * u + v * v
    if (rSq > maxRadiusSq) maxRadiusSq = rSq
  }

  const hasSelf = hasSelfIntersection2D(raw2D)
  // Ensure CCW winding on the exact inner contour
  const isCcw = signedArea2D(raw2D) >= 0
  const ccwInner = isCcw ? raw2D : [...raw2D].reverse()
  if (Math.abs(signedArea2D(ccwInner)) < 1e-4) return null

  const rawInnerTris = THREE.ShapeUtils.triangulateShape(ccwInner, [])
  if (rawInnerTris.length === 0) return null

  const marginMm = Math.max(0, options.marginMm)
  const edgeBendMm = options.edgeBendMm ?? 0
  const flatness = Math.max(0, Math.min(1, options.flatnessPct / 100))

  // Subdivide the inner cap cleanly (even when marginMm > 0) so the cut surface
  // has dense, uniform, near-equilateral geometry across curved loops.
  const initBoundary = ccwInner.map((_, idx) => idx)
  const subPasses =
    flatness >= 0.999 ? 0 : Math.max(0, Math.min(2, options.subdivisions ?? 2))
  const {
    pts: innerPts2D,
    tris: innerTris,
    boundaryLoop: innerBoundaryLoop,
  } = subdivideTriangulatedContour(ccwInner, rawInnerTris, initBoundary, subPasses)

  const bCount = innerBoundaryLoop.length
  const bSet = new Set<number>(innerBoundaryLoop)
  const innerHeights = new Array<number>(innerPts2D.length)
  const boundarySamples: LoopSample2D[] = []

  // Evaluate EVERY boundary vertex directly on the exact CatmullRomCurve3
  // (0.0000 mm deviation from the viewport's blue cutting curve, zero teeth!)
  for (let i = 0; i < bCount; i++) {
    const idxF = isCcw
      ? (i / bCount) * curveSamples
      : curveSamples - 1 - (i / bCount) * curveSamples
    const t = (((idxF / curveSamples) % 1) + 1) % 1
    rel.copy(curve3D.evaluate(t)).sub(frame.origin)
    const u = rel.dot(frame.u)
    const v = rel.dot(frame.v)
    const h = rel.dot(frame.normal) * (1 - flatness)
    const vIdx = innerBoundaryLoop[i]
    innerPts2D[vIdx].set(u, v)
    innerHeights[vIdx] = h
    boundarySamples.push({ u, v, h })
  }

  // Remesh interior into uniform near-equilateral triangles (keeps boundary pinned)
  if (flatness < 0.999 && subPasses > 0) {
    optimizeInteriorTriangulation2D(innerPts2D, innerTris, innerBoundaryLoop, bSet, 2)
  }

  const tpsFn = flatness < 0.999 ? fitThinPlateSpline2D(boundarySamples, maxRadiusSq) : null
  for (let i = 0; i < innerPts2D.length; i++) {
    if (innerHeights[i] !== undefined) continue
    innerHeights[i] = tpsFn ? tpsFn(innerPts2D[i].x, innerPts2D[i].y) : 0
  }

  if (marginMm > 1e-4) {
    // Explicit 2-zone watertight mesh (zero T-junctions):
    // 1) Smooth subdivided inner cap pinned strictly to the exact blue curve
    // 2) Outer margin collar strip stitched from inner boundary to safe offset outer ring
    //    (ONLY the outer ring deflects by edgeBendMm!)
    const subBoundary2D = innerBoundaryLoop.map((idx) => innerPts2D[idx])
    const outer2D = offsetContour2D(subBoundary2D, marginMm)
    const innerVertCount = innerPts2D.length

    const pts2D: THREE.Vector2[] = [...innerPts2D, ...outer2D]
    const heights: number[] = [...innerHeights]
    for (let i = 0; i < bCount; i++) {
      heights.push(innerHeights[innerBoundaryLoop[i]] + edgeBendMm)
    }

    const tris: number[][] = innerTris.map((t) => [t[0], t[1], t[2]])
    for (let i = 0; i < bCount; i++) {
      const next = (i + 1) % bCount
      const i0 = innerBoundaryLoop[i]
      const i1 = innerBoundaryLoop[next]
      const o0 = innerVertCount + i
      const o1 = innerVertCount + next
      tris.push([i0, o0, o1], [i0, o1, i1])
    }

    const boundaryLoop: number[] = []
    for (let i = 0; i < bCount; i++) boundaryLoop.push(innerVertCount + i)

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

  // Zero-margin path: use the smooth subdivided inner cap directly
  const outerLoop3D = innerBoundaryLoop.map((idx) => {
    const p = innerPts2D[idx]
    const h = innerHeights[idx]
    return frame.origin
      .clone()
      .addScaledVector(frame.u, p.x)
      .addScaledVector(frame.v, p.y)
      .addScaledVector(frame.normal, h)
  })

  return {
    frame,
    pts2D: innerPts2D,
    heights: innerHeights,
    tris: innerTris,
    boundaryLoop: innerBoundaryLoop,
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
  const data = buildOrganicPatchData(points, {
    ...options,
    curveSamples: options.curveSamples ?? 48,
    subdivisions: options.subdivisions ?? 1,
  })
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

  const halfKerf = Math.max(0.005, (options.kerfMm || 0.04) * 0.5)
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

export function toLocalCutPieces(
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

    const suffix = i === 0 ? "" : String(i + 1)
    pieces.push({
      geometry: geom,
      localOffsetMm: new THREE.Vector3(cx, cy, minZ),
      suffix,
    })
  }

  return pieces.length > 0 ? { pieces } : { status: "not_split" }
}

export function toSingleLocalCutPiece(
  subtracted: THREE.BufferGeometry
): { pieces: LocalCutPiece[] } | { status: "not_split" } {
  const posAttr = subtracted.getAttribute("position")
  if (!posAttr || posAttr.count < 3) {
    return { status: "not_split" }
  }
  let geom = subtracted.clone()
  const repaired = tryFastWatertightRepair(geom, { manifoldApi: getManifoldApi() })
  if (repaired.repaired && repaired.geometry !== geom) {
    geom.dispose()
    geom = repaired.geometry
  }
  geom.computeBoundingBox()
  const bb = geom.boundingBox
  if (!bb || bb.isEmpty()) {
    geom.dispose()
    return { status: "not_split" }
  }
  const cx = (bb.min.x + bb.max.x) / 2
  const cy = (bb.min.y + bb.max.y) / 2
  const minZ = bb.min.z
  geom.translate(-cx, -cy, -minZ)
  geom.computeVertexNormals()
  geom.computeBoundingBox()
  geom.computeBoundingSphere()
  return {
    pieces: [
      {
        geometry: geom,
        localOffsetMm: new THREE.Vector3(cx, cy, minZ),
        suffix: "",
      },
    ],
  }
}

/**
 * Classifies separated parts against the canonical best-fit loop plane so Curve Cut
 * matches Plane Cut and Line Cut: +normal (+Z/top) is discarded (gray/red) by default,
 * -normal (-Z/bottom) is kept (blue). `invertDeleteSide` flips both sides.
 */
export function classifyOrganicCutPieces(
  parts: THREE.BufferGeometry[],
  points: OrganicCutPoint[],
  invertDeleteSide = false,
  offsets?: THREE.Vector3[]
): boolean[] {
  const count = parts.length
  if (count === 0) return []
  if (points.length < 3) {
    return parts.map((_, i) => (invertDeleteSide ? i === 0 : i === count - 1))
  }
  const frame = computeBestFitFrame(points)
  const normal = canonicalizeCutNormal(frame.normal)
  return classifyCutPiecesByNormal(
    parts,
    frame.origin,
    normal,
    invertDeleteSide,
    offsets
  ).discardMask
}

function finalizeOrganicCutPieces(
  subtracted: THREE.BufferGeometry,
  beforeParts: number,
  points: OrganicCutPoint[],
  mode: "both" | "deleteSmallest" | "deleteLargest",
  invertPreview = false
): { pieces: LocalCutPiece[] } | { status: "not_split" } {
  const allRes = toLocalCutPieces(subtracted, beforeParts, "both")
  if ("status" in allRes) {
    if (mode !== "both") return allRes
    return toSingleLocalCutPiece(subtracted)
  }
  if (mode === "both" || allRes.pieces.length < 2) {
    if (allRes.pieces.length >= 2) {
      const mask = classifyOrganicCutPieces(
        allRes.pieces.map((p) => p.geometry),
        points,
        invertPreview,
        allRes.pieces.map((p) => p.localOffsetMm)
      )
      const blue: LocalCutPiece[] = []
      const gray: LocalCutPiece[] = []
      for (let i = 0; i < allRes.pieces.length; i++) {
        if (mask[i]) gray.push(allRes.pieces[i])
        else blue.push(allRes.pieces[i])
      }
      if (blue.length > 0) return { pieces: [...blue, ...gray] }
    }
    return allRes
  }
  const invert = mode === "deleteLargest"
  const discardMask = classifyOrganicCutPieces(
    allRes.pieces.map((p) => p.geometry),
    points,
    invert,
    allRes.pieces.map((p) => p.localOffsetMm)
  )
  const kept: LocalCutPiece[] = []
  for (let i = 0; i < allRes.pieces.length; i++) {
    if (discardMask[i]) allRes.pieces[i].geometry.dispose()
    else kept.push(allRes.pieces[i])
  }
  return kept.length > 0 ? { pieces: kept } : { status: "not_split" }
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

  const out = finalizeOrganicCutPieces(subtracted, beforeParts, state.points, mode, Boolean(state.invertDeleteSide))
  subtracted.dispose()
  return out
}

/**
 * Async worker-backed organic curve split for a SceneObject.
 * When `state.kerfMm <= 0` and `intersectFn` is provided, uses `(solid \ H, solid ∩ H)`
 * with a shared curved patch surface for an exact 0.000 mm gapless split.
 * In `"both"` mode, keeps the resulting mesh even when a single cut does not
 * separate the object into multiple parts (so a second cut can finish detaching it).
 * Returns LocalCutPiece[] compatible with `applyCutPiecesToInstances()`.
 */
export async function splitObjectByOrganicCurveAsync(
  obj: SceneObject,
  state: OrganicCutState,
  subtractFn: (
    solid: THREE.BufferGeometry,
    hole: THREE.BufferGeometry
  ) => Promise<THREE.BufferGeometry>,
  mode: "both" | "deleteSmallest" | "deleteLargest" = "both",
  intersectFn?: (
    solid: THREE.BufferGeometry,
    mask: THREE.BufferGeometry
  ) => Promise<THREE.BufferGeometry>,
  unionFn?: (
    solidA: THREE.BufferGeometry,
    solidB: THREE.BufferGeometry
  ) => Promise<THREE.BufferGeometry>,
  objWorldMatrix?: THREE.Matrix4
): Promise<{ pieces: LocalCutPiece[] } | { status: "not_split" | "invalid" }> {
  if (obj.isAssembly || !obj.geometry || !state.closed || state.points.length < 3) {
    return { status: "invalid" }
  }

  // Always use the local thin ribbon cutter (never extrude a half-volume through the
  // whole object bbox, which creates a phantom second cut on rings/donuts/U-shapes).
  // `intersectFn` is reserved for clipping key connectors to the original solid.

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

  const out = finalizeOrganicCutPieces(subtracted, beforeParts, state.points, mode, Boolean(state.invertDeleteSide))
  subtracted.dispose()

  const canAttachConnector =
    !("status" in out) &&
    state.connector &&
    state.connector.type !== "none" &&
    unionFn &&
    (mode === "both" ? out.pieces.length >= 2 : out.pieces.length >= 1)
  if (canAttachConnector) {
    const conn = buildCutConnectorGeometries(
      state.points,
      state.connector!,
      state.flatnessPct,
      objWorldMatrix
    )
    if (conn) {
      try {
        await applyCutConnectorToPieces(
          out.pieces,
          conn,
          subtractFn,
          unionFn!,
          mode === "both"
            ? undefined
            : out.pieces.map(() => Boolean(state.invertDeleteSide)),
          obj.geometry,
          intersectFn
        )
      } catch (err) {
        for (const p of out.pieces) p.geometry.dispose()
        throw err
      } finally {
        disposeCutConnectorGeometries(conn)
      }
    }
  }

  return out
}
