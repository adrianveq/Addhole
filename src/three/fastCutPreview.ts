import * as THREE from "three"
import { MeshBVH } from "three-mesh-bvh"
import { ensureMeshBvh } from "./meshBvh"
import {
  buildQuantizedTriTopology,
  fastConnectedComponentCount,
  type QuantizedTriTopology,
} from "./meshTopology"

/**
 * Threshold above which Curve/Line cut preview switches from full worker CSG
 * to the fast in-memory BVH + connected-component splitter.
 */
export const FAST_CUT_PREVIEW_MIN_TRIS = 25_000

const IDENTITY_MATRIX = new THREE.Matrix4()
const topologyCache = new WeakMap<THREE.BufferGeometry, QuantizedTriTopology>()

function getCachedTopology(
  geometry: THREE.BufferGeometry
): QuantizedTriTopology | null {
  let topo = topologyCache.get(geometry)
  if (!topo) {
    const built = buildQuantizedTriTopology(geometry)
    if (!built) return null
    topo = built
    topologyCache.set(geometry, topo)
  }
  return topo
}

/**
 * Safely disposes preview geometries. When a preview part shares vertex
 * attributes (`position`/`normal`/`color`) with the source mesh, detaches them
 * first so Three.js only frees the temporary preview index VBO.
 */
export function disposePreviewGeometries(geoms: THREE.BufferGeometry[]): void {
  for (const g of geoms) {
    if (g.userData?.sharedAttributes) {
      for (const name of Object.keys(g.attributes)) {
        g.deleteAttribute(name)
      }
    }
    g.dispose()
  }
}

function bboxVolume(geom: THREE.BufferGeometry): number {
  geom.computeBoundingBox()
  const bb = geom.boundingBox
  if (!bb || bb.isEmpty()) return 0
  return (bb.max.x - bb.min.x) * (bb.max.y - bb.min.y) * (bb.max.z - bb.min.z)
}

/**
 * Fast preview-only mesh split using BVH triangle-vs-triangle barrier marking
 * and cached quantized-topology BFS. Strictly respects the finite extent and
 * curvature of `cutterSurfaceGeo` — returns `[]` if the surface does not
 * actually sever the mesh into additional connected components.
 */
export function previewSplitDenseMeshBySurface(
  geometry: THREE.BufferGeometry,
  cutterSurfaceGeo: THREE.BufferGeometry
): THREE.BufferGeometry[] {
  const posAttr = geometry.getAttribute("position")
  if (!posAttr || posAttr.count < 3) return []

  const cutterPos = cutterSurfaceGeo.getAttribute("position")
  const cutterTriCount = cutterSurfaceGeo.index
    ? Math.floor(cutterSurfaceGeo.index.count / 3)
    : cutterPos
      ? Math.floor(cutterPos.count / 3)
      : 0
  if (!cutterPos || cutterTriCount < 1) return []

  const meshBvh = ensureMeshBvh(geometry)
  if (!meshBvh) return []

  const topo = getCachedTopology(geometry)
  if (!topo || topo.triCount < 2) return []

  const { triCount, weldedVertCount, triVerts, head, next } = topo
  const cutterBvh = new MeshBVH(cutterSurfaceGeo, {
    indirect: true,
    verbose: false,
  })

  const barrier = new Uint8Array(triCount)
  let barrierCount = 0
  meshBvh.bvhcast(cutterBvh, IDENTITY_MATRIX, {
    intersectsTriangles: (tri1, tri2, i1) => {
      const origIdx = meshBvh.resolveTriangleIndex(i1)
      if (barrier[origIdx]) return false
      if (tri1.intersectsTriangle(tri2)) {
        barrier[origIdx] = 1
        barrierCount++
      }
      return false
    },
  })

  if (barrierCount === 0) return []

  // Mark every welded vertex touching a barrier triangle so vertex-adjacency BFS
  // cannot leak across a seam edge or welded float32-epsilon vertex (e.g. z = ±1e-15).
  const barrierVert = new Uint8Array(weldedVertCount)
  for (let t = 0; t < triCount; t++) {
    if (!barrier[t]) continue
    const base = t * 3
    barrierVert[triVerts[base]] = 1
    barrierVert[triVerts[base + 1]] = 1
    barrierVert[triVerts[base + 2]] = 1
  }

  // BFS over non-barrier triangles without mutating cached `topo.head`
  const compId = new Int32Array(triCount).fill(-1)
  const vertVisited = new Uint8Array(weldedVertCount)
  const queue = new Int32Array(triCount)
  const rawCounts: number[] = []

  for (let start = 0; start < triCount; start++) {
    if (barrier[start] || compId[start] !== -1) continue
    const cid = rawCounts.length
    compId[start] = cid
    let count = 1
    let qHead = 0
    let qTail = 0
    queue[qTail++] = start

    while (qHead < qTail) {
      const cur = queue[qHead++]
      const base = cur * 3
      for (let k = 0; k < 3; k++) {
        const wid = triVerts[base + k]
        if (vertVisited[wid] || barrierVert[wid]) continue
        vertVisited[wid] = 1
        let corner = head[wid]
        while (corner !== -1) {
          const nb = (corner / 3) | 0
          if (!barrier[nb] && compId[nb] === -1) {
            compId[nb] = cid
            count++
            queue[qTail++] = nb
          }
          corner = next[corner]
        }
      }
    }
    rawCounts.push(count)
  }

  const rawToValid = new Int32Array(rawCounts.length).fill(-1)
  let validCompCount = 0
  for (let i = 0; i < rawCounts.length; i++) {
    if (rawCounts[i] >= 4) {
      rawToValid[i] = validCompCount++
    }
  }

  const origCompCount = Math.max(1, fastConnectedComponentCount(geometry))
  if (validCompCount < 2 || validCompCount <= origCompCount) return []

  const finalComp = new Int32Array(triCount).fill(-1)
  const finalCounts = new Int32Array(validCompCount)

  for (let t = 0; t < triCount; t++) {
    const raw = compId[t]
    if (raw !== -1) {
      const mapped = rawToValid[raw]
      if (mapped !== -1) {
        finalComp[t] = mapped
        finalCounts[mapped]++
      }
    }
  }

  // Assign barrier triangles and tiny (<4 tri) slivers by signed side relative
  // to the cutter plane (avoiding jagged sawtooth artifacts from arbitrary first-neighbor pickup).
  // Compute cutter best-fit plane normal & origin from its bounding/triangle normals.
  const cutterNormal = new THREE.Vector3()
  const cutterOrigin = new THREE.Vector3()
  const ca = new THREE.Vector3()
  const cb = new THREE.Vector3()
  const cc = new THREE.Vector3()
  const ce1 = new THREE.Vector3()
  const ce2 = new THREE.Vector3()
  const cn = new THREE.Vector3()
  const cutterIdx = cutterSurfaceGeo.index
  for (let t = 0; t < cutterTriCount; t++) {
    const i0 = cutterIdx ? cutterIdx.getX(t * 3) : t * 3
    const i1 = cutterIdx ? cutterIdx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = cutterIdx ? cutterIdx.getX(t * 3 + 2) : t * 3 + 2
    ca.fromBufferAttribute(cutterPos, i0)
    cb.fromBufferAttribute(cutterPos, i1)
    cc.fromBufferAttribute(cutterPos, i2)
    cutterOrigin.add(ca).add(cb).add(cc)
    ce1.subVectors(cb, ca)
    ce2.subVectors(cc, ca)
    cn.crossVectors(ce1, ce2)
    // Keep normals consistently oriented before summing
    if (cutterNormal.lengthSq() > 1e-12 && cn.dot(cutterNormal) < 0) cn.negate()
    cutterNormal.add(cn)
  }
  cutterOrigin.divideScalar(cutterTriCount * 3)
  const hasPlane = cutterNormal.lengthSq() > 1e-10
  if (hasPlane) cutterNormal.normalize()

  const srcIndex = geometry.index?.array
  const compSideSum = new Float64Array(validCompCount)
  const compSideCnt = new Int32Array(validCompCount)
  if (hasPlane) {
    for (let t = 0; t < triCount; t++) {
      const c = finalComp[t]
      if (c === -1) continue
      const t3 = t * 3
      const vi = srcIndex ? srcIndex[t3] : t3
      const d =
        (posAttr.getX(vi) - cutterOrigin.x) * cutterNormal.x +
        (posAttr.getY(vi) - cutterOrigin.y) * cutterNormal.y +
        (posAttr.getZ(vi) - cutterOrigin.z) * cutterNormal.z
      compSideSum[c] += d
      compSideCnt[c]++
    }
  }
  const posComp = (() => {
    let best = -1
    let bestVal = -Infinity
    for (let c = 0; c < validCompCount; c++) {
      const avg = compSideCnt[c] > 0 ? compSideSum[c] / compSideCnt[c] : 0
      if (avg > bestVal) {
        bestVal = avg
        best = c
      }
    }
    return best
  })()
  const negComp = (() => {
    let best = -1
    let bestVal = Infinity
    for (let c = 0; c < validCompCount; c++) {
      const avg = compSideCnt[c] > 0 ? compSideSum[c] / compSideCnt[c] : 0
      if (avg < bestVal) {
        bestVal = avg
        best = c
      }
    }
    return best
  })()

  for (let t = 0; t < triCount; t++) {
    if (finalComp[t] !== -1) continue
    const t3 = t * 3
    let chosen = -1

    // Collect valid adjacent components first so disjoint islands keep their own cluster
    let adjPos = -1
    let adjNeg = -1
    for (let k = 0; k < 3; k++) {
      const wid = triVerts[t3 + k]
      let corner = head[wid]
      while (corner !== -1) {
        const nb = (corner / 3) | 0
        const nbComp = finalComp[nb]
        if (nbComp !== -1) {
          if (nbComp === posComp) adjPos = nbComp
          else if (nbComp === negComp) adjNeg = nbComp
          else if (chosen === -1) chosen = nbComp
        }
        corner = next[corner]
      }
    }

    if (hasPlane && (adjPos !== -1 || adjNeg !== -1)) {
      if (adjPos !== -1 && adjNeg !== -1) {
        const i0 = srcIndex ? srcIndex[t3] : t3
        const i1 = srcIndex ? srcIndex[t3 + 1] : t3 + 1
        const i2 = srcIndex ? srcIndex[t3 + 2] : t3 + 2
        const cx = (posAttr.getX(i0) + posAttr.getX(i1) + posAttr.getX(i2)) / 3
        const cy = (posAttr.getY(i0) + posAttr.getY(i1) + posAttr.getY(i2)) / 3
        const cz = (posAttr.getZ(i0) + posAttr.getZ(i1) + posAttr.getZ(i2)) / 3
        const side =
          (cx - cutterOrigin.x) * cutterNormal.x +
          (cy - cutterOrigin.y) * cutterNormal.y +
          (cz - cutterOrigin.z) * cutterNormal.z
        chosen = side >= 0 ? adjPos : adjNeg
      } else {
        chosen = adjPos !== -1 ? adjPos : adjNeg
      }
    } else if (chosen === -1) {
      chosen = adjPos !== -1 ? adjPos : adjNeg !== -1 ? adjNeg : 0
    }

    finalComp[t] = chosen
    finalCounts[chosen]++
  }

  const normalAttr = geometry.getAttribute("normal")
  const colorAttr = geometry.getAttribute("color")

  const partIndexBuffers = Array.from(
    { length: validCompCount },
    (_, c) => new Uint32Array(finalCounts[c] * 3)
  )
  const writePos = new Int32Array(validCompCount)
  const minX = new Float64Array(validCompCount).fill(Infinity)
  const minY = new Float64Array(validCompCount).fill(Infinity)
  const minZ = new Float64Array(validCompCount).fill(Infinity)
  const maxX = new Float64Array(validCompCount).fill(-Infinity)
  const maxY = new Float64Array(validCompCount).fill(-Infinity)
  const maxZ = new Float64Array(validCompCount).fill(-Infinity)

  for (let t = 0; t < triCount; t++) {
    const c = finalComp[t]
    const dst = partIndexBuffers[c]
    let ptr = writePos[c]
    const t3 = t * 3
    for (let k = 0; k < 3; k++) {
      const vi = srcIndex ? srcIndex[t3 + k] : t3 + k
      dst[ptr++] = vi
      const x = posAttr.getX(vi)
      const y = posAttr.getY(vi)
      const z = posAttr.getZ(vi)
      if (x < minX[c]) minX[c] = x
      if (y < minY[c]) minY[c] = y
      if (z < minZ[c]) minZ[c] = z
      if (x > maxX[c]) maxX[c] = x
      if (y > maxY[c]) maxY[c] = y
      if (z > maxZ[c]) maxZ[c] = z
    }
    writePos[c] = ptr
  }

  const parts: THREE.BufferGeometry[] = []
  for (let c = 0; c < validCompCount; c++) {
    if (finalCounts[c] === 0) continue
    const partGeo = new THREE.BufferGeometry()
    partGeo.setAttribute("position", posAttr)
    if (normalAttr) partGeo.setAttribute("normal", normalAttr)
    if (colorAttr) partGeo.setAttribute("color", colorAttr)
    partGeo.setIndex(new THREE.BufferAttribute(partIndexBuffers[c], 1))
    partGeo.boundingBox = new THREE.Box3(
      new THREE.Vector3(minX[c], minY[c], minZ[c]),
      new THREE.Vector3(maxX[c], maxY[c], maxZ[c])
    )
    partGeo.boundingSphere = partGeo.boundingBox.getBoundingSphere(new THREE.Sphere())
    partGeo.computeBoundingBox = () => {}
    partGeo.computeBoundingSphere = () => {}
    partGeo.userData = { sharedAttributes: true }
    parts.push(partGeo)
  }

  parts.sort((a, b) => bboxVolume(b) - bboxVolume(a))
  return parts
}
