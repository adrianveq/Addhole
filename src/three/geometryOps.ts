import * as THREE from "three"
import { SimplifyModifier } from "three/examples/jsm/modifiers/SimplifyModifier.js"
import {
  mergeVertices,
  toCreasedNormals,
} from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { SUBTRACTION, ADDITION, Brush, Evaluator } from "three-bvh-csg"
import Module from "manifold-3d"
import manifoldWasmUrl from "manifold-3d/manifold.wasm?url"
import {
  BevelMode,
  DEFAULT_PIPE_DIMENSIONS,
  DEFAULT_PRISM_WALLS,
  DEFAULT_TORUS_DIMENSIONS,
  PipeDimensions,
  PrimitiveKind,
  RingDimensions,
  Scale3,
  SceneObject,
} from "../types/editor"
import {
  isHoleWithinAssembly,
  worldMatrixOf,
} from "../utils/objectGroups"


export function normalizeBottomCenter(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.computeBoundingBox()
  const bb = g.boundingBox!
  g.translate(
    -(bb.min.x + bb.max.x) / 2,
    -(bb.min.y + bb.max.y) / 2,
    -bb.min.z
  )
  g.computeVertexNormals()
  return g
}

/** Axis-aligned size of geometry in display centimetres (mm world ÷ 10). */
export function baseDimCmFromGeometry(g: THREE.BufferGeometry): {
  x: number
  y: number
  z: number
} {
  g.computeBoundingBox()
  const bb = g.boundingBox
  if (!bb || bb.isEmpty()) return { x: 2, y: 2, z: 2 }
  return {
    x: Math.max(0.01, (bb.max.x - bb.min.x) / 10),
    y: Math.max(0.01, (bb.max.y - bb.min.y) / 10),
    z: Math.max(0.01, (bb.max.z - bb.min.z) / 10),
  }
}

/** Bake mesh `scale` into vertex positions; returns the same geometry when scale is ~1. */
export function cloneGeometryWithScale(
  geom: THREE.BufferGeometry,
  sx: number,
  sy: number,
  sz: number
): THREE.BufferGeometry {
  if (
    Math.abs(sx - 1) < 1e-6 &&
    Math.abs(sy - 1) < 1e-6 &&
    Math.abs(sz - 1) < 1e-6
  ) {
    return geom
  }
  const g = geom.clone()
  g.applyMatrix4(new THREE.Matrix4().makeScale(sx, sy, sz))
  g.computeBoundingBox()
  g.computeVertexNormals()
  return g
}

export function createRoundedBoxGeometry(
  dimMm: { x: number; y: number; z: number },
  bevelMm: number,
  mode: BevelMode
): THREE.BufferGeometry {
  const sx = Math.max(1, dimMm.x)
  const sy = Math.max(1, dimMm.y)
  const sz = Math.max(1, dimMm.z)
  const r = THREE.MathUtils.clamp(bevelMm, 0.1, Math.min(sx, sy, sz) * 0.45)
  const hx = sx / 2
  const hy = sy / 2
  const ix = Math.max(0.05, hx - r)
  const iy = Math.max(0.05, hy - r)

  const shape = new THREE.Shape()
  if (mode === "chamfer") {
    shape.moveTo(-ix, -hy)
    shape.lineTo(ix, -hy)
    shape.lineTo(hx, -iy)
    shape.lineTo(hx, iy)
    shape.lineTo(ix, hy)
    shape.lineTo(-ix, hy)
    shape.lineTo(-hx, iy)
    shape.lineTo(-hx, -iy)
  } else {
    shape.moveTo(-ix, -hy)
    shape.lineTo(ix, -hy)
    shape.quadraticCurveTo(hx, -hy, hx, -iy)
    shape.lineTo(hx, iy)
    shape.quadraticCurveTo(hx, hy, ix, hy)
    shape.lineTo(-ix, hy)
    shape.quadraticCurveTo(-hx, hy, -hx, iy)
    shape.lineTo(-hx, -iy)
    shape.quadraticCurveTo(-hx, -hy, -ix, -hy)
  }
  shape.closePath()

  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.2, sz - 2 * r),
    bevelEnabled: true,
    bevelThickness: r,
    bevelSize: r,
    bevelSegments: mode === "chamfer" ? 1 : 6,
    curveSegments: mode === "chamfer" ? 1 : 10,
  })
  g.computeBoundingBox()
  const bb = g.boundingBox!
  g.scale(
    sx / Math.max(1e-3, bb.max.x - bb.min.x),
    sy / Math.max(1e-3, bb.max.y - bb.min.y),
    sz / Math.max(1e-3, bb.max.z - bb.min.z)
  )
  return g
}

function createChamferedCylinderGeometry(
  dimMm: { x: number; y: number; z: number },
  bevelMm: number,
  mode: BevelMode
): THREE.BufferGeometry {
  const radius = Math.min(dimMm.x, dimMm.y) / 2
  const bevel = THREE.MathUtils.clamp(
    bevelMm,
    0.1,
    Math.min(dimMm.x, dimMm.y, dimMm.z) * 0.45
  )
  const shape = new THREE.Shape()
  shape.absarc(0, 0, radius, 0, Math.PI * 2, false)
  shape.closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.2, dimMm.z - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: mode === "chamfer" ? 1 : 6,
    curveSegments: 48,
  })
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  geometry.scale(
    dimMm.x / Math.max(1e-3, bounds.max.x - bounds.min.x),
    dimMm.y / Math.max(1e-3, bounds.max.y - bounds.min.y),
    dimMm.z / Math.max(1e-3, bounds.max.z - bounds.min.z)
  )
  return geometry
}

export function createPrimitiveGeometry(
  kind: PrimitiveKind,
  opts?: {
    dimMm?: { x: number; y: number; z: number }
    sizeMm?: number
    mode?: BevelMode
    pipeDimensions?: PipeDimensions
    torusDimensions?: RingDimensions
    prismWalls?: number
  }
): THREE.BufferGeometry {
  let g: THREE.BufferGeometry
  if (kind === "box") {
    const dimMm = opts?.dimMm ?? { x: 20, y: 20, z: 20 }
    g =
      opts?.mode && opts.sizeMm !== undefined
        ? createRoundedBoxGeometry(dimMm, opts.sizeMm, opts.mode)
        : new THREE.BoxGeometry(dimMm.x, dimMm.y, dimMm.z)
  } else if (kind === "roundedBox") {
    g = createRoundedBoxGeometry(
      opts?.dimMm ?? { x: 20, y: 20, z: 20 },
      opts?.sizeMm ?? 1,
      opts?.mode ?? "fillet"
    )
  } else if (kind === "cylinder") {
    const dimMm = opts?.dimMm ?? { x: 20, y: 20, z: 20 }
    if (opts?.mode && opts.sizeMm !== undefined) {
      g = createChamferedCylinderGeometry(dimMm, opts.sizeMm, opts.mode)
    } else {
      g = new THREE.CylinderGeometry(
        Math.min(dimMm.x, dimMm.y) / 2,
        Math.min(dimMm.x, dimMm.y) / 2,
        dimMm.z,
        36
      )
      g.rotateX(Math.PI / 2)
    }
  } else if (kind === "sphere") {
    g = new THREE.SphereGeometry(10, 32, 24)
  } else if (kind === "hemisphere") {
    g = new THREE.SphereGeometry(10, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2)
    g.rotateX(Math.PI / 2)
    const cap = new THREE.CircleGeometry(10, 32)
    cap.rotateX(Math.PI)
    g = mergeBakedGeometries([g, cap])
  } else if (kind === "cone") {
    g = new THREE.ConeGeometry(10, 20, 36)
    g.rotateX(Math.PI / 2)
  } else if (kind === "pyramid") {
    g = new THREE.ConeGeometry(12, 20, 4)
    g.rotateX(Math.PI / 2)
    g.rotateZ(Math.PI / 4)
  } else if (kind === "prism") {
    const walls = opts?.prismWalls ?? DEFAULT_PRISM_WALLS
    if (!Number.isInteger(walls) || walls < 3 || walls > 64) {
      throw new Error("Hex prism walls must be a whole number between 3 and 64.")
    }
    g = new THREE.CylinderGeometry(10, 10, 20, walls)
    g.rotateX(Math.PI / 2)
  } else if (kind === "torus") {
    const dimensions = opts?.torusDimensions ?? DEFAULT_TORUS_DIMENSIONS
    const outerRadius = dimensions.outerDiameterMm / 2
    const holeRadius = dimensions.holeDiameterMm / 2
    if (
      !Number.isFinite(outerRadius) ||
      !Number.isFinite(holeRadius) ||
      holeRadius <= 0 ||
      outerRadius <= holeRadius
    ) {
      throw new Error("Torus outer diameter must be greater than its hole diameter.")
    }
    g = new THREE.TorusGeometry(
      (outerRadius + holeRadius) / 2,
      (outerRadius - holeRadius) / 2,
      18,
      40
    )
  } else if (kind === "pipe") {
    const segmentCount = 48
    const dimensions = opts?.pipeDimensions ?? DEFAULT_PIPE_DIMENSIONS
    const outerRadius = dimensions.outerDiameterMm / 2
    const innerRadius = dimensions.holeDiameterMm / 2
    const halfHeight = 2.5
    if (
      !Number.isFinite(outerRadius) ||
      !Number.isFinite(innerRadius) ||
      innerRadius <= 0 ||
      outerRadius <= innerRadius
    ) {
      throw new Error("Pipe outer diameter must be greater than its hole diameter.")
    }
    const sections = Array.from({ length: segmentCount }, (_, i) => {
      const angle = (i / segmentCount) * Math.PI * 2
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      return [
        new THREE.Vector3(outerRadius * cos, outerRadius * sin, halfHeight),
        new THREE.Vector3(innerRadius * cos, innerRadius * sin, halfHeight),
        new THREE.Vector3(innerRadius * cos, innerRadius * sin, -halfHeight),
        new THREE.Vector3(outerRadius * cos, outerRadius * sin, -halfHeight),
      ]
    })
    const positions: number[] = []
    for (let i = 0; i < segmentCount; i++) {
      const current = sections[i]
      const next = sections[(i + 1) % segmentCount]
      for (let side = 0; side < 4; side++) {
        const a = current[side]
        const b = next[side]
        const c = next[(side + 1) % 4]
        const d = current[(side + 1) % 4]
        positions.push(
          a.x, a.y, a.z,
          b.x, b.y, b.z,
          c.x, c.y, c.z,
          a.x, a.y, a.z,
          c.x, c.y, c.z,
          d.x, d.y, d.z
        )
      }
    }
    g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
    g.computeVertexNormals()
  } else if (kind === "arch") {
    const s = new THREE.Shape()
    s.moveTo(-10, 0)
    s.lineTo(-5.2, 0)
    s.absarc(0, 0, 5.2, Math.PI, 0, true)
    s.lineTo(10, 0)
    s.lineTo(10, 16)
    s.lineTo(-10, 16)
    s.closePath()
    g = new THREE.ExtrudeGeometry(s, {
      depth: 12,
      bevelEnabled: false,
      curveSegments: 24,
    })
    g.rotateX(Math.PI / 2)
  } else {
    const s = new THREE.Shape()
    s.moveTo(-10, 0)
    s.lineTo(10, 0)
    s.lineTo(-10, 20)
    s.closePath()
    g = new THREE.ExtrudeGeometry(s, { depth: 20, bevelEnabled: false })
    g.rotateY(Math.PI / 2)
    g.rotateZ(Math.PI / 2)
  }
  return normalizeBottomCenter(g)
}

export function getTriangleCount(geom: THREE.BufferGeometry): number {
  if (!geom) return 0
  if (geom.index) return Math.floor(geom.index.count / 3)
  return geom.attributes.position ? Math.floor(geom.attributes.position.count / 3) : 0
}

export function simplifyBufferGeometry(
  rawGeom: THREE.BufferGeometry,
  reductionRatio: number
): THREE.BufferGeometry {
  let welded = rawGeom.clone()
  for (const key of Object.keys(welded.attributes)) {
    if (key !== "position") welded.deleteAttribute(key)
  }
  welded = mergeVertices(welded, 1e-4)
  const curTris = getTriangleCount(welded)
  if (curTris <= 12) return rawGeom.clone()
  const removeCount = Math.min(curTris - 12, Math.max(1, Math.floor(curTris * reductionRatio)))
  const simplified = new SimplifyModifier().modify(welded, removeCount)
  const out = simplified.index ? simplified.toNonIndexed() : simplified
  out.computeVertexNormals()
  return out
}

export function extractCoplanarPatchGeometry(
  rawGeom: THREE.BufferGeometry,
  seedFaceIndex: number
): THREE.BufferGeometry {
  const geom = rawGeom.index ? rawGeom.toNonIndexed() : rawGeom
  const pos = geom.attributes.position
  if (!pos) return new THREE.BufferGeometry()
  const triCount = Math.floor(pos.count / 3)
  if (seedFaceIndex < 0 || seedFaceIndex >= triCount) return new THREE.BufferGeometry()

  const normals = new Float32Array(triCount * 3)
  const vA = new THREE.Vector3()
  const vB = new THREE.Vector3()
  const vC = new THREE.Vector3()
  const cb = new THREE.Vector3()
  const ab = new THREE.Vector3()

  for (let t = 0; t < triCount; t++) {
    vA.fromBufferAttribute(pos, t * 3)
    vB.fromBufferAttribute(pos, t * 3 + 1)
    vC.fromBufferAttribute(pos, t * 3 + 2)
    cb.subVectors(vC, vB).cross(ab.subVectors(vA, vB)).normalize()
    normals[t * 3] = cb.x
    normals[t * 3 + 1] = cb.y
    normals[t * 3 + 2] = cb.z
  }

  const seedN = new THREE.Vector3(
    normals[seedFaceIndex * 3],
    normals[seedFaceIndex * 3 + 1],
    normals[seedFaceIndex * 3 + 2]
  )
  if (seedN.lengthSq() < 0.5) return new THREE.BufferGeometry()

  const vertMap = new Map<string, number>()
  const triVerts = new Int32Array(triCount * 3)
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const idx = t * 3 + k
      const ix = Math.round(pos.getX(idx) * 1000)
      const iy = Math.round(pos.getY(idx) * 1000)
      const iz = Math.round(pos.getZ(idx) * 1000)
      const key = `${ix},${iy},${iz}`
      let vid = vertMap.get(key)
      if (vid === undefined) {
        vid = vertMap.size
        vertMap.set(key, vid)
      }
      triVerts[idx] = vid
    }
  }

  const vertToTris: number[][] = Array.from({ length: vertMap.size }, () => [])
  for (let t = 0; t < triCount; t++) {
    vertToTris[triVerts[t * 3]].push(t)
    vertToTris[triVerts[t * 3 + 1]].push(t)
    vertToTris[triVerts[t * 3 + 2]].push(t)
  }

  const visited = new Uint8Array(triCount)
  const patch: number[] = []
  const queue = [seedFaceIndex]
  visited[seedFaceIndex] = 1
  while (queue.length > 0) {
    const cur = queue.pop()!
    patch.push(cur)
    for (let k = 0; k < 3; k++) {
      for (const nb of vertToTris[triVerts[cur * 3 + k]]) {
        if (
          !visited[nb] &&
          seedN.x * normals[nb * 3] +
            seedN.y * normals[nb * 3 + 1] +
            seedN.z * normals[nb * 3 + 2] >=
            0.996
        ) {
          visited[nb] = 1
          queue.push(nb)
        }
      }
    }
  }

  const coords = new Float32Array(patch.length * 9)
  let off = 0
  for (const t of patch) {
    for (let k = 0; k < 3; k++) {
      const vi = t * 3 + k
      coords[off++] = pos.getX(vi) + seedN.x * 0.08
      coords[off++] = pos.getY(vi) + seedN.y * 0.08
      coords[off++] = pos.getZ(vi) + seedN.z * 0.08
    }
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(coords, 3))
  out.computeVertexNormals()
  return out
}

export function buildValidCsgBrush(rawGeom: THREE.BufferGeometry): Brush {
  let g = rawGeom.clone()
  for (const key of Object.keys(g.attributes)) {
    if (key !== "position") g.deleteAttribute(key)
  }
  g = mergeVertices(g, 1e-5)
  g.computeVertexNormals()
  g.setAttribute(
    "uv",
    new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)
  )
  const brush = new Brush(g)
  brush.updateMatrixWorld(true)
  return brush
}

export function findConnectedComponents(rawGeom: THREE.BufferGeometry): number[][] {
  const geom = rawGeom.index ? rawGeom.toNonIndexed() : rawGeom
  const pos = geom.attributes.position
  if (!pos) return []
  const triCount = Math.floor(pos.count / 3)
  if (triCount <= 1) return triCount === 1 ? [[0]] : []

  const vertMap = new Map<number, number>()
  const triVerts = new Int32Array(triCount * 3)
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const idx = t * 3 + k
      const ix = Math.round(pos.getX(idx) * 1000) + 1048576
      const iy = Math.round(pos.getY(idx) * 1000) + 1048576
      const iz = Math.round(pos.getZ(idx) * 1000) + 1048576
      const key = (ix * 2097152 + iy) * 2097152 + iz
      let vid = vertMap.get(key)
      if (vid === undefined) {
        vid = vertMap.size
        vertMap.set(key, vid)
      }
      triVerts[idx] = vid
    }
  }

  const vertToTris: number[][] = Array.from({ length: vertMap.size }, () => [])
  for (let t = 0; t < triCount; t++) {
    vertToTris[triVerts[t * 3]].push(t)
    vertToTris[triVerts[t * 3 + 1]].push(t)
    vertToTris[triVerts[t * 3 + 2]].push(t)
  }

  const visited = new Uint8Array(triCount)
  const components: number[][] = []
  const queue = new Int32Array(triCount)
  for (let t = 0; t < triCount; t++) {
    if (visited[t]) continue
    visited[t] = 1
    let head = 0
    let tail = 0
    queue[tail++] = t
    const comp: number[] = []
    while (head < tail) {
      const cur = queue[head++]
      comp.push(cur)
      for (let k = 0; k < 3; k++) {
        for (const nb of vertToTris[triVerts[cur * 3 + k]]) {
          if (!visited[nb]) {
            visited[nb] = 1
            queue[tail++] = nb
          }
        }
      }
    }
    components.push(comp)
  }
  return components
}

export function splitGeometryIntoParts(rawGeom: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const geom = rawGeom.index ? rawGeom.toNonIndexed() : rawGeom
  const pos = geom.attributes.position
  const color = geom.attributes.color
  const components = findConnectedComponents(geom)
  if (components.length <= 1) return [rawGeom]
  return components.map((tris) => {
    const arr = new Float32Array(tris.length * 9)
    const colorArr = color ? new Float32Array(tris.length * 9) : null
    let off = 0
    for (const t of tris) {
      for (let k = 0; k < 3; k++) {
        const vi = t * 3 + k
        arr[off++] = pos.getX(vi)
        arr[off++] = pos.getY(vi)
        arr[off++] = pos.getZ(vi)
        if (colorArr && color) {
          const colorOffset = (off - 3)
          colorArr[colorOffset] = color.getX(vi)
          colorArr[colorOffset + 1] = color.getY(vi)
          colorArr[colorOffset + 2] = color.getZ(vi)
        }
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute("position", new THREE.BufferAttribute(arr, 3))
    if (colorArr) g.setAttribute("color", new THREE.BufferAttribute(colorArr, 3))
    g.computeVertexNormals()
    return g
  })

}

export function createScaledEdgeGeometry(
  kind: "box" | "cylinder",
  baseDimCm: { x: number; y: number; z: number },
  scale: Scale3,
  sizeMm: number,
  mode: BevelMode
): THREE.BufferGeometry {
  const scaled = {
    x: baseDimCm.x * scale.sx * 10,
    y: baseDimCm.y * scale.sy * 10,
    z: baseDimCm.z * scale.sz * 10,
  }
  const geometry = createPrimitiveGeometry(kind, {
    dimMm: scaled,
    sizeMm,
    mode,
  })
  geometry.scale(1 / scale.sx, 1 / scale.sy, 1 / scale.sz)
  geometry.computeBoundingBox()
  geometry.computeVertexNormals()
  return geometry
}

export function mergeBakedGeometries(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalFloats = 0
  const nonIndexed = geoms.map((g) => {
    const ni = g.index ? g.toNonIndexed() : g
    totalFloats += ni.attributes.position.count * 3
    return ni
  })
  const merged = new Float32Array(totalFloats)
  let offset = 0
  for (const ni of nonIndexed) {
    const arr = ni.attributes.position.array as Float32Array
    merged.set(arr, offset)
    offset += arr.length
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(merged, 3))
  out.computeVertexNormals()
  return out
}

export function evaluateCsgGroup(
  solids: Array<{ geometry: THREE.BufferGeometry; color: string }>,
  holes: Array<{ geometry: THREE.BufferGeometry }>
): THREE.BufferGeometry {
  const evaluator = new Evaluator()
  evaluator.useGroups = false
  const holeBrushes = holes.map((h) => buildValidCsgBrush(h.geometry))
  const coloredGeoms: THREE.BufferGeometry[] = []

  for (const s of solids) {
    let partGeom: THREE.BufferGeometry
    if (holeBrushes.length === 0) {
      partGeom = s.geometry.index ? s.geometry.toNonIndexed() : s.geometry.clone()
    } else {
      let accBrush = buildValidCsgBrush(s.geometry)
      for (const hb of holeBrushes) {
        accBrush = evaluator.evaluate(accBrush, hb, SUBTRACTION)
      }
      partGeom = accBrush.geometry.index
        ? accBrush.geometry.toNonIndexed()
        : accBrush.geometry
    }
    const posCount = partGeom.attributes.position.count
    if (posCount === 0) continue
    const col = new THREE.Color(s.color || "#E2E8F0")
    const colArr = new Float32Array(posCount * 3)
    for (let i = 0; i < posCount; i++) {
      colArr[i * 3] = col.r
      colArr[i * 3 + 1] = col.g
      colArr[i * 3 + 2] = col.b
    }
    partGeom.setAttribute("color", new THREE.BufferAttribute(colArr, 3))
    partGeom.computeVertexNormals()
    coloredGeoms.push(partGeom)
  }

  if (!coloredGeoms.length) {
    let accBrush = buildValidCsgBrush(solids[0].geometry)
    for (let i = 1; i < solids.length; i++) {
      accBrush = evaluator.evaluate(
        accBrush,
        buildValidCsgBrush(solids[i].geometry),
        ADDITION
      )
    }
    for (const h of holes) {
      accBrush = evaluator.evaluate(
        accBrush,
        buildValidCsgBrush(h.geometry),
        SUBTRACTION
      )
    }
    accBrush.geometry.computeVertexNormals()
    return accBrush.geometry
  }

  let totalFloats = 0
  for (const g of coloredGeoms) totalFloats += g.attributes.position.count * 3
  const posMerged = new Float32Array(totalFloats)
  const colMerged = new Float32Array(totalFloats)
  let off = 0
  for (const g of coloredGeoms) {
    const pArr = g.attributes.position.array as Float32Array
    const cArr = g.attributes.color.array as Float32Array
    posMerged.set(pArr, off)
    colMerged.set(cArr, off)
    off += pArr.length
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(posMerged, 3))
  out.setAttribute("color", new THREE.BufferAttribute(colMerged, 3))
  out.computeVertexNormals()
  return out
}

let manifoldApi: any = null
export const manifoldReady: Promise<void> = Module({
  locateFile: () => manifoldWasmUrl,
})
  .then((api: any) => {
    api.setup()
    manifoldApi = api
  })
  .catch(() => {})

function evaluateManifoldUnion(
  solids: Array<{ geometry: THREE.BufferGeometry }>,
  holes: Array<{ geometry: THREE.BufferGeometry }>
): THREE.BufferGeometry {
  const { Manifold, Mesh } = manifoldApi
  const created: any[] = []
  const track = <T,>(item: T): T => {
    created.push(item)
    return item
  }
  const toManifoldFromComponent = (
    p: THREE.BufferAttribute | THREE.InterleavedBufferAttribute,
    compIndices: number[]
  ) => {
    const vertRemap = new Map<number, number>()
    const vertProps: number[] = []
    const triVerts = new Uint32Array(compIndices.length)
    const va = new THREE.Vector3()
    const vb = new THREE.Vector3()
    const vc = new THREE.Vector3()
    let volume = 0

    for (let i = 0; i < compIndices.length; i += 3) {
      const ia = compIndices[i]
      const ib = compIndices[i + 1]
      const ic = compIndices[i + 2]
      va.fromBufferAttribute(p, ia)
      vb.fromBufferAttribute(p, ib)
      vc.fromBufferAttribute(p, ic)
      volume += va.dot(vb.cross(vc))
      for (let k = 0; k < 3; k++) {
        const origIdx = compIndices[i + k]
        let mapped = vertRemap.get(origIdx)
        if (mapped === undefined) {
          mapped = vertRemap.size
          vertRemap.set(origIdx, mapped)
          vertProps.push(p.getX(origIdx), p.getY(origIdx), p.getZ(origIdx))
        }
        triVerts[i + k] = mapped
      }
    }

    if (volume < 0) {
      for (let i = 0; i < triVerts.length; i += 3) {
        const tmp = triVerts[i + 1]
        triVerts[i + 1] = triVerts[i + 2]
        triVerts[i + 2] = tmp
      }
    }

    const mesh = new Mesh({
      numProp: 3,
      vertProperties: new Float32Array(vertProps),
      triVerts,
    })
    try {
      const result = new Manifold(mesh)
      if (result.status() === "NoError") return track(result)
      result.delete()
    } catch {
      // Retry after Manifold's own open-edge vertex merge
    }
    mesh.merge()
    const mergedResult = new Manifold(mesh)
    if (mergedResult.status() !== "NoError") {
      mergedResult.delete()
      throw new Error("Mesh is not a valid solid.")
    }
    return track(mergedResult)
  }

  const toManifold = (source: THREE.BufferGeometry) => {
    let g = source.index ? source.toNonIndexed() : source.clone()
    for (const key of Object.keys(g.attributes)) {
      if (key !== "position") g.deleteAttribute(key)
    }
    g = mergeVertices(g, 1e-6)
    const p = g.getAttribute("position")
    const rawIx = g.index?.array
    if (!p || !rawIx) throw new Error("Mesh is not a valid solid.")

    const cleanIndices: number[] = []
    const va = new THREE.Vector3()
    const vb = new THREE.Vector3()
    const vc = new THREE.Vector3()
    const ab = new THREE.Vector3()
    const ac = new THREE.Vector3()
    for (let i = 0; i + 2 < rawIx.length; i += 3) {
      const ia = rawIx[i]
      const ib = rawIx[i + 1]
      const ic = rawIx[i + 2]
      if (ia === ib || ib === ic || ic === ia) continue
      va.fromBufferAttribute(p, ia)
      vb.fromBufferAttribute(p, ib)
      vc.fromBufferAttribute(p, ic)
      if (ab.subVectors(vb, va).cross(ac.subVectors(vc, va)).lengthSq() <= 1e-20) {
        continue
      }
      cleanIndices.push(ia, ib, ic)
    }
    if (!cleanIndices.length) throw new Error("Mesh is not a valid solid.")

    const faceCount = cleanIndices.length / 3
    const vertToFaces: number[][] = Array.from({ length: p.count }, () => [])
    for (let f = 0; f < faceCount; f++) {
      const o = f * 3
      vertToFaces[cleanIndices[o]].push(f)
      vertToFaces[cleanIndices[o + 1]].push(f)
      vertToFaces[cleanIndices[o + 2]].push(f)
    }
    const visited = new Uint8Array(faceCount)
    const components: number[][] = []
    const queue: number[] = []
    for (let start = 0; start < faceCount; start++) {
      if (visited[start]) continue
      visited[start] = 1
      queue.push(start)
      const compIndices: number[] = []
      while (queue.length) {
        const f = queue.pop()!
        const o = f * 3
        compIndices.push(cleanIndices[o], cleanIndices[o + 1], cleanIndices[o + 2])
        for (let k = 0; k < 3; k++) {
          for (const nb of vertToFaces[cleanIndices[o + k]]) {
            if (!visited[nb]) {
              visited[nb] = 1
              queue.push(nb)
            }
          }
        }
      }
      components.push(compIndices)
    }

    if (components.length === 1) {
      return toManifoldFromComponent(p, components[0])
    }
    return track(
      Manifold.union(
        components.map((compIndices) => toManifoldFromComponent(p, compIndices))
      )
    )
  }
  try {
    let result = Manifold.union(solids.map((item) => toManifold(item.geometry)))
    track(result)
    if (holes.length) {
      result = Manifold.difference(
        result,
        Manifold.union(holes.map((item) => toManifold(item.geometry)))
      )
      track(result)
    }
    const mesh = result.getMesh()
    const out = new THREE.BufferGeometry()
    out.setAttribute(
      "position",
      new THREE.BufferAttribute(Float32Array.from(mesh.vertProperties), mesh.numProp)
    )
    out.setIndex(new THREE.BufferAttribute(Uint32Array.from(mesh.triVerts), 1))
    const nonIndexed = out.toNonIndexed()
    nonIndexed.computeVertexNormals()
    return nonIndexed
  } finally {
    for (const item of created) item.delete()
  }
}

export function evaluateCsgUnion(
  solids: Array<{ geometry: THREE.BufferGeometry }>,
  holes: Array<{ geometry: THREE.BufferGeometry }>
): THREE.BufferGeometry {
  if (!solids.length) throw new Error("Cannot unify without solid geometry.")
  if (manifoldApi) {
    try {
      return evaluateManifoldUnion(solids, holes)
    } catch (error) {
      console.warn("Manifold union failed, using fallback.", error)
    }
  }

  const evaluator = new Evaluator()
  evaluator.useGroups = false
  let result = buildValidCsgBrush(solids[0].geometry)

  for (let i = 1; i < solids.length; i++) {
    result = evaluator.evaluate(
      result,
      buildValidCsgBrush(solids[i].geometry),
      ADDITION
    )
  }
  for (const hole of holes) {
    result = evaluator.evaluate(
      result,
      buildValidCsgBrush(hole.geometry),
      SUBTRACTION
    )
  }

  const geometry = result.geometry.index
    ? result.geometry.toNonIndexed()
    : result.geometry
  geometry.computeVertexNormals()
  return geometry
}

export function evaluateAssemblyCsg(
  objects: SceneObject[],
  assembly: SceneObject
): THREE.BufferGeometry | null {
  if (!assembly.visible) return null
  const solids: THREE.BufferGeometry[] = []
  const holes: THREE.BufferGeometry[] = []
  const assemblyWorldInverse = worldMatrixOf(objects, assembly).invert()

  for (const child of objects) {
    if (
      child.parentId !== assembly.id ||
      child.isGhostContext ||
      !child.visible
    ) {
      continue
    }

    const geometry = child.isAssembly
      ? evaluateAssemblyCsg(objects, child)
      : child.geometry.clone()
    if (!geometry) continue
    geometry.applyMatrix4(
      assemblyWorldInverse.clone().multiply(worldMatrixOf(objects, child))
    )
    ;(isHoleWithinAssembly(objects, child, assembly.id) ? holes : solids).push(
      geometry
    )
  }

  if (!solids.length) return null
  if (!holes.length && solids.length === 1) return solids[0]
  return evaluateCsgUnion(
    solids.map((geometry) => ({ geometry })),
    holes.map((geometry) => ({ geometry }))
  )
}

export type BakedExportPart = {
  geometry: THREE.BufferGeometry
  name: string
  color: string
}

function isVisibleDescendant(
  objects: SceneObject[],
  object: SceneObject,
  assemblyId: string
): boolean {
  let current: SceneObject | undefined = object
  const visited = new Set<string>()
  while (current && current.id !== assemblyId && !visited.has(current.id)) {
    visited.add(current.id)
    if (!current.visible) return false
    const parentId: string | null | undefined = current.parentId
    current = parentId
      ? objects.find((item) => item.id === parentId)
      : undefined
  }
  return current?.id === assemblyId
}

function bakeHoleSubtractions(
  solids: BakedExportPart[],
  holes: THREE.BufferGeometry[]
): BakedExportPart[] {
  if (!holes.length) return solids

  const holeBounds = holes.map((geometry) => {
    geometry.computeBoundingBox()
    return geometry.boundingBox
  })
  return solids.map((solid) => {
    solid.geometry.computeBoundingBox()
    const bounds = solid.geometry.boundingBox
    if (!bounds) return solid
    const intersecting = holes.filter((_, index) => {
      const holeBox = holeBounds[index]
      return Boolean(holeBox && bounds.intersectsBox(holeBox))
    })
    if (!intersecting.length) return solid
    return {
      ...solid,
      geometry: evaluateCsgUnion(
        [{ geometry: solid.geometry }],
        intersecting.map((geometry) => ({ geometry }))
      ),
    }
  })
}

function bakeMatrix(
  geometry: THREE.BufferGeometry,
  matrix: THREE.Matrix4
): THREE.BufferGeometry {
  const baked = geometry.clone().applyMatrix4(matrix)
  if (matrix.determinant() < 0) {
    const index = baked.index
    const positions = baked.getAttribute("position")
    if (index) {
      for (let i = 0; i + 2 < index.count; i += 3) {
        const b = index.getX(i + 1)
        index.setX(i + 1, index.getX(i + 2))
        index.setX(i + 2, b)
      }
    } else if (positions) {
      for (let i = 0; i + 2 < positions.count; i += 3) {
        const bx = positions.getX(i + 1)
        const by = positions.getY(i + 1)
        const bz = positions.getZ(i + 1)
        positions.setXYZ(
          i + 1,
          positions.getX(i + 2),
          positions.getY(i + 2),
          positions.getZ(i + 2)
        )
        positions.setXYZ(i + 2, bx, by, bz)
      }
    }
  }
  baked.computeVertexNormals()
  baked.computeBoundingBox()
  return baked
}

export function buildBakedExportParts(
  objects: SceneObject[],
  roots: SceneObject[]
): BakedExportPart[] {
  const parts: BakedExportPart[] = []

  for (const object of roots) {
    if (!object.visible || object.isHole || object.isGhostContext) continue

    if (object.isAssembly) {
      const descendants = objects.filter(
        (child) =>
          !child.isAssembly &&
          !child.isGhostContext &&
          isVisibleDescendant(objects, child, object.id)
      )
      const solids: BakedExportPart[] = []
      const holes: THREE.BufferGeometry[] = []
      for (const child of descendants) {
        const geometry = bakeMatrix(child.geometry, worldMatrixOf(objects, child))
        if (isHoleWithinAssembly(objects, child, object.id)) {
          holes.push(geometry)
        } else {
          solids.push({
            geometry,
            name: child.name,
            color: child.color,
          })
        }
      }
      parts.push(...bakeHoleSubtractions(solids, holes))
      continue
    }

    if (object.groupChildren?.length) {
      const origin = object.groupOriginWorld || { cx: 0, cy: 0, minZ: 0 }
      const groupLocal = new THREE.Matrix4().makeTranslation(
        -origin.cx,
        -origin.cy,
        -origin.minZ
      )
      const groupWorld = worldMatrixOf(objects, object)
      const bake = groupWorld.clone().multiply(groupLocal)
      const visible = object.groupChildren.filter(
        (child) => child.visible !== false
      )
      const solids = visible
        .filter((child) => !child.isHole)
        .map((child) => ({
          geometry: bakeMatrix(child.geometry, bake),
          name: child.name,
          color: child.color,
        }))
      const holes = visible
        .filter((child) => child.isHole)
        .map((child) => bakeMatrix(child.geometry, bake))
      parts.push(...bakeHoleSubtractions(solids, holes))
      continue
    }

    parts.push({
      geometry: bakeMatrix(object.geometry, worldMatrixOf(objects, object)),
      name: object.name,
      color: object.color,
    })
  }

  return parts.filter(
    (part) => (part.geometry.getAttribute("position")?.count ?? 0) > 0
  )
}

export function buildCleanSolidGeometry(
  group: SceneObject,
  objects: SceneObject[]
): THREE.BufferGeometry {
  let geometry: THREE.BufferGeometry | null
  if (group.isAssembly) {
    geometry = evaluateAssemblyCsg(objects, group)
  } else if (group.groupChildren?.length) {
    const origin = group.groupOriginWorld || { cx: 0, cy: 0, minZ: 0 }
    const toGroupLocal = new THREE.Matrix4().makeTranslation(
      -origin.cx,
      -origin.cy,
      -origin.minZ
    )
    const children = group.groupChildren
      .filter((child) => group.visible && child.visible !== false)
      .map((child) => ({
        ...child,
        geometry: child.geometry.clone().applyMatrix4(toGroupLocal),
      }))
    const solids = children.filter((child) => !child.isHole)
    const holes = children.filter((child) => child.isHole)
    geometry = solids.length
      ? evaluateCsgUnion(
          solids.map((child) => ({ geometry: child.geometry })),
          holes.map((child) => ({ geometry: child.geometry }))
        )
      : null
  } else {
    geometry = null
  }
  if (!geometry) throw new Error("Group has no visible solid geometry.")

  const weldedSource = geometry.index ? geometry.toNonIndexed() : geometry.clone()
  for (const name of Object.keys(weldedSource.attributes)) {
    if (name !== "position") weldedSource.deleteAttribute(name)
  }
  const welded = mergeVertices(weldedSource, 1e-6)
  const position = welded.getAttribute("position")
  const weldedIndex = welded.index
  if (!position || !weldedIndex) {
    throw new Error("Could not weld group geometry.")
  }

  const indices: number[] = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  for (let i = 0; i + 2 < weldedIndex.count; i += 3) {
    const ia = weldedIndex.getX(i)
    const ib = weldedIndex.getX(i + 1)
    const ic = weldedIndex.getX(i + 2)
    a.fromBufferAttribute(position, ia)
    b.fromBufferAttribute(position, ib)
    c.fromBufferAttribute(position, ic)
    if (
      ia === ib ||
      ib === ic ||
      ic === ia ||
      ab.subVectors(b, a).cross(ac.subVectors(c, a)).lengthSq() <= 1e-20
    ) {
      continue
    }
    indices.push(ia, ib, ic)
  }
  if (!indices.length) throw new Error("Group produced empty geometry.")
  const buildClean = () => {
    const oriented = new THREE.BufferGeometry()
    oriented.setAttribute("position", position.clone())
    oriented.setIndex(indices)
    const out = toCreasedNormals(oriented, THREE.MathUtils.degToRad(45))
    out.computeBoundingBox()
    out.computeBoundingSphere()
    return out
  }

  const edgeFaces = new Map<string, Array<{ face: number; direction: number }>>()
  const addEdge = (face: number, from: number, to: number) => {
    const low = Math.min(from, to)
    const high = Math.max(from, to)
    const key = `${low}:${high}`
    const entries = edgeFaces.get(key) || []
    entries.push({ face, direction: from === low ? 1 : -1 })
    edgeFaces.set(key, entries)
  }
  for (let face = 0; face < indices.length / 3; face++) {
    const offset = face * 3
    const ia = indices[offset]
    const ib = indices[offset + 1]
    const ic = indices[offset + 2]
    addEdge(face, ia, ib)
    addEdge(face, ib, ic)
    addEdge(face, ic, ia)
  }

  const neighbors: Array<Array<{ face: number; flip: boolean }>> = Array.from(
    { length: indices.length / 3 },
    () => []
  )
  for (const faces of edgeFaces.values()) {
    if (faces.length !== 2) continue
    const [first, second] = faces
    const flip = first.direction === second.direction
    neighbors[first.face].push({ face: second.face, flip })
    neighbors[second.face].push({ face: first.face, flip })
  }
  const flips = new Int8Array(neighbors.length).fill(-1)
  for (let start = 0; start < flips.length; start++) {
    if (flips[start] !== -1) continue
    flips[start] = 0
    const queue = [start]
    const component: number[] = []
    while (queue.length) {
      const current = queue.pop()!
      component.push(current)
      for (const neighbor of neighbors[current]) {
        const required = flips[current] ^ Number(neighbor.flip)
        if (flips[neighbor.face] === -1) {
          flips[neighbor.face] = required
          queue.push(neighbor.face)
        }
      }
    }

    let signedVolume = 0
    for (const face of component) {
      const offset = face * 3
      let ia = indices[offset]
      let ib = indices[offset + 1]
      let ic = indices[offset + 2]
      if (flips[face]) [ib, ic] = [ic, ib]
      a.fromBufferAttribute(position, ia)
      b.fromBufferAttribute(position, ib)
      c.fromBufferAttribute(position, ic)
      signedVolume += a.dot(ab.copy(b).cross(c))
      indices[offset] = ia
      indices[offset + 1] = ib
      indices[offset + 2] = ic
    }
    if (signedVolume < 0) {
      for (const face of component) {
        const offset = face * 3
        ;[indices[offset + 1], indices[offset + 2]] = [
          indices[offset + 2],
          indices[offset + 1],
        ]
      }
    }
  }

  return buildClean()
}

function solveSymmetric3x3Pseudoinverse(
  a00: number,
  a01: number,
  a02: number,
  a11: number,
  a12: number,
  a22: number,
  bx: number,
  by: number,
  bz: number
): [number, number, number] {
  const d = [
    [a00, a01, a02],
    [a01, a11, a12],
    [a02, a12, a22],
  ]
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]

  for (let iter = 0; iter < 15; iter++) {
    let p = 0
    let q = 1
    let maxOff = Math.abs(d[0][1])
    if (Math.abs(d[0][2]) > maxOff) {
      maxOff = Math.abs(d[0][2])
      p = 0
      q = 2
    }
    if (Math.abs(d[1][2]) > maxOff) {
      maxOff = Math.abs(d[1][2])
      p = 1
      q = 2
    }
    if (maxOff < 1e-10) break

    const app = d[p][p]
    const aqq = d[q][q]
    const apq = d[p][q]
    const tau = (aqq - app) / (2 * apq)
    const t =
      tau >= 0
        ? 1 / (tau + Math.sqrt(1 + tau * tau))
        : -1 / (-tau + Math.sqrt(1 + tau * tau))
    const c = 1 / Math.sqrt(1 + t * t)
    const s = t * c

    d[p][p] = app - t * apq
    d[q][q] = aqq + t * apq
    d[p][q] = 0
    d[q][p] = 0

    const r = 3 - p - q
    const drp = d[r][p]
    const drq = d[r][q]
    d[r][p] = c * drp - s * drq
    d[p][r] = d[r][p]
    d[r][q] = s * drp + c * drq
    d[q][r] = d[r][q]

    for (let k = 0; k < 3; k++) {
      const vkp = v[k][p]
      const vkq = v[k][q]
      v[k][p] = c * vkp - s * vkq
      v[k][q] = s * vkp + c * vkq
    }
  }

  const maxEig = Math.max(d[0][0], d[1][1], d[2][2])
  if (maxEig <= 1e-10) return [0, 0, 0]
  const tol = maxEig * 0.01

  let rx = 0
  let ry = 0
  let rz = 0
  for (let j = 0; j < 3; j++) {
    const eig = d[j][j]
    if (eig <= tol) continue
    const ex = v[0][j]
    const ey = v[1][j]
    const ez = v[2][j]
    const scale = (ex * bx + ey * by + ez * bz) / eig
    rx += scale * ex
    ry += scale * ey
    rz += scale * ez
  }
  return [rx, ry, rz]
}

export function inflateGeometry(
  baseGeometry: THREE.BufferGeometry,
  offsetMm: number
): THREE.BufferGeometry {
  const src = baseGeometry.index ? baseGeometry.toNonIndexed() : baseGeometry
  const pos = src.getAttribute("position")
  if (!pos || pos.count < 3 || Math.abs(offsetMm) < 1e-6) {
    const out = src === baseGeometry ? baseGeometry.clone() : src
    out.computeBoundingBox()
    out.computeBoundingSphere()
    return out
  }

  const weldEps = 1e-3
  const weldEpsSq = weldEps * weldEps
  const invCell = 1 / weldEps
  const cellMap = new Map<string, number[]>()
  const weldedCoords: number[] = []
  const vertToWelded = new Int32Array(pos.count)
  let weldedCount = 0

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const cx = Math.floor(x * invCell)
    const cy = Math.floor(y * invCell)
    const cz = Math.floor(z * invCell)

    let found = -1
    for (let dx = -1; dx <= 1 && found < 0; dx++) {
      for (let dy = -1; dy <= 1 && found < 0; dy++) {
        for (let dz = -1; dz <= 1 && found < 0; dz++) {
          const bucket = cellMap.get(`${cx + dx}_${cy + dy}_${cz + dz}`)
          if (!bucket) continue
          for (let b = 0; b < bucket.length; b++) {
            const wid = bucket[b]
            const wo = wid * 3
            const ddx = weldedCoords[wo] - x
            const ddy = weldedCoords[wo + 1] - y
            const ddz = weldedCoords[wo + 2] - z
            if (ddx * ddx + ddy * ddy + ddz * ddz <= weldEpsSq) {
              found = wid
              break
            }
          }
        }
      }
    }

    if (found < 0) {
      found = weldedCount++
      weldedCoords.push(x, y, z)
      const key = `${cx}_${cy}_${cz}`
      const bucket = cellMap.get(key)
      if (bucket) bucket.push(found)
      else cellMap.set(key, [found])
    }
    vertToWelded[i] = found
  }
  // Collect unique plane normals + total triangle area per welded vertex
  const weldedPlanes: number[][] = Array.from({ length: weldedCount }, () => [])
  const weldedAreas: number[][] = Array.from({ length: weldedCount }, () => [])
  const pA = new THREE.Vector3()
  const pB = new THREE.Vector3()
  const pC = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const fn = new THREE.Vector3()

  const addPlaneNormal = (
    wid: number,
    nx: number,
    ny: number,
    nz: number,
    area: number
  ) => {
    const planes = weldedPlanes[wid]
    const areas = weldedAreas[wid]
    for (let i = 0; i < areas.length; i++) {
      const pi = i * 3
      if (planes[pi] * nx + planes[pi + 1] * ny + planes[pi + 2] * nz > 0.999) {
        areas[i] += area
        return
      }
    }
    planes.push(nx, ny, nz)
    areas.push(area)
  }

  for (let i = 0; i + 2 < pos.count; i += 3) {
    pA.fromBufferAttribute(pos, i)
    pB.fromBufferAttribute(pos, i + 1)
    pC.fromBufferAttribute(pos, i + 2)
    ab.subVectors(pB, pA)
    ac.subVectors(pC, pA)
    fn.crossVectors(ab, ac)
    const lenSq = fn.lengthSq()
    const abLenSq = ab.lengthSq()
    const acLenSq = ac.lengthSq()
    if (lenSq <= 1e-12 || lenSq <= 1e-8 * abLenSq * acLenSq) continue
    const len = Math.sqrt(lenSq)
    fn.divideScalar(len)

    addPlaneNormal(vertToWelded[i], fn.x, fn.y, fn.z, len)
    addPlaneNormal(vertToWelded[i + 1], fn.x, fn.y, fn.z, len)
    addPlaneNormal(vertToWelded[i + 2], fn.x, fn.y, fn.z, len)
  }

  const maxDisp = Math.abs(offsetMm) * 2
  const displaced = new Float32Array(weldedCount * 3)
  for (let w = 0; w < weldedCount; w++) {
    const o = w * 3
    const planes = weldedPlanes[w]
    const areas = weldedAreas[w]
    if (areas.length === 0) {
      displaced[o] = weldedCoords[o]
      displaced[o + 1] = weldedCoords[o + 1]
      displaced[o + 2] = weldedCoords[o + 2]
      continue
    }

    let a00 = 0
    let a01 = 0
    let a02 = 0
    let a11 = 0
    let a12 = 0
    let a22 = 0
    let bx = 0
    let by = 0
    let bz = 0
    for (let i = 0; i < areas.length; i++) {
      const pi = i * 3
      const nx = planes[pi]
      const ny = planes[pi + 1]
      const nz = planes[pi + 2]
      // Drop folded/inverted CSG sliver normals that oppose a larger-area face at this vertex
      let dominatedByOpposite = false
      for (let j = 0; j < areas.length; j++) {
        if (i === j) continue
        const pj = j * 3
        const dot = nx * planes[pj] + ny * planes[pj + 1] + nz * planes[pj + 2]
        if (dot < -0.99 && areas[j] > areas[i]) {
          dominatedByOpposite = true
          break
        }
      }
      if (dominatedByOpposite) continue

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

    let [dx, dy, dz] = solveSymmetric3x3Pseudoinverse(
      a00,
      a01,
      a02,
      a11,
      a12,
      a22,
      bx,
      by,
      bz
    )
    const dispLen = Math.hypot(dx, dy, dz)
    if (dispLen > maxDisp && dispLen > 1e-12) {
      const clampScale = maxDisp / dispLen
      dx *= clampScale
      dy *= clampScale
      dz *= clampScale
    }

    displaced[o] = weldedCoords[o] + dx
    displaced[o + 1] = weldedCoords[o + 1] + dy
    displaced[o + 2] = weldedCoords[o + 2] + dz
  }

  if (offsetMm < 0) {
    // Keep large flat faces flat: clusters of coplanar triangles define planes;
    // vertices adjacent to such a plane must not end up outside its offset plane.
    type PlaneCluster = {
      n: THREE.Vector3
      d: number
      area: number
      verts: Set<number>
      neighbors: Set<number>
    }
    const clusters: PlaneCluster[] = []
    let totalArea = 0
    for (let i = 0; i + 2 < pos.count; i += 3) {
      pA.fromBufferAttribute(pos, i)
      pB.fromBufferAttribute(pos, i + 1)
      pC.fromBufferAttribute(pos, i + 2)
      ab.subVectors(pB, pA)
      ac.subVectors(pC, pA)
      fn.crossVectors(ab, ac)
      const len = fn.length()
      if (len <= 1e-9) continue
      fn.divideScalar(len)
      const d = fn.dot(pA)
      totalArea += len
      let cl = clusters.find(
        (c) => c.n.dot(fn) > 0.9999 && Math.abs(c.d - d) < 2e-3
      )
      if (!cl) {
        cl = {
          n: fn.clone(),
          d,
          area: 0,
          verts: new Set(),
          neighbors: new Set(),
        }
        clusters.push(cl)
      }
      cl.area += len
      cl.verts.add(vertToWelded[i])
      cl.verts.add(vertToWelded[i + 1])
      cl.verts.add(vertToWelded[i + 2])
    }
    const big = clusters.filter((c) => c.area >= totalArea * 0.02)
    if (big.length > 0) {
      for (let i = 0; i + 2 < pos.count; i += 3) {
        const t = [vertToWelded[i], vertToWelded[i + 1], vertToWelded[i + 2]]
        for (const c of big) {
          for (let k = 0; k < 3; k++) {
            if (!c.verts.has(t[k])) continue
            for (let m = 0; m < 3; m++) {
              if (!c.verts.has(t[m])) c.neighbors.add(t[m])
            }
          }
        }
      }
      for (const c of big) {
        const limit = c.d + offsetMm
        c.neighbors.forEach((w) => {
          const o = w * 3
          const s =
            c.n.x * displaced[o] +
            c.n.y * displaced[o + 1] +
            c.n.z * displaced[o + 2] -
            limit
          if (s > 0) {
            displaced[o] -= s * c.n.x
            displaced[o + 1] -= s * c.n.y
            displaced[o + 2] -= s * c.n.z
          }
        })
      }
    }
  }

  const outPos = new Float32Array(pos.count * 3)
  for (let i = 0; i < pos.count; i++) {
    const o = i * 3
    const wo = vertToWelded[i] * 3
    outPos[o] = displaced[wo]
    outPos[o + 1] = displaced[wo + 1]
    outPos[o + 2] = displaced[wo + 2]
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(outPos, 3))
  const colorAttr = src.getAttribute("color")
  if (colorAttr) {
    out.setAttribute("color", colorAttr.clone())
  }
  out.computeVertexNormals()
  out.computeBoundingBox()
  out.computeBoundingSphere()
  if (src !== baseGeometry) src.dispose()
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

// Rebuilds the surface from a signed distance field shifted by offsetMm.
// Thin walls and curved-to-flat transitions cannot cross, at the cost of
// rounding edges to roughly the resolution.
export function remeshOffsetGeometry(
  baseGeometry: THREE.BufferGeometry,
  offsetMm: number,
  resolutionMm: number
): THREE.BufferGeometry {
  if (!manifoldApi) return inflateGeometry(baseGeometry, offsetMm)
  const src = baseGeometry.index ? baseGeometry.toNonIndexed() : baseGeometry
  const pos = src.getAttribute("position")
  if (!pos || pos.count < 3) return baseGeometry.clone()
  src.computeBoundingBox()
  const bb = src.boundingBox!
  const triCount = Math.floor(pos.count / 3)

  let res = Math.max(0.02, resolutionMm)
  const pad = Math.max(0, offsetMm) + 2 * res
  const sizeX = bb.max.x - bb.min.x + 2 * pad
  const sizeY = bb.max.y - bb.min.y + 2 * pad
  const sizeZ = bb.max.z - bb.min.z + 2 * pad
  const maxNodes = 2.5e6
  const nodesAt = (r: number) =>
    (Math.ceil(sizeX / r) + 1) * (Math.ceil(sizeY / r) + 1) * (Math.ceil(sizeZ / r) + 1)
  while (nodesAt(res) > maxNodes) res *= 1.1
  const nx = Math.ceil(sizeX / res) + 1
  const ny = Math.ceil(sizeY / res) + 1
  const nz = Math.ceil(sizeZ / res) + 1
  // Shift the grid so nodes never sit exactly on axis-aligned faces (sign noise)
  const ox = bb.min.x - pad - res * 0.5137
  const oy = bb.min.y - pad - res * 0.3719
  const oz = bb.min.z - pad - res * 0.6281
  const band = Math.abs(offsetMm) + 2.5 * res
  const bandSq = band * band
  const field = new Float32Array(nx * ny * nz).fill(band)
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i

  const columns: number[][] = new Array(ny * nz)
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

    // Ray parity along +x for inside/outside sign
    const det = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
    if (Math.abs(det) < 1e-14) continue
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
        if (columns[ci]) columns[ci].push(x)
        else columns[ci] = [x]
      }
    }
  }

  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      const xs = columns[k * ny + j]
      if (xs) xs.sort((p, q) => p - q)
      let crossed = 0
      let ptr = 0
      for (let i = 0; i < nx; i++) {
        const x = ox + i * res
        while (xs && ptr < xs.length && xs[ptr] < x) {
          ptr++
          crossed++
        }
        if (crossed & 1) field[at(i, j, k)] *= -1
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
  let result: any = null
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
    out.setIndex(new THREE.BufferAttribute(Uint32Array.from(mesh.triVerts), 1))

    // Taubin smoothing (shrink + inflate passes) removes voxel stair-stepping without shrinking the volume
    const pos = out.getAttribute("position") as THREE.BufferAttribute
    const tri = mesh.triVerts as Uint32Array
    const nv = pos.count
    const nbrs: Set<number>[] = Array.from({ length: nv }, () => new Set<number>())
    for (let t = 0; t < tri.length; t += 3) {
      for (let e = 0; e < 3; e++) {
        const a = tri[t + e], b = tri[t + (e + 1) % 3]
        nbrs[a].add(b)
        nbrs[b].add(a)
      }
    }
    const arr = pos.array as Float32Array
    const tmp = new Float32Array(arr.length)
    const pass = (k: number) => {
      for (let v = 0; v < nv; v++) {
        const n = nbrs[v]
        if (n.size === 0) continue
        let cx = 0, cy = 0, cz = 0
        n.forEach(u => { cx += arr[u * 3]; cy += arr[u * 3 + 1]; cz += arr[u * 3 + 2] })
        const inv = 1 / n.size
        tmp[v * 3] = arr[v * 3] + k * (cx * inv - arr[v * 3])
        tmp[v * 3 + 1] = arr[v * 3 + 1] + k * (cy * inv - arr[v * 3 + 1])
        tmp[v * 3 + 2] = arr[v * 3 + 2] + k * (cz * inv - arr[v * 3 + 2])
      }
      arr.set(tmp)
    }
    for (let i = 0; i < 6; i++) {
      pass(0.5)
      pass(-0.53)
    }
    pos.needsUpdate = true

    const flat = out.toNonIndexed()
    flat.computeVertexNormals()
    flat.computeBoundingBox()
    flat.computeBoundingSphere()
    return flat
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
function remeshLevelTriangleCount(level: number): number {
  const clampedLevel = Math.max(1, Math.min(5, Math.round(level)))
  const triangleCounts = [4_000, 8_000, 16_000, 32_000, 64_000]
  return triangleCounts[clampedLevel - 1]
}

export function calculateVoxelSizeFromTargetTriangles(
  geometry: THREE.BufferGeometry,
  targetTriangleLevel: number
): number {
  const targetTriCount = remeshLevelTriangleCount(targetTriangleLevel)
  if (targetTriCount < 100) return 10 // Safety floor
  
  geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  if (!bb || bb.isEmpty()) return 10
  
  // Marching-cubes meshes have roughly 2 surface triangles per voxel square.
  // This estimate is independent of model scale because it uses the model's
  // bounding-box surface area in world units.
  const sx = bb.max.x - bb.min.x
  const sy = bb.max.y - bb.min.y
  const sz = bb.max.z - bb.min.z
  const surfaceArea = 2 * (sx * sy + sy * sz + sz * sx)

  const voxelSize = Math.max(0.02, Math.sqrt((2 * surfaceArea) / targetTriCount))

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
  const maxNodes = 2.5e6
  
  let safeSize = initialVoxelSize
  while ((Math.ceil(sizeX / safeSize) + 1) * (Math.ceil(sizeY / safeSize) + 1) * (Math.ceil(sizeZ / safeSize) + 1) > maxNodes) {
    safeSize *= 1.05
  }
  
  return safeSize
}

export function remeshObject(obj: SceneObject, targetTriangleLevel: number): SceneObject {
  if (obj.isAssembly || !(targetTriangleLevel >= 1)) return obj
  const { sx, sy, sz } = obj.scale
  const ok = Math.abs(sx) > 1e-6 && Math.abs(sy) > 1e-6 && Math.abs(sz) > 1e-6
  const scaled = obj.geometry.clone()
  if (ok) scaled.scale(sx, sy, sz)
  
  // Derive voxel size from target triangle count and mesh surface area
  let voxelSize = calculateVoxelSizeFromTargetTriangles(scaled, targetTriangleLevel)
  voxelSize = calculateSafeMaxVoxelSize(scaled, voxelSize)
  
  const remeshed = remeshOffsetGeometry(scaled, 0, voxelSize)
  scaled.dispose()
  if (ok) remeshed.scale(1 / sx, 1 / sy, 1 / sz)
  remeshed.computeVertexNormals()
  remeshed.computeBoundingBox()
  remeshed.computeBoundingSphere()
  return {
    ...obj,
    geometry: remeshed,
    inflateBaseGeometry: undefined,
    inflateMm: undefined,
    baseDim: baseDimCmFromGeometry(remeshed),
    primitiveKind: undefined,
    boxEdgeTreatment: undefined,
    boxEdgeSizeMm: undefined,
    cylinderEdgeTreatment: undefined,
    cylinderEdgeSizeMm: undefined,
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
    boxEdgeTreatment: undefined,
    boxEdgeSizeMm: undefined,
    cylinderEdgeTreatment: undefined,
    cylinderEdgeSizeMm: undefined,
  }
}

