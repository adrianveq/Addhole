import * as THREE from "three"

function nextPowerOfTwoBucketCount(minItems: number): number {
  const target = Math.max(16, Math.ceil(minItems * 1.5))
  let size = 16
  while (size < target && size < 1 << 27) {
    size <<= 1
  }
  return size
}

/**
 * Losslessly converts a non-indexed `BufferGeometry` (`position` + optional `color`)
 * into an indexed `BufferGeometry` by welding only vertices whose IEEE-754 Float32
 * coordinates (and vertex colors, if present) match bit-for-bit (`-0` normalized to `+0`).
 *
 * Expanding the result with `.toNonIndexed()` reproduces the exact original triangles,
 * while cutting GPU vertex-shader invocations ~6x and VRAM usage ~3x under `flatShading`.
 */
export function compactIndexedGeometry(
  geometry: THREE.BufferGeometry,
  disposeSource = false
): THREE.BufferGeometry {
  if (geometry.index) return geometry

  const posAttr = geometry.getAttribute("position")
  if (
    !(posAttr instanceof THREE.BufferAttribute) ||
    posAttr.itemSize !== 3 ||
    !(posAttr.array instanceof Float32Array) ||
    posAttr.count < 3 ||
    posAttr.count % 3 !== 0
  ) {
    return geometry
  }

  for (const attrName of Object.keys(geometry.attributes)) {
    if (
      attrName !== "position" &&
      attrName !== "normal" &&
      attrName !== "color" &&
      attrName !== "uv"
    ) {
      return geometry
    }
  }

  const colorAttr = geometry.getAttribute("color")
  let colorArr: Float32Array | null = null
  if (colorAttr) {
    if (
      !(colorAttr instanceof THREE.BufferAttribute) ||
      colorAttr.itemSize !== 3 ||
      !(colorAttr.array instanceof Float32Array) ||
      colorAttr.count !== posAttr.count
    ) {
      return geometry
    }
    colorArr = colorAttr.array
  }

  const uvAttr = geometry.getAttribute("uv")
  let uvArr: Float32Array | null = null
  if (uvAttr) {
    if (
      !(uvAttr instanceof THREE.BufferAttribute) ||
      uvAttr.itemSize !== 2 ||
      !(uvAttr.array instanceof Float32Array) ||
      uvAttr.count !== posAttr.count
    ) {
      return geometry
    }
    uvArr = uvAttr.array
  }

  const vertCount = posAttr.count
  const posArr = posAttr.array
  const posBits = new Int32Array(
    posArr.buffer,
    posArr.byteOffset,
    posArr.length
  )
  const colorBits = colorArr
    ? new Int32Array(colorArr.buffer, colorArr.byteOffset, colorArr.length)
    : null
  const uvBits = uvArr
    ? new Int32Array(uvArr.buffer, uvArr.byteOffset, uvArr.length)
    : null

  const bucketCount = nextPowerOfTwoBucketCount(vertCount)
  const bucketMask = bucketCount - 1
  const buckets = new Int32Array(bucketCount).fill(-1)
  const next = new Int32Array(vertCount)

  const outPos = new Float32Array(vertCount * 3)
  const outPosBits = new Int32Array(outPos.buffer)
  const outColor = colorArr ? new Float32Array(vertCount * 3) : null
  const outColorBits = outColor ? new Int32Array(outColor.buffer) : null
  const outUv = uvArr ? new Float32Array(vertCount * 2) : null
  const outUvBits = outUv ? new Int32Array(outUv.buffer) : null
  const indices = new Uint32Array(vertCount)

  let uniqueCount = 0

  for (let i = 0; i < vertCount; i++) {
    const i3 = i * 3
    const px = posArr[i3]
    const py = posArr[i3 + 1]
    const pz = posArr[i3 + 2]
    const bx = px === 0 ? 0 : posBits[i3]
    const by = py === 0 ? 0 : posBits[i3 + 1]
    const bz = pz === 0 ? 0 : posBits[i3 + 2]

    let cr = 0
    let cg = 0
    let cb = 0
    let bcr = 0
    let bcg = 0
    let bcb = 0
    let hash =
      Math.imul(bx, 73856093) ^
      Math.imul(by, 19349663) ^
      Math.imul(bz, 83492791)

    if (colorArr && colorBits) {
      cr = colorArr[i3]
      cg = colorArr[i3 + 1]
      cb = colorArr[i3 + 2]
      bcr = cr === 0 ? 0 : colorBits[i3]
      bcg = cg === 0 ? 0 : colorBits[i3 + 1]
      bcb = cb === 0 ? 0 : colorBits[i3 + 2]
      hash ^=
        Math.imul(bcr, 2654435761 | 0) ^
        Math.imul(bcg, 2246822519 | 0) ^
        Math.imul(bcb, 3266489917 | 0)
    }
    let bu = 0
    let bv = 0
    let u = 0
    let v = 0
    if (uvArr && uvBits) {
      const i2 = i * 2
      u = uvArr[i2]
      v = uvArr[i2 + 1]
      bu = u === 0 ? 0 : uvBits[i2]
      bv = v === 0 ? 0 : uvBits[i2 + 1]
      hash ^= Math.imul(bu, 1597334677 | 0) ^ Math.imul(bv, 3812015801 | 0)
    }
    hash ^= hash >>> 16
    const slot = hash & bucketMask

    let found = buckets[slot]
    while (found !== -1) {
      const f3 = found * 3
      const f2 = found * 2
      if (
        outPosBits[f3] === bx &&
        outPosBits[f3 + 1] === by &&
        outPosBits[f3 + 2] === bz &&
        (!outColorBits ||
          (outColorBits[f3] === bcr &&
            outColorBits[f3 + 1] === bcg &&
            outColorBits[f3 + 2] === bcb)) &&
        (!outUvBits || (outUvBits[f2] === bu && outUvBits[f2 + 1] === bv))
      ) {
        break
      }
      found = next[found]
    }

    if (found === -1) {
      found = uniqueCount++
      const f3 = found * 3
      const f2 = found * 2
      outPos[f3] = px === 0 ? 0 : px
      outPos[f3 + 1] = py === 0 ? 0 : py
      outPos[f3 + 2] = pz === 0 ? 0 : pz
      if (outColor) {
        outColor[f3] = cr === 0 ? 0 : cr
        outColor[f3 + 1] = cg === 0 ? 0 : cg
        outColor[f3 + 2] = cb === 0 ? 0 : cb
      }
      if (outUv) {
        outUv[f2] = u === 0 ? 0 : u
        outUv[f2 + 1] = v === 0 ? 0 : v
      }
      next[found] = buckets[slot]
      buckets[slot] = found
    }

    indices[i] = found
  }

  if (uniqueCount >= vertCount * 0.95) {
    return geometry
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute(
    "position",
    new THREE.BufferAttribute(outPos.slice(0, uniqueCount * 3), 3)
  )
  if (outColor) {
    out.setAttribute(
      "color",
      new THREE.BufferAttribute(outColor.slice(0, uniqueCount * 3), 3)
    )
  }
  if (outUv) {
    out.setAttribute(
      "uv",
      new THREE.BufferAttribute(outUv.slice(0, uniqueCount * 2), 2)
    )
  }
  const indexBuffer =
    uniqueCount <= 65535 ? Uint16Array.from(indices) : indices
  out.setIndex(new THREE.BufferAttribute(indexBuffer, 1))
  out.computeVertexNormals()
  if (geometry.boundingBox) {
    out.boundingBox = geometry.boundingBox.clone()
  } else {
    out.computeBoundingBox()
  }
  if (geometry.boundingSphere) {
    out.boundingSphere = geometry.boundingSphere.clone()
  }

  if (disposeSource) {
    geometry.dispose()
  }

  return out
}

export type QuantizedTriTopology = {
  triCount: number
  weldedVertCount: number
  triVerts: Int32Array
  head: Int32Array
  next: Int32Array
}

/**
 * Builds vertex-incidence lists for all triangles quantized at `1e-3` (matching
 * Addhole's `Math.round(coord * 1000)` welding tolerance) without calling
 * `.toNonIndexed()` or allocating per-vertex strings / JS arrays.
 */
export function buildQuantizedTriTopology(
  geometry: THREE.BufferGeometry
): QuantizedTriTopology | null {
  const pos = geometry.getAttribute("position")
  if (!pos) return null
  const index = geometry.index
  const triCount = index
    ? Math.floor(index.count / 3)
    : Math.floor(pos.count / 3)
  if (triCount <= 0) {
    return {
      triCount: 0,
      weldedVertCount: 0,
      triVerts: new Int32Array(0),
      head: new Int32Array(0),
      next: new Int32Array(0),
    }
  }

  const posCount = pos.count
  const bucketCount = nextPowerOfTwoBucketCount(posCount)
  const bucketMask = bucketCount - 1
  const buckets = new Int32Array(bucketCount).fill(-1)
  const bucketNext = new Int32Array(posCount)
  const qxArr = new Float64Array(posCount)
  const qyArr = new Float64Array(posCount)
  const qzArr = new Float64Array(posCount)
  const posToWelded = new Int32Array(posCount)
  let weldedVertCount = 0

  for (let v = 0; v < posCount; v++) {
    const qx = Math.round(pos.getX(v) * 1000)
    const qy = Math.round(pos.getY(v) * 1000)
    const qz = Math.round(pos.getZ(v) * 1000)
    let h =
      Math.imul(qx | 0, 73856093) ^
      Math.imul(qy | 0, 19349663) ^
      Math.imul(qz | 0, 83492791)
    h ^= h >>> 16
    const slot = h & bucketMask

    let wid = buckets[slot]
    while (wid !== -1) {
      if (qxArr[wid] === qx && qyArr[wid] === qy && qzArr[wid] === qz) {
        break
      }
      wid = bucketNext[wid]
    }
    if (wid === -1) {
      wid = weldedVertCount++
      qxArr[wid] = qx
      qyArr[wid] = qy
      qzArr[wid] = qz
      bucketNext[wid] = buckets[slot]
      buckets[slot] = wid
    }
    posToWelded[v] = wid
  }

  const cornerCount = triCount * 3
  const triVerts = new Int32Array(cornerCount)
  const head = new Int32Array(weldedVertCount).fill(-1)
  const next = new Int32Array(cornerCount)

  if (index) {
    const idxArr = index.array
    for (let c = 0; c < cornerCount; c++) {
      const wid = posToWelded[idxArr[c]]
      triVerts[c] = wid
      next[c] = head[wid]
      head[wid] = c
    }
  } else {
    for (let c = 0; c < cornerCount; c++) {
      const wid = posToWelded[c]
      triVerts[c] = wid
      next[c] = head[wid]
      head[wid] = c
    }
  }

  return {
    triCount,
    weldedVertCount,
    triVerts,
    head,
    next,
  }
}

const componentCountCache = new WeakMap<THREE.BufferGeometry, number>()

export function fastConnectedComponentCount(
  geometry: THREE.BufferGeometry
): number {
  const cached = componentCountCache.get(geometry)
  if (cached !== undefined) return cached

  const topo = buildQuantizedTriTopology(geometry)
  if (!topo || topo.triCount === 0) {
    componentCountCache.set(geometry, 0)
    return 0
  }
  if (topo.triCount === 1) {
    componentCountCache.set(geometry, 1)
    return 1
  }

  const { triCount, triVerts, head, next } = topo
  const visited = new Uint8Array(triCount)
  const queue = new Int32Array(triCount)
  let count = 0

  for (let start = 0; start < triCount; start++) {
    if (visited[start]) continue
    count++
    visited[start] = 1
    let qHead = 0
    let qTail = 0
    queue[qTail++] = start
    while (qHead < qTail) {
      const cur = queue[qHead++]
      const base = cur * 3
      for (let k = 0; k < 3; k++) {
        const wid = triVerts[base + k]
        let corner = head[wid]
        if (corner === -1) continue
        // Mark vertex exhausted so each corner list is walked at most once total
        head[wid] = -1
        while (corner !== -1) {
          const nb = (corner / 3) | 0
          if (!visited[nb]) {
            visited[nb] = 1
            queue[qTail++] = nb
          }
          corner = next[corner]
        }
      }
    }
  }

  componentCountCache.set(geometry, count)
  return count
}

export function fastFindConnectedComponents(
  geometry: THREE.BufferGeometry
): number[][] {
  const topo = buildQuantizedTriTopology(geometry)
  if (!topo || topo.triCount === 0) return []
  if (topo.triCount === 1) {
    componentCountCache.set(geometry, 1)
    return [[0]]
  }

  const { triCount, triVerts, head, next } = topo
  const visited = new Uint8Array(triCount)
  const queue = new Int32Array(triCount)
  const components: number[][] = []

  for (let start = 0; start < triCount; start++) {
    if (visited[start]) continue
    visited[start] = 1
    let qHead = 0
    let qTail = 0
    queue[qTail++] = start
    const comp: number[] = []
    while (qHead < qTail) {
      const cur = queue[qHead++]
      comp.push(cur)
      const base = cur * 3
      for (let k = 0; k < 3; k++) {
        const wid = triVerts[base + k]
        let corner = head[wid]
        if (corner === -1) continue
        head[wid] = -1
        while (corner !== -1) {
          const nb = (corner / 3) | 0
          if (!visited[nb]) {
            visited[nb] = 1
            queue[qTail++] = nb
          }
          corner = next[corner]
        }
      }
    }
    components.push(comp)
  }

  componentCountCache.set(geometry, components.length)
  return components
}

type CoplanarPatchCache = {
  triCount: number
  normals: Float32Array
  triVerts: Int32Array
  head: Int32Array
  next: Int32Array
  visitedStamp: Uint32Array
  stamp: number
  queue: Int32Array
}

const coplanarPatchCache = new WeakMap<
  THREE.BufferGeometry,
  CoplanarPatchCache
>()

function getCoplanarPatchCache(
  geometry: THREE.BufferGeometry
): CoplanarPatchCache | null {
  const existing = coplanarPatchCache.get(geometry)
  if (existing) return existing

  const topo = buildQuantizedTriTopology(geometry)
  if (!topo || topo.triCount === 0) return null

  const pos = geometry.getAttribute("position")
  const index = geometry.index
  const { triCount } = topo
  const normals = new Float32Array(triCount * 3)
  const vA = new THREE.Vector3()
  const vB = new THREE.Vector3()
  const vC = new THREE.Vector3()
  const cb = new THREE.Vector3()
  const ab = new THREE.Vector3()

  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3
    const ia = index ? index.getX(t3) : t3
    const ib = index ? index.getX(t3 + 1) : t3 + 1
    const ic = index ? index.getX(t3 + 2) : t3 + 2
    vA.fromBufferAttribute(pos, ia)
    vB.fromBufferAttribute(pos, ib)
    vC.fromBufferAttribute(pos, ic)
    cb.subVectors(vC, vB).cross(ab.subVectors(vA, vB)).normalize()
    normals[t3] = cb.x
    normals[t3 + 1] = cb.y
    normals[t3 + 2] = cb.z
  }

  const created: CoplanarPatchCache = {
    triCount,
    normals,
    triVerts: topo.triVerts,
    head: topo.head,
    next: topo.next,
    visitedStamp: new Uint32Array(triCount),
    stamp: 0,
    queue: new Int32Array(triCount),
  }
  coplanarPatchCache.set(geometry, created)
  return created
}

export function fastExtractCoplanarPatchGeometry(
  rawGeom: THREE.BufferGeometry,
  seedFaceIndex: number
): THREE.BufferGeometry {
  const pos = rawGeom.getAttribute("position")
  if (!pos) return new THREE.BufferGeometry()
  const cache = getCoplanarPatchCache(rawGeom)
  if (!cache || seedFaceIndex < 0 || seedFaceIndex >= cache.triCount) {
    return new THREE.BufferGeometry()
  }

  const { normals, triVerts, head, next, visitedStamp, queue } = cache
  const sx = normals[seedFaceIndex * 3]
  const sy = normals[seedFaceIndex * 3 + 1]
  const sz = normals[seedFaceIndex * 3 + 2]
  if (sx * sx + sy * sy + sz * sz < 0.5) {
    return new THREE.BufferGeometry()
  }

  let stamp = (cache.stamp + 1) >>> 0
  if (stamp === 0) {
    visitedStamp.fill(0)
    stamp = 1
  }
  cache.stamp = stamp

  let qHead = 0
  let qTail = 0
  visitedStamp[seedFaceIndex] = stamp
  queue[qTail++] = seedFaceIndex

  while (qHead < qTail) {
    const cur = queue[qHead++]
    const base = cur * 3
    for (let k = 0; k < 3; k++) {
      let corner = head[triVerts[base + k]]
      while (corner !== -1) {
        const nb = (corner / 3) | 0
        if (visitedStamp[nb] !== stamp) {
          const n3 = nb * 3
          if (
            sx * normals[n3] + sy * normals[n3 + 1] + sz * normals[n3 + 2] >=
            0.996
          ) {
            visitedStamp[nb] = stamp
            queue[qTail++] = nb
          }
        }
        corner = next[corner]
      }
    }
  }

  const index = rawGeom.index
  const coords = new Float32Array(qTail * 9)
  let off = 0
  const ox = sx * 0.08
  const oy = sy * 0.08
  const oz = sz * 0.08

  for (let i = 0; i < qTail; i++) {
    const t3 = queue[i] * 3
    for (let k = 0; k < 3; k++) {
      const vi = index ? index.getX(t3 + k) : t3 + k
      coords[off++] = pos.getX(vi) + ox
      coords[off++] = pos.getY(vi) + oy
      coords[off++] = pos.getZ(vi) + oz
    }
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(coords, 3))
  out.computeVertexNormals()
  return out
}
