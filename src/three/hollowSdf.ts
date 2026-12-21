import * as THREE from "three"

interface BvhNode {
  minX: number
  minY: number
  minZ: number
  maxX: number
  maxY: number
  maxZ: number
  left: BvhNode | null
  right: BvhNode | null
  start: number
  end: number
}

interface TriData {
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
  cx: number
  cy: number
  cz: number
  minX: number
  minY: number
  minZ: number
  maxX: number
  maxY: number
  maxZ: number
  cenX: number
  cenY: number
  cenZ: number
}

function pointToTriangleDistSq(
  px: number,
  py: number,
  pz: number,
  t: TriData
): number {
  const abx = t.bx - t.ax
  const aby = t.by - t.ay
  const abz = t.bz - t.az
  const acx = t.cx - t.ax
  const acy = t.cy - t.ay
  const acz = t.cz - t.az
  const apx = px - t.ax
  const apy = py - t.ay
  const apz = pz - t.az

  const d1 = abx * apx + aby * apy + abz * apz
  const d2 = acx * apx + acy * apy + acz * apz
  if (d1 <= 0 && d2 <= 0) {
    return apx * apx + apy * apy + apz * apz
  }

  const bpx = px - t.bx
  const bpy = py - t.by
  const bpz = pz - t.bz
  const d3 = abx * bpx + aby * bpy + abz * bpz
  const d4 = acx * bpx + acy * bpy + acz * bpz
  if (d3 >= 0 && d4 <= d3) {
    return bpx * bpx + bpy * bpy + bpz * bpz
  }

  const vc = d1 * d4 - d3 * d2
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3)
    const dx = t.ax + abx * v - px
    const dy = t.ay + aby * v - py
    const dz = t.az + abz * v - pz
    return dx * dx + dy * dy + dz * dz
  }

  const cpx = px - t.cx
  const cpy = py - t.cy
  const cpz = pz - t.cz
  const d5 = abx * cpx + aby * cpy + abz * cpz
  const d6 = acx * cpx + acy * cpy + acz * cpz
  if (d6 >= 0 && d5 <= d6) {
    return cpx * cpx + cpy * cpy + cpz * cpz
  }

  const vb = d5 * d2 - d1 * d6
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6)
    const dx = t.ax + acx * w - px
    const dy = t.ay + acy * w - py
    const dz = t.az + acz * w - pz
    return dx * dx + dy * dy + dz * dz
  }

  const va = d3 * d6 - d5 * d4
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6))
    const dx = t.bx + (t.cx - t.bx) * w - px
    const dy = t.by + (t.cy - t.by) * w - py
    const dz = t.bz + (t.cz - t.bz) * w - pz
    return dx * dx + dy * dy + dz * dz
  }

  const denom = 1 / (va + vb + vc)
  const v = vb * denom
  const w = vc * denom
  const dx = t.ax + abx * v + acx * w - px
  const dy = t.ay + aby * v + acy * w - py
  const dz = t.az + abz * v + acz * w - pz
  return dx * dx + dy * dy + dz * dz
}

function buildBvh(tris: TriData[], indices: number[], start: number, end: number): BvhNode {
  let minX = Infinity
  let minY = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let maxZ = -Infinity
  for (let i = start; i < end; i++) {
    const t = tris[indices[i]]
    if (t.minX < minX) minX = t.minX
    if (t.minY < minY) minY = t.minY
    if (t.minZ < minZ) minZ = t.minZ
    if (t.maxX > maxX) maxX = t.maxX
    if (t.maxY > maxY) maxY = t.maxY
    if (t.maxZ > maxZ) maxZ = t.maxZ
  }

  const count = end - start
  if (count <= 8) {
    return { minX, minY, minZ, maxX, maxY, maxZ, left: null, right: null, start, end }
  }

  const dx = maxX - minX
  const dy = maxY - minY
  const dz = maxZ - minZ
  const axis = dx >= dy && dx >= dz ? 0 : dy >= dz ? 1 : 2
  const mid = (start + end) >> 1

  const slice = indices.slice(start, end)
  slice.sort((ia, ib) => {
    const ta = tris[ia]
    const tb = tris[ib]
    if (axis === 0) return ta.cenX - tb.cenX
    if (axis === 1) return ta.cenY - tb.cenY
    return ta.cenZ - tb.cenZ
  })
  for (let i = 0; i < slice.length; i++) {
    indices[start + i] = slice[i]
  }

  return {
    minX,
    minY,
    minZ,
    maxX,
    maxY,
    maxZ,
    left: buildBvh(tris, indices, start, mid),
    right: buildBvh(tris, indices, mid, end),
    start,
    end,
  }
}

function boxDistSq(
  px: number,
  py: number,
  pz: number,
  node: BvhNode
): number {
  const dx = px < node.minX ? node.minX - px : px > node.maxX ? px - node.maxX : 0
  const dy = py < node.minY ? node.minY - py : py > node.maxY ? py - node.maxY : 0
  const dz = pz < node.minZ ? node.minZ - pz : pz > node.maxZ ? pz - node.maxZ : 0
  return dx * dx + dy * dy + dz * dz
}

function queryClosestDistSq(
  px: number,
  py: number,
  pz: number,
  node: BvhNode,
  tris: TriData[],
  indices: number[],
  bestSq: number
): number {
  if (boxDistSq(px, py, pz, node) >= bestSq) return bestSq
  if (!node.left || !node.right) {
    let cur = bestSq
    for (let i = node.start; i < node.end; i++) {
      const d = pointToTriangleDistSq(px, py, pz, tris[indices[i]])
      if (d < cur) cur = d
    }
    return cur
  }
  const dLeft = boxDistSq(px, py, pz, node.left)
  const dRight = boxDistSq(px, py, pz, node.right)
  let cur = bestSq
  if (dLeft < dRight) {
    if (dLeft < cur) cur = queryClosestDistSq(px, py, pz, node.left, tris, indices, cur)
    if (dRight < cur) cur = queryClosestDistSq(px, py, pz, node.right, tris, indices, cur)
  } else {
    if (dRight < cur) cur = queryClosestDistSq(px, py, pz, node.right, tris, indices, cur)
    if (dLeft < cur) cur = queryClosestDistSq(px, py, pz, node.left, tris, indices, cur)
  }
  return cur
}

function extractTriangles(geometry: THREE.BufferGeometry): TriData[] {
  const pos = geometry.getAttribute("position") as THREE.BufferAttribute | undefined
  if (!pos || pos.count < 3) return []
  const index = geometry.getIndex()
  const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3)
  const tris: TriData[] = []
  for (let i = 0; i < triCount; i++) {
    const i0 = index ? index.getX(i * 3) : i * 3
    const i1 = index ? index.getX(i * 3 + 1) : i * 3 + 1
    const i2 = index ? index.getX(i * 3 + 2) : i * 3 + 2
    const ax = pos.getX(i0), ay = pos.getY(i0), az = pos.getZ(i0)
    const bx = pos.getX(i1), by = pos.getY(i1), bz = pos.getZ(i1)
    const cx = pos.getX(i2), cy = pos.getY(i2), cz = pos.getZ(i2)
    tris.push({
      ax, ay, az, bx, by, bz, cx, cy, cz,
      minX: Math.min(ax, bx, cx),
      minY: Math.min(ay, by, cy),
      minZ: Math.min(az, bz, cz),
      maxX: Math.max(ax, bx, cx),
      maxY: Math.max(ay, by, cy),
      maxZ: Math.max(az, bz, cz),
      cenX: (ax + bx + cx) / 3,
      cenY: (ay + by + cy) / 3,
      cenZ: (az + bz + cz) / 3,
    })
  }
  return tris
}

function rayTriangleZHit(px: number, py: number, t: TriData): number | null {
  if (px < t.minX || px > t.maxX || py < t.minY || py > t.maxY) return null
  const v0x = t.bx - t.ax
  const v0y = t.by - t.ay
  const v1x = t.cx - t.ax
  const v1y = t.cy - t.ay
  const denom = v0x * v1y - v1x * v0y
  if (Math.abs(denom) < 1e-12) return null
  const inv = 1 / denom
  const qx = px - t.ax
  const qy = py - t.ay
  const u = (qx * v1y - v1x * qy) * inv
  const v = (v0x * qy - qx * v0y) * inv
  if (u < 0 || v < 0 || u + v > 1) return null
  return t.az + u * (t.bz - t.az) + v * (t.cz - t.az)
}

const CUBE_EDGES: readonly [number, number][] = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
]

/**
 * Builds a guaranteed-manifold, self-intersection-free inner core for `outer`
 * by evaluating a Signed Distance Field on a 3D grid and extracting the
 * `-wallThickness` isosurface via Surface Nets.
 */
export function buildSdfInnerCore(
  outer: THREE.BufferGeometry,
  wallThickness: number,
  maxGridDim = 56
): THREE.BufferGeometry | null {
  const tris = extractTriangles(outer)
  if (tris.length === 0) return null

  outer.computeBoundingBox()
  const bounds = outer.boundingBox
  if (!bounds || bounds.isEmpty()) return null

  const sizeX = bounds.max.x - bounds.min.x
  const sizeY = bounds.max.y - bounds.min.y
  const sizeZ = bounds.max.z - bounds.min.z
  const maxSpan = Math.max(sizeX, sizeY, sizeZ)
  if (!(maxSpan > 1e-4)) return null

  const voxelSize = maxSpan / maxGridDim
  const pad = voxelSize * 1.5
  const minX = bounds.min.x - pad
  const minY = bounds.min.y - pad
  const minZ = bounds.min.z - pad
  const nx = Math.max(12, Math.ceil((sizeX + pad * 2) / voxelSize) + 1)
  const ny = Math.max(12, Math.ceil((sizeY + pad * 2) / voxelSize) + 1)
  const nz = Math.max(12, Math.ceil((sizeZ + pad * 2) / voxelSize) + 1)

  const indices = Array.from({ length: tris.length }, (_, i) => i)
  const bvh = buildBvh(tris, indices, 0, tris.length)

  // Bin triangles into 2D (ix, iy) columns for fast Z-ray inside/outside test.
  const colTris: number[][] = Array.from({ length: nx * ny }, () => [])
  for (let ti = 0; ti < tris.length; ti++) {
    const t = tris[ti]
    const ix0 = Math.max(0, Math.floor((t.minX - minX) / voxelSize))
    const ix1 = Math.min(nx - 1, Math.ceil((t.maxX - minX) / voxelSize))
    const iy0 = Math.max(0, Math.floor((t.minY - minY) / voxelSize))
    const iy1 = Math.min(ny - 1, Math.ceil((t.maxY - minY) / voxelSize))
    for (let iy = iy0; iy <= iy1; iy++) {
      const row = iy * nx
      for (let ix = ix0; ix <= ix1; ix++) {
        colTris[row + ix].push(ti)
      }
    }
  }

  // Evaluate SDF shifted by +wallThickness so the target isosurface is at 0
  // (negative = inside core, positive = outside core).
  // Narrow-band cutoff + Z-column triangle inequality skip BVH queries far from the isosurface.
  const field = new Float32Array(nx * ny * nz)
  const strideY = nx
  const strideZ = nx * ny
  const hits: number[] = []
  const bandDist = Math.max(wallThickness, 0) + 2.5 * voxelSize
  const bandSq = bandDist * bandDist

  const rayJitterX = 1.37e-4 * voxelSize
  const rayJitterY = 2.93e-4 * voxelSize
  for (let iy = 0; iy < ny; iy++) {
    const py = minY + iy * voxelSize
    for (let ix = 0; ix < nx; ix++) {
      const px = minX + ix * voxelSize
      hits.length = 0
      const list = colTris[iy * nx + ix]
      for (let k = 0; k < list.length; k++) {
        const zHit = rayTriangleZHit(px + rayJitterX, py + rayJitterY, tris[list[k]])
        if (zHit !== null) hits.push(zHit)
      }
      hits.sort((a, b) => a - b)

      let hitIdx = 0
      let inside = false
      let prevDist = 0
      let hasPrev = false
      for (let iz = 0; iz < nz; iz++) {
        const pz = minZ + iz * voxelSize
        while (hitIdx < hits.length && hits[hitIdx] <= pz) {
          inside = !inside
          hitIdx++
        }
        let dist: number
        if (hasPrev && prevDist - voxelSize > bandDist) {
          // By triangle inequality this voxel is strictly farther than bandDist.
          dist = prevDist - voxelSize
        } else {
          const dSq = queryClosestDistSq(px, py, pz, bvh, tris, indices, bandSq)
          dist = dSq < bandSq ? Math.sqrt(dSq) : bandDist
        }
        prevDist = dist
        hasPrev = true
        const sdf = inside ? -dist : dist
        field[iz * strideZ + iy * strideY + ix] = sdf + wallThickness
      }
    }
  }

  // Surface Nets: 1 vertex per active cell, 1 quad per sign-changing grid edge.
  const cxCount = nx - 1
  const cyCount = ny - 1
  const czCount = nz - 1
  const cellVertex = new Int32Array(cxCount * cyCount * czCount).fill(-1)
  const vertices: number[] = []

  const cornerVals = new Float32Array(8)
  for (let iz = 0; iz < czCount; iz++) {
    for (let iy = 0; iy < cyCount; iy++) {
      for (let ix = 0; ix < cxCount; ix++) {
        let mask = 0
        for (let c = 0; c < 8; c++) {
          const dx = c & 1
          const dy = (c >> 1) & 1
          const dz = (c >> 2) & 1
          const val = field[(iz + dz) * strideZ + (iy + dy) * strideY + (ix + dx)]
          cornerVals[c] = val
          if (val < 0) mask |= 1 << c
        }
        if (mask === 0 || mask === 255) continue

        let sx = 0
        let sy = 0
        let sz = 0
        let crossings = 0
        for (let e = 0; e < 12; e++) {
          const [a, b] = CUBE_EDGES[e]
          const va = cornerVals[a]
          const vb = cornerVals[b]
          if ((va < 0) === (vb < 0)) continue
          const t = va / (va - vb)
          const ax = a & 1, ay = (a >> 1) & 1, az = (a >> 2) & 1
          const bx = b & 1, by = (b >> 1) & 1, bz = (b >> 2) & 1
          sx += ax + (bx - ax) * t
          sy += ay + (by - ay) * t
          sz += az + (bz - az) * t
          crossings++
        }
        if (crossings === 0) continue
        const inv = 1 / crossings
        const vIdx = vertices.length / 3
        vertices.push(
          minX + (ix + sx * inv) * voxelSize,
          minY + (iy + sy * inv) * voxelSize,
          minZ + (iz + sz * inv) * voxelSize
        )
        cellVertex[iz * cxCount * cyCount + iy * cxCount + ix] = vIdx
      }
    }
  }

  if (vertices.length < 9) return null

  const triIndices: number[] = []
  const cellAt = (x: number, y: number, z: number) =>
    cellVertex[z * cxCount * cyCount + y * cxCount + x]

  const emitQuad = (v0: number, v1: number, v2: number, v3: number, flip: boolean) => {
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) return
    if (flip) {
      triIndices.push(v0, v3, v2, v0, v2, v1)
    } else {
      triIndices.push(v0, v1, v2, v0, v2, v3)
    }
  }

  for (let iz = 1; iz < czCount; iz++) {
    for (let iy = 1; iy < cyCount; iy++) {
      for (let ix = 1; ix < cxCount; ix++) {
        const v0 = field[iz * strideZ + iy * strideY + ix]
        const vx = field[iz * strideZ + iy * strideY + (ix + 1)]
        if ((v0 < 0) !== (vx < 0)) {
          emitQuad(
            cellAt(ix, iy - 1, iz - 1),
            cellAt(ix, iy, iz - 1),
            cellAt(ix, iy, iz),
            cellAt(ix, iy - 1, iz),
            v0 >= 0
          )
        }
        const vy = field[iz * strideZ + (iy + 1) * strideY + ix]
        if ((v0 < 0) !== (vy < 0)) {
          emitQuad(
            cellAt(ix - 1, iy, iz - 1),
            cellAt(ix - 1, iy, iz),
            cellAt(ix, iy, iz),
            cellAt(ix, iy, iz - 1),
            v0 >= 0
          )
        }
        const vz = field[(iz + 1) * strideZ + iy * strideY + ix]
        if ((v0 < 0) !== (vz < 0)) {
          emitQuad(
            cellAt(ix - 1, iy - 1, iz),
            cellAt(ix, iy - 1, iz),
            cellAt(ix, iy, iz),
            cellAt(ix - 1, iy, iz),
            v0 >= 0
          )
        }
      }
    }
  }

  if (triIndices.length < 12) return null

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3))
  out.setIndex(triIndices)
  out.computeVertexNormals()
  out.computeBoundingBox()
  out.computeBoundingSphere()
  return out
}
