import * as THREE from "three"
import { SimplifyModifier } from "three/examples/jsm/modifiers/SimplifyModifier.js"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { SUBTRACTION, ADDITION, Brush, Evaluator } from "three-bvh-csg"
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
  descendantsOf,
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
  g = mergeVertices(g, 1e-4)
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

export function evaluateCsgUnion(
  solids: Array<{ geometry: THREE.BufferGeometry }>,
  holes: Array<{ geometry: THREE.BufferGeometry }>
): THREE.BufferGeometry {
  if (!solids.length) throw new Error("Cannot unify without solid geometry.")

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

  for (const child of descendantsOf(objects, assembly.id)) {
    if (child.isAssembly) continue

    let ancestor: SceneObject | undefined = child
    let visible = true
    while (ancestor && ancestor.id !== assembly.id) {
      if (!ancestor.visible) {
        visible = false
        break
      }
      ancestor = ancestor.parentId
        ? objects.find((item) => item.id === ancestor!.parentId)
        : undefined
    }
    if (!visible || ancestor?.id !== assembly.id) continue

    const geometry = child.geometry.clone()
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
