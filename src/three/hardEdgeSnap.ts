import * as THREE from "three"

const HARD_EDGE_THRESHOLD_DEG = 22
// Dense organic sculpts/scans (>25k tris) lack clean CAD creases; skipping avoids main-thread stalls
const MAX_CACHED_TRIANGLES = 25_000

const hardEdgeCache = new WeakMap<THREE.BufferGeometry, Float32Array | null>()

/**
 * Lazily extracts sharp crease edge segments (pairs of xyz endpoints) for a BufferGeometry
 * using Three.js `EdgesGeometry`, cached in a WeakMap so it runs at most once per mesh.
 */
export function getHardEdgeSegments(
  geometry: THREE.BufferGeometry
): Float32Array | null {
  if (hardEdgeCache.has(geometry)) {
    return hardEdgeCache.get(geometry) ?? null
  }

  const pos = geometry.getAttribute("position")
  const triCount = geometry.index
    ? Math.floor(geometry.index.count / 3)
    : pos
      ? Math.floor(pos.count / 3)
      : 0

  if (!pos || triCount < 1 || triCount > MAX_CACHED_TRIANGLES) {
    hardEdgeCache.set(geometry, null)
    return null
  }

  const edges = new THREE.EdgesGeometry(geometry, HARD_EDGE_THRESHOLD_DEG)
  const edgePos = edges.getAttribute("position")
  const arr =
    edgePos && edgePos.count >= 2
      ? Float32Array.from(edgePos.array as ArrayLike<number>)
      : null
  edges.dispose()

  hardEdgeCache.set(geometry, arr)
  return arr
}

function quantKey(x: number, y: number, z: number): string {
  const s = 50 // 0.02 mm quantization handles post-CSG float32 seams cleanly
  return `${Math.round(x * s)},${Math.round(y * s)},${Math.round(z * s)}`
}

export interface HardEdgeLoopMatch {
  /** Ordered 3D vertices along the snapped hard-edge crease loop. */
  loopPoints: THREE.Vector3[]
  /** Best-fit normal of the snapped crease loop. */
  normal: THREE.Vector3
  /** Centroid of the snapped crease loop. */
  center: THREE.Vector3
  /** True when the hard-edge ring is fully closed. */
  isClosed: boolean
}

interface SharpEdgeInfo {
  a: number
  b: number
  dihedralRad: number
  /** +1 = convex ridge, -1 = concave valley (collar/neck crease!) */
  sign: number
  length: number
}

interface SharpEdgeGraph {
  vertices: THREE.Vector3[]
  edges: SharpEdgeInfo[]
  /** For each vertex index, indices into `edges`. */
  vertEdges: number[][]
}

const sharpEdgeGraphCache = new WeakMap<THREE.BufferGeometry, SharpEdgeGraph | null>()
const SHARP_MIN_DIHEDRAL_RAD = THREE.MathUtils.degToRad(32)
const SHARP_MAX_DIHEDRAL_RAD = THREE.MathUtils.degToRad(170)

function getSharpEdgeGraph(geometry: THREE.BufferGeometry): SharpEdgeGraph | null {
  if (sharpEdgeGraphCache.has(geometry)) {
    return sharpEdgeGraphCache.get(geometry) ?? null
  }
  const pos = geometry.getAttribute("position")
  const idx = geometry.index
  const triCount = idx ? Math.floor(idx.count / 3) : pos ? Math.floor(pos.count / 3) : 0
  if (!pos || triCount < 4 || triCount > MAX_CACHED_TRIANGLES) {
    sharpEdgeGraphCache.set(geometry, null)
    return null
  }

  const vertices: THREE.Vector3[] = []
  const vertEdges: number[][] = []
  const keyToVert = new Map<string, number>()

  const getVert = (x: number, y: number, z: number): number => {
    const k = quantKey(x, y, z)
    const found = keyToVert.get(k)
    if (found !== undefined) return found
    const id = vertices.length
    vertices.push(new THREE.Vector3(x, y, z))
    vertEdges.push([])
    keyToVert.set(k, id)
    return id
  }

  type EdgeFace = { a: number; b: number; normal: THREE.Vector3; centroid: THREE.Vector3 }
  const edgeFaces = new Map<string, EdgeFace[]>()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2

    const a = getVert(pos.getX(i0), pos.getY(i0), pos.getZ(i0))
    const b = getVert(pos.getX(i1), pos.getY(i1), pos.getZ(i1))
    const c = getVert(pos.getX(i2), pos.getY(i2), pos.getZ(i2))
    if (a === b || b === c || c === a) continue

    const pa = vertices[a]
    const pb = vertices[b]
    const pc = vertices[c]
    e1.subVectors(pb, pa)
    e2.subVectors(pc, pa)
    const normal = new THREE.Vector3().crossVectors(e1, e2)
    if (normal.lengthSq() < 1e-12) continue
    normal.normalize()
    const centroid = new THREE.Vector3(
      (pa.x + pb.x + pc.x) / 3,
      (pa.y + pb.y + pc.y) / 3,
      (pa.z + pb.z + pc.z) / 3
    )

    const triEdges: Array<[number, number]> = [
      [a, b],
      [b, c],
      [c, a],
    ]
    for (const [u, v] of triEdges) {
      const ek = u < v ? `${u}_${v}` : `${v}_${u}`
      let list = edgeFaces.get(ek)
      if (!list) {
        list = []
        edgeFaces.set(ek, list)
      }
      if (list.length < 2) {
        list.push({ a: u < v ? u : v, b: u < v ? v : u, normal, centroid })
      }
    }
  }

  const edges: SharpEdgeInfo[] = []
  for (const list of edgeFaces.values()) {
    if (list.length !== 2) continue
    const f0 = list[0]
    const f1 = list[1]
    const dot = Math.max(-1, Math.min(1, f0.normal.dot(f1.normal)))
    const dihedralRad = Math.acos(dot)
    if (dihedralRad < SHARP_MIN_DIHEDRAL_RAD || dihedralRad > SHARP_MAX_DIHEDRAL_RAD) {
      continue
    }
    const pa = vertices[f0.a]
    const pb = vertices[f0.b]
    const length = pa.distanceTo(pb)
    if (length < 1e-5) continue
    // Convex vs concave sign: dot(f1.centroid - f0.centroid, f0.normal) < 0 => convex
    const diff = new THREE.Vector3().subVectors(f1.centroid, f0.centroid)
    const sign = diff.dot(f0.normal) >= 0 ? -1 : 1
    const ei = edges.length
    edges.push({ a: f0.a, b: f0.b, dihedralRad, sign, length })
    vertEdges[f0.a].push(ei)
    vertEdges[f0.b].push(ei)
  }

  const graph: SharpEdgeGraph = { vertices, edges, vertEdges }
  sharpEdgeGraphCache.set(geometry, graph)
  return graph
}

/**
 * Traces a real sharp-edge loop (like a 90° neck/collar seam or head/neck crease)
 * starting directly from the sharpest crease edge within `maxDistLocal` of `hitLocal`.
 * Uses dihedral angle + concavity sign + tangent continuity to stay locked on the crease.
 */
export function traceSharpEdgeLoopNearPoint(
  geometry: THREE.BufferGeometry,
  hitLocal: THREE.Vector3,
  maxDistLocal: number
): HardEdgeLoopMatch | null {
  const graph = getSharpEdgeGraph(geometry)
  if (!graph || graph.edges.length < 3) return null

  const maxDistSq = maxDistLocal * maxDistLocal
  let seedIdx = -1
  let bestSeedScore = Infinity

  for (let i = 0; i < graph.edges.length; i++) {
    const e = graph.edges[i]
    const pa = graph.vertices[e.a]
    const pb = graph.vertices[e.b]
    const abx = pb.x - pa.x
    const aby = pb.y - pa.y
    const abz = pb.z - pa.z
    const lenSq = abx * abx + aby * aby + abz * abz
    let t = 0
    if (lenSq > 1e-10) {
      t = Math.max(
        0,
        Math.min(
          1,
          ((hitLocal.x - pa.x) * abx +
            (hitLocal.y - pa.y) * aby +
            (hitLocal.z - pa.z) * abz) /
            lenSq
        )
      )
    }
    const dx = hitLocal.x - (pa.x + t * abx)
    const dy = hitLocal.y - (pa.y + t * aby)
    const dz = hitLocal.z - (pa.z + t * abz)
    const distSq = dx * dx + dy * dy + dz * dz
    if (distSq > maxDistSq) continue
    // Strongly prefer sharper creases (e.g. 90° collar over 40° low-poly facet)
    const sharpnessWeight = Math.max(0.25, 1 - (e.dihedralRad / Math.PI) * 0.65)
    const score = distSq * sharpnessWeight
    if (score < bestSeedScore) {
      bestSeedScore = score
      seedIdx = i
    }
  }

  if (seedIdx === -1) return null
  const seed = graph.edges[seedIdx]

  const walk = (startVert: number, prevVert: number, stopVert: number, usedEdges: Set<number>) => {
    const chain: number[] = []
    let cur = startVert
    let prev = prevVert
    const prevDir = new THREE.Vector3()
    const candDir = new THREE.Vector3()

    for (let step = 0; step < 256; step++) {
      prevDir.subVectors(graph.vertices[cur], graph.vertices[prev]).normalize()
      const incident = graph.vertEdges[cur]
      let bestEdge = -1
      let bestNext = -1
      let bestScore = -Infinity

      for (const ei of incident) {
        if (usedEdges.has(ei)) continue
        const edge = graph.edges[ei]
        const nextV = edge.a === cur ? edge.b : edge.a
        candDir.subVectors(graph.vertices[nextV], graph.vertices[cur]).normalize()
        const straight = candDir.dot(prevDir) // [-1, 1], want closest to +1
        // Reject sharp hairpin reversals
        if (straight < -0.35) continue
        const signMatch = edge.sign === seed.sign ? 0.55 : 0
        const dihedralMatch = 1 - Math.abs(edge.dihedralRad - seed.dihedralRad) / Math.PI
        const sharpnessBonus = edge.dihedralRad / Math.PI
        const score = straight * 1.4 + signMatch + dihedralMatch * 0.5 + sharpnessBonus * 0.45
        if (score > bestScore) {
          bestScore = score
          bestEdge = ei
          bestNext = nextV
        }
      }

      if (bestEdge === -1) break
      usedEdges.add(bestEdge)
      if (
        bestNext === stopVert ||
        graph.vertices[bestNext].distanceTo(graph.vertices[stopVert]) < 0.08
      ) {
        return { chain, closed: true }
      }
      chain.push(bestNext)
      prev = cur
      cur = bestNext
    }
    return { chain, closed: false }
  }

  const used = new Set<number>([seedIdx])
  const fwd = walk(seed.b, seed.a, seed.a, used)
  let ordered: number[]
  let isClosed = fwd.closed
  if (fwd.closed) {
    ordered = [seed.a, seed.b, ...fwd.chain]
  } else {
    const bwd = walk(seed.a, seed.b, seed.b, used)
    isClosed = bwd.closed
    ordered = [...bwd.chain.reverse(), seed.a, seed.b, ...fwd.chain]
  }

  if (ordered.length < 4) return null

  const loopPoints = ordered.map((vi) => graph.vertices[vi].clone())
  const center = new THREE.Vector3()
  for (const p of loopPoints) center.add(p)
  center.divideScalar(loopPoints.length)

  const normal = new THREE.Vector3()
  for (let i = 0; i < loopPoints.length; i++) {
    const a = loopPoints[i]
    const b = loopPoints[(i + 1) % loopPoints.length]
    normal.x += (a.y - b.y) * (a.z + b.z)
    normal.y += (a.z - b.z) * (a.x + b.x)
    normal.z += (a.x - b.x) * (a.y + b.y)
  }
  if (normal.lengthSq() > 1e-8) normal.normalize()
  else normal.set(0, 0, 1)

  // Allow open crease chains (e.g. a collar interrupted by a bow-tie) if they have >= 4 vertices
  if (loopPoints.length < 4) return null

  return { loopPoints, normal, center, isClosed }
}

export interface HardEdgeSnapResult {
  localPos: THREE.Vector3
  snapped: boolean
  isVertex: boolean
}

/**
 * Lightly snaps `hitLocal` onto the nearest hard edge segment (or endpoint vertex)
 * within `maxDistLocal`. Returns the original point unchanged when nothing is close.
 */
export function snapPointToHardEdge(
  geometry: THREE.BufferGeometry,
  hitLocal: THREE.Vector3,
  maxDistLocal: number
): HardEdgeSnapResult {
  if (maxDistLocal <= 1e-6) {
    return { localPos: hitLocal, snapped: false, isVertex: false }
  }
  const segs = getHardEdgeSegments(geometry)
  if (!segs || segs.length < 6) {
    return { localPos: hitLocal, snapped: false, isVertex: false }
  }

  const px = hitLocal.x
  const py = hitLocal.y
  const pz = hitLocal.z
  const maxDistSq = maxDistLocal * maxDistLocal

  let bestScore = maxDistSq
  let bestX = px
  let bestY = py
  let bestZ = pz
  let bestIsVertex = false
  let found = false

  for (let i = 0; i < segs.length; i += 6) {
    const ax = segs[i]
    const ay = segs[i + 1]
    const az = segs[i + 2]
    const bx = segs[i + 3]
    const by = segs[i + 4]
    const bz = segs[i + 5]

    // Fast reject per segment bbox
    if (
      px < Math.min(ax, bx) - maxDistLocal ||
      px > Math.max(ax, bx) + maxDistLocal ||
      py < Math.min(ay, by) - maxDistLocal ||
      py > Math.max(ay, by) + maxDistLocal ||
      pz < Math.min(az, bz) - maxDistLocal ||
      pz > Math.max(az, bz) + maxDistLocal
    ) {
      continue
    }

    const abx = bx - ax
    const aby = by - ay
    const abz = bz - az
    const lenSq = abx * abx + aby * aby + abz * abz
    let t = 0
    if (lenSq > 1e-10) {
      t = ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / lenSq
      if (t < 0) t = 0
      else if (t > 1) t = 1
    }

    const cx = ax + t * abx
    const cy = ay + t * aby
    const cz = az + t * abz
    const dx = px - cx
    const dy = py - cy
    const dz = pz - cz
    const distSq = dx * dx + dy * dy + dz * dz
    if (distSq > maxDistSq) continue

    // Gentle preference for crease corners/vertices (where two hard edges meet)
    const isVert = t < 0.08 || t > 0.92
    const score = isVert ? distSq * 0.65 : distSq
    if (score < bestScore) {
      bestScore = score
      if (t < 0.08) {
        bestX = ax
        bestY = ay
        bestZ = az
      } else if (t > 0.92) {
        bestX = bx
        bestY = by
        bestZ = bz
      } else {
        bestX = cx
        bestY = cy
        bestZ = cz
      }
      bestIsVertex = isVert
      found = true
    }
  }

  return found
    ? {
        localPos: new THREE.Vector3(bestX, bestY, bestZ),
        snapped: true,
        isVertex: bestIsVertex,
      }
    : { localPos: hitLocal, snapped: false, isVertex: false }
}
