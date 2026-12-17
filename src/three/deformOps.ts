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
    rangeMin: rMin,
    rangeMax: rMax,
  }
}

export function hasActiveDeform(params?: Partial<DeformParams> | null): boolean {
  if (!params) return false
  return (
    Math.abs(params.taper ?? 0) > 1e-4 ||
    Math.abs(params.twistDeg ?? 0) > 1e-3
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
  const edgeCache = new Map<string, number>()
  const nextIndices: number[] = []

  const getSplitVertex = (iA: number, iB: number): number => {
    const lo = iA < iB ? iA : iB
    const hi = iA < iB ? iB : iA
    const key = `${lo}_${hi}`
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
    const s0 = sideOf(i0)
    const s1 = sideOf(i1)
    const s2 = sideOf(i2)

    if ((s0 >= 0 && s1 >= 0 && s2 >= 0) || (s0 <= 0 && s1 <= 0 && s2 <= 0)) {
      nextIndices.push(i0, i1, i2)
      continue
    }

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

function buildSlicePlanes(
  minCoord: number,
  maxCoord: number,
  params: DeformParams
): number[] {
  const span = maxCoord - minCoord
  if (span <= 1e-6) return []

  const zoneStart = minCoord + params.rangeMin * span
  const zoneEnd = minCoord + params.rangeMax * span
  const zoneSpan = zoneEnd - zoneStart
  const planes: number[] = []

  const boundaryEps = span * 1e-4
  if (params.rangeMin > 1e-4) {
    planes.push(zoneStart)
  }
  if (params.rangeMax < 1 - 1e-4 && Math.abs(zoneEnd - zoneStart) > boundaryEps) {
    planes.push(zoneEnd)
  }

  const hasTwist = Math.abs(params.twistDeg) > 1e-3
  if (hasTwist && zoneSpan > boundaryEps) {
    const desired = Math.max(8, Math.ceil(Math.abs(params.twistDeg) / 7.5))
    const segments = Math.min(MAX_DEFORM_SLICES, desired)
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

export function deformGeometry(
  sourceGeometry: THREE.BufferGeometry,
  rawParams: DeformParams,
  postScale?: { x: number; y: number; z: number }
): THREE.BufferGeometry {
  const params = sanitizeDeformParams(rawParams)
  if (!hasActiveDeform(params)) {
    const copy = sourceGeometry.clone()
    copy.computeBoundingBox()
    copy.computeBoundingSphere()
    return copy
  }

  // Weld coincident vertices first so edge-splits stay watertight on non-indexed/CSG meshes.
  const stripped = sourceGeometry.clone()
  const hasColor = Boolean(stripped.getAttribute("color"))
  for (const key of Object.keys(stripped.attributes)) {
    if (key !== "position" && !(hasColor && key === "color")) {
      stripped.deleteAttribute(key)
    }
  }
  const welded = mergeVertices(stripped, MERGE_TOLERANCE)
  if (welded !== stripped) stripped.dispose()

  welded.computeBoundingBox()
  const bb = welded.boundingBox
  if (!bb || bb.isEmpty()) {
    return welded
  }

  const axIdx = axisIndex(params.axis)
  const [pA, pB] = perpAxes(params.axis)
  const minCoords = [bb.min.x, bb.min.y, bb.min.z]
  const maxCoords = [bb.max.x, bb.max.y, bb.max.z]
  const minCoord = minCoords[axIdx]
  const maxCoord = maxCoords[axIdx]
  const span = maxCoord - minCoord
  if (span <= 1e-6) {
    welded.computeVertexNormals()
    welded.computeBoundingSphere()
    return welded
  }

  const centerA = (minCoords[pA] + maxCoords[pA]) * 0.5
  const centerB = (minCoords[pB] + maxCoords[pB]) * 0.5

  const posAttr = welded.getAttribute("position")
  const colorAttr = welded.getAttribute("color")
  const positions = Array.from(posAttr.array as ArrayLike<number>)
  const colors = colorAttr ? Array.from(colorAttr.array as ArrayLike<number>) : null
  let indices: number[] = welded.index
    ? Array.from(welded.index.array as ArrayLike<number>)
    : Array.from({ length: posAttr.count }, (_, idx) => idx)

  welded.dispose()

  const planes = buildSlicePlanes(minCoord, maxCoord, params)
  for (const planeVal of planes) {
    indices = sliceMeshAtPlane(positions, colors, indices, axIdx, planeVal)
  }

  // Deform vertex positions in local space around the cross-section center.
  const zoneSpan = params.rangeMax - params.rangeMin
  const vertexCount = positions.length / 3
  for (let v = 0; v < vertexCount; v++) {
    const base = v * 3
    const u = THREE.MathUtils.clamp((positions[base + axIdx] - minCoord) / span, 0, 1)
    const t =
      zoneSpan < 1e-5
        ? u >= params.rangeMin
          ? 1
          : 0
        : THREE.MathUtils.clamp((u - params.rangeMin) / zoneSpan, 0, 1)

    if (t <= 0) continue

    let da = positions[base + pA] - centerA
    let db = positions[base + pB] - centerB

    if (Math.abs(params.taper) > 1e-4) {
      const s = Math.max(0.02, 1 + params.taper * t)
      da *= s
      db *= s
    }

    if (Math.abs(params.twistDeg) > 1e-3) {
      const angle = THREE.MathUtils.degToRad(params.twistDeg * t)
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

  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  if (colors) {
    out.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
  }
  out.setIndex(indices)
  if (postScale) {
    out.scale(postScale.x, postScale.y, postScale.z)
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
    const scaledBase = base.clone()
    scaledBase.scale(sx, sy, sz)
    deformed = deformGeometry(scaledBase, params, {
      x: 1 / sx,
      y: 1 / sy,
      z: 1 / sz,
    })
    scaledBase.dispose()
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
