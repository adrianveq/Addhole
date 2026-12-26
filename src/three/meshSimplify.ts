import * as THREE from "three"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"

/**
 * Symmetric 4x4 quadric matrix stored as 10 floats:
 * [q00, q01, q02, q03, q11, q12, q13, q22, q23, q33]
 */
function addPlaneQuadric(
  q: Float64Array,
  vOffset: number,
  a: number,
  b: number,
  c: number,
  d: number,
  weight = 1
): void {
  const o = vOffset * 10
  q[o + 0] += weight * a * a
  q[o + 1] += weight * a * b
  q[o + 2] += weight * a * c
  q[o + 3] += weight * a * d
  q[o + 4] += weight * b * b
  q[o + 5] += weight * b * c
  q[o + 6] += weight * b * d
  q[o + 7] += weight * c * c
  q[o + 8] += weight * c * d
  q[o + 9] += weight * d * d
}

function evaluateQuadric(
  q0: Float64Array,
  i0: number,
  i1: number,
  x: number,
  y: number,
  z: number
): number {
  const o0 = i0 * 10
  const o1 = i1 * 10
  const q00 = q0[o0 + 0] + q0[o1 + 0]
  const q01 = q0[o0 + 1] + q0[o1 + 1]
  const q02 = q0[o0 + 2] + q0[o1 + 2]
  const q03 = q0[o0 + 3] + q0[o1 + 3]
  const q11 = q0[o0 + 4] + q0[o1 + 4]
  const q12 = q0[o0 + 5] + q0[o1 + 5]
  const q13 = q0[o0 + 6] + q0[o1 + 6]
  const q22 = q0[o0 + 7] + q0[o1 + 7]
  const q23 = q0[o0 + 8] + q0[o1 + 8]
  const q33 = q0[o0 + 9] + q0[o1 + 9]
  return (
    q00 * x * x +
    2 * q01 * x * y +
    2 * q02 * x * z +
    2 * q03 * x +
    q11 * y * y +
    2 * q12 * y * z +
    2 * q13 * y +
    q22 * z * z +
    2 * q23 * z +
    q33
  )
}

function computeOptimalCollapse(
  q: Float64Array,
  pos: Float64Array,
  i0: number,
  i1: number,
  outPos: [number, number, number]
): number {
  const o0 = i0 * 10
  const o1 = i1 * 10
  const a00 = q[o0 + 0] + q[o1 + 0]
  const a01 = q[o0 + 1] + q[o1 + 1]
  const a02 = q[o0 + 2] + q[o1 + 2]
  const b0 = -(q[o0 + 3] + q[o1 + 3])
  const a11 = q[o0 + 4] + q[o1 + 4]
  const a12 = q[o0 + 5] + q[o1 + 5]
  const b1 = -(q[o0 + 6] + q[o1 + 6])
  const a22 = q[o0 + 7] + q[o1 + 7]
  const b2 = -(q[o0 + 8] + q[o1 + 8])

  const det =
    a00 * (a11 * a22 - a12 * a12) -
    a01 * (a01 * a22 - a12 * a02) +
    a02 * (a01 * a12 - a11 * a02)

  if (Math.abs(det) > 1e-12) {
    const invDet = 1 / det
    const x =
      (b0 * (a11 * a22 - a12 * a12) -
        a01 * (b1 * a22 - a12 * b2) +
        a02 * (b1 * a12 - a11 * b2)) *
      invDet
    const y =
      (a00 * (b1 * a22 - a12 * b2) -
        b0 * (a01 * a22 - a12 * a02) +
        a02 * (a01 * b2 - b1 * a02)) *
      invDet
    const z =
      (a00 * (a11 * b2 - b1 * a12) -
        a01 * (a01 * b2 - b1 * a02) +
        b0 * (a01 * a12 - a11 * a02)) *
      invDet

    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
      outPos[0] = x
      outPos[1] = y
      outPos[2] = z
      return Math.max(0, evaluateQuadric(q, i0, i1, x, y, z))
    }
  }

  // Fallback: pick best of v0, v1, midpoint
  const x0 = pos[i0 * 3]
  const y0 = pos[i0 * 3 + 1]
  const z0 = pos[i0 * 3 + 2]
  const x1 = pos[i1 * 3]
  const y1 = pos[i1 * 3 + 1]
  const z1 = pos[i1 * 3 + 2]
  const xm = 0.5 * (x0 + x1)
  const ym = 0.5 * (y0 + y1)
  const zm = 0.5 * (z0 + z1)

  const e0 = evaluateQuadric(q, i0, i1, x0, y0, z0)
  const e1 = evaluateQuadric(q, i0, i1, x1, y1, z1)
  const em = evaluateQuadric(q, i0, i1, xm, ym, zm)

  if (em <= e0 && em <= e1) {
    outPos[0] = xm
    outPos[1] = ym
    outPos[2] = zm
    return Math.max(0, em)
  }
  if (e0 <= e1) {
    outPos[0] = x0
    outPos[1] = y0
    outPos[2] = z0
    return Math.max(0, e0)
  }
  outPos[0] = x1
  outPos[1] = y1
  outPos[2] = z1
  return Math.max(0, e1)
}

interface HeapEntry {
  cost: number
  v0: number
  v1: number
  gen0: number
  gen1: number
}

class MinHeap {
  private data: HeapEntry[] = []

  get size(): number {
    return this.data.length
  }

  push(entry: HeapEntry): void {
    const arr = this.data
    arr.push(entry)
    let i = arr.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (arr[p].cost <= arr[i].cost) break
      const tmp = arr[p]
      arr[p] = arr[i]
      arr[i] = tmp
      i = p
    }
  }

  pop(): HeapEntry | undefined {
    const arr = this.data
    if (arr.length === 0) return undefined
    const top = arr[0]
    const last = arr.pop()!
    if (arr.length > 0) {
      arr[0] = last
      let i = 0
      const n = arr.length
      while (true) {
        let smallest = i
        const l = i * 2 + 1
        const r = l + 1
        if (l < n && arr[l].cost < arr[smallest].cost) smallest = l
        if (r < n && arr[r].cost < arr[smallest].cost) smallest = r
        if (smallest === i) break
        const tmp = arr[i]
        arr[i] = arr[smallest]
        arr[smallest] = tmp
        i = smallest
      }
    }
    return top
  }
}

/**
 * Fast O(N log N) Quadric Error Metrics (QEM) mesh simplifier.
 * Replaces Three.js SimplifyModifier which is O(N^2) and can hang on dense meshes.
 */
export function simplifyMeshQEM(
  rawGeom: THREE.BufferGeometry,
  reductionRatio: number,
  onProgress?: (fraction: number, stage?: string) => void
): THREE.BufferGeometry {
  let lastReportAt = 0
  let lastStage = ""
  const report = (fraction: number, stage?: string, force = false) => {
    if (!onProgress) return
    const now = typeof performance !== "undefined" ? performance.now() : Date.now()
    if (!force && stage === lastStage && now - lastReportAt < 90) return
    lastReportAt = now
    lastStage = stage ?? ""
    onProgress(Math.max(0, Math.min(1, fraction)), stage)
  }

  report(0.02, "Welding vertices", true)
  let welded = rawGeom.clone()
  for (const key of Object.keys(welded.attributes)) {
    if (key !== "position") welded.deleteAttribute(key)
  }
  welded = mergeVertices(welded, 1e-4)

  const posAttr = welded.getAttribute("position")
  const indexAttr = welded.getIndex()
  if (!posAttr || !indexAttr) {
    welded.dispose()
    return rawGeom.clone()
  }

  const numVerts = posAttr.count
  const numTris = Math.floor(indexAttr.count / 3)
  if (numTris <= 12) {
    welded.dispose()
    return rawGeom.clone()
  }

  const targetTris = Math.max(12, Math.floor(numTris * (1 - reductionRatio)))
  report(0.1, "Building quadrics", true)

  const pos = new Float64Array(numVerts * 3)
  for (let i = 0; i < numVerts; i++) {
    pos[i * 3] = posAttr.getX(i)
    pos[i * 3 + 1] = posAttr.getY(i)
    pos[i * 3 + 2] = posAttr.getZ(i)
  }

  const tris = new Int32Array(numTris * 3)
  for (let i = 0; i < numTris * 3; i++) {
    tris[i] = indexAttr.getX(i)
  }
  welded.dispose()

  const triDeleted = new Uint8Array(numTris)
  const vertDeleted = new Uint8Array(numVerts)
  const vertGen = new Int32Array(numVerts)
  const quadrics = new Float64Array(numVerts * 10)

  // Vertex -> incident triangle indices
  const vertTris: number[][] = Array.from({ length: numVerts }, () => [])
  // Edge count for boundary detection
  const edgeCount = new Map<number, number>()
  const edgeKey = (a: number, b: number) =>
    a < b ? a * 4294967296 + b : b * 4294967296 + a

  for (let t = 0; t < numTris; t++) {
    const i0 = tris[t * 3]
    const i1 = tris[t * 3 + 1]
    const i2 = tris[t * 3 + 2]
    if (i0 === i1 || i1 === i2 || i2 === i0) {
      triDeleted[t] = 1
      continue
    }

    vertTris[i0].push(t)
    vertTris[i1].push(t)
    vertTris[i2].push(t)

    const k01 = edgeKey(i0, i1)
    const k12 = edgeKey(i1, i2)
    const k20 = edgeKey(i2, i0)
    edgeCount.set(k01, (edgeCount.get(k01) ?? 0) + 1)
    edgeCount.set(k12, (edgeCount.get(k12) ?? 0) + 1)
    edgeCount.set(k20, (edgeCount.get(k20) ?? 0) + 1)

    const x0 = pos[i0 * 3], y0 = pos[i0 * 3 + 1], z0 = pos[i0 * 3 + 2]
    const x1 = pos[i1 * 3], y1 = pos[i1 * 3 + 1], z1 = pos[i1 * 3 + 2]
    const x2 = pos[i2 * 3], y2 = pos[i2 * 3 + 1], z2 = pos[i2 * 3 + 2]

    const ux = x1 - x0, uy = y1 - y0, uz = z1 - z0
    const vx = x2 - x0, vy = y2 - y0, vz = z2 - z0
    let nx = uy * vz - uz * vy
    let ny = uz * vx - ux * vz
    let nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz)
    if (len > 1e-12) {
      nx /= len
      ny /= len
      nz /= len
      const d = -(nx * x0 + ny * y0 + nz * z0)
      addPlaneQuadric(quadrics, i0, nx, ny, nz, d)
      addPlaneQuadric(quadrics, i1, nx, ny, nz, d)
      addPlaneQuadric(quadrics, i2, nx, ny, nz, d)
    }
  }

  // Add boundary-preservation quadrics
  for (let t = 0; t < numTris; t++) {
    if (triDeleted[t]) continue
    const idx = [tris[t * 3], tris[t * 3 + 1], tris[t * 3 + 2]]
    const x0 = pos[idx[0] * 3], y0 = pos[idx[0] * 3 + 1], z0 = pos[idx[0] * 3 + 2]
    const x1 = pos[idx[1] * 3], y1 = pos[idx[1] * 3 + 1], z1 = pos[idx[1] * 3 + 2]
    const x2 = pos[idx[2] * 3], y2 = pos[idx[2] * 3 + 1], z2 = pos[idx[2] * 3 + 2]
    const tnx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0)
    const tny = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0)
    const tnz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0)
    const tlen = Math.hypot(tnx, tny, tnz)
    if (tlen <= 1e-12) continue

    for (let e = 0; e < 3; e++) {
      const a = idx[e]
      const b = idx[(e + 1) % 3]
      if (edgeCount.get(edgeKey(a, b)) === 1) {
        const ex = pos[b * 3] - pos[a * 3]
        const ey = pos[b * 3 + 1] - pos[a * 3 + 1]
        const ez = pos[b * 3 + 2] - pos[a * 3 + 2]
        let bnx = ey * tnz - ez * tny
        let bny = ez * tnx - ex * tnz
        let bnz = ex * tny - ey * tnx
        const blen = Math.hypot(bnx, bny, bnz)
        if (blen > 1e-12) {
          bnx /= blen
          bny /= blen
          bnz /= blen
          const bd = -(bnx * pos[a * 3] + bny * pos[a * 3 + 1] + bnz * pos[a * 3 + 2])
          addPlaneQuadric(quadrics, a, bnx, bny, bnz, bd, 10)
          addPlaneQuadric(quadrics, b, bnx, bny, bnz, bd, 10)
        }
      }
    }
  }

  const heap = new MinHeap()
  const tmpPos: [number, number, number] = [0, 0, 0]

  report(0.2, "Indexing edges", true)
  for (const key of edgeCount.keys()) {
    const v0 = Math.floor(key / 4294967296)
    const v1 = key - v0 * 4294967296
    const cost = computeOptimalCollapse(quadrics, pos, v0, v1, tmpPos)
    heap.push({ cost, v0, v1, gen0: 0, gen1: 0 })
  }

  let currentTris = numTris
  const willFlipNormal = (vIdx: number, otherIdx: number, nx: number, ny: number, nz: number): boolean => {
    const list = vertTris[vIdx]
    for (let k = 0; k < list.length; k++) {
      const t = list[k]
      if (triDeleted[t]) continue
      const a = tris[t * 3]
      const b = tris[t * 3 + 1]
      const c = tris[t * 3 + 2]
      if (a === otherIdx || b === otherIdx || c === otherIdx) continue

      // Old normal
      const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2]
      const bx = pos[b * 3], by = pos[b * 3 + 1], bz = pos[b * 3 + 2]
      const cx = pos[c * 3], cy = pos[c * 3 + 1], cz = pos[c * 3 + 2]
      const onx = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
      const ony = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
      const onz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)

      // New normal with vIdx moved to (nx, ny, nz)
      const nax = a === vIdx ? nx : ax, nay = a === vIdx ? ny : ay, naz = a === vIdx ? nz : az
      const nbx = b === vIdx ? nx : bx, nby = b === vIdx ? ny : by, nbz = b === vIdx ? nz : bz
      const ncx = c === vIdx ? nx : cx, ncy = c === vIdx ? ny : cy, ncz = c === vIdx ? nz : cz
      const nnx = (nby - nay) * (ncz - naz) - (nbz - naz) * (ncy - nay)
      const nny = (nbz - naz) * (ncx - nax) - (nbx - nax) * (ncz - naz)
      const nnz = (nbx - nax) * (ncy - nay) - (nby - nay) * (ncx - nax)

      const dot = onx * nnx + ony * nny + onz * nnz
      if (dot <= 0) return true
    }
    return false
  }

  const totalToRemove = Math.max(1, numTris - targetTris)
  report(0.25, "Collapsing edges", true)
  while (currentTris > targetTris && heap.size > 0) {
    const entry = heap.pop()!
    const { v0, v1, gen0, gen1 } = entry
    if (vertDeleted[v0] || vertDeleted[v1]) continue
    if (vertGen[v0] !== gen0 || vertGen[v1] !== gen1) continue

    computeOptimalCollapse(quadrics, pos, v0, v1, tmpPos)
    const [nx, ny, nz] = tmpPos

    if (willFlipNormal(v0, v1, nx, ny, nz) || willFlipNormal(v1, v0, nx, ny, nz)) {
      continue
    }

    // Collapse v1 into v0
    pos[v0 * 3] = nx
    pos[v0 * 3 + 1] = ny
    pos[v0 * 3 + 2] = nz
    const o0 = v0 * 10
    const o1 = v1 * 10
    for (let k = 0; k < 10; k++) {
      quadrics[o0 + k] += quadrics[o1 + k]
    }
    vertDeleted[v1] = 1
    vertGen[v0]++

    // Update triangles incident to v1
    const v1List = vertTris[v1]
    for (let k = 0; k < v1List.length; k++) {
      const t = v1List[k]
      if (triDeleted[t]) continue
      const base = t * 3
      let hasV0 = false
      for (let j = 0; j < 3; j++) {
        if (tris[base + j] === v0) hasV0 = true
        if (tris[base + j] === v1) tris[base + j] = v0
      }
      if (hasV0) {
        triDeleted[t] = 1
        currentTris--
      } else {
        vertTris[v0].push(t)
      }
    }
    vertTris[v1] = []

    // Push updated edges incident to v0
    const neighbors = new Set<number>()
    const v0List = vertTris[v0]
    for (let k = 0; k < v0List.length; k++) {
      const t = v0List[k]
      if (triDeleted[t]) continue
      for (let j = 0; j < 3; j++) {
        const nb = tris[t * 3 + j]
        if (nb !== v0 && !vertDeleted[nb]) neighbors.add(nb)
      }
    }

    for (const nb of neighbors) {
      const a = v0 < nb ? v0 : nb
      const b = v0 < nb ? nb : v0
      const cost = computeOptimalCollapse(quadrics, pos, a, b, tmpPos)
      heap.push({ cost, v0: a, v1: b, gen0: vertGen[a], gen1: vertGen[b] })
    }

    const done = (numTris - currentTris) / totalToRemove
    report(0.25 + Math.max(0, Math.min(1, done)) * 0.65, "Collapsing edges")
  }

  report(0.92, "Rebuilding mesh", true)
  // Build non-indexed output BufferGeometry
  const outPositions = new Float32Array(currentTris * 9)
  let ptr = 0
  for (let t = 0; t < numTris; t++) {
    if (triDeleted[t]) continue
    const a = tris[t * 3]
    const b = tris[t * 3 + 1]
    const c = tris[t * 3 + 2]
    if (a === b || b === c || c === a) continue
    outPositions[ptr++] = pos[a * 3]
    outPositions[ptr++] = pos[a * 3 + 1]
    outPositions[ptr++] = pos[a * 3 + 2]
    outPositions[ptr++] = pos[b * 3]
    outPositions[ptr++] = pos[b * 3 + 1]
    outPositions[ptr++] = pos[b * 3 + 2]
    outPositions[ptr++] = pos[c * 3]
    outPositions[ptr++] = pos[c * 3 + 1]
    outPositions[ptr++] = pos[c * 3 + 2]
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(outPositions.subarray(0, ptr), 3))
  out.computeVertexNormals()
  return out
}
