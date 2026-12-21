import * as THREE from "three"
import { mergeVertices, toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import {
  clearedPrimitiveEdgeFields,
  DEFAULT_DEFORM_PARAMS,
  DeformAxis,
  DeformParams,
  SceneObject,
} from "../types/editor"
import { baseDimCmFromGeometry } from "./geometryUtils"

const MAX_DEFORM_SLICES = 64
const PLANE_EPS = 1e-5
const MERGE_TOLERANCE = 1e-5

export function sanitizeDeformParams(
  params?: Partial<DeformParams> | null
): DeformParams {
  const axis: DeformAxis =
    params?.axis === "x" || params?.axis === "y" || params?.axis === "z"
      ? params.axis
      : DEFAULT_DEFORM_PARAMS.axis
  const taperRaw = Number.isFinite(params?.taper) ? Number(params!.taper) : 0
  const twistRaw = Number.isFinite(params?.twistDeg) ? Number(params!.twistDeg) : 0
  const bendRaw = Number.isFinite(params?.bendDeg) ? Number(params!.bendDeg) : 0
  const bendDir: 0 | 1 = params?.bendDir === 1 ? 1 : 0
  let rMin = Number.isFinite(params?.rangeMin) ? Number(params!.rangeMin) : 0
  let rMax = Number.isFinite(params?.rangeMax) ? Number(params!.rangeMax) : 1
  rMin = THREE.MathUtils.clamp(Math.round(rMin * 1000) / 1000, 0, 1)
  rMax = THREE.MathUtils.clamp(Math.round(rMax * 1000) / 1000, 0, 1)
  if (rMin > rMax) {
    const tmp = rMin
    rMin = rMax
    rMax = tmp
  }
  return {
    axis,
    taper: THREE.MathUtils.clamp(Math.round(taperRaw * 1000) / 1000, -0.95, 2),
    twistDeg: THREE.MathUtils.clamp(Math.round(twistRaw * 10) / 10, -720, 720),
    bendDeg: THREE.MathUtils.clamp(Math.round(bendRaw * 10) / 10, -360, 360),
    bendDir,
    rangeMin: rMin,
    rangeMax: rMax,
  }
}

export function hasActiveDeform(params?: Partial<DeformParams> | null): boolean {
  if (!params) return false
  return (
    Math.abs(params.taper ?? 0) > 1e-4 ||
    Math.abs(params.twistDeg ?? 0) > 1e-3 ||
    Math.abs(params.bendDeg ?? 0) > 1e-3
  )
}

export function hasCurvedDeform(params?: Partial<DeformParams> | null): boolean {
  if (!params) return false
  return (
    Math.abs(params.twistDeg ?? 0) > 1e-3 ||
    Math.abs(params.bendDeg ?? 0) > 1e-3
  )
}

function axisIndex(axis: DeformAxis): 0 | 1 | 2 {
  return axis === "x" ? 0 : axis === "y" ? 1 : 2
}

function perpAxes(axis: DeformAxis): [0 | 1 | 2, 0 | 1 | 2] {
  if (axis === "x") return [1, 2]
  if (axis === "y") return [2, 0]
  return [0, 1]
}

/**
 * Slices an indexed triangle mesh cleanly with a single plane perpendicular to `axIdx`
 * at `planeVal`. Uses an edge-split cache so adjacent triangles share the exact same
 * new vertices (watertight / manifold) and handles exact vertex hits without creating
 * zero-area degenerate triangles.
 */
function sliceMeshAtPlane(
  positions: number[],
  colors: number[] | null,
  indices: number[],
  axIdx: 0 | 1 | 2,
  planeVal: number
): number[] {
  const edgeCache = new Map<number, number>()
  const nextIndices: number[] = []

  const getSplitVertex = (iA: number, iB: number): number => {
    const lo = iA < iB ? iA : iB
    const hi = iA < iB ? iB : iA
    const key = lo * 16777216 + hi
    const cached = edgeCache.get(key)
    if (cached !== undefined) return cached

    const aBase = iA * 3
    const bBase = iB * 3
    const uA = positions[aBase + axIdx]
    const uB = positions[bBase + axIdx]
    const denom = uB - uA
    const t = Math.abs(denom) > 1e-12 ? THREE.MathUtils.clamp((planeVal - uA) / denom, 0, 1) : 0.5

    const newIdx = positions.length / 3
    for (let k = 0; k < 3; k++) {
      positions.push(
        k === axIdx
          ? planeVal
          : positions[aBase + k] + (positions[bBase + k] - positions[aBase + k]) * t
      )
    }
    if (colors) {
      for (let k = 0; k < 3; k++) {
        colors.push(colors[aBase + k] + (colors[bBase + k] - colors[aBase + k]) * t)
      }
    }
    edgeCache.set(key, newIdx)
    return newIdx
  }

  const sideOf = (vIdx: number): -1 | 0 | 1 => {
    const d = positions[vIdx * 3 + axIdx] - planeVal
    if (d > PLANE_EPS) return 1
    if (d < -PLANE_EPS) return -1
    return 0
  }

  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i]
    const i1 = indices[i + 1]
    const i2 = indices[i + 2]
    const d0 = positions[i0 * 3 + axIdx] - planeVal
    const d1 = positions[i1 * 3 + axIdx] - planeVal
    const d2 = positions[i2 * 3 + axIdx] - planeVal
    if (
      (d0 >= -PLANE_EPS && d1 >= -PLANE_EPS && d2 >= -PLANE_EPS) ||
      (d0 <= PLANE_EPS && d1 <= PLANE_EPS && d2 <= PLANE_EPS)
    ) {
      nextIndices.push(i0, i1, i2)
      continue
    }
    const s0 = sideOf(i0)
    const s1 = sideOf(i1)
    const s2 = sideOf(i2)

    // Rotate triangle so `a` is the lone vertex on its strict side.
    let a = i0
    let b = i1
    let c = i2
    let sa = s0
    let sb = s1
    let sc = s2
    const posCount = (s0 > 0 ? 1 : 0) + (s1 > 0 ? 1 : 0) + (s2 > 0 ? 1 : 0)
    const negCount = (s0 < 0 ? 1 : 0) + (s1 < 0 ? 1 : 0) + (s2 < 0 ? 1 : 0)

    if (posCount === 1) {
      if (s1 > 0) {
        a = i1; b = i2; c = i0
        sa = s1; sb = s2; sc = s0
      } else if (s2 > 0) {
        a = i2; b = i0; c = i1
        sa = s2; sb = s0; sc = s1
      }
    } else if (negCount === 1) {
      if (s1 < 0) {
        a = i1; b = i2; c = i0
        sa = s1; sb = s2; sc = s0
      } else if (s2 < 0) {
        a = i2; b = i0; c = i1
        sa = s2; sb = s0; sc = s1
      }
    }

    void sa
    if (sb === 0) {
      // Only edge (a, c) crosses the plane.
      const pAC = getSplitVertex(a, c)
      nextIndices.push(a, b, pAC, b, c, pAC)
    } else if (sc === 0) {
      // Only edge (a, b) crosses the plane.
      const pAB = getSplitVertex(a, b)
      nextIndices.push(a, pAB, c, pAB, b, c)
    } else {
      // Both edges (a, b) and (a, c) cross the plane.
      const pAB = getSplitVertex(a, b)
      const pAC = getSplitVertex(a, c)
      nextIndices.push(a, pAB, pAC, pAB, b, c, pAB, c, pAC)
    }
  }

  return nextIndices
}

function bendAxesFor(
  axis: DeformAxis,
  spans: [number, number, number]
): { lenIdx: 0 | 1 | 2; radIdx: 0 | 1 | 2 } {
  // Bend curves around the selected `axis` (like Blender Simple Deform -> Bend):
  // - X: bends Z-height around X (curves front/back in YZ)
  // - Y: bends Z-height around Y (curves left/right in XZ)
  // - Z: bends along the longer horizontal axis around Z (curves in XY)
  if (axis === "x") return { lenIdx: 2, radIdx: 1 }
  if (axis === "y") return { lenIdx: 2, radIdx: 0 }
  return spans[0] >= spans[1]
    ? { lenIdx: 0, radIdx: 1 }
    : { lenIdx: 1, radIdx: 0 }
}

function sliceSegmentBucket(maxAngle: number): number {
  if (maxAngle <= 1e-3) return 0
  if (maxAngle <= 90) return 10
  if (maxAngle <= 180) return 16
  if (maxAngle <= 360) return 24
  return Math.min(MAX_DEFORM_SLICES, 36)
}

function buildSlicePlanes(
  minCoord: number,
  maxCoord: number,
  rangeMin: number,
  rangeMax: number,
  segments: number
): number[] {
  const span = maxCoord - minCoord
  if (span <= 1e-6) return []

  const zoneStart = minCoord + rangeMin * span
  const zoneEnd = minCoord + rangeMax * span
  const zoneSpan = zoneEnd - zoneStart
  const planes: number[] = []

  const boundaryEps = span * 1e-4
  if (rangeMin > 1e-4) {
    planes.push(zoneStart)
  }
  if (rangeMax < 1 - 1e-4 && Math.abs(zoneEnd - zoneStart) > boundaryEps) {
    planes.push(zoneEnd)
  }

  if (segments > 1 && zoneSpan > boundaryEps) {
    for (let s = 1; s < segments; s++) {
      planes.push(zoneStart + (s / segments) * zoneSpan)
    }
  }

  planes.sort((a, b) => a - b)
  const deduped: number[] = []
  for (const p of planes) {
    if (p - minCoord <= boundaryEps || maxCoord - p <= boundaryEps) continue
    if (deduped.length === 0 || p - deduped[deduped.length - 1] > boundaryEps) {
      deduped.push(p)
    }
  }
  return deduped
}

interface SlicedDeformCache {
  key: string
  positions: Float32Array
  colors: Float32Array | null
  indices: Uint32Array
  minCoords: [number, number, number]
  maxCoords: [number, number, number]
  spans: [number, number, number]
  centers: [number, number, number]
  minCoord: number
  span: number
  centerA: number
  centerB: number
}

// Single-entry cache so dragging Taper/Twist/Bend sliders skips mergeVertices + slicing on every frame.
let slicedDeformCache: SlicedDeformCache | null = null

export interface DeformGeometryOptions {
  preScale?: { x: number; y: number; z: number }
  /** When true, skips toCreasedNormals in favor of fast computeVertexNormals during live dragging. */
  preview?: boolean
}

function getOrBuildSlicedBase(
  sourceGeometry: THREE.BufferGeometry,
  sliceAxis: DeformAxis,
  rangeMin: number,
  rangeMax: number,
  segments: number,
  preScale?: { x: number; y: number; z: number }
): SlicedDeformCache | null {
  const sKey = preScale
    ? `${preScale.x.toFixed(5)},${preScale.y.toFixed(5)},${preScale.z.toFixed(5)}`
    : "1"
  const posVersion =
    (sourceGeometry.attributes.position as THREE.BufferAttribute | undefined)?.version ?? 0
  const key = `${sourceGeometry.uuid}|${posVersion}|${sliceAxis}|${rangeMin}|${rangeMax}|${segments}|${sKey}`
  if (slicedDeformCache && slicedDeformCache.key === key) {
    return slicedDeformCache
  }

  // Weld coincident vertices first so edge-splits stay watertight on non-indexed/CSG meshes.
  const stripped = sourceGeometry.clone()
  const hasColor = Boolean(stripped.getAttribute("color"))
  for (const attrKey of Object.keys(stripped.attributes)) {
    if (attrKey !== "position" && !(hasColor && attrKey === "color")) {
      stripped.deleteAttribute(attrKey)
    }
  }
  if (preScale) {
    stripped.scale(preScale.x, preScale.y, preScale.z)
  }
  const welded = mergeVertices(stripped, MERGE_TOLERANCE)
  if (welded !== stripped) stripped.dispose()

  welded.computeBoundingBox()
  const bb = welded.boundingBox
  if (!bb || bb.isEmpty()) {
    welded.dispose()
    return null
  }

  const axIdx = axisIndex(sliceAxis)
  const [pA, pB] = perpAxes(sliceAxis)
  const minCoords: [number, number, number] = [bb.min.x, bb.min.y, bb.min.z]
  const maxCoords: [number, number, number] = [bb.max.x, bb.max.y, bb.max.z]
  const spans: [number, number, number] = [
    maxCoords[0] - minCoords[0],
    maxCoords[1] - minCoords[1],
    maxCoords[2] - minCoords[2],
  ]
  const centers: [number, number, number] = [
    (minCoords[0] + maxCoords[0]) * 0.5,
    (minCoords[1] + maxCoords[1]) * 0.5,
    (minCoords[2] + maxCoords[2]) * 0.5,
  ]
  const minCoord = minCoords[axIdx]
  const maxCoord = maxCoords[axIdx]
  const span = spans[axIdx]
  if (span <= 1e-6) {
    welded.dispose()
    return null
  }

  const centerA = centers[pA]
  const centerB = centers[pB]

  const posAttr = welded.getAttribute("position")
  const colorAttr = welded.getAttribute("color")
  const positions = Array.from(posAttr.array as ArrayLike<number>)
  const colors = colorAttr ? Array.from(colorAttr.array as ArrayLike<number>) : null
  let indices: number[] = welded.index
    ? Array.from(welded.index.array as ArrayLike<number>)
    : Array.from({ length: posAttr.count }, (_, idx) => idx)

  welded.dispose()

  const planes = buildSlicePlanes(minCoord, maxCoord, rangeMin, rangeMax, segments)
  for (const planeVal of planes) {
    indices = sliceMeshAtPlane(positions, colors, indices, axIdx, planeVal)
  }

  const entry: SlicedDeformCache = {
    key,
    positions: new Float32Array(positions),
    colors: colors ? new Float32Array(colors) : null,
    indices: new Uint32Array(indices),
    minCoords,
    maxCoords,
    spans,
    centers,
    minCoord,
    span,
    centerA,
    centerB,
  }
  slicedDeformCache = entry
  return entry
}

export function deformGeometry(
  sourceGeometry: THREE.BufferGeometry,
  rawParams: DeformParams,
  postScale?: { x: number; y: number; z: number },
  options?: DeformGeometryOptions
): THREE.BufferGeometry {
  const params = sanitizeDeformParams(rawParams)
  if (!hasActiveDeform(params)) {
    const copy = sourceGeometry.clone()
    copy.computeBoundingBox()
    copy.computeBoundingSphere()
    return copy
  }

  const hasTaper = Math.abs(params.taper) > 1e-4
  const hasTwist = Math.abs(params.twistDeg) > 1e-3
  const bendDeg = params.bendDeg ?? 0
  const hasBend = Math.abs(bendDeg) > 1e-3

  // Pick slice axis: for pure Bend, slice along the bent length axis (Z for X/Y hinge)
  // so cylinders/tall objects bend cleanly as horizontal rings instead of pinching.
  let sliceAxis: DeformAxis = params.axis
  if (hasBend && !hasTaper && !hasTwist) {
    if (!sourceGeometry.boundingBox) sourceGeometry.computeBoundingBox()
    const sbb = sourceGeometry.boundingBox
    if (sbb && !sbb.isEmpty()) {
      const sSpans: [number, number, number] = [
        (sbb.max.x - sbb.min.x) * (options?.preScale?.x ?? 1),
        (sbb.max.y - sbb.min.y) * (options?.preScale?.y ?? 1),
        (sbb.max.z - sbb.min.z) * (options?.preScale?.z ?? 1),
      ]
      const { lenIdx } = bendAxesFor(params.axis, sSpans)
      sliceAxis = lenIdx === 0 ? "x" : lenIdx === 1 ? "y" : "z"
    }
  }

  const maxAngle = Math.max(Math.abs(params.twistDeg), Math.abs(bendDeg))
  const segments = sliceSegmentBucket(maxAngle)
  const cached = getOrBuildSlicedBase(
    sourceGeometry,
    sliceAxis,
    params.rangeMin,
    params.rangeMax,
    segments,
    options?.preScale
  )
  if (!cached) {
    const copy = sourceGeometry.clone()
    copy.computeVertexNormals()
    copy.computeBoundingBox()
    copy.computeBoundingSphere()
    return copy
  }

  const axIdx = axisIndex(params.axis)
  const [pA, pB] = perpAxes(params.axis)
  const { minCoords, spans, centers } = cached
  const positions = new Float32Array(cached.positions)
  const vertexCount = positions.length / 3

  // 1) Taper & Twist along `params.axis`.
  if (hasTaper || hasTwist) {
    const minCoord = minCoords[axIdx]
    const span = spans[axIdx]
    const centerA = centers[pA]
    const centerB = centers[pB]
    const zoneSpan = params.rangeMax - params.rangeMin
    const twistRad = hasTwist ? THREE.MathUtils.degToRad(params.twistDeg) : 0
    const invSpan = span > 1e-6 ? 1 / span : 0
    const invZoneSpan = zoneSpan >= 1e-5 ? 1 / zoneSpan : 0

    for (let v = 0; v < vertexCount; v++) {
      const base = v * 3
      let u = (positions[base + axIdx] - minCoord) * invSpan
      if (u < 0) u = 0
      else if (u > 1) u = 1

      let t: number
      if (invZoneSpan === 0) {
        t = u >= params.rangeMin ? 1 : 0
      } else {
        t = (u - params.rangeMin) * invZoneSpan
        if (t <= 0) continue
        if (t > 1) t = 1
      }
      if (t <= 0) continue

      let da = positions[base + pA] - centerA
      let db = positions[base + pB] - centerB

      if (hasTaper) {
        const s = 1 + params.taper * t
        const clamped = s < 0.02 ? 0.02 : s
        da *= clamped
        db *= clamped
      }

      if (hasTwist) {
        const angle = twistRad * t
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const ra = da * cos - db * sin
        const rb = da * sin + db * cos
        da = ra
        db = rb
      }

      positions[base + pA] = centerA + da
      positions[base + pB] = centerB + db
    }
  }

  // 2) Symmetric Bend around `params.axis` (Blender-style hinge axis).
  if (hasBend) {
    const { lenIdx, radIdx } = bendAxesFor(params.axis, spans)
    const bMin = minCoords[lenIdx]
    const bSpan = spans[lenIdx]
    const radCenter = centers[radIdx]
    const zoneSpan = params.rangeMax - params.rangeMin
    const zoneStart = bMin + params.rangeMin * bSpan
    const zoneEnd = bMin + params.rangeMax * bSpan
    const zoneMid = (zoneStart + zoneEnd) * 0.5
    const zoneLen = zoneEnd - zoneStart
    const bendTheta = THREE.MathUtils.degToRad(bendDeg)
    const halfBendTheta = bendTheta * 0.5
    const bendRadius = zoneLen > 1e-5 ? zoneLen / bendTheta : 0
    const bendSin = Math.sin(halfBendTheta)
    const bendCos = Math.cos(halfBendTheta)
    const invSpan = bSpan > 1e-6 ? 1 / bSpan : 0
    const invZoneSpan = zoneSpan >= 1e-5 ? 1 / zoneSpan : 0

    for (let v = 0; v < vertexCount; v++) {
      const base = v * 3
      const axVal = positions[base + lenIdx]
      const dr = positions[base + radIdx] - radCenter
      const r = bendRadius - dr

      if (axVal <= zoneStart) {
        const sHead = axVal - zoneStart
        positions[base + lenIdx] = zoneMid - r * bendSin + sHead * bendCos
        positions[base + radIdx] = radCenter + bendRadius - r * bendCos - sHead * bendSin
      } else if (axVal < zoneEnd) {
        let u = (axVal - bMin) * invSpan
        if (u < 0) u = 0
        else if (u > 1) u = 1
        const t = invZoneSpan === 0 ? 1 : THREE.MathUtils.clamp((u - params.rangeMin) * invZoneSpan, 0, 1)
        const alpha = bendTheta * (t - 0.5)
        positions[base + lenIdx] = zoneMid + r * Math.sin(alpha)
        positions[base + radIdx] = radCenter + bendRadius - r * Math.cos(alpha)
      } else {
        const sTail = axVal - zoneEnd
        positions[base + lenIdx] = zoneMid + r * bendSin + sTail * bendCos
        positions[base + radIdx] = radCenter + bendRadius - r * bendCos + sTail * bendSin
      }
    }
  }

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  if (cached.colors) {
    out.setAttribute("color", new THREE.BufferAttribute(new Float32Array(cached.colors), 3))
  }
  out.setIndex(new THREE.BufferAttribute(cached.indices, 1))
  if (postScale) {
    out.scale(postScale.x, postScale.y, postScale.z)
  }

  if (options?.preview) {
    out.computeVertexNormals()
    out.computeBoundingBox()
    out.computeBoundingSphere()
    return out
  }

  const creased = toCreasedNormals(out, Math.PI / 6)
  if (creased !== out) out.dispose()
  creased.computeBoundingBox()
  creased.computeBoundingSphere()
  return creased
}

export function applyDeformModifier(
  obj: SceneObject,
  rawParams: DeformParams
): SceneObject {
  if (obj.isAssembly) return obj
  const params = sanitizeDeformParams(rawParams)
  const base = obj.deformBaseGeometry ?? obj.geometry

  if (!hasActiveDeform(params)) {
    const restored = base.clone()
    restored.computeBoundingBox()
    restored.computeBoundingSphere()
    const keepSettings =
      params.axis !== DEFAULT_DEFORM_PARAMS.axis ||
      params.rangeMin !== DEFAULT_DEFORM_PARAMS.rangeMin ||
      params.rangeMax !== DEFAULT_DEFORM_PARAMS.rangeMax
    return {
      ...obj,
      geometry: restored,
      deformBaseGeometry: undefined,
      deform: keepSettings ? params : undefined,
      baseDim: baseDimCmFromGeometry(restored),
    }
  }

  const { sx, sy, sz } = obj.scale
  const hasScale =
    Math.abs(sx - 1) > 1e-6 ||
    Math.abs(sy - 1) > 1e-6 ||
    Math.abs(sz - 1) > 1e-6

  let deformed: THREE.BufferGeometry
  if (
    hasScale &&
    Math.abs(sx) > 1e-6 &&
    Math.abs(sy) > 1e-6 &&
    Math.abs(sz) > 1e-6
  ) {
    deformed = deformGeometry(
      base,
      params,
      { x: 1 / sx, y: 1 / sy, z: 1 / sz },
      { preScale: { x: sx, y: sy, z: sz } }
    )
  } else {
    deformed = deformGeometry(base, params)
  }

  return {
    ...obj,
    geometry: deformed,
    deformBaseGeometry: base,
    deform: params,
    baseDim: baseDimCmFromGeometry(deformed),
  }
}

export function bakeDeformModifier(obj: SceneObject): SceneObject {
  if (obj.isAssembly || !obj.deform) return obj
  return {
    ...obj,
    deformBaseGeometry: undefined,
    deform: undefined,
    baseDim: baseDimCmFromGeometry(obj.geometry),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}
