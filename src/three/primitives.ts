import * as THREE from "three"
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import {
  BevelMode,
  DEFAULT_PIPE_DIMENSIONS,
  DEFAULT_PRISM_WALLS,
  DEFAULT_TORUS_DIMENSIONS,
  EdgeBevelPrimitiveKind,
  PipeDimensions,
  PrimitiveKind,
  PrimitiveParams,
  RingDimensions,
  VectorShapeData,
  getPrimitiveParamDefaults,
} from "../types/editor"

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.round(value)))
}

function clampNum(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, value))
}
import { createTextPrimitivePreviewGeometry } from "./textShape"
import {
  mergeBakedGeometries,
  normalizeBottomCenter,
  sealCoincidentVertices,
} from "./geometryOps"
export function createRoundedBoxGeometry(
  dimMm: { x: number; y: number; z: number },
  bevelMm: number,
  mode: BevelMode
): THREE.BufferGeometry {
  const sx = Math.max(1, dimMm.x)
  const sy = Math.max(1, dimMm.y)
  const sz = Math.max(1, dimMm.z)
  if (bevelMm <= 1e-4) {
    const g = new THREE.BoxGeometry(sx, sy, sz)
    g.clearGroups()
    return g
  }
  const r = THREE.MathUtils.clamp(bevelMm, 0.01, Math.min(sx, sy, sz) * 0.45)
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
  g.clearGroups()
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
  const radius = circumradiusFromDimMm(dimMm)
  const bevel = THREE.MathUtils.clamp(
    bevelMm,
    0.01,
    Math.min(dimMm.x, dimMm.y, dimMm.z) * 0.45
  )
  // Build an explicit closed polygon for all side counts (including cylinders)
  // because Shape.absarc(0, 0, r, 0, 2π) emits a duplicate seam vertex that
  // produces degenerate triangles, non-manifold edges, and a visible bevel crease.
  const shape = buildRegularPolygonShape(radius, sides, Math.PI / 2)
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.2, dimMm.z - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: mode === "chamfer" ? 1 : 6,
    curveSegments: 1,
  })
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  const spanX = bounds.max.x - bounds.min.x
  const spanY = bounds.max.y - bounds.min.y
  const depth = bounds.max.z - bounds.min.z
  geometry.scale(
    spanX > 1e-6 ? dimMm.x / spanX : 1,
    spanY > 1e-6 ? dimMm.y / spanY : 1,
    depth > 1e-6 ? dimMm.z / depth : 1
  )
  return geometry
}

function createChamferedCylinderGeometry(
  dimMm: { x: number; y: number; z: number },
  bevelMm: number,
  mode: BevelMode,
  sides = 36
): THREE.BufferGeometry {
  return createChamferedPolygonExtrude(dimMm, bevelMm, mode, sides)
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

function buildArchShape(arcSegments = 24, archRatio = 0.52): THREE.Shape {
  // Sample the semicircle explicitly to avoid duplicate seam vertices that
  // Shape.absarc() introduces where the arc joins the straight base edges.
  const cutoutRadius = 10 * clampNum(archRatio, 0.2, 0.85, 0.52)
  const shape = new THREE.Shape()
  shape.moveTo(-10, 0)
  for (let i = 0; i <= arcSegments; i++) {
    const angle = Math.PI - (i / arcSegments) * Math.PI
    shape.lineTo(Math.cos(angle) * cutoutRadius, Math.sin(angle) * cutoutRadius)
  }
  shape.lineTo(10, 0)
  shape.lineTo(10, 16)
  shape.lineTo(-10, 16)
  shape.closePath()
  return shape
}

function stripDegenerateTriangles(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const index = geometry.getIndex()
  if (!index) return geometry
  const nextIndices: number[] = []
  let removed = false
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i)
    const b = index.getX(i + 1)
    const c = index.getX(i + 2)
    if (a === b || b === c || c === a) {
      removed = true
      continue
    }
    nextIndices.push(a, b, c)
  }
  if (!removed) return geometry
  geometry.setIndex(nextIndices)
  geometry.computeVertexNormals()
  return geometry
}

function createChamferedArchGeometry(
  dimMm: { x: number; y: number; z: number },
  bevelMm: number,
  mode: BevelMode,
  arcSegments = 24,
  archRatio = 0.52
): THREE.BufferGeometry {
  const bevel = THREE.MathUtils.clamp(
    bevelMm,
    0.01,
    Math.min(dimMm.x, dimMm.y, dimMm.z) * 0.45
  )
  const shape = buildArchShape(arcSegments, archRatio)
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.2, 12 - 2 * bevel),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: mode === "chamfer" ? 1 : 6,
    curveSegments: 1,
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
    0.01,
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
  geometry.clearGroups()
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
    primitiveParams?: PrimitiveParams
  }
): THREE.BufferGeometry {
  const defs = getPrimitiveParamDefaults(kind)
  const params = opts?.primitiveParams
  const hasBevel = Boolean(
    opts?.mode && opts.sizeMm !== undefined && opts.sizeMm > 1e-4
  )
  let g: THREE.BufferGeometry
  if (kind === "box") {
    const dimMm = opts?.dimMm ?? { x: 20, y: 20, z: 20 }
    g =
      hasBevel && opts?.mode && opts.sizeMm !== undefined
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
    const sides = clampInt(params?.sides, 3, 64, defs.sides)
    if (hasBevel && opts?.mode && opts.sizeMm !== undefined) {
      g = createChamferedCylinderGeometry(dimMm, opts.sizeMm, opts.mode, sides)
    } else {
      const radius = circumradiusFromDimMm(dimMm)
      g = new THREE.CylinderGeometry(radius, radius, dimMm.z, sides)
      g.rotateX(Math.PI / 2)
    }
  } else if (kind === "sphere") {
    const radialSegs = clampInt(params?.segments, 6, 48, defs.segments)
    // Keep ring count even so the sphere always has an exact equator ring (r = 10).
    const rings = Math.max(4, Math.round((radialSegs * 0.75) / 2) * 2)
    g = new THREE.SphereGeometry(10, radialSegs, rings)
    g.rotateX(Math.PI / 2)
  } else if (kind === "hemisphere") {
    const radialSegs = clampInt(params?.segments, 6, 48, defs.segments)
    const rings = Math.max(3, Math.round(radialSegs / 2))
    g = new THREE.SphereGeometry(10, radialSegs, rings, 0, Math.PI * 2, 0, Math.PI / 2)
    g.rotateX(Math.PI / 2)
    const cap = new THREE.CircleGeometry(10, radialSegs)
    cap.rotateX(Math.PI)
    g = mergeBakedGeometries([g, cap])
  } else if (kind === "cone") {
    const dimMm = opts?.dimMm ?? { x: 20, y: 20, z: 20 }
    const sides = clampInt(params?.sides, 3, 64, defs.sides)
    const topRatio = clampNum(params?.topRatio, 0, 1, defs.topRatio)
    const bottomRadius = circumradiusFromDimMm(dimMm)
    const topRadius = bottomRadius * topRatio
    if (hasBevel && opts?.mode && opts.sizeMm !== undefined) {
      g = createChamferedPolygonExtrude(dimMm, opts.sizeMm, opts.mode, sides)
      applyFrustumTaper(g, topRadius, bottomRadius)
    } else {
      g =
        topRatio > 1e-6
          ? new THREE.CylinderGeometry(topRadius, bottomRadius, dimMm.z, sides)
          : new THREE.ConeGeometry(bottomRadius, dimMm.z, sides)
      g.rotateX(Math.PI / 2)
    }
  } else if (kind === "pyramid") {
    const dimMm = opts?.dimMm ?? { x: 24, y: 24, z: 20 }
    const sides = clampInt(params?.sides, 3, 24, defs.sides)
    const topRatio = clampNum(params?.topRatio, 0, 1, defs.topRatio)
    const bottomRadius = circumradiusFromDimMm(dimMm)
    const topRadius = bottomRadius * topRatio
    if (hasBevel && opts?.mode && opts.sizeMm !== undefined) {
      g = createChamferedPolygonExtrude(dimMm, opts.sizeMm, opts.mode, sides)
      applyFrustumTaper(g, topRadius, bottomRadius)
      if (sides === 4) g.rotateZ(Math.PI / 4)
    } else {
      g =
        topRatio > 1e-6
          ? new THREE.CylinderGeometry(topRadius, bottomRadius, dimMm.z, sides)
          : new THREE.ConeGeometry(bottomRadius, dimMm.z, sides)
      g.rotateX(Math.PI / 2)
      if (sides === 4) g.rotateZ(Math.PI / 4)
    }
  } else if (kind === "prism") {
    const walls = opts?.prismWalls ?? DEFAULT_PRISM_WALLS
    if (!Number.isInteger(walls) || walls < 3 || walls > 32) {
      throw new Error("Hex prism walls must be a whole number between 3 and 32.")
    }
    const dimMm = opts?.dimMm ?? { x: 20, y: 20, z: 20 }
    if (hasBevel && opts?.mode && opts.sizeMm !== undefined) {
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
    const tubularSegments = clampInt(params?.sides, 6, 48, defs.sides)
    const radialSegments = clampInt(params?.tubeSegments, 4, 24, defs.tubeSegments)
    g = new THREE.TorusGeometry(
      (outerRadius + holeRadius) / 2,
      (outerRadius - holeRadius) / 2,
      radialSegments,
      tubularSegments
    )
  } else if (kind === "pipe") {
    const segmentCount = clampInt(params?.sides, 3, 64, defs.sides)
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
    const arcSegments = clampInt(params?.segments, 4, 36, defs.segments)
    const archRatio = clampNum(params?.archRatio, 0.2, 0.85, defs.archRatio)
    if (hasBevel && opts?.mode && opts.sizeMm !== undefined) {
      g = createChamferedArchGeometry(dimMm, opts.sizeMm, opts.mode, arcSegments, archRatio)
    } else {
      const s = buildArchShape(arcSegments, archRatio)
      g = new THREE.ExtrudeGeometry(s, {
        depth: 12,
        bevelEnabled: false,
        curveSegments: 1,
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
    if (hasBevel && opts?.mode && opts.sizeMm !== undefined) {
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
  return normalizeBottomCenter(stripDegenerateTriangles(sealCoincidentVertices(g)))
}

