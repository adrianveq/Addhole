import * as THREE from "three"

const CREASE_COS_THRESHOLD = Math.cos((20 * Math.PI) / 180)
const MAX_CREASE_TRIANGLES = 350_000
const EDGE_KEY_STRIDE = 16_777_216 // 2^24; safe up to ~16M unique vertices in JS Number

/**
 * Builds a LineSegments geometry for cavity/crease edge overlays.
 * Unlike THREE.EdgesGeometry, this skips degenerate triangles and unpaired
 * boundary/T-junction edges so coplanar flat faces never show stray wireframe lines.
 */
export function buildCavityEdgesGeometry(
  srcGeo: THREE.BufferGeometry,
  thresholdAngleDeg = 20
): THREE.BufferGeometry {
  const posAttr = srcGeo.getAttribute("position")
  const outGeo = new THREE.BufferGeometry()
  if (!posAttr || posAttr.count < 3) {
    // Group remaining unpaired edges by quantized (normal, line) to filter out
  // coplanar T-junctions on flat faces while keeping real rim/boundary edges.
  type UnpairedEdge = {
    ax: number
    ay: number
    az: number
    bx: number
    by: number
    bz: number
    minT: number
    maxT: number
  }
  const lineBuckets = new Map<string, UnpairedEdge[]>()

  for (const edge of edgeMap.values()) {
    const ax = posAttr.getX(edge.i0)
    const ay = posAttr.getY(edge.i0)
    const az = posAttr.getZ(edge.i0)
    const bx = posAttr.getX(edge.i1)
    const by = posAttr.getY(edge.i1)
    const bz = posAttr.getZ(edge.i1)

    let dx = bx - ax
    let dy = by - ay
    let dz = bz - az
    const dLen = Math.hypot(dx, dy, dz)
    if (dLen < 1e-6) continue
    dx /= dLen
    dy /= dLen
    dz /= dLen

    // Canonicalize direction sign
    if (
      dx < -1e-4 ||
      (Math.abs(dx) <= 1e-4 && dy < -1e-4) ||
      (Math.abs(dx) <= 1e-4 && Math.abs(dy) <= 1e-4 && dz < -1e-4)
    ) {
      dx = -dx
      dy = -dy
      dz = -dz
    }

    const t0 = ax * dx + ay * dy + az * dz
    const t1 = bx * dx + by * dy + bz * dz
    const ox = ax - dx * t0
    const oy = ay - dy * t0
    const oz = az - dz * t0

    const key =
      `${Math.round(edge.nx * 20)},${Math.round(edge.ny * 20)},${Math.round(edge.nz * 20)}|` +
      `${Math.round(dx * 100)},${Math.round(dy * 100)},${Math.round(dz * 100)}|` +
      `${Math.round(ox * 100)},${Math.round(oy * 100)},${Math.round(oz * 100)}`

    let bucket = lineBuckets.get(key)
    if (!bucket) {
      bucket = []
      lineBuckets.set(key, bucket)
    }
    bucket.push({
      ax,
      ay,
      az,
      bx,
      by,
      bz,
      minT: Math.min(t0, t1),
      maxT: Math.max(t0, t1),
    })
  }

  for (const bucket of lineBuckets.values()) {
    for (let i = 0; i < bucket.length; i++) {
      const e = bucket[i]
      let isTJunction = false
      for (let j = 0; j < bucket.length; j++) {
        if (i === j) continue
        const other = bucket[j]
        const overlap =
          Math.min(e.maxT, other.maxT) - Math.max(e.minT, other.minT)
        if (overlap > 1e-3) {
          isTJunction = true
          break
        }
      }
      if (!isTJunction) {
        linePositions.push(e.ax, e.ay, e.az, e.bx, e.by, e.bz)
      }
    }
  }

  outGeo.setAttribute("position", new THREE.Float32BufferAttribute([], 3))
    return outGeo
  }

  const cosThreshold = Math.cos((thresholdAngleDeg * Math.PI) / 180)
  const indexAttr = srcGeo.getIndex()
  const triCount = indexAttr
    ? Math.floor(indexAttr.count / 3)
    : Math.floor(posAttr.count / 3)

  const vertMap = new Map<string, number>()
  let nextVertId = 0
  const getVertId = (idx: number): number => {
    const x = posAttr.getX(idx)
    const y = posAttr.getY(idx)
    const z = posAttr.getZ(idx)
    const key = `${Math.round(x * 1e3)},${Math.round(y * 1e3)},${Math.round(z * 1e3)}`
    let id = vertMap.get(key)
    if (id === undefined) {
      id = nextVertId++
      vertMap.set(key, id)
    }
    return id
  }

  const edgeMap = new Map<
    number,
    { nx: number; ny: number; nz: number; i0: number; i1: number }
  >()
  const linePositions: number[] = []

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2

    const x0 = posAttr.getX(i0)
    const y0 = posAttr.getY(i0)
    const z0 = posAttr.getZ(i0)
    const x1 = posAttr.getX(i1)
    const y1 = posAttr.getY(i1)
    const z1 = posAttr.getZ(i1)
    const x2 = posAttr.getX(i2)
    const y2 = posAttr.getY(i2)
    const z2 = posAttr.getZ(i2)

    const ax = x1 - x0
    const ay = y1 - y0
    const az = z1 - z0
    const bx = x2 - x0
    const by = y2 - y0
    const bz = z2 - z0
    let nx = ay * bz - az * by
    let ny = az * bx - ax * bz
    let nz = ax * by - ay * bx
    const lenSq = nx * nx + ny * ny + nz * nz
    if (lenSq < 1e-12) continue // Skip degenerate triangles

    const invLen = 1 / Math.sqrt(lenSq)
    nx *= invLen
    ny *= invLen
    nz *= invLen

    const v0 = getVertId(i0)
    const v1 = getVertId(i1)
    const v2 = getVertId(i2)

    const triEdges: [number, number, number, number][] = [
      [v0, v1, i0, i1],
      [v1, v2, i1, i2],
      [v2, v0, i2, i0],
    ]

    for (let e = 0; e < 3; e++) {
      const a = triEdges[e][0]
      const b = triEdges[e][1]
      if (a === b) continue
      const minV = a < b ? a : b
      const maxV = a < b ? b : a
      const edgeKey = minV * EDGE_KEY_STRIDE + maxV
      const prev = edgeMap.get(edgeKey)
      if (prev === undefined) {
        edgeMap.set(edgeKey, {
          nx,
          ny,
          nz,
          i0: triEdges[e][2],
          i1: triEdges[e][3],
        })
      } else {
        const dot = nx * prev.nx + ny * prev.ny + nz * prev.nz
        if (dot < cosThreshold) {
          linePositions.push(
            posAttr.getX(prev.i0),
            posAttr.getY(prev.i0),
            posAttr.getZ(prev.i0),
            posAttr.getX(prev.i1),
            posAttr.getY(prev.i1),
            posAttr.getZ(prev.i1)
          )
        }
        edgeMap.delete(edgeKey)
      }
    }
  }

  // Group remaining unpaired edges by quantized (normal, line) to filter out
  // coplanar T-junctions on flat faces while keeping real rim/boundary edges.
  type UnpairedEdge = {
    ax: number
    ay: number
    az: number
    bx: number
    by: number
    bz: number
    minT: number
    maxT: number
  }
  const lineBuckets = new Map<string, UnpairedEdge[]>()

  for (const edge of edgeMap.values()) {
    const ax = posAttr.getX(edge.i0)
    const ay = posAttr.getY(edge.i0)
    const az = posAttr.getZ(edge.i0)
    const bx = posAttr.getX(edge.i1)
    const by = posAttr.getY(edge.i1)
    const bz = posAttr.getZ(edge.i1)

    let dx = bx - ax
    let dy = by - ay
    let dz = bz - az
    const dLen = Math.hypot(dx, dy, dz)
    if (dLen < 1e-6) continue
    dx /= dLen
    dy /= dLen
    dz /= dLen

    // Canonicalize direction sign
    if (
      dx < -1e-4 ||
      (Math.abs(dx) <= 1e-4 && dy < -1e-4) ||
      (Math.abs(dx) <= 1e-4 && Math.abs(dy) <= 1e-4 && dz < -1e-4)
    ) {
      dx = -dx
      dy = -dy
      dz = -dz
    }

    const t0 = ax * dx + ay * dy + az * dz
    const t1 = bx * dx + by * dy + bz * dz
    const ox = ax - dx * t0
    const oy = ay - dy * t0
    const oz = az - dz * t0

    const key =
      `${Math.round(edge.nx * 20)},${Math.round(edge.ny * 20)},${Math.round(edge.nz * 20)}|` +
      `${Math.round(dx * 100)},${Math.round(dy * 100)},${Math.round(dz * 100)}|` +
      `${Math.round(ox * 100)},${Math.round(oy * 100)},${Math.round(oz * 100)}`

    let bucket = lineBuckets.get(key)
    if (!bucket) {
      bucket = []
      lineBuckets.set(key, bucket)
    }
    bucket.push({
      ax,
      ay,
      az,
      bx,
      by,
      bz,
      minT: Math.min(t0, t1),
      maxT: Math.max(t0, t1),
    })
  }

  for (const bucket of lineBuckets.values()) {
    for (let i = 0; i < bucket.length; i++) {
      const e = bucket[i]
      let isTJunction = false
      for (let j = 0; j < bucket.length; j++) {
        if (i === j) continue
        const other = bucket[j]
        const overlap =
          Math.min(e.maxT, other.maxT) - Math.max(e.minT, other.minT)
        if (overlap > 1e-3) {
          isTJunction = true
          break
        }
      }
      if (!isTJunction) {
        linePositions.push(e.ax, e.ay, e.az, e.bx, e.by, e.bz)
      }
    }
  }

  outGeo.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(linePositions, 3)
  )
  return outGeo
}

const cavityGeoCache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>()

/**
 * Returns a non-indexed render geometry with `aBarycentric` and `aCreaseMask`
 * attributes for material-level crease/cavity shading.
 * Results are cached per source BufferGeometry in a WeakMap without mutating it.
 */
export function getCavityRenderGeometry(
  srcGeo: THREE.BufferGeometry
): THREE.BufferGeometry {
  const cached = cavityGeoCache.get(srcGeo)
  if (cached) return cached

  let renderGeo: THREE.BufferGeometry
  if (srcGeo.index !== null) {
    renderGeo = srcGeo.toNonIndexed()
  } else {
    renderGeo = new THREE.BufferGeometry()
    for (const key of Object.keys(srcGeo.attributes)) {
      renderGeo.setAttribute(key, srcGeo.attributes[key])
    }
    if (srcGeo.groups.length > 0) {
      renderGeo.groups = srcGeo.groups.map((g) => ({ ...g }))
    }
    if (srcGeo.boundingBox) {
      renderGeo.boundingBox = srcGeo.boundingBox.clone()
    }
    if (srcGeo.boundingSphere) {
      renderGeo.boundingSphere = srcGeo.boundingSphere.clone()
    }
  }

  const posAttr = renderGeo.getAttribute("position")
  const vertCount = posAttr ? posAttr.count : 0
  const triCount = Math.floor(vertCount / 3)

  if (triCount > 0 && triCount <= MAX_CREASE_TRIANGLES) {
    const barycentric = new Float32Array(vertCount * 3)
    const creaseMask = new Float32Array(vertCount * 3)
    const faceNormals = new Float32Array(triCount * 3)
    const vertIds = new Int32Array(vertCount)
    const vertMap = new Map<string, number>()
    let nextVertId = 0

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3
      const i1 = i0 + 1
      const i2 = i0 + 2

      const x0 = posAttr.getX(i0)
      const y0 = posAttr.getY(i0)
      const z0 = posAttr.getZ(i0)
      const x1 = posAttr.getX(i1)
      const y1 = posAttr.getY(i1)
      const z1 = posAttr.getZ(i1)
      const x2 = posAttr.getX(i2)
      const y2 = posAttr.getY(i2)
      const z2 = posAttr.getZ(i2)

      // Face normal
      const ax = x1 - x0
      const ay = y1 - y0
      const az = z1 - z0
      const bx = x2 - x0
      const by = y2 - y0
      const bz = z2 - z0
      let nx = ay * bz - az * by
      let ny = az * bx - ax * bz
      let nz = ax * by - ay * bx
      const len = Math.hypot(nx, ny, nz)
      if (len > 1e-12) {
        nx /= len
        ny /= len
        nz /= len
      }
      faceNormals[t * 3] = nx
      faceNormals[t * 3 + 1] = ny
      faceNormals[t * 3 + 2] = nz

      // Quantized vertex IDs for fast edge hashing
      const coords = [
        [x0, y0, z0],
        [x1, y1, z1],
        [x2, y2, z2],
      ]
      for (let k = 0; k < 3; k++) {
        const key = `${Math.round(coords[k][0] * 1e4)},${Math.round(coords[k][1] * 1e4)},${Math.round(coords[k][2] * 1e4)}`
        let id = vertMap.get(key)
        if (id === undefined) {
          id = nextVertId++
          vertMap.set(key, id)
        }
        vertIds[i0 + k] = id
      }

      // Barycentric coordinates per triangle
      const b0 = i0 * 3
      barycentric[b0] = 1
      barycentric[b0 + 4] = 1
      barycentric[b0 + 8] = 1
    }

    // Match shared edges: slot 0 = (v1, v2) opposite v0, slot 1 = (v2, v0) opposite v1, slot 2 = (v0, v1) opposite v2
    const edgeMap = new Map<number, number>()
    const triCreases = new Uint8Array(triCount * 3)

    for (let t = 0; t < triCount; t++) {
      const i0 = t * 3
      const v0 = vertIds[i0]
      const v1 = vertIds[i0 + 1]
      const v2 = vertIds[i0 + 2]
      const edges: [number, number, number][] = [
        [v1, v2, 0],
        [v2, v0, 1],
        [v0, v1, 2],
      ]

      for (let e = 0; e < 3; e++) {
        const a = edges[e][0]
        const b = edges[e][1]
        const slot = edges[e][2]
        if (a === b) continue
        const minV = a < b ? a : b
        const maxV = a < b ? b : a
        const edgeKey = minV * EDGE_KEY_STRIDE + maxV
        const prev = edgeMap.get(edgeKey)
        if (prev === undefined) {
          edgeMap.set(edgeKey, t * 4 + slot)
        } else {
          const prevTri = prev >> 2
          const prevSlot = prev & 3
          const dot =
            faceNormals[t * 3] * faceNormals[prevTri * 3] +
            faceNormals[t * 3 + 1] * faceNormals[prevTri * 3 + 1] +
            faceNormals[t * 3 + 2] * faceNormals[prevTri * 3 + 2]
          if (dot < CREASE_COS_THRESHOLD) {
            triCreases[t * 3 + slot] = 1
            triCreases[prevTri * 3 + prevSlot] = 1
          }
          edgeMap.delete(edgeKey)
        }
      }
    }

    for (let t = 0; t < triCount; t++) {
      const c0 = triCreases[t * 3]
      const c1 = triCreases[t * 3 + 1]
      const c2 = triCreases[t * 3 + 2]
      if (c0 === 0 && c1 === 0 && c2 === 0) continue
      const base = t * 9
      for (let k = 0; k < 3; k++) {
        const offset = base + k * 3
        creaseMask[offset] = c0
        creaseMask[offset + 1] = c1
        creaseMask[offset + 2] = c2
      }
    }

    renderGeo.setAttribute(
      "aBarycentric",
      new THREE.BufferAttribute(barycentric, 3)
    )
    renderGeo.setAttribute(
      "aCreaseMask",
      new THREE.BufferAttribute(creaseMask, 3)
    )
  }

  cavityGeoCache.set(srcGeo, renderGeo)
  return renderGeo
}

/**
 * Injects subtle material-level edge/cavity highlighting into a MeshStandardMaterial.
 * Only edges marked as creases in `aCreaseMask` are brightened; flat coplanar triangles are untouched.
 */
export function applyCavityShader(
  material: THREE.MeshStandardMaterial
): THREE.MeshStandardMaterial {
  material.customProgramCacheKey = () => "subtle-cavity-crease-v6"
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
attribute vec3 aBarycentric;
attribute vec3 aCreaseMask;
varying vec3 vBarycentric;
varying vec3 vCreaseMask;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
vBarycentric = aBarycentric;
vCreaseMask = aCreaseMask;`
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
varying vec3 vBarycentric;
varying vec3 vCreaseMask;`
      )
      .replace(
        "#include <dithering_fragment>",
        `{
    vec3 d = fwidth( vBarycentric );
  vec3 a3 = smoothstep( vec3( 0.0 ), max( d * 1.25, vec3( 1e-5 ) ), vBarycentric );
  vec3 creaseMask = step( 0.5, vCreaseMask );
  vec3 masked = mix( vec3( 1.0 ), a3, creaseMask );
  float creaseEdge = 1.0 - min( min( masked.x, masked.y ), masked.z );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 1.0 ), creaseEdge * 0.18 );
}
#include <dithering_fragment>`
      )
  }
  return material
}
