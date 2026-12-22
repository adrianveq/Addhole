import * as THREE from "three"
import { sealCoincidentVertices } from "./geometryOps"

export interface PlaneOffsetInsetResult {
  geometry: THREE.BufferGeometry
  flippedTriangles: number
  collapsedTriangles: number
  clampedVertices: number
  maxPlaneError: number
}

const COPLANAR_DOT_THRESHOLD = 0.999
const DEFAULT_MAX_MITER_RATIO = 3.5

/**
 * Jacobi eigen-decomposition for a 3x3 real symmetric matrix.
 * Matrix entries are:
 *   [ a00 a01 a02 ]
 *   [ a01 a11 a12 ]
 *   [ a02 a12 a22 ]
 * Returns eigenvalues `[d0, d1, d2]` and column-major eigenvectors `v`
 * (eigenvector j is `[v[0][j], v[1][j], v[2][j]]`).
 */
function jacobiEigenSymmetric3x3(
  a00: number,
  a01: number,
  a02: number,
  a11: number,
  a12: number,
  a22: number
): { d: [number, number, number]; v: [[number, number, number], [number, number, number], [number, number, number]] } {
  const m: [[number, number, number], [number, number, number], [number, number, number]] = [
    [a00, a01, a02],
    [a01, a11, a12],
    [a02, a12, a22],
  ]
  const v: [[number, number, number], [number, number, number], [number, number, number]] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]

  for (let sweep = 0; sweep < 16; sweep++) {
    const o01 = Math.abs(m[0][1])
    const o02 = Math.abs(m[0][2])
    const o12 = Math.abs(m[1][2])
    let p = 0
    let q = 1
    let maxOff = o01
    if (o02 > maxOff) {
      p = 0
      q = 2
      maxOff = o02
    }
    if (o12 > maxOff) {
      p = 1
      q = 2
      maxOff = o12
    }
    if (maxOff < 1e-12) break

    const app = m[p][p]
    const aqq = m[q][q]
    const apq = m[p][q]
    const tau = (aqq - app) / (2 * apq)
    const t =
      tau >= 0
        ? 1 / (tau + Math.sqrt(1 + tau * tau))
        : -1 / (-tau + Math.sqrt(1 + tau * tau))
    const c = 1 / Math.sqrt(1 + t * t)
    const s = t * c

    m[p][p] = app - t * apq
    m[q][q] = aqq + t * apq
    m[p][q] = 0
    m[q][p] = 0

    for (let r = 0; r < 3; r++) {
      if (r !== p && r !== q) {
        const mrp = m[r][p]
        const mrq = m[r][q]
        m[r][p] = c * mrp - s * mrq
        m[p][r] = m[r][p]
        m[r][q] = s * mrp + c * mrq
        m[q][r] = m[r][q]
      }
      const vrp = v[r][p]
      const vrq = v[r][q]
      v[r][p] = c * vrp - s * vrq
      v[r][q] = s * vrp + c * vrq
    }
  }

  return {
    d: [m[0][0], m[1][1], m[2][2]],
    v,
  }
}

interface PlaneCluster {
  nx: number
  ny: number
  nz: number
  weight: number
}

function addPlaneNormal(
  list: PlaneCluster[],
  nx: number,
  ny: number,
  nz: number,
  weight: number
): void {
  for (let i = 0; i < list.length; i++) {
    const p = list[i]
    const len = Math.hypot(p.nx, p.ny, p.nz)
    if (len < 1e-12) continue
    const dot = (p.nx * nx + p.ny * ny + p.nz * nz) / len
    if (dot > COPLANAR_DOT_THRESHOLD) {
      p.nx += nx * weight
      p.ny += ny * weight
      p.nz += nz * weight
      p.weight += weight
      return
    }
  }
  list.push({
    nx: nx * weight,
    ny: ny * weight,
    nz: nz * weight,
    weight,
  })
}

/**
 * Computes an offset mesh by intersecting the unique (coplanar-deduplicated)
 * offset planes incident to each welded vertex using a minimum-norm
 * least-squares solve (Jacobi pseudoinverse of `sum(n_i * n_i^T)`).
 *
 * Unlike angle-weighted vertex-normal inflation, this produces uniform wall
 * thickness at asymmetric corners, flat-to-curved seams, and fan-triangulated
 * walls, and reports flipped/collapsed triangles so callers can fall back to
 * SDF when a concave feature is tighter than the requested wall thickness.
 */
export function buildPlaneOffsetInset(
  baseGeometry: THREE.BufferGeometry,
  offsetMm: number,
  maxMiterRatio = DEFAULT_MAX_MITER_RATIO
): PlaneOffsetInsetResult {
  const sealedBase = sealCoincidentVertices(baseGeometry)
  const pos = sealedBase.getAttribute("position")
  const index = sealedBase.getIndex()
  const triVertCount = index ? index.count : (pos ? pos.count : 0)

  if (!pos || triVertCount < 3 || Math.abs(offsetMm) < 1e-6) {
    const out = sealedBase.index ? sealedBase.toNonIndexed() : sealedBase.clone()
    sealedBase.dispose()
    out.computeVertexNormals()
    out.computeBoundingBox()
    out.computeBoundingSphere()
    return {
      geometry: out,
      flippedTriangles: 0,
      collapsedTriangles: 0,
      clampedVertices: 0,
      maxPlaneError: 0,
    }
  }

  const vertCount = pos.count
  const vertexPlanes: PlaneCluster[][] = Array.from({ length: vertCount }, () => [])

  const p0 = new THREE.Vector3()
  const p1 = new THREE.Vector3()
  const p2 = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const faceNormal = new THREE.Vector3()

  for (let t = 0; t + 2 < triVertCount; t += 3) {
    const i0 = index ? index.getX(t) : t
    const i1 = index ? index.getX(t + 1) : t + 1
    const i2 = index ? index.getX(t + 2) : t + 2
    p0.fromBufferAttribute(pos, i0)
    p1.fromBufferAttribute(pos, i1)
    p2.fromBufferAttribute(pos, i2)
    e1.subVectors(p1, p0)
    e2.subVectors(p2, p0)
    faceNormal.crossVectors(e1, e2)
    const doubleArea = faceNormal.length()
    if (doubleArea <= 1e-8) continue
    const nx = faceNormal.x / doubleArea
    const ny = faceNormal.y / doubleArea
    const nz = faceNormal.z / doubleArea

    addPlaneNormal(vertexPlanes[i0], nx, ny, nz, doubleArea)
    addPlaneNormal(vertexPlanes[i1], nx, ny, nz, doubleArea)
    addPlaneNormal(vertexPlanes[i2], nx, ny, nz, doubleArea)
  }

  const maxDist = Math.abs(offsetMm) * maxMiterRatio
  const displaced = new Float32Array(vertCount * 3)
  let clampedVertices = 0
  let maxPlaneError = 0

  for (let vi = 0; vi < vertCount; vi++) {
    const o = vi * 3
    const vx = pos.getX(vi)
    const vy = pos.getY(vi)
    const vz = pos.getZ(vi)
    const planes = vertexPlanes[vi]

    if (planes.length === 0) {
      displaced[o] = vx
      displaced[o + 1] = vy
      displaced[o + 2] = vz
      continue
    }

    // Build A = sum(n_i * n_i^T) and b = offsetMm * sum(n_i)
    let a00 = 0, a01 = 0, a02 = 0, a11 = 0, a12 = 0, a22 = 0
    let bx = 0, by = 0, bz = 0
    const unitNormals: number[] = []

    for (let i = 0; i < planes.length; i++) {
      const p = planes[i]
      const len = Math.hypot(p.nx, p.ny, p.nz)
      if (len < 1e-12) continue
      const nx = p.nx / len
      const ny = p.ny / len
      const nz = p.nz / len
      unitNormals.push(nx, ny, nz)
      a00 += nx * nx
      a01 += nx * ny
      a02 += nx * nz
      a11 += ny * ny
      a12 += ny * nz
      a22 += nz * nz
      bx += nx * offsetMm
      by += ny * offsetMm
      bz += nz * offsetMm
    }

    const { d: eigVals, v: eigVecs } = jacobiEigenSymmetric3x3(
      a00,
      a01,
      a02,
      a11,
      a12,
      a22
    )
    const maxEig = Math.max(Math.abs(eigVals[0]), Math.abs(eigVals[1]), Math.abs(eigVals[2]))
    const eigTol = Math.max(1e-3, maxEig * 1e-3)

    let dx = 0
    let dy = 0
    let dz = 0
    for (let j = 0; j < 3; j++) {
      const lam = eigVals[j]
      if (lam <= eigTol) continue
      const ex = eigVecs[0][j]
      const ey = eigVecs[1][j]
      const ez = eigVecs[2][j]
      const coeff = (ex * bx + ey * by + ez * bz) / lam
      dx += ex * coeff
      dy += ey * coeff
      dz += ez * coeff
    }

    const dist = Math.hypot(dx, dy, dz)
    if (dist > maxDist && dist > 1e-12) {
      const scale = maxDist / dist
      dx *= scale
      dy *= scale
      dz *= scale
      clampedVertices++
    }

    for (let i = 0; i < unitNormals.length; i += 3) {
      const dot = unitNormals[i] * dx + unitNormals[i + 1] * dy + unitNormals[i + 2] * dz
      const err = Math.abs(dot - offsetMm)
      if (err > maxPlaneError) maxPlaneError = err
    }

    displaced[o] = vx + dx
    displaced[o + 1] = vy + dy
    displaced[o + 2] = vz + dz
  }

  // Validate triangle orientation and build non-indexed output buffer.
  const outPos = new Float32Array(triVertCount * 3)
  let flippedTriangles = 0
  let collapsedTriangles = 0

  const q0 = new THREE.Vector3()
  const q1 = new THREE.Vector3()
  const q2 = new THREE.Vector3()
  const nOld = new THREE.Vector3()
  const nNew = new THREE.Vector3()

  for (let t = 0; t + 2 < triVertCount; t += 3) {
    const i0 = index ? index.getX(t) : t
    const i1 = index ? index.getX(t + 1) : t + 1
    const i2 = index ? index.getX(t + 2) : t + 2

    const s0 = i0 * 3, s1 = i1 * 3, s2 = i2 * 3
    const d0 = t * 3, d1 = (t + 1) * 3, d2 = (t + 2) * 3

    outPos[d0] = displaced[s0]
    outPos[d0 + 1] = displaced[s0 + 1]
    outPos[d0 + 2] = displaced[s0 + 2]
    outPos[d1] = displaced[s1]
    outPos[d1 + 1] = displaced[s1 + 1]
    outPos[d1 + 2] = displaced[s1 + 2]
    outPos[d2] = displaced[s2]
    outPos[d2 + 1] = displaced[s2 + 1]
    outPos[d2 + 2] = displaced[s2 + 2]

    p0.fromBufferAttribute(pos, i0)
    p1.fromBufferAttribute(pos, i1)
    p2.fromBufferAttribute(pos, i2)
    e1.subVectors(p1, p0)
    e2.subVectors(p2, p0)
    nOld.crossVectors(e1, e2)
    const oldLenSq = nOld.lengthSq()
    if (oldLenSq <= 1e-10) continue

    q0.set(displaced[s0], displaced[s0 + 1], displaced[s0 + 2])
    q1.set(displaced[s1], displaced[s1 + 1], displaced[s1 + 2])
    q2.set(displaced[s2], displaced[s2 + 1], displaced[s2 + 2])
    e1.subVectors(q1, q0)
    e2.subVectors(q2, q0)
    nNew.crossVectors(e1, e2)
    const newLenSq = nNew.lengthSq()
    if (newLenSq <= 1e-12) {
      collapsedTriangles++
    } else if (nNew.dot(nOld) <= 0) {
      flippedTriangles++
    }
  }

  sealedBase.dispose()

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(outPos, 3))
  out.computeVertexNormals()
  out.computeBoundingBox()
  out.computeBoundingSphere()

  return {
    geometry: out,
    flippedTriangles,
    collapsedTriangles,
    clampedVertices,
    maxPlaneError,
  }
}
