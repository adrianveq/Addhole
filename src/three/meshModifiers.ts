import * as THREE from "three"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { clearedPrimitiveEdgeFields, SceneObject } from "../types/editor"
import { unshrinkWeldedVertices } from "./hardEdgeUnshrink"
import { ensureMeshBvh, withFirstHitOnly } from "./meshBvh"
import {
  baseDimCmFromGeometry,
  evaluateCsgUnion,
  getManifoldApi,
  getTriangleCount,
  sealCoincidentVertices,
  simplifyBufferGeometry,
  splitGeometryIntoParts,
} from "./geometryOps"
import type { ManifoldInstance } from "./manifoldTypes"
export function inflateGeometry(
  baseGeometry: THREE.BufferGeometry,
  offsetMm: number,
  minCosOverride?: number
): THREE.BufferGeometry {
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
    return out
  }

  const vertCount = pos.count
  const vecSumX = new Float64Array(vertCount)
  const vecSumY = new Float64Array(vertCount)
  const vecSumZ = new Float64Array(vertCount)
  const angleSum = new Float64Array(vertCount)

  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const faceNormal = new THREE.Vector3()
  const eCorner1 = new THREE.Vector3()
  const eCorner2 = new THREE.Vector3()
  const vertIdx = [0, 0, 0]

  for (let t = 0; t + 2 < triVertCount; t += 3) {
    for (let c = 0; c < 3; c++) {
      const vi = index ? index.getX(t + c) : t + c
      vertIdx[c] = vi
      p[c].fromBufferAttribute(pos, vi)
    }
    e1.subVectors(p[1], p[0])
    e2.subVectors(p[2], p[0])
    faceNormal.crossVectors(e1, e2)
    if (e1.lengthSq() === 0 || e2.lengthSq() === 0 || faceNormal.lengthSq() <= 1e-10) {
      continue
    }
    faceNormal.normalize()
    for (let c = 0; c < 3; c++) {
      const vi = vertIdx[c]
      const pNext = p[(c + 1) % 3]
      const pPrev = p[(c + 2) % 3]
      eCorner1.subVectors(pNext, p[c])
      eCorner2.subVectors(pPrev, p[c])
      if (eCorner1.lengthSq() === 0 || eCorner2.lengthSq() === 0) continue
      const angle = eCorner1.angleTo(eCorner2)
      vecSumX[vi] += faceNormal.x * angle
      vecSumY[vi] += faceNormal.y * angle
      vecSumZ[vi] += faceNormal.z * angle
      angleSum[vi] += angle
    }
  }

  const minCos = minCosOverride ?? (offsetMm < 0 ? 0.85 : 0.58)
  const displaced = new Float32Array(vertCount * 3)
  for (let v = 0; v < vertCount; v++) {
    const o = v * 3
    let x = pos.getX(v)
    let y = pos.getY(v)
    let z = pos.getZ(v)
    const sx = vecSumX[v]
    const sy = vecSumY[v]
    const sz = vecSumZ[v]
    const len = Math.hypot(sx, sy, sz)
    const aSum = angleSum[v]
    if (len > 1e-6 && aSum > 1e-12) {
      const cosFactor = len / aSum
      const scale = 1 / Math.max(cosFactor, minCos)
      const invLen = (offsetMm * scale) / len
      x += sx * invLen
      y += sy * invLen
      z += sz * invLen
    }
    displaced[o] = x
    displaced[o + 1] = y
    displaced[o + 2] = z
  }

  const outPos = new Float32Array(triVertCount * 3)
  for (let t = 0; t < triVertCount; t++) {
    const vi = index ? index.getX(t) : t
    const srcO = vi * 3
    const dstO = t * 3
    outPos[dstO] = displaced[srcO]
    outPos[dstO + 1] = displaced[srcO + 1]
    outPos[dstO + 2] = displaced[srcO + 2]
  }
  sealedBase.dispose()

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(outPos, 3))
  out.computeVertexNormals()
  out.computeBoundingBox()
  out.computeBoundingSphere()
  return out
}

function pointTriangleDistSq(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  cx: number, cy: number, cz: number
): number {
  const abx = bx - ax, aby = by - ay, abz = bz - az
  const acx = cx - ax, acy = cy - ay, acz = cz - az
  const apx = px - ax, apy = py - ay, apz = pz - az
  const d1 = abx * apx + aby * apy + abz * apz
  const d2 = acx * apx + acy * apy + acz * apz
  let qx: number, qy: number, qz: number
  const fin = (x: number, y: number, z: number) => {
    const dx = px - x, dy = py - y, dz = pz - z
    return dx * dx + dy * dy + dz * dz
  }
  if (d1 <= 0 && d2 <= 0) return fin(ax, ay, az)
  const bpx = px - bx, bpy = py - by, bpz = pz - bz
  const d3 = abx * bpx + aby * bpy + abz * bpz
  const d4 = acx * bpx + acy * bpy + acz * bpz
  if (d3 >= 0 && d4 <= d3) return fin(bx, by, bz)
  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    return fin(ax + v * abx, ay + v * aby, az + v * abz)
  }
  const cpx = px - cx, cpy = py - cy, cpz = pz - cz
  const d5 = abx * cpx + aby * cpy + abz * cpz
  const d6 = acx * cpx + acy * cpy + acz * cpz
  if (d6 >= 0 && d5 <= d6) return fin(cx, cy, cz)
  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    return fin(ax + w * acx, ay + w * acy, az + w * acz)
  }
  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    return fin(
      bx + w * (cx - bx),
      by + w * (cy - by),
      bz + w * (cz - bz)
    )
  }
  const denom = 1 / (va + vb + vc)
  const v = vb * denom
  const w = vc * denom
  qx = ax + abx * v + acx * w
  qy = ay + aby * v + acy * w
  qz = az + abz * v + acz * w
  return fin(qx, qy, qz)
}

function cleanRemeshGeometry(
  geometry: THREE.BufferGeometry,
  weldTolerance = 1e-5
): THREE.BufferGeometry {
  const welded = mergeVertices(geometry, weldTolerance)
  const position = welded.getAttribute("position") as THREE.BufferAttribute
  const sourceIndex = welded.getIndex()
  if (!position || !sourceIndex) return welded

  const indices = sourceIndex.array as ArrayLike<number>
  const cleanIndices: number[] = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  for (let i = 0; i + 2 < indices.length; i += 3) {
    a.fromBufferAttribute(position, indices[i])
    b.fromBufferAttribute(position, indices[i + 1])
    c.fromBufferAttribute(position, indices[i + 2])
    if (b.sub(a).cross(c.sub(a)).lengthSq() > 1e-16) {
      cleanIndices.push(indices[i], indices[i + 1], indices[i + 2])
    }
  }
  welded.setIndex(cleanIndices)
  return welded
}

// Rebuilds the surface from a signed distance field shifted by offsetMm.
// Thin walls and curved-to-flat transitions cannot cross, at the cost of
// rounding edges to roughly the resolution.
export function remeshOffsetGeometry(
  baseGeometry: THREE.BufferGeometry,
  offsetMm: number,
  resolutionMm: number,
  preserveHardEdges = false
): THREE.BufferGeometry {
  const manifoldApi = getManifoldApi()
  if (!manifoldApi) return inflateGeometry(baseGeometry, offsetMm)
  const sealedBase = sealCoincidentVertices(baseGeometry)
  const src = sealedBase.index ? sealedBase.toNonIndexed() : sealedBase
  if (src !== sealedBase) sealedBase.dispose()
  const pos = src.getAttribute("position")
  if (!pos || pos.count < 3) {
    if (src !== baseGeometry) src.dispose()
    return baseGeometry.clone()
  }
  src.computeBoundingBox()
  const bb = src.boundingBox!
  const triCount = Math.floor(pos.count / 3)

  let res = Math.max(0.02, resolutionMm)
  const pad = Math.max(0, offsetMm) + 2 * res
  const sizeX = bb.max.x - bb.min.x + 2 * pad
  const sizeY = bb.max.y - bb.min.y + 2 * pad
  const sizeZ = bb.max.z - bb.min.z + 2 * pad
  const maxNodes = 8e6
  const nodesAt = (r: number) =>
    (Math.ceil(sizeX / r) + 1) * (Math.ceil(sizeY / r) + 1) * (Math.ceil(sizeZ / r) + 1)
  while (nodesAt(res) > maxNodes) res *= 1.1
  const nx = Math.ceil(sizeX / res) + 1
  const ny = Math.ceil(sizeY / res) + 1
  const nz = Math.ceil(sizeZ / res) + 1
  // Keep the sampling lattice symmetric around the source bounds.
  const centerX = (bb.min.x + bb.max.x) * 0.5
  const centerY = (bb.min.y + bb.max.y) * 0.5
  const centerZ = (bb.min.z + bb.max.z) * 0.5
  const ox = centerX - (nx - 1) * res * 0.5
  const oy = centerY - (ny - 1) * res * 0.5
  const oz = centerZ - (nz - 1) * res * 0.5
  const band = Math.abs(offsetMm) + 2.5 * res
  const bandSq = band * band
  const field = new Float32Array(nx * ny * nz).fill(band)
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i

  type RayHit = { x: number; dir: number }
  const columns: RayHit[][] = new Array(ny * nz)
  const jx = 0.000731 * res
  const jy = 0.000419 * res

  for (let t = 0; t < triCount; t++) {
    const o = t * 9
    const a = pos.array as ArrayLike<number>
    const ax = a[o], ay = a[o + 1], az = a[o + 2]
    const bx = a[o + 3], by = a[o + 4], bz = a[o + 5]
    const cx = a[o + 6], cy = a[o + 7], cz = a[o + 8]

    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - band - ox) / res))
    const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx, cx) + band - ox) / res))
    const j0 = Math.max(0, Math.floor((Math.min(ay, by, cy) - band - oy) / res))
    const j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by, cy) + band - oy) / res))
    const k0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - band - oz) / res))
    const k1 = Math.min(nz - 1, Math.ceil((Math.max(az, bz, cz) + band - oz) / res))
    for (let k = k0; k <= k1; k++) {
      const pz = oz + k * res
      for (let j = j0; j <= j1; j++) {
        const py = oy + j * res
        for (let i = i0; i <= i1; i++) {
          const d2 = pointTriangleDistSq(
            ox + i * res, py, pz, ax, ay, az, bx, by, bz, cx, cy, cz
          )
          if (d2 >= bandSq) continue
          const idx = at(i, j, k)
          const d = Math.sqrt(d2)
          if (d < field[idx]) field[idx] = d
        }
      }
    }

    // Non-zero winding along +x for inside/outside sign (unions overlapping solids)
    const det = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
    if (Math.abs(det) < 1e-14) continue
    const dir = det > 0 ? -1 : 1
    const jA = Math.max(0, Math.ceil((Math.min(ay, by, cy) - oy - jy) / res))
    const jB = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - oy - jy) / res))
    const kA = Math.max(0, Math.ceil((Math.min(az, bz, cz) - oz - jx) / res))
    const kB = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - oz - jx) / res))
    for (let k = kA; k <= kB; k++) {
      const qz = oz + k * res + jx - az
      for (let j = jA; j <= jB; j++) {
        const qy = oy + j * res + jy - ay
        const u = (qy * (cz - az) - qz * (cy - ay)) / det
        const v = ((by - ay) * qz - (bz - az) * qy) / det
        if (u < 0 || v < 0 || u + v >= 1) continue
        const x = ax + u * (bx - ax) + v * (cx - ax)
        const ci = k * ny + j
        const hit = { x, dir }
        if (columns[ci]) columns[ci].push(hit)
        else columns[ci] = [hit]
      }
    }
  }

  const castRayColumn = (rayY: number, rayZ: number): RayHit[] => {
    const hits: RayHit[] = []
    const a = pos.array as ArrayLike<number>
    for (let t = 0; t < triCount; t++) {
      const o = t * 9
      const ay = a[o + 1], az = a[o + 2]
      const by = a[o + 4], bz = a[o + 5]
      const cy = a[o + 7], cz = a[o + 8]
      if (
        rayY < Math.min(ay, by, cy) ||
        rayY > Math.max(ay, by, cy) ||
        rayZ < Math.min(az, bz, cz) ||
        rayZ > Math.max(az, bz, cz)
      ) {
        continue
      }
      const det = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
      if (Math.abs(det) < 1e-12) continue
      const qy = rayY - ay
      const qz = rayZ - az
      const u = (qy * (cz - az) - qz * (cy - ay)) / det
      const v = ((by - ay) * qz - (bz - az) * qy) / det
      if (u < 0 || v < 0 || u + v >= 1) continue
      const ax = a[o], bx = a[o + 3], cx = a[o + 6]
      hits.push({ x: ax + u * (bx - ax) + v * (cx - ax), dir: det > 0 ? -1 : 1 })
    }
    return hits
  }

  const sumWinding = (hits: RayHit[]): number => {
    let w = 0
    for (let h = 0; h < hits.length; h++) w += hits[h].dir
    return w
  }

  const fallbackJitters = [
    [0.0137 * res, -0.0293 * res],
    [-0.0191 * res, 0.0317 * res],
    [0.0271 * res, 0.0149 * res],
    [-0.0313 * res, -0.0173 * res],
  ]

  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      let hits = columns[k * ny + j]
      if (hits && sumWinding(hits) !== 0) {
        const baseY = oy + j * res
        const baseZ = oz + k * res
        for (const [dy, dz] of fallbackJitters) {
          const retry = castRayColumn(baseY + dy, baseZ + dz)
          if (sumWinding(retry) === 0) {
            hits = retry
            break
          }
        }
      }
      if (hits && sumWinding(hits) !== 0) continue
      if (hits) hits.sort((p, q) => p.x - q.x)
      let winding = 0
      let ptr = 0
      for (let i = 0; i < nx; i++) {
        const x = ox + i * res
        let wasInsideBetweenNodes = false
        let firstInsideX = 0
        let lastExitX = 0
        while (hits && ptr < hits.length && hits[ptr].x < x) {
          const prevW = winding
          winding += hits[ptr].dir
          if (prevW === 0 && winding !== 0) {
            firstInsideX = hits[ptr].x
          }
          if (winding !== 0) {
            wasInsideBetweenNodes = true
          } else if (prevW !== 0) {
            lastExitX = hits[ptr].x
          }
          ptr++
        }
        if (winding !== 0) {
          field[at(i, j, k)] *= -1
        } else if (wasInsideBetweenNodes && offsetMm >= 0 && lastExitX - firstInsideX > 1e-6) {
          const curIdx = at(i, j, k)
          const prevIdx = i > 0 ? at(i - 1, j, k) : curIdx
          const targetIdx = i > 0 && field[prevIdx] < field[curIdx] ? prevIdx : curIdx
          field[targetIdx] = -Math.max(1e-4, Math.min(Math.abs(field[targetIdx]), 0.15 * res))
        }
      }
    }
  }

  const sample = (x: number, y: number, z: number): number => {
    const fx = Math.min(nx - 1.001, Math.max(0, (x - ox) / res))
    const fy = Math.min(ny - 1.001, Math.max(0, (y - oy) / res))
    const fz = Math.min(nz - 1.001, Math.max(0, (z - oz) / res))
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz)
    const tx = fx - i, ty = fy - j, tz = fz - k
    const f = (a: number, b: number, c: number) => field[at(i + a, j + b, k + c)]
    const c00 = f(0, 0, 0) * (1 - tx) + f(1, 0, 0) * tx
    const c10 = f(0, 1, 0) * (1 - tx) + f(1, 1, 0) * tx
    const c01 = f(0, 0, 1) * (1 - tx) + f(1, 0, 1) * tx
    const c11 = f(0, 1, 1) * (1 - tx) + f(1, 1, 1) * tx
    const c0 = c00 * (1 - ty) + c10 * ty
    const c1 = c01 * (1 - ty) + c11 * ty
    return c0 * (1 - tz) + c1 * tz
  }

  const { Manifold } = manifoldApi
  let result: ManifoldInstance | null = null
  try {
    result = Manifold.levelSet(
      (p: number[]) => offsetMm - sample(p[0], p[1], p[2]),
      {
        min: [ox, oy, oz],
        max: [ox + (nx - 1) * res, oy + (ny - 1) * res, oz + (nz - 1) * res],
      },
      res
    )
    const mesh = result.getMesh()
    const out = new THREE.BufferGeometry()
    out.setAttribute(
      "position",
      new THREE.BufferAttribute(Float32Array.from(mesh.vertProperties), mesh.numProp)
    )
    const remeshIndices = Uint32Array.from(mesh.triVerts)
    out.setIndex(new THREE.BufferAttribute(remeshIndices, 1))

    const cleaned = cleanRemeshGeometry(out, Math.max(1e-5, res * 0.01))
    out.dispose()
    if (preserveHardEdges) unshrinkWeldedVertices(cleaned, res)
    const withPreservedEdges = cleaned.toNonIndexed()
    withPreservedEdges.deleteAttribute("normal")
    withPreservedEdges.computeVertexNormals()
    cleaned.dispose()
    withPreservedEdges.computeBoundingBox()
    withPreservedEdges.computeBoundingSphere()
    return withPreservedEdges
  } finally {
    if (result) result.delete()
    if (src !== baseGeometry) src.dispose()
  }
}

export function applyInflateModifier(
  obj: SceneObject,
  inflateMm: number
): SceneObject {
  if (obj.isAssembly) return obj
  const rounded = Math.round(inflateMm * 100) / 100
  const base = obj.inflateBaseGeometry ?? obj.geometry
  if (Math.abs(rounded) < 1e-6) {
    const restored = base.clone()
    restored.computeBoundingBox()
    restored.computeBoundingSphere()
    return {
      ...obj,
      geometry: restored,
      inflateBaseGeometry: undefined,
      inflateMm: undefined,
      baseDim: baseDimCmFromGeometry(restored),
    }
  }
  const { sx, sy, sz } = obj.scale
  const hasScale =
    Math.abs(sx - 1) > 1e-6 ||
    Math.abs(sy - 1) > 1e-6 ||
    Math.abs(sz - 1) > 1e-6
  let inflated: THREE.BufferGeometry
  if (
    hasScale &&
    Math.abs(sx) > 1e-6 &&
    Math.abs(sy) > 1e-6 &&
    Math.abs(sz) > 1e-6
  ) {
    const scaledBase = base.clone()
    scaledBase.scale(sx, sy, sz)
    inflated = inflateGeometry(scaledBase, rounded)
    scaledBase.dispose()
    inflated.scale(1 / sx, 1 / sy, 1 / sz)
    inflated.computeVertexNormals()
    inflated.computeBoundingBox()
    inflated.computeBoundingSphere()
  } else {
    inflated = inflateGeometry(base, rounded)
  }
  return {
    ...obj,
    geometry: inflated,
    inflateBaseGeometry: base,
    inflateMm: rounded,
    baseDim: baseDimCmFromGeometry(inflated),
  }
}

/**
 * Calculate voxel size from target triangle count and mesh surface area.
 * Voxel size is derived so that the resulting remesh produces approximately
 * across small and large models.
 */
export function calculateVoxelSizeFromTargetTriangles(
  geometry: THREE.BufferGeometry,
  targetTriangleLevel: number
): number {
  geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  if (!bb || bb.isEmpty()) return 10

  const sx = bb.max.x - bb.min.x
  const sy = bb.max.y - bb.min.y
  const sz = bb.max.z - bb.min.z
  const surfaceArea = 2 * (sx * sy + sy * sz + sz * sx)
  const level = Math.max(1, Math.min(10, Math.round(targetTriangleLevel)))
  const targetTriMultiplier = 5 * Math.pow(2, level - 5)
  let voxelSize = Math.max(0.005, Math.sqrt(surfaceArea) / Math.sqrt(targetTriMultiplier) * 0.04)
  const minDim = Math.min(sx, sy, sz)
  if (minDim > 1e-3) {
    voxelSize = Math.min(voxelSize, Math.max(0.02, minDim * 0.35))
  }
  return voxelSize
}

/**
 * Calculate maximum safe voxel size to prevent excessive memory usage.
 * Limits the voxel grid to ~2.5M nodes to avoid browser freeze/crash on wide or sparse bounding boxes.
 */
export function calculateSafeMaxVoxelSize(
  geometry: THREE.BufferGeometry,
  initialVoxelSize: number
): number {
  geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  if (!bb || bb.isEmpty()) return initialVoxelSize
  
  const pad = 2 * initialVoxelSize
  const sizeX = bb.max.x - bb.min.x + 2 * pad
  const sizeY = bb.max.y - bb.min.y + 2 * pad
  const sizeZ = bb.max.z - bb.min.z + 2 * pad
  const maxNodes = 8e6
  
  let safeSize = initialVoxelSize
  while ((Math.ceil(sizeX / safeSize) + 1) * (Math.ceil(sizeY / safeSize) + 1) * (Math.ceil(sizeZ / safeSize) + 1) > maxNodes) {
    safeSize *= 1.05
  }
  
  return safeSize
}

export function remeshObject(
  obj: SceneObject,
  targetTriangleLevel: number,
  preserveHardEdges = false
): SceneObject {
  if (obj.isAssembly || !(targetTriangleLevel >= 1)) return obj
  const { sx, sy, sz } = obj.scale
  const ok = Math.abs(sx) > 1e-6 && Math.abs(sy) > 1e-6 && Math.abs(sz) > 1e-6
  const scaled = obj.geometry.clone()
  if (ok) scaled.scale(sx, sy, sz)
  
  // Derive voxel size from target triangle count and mesh surface area
  let voxelSize = calculateVoxelSizeFromTargetTriangles(scaled, targetTriangleLevel)
  voxelSize = calculateSafeMaxVoxelSize(scaled, voxelSize)
  
  const parts = splitGeometryIntoParts(scaled)
  const unionSource = parts.length === 1
    ? parts[0]
    : evaluateCsgUnion(
        parts.map((geometry) => ({ geometry })),
        []
      )
  const remeshed = remeshOffsetGeometry(
    unionSource,
    0,
    voxelSize,
    preserveHardEdges
  )
  for (const part of parts) {
    if (part !== scaled) part.dispose()
  }
  if (unionSource !== scaled && parts.length > 1) unionSource.dispose()
  scaled.dispose()
  if (ok) remeshed.scale(1 / sx, 1 / sy, 1 / sz)
  remeshed.computeBoundingBox()
  remeshed.computeBoundingSphere()
  return {
    ...obj,
    geometry: remeshed,
    partCount: 1,
    isAssembly: false,
    type: "mesh",
    groupChildren: undefined,
    groupOriginWorld: undefined,
    inflateBaseGeometry: undefined,
    inflateMm: undefined,
    deformBaseGeometry: undefined,
    deform: undefined,
    hollowBaseGeometry: undefined,
    hollowMm: undefined,
    hollowOpenTop: undefined,
    hollowOpenBottom: undefined,
    hollowOpenTopMm: undefined,
    hollowOpenBottomMm: undefined,
    bevelBaseGeometry: undefined,
    bevelModifiers: undefined,
    baseDim: baseDimCmFromGeometry(remeshed),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}

function spatialKey(x: number, y: number, z: number): string {
  const q = (value: number) => Math.round(value * 1e5).toString()
  return `${q(x)}_${q(y)}_${q(z)}`
}

export { clearedPrimitiveEdgeFields }
export function signedVolumeAndCentroid(
  position: THREE.BufferAttribute,
  index: THREE.BufferAttribute | null
): { volume: number; centroid: THREE.Vector3 } {
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  let signedSixVolume = 0
  let cx = 0
  let cy = 0
  let cz = 0
  const count = index ? index.count : position.count

  for (let i = 0; i + 2 < count; i += 3) {
    const ia = index ? index.getX(i) : i
    const ib = index ? index.getX(i + 1) : i + 1
    const ic = index ? index.getX(i + 2) : i + 2
    a.fromBufferAttribute(position, ia)
    b.fromBufferAttribute(position, ib)
    c.fromBufferAttribute(position, ic)

    const tetra = a.dot(b.clone().cross(c))
    signedSixVolume += tetra
    cx += (a.x + b.x + c.x) * tetra
    cy += (a.y + b.y + c.y) * tetra
    cz += (a.z + b.z + c.z) * tetra
  }

  if (Math.abs(signedSixVolume) < 1e-12) {
    return {
      volume: 0,
      centroid: new THREE.Vector3(),
    }
  }

  const inv = 1 / (4 * signedSixVolume)
  return {
    volume: signedSixVolume / 6,
    centroid: new THREE.Vector3(cx * inv, cy * inv, cz * inv),
  }
}

export function clayPolishGeometry(
  baseGeometry: THREE.BufferGeometry,
  level: number
): THREE.BufferGeometry {
  const clampedLevel = Math.max(1, Math.min(5, Math.round(level)))
  const passCounts = [3, 6, 12, 20, 30]
  const taubinPassCount = passCounts[clampedLevel - 1]
  const source = baseGeometry.index ? baseGeometry.toNonIndexed() : baseGeometry.clone()
  const sourcePosition = source.getAttribute("position") as THREE.BufferAttribute
  if (!sourcePosition || sourcePosition.count < 3) {
    source.dispose()
    return baseGeometry.clone()
  }

  const vertexMap = new Map<string, number>()
  const weldedPositions: number[] = []
  const remap = new Uint32Array(sourcePosition.count)

  for (let i = 0; i < sourcePosition.count; i++) {
    const x = sourcePosition.getX(i)
    const y = sourcePosition.getY(i)
    const z = sourcePosition.getZ(i)
    const key = spatialKey(x, y, z)
    let weldedIndex = vertexMap.get(key)
    if (weldedIndex === undefined) {
      weldedIndex = weldedPositions.length / 3
      vertexMap.set(key, weldedIndex)
      weldedPositions.push(x, y, z)
    }
    remap[i] = weldedIndex
  }

  const triangles: number[] = []
  const triangleKeys = new Set<string>()
  for (let i = 0; i + 2 < sourcePosition.count; i += 3) {
    const ia = remap[i]
    const ib = remap[i + 1]
    const ic = remap[i + 2]
    if (ia === ib || ib === ic || ic === ia) continue

    const ax = weldedPositions[ia * 3]
    const ay = weldedPositions[ia * 3 + 1]
    const az = weldedPositions[ia * 3 + 2]
    const bx = weldedPositions[ib * 3]
    const by = weldedPositions[ib * 3 + 1]
    const bz = weldedPositions[ib * 3 + 2]
    const cx = weldedPositions[ic * 3]
    const cy = weldedPositions[ic * 3 + 1]
    const cz = weldedPositions[ic * 3 + 2]
    const abx = bx - ax
    const aby = by - ay
    const abz = bz - az
    const acx = cx - ax
    const acy = cy - ay
    const acz = cz - az
    const crossX = aby * acz - abz * acy
    const crossY = abz * acx - abx * acz
    const crossZ = abx * acy - aby * acx
    if (crossX * crossX + crossY * crossY + crossZ * crossZ < 1e-18) continue

    const sorted = [ia, ib, ic].sort((a, b) => a - b)
    const triangleKey = `${sorted[0]}_${sorted[1]}_${sorted[2]}`
    if (triangleKeys.has(triangleKey)) continue
    triangleKeys.add(triangleKey)
    triangles.push(ia, ib, ic)
  }

  if (triangles.length < 3) {
    source.dispose()
    return baseGeometry.clone()
  }

  if (source !== baseGeometry) source.dispose()

  const index = new THREE.BufferAttribute(Uint32Array.from(triangles), 1)
  const position = new THREE.Float32BufferAttribute(weldedPositions, 3)
  const welded = new THREE.BufferGeometry()
  welded.setAttribute("position", position)
  welded.setIndex(index)
  welded.computeBoundingBox()
  welded.computeBoundingSphere()

  const vertexCount = weldedPositions.length / 3
  const triangleCount = triangles.length / 3
  const vertexNormals = new Float64Array(vertexCount * 3)
  const neighbors = Array.from({ length: vertexCount }, () => new Set<number>())

  const ax = new THREE.Vector3()
  const bx = new THREE.Vector3()
  const cx = new THREE.Vector3()
  for (let tri = 0; tri < triangleCount; tri++) {
    const ia = triangles[tri * 3]
    const ib = triangles[tri * 3 + 1]
    const ic = triangles[tri * 3 + 2]
    ax.set(weldedPositions[ia * 3], weldedPositions[ia * 3 + 1], weldedPositions[ia * 3 + 2])
    bx.set(weldedPositions[ib * 3], weldedPositions[ib * 3 + 1], weldedPositions[ib * 3 + 2])
    cx.set(weldedPositions[ic * 3], weldedPositions[ic * 3 + 1], weldedPositions[ic * 3 + 2])

    const normal = bx.clone().sub(ax).cross(cx.clone().sub(ax))
    const area2 = normal.length()
    const area = area2 * 0.5
    let nx = 0
    let ny = 0
    let nz = 0
    if (area2 > 1e-12) {
      nx = normal.x / area2
      ny = normal.y / area2
      nz = normal.z / area2
    } else {
      nz = 1
    }

    for (const vertex of [ia, ib, ic]) {
      const offset = vertex * 3
      vertexNormals[offset] += nx * area
      vertexNormals[offset + 1] += ny * area
      vertexNormals[offset + 2] += nz * area
    }

    neighbors[ia].add(ib)
    neighbors[ia].add(ic)
    neighbors[ib].add(ia)
    neighbors[ib].add(ic)
    neighbors[ic].add(ia)
    neighbors[ic].add(ib)
  }

  for (let i = 0; i < vertexCount; i++) {
    const offset = i * 3
    let nx = vertexNormals[offset]
    let ny = vertexNormals[offset + 1]
    let nz = vertexNormals[offset + 2]
    const length = Math.sqrt(nx * nx + ny * ny + nz * nz)
    if (length > 1e-12) {
      nx /= length
      ny /= length
      nz /= length
    } else {
      nx = 0
      ny = 0
      nz = 1
    }
    vertexNormals[offset] = nx
    vertexNormals[offset + 1] = ny
    vertexNormals[offset + 2] = nz
  }

  const weights = neighbors.map((set, i) => {
    const result = new Map<number, number>()
    const ia = i * 3
    for (const j of set) {
      const ja = j * 3
      const dot = Math.max(
        0,
        vertexNormals[ia] * vertexNormals[ja] +
          vertexNormals[ia + 1] * vertexNormals[ja + 1] +
          vertexNormals[ia + 2] * vertexNormals[ja + 2]
      )
      result.set(j, Math.pow(dot, 6))
    }
    return result
  })

  const beforeVolume = signedVolumeAndCentroid(position, index)
  let current = new Float64Array(weldedPositions)
  let next = new Float64Array(current.length)

  const laplacianPass = (coefficient: number) => {
    for (let i = 0; i < vertexCount; i++) {
      const offset = i * 3
      let sx = 0
      let sy = 0
      let sz = 0
      let weightSum = 0
      for (const [j, weight] of weights[i]) {
        if (weight <= 1e-12) continue
        const jo = j * 3
        sx += weight * (current[jo] - current[offset])
        sy += weight * (current[jo + 1] - current[offset + 1])
        sz += weight * (current[jo + 2] - current[offset + 2])
        weightSum += weight
      }
      if (weightSum > 1e-12) {
        sx /= weightSum
        sy /= weightSum
        sz /= weightSum
      }
      next[offset] = current[offset] + coefficient * sx
      next[offset + 1] = current[offset + 1] + coefficient * sy
      next[offset + 2] = current[offset + 2] + coefficient * sz
    }
    const previous = current
    current = next
    next = previous
  }

  for (let pass = 0; pass < taubinPassCount; pass++) {
    laplacianPass(0.58)
    laplacianPass(-0.61)
  }

  for (let i = 0; i < weldedPositions.length; i++) {
    weldedPositions[i] = current[i]
  }
  position.array.set(weldedPositions)
  position.needsUpdate = true

  const afterVolume = signedVolumeAndCentroid(position, index)
  if (
    beforeVolume.volume !== 0 &&
    afterVolume.volume !== 0 &&
    Math.abs(afterVolume.volume) > 1e-12
  ) {
    const volumeRatio = beforeVolume.volume / afterVolume.volume
    if (Number.isFinite(volumeRatio) && volumeRatio > 0) {
      const scale = Math.pow(volumeRatio, 1 / 3)
      for (let i = 0; i < vertexCount; i++) {
        const offset = i * 3
        weldedPositions[offset] =
          beforeVolume.centroid.x +
          (weldedPositions[offset] - afterVolume.centroid.x) * scale
        weldedPositions[offset + 1] =
          beforeVolume.centroid.y +
          (weldedPositions[offset + 1] - afterVolume.centroid.y) * scale
        weldedPositions[offset + 2] =
          beforeVolume.centroid.z +
          (weldedPositions[offset + 2] - afterVolume.centroid.z) * scale
      }
      position.array.set(weldedPositions)
      position.needsUpdate = true
    }
  }

  welded.computeVertexNormals()
  welded.computeBoundingBox()
  welded.computeBoundingSphere()
  return welded
}

export function clayPolishObject(obj: SceneObject, level: number): SceneObject {
  if (obj.isAssembly) return obj
  const { sx, sy, sz } = obj.scale
  const ok = Math.abs(sx) > 1e-6 && Math.abs(sy) > 1e-6 && Math.abs(sz) > 1e-6
  const scaled = obj.geometry.clone()
  if (ok) scaled.scale(sx, sy, sz)

  const polished = clayPolishGeometry(scaled, level)
  scaled.dispose()
  if (ok) polished.scale(1 / sx, 1 / sy, 1 / sz)
  polished.computeBoundingBox()
  polished.computeBoundingSphere()

  return {
    ...obj,
    geometry: polished,
    partCount: 1,
    isAssembly: false,
    type: "mesh",
    groupChildren: undefined,
    groupOriginWorld: undefined,
    inflateBaseGeometry: undefined,
    inflateMm: undefined,
    deformBaseGeometry: undefined,
    deform: undefined,
    hollowBaseGeometry: undefined,
    hollowMm: undefined,
    hollowOpenTop: undefined,
    hollowOpenBottom: undefined,
    hollowOpenTopMm: undefined,
    hollowOpenBottomMm: undefined,
    bevelBaseGeometry: undefined,
    bevelModifiers: undefined,
    baseDim: baseDimCmFromGeometry(polished),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}

export function bakeInflateModifier(obj: SceneObject): SceneObject {
  if (obj.isAssembly || !obj.inflateMm) return obj
  return {
    ...obj,
    inflateBaseGeometry: undefined,
    inflateMm: undefined,
    baseDim: baseDimCmFromGeometry(obj.geometry),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}

export function getEffectiveRemeshVoxelSizeMm(
  geometry: THREE.BufferGeometry,
  scale: { sx: number; sy: number; sz: number },
  targetTriangleLevel: number
): number {
  geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  if (!bb || bb.isEmpty()) return 10
  const ax = Math.abs(scale.sx) > 1e-6 ? Math.abs(scale.sx) : 1
  const ay = Math.abs(scale.sy) > 1e-6 ? Math.abs(scale.sy) : 1
  const az = Math.abs(scale.sz) > 1e-6 ? Math.abs(scale.sz) : 1
  const sx = (bb.max.x - bb.min.x) * ax
  const sy = (bb.max.y - bb.min.y) * ay
  const sz = (bb.max.z - bb.min.z) * az
  const surfaceArea = 2 * (sx * sy + sy * sz + sz * sx)
  const level = Math.max(1, Math.min(10, Math.round(targetTriangleLevel)))
  const targetTriMultiplier = 5 * Math.pow(2, level - 5)
  let voxelSize = Math.max(
    0.005,
    (Math.sqrt(surfaceArea) / Math.sqrt(targetTriMultiplier)) * 0.04
  )
  const minDim = Math.min(sx, sy, sz)
  if (minDim > 1e-3) {
    voxelSize = Math.min(voxelSize, Math.max(0.02, minDim * 0.35))
  }
  const pad = 2 * voxelSize
  const sizeX = sx + 2 * pad
  const sizeY = sy + 2 * pad
  const sizeZ = sz + 2 * pad
  const maxNodes = 8e6
  while (
    (Math.ceil(sizeX / voxelSize) + 1) *
      (Math.ceil(sizeY / voxelSize) + 1) *
      (Math.ceil(sizeZ / voxelSize) + 1) >
    maxNodes
  ) {
    voxelSize *= 1.05
  }
  return Math.max(0.02, voxelSize)
}

const doubleSideProbeMaterial = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })

/**
 * Cheaply estimates the minimum wall thickness (in mm) by raycasting inward
 * from up to 64 evenly sampled triangles using the cached MeshBVH.
 */
export function estimateMinWallThicknessMm(
  geometry: THREE.BufferGeometry,
  scale: { sx: number; sy: number; sz: number }
): number | null {
  const pos = geometry.getAttribute("position")
  const index = geometry.getIndex()
  const triCount = index ? Math.floor(index.count / 3) : pos ? Math.floor(pos.count / 3) : 0
  if (!pos || triCount < 4) return null

  geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  if (!bb || bb.isEmpty()) return null

  const sx = Math.abs(scale.sx) > 1e-6 ? Math.abs(scale.sx) : 1
  const sy = Math.abs(scale.sy) > 1e-6 ? Math.abs(scale.sy) : 1
  const sz = Math.abs(scale.sz) > 1e-6 ? Math.abs(scale.sz) : 1
  const minDim = Math.min(
    (bb.max.x - bb.min.x) * sx,
    (bb.max.y - bb.min.y) * sy,
    (bb.max.z - bb.min.z) * sz
  )

  ensureMeshBvh(geometry)
  const probeMesh = new THREE.Mesh(geometry, doubleSideProbeMaterial)
  const raycaster = new THREE.Raycaster()
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const normal = new THREE.Vector3()
  const centroid = new THREE.Vector3()
  const dir = new THREE.Vector3()

  const step = Math.max(1, Math.floor(triCount / 64))
  const samples: number[] = []
  withFirstHitOnly(raycaster, () => {
    for (let t = 0; t < triCount; t += step) {
      const i0 = index ? index.getX(t * 3) : t * 3
      const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1
      const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2
      a.fromBufferAttribute(pos, i0)
      b.fromBufferAttribute(pos, i1)
      c.fromBufferAttribute(pos, i2)
      ab.subVectors(b, a)
      ac.subVectors(c, a)
      normal.crossVectors(ab, ac)
      const lenSq = normal.lengthSq()
      if (lenSq < 1e-14) continue
      normal.divideScalar(Math.sqrt(lenSq))
      centroid.copy(a).add(b).add(c).multiplyScalar(1 / 3)
      dir.copy(normal).negate()
      raycaster.set(centroid.addScaledVector(dir, 1e-3), dir)
      const hits = raycaster.intersectObject(probeMesh, false)
      if (!hits.length) continue
      const hitDist = hits[0].distance + 1e-3
      const worldDist = hitDist * Math.hypot(dir.x * sx, dir.y * sy, dir.z * sz)
      if (worldDist > 1e-3 && Number.isFinite(worldDist)) {
        samples.push(worldDist)
      }
    }
  })

  if (!samples.length) return minDim > 0 ? minDim : null
  samples.sort((p, q) => p - q)
  const p35 = samples[Math.floor(samples.length * 0.35)]
  return minDim > 0 ? Math.min(p35, minDim) : p35
}

export { applyHollowModifier, bakeHollowModifier } from "./hollowOps"
export { retopologyObject } from "./retopologyOps"


