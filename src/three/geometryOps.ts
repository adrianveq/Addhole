import * as THREE from "three"
import { SimplifyModifier } from "three/examples/jsm/modifiers/SimplifyModifier.js"
import {
  mergeVertices,
  toCreasedNormals,
} from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { SUBTRACTION, ADDITION, Brush, Evaluator } from "three-bvh-csg"
import Module from "manifold-3d"
import manifoldWasmUrl from "manifold-3d/manifold.wasm?url"
import { unshrinkWeldedVertices } from "./hardEdgeUnshrink"
import {
  BevelMode,
  DEFAULT_PIPE_DIMENSIONS,
  DEFAULT_PRISM_WALLS,
  DEFAULT_TORUS_DIMENSIONS,
  EdgeBevelPrimitiveKind,
  clearedPrimitiveEdgeFields,
  PipeDimensions,
  PrimitiveKind,
  RingDimensions,
  Scale3,
  SceneObject,
  VectorShapeData,
} from "../types/editor"
import {
  assemblySolidDisplayColor,
  effectivePartDisplayColor,
  isHoleWithinAssembly,
  worldMatrixOf,
} from "../utils/objectGroups"

const MESH_DISPLAY_COLOR_FALLBACK = "#E2E8F0"

function meshDisplayColor(
  part: Pick<SceneObject, "color" | "geometry" | "isHole">
): string {
  return (
    effectivePartDisplayColor(part) || part.color || MESH_DISPLAY_COLOR_FALLBACK
  )
}
import { createTextPrimitivePreviewGeometry } from "./textShape"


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

/** Weld UV / primitive seams so solid distance-field ops see one closed surface. */
export function sealCoincidentVertices(
  geometry: THREE.BufferGeometry,
  tolerance = 1e-5
): THREE.BufferGeometry {
  const stripped = geometry.clone()
  for (const key of Object.keys(stripped.attributes)) {
    if (key !== "position") stripped.deleteAttribute(key)
  }
  const sealed = mergeVertices(stripped, tolerance)
  if (sealed !== stripped) stripped.dispose()
  sealed.computeVertexNormals()
  return sealed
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

  let shape = new THREE.Shape()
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

/** Circumradius for CylinderGeometry-style prisms (flat-to-flat on X, point-to-point on Y). */
function circumradiusFromDimMm(dimMm: { x: number; y: number }): number {
  return Math.max(dimMm.x, dimMm.y) / 2
}

function buildRegularPolygonShape(
  radius: number,
  sides: number,
  angleOffset = 0
): THREE.Shape {
  const shape = new THREE.Shape()
  for (let i = 0; i < sides; i++) {
    const angle = angleOffset + (i / sides) * Math.PI * 2
    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius
    if (i === 0) shape.moveTo(x, y)
    else shape.lineTo(x, y)
  }
  shape.closePath()
  return shape
}

function createChamferedPolygonExtrude(
  dimMm: { x: number; y: number; z: number },
  bevelMm: number,
  mode: BevelMode,
  sides: number
): THREE.BufferGeometry {
  const isRound = sides >= 48
  const radius = circumradiusFromDimMm(dimMm)
  const bevel = THREE.MathUtils.clamp(
    bevelMm,
    0.1,
    Math.min(dimMm.x, dimMm.y, dimMm.z) * 0.45
  )
  const shape = isRound
    ? (() => {
        const round = new THREE.Shape()
        round.absarc(0, 0, radius, 0, Math.PI * 2, false)
        return round
      })()
    : buildRegularPolygonShape(radius, sides, Math.PI / 2)
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.2, dimMm.z - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: mode === "chamfer" ? 1 : 6,
    curveSegments: Math.max(sides, mode === "chamfer" ? 1 : 8),
  })
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  const spanX = bounds.max.x - bounds.min.x
  const spanY = bounds.max.y - bounds.min.y
  const depth = bounds.max.z - bounds.min.z
  const uniformXY = Math.min(
    dimMm.x / Math.max(1e-6, spanX),
    dimMm.y / Math.max(1e-6, spanY)
  )
  geometry.scale(
    uniformXY,
    uniformXY,
    depth > 1e-6 ? dimMm.z / depth : 1
  )
  return sealCoincidentVertices(geometry)
}

function createChamferedCylinderGeometry(
  dimMm: { x: number; y: number; z: number },
  bevelMm: number,
  mode: BevelMode
): THREE.BufferGeometry {
  return createChamferedPolygonExtrude(dimMm, bevelMm, mode, 48)
}

function applyFrustumTaper(
  geometry: THREE.BufferGeometry,
  radiusTop: number,
  radiusBottom: number
): void {
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox
  if (!bounds || radiusBottom <= 0) return
  const zMin = bounds.min.z
  const zMax = bounds.max.z
  const height = zMax - zMin
  if (height <= 1e-6) return
  const position = geometry.getAttribute("position")
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i)
    const y = position.getY(i)
    const z = position.getZ(i)
    const t = (z - zMin) / height
    const targetRadius = radiusBottom + (radiusTop - radiusBottom) * t
    const factor = targetRadius / radiusBottom
    position.setXYZ(i, x * factor, y * factor, z)
  }
  position.needsUpdate = true
}

function createChamferedArchGeometry(
  dimMm: { x: number; y: number; z: number },
  bevelMm: number,
  mode: BevelMode
): THREE.BufferGeometry {
  const bevel = THREE.MathUtils.clamp(
    bevelMm,
    0.1,
    Math.min(dimMm.x, dimMm.y, dimMm.z) * 0.45
  )
  const shape = new THREE.Shape()
  shape.moveTo(-10, 0)
  shape.lineTo(-5.2, 0)
  shape.absarc(0, 0, 5.2, Math.PI, 0, true)
  shape.lineTo(10, 0)
  shape.lineTo(10, 16)
  shape.lineTo(-10, 16)
  shape.closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.2, 12 - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: mode === "chamfer" ? 1 : 6,
    curveSegments: 24,
  })
  geometry.rotateX(Math.PI / 2)
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  geometry.scale(
    dimMm.x / Math.max(1e-3, bounds.max.x - bounds.min.x),
    dimMm.y / Math.max(1e-3, bounds.max.y - bounds.min.y),
    dimMm.z / Math.max(1e-3, bounds.max.z - bounds.min.z)
  )
  return geometry
}

function createChamferedWedgeGeometry(
  dimMm: { x: number; y: number; z: number },
  bevelMm: number,
  mode: BevelMode
): THREE.BufferGeometry {
  const bevel = THREE.MathUtils.clamp(
    bevelMm,
    0.1,
    Math.min(dimMm.x, dimMm.y, dimMm.z) * 0.45
  )
  const shape = new THREE.Shape()
  shape.moveTo(-10, 0)
  shape.lineTo(10, 0)
  shape.lineTo(-10, 20)
  shape.closePath()
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.2, 20 - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: mode === "chamfer" ? 1 : 6,
    curveSegments: 1,
  })
  geometry.rotateY(Math.PI / 2)
  geometry.rotateZ(Math.PI / 2)
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  geometry.scale(
    dimMm.x / Math.max(1e-3, bounds.max.x - bounds.min.x),
    dimMm.y / Math.max(1e-3, bounds.max.y - bounds.min.y),
    dimMm.z / Math.max(1e-3, bounds.max.z - bounds.min.z)
  )
  return geometry
}

export function createVectorShapeGeometry(data: VectorShapeData): THREE.BufferGeometry {
  const validPoints = data.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
  if (validPoints.length < 3) {
    const placeholder = new THREE.BufferGeometry()
    placeholder.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3)
    )
    placeholder.setIndex([0, 1, 2])
    placeholder.computeVertexNormals()
    placeholder.computeBoundingBox()
    placeholder.computeBoundingSphere()
    return placeholder
  }

  const tracePath = (target: THREE.Path, points: typeof validPoints) => {
    target.moveTo(points[0].x, points[0].y)
    for (let i = 1; i < points.length; i++) {
      const previous = points[i - 1]
      const current = points[i]
      if (previous.outHandle && current.inHandle) {
        target.bezierCurveTo(
          previous.outHandle.x,
          previous.outHandle.y,
          current.inHandle.x,
          current.inHandle.y,
          current.x,
          current.y
        )
      } else {
        target.lineTo(current.x, current.y)
      }
    }
    const last = points[points.length - 1]
    const first = points[0]
    if (last.outHandle && first.inHandle) {
      target.bezierCurveTo(
        last.outHandle.x,
        last.outHandle.y,
        first.inHandle.x,
        first.inHandle.y,
        first.x,
        first.y
      )
    } else {
      target.lineTo(first.x, first.y)
    }
    target.closePath()
  }

  let shape = new THREE.Shape()
  tracePath(shape, validPoints)

  if (data.style === "outline" && data.borderWidthMm > 0) {
    const cx = validPoints.reduce((sum, point) => sum + point.x, 0) / validPoints.length
    const cy = validPoints.reduce((sum, point) => sum + point.y, 0) / validPoints.length
    const radii = validPoints.map((point) => Math.hypot(point.x - cx, point.y - cy))
    const averageRadius = Math.max(1, radii.reduce((sum, radius) => sum + radius, 0) / radii.length)
    const offset = Math.max(0.001, Math.min(0.8, data.borderWidthMm / (averageRadius * 2)))
    const alignment = data.borderAlignment ?? "center"
    const outerOffset = alignment === "outside" || alignment === "center" ? offset : 0
    const innerOffset = alignment === "inside" ? offset : alignment === "outside" ? 0 : offset / 2

    if (outerOffset > 0) {
      shape = new THREE.Shape()
      tracePath(
        shape,
        validPoints.map((point) => ({
          ...point,
          x: point.x + (point.x - cx) * outerOffset,
          y: point.y + (point.y - cy) * outerOffset,
          inHandle: point.inHandle
            ? {
                ...point.inHandle,
                x: point.inHandle.x + (point.inHandle.x - cx) * outerOffset,
                y: point.inHandle.y + (point.inHandle.y - cy) * outerOffset,
              }
            : undefined,
          outHandle: point.outHandle
            ? {
                ...point.outHandle,
                x: point.outHandle.x + (point.outHandle.x - cx) * outerOffset,
                y: point.outHandle.y + (point.outHandle.y - cy) * outerOffset,
              }
            : undefined,
        }))
      )
    }

    const inner = validPoints.map((point) => {
      const dx = cx - point.x
      const dy = cy - point.y
      return {
        ...point,
        x: point.x + dx * innerOffset,
        y: point.y + dy * innerOffset,
        inHandle: point.inHandle
          ? {
              ...point.inHandle,
              x: point.inHandle.x + (cx - point.inHandle.x) * innerOffset,
              y: point.inHandle.y + (cy - point.inHandle.y) * innerOffset,
            }
          : undefined,
        outHandle: point.outHandle
          ? {
              ...point.outHandle,
              x: point.outHandle.x + (cx - point.outHandle.x) * innerOffset,
              y: point.outHandle.y + (cy - point.outHandle.y) * innerOffset,
            }
          : undefined,
      }
    })
    if (inner.length >= 3) {
      const hole = new THREE.Path()
      tracePath(hole, inner)
      shape.holes.push(hole)
    }
  }

  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.1, data.heightMm),
    bevelEnabled: false,
    curveSegments: 1,
  })
  geometry.computeVertexNormals()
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
      const radius = circumradiusFromDimMm(dimMm)
      g = new THREE.CylinderGeometry(radius, radius, dimMm.z, 36)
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
    const dimMm = opts?.dimMm ?? { x: 20, y: 20, z: 20 }
    const bottomRadius = circumradiusFromDimMm(dimMm)
    if (opts?.mode && opts.sizeMm !== undefined) {
      g = createChamferedPolygonExtrude(dimMm, opts.sizeMm, opts.mode, 36)
      applyFrustumTaper(g, 0, bottomRadius)
    } else {
      g = new THREE.ConeGeometry(bottomRadius, dimMm.z, 36)
      g.rotateX(Math.PI / 2)
    }
  } else if (kind === "pyramid") {
    const dimMm = opts?.dimMm ?? { x: 24, y: 24, z: 20 }
    const bottomRadius = circumradiusFromDimMm(dimMm)
    if (opts?.mode && opts.sizeMm !== undefined) {
      g = createChamferedPolygonExtrude(dimMm, opts.sizeMm, opts.mode, 4)
      applyFrustumTaper(g, 0, bottomRadius)
      g.rotateZ(Math.PI / 4)
    } else {
      g = new THREE.ConeGeometry(bottomRadius, dimMm.z, 4)
      g.rotateX(Math.PI / 2)
      g.rotateZ(Math.PI / 4)
    }
  } else if (kind === "prism") {
    const walls = opts?.prismWalls ?? DEFAULT_PRISM_WALLS
    if (!Number.isInteger(walls) || walls < 3 || walls > 64) {
      throw new Error("Hex prism walls must be a whole number between 3 and 64.")
    }
    const dimMm = opts?.dimMm ?? { x: 20, y: 20, z: 20 }
    if (opts?.mode && opts.sizeMm !== undefined) {
      g = createChamferedPolygonExtrude(dimMm, opts.sizeMm, opts.mode, walls)
    } else {
      const radius = circumradiusFromDimMm(dimMm)
      g = new THREE.CylinderGeometry(radius, radius, dimMm.z, walls)
      g.rotateX(Math.PI / 2)
    }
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
  } else if (kind === "text") {
    return createTextPrimitivePreviewGeometry()
  } else if (kind === "arch") {
    const dimMm = opts?.dimMm ?? { x: 20, y: 16, z: 12 }
    if (opts?.mode && opts.sizeMm !== undefined) {
      g = createChamferedArchGeometry(dimMm, opts.sizeMm, opts.mode)
    } else {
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
      g.computeBoundingBox()
      const bounds = g.boundingBox!
      g.scale(
        dimMm.x / Math.max(1e-3, bounds.max.x - bounds.min.x),
        dimMm.y / Math.max(1e-3, bounds.max.y - bounds.min.y),
        dimMm.z / Math.max(1e-3, bounds.max.z - bounds.min.z)
      )
    }
  } else {
    const dimMm = opts?.dimMm ?? { x: 20, y: 20, z: 20 }
    if (opts?.mode && opts.sizeMm !== undefined) {
      g = createChamferedWedgeGeometry(dimMm, opts.sizeMm, opts.mode)
    } else {
      const s = new THREE.Shape()
      s.moveTo(-10, 0)
      s.lineTo(10, 0)
      s.lineTo(-10, 20)
      s.closePath()
      g = new THREE.ExtrudeGeometry(s, { depth: 20, bevelEnabled: false })
      g.rotateY(Math.PI / 2)
      g.rotateZ(Math.PI / 2)
      g.computeBoundingBox()
      const bounds = g.boundingBox!
      g.scale(
        dimMm.x / Math.max(1e-3, bounds.max.x - bounds.min.x),
        dimMm.y / Math.max(1e-3, bounds.max.y - bounds.min.y),
        dimMm.z / Math.max(1e-3, bounds.max.z - bounds.min.z)
      )
    }
  }
  return normalizeBottomCenter(sealCoincidentVertices(g))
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

function withNonIndexedGeometry<T>(
  rawGeom: THREE.BufferGeometry,
  fn: (geom: THREE.BufferGeometry) => T
): T {
  if (rawGeom.index) {
    const geom = rawGeom.toNonIndexed()
    try {
      return fn(geom)
    } finally {
      geom.dispose()
    }
  }
  return fn(rawGeom)
}

export function connectedComponentCount(rawGeom: THREE.BufferGeometry): number {
  return findConnectedComponents(rawGeom).length
}

export function extractCoplanarPatchGeometry(
  rawGeom: THREE.BufferGeometry,
  seedFaceIndex: number
): THREE.BufferGeometry {
  return withNonIndexedGeometry(rawGeom, (geom) => {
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
  })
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

function findConnectedComponentsNonIndexed(geom: THREE.BufferGeometry): number[][] {
  const pos = geom.attributes.position
  if (!pos) return []
  const triCount = Math.floor(pos.count / 3)
  if (triCount <= 1) return triCount === 1 ? [[0]] : []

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

export function findConnectedComponents(rawGeom: THREE.BufferGeometry): number[][] {
  return withNonIndexedGeometry(rawGeom, findConnectedComponentsNonIndexed)
}

export function splitGeometryIntoParts(rawGeom: THREE.BufferGeometry): THREE.BufferGeometry[] {
  return withNonIndexedGeometry(rawGeom, (geom) => {
  const pos = geom.attributes.position
  const color = geom.attributes.color
  const components = findConnectedComponentsNonIndexed(geom)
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
  })
}

export function createScaledEdgeGeometry(
  kind: EdgeBevelPrimitiveKind,
  baseDimCm: { x: number; y: number; z: number },
  scale: Scale3,
  sizeMm: number,
  mode: BevelMode,
  extra?: { prismWalls?: number }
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
    prismWalls: extra?.prismWalls,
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

export function paintGeometrySolidColor(
  geometry: THREE.BufferGeometry,
  color: string
): THREE.BufferGeometry {
  const partGeom = geometry.index ? geometry.toNonIndexed() : geometry.clone()
  const posCount = partGeom.attributes.position?.count ?? 0
  if (posCount === 0) return partGeom
  const col = new THREE.Color(color)
  const colArr = new Float32Array(posCount * 3)
  for (let i = 0; i < posCount; i++) {
    colArr[i * 3] = col.r
    colArr[i * 3 + 1] = col.g
    colArr[i * 3 + 2] = col.b
  }
  partGeom.setAttribute("color", new THREE.BufferAttribute(colArr, 3))
  if (!partGeom.getAttribute("normal")) partGeom.computeVertexNormals()
  return partGeom
}

export function mergeColoredGeometries(
  parts: Array<{ geometry: THREE.BufferGeometry; color: string }>
): THREE.BufferGeometry {
  const coloredGeoms = parts
    .filter((part) => (part.geometry.getAttribute("position")?.count ?? 0) > 0)
    .map((part) => paintGeometrySolidColor(part.geometry, part.color))
  if (!coloredGeoms.length) return new THREE.BufferGeometry()
  if (coloredGeoms.length === 1) return coloredGeoms[0]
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

  if (!holes.length) {
    return mergeBakedGeometries(solids.map((solid) => solid.geometry))
  }

  try {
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
  } catch (error) {
    console.warn("CSG fallback failed, preserving merged solids.", error)
    return mergeBakedGeometries(solids.map((solid) => solid.geometry))
  }
}

export function evaluateAssemblyCsg(
  objects: SceneObject[],
  assembly: SceneObject
): THREE.BufferGeometry | null {
  if (!assembly.visible) return null
  const solids: Array<{ geometry: THREE.BufferGeometry; color: string }> = []
  const holes: Array<{ geometry: THREE.BufferGeometry }> = []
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
    const displayColor = child.isAssembly
      ? assemblySolidDisplayColor(objects, child)
      : meshDisplayColor(child)
    if (isHoleWithinAssembly(objects, child, assembly.id)) {
      holes.push({ geometry })
    } else {
      solids.push({ geometry, color: displayColor })
    }
  }

  if (!solids.length) return null
  if (!holes.length) return mergeColoredGeometries(solids)
  return evaluateCsgGroup(solids, holes)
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
    if (!solids.length) {
      geometry = null
    } else if (!holes.length) {
      geometry = mergeColoredGeometries(
        solids.map((child) => ({
          geometry: child.geometry,
          color: meshDisplayColor(child),
        }))
      )
    } else {
      geometry = evaluateCsgGroup(
        solids.map((child) => ({
          geometry: child.geometry,
          color: meshDisplayColor(child),
        })),
        holes.map((child) => ({ geometry: child.geometry }))
      )
    }
  } else {
    geometry = null
  }
  if (!geometry) throw new Error("Group has no visible solid geometry.")

  if (group.isAssembly || !group.groupChildren?.some((child) => child.isHole && child.visible !== false)) {
    for (const name of Object.keys(geometry.attributes)) {
      if (name !== "position" && name !== "color") geometry.deleteAttribute(name)
    }
    geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    return geometry
  }

  const weldedSource = geometry.index ? geometry.toNonIndexed() : geometry.clone()
  for (const name of Object.keys(weldedSource.attributes)) {
    if (name !== "position" && name !== "color") weldedSource.deleteAttribute(name)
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
  offsetMm: number,
  minCosOverride?: number
): THREE.BufferGeometry {
  const sealedBase = sealCoincidentVertices(baseGeometry)
  let src = sealedBase.index ? sealedBase.toNonIndexed() : sealedBase
  if (src !== sealedBase) sealedBase.dispose()
  const pos = src.getAttribute("position")
  if (!pos || pos.count < 3 || Math.abs(offsetMm) < 1e-6) {
    const out = src === baseGeometry ? baseGeometry.clone() : src
    out.computeBoundingBox()
    out.computeBoundingSphere()
    return out
  }
  const groups = new Map<string, {
    vertices: number[]
    vecSum: THREE.Vector3
    angleSum: number
  }>()
  const keyByIndex = new Map<number, string>()
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
    const key = `${Math.round(x * 1e4)}_${Math.round(y * 1e4)}_${Math.round(z * 1e4)}`
    let group = groups.get(key)
    if (!group) {
      group = { vertices: [], vecSum: new THREE.Vector3(), angleSum: 0 }
      groups.set(key, group)
    }
    group.vertices.push(i)
    keyByIndex.set(i, key)
  }
  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  for (let i = 0; i + 2 < pos.count; i += 3) {
    p[0].fromBufferAttribute(pos, i)
    p[1].fromBufferAttribute(pos, i + 1)
    p[2].fromBufferAttribute(pos, i + 2)
    const e1 = p[1].clone().sub(p[0])
    const e2 = p[2].clone().sub(p[0])
    const faceNormal = e1.clone().cross(e2)
    if (e1.length() === 0 || e2.length() === 0 || faceNormal.lengthSq() <= 1e-10) continue
    faceNormal.normalize()
    for (let c = 0; c < 3; c++) {
      const key = keyByIndex.get(i + c)!
      const group = groups.get(key)!
      const a = p[c].clone()
      const eCorner1 = p[(c + 1) % 3].clone().sub(a)
      const eCorner2 = p[(c + 2) % 3].clone().sub(a)
      if (eCorner1.length() === 0 || eCorner2.length() === 0) continue
      const angle = eCorner1.angleTo(eCorner2)
      group.vecSum.add(faceNormal.clone().multiplyScalar(angle))
      group.angleSum += angle
    }
  }
  const outPos = new Float32Array(pos.array as ArrayLike<number>)
  for (const group of groups.values()) {
    if (group.vecSum.lengthSq() <= 1e-12 || group.angleSum <= 1e-12) continue
    const dir = group.vecSum.clone().normalize()
    const cosFactor = group.vecSum.length() / group.angleSum
    const minCos = minCosOverride ?? (offsetMm < 0 ? 0.85 : 0.58)
    const scale = 1 / Math.max(cosFactor, minCos)
    for (const i of group.vertices) {
      const o = i * 3
      outPos[o] += dir.x * offsetMm * scale
      outPos[o + 1] += dir.y * offsetMm * scale
      outPos[o + 2] += dir.z * offsetMm * scale
    }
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
  const maxNodes = 2.5e6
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
    const remeshIndices = Uint32Array.from(mesh.triVerts)
    out.setIndex(new THREE.BufferAttribute(remeshIndices, 1))

    const cleaned = cleanRemeshGeometry(out, Math.max(1e-5, res * 0.12))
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
  const targetTriMultiplier = 5 * Math.pow(10, (level - 5) / 5)
  return Math.max(0.02, Math.sqrt(surfaceArea) / Math.sqrt(targetTriMultiplier) * 0.04)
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
    hollowBaseGeometry: undefined,
    hollowMm: undefined,
    hollowOpenTop: undefined,
    hollowOpenBottom: undefined,
    baseDim: baseDimCmFromGeometry(remeshed),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}

function spatialKey(x: number, y: number, z: number): string {
  const q = (value: number) => Math.round(value * 1e5).toString()
  return `${q(x)}_${q(y)}_${q(z)}`
}

function signedVolumeAndCentroid(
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
    hollowBaseGeometry: undefined,
    hollowMm: undefined,
    hollowOpenTop: undefined,
    hollowOpenBottom: undefined,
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

const HOLLOW_MIN_MM = 0.1
const HOLLOW_MAX_MM = 20
const HOLLOW_MIN_CAVITY_MM = 0.4

function geometrySignedVolume(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute | undefined
  if (!position) return 0
  return signedVolumeAndCentroid(position, geometry.getIndex()).volume
}

/** World up in scaled mesh space. This editor's vertical axis is +Z. */
function localUpInScaledSpace(rot: { x: number; y: number; z: number }): THREE.Vector3 {
  const quat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(rot.x),
      THREE.MathUtils.degToRad(rot.y),
      THREE.MathUtils.degToRad(rot.z),
      "ZYX"
    )
  )
  const up = new THREE.Vector3(0, 0, 1).applyQuaternion(quat.invert())
  if (up.lengthSq() < 1e-12) return new THREE.Vector3(0, 0, 1)
  return up.normalize()
}

function projectionRange(
  geometry: THREE.BufferGeometry,
  axis: THREE.Vector3
): { min: number; max: number } {
  const position = geometry.getAttribute("position")
  let min = Infinity
  let max = -Infinity
  if (!position) return { min: 0, max: 0 }
  const vertex = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    const distance = vertex.fromBufferAttribute(position, i).dot(axis)
    if (distance < min) min = distance
    if (distance > max) max = distance
  }
  return { min, max }
}

function extendInnerCoreUp(
  inner: THREE.BufferGeometry,
  outer: THREE.BufferGeometry,
  up: THREE.Vector3,
  margin: number
) {
  const position = inner.getAttribute("position") as THREE.BufferAttribute | undefined
  if (!position) return
  const innerRange = projectionRange(inner, up)
  const outerRange = projectionRange(outer, up)
  const span = innerRange.max - innerRange.min
  if (!(span > 1e-4)) return
  const scale = Math.max(1, (outerRange.max + margin - innerRange.min) / span)
  if (scale <= 1.001) return
  const vertex = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i)
    const distance = vertex.dot(up)
    const next = innerRange.min + (distance - innerRange.min) * scale
    vertex.addScaledVector(up, next - distance)
    position.setXYZ(i, vertex.x, vertex.y, vertex.z)
  }
  position.needsUpdate = true
  inner.computeVertexNormals()
  inner.computeBoundingBox()
  inner.computeBoundingSphere()
}

function extendInnerCoreDown(
  inner: THREE.BufferGeometry,
  outer: THREE.BufferGeometry,
  up: THREE.Vector3,
  margin: number
) {
  const position = inner.getAttribute("position") as THREE.BufferAttribute | undefined
  if (!position) return
  const innerRange = projectionRange(inner, up)
  const outerRange = projectionRange(outer, up)
  const span = innerRange.max - innerRange.min
  if (!(span > 1e-4)) return
  const scale = Math.max(1, (innerRange.max - outerRange.min + margin) / span)
  if (scale <= 1.001) return
  const vertex = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i)
    const distance = vertex.dot(up)
    const next = innerRange.max - (innerRange.max - distance) * scale
    vertex.addScaledVector(up, next - distance)
    position.setXYZ(i, vertex.x, vertex.y, vertex.z)
  }
  position.needsUpdate = true
  inner.computeVertexNormals()
  inner.computeBoundingBox()
  inner.computeBoundingSphere()
}

function maxSafeWallThickness(geometry: THREE.BufferGeometry): number {
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox
  if (!bounds || bounds.isEmpty()) return 0
  const minDim = Math.min(
    bounds.max.x - bounds.min.x,
    bounds.max.y - bounds.min.y,
    bounds.max.z - bounds.min.z
  )
  return Math.max(0, Math.min(minDim * 0.45, (minDim - HOLLOW_MIN_CAVITY_MM) / 2))
}

function insetFits(outer: THREE.BufferGeometry, inner: THREE.BufferGeometry): boolean {
  const outerVolume = geometrySignedVolume(outer)
  const innerVolume = geometrySignedVolume(inner)
  if (!(Math.abs(innerVolume) > 1e-3)) return false
  if (outerVolume !== 0 && innerVolume * outerVolume <= 0) return false
  if (Math.abs(innerVolume) >= Math.abs(outerVolume) * 0.985) return false
  outer.computeBoundingBox()
  inner.computeBoundingBox()
  const outerBounds = outer.boundingBox
  const innerBounds = inner.boundingBox
  if (!outerBounds || !innerBounds) return false
  const slop = 0.25
  return (
    innerBounds.min.x >= outerBounds.min.x - slop &&
    innerBounds.min.y >= outerBounds.min.y - slop &&
    innerBounds.min.z >= outerBounds.min.z - slop &&
    innerBounds.max.x <= outerBounds.max.x + slop &&
    innerBounds.max.y <= outerBounds.max.y + slop &&
    innerBounds.max.z <= outerBounds.max.z + slop
  )
}

function buildInnerCore(
  outer: THREE.BufferGeometry,
  thickness: number
): { geometry: THREE.BufferGeometry; thickness: number } | null {
  let current = Math.min(thickness, maxSafeWallThickness(outer))
  current = Math.round(current * 100) / 100
  if (current < 0.05) return null
  for (let attempt = 0; attempt < 8; attempt++) {
    const inner = inflateGeometry(outer, -current, 0.34)
    if (insetFits(outer, inner)) return { geometry: inner, thickness: current }
    inner.dispose()
    current = Math.round(current * 0.72 * 100) / 100
    if (current < 0.05) break
  }
  return null
}

function hollowScaledBase(
  obj: SceneObject,
  base: THREE.BufferGeometry,
  wallThicknessMm: number,
  openTop: boolean,
  openBottom: boolean
): { geometry: THREE.BufferGeometry; wallThicknessMm: number } {
  const requested = Math.min(
    HOLLOW_MAX_MM,
    Math.max(HOLLOW_MIN_MM, wallThicknessMm)
  )
  const { sx, sy, sz } = obj.scale
  const hasScale =
    Math.abs(sx - 1) > 1e-6 ||
    Math.abs(sy - 1) > 1e-6 ||
    Math.abs(sz - 1) > 1e-6
  const scalable =
    Math.abs(sx) > 1e-6 && Math.abs(sy) > 1e-6 && Math.abs(sz) > 1e-6
  const scaled = base.clone()
  if (hasScale && scalable) scaled.scale(sx, sy, sz)

  const core = buildInnerCore(scaled, requested)
  if (!core) {
    scaled.dispose()
    throw new Error("This part is too small for that wall thickness.")
  }

  const up = localUpInScaledSpace(obj.rot)
  const cutMargin = Math.max(core.thickness, 1)
  if (openTop) {
    extendInnerCoreUp(core.geometry, scaled, up, cutMargin)
  }
  if (openBottom) {
    extendInnerCoreDown(core.geometry, scaled, up, cutMargin)
  }

  let hollowed: THREE.BufferGeometry
  try {
    hollowed = evaluateCsgUnion(
      [{ geometry: scaled }],
      [{ geometry: core.geometry }]
    )
  } catch (error) {
    core.geometry.dispose()
    scaled.dispose()
    throw error instanceof Error ? error : new Error("Could not hollow this mesh.")
  }

  const outerVolume = Math.abs(geometrySignedVolume(scaled))
  const hollowVolume = Math.abs(geometrySignedVolume(hollowed))
  core.geometry.dispose()
  scaled.dispose()
  const removed = outerVolume - hollowVolume
  if (
    !(
      hollowVolume > outerVolume * 0.01 &&
      removed > Math.max(0.5, outerVolume * 1e-4)
    )
  ) {
    hollowed.dispose()
    throw new Error("Could not hollow this mesh. Try a thicker wall or remesh first.")
  }

  if (hasScale && scalable) hollowed.scale(1 / sx, 1 / sy, 1 / sz)
  hollowed.computeVertexNormals()
  hollowed.computeBoundingBox()
  hollowed.computeBoundingSphere()
  return { geometry: hollowed, wallThicknessMm: core.thickness }
}

export function applyHollowModifier(
  obj: SceneObject,
  wallThicknessMm: number,
  openTop: boolean,
  openBottom: boolean
): { object: SceneObject; wallThicknessMm: number; error?: string } {
  if (obj.isAssembly || !obj.geometry) {
    return {
      object: obj,
      wallThicknessMm: 0,
      error: "Select a single mesh to hollow.",
    }
  }
  const base = obj.hollowBaseGeometry ?? obj.geometry
  const rounded = Math.round(wallThicknessMm * 100) / 100
  if (rounded < 0.05) {
    if (obj.geometry !== base) obj.geometry.dispose()
    return {
      wallThicknessMm: 0,
      object: {
        ...obj,
        geometry: base,
        hollowBaseGeometry: undefined,
        hollowMm: undefined,
        hollowOpenTop: undefined,
        hollowOpenBottom: undefined,
        partCount: Math.max(1, findConnectedComponents(base).length),
      },
    }
  }
  try {
    const hollowed = hollowScaledBase(obj, base, rounded, openTop, openBottom)
    if (obj.geometry !== base) obj.geometry.dispose()
    return {
      wallThicknessMm: hollowed.wallThicknessMm,
      object: {
        ...obj,
        geometry: hollowed.geometry,
        hollowBaseGeometry: base,
        hollowMm: hollowed.wallThicknessMm,
        hollowOpenTop: openTop,
        hollowOpenBottom: openBottom,
        partCount: Math.max(1, findConnectedComponents(hollowed.geometry).length),
      },
    }
  } catch (error) {
    return {
      object: obj,
      wallThicknessMm: obj.hollowMm ?? 0,
      error: error instanceof Error ? error.message : "Could not hollow this mesh.",
    }
  }
}

export function bakeHollowModifier(obj: SceneObject): SceneObject {
  if (obj.isAssembly || !obj.hollowMm) return obj
  return {
    ...obj,
    hollowBaseGeometry: undefined,
    hollowMm: undefined,
    hollowOpenTop: undefined,
    hollowOpenBottom: undefined,
    baseDim: baseDimCmFromGeometry(obj.geometry),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}


