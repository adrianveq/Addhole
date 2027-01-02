import * as THREE from "three"
import { simplifyMeshQEM } from "./meshSimplify"
import { preserveWatertight } from "./meshWatertight"
import {
  mergeGeometries,
  mergeVertices,
  toCreasedNormals,
} from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { SUBTRACTION, ADDITION, INTERSECTION, Brush, Evaluator } from "three-bvh-csg"
import {
  ensureManifoldReady,
  getManifoldApi,
  getManifoldLoadError,
} from "./manifoldRuntime"
import type {
  DeletableManifold,
  ManifoldInstance,
} from "./manifoldTypes"
import { unshrinkWeldedVertices } from "./hardEdgeUnshrink"
import {
  compactIndexedGeometry,
  fastConnectedComponentCount,
  fastExtractCoplanarPatchGeometry,
  fastFindConnectedComponents,
} from "./meshTopology"
import { tryFastWatertightRepair } from "./meshWatertight"
import {
  BevelMode,
  DEFAULT_PIPE_DIMENSIONS,
  DEFAULT_PRISM_WALLS,
  DEFAULT_TORUS_DIMENSIONS,
  EdgeBevelPrimitiveKind,
  clearedPrimitiveEdgeFields,
  PipeDimensions,
  PrimitiveKind,
  PrimitiveParams,
  RingDimensions,
  Scale3,
  SceneObject,
  VectorShapeData,
} from "../types/editor"
import { isGroupColorTransparent } from "../constants/editorConfig"
import { materialTypeToIndex, type MaterialType } from "./materialTypes"
import {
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
import {
  normalizeBottomCenter,
  sealCoincidentVertices,
  baseDimCmFromGeometry,
  cloneGeometryWithScale,
  mirrorBufferGeometry,
} from "./geometryUtils"

export {
  normalizeBottomCenter,
  sealCoincidentVertices,
  baseDimCmFromGeometry,
  cloneGeometryWithScale,
  mirrorBufferGeometry,
}


export {
  createRoundedBoxGeometry,
  createVectorShapeGeometry,
  createPrimitiveGeometry,
} from "./primitives"
import { createPrimitiveGeometry } from "./primitives"
export function getTriangleCount(geom: THREE.BufferGeometry): number {
  if (!geom) return 0
  if (geom.index) return Math.floor(geom.index.count / 3)
  return geom.attributes.position ? Math.floor(geom.attributes.position.count / 3) : 0
}

export function simplifyBufferGeometry(
  rawGeom: THREE.BufferGeometry,
  reductionRatio: number,
  onProgress?: (fraction: number, stage?: string) => void
): THREE.BufferGeometry {
  const simplified = simplifyMeshQEM(
    rawGeom,
    reductionRatio,
    onProgress ? (p, stage) => onProgress(p * 0.9, stage) : undefined
  )
  onProgress?.(0.92, "Checking manifold")
  return preserveWatertight(rawGeom, simplified)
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
  return fastConnectedComponentCount(rawGeom)
}

export function extractCoplanarPatchGeometry(
  rawGeom: THREE.BufferGeometry,
  seedFaceIndex: number
): THREE.BufferGeometry {
  return fastExtractCoplanarPatchGeometry(rawGeom, seedFaceIndex)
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
  return fastFindConnectedComponents(rawGeom)
}

export function splitGeometryIntoParts(rawGeom: THREE.BufferGeometry): THREE.BufferGeometry[] {
  const pos = rawGeom.getAttribute("position")
  if (!pos) return [rawGeom]
  const color = rawGeom.getAttribute("color")
  const index = rawGeom.index
  const components = fastFindConnectedComponents(rawGeom)
  if (components.length <= 1) return [rawGeom]
  return components.map((tris) => {
    const arr = new Float32Array(tris.length * 9)
    const colorArr = color ? new Float32Array(tris.length * 9) : null
    let off = 0
    for (const t of tris) {
      const t3 = t * 3
      for (let k = 0; k < 3; k++) {
        const vi = index ? index.getX(t3 + k) : t3 + k
        arr[off++] = pos.getX(vi)
        arr[off++] = pos.getY(vi)
        arr[off++] = pos.getZ(vi)
        if (colorArr && color) {
          const colorOffset = off - 3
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
    return compactIndexedGeometry(g, true)
  })
}

export function createScaledEdgeGeometry(
  kind: EdgeBevelPrimitiveKind,
  baseDimCm: { x: number; y: number; z: number },
  scale: Scale3,
  sizeMm: number,
  mode: BevelMode,
  extra?: { prismWalls?: number; primitiveParams?: PrimitiveParams }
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
    primitiveParams: extra?.primitiveParams,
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
  color: string,
  preserveExistingVertexColors = false
): THREE.BufferGeometry {
  const partGeom = geometry.index ? geometry.toNonIndexed() : geometry.clone()
  const posCount = partGeom.attributes.position?.count ?? 0
  if (posCount === 0) return partGeom
  const existingColor = partGeom.getAttribute("color")
  if (
    preserveExistingVertexColors &&
    existingColor &&
    existingColor.count === posCount
  ) {
    if (!partGeom.getAttribute("normal")) partGeom.computeVertexNormals()
    return partGeom
  }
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

type SolidMaterialPart = {
  geometry: THREE.BufferGeometry
  color: string
  materialType?: MaterialType
  preserveVertexColors?: boolean
}

type ColoredMaterialPart = {
  geometry: THREE.BufferGeometry
  materialIndex: number
}

function mergeColoredMaterialParts(
  parts: ColoredMaterialPart[]
): THREE.BufferGeometry {
  if (!parts.length) return new THREE.BufferGeometry()
  const sorted = [...parts].sort((a, b) => a.materialIndex - b.materialIndex)
  let totalFloats = 0
  for (const p of sorted) {
    totalFloats += p.geometry.attributes.position.count * 3
  }
  if (totalFloats === 0) return new THREE.BufferGeometry()
  const posMerged = new Float32Array(totalFloats)
  const colMerged = new Float32Array(totalFloats)
  const groupRanges: Array<{ start: number; count: number; materialIndex: number }> = []
  let off = 0
  for (const p of sorted) {
    const pArr = p.geometry.attributes.position.array as Float32Array
    const cArr = p.geometry.attributes.color.array as Float32Array
    const vertStart = off / 3
    const vertCount = pArr.length / 3
    posMerged.set(pArr, off)
    colMerged.set(cArr, off)
    off += pArr.length
    const prev = groupRanges[groupRanges.length - 1]
    if (prev && prev.materialIndex === p.materialIndex) {
      prev.count += vertCount
    } else {
      groupRanges.push({
        start: vertStart,
        count: vertCount,
        materialIndex: p.materialIndex,
      })
    }
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.BufferAttribute(posMerged, 3))
  out.setAttribute("color", new THREE.BufferAttribute(colMerged, 3))
  if (groupRanges.length > 1 || (groupRanges.length === 1 && groupRanges[0].materialIndex !== 0)) {
    for (const gr of groupRanges) {
      out.addGroup(gr.start, gr.count, gr.materialIndex)
    }
  }
  out.computeVertexNormals()
  return out
}

export function mergeColoredGeometries(
  parts: SolidMaterialPart[]
): THREE.BufferGeometry {
  const coloredParts: ColoredMaterialPart[] = []
  const toDispose: THREE.BufferGeometry[] = []
  try {
    for (const part of parts) {
      if ((part.geometry.getAttribute("position")?.count ?? 0) === 0) continue
      const painted = paintGeometrySolidColor(
        part.geometry,
        part.color,
        Boolean(part.preserveVertexColors)
      )
      toDispose.push(painted)
      coloredParts.push({
        geometry: painted,
        materialIndex: materialTypeToIndex(part.materialType),
      })
    }
    return mergeColoredMaterialParts(coloredParts)
  } finally {
    for (const g of toDispose) g.dispose()
  }
}

/**
 * Subtract holes from each solid independently without mutating or disposing
 * the caller's input geometries. Empty results are disposed and omitted.
 */
function subtractHolesFromSolids(
  solids: SolidMaterialPart[],
  holes: Array<{ geometry: THREE.BufferGeometry }>
): SolidMaterialPart[] {
  let evaluator: Evaluator | null = null
  const holeBrushesToDispose: Brush[] = []
  let holeBrushes: Brush[] | null = null
  const getFallback = () => {
    if (!evaluator) {
      evaluator = new Evaluator()
      evaluator.useGroups = false
      holeBrushes = holes.map((h) => buildValidCsgBrush(h.geometry))
      holeBrushesToDispose.push(...holeBrushes)
    }
    return { evaluator, holeBrushes: holeBrushes! }
  }
  const results: SolidMaterialPart[] = []
  try {
    for (const s of solids) {
      let partGeom: THREE.BufferGeometry
      if (getManifoldApi()) {
        try {
          partGeom = evaluateManifoldUnion([{ geometry: s.geometry }], holes)
        } catch (error) {
          console.warn("Manifold group subtraction failed, using CSG fallback.", error)
          const fb = getFallback()
          let accBrush = buildValidCsgBrush(s.geometry)
          for (const hb of fb.holeBrushes) {
            accBrush = fb.evaluator.evaluate(accBrush, hb, SUBTRACTION)
          }
          partGeom = accBrush.geometry.index
            ? accBrush.geometry.toNonIndexed()
            : accBrush.geometry
        }
      } else {
        const fb = getFallback()
        let accBrush = buildValidCsgBrush(s.geometry)
        for (const hb of fb.holeBrushes) {
          accBrush = fb.evaluator.evaluate(accBrush, hb, SUBTRACTION)
        }
        partGeom = accBrush.geometry.index
          ? accBrush.geometry.toNonIndexed()
          : accBrush.geometry
      }
      if ((partGeom.getAttribute("position")?.count ?? 0) === 0) {
        partGeom.dispose()
        continue
      }
      results.push({
        geometry: partGeom,
        color: s.color,
        materialType: s.materialType,
        preserveVertexColors: s.preserveVertexColors,
      })
    }
    return results
  } finally {
    for (const hb of holeBrushesToDispose) hb.geometry.dispose()
  }
}

export function evaluateCsgGroup(
  solids: SolidMaterialPart[],
  holes: Array<{ geometry: THREE.BufferGeometry }>
): THREE.BufferGeometry {
  if (solids.length === 0) {
    return new THREE.BufferGeometry()
  }
  if (holes.length === 0) {
    return mergeColoredGeometries(solids)
  }

  const subtracted = subtractHolesFromSolids(solids, holes)
  if (subtracted.length > 0) {
    try {
      return mergeColoredGeometries(subtracted)
    } finally {
      for (const p of subtracted) p.geometry.dispose()
    }
  }

  if (getManifoldApi()) {
    try {
      return evaluateManifoldUnion(solids, holes)
    } catch {
      // Fall through to three-bvh-csg fallback
    }
  }
  const evaluator = new Evaluator()
  evaluator.useGroups = false
  const holeBrushes = holes.map((h) => buildValidCsgBrush(h.geometry))
  try {
    let accBrush = buildValidCsgBrush(solids[0].geometry)
    for (let i = 1; i < solids.length; i++) {
      accBrush = evaluator.evaluate(
        accBrush,
        buildValidCsgBrush(solids[i].geometry),
        ADDITION
      )
    }
    for (const hb of holeBrushes) {
      accBrush = evaluator.evaluate(accBrush, hb, SUBTRACTION)
    }
    accBrush.geometry.computeVertexNormals()
    return accBrush.geometry
  } finally {
    for (const hb of holeBrushes) hb.geometry.dispose()
  }
}

export { ensureManifoldReady, getManifoldApi, getManifoldLoadError }

function evaluateManifoldUnion(
  solids: Array<{ geometry: THREE.BufferGeometry }>,
  holes: Array<{ geometry: THREE.BufferGeometry }>
): THREE.BufferGeometry {
  const api = getManifoldApi()
  if (!api) {
    throw new Error("Manifold CSG engine is not ready yet.")
  }
  const { Manifold, Mesh } = api
  const created: DeletableManifold[] = []
  const track = <T extends DeletableManifold>(item: T): T => {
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
      const holesUnion = Manifold.union(
        holes.map((item) => toManifold(item.geometry))
      )
      track(holesUnion)
      result = Manifold.difference(result, holesUnion)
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
    out.dispose()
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
  if (getManifoldApi()) {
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

/**
 * Strips non-position attributes, removes NaN/degenerate/zero-area triangles,
 * welds vertices, and removes any post-weld degenerate index triangles.
 */
function repairGeometryForCsg(
  source: THREE.BufferGeometry,
  weldTolerance = 1e-6
): THREE.BufferGeometry {
  const nonIdx = source.index ? source.toNonIndexed() : source.clone()
  for (const key of Object.keys(nonIdx.attributes)) {
    if (key !== "position") nonIdx.deleteAttribute(key)
  }
  const pos = nonIdx.getAttribute("position")
  if (!pos || pos.count < 3) return nonIdx

  const cleanCoords: number[] = []
  const triCount = Math.floor(pos.count / 3)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const cross = new THREE.Vector3()

  for (let t = 0; t < triCount; t++) {
    const i0 = t * 3
    a.fromBufferAttribute(pos, i0)
    b.fromBufferAttribute(pos, i0 + 1)
    c.fromBufferAttribute(pos, i0 + 2)
    if (
      !Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(a.z) ||
      !Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.z) ||
      !Number.isFinite(c.x) || !Number.isFinite(c.y) || !Number.isFinite(c.z)
    ) {
      continue
    }
    ab.subVectors(b, a)
    ac.subVectors(c, a)
    cross.crossVectors(ab, ac)
    if (cross.lengthSq() <= 1e-14) continue
    cleanCoords.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
  }
  nonIdx.dispose()

  const cleaned = new THREE.BufferGeometry()
  cleaned.setAttribute("position", new THREE.Float32BufferAttribute(cleanCoords, 3))
  const welded = mergeVertices(cleaned, weldTolerance)
  cleaned.dispose()

  const idx = welded.index
  if (idx) {
    const arr = idx.array
    const validIdx: number[] = []
    for (let i = 0; i + 2 < arr.length; i += 3) {
      const i0 = arr[i]
      const i1 = arr[i + 1]
      const i2 = arr[i + 2]
      if (i0 !== i1 && i1 !== i2 && i2 !== i0) {
        validIdx.push(i0, i1, i2)
      }
    }
    if (validIdx.length !== arr.length) {
      welded.setIndex(validIdx)
    }
  }
  return welded
}

/**
 * Subtracts holes from a single solid while keeping internal cavities
 * (e.g. hollowed models). Unlike evaluateCsgUnion it does not split the solid
 * into connected components, so an inverted inner shell stays a void instead
 * of being flipped and merged back into the outer shell.
 */
function booleanKeepingVoids(
  solid: THREE.BufferGeometry,
  holes: Array<{ geometry: THREE.BufferGeometry }>,
  mode: "difference" | "intersection" | "union"
): THREE.BufferGeometry {
  const api = getManifoldApi()
  if (api) {
    const { Manifold, Mesh } = api
    const created: DeletableManifold[] = []
    const build = (source: THREE.BufferGeometry, weldTolerance: number) => {
      const g = repairGeometryForCsg(source, weldTolerance)
      const p = g.getAttribute("position")
      const ix = g.index?.array
      if (!p || !ix || ix.length < 3) {
        g.dispose()
        throw new Error("Mesh is not a valid solid.")
      }
      const vertProps = Float32Array.from(p.array as ArrayLike<number>)
      const triVerts = Uint32Array.from(ix as ArrayLike<number>)
      g.dispose()
      // Ensure positive overall signed volume before Manifold construction
      let signedSixVol = 0
      for (let i = 0; i < triVerts.length; i += 3) {
        const ia = triVerts[i] * 3
        const ib = triVerts[i + 1] * 3
        const ic = triVerts[i + 2] * 3
        const ax = vertProps[ia], ay = vertProps[ia + 1], az = vertProps[ia + 2]
        const bx = vertProps[ib], by = vertProps[ib + 1], bz = vertProps[ib + 2]
        const cx = vertProps[ic], cy = vertProps[ic + 1], cz = vertProps[ic + 2]
        signedSixVol +=
          ax * (by * cz - bz * cy) +
          ay * (bz * cx - bx * cz) +
          az * (bx * cy - by * cx)
      }
      if (signedSixVol < 0) {
        for (let i = 0; i < triVerts.length; i += 3) {
          const tmp = triVerts[i + 1]
          triVerts[i + 1] = triVerts[i + 2]
          triVerts[i + 2] = tmp
        }
      }
      const make = () =>
        new Mesh({
          numProp: 3,
          vertProperties: vertProps,
          triVerts,
        })
      let manifold: ManifoldInstance | null = null
      try {
        manifold = new Manifold(make())
        if (manifold.status() !== "NoError") {
          manifold.delete()
          manifold = null
        }
      } catch {
        manifold = null
      }
      if (!manifold) {
        const retry = make()
        retry.merge()
        manifold = new Manifold(retry)
        if (manifold.status() !== "NoError") {
          manifold.delete()
          throw new Error("Mesh is not a valid solid.")
        }
      }
      created.push(manifold)
      return manifold
    }

    for (const tol of [1e-6, 1e-4, 1e-3]) {
      try {
        let result = build(solid, tol)
        for (const hole of holes) {
          const operand = build(hole.geometry, tol)
          result =
            mode === "intersection"
              ? Manifold.intersection(result, operand)
              : mode === "union"
                ? Manifold.union(result, operand)
                : Manifold.difference(result, operand)
          created.push(result)
        }
        const mesh = result.getMesh()
        const out = new THREE.BufferGeometry()
        out.setAttribute(
          "position",
          new THREE.BufferAttribute(Float32Array.from(mesh.vertProperties), mesh.numProp)
        )
        out.setIndex(new THREE.BufferAttribute(Uint32Array.from(mesh.triVerts), 1))
        const nonIndexed = out.toNonIndexed()
        out.dispose()
        nonIndexed.computeVertexNormals()
        return nonIndexed
      } catch {
        // Try looser weld tolerance or fall through to three-bvh-csg
      } finally {
        for (const item of created) {
          try {
            item.delete()
          } catch {
            // ignore
          }
        }
        created.length = 0
      }
    }
  }

  // Fallback to three-bvh-csg when Manifold rejects non-manifold/open meshes
  const evaluator = new Evaluator()
  evaluator.useGroups = false
  let accBrush = buildValidCsgBrush(solid)
  const op =
    mode === "intersection"
      ? INTERSECTION
      : mode === "union"
        ? ADDITION
        : SUBTRACTION
  for (const hole of holes) {
    const holeBrush = buildValidCsgBrush(hole.geometry)
    accBrush = evaluator.evaluate(accBrush, holeBrush, op)
  }
  const out = accBrush.geometry
  const repaired = tryFastWatertightRepair(out, { manifoldApi: getManifoldApi() })
  if (repaired.repaired && repaired.geometry !== out) {
    out.dispose()
    return repaired.geometry
  }
  out.computeVertexNormals()
  return out
}

export function subtractKeepingVoids(
  solid: THREE.BufferGeometry,
  holes: Array<{ geometry: THREE.BufferGeometry }>
): THREE.BufferGeometry {
  return booleanKeepingVoids(solid, holes, "difference")
}

export function intersectKeepingVoids(
  solid: THREE.BufferGeometry,
  mask: THREE.BufferGeometry
): THREE.BufferGeometry {
  return booleanKeepingVoids(solid, [{ geometry: mask }], "intersection")
}

export function unionKeepingVoids(
  solidA: THREE.BufferGeometry,
  solidB: THREE.BufferGeometry
): THREE.BufferGeometry {
  return booleanKeepingVoids(solidA, [{ geometry: solidB }], "union")
}

function collectAssemblySolidParts(
  objects: SceneObject[],
  assembly: SceneObject
): SolidMaterialPart[] | null {
  if (!assembly.visible) return null
  const solids: SolidMaterialPart[] = []
  const holes: Array<{ geometry: THREE.BufferGeometry }> = []
  const assemblyWorldInverse = worldMatrixOf(objects, assembly).invert()
  let hadSolids = false
  let disposeSolids = true

  try {
    for (const child of objects) {
      if (
        child.parentId !== assembly.id ||
        child.isGhostContext ||
        !child.visible
      ) {
        continue
      }

      const relMatrix = assemblyWorldInverse
        .clone()
        .multiply(worldMatrixOf(objects, child))

      if (isHoleWithinAssembly(objects, child, assembly.id)) {
        const holeGeom = child.isAssembly
          ? evaluateAssemblyCsg(objects, child)
          : child.geometry.clone()
        if (!holeGeom) continue
        holeGeom.applyMatrix4(relMatrix)
        holes.push({ geometry: holeGeom })
      } else if (child.isAssembly) {
        const childParts = collectAssemblySolidParts(objects, child)
        if (childParts === null) continue
        hadSolids = true
        const overrideColor = !isGroupColorTransparent(child.color)
          ? child.color
          : undefined
        for (const part of childParts) {
          part.geometry.applyMatrix4(relMatrix)
          if (overrideColor !== undefined) {
            part.color = overrideColor
            part.preserveVertexColors = false
          }
          if (child.materialType) {
            part.materialType = child.materialType
          }
          solids.push(part)
        }
      } else {
        hadSolids = true
        const geometry = child.geometry.clone()
        geometry.applyMatrix4(relMatrix)
        solids.push({
          geometry,
          color: meshDisplayColor(child),
          materialType: child.materialType,
          preserveVertexColors: Boolean(geometry.getAttribute("color")),
        })
      }
    }

    if (!hadSolids) return null
    if (holes.length === 0) {
      disposeSolids = false
      return solids
    }
    return subtractHolesFromSolids(solids, holes)
  } finally {
    if (disposeSolids) {
      for (const s of solids) s.geometry.dispose()
    }
    for (const h of holes) h.geometry.dispose()
  }
}

export function evaluateAssemblyCsg(
  objects: SceneObject[],
  assembly: SceneObject
): THREE.BufferGeometry | null {
  const parts = collectAssemblySolidParts(objects, assembly)
  if (parts === null) return null
  if (parts.length === 0) return new THREE.BufferGeometry()
  try {
    return mergeColoredGeometries(parts)
  } finally {
    for (const p of parts) p.geometry.dispose()
  }
}

export type BakedExportPart = {
  geometry: THREE.BufferGeometry
  name: string
  color: string
  groupId?: string
  groupName?: string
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
          // Walk ancestor assemblies from child.parentId up to object.id inclusive
          // and apply the outermost non-transparent group color override.
          let overrideColor: string | undefined
          let curParentId: string | null | undefined = child.parentId
          const visited = new Set<string>()
          while (curParentId && !visited.has(curParentId)) {
            visited.add(curParentId)
            const ancestor = objects.find((item) => item.id === curParentId)
            if (!ancestor) break
            if (ancestor.isAssembly && !isGroupColorTransparent(ancestor.color)) {
              overrideColor = ancestor.color
            }
            if (ancestor.id === object.id) break
            curParentId = ancestor.parentId
          }
          if (overrideColor !== undefined) {
            geometry.deleteAttribute("color")
          }
          solids.push({
            geometry,
            name: child.name,
            color: overrideColor ?? child.color,
            groupId: object.id,
            groupName: object.name,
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
          groupId: object.id,
          groupName: object.name,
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

  if (getManifoldApi()) {
    const parts = splitGeometryIntoParts(geometry)
    if (parts.length > 1) {
      try {
        const unioned = evaluateCsgUnion(
          parts.map((part) => ({ geometry: part })),
          []
        )
        geometry.dispose()
        geometry = unioned
      } catch (error) {
        console.warn("Manifold unify union failed, keeping parts.", error)
      } finally {
        for (const part of parts) {
          if (part !== geometry) part.dispose()
        }
      }
    }
  }

  if (group.isAssembly || !group.groupChildren?.some((child) => child.isHole && child.visible !== false)) {
    for (const name of Object.keys(geometry.attributes)) {
      if (name !== "position" && name !== "color") geometry.deleteAttribute(name)
    }
    geometry.clearGroups()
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

export {
  inflateGeometry,
  remeshOffsetGeometry,
  applyInflateModifier,
  bakeInflateModifier,
  calculateVoxelSizeFromTargetTriangles,
  calculateSafeMaxVoxelSize,
  estimateMinWallThicknessMm,
  getEffectiveRemeshVoxelSizeMm,
  remeshObject,
  signedVolumeAndCentroid,
  clayPolishGeometry,
  clayPolishObject,
} from "./meshModifiers"
export { applyHollowModifier, bakeHollowModifier } from "./hollowOps"
export {
  applyDeformModifier,
  bakeDeformModifier,
  deformGeometry,
  hasActiveDeform,
  hasCurvedDeform,
  sanitizeDeformParams,
} from "./deformOps"
export { clearedPrimitiveEdgeFields } from "../types/editor"

/**
 * Cut a BufferGeometry in half at its bounding-box center along `axis`
 * (keeping the positive half) and union it with its mirrored copy.
 */
export function symmetrizeBufferGeometry(
  geometry: THREE.BufferGeometry,
  axis: "x" | "y" | "z"
): THREE.BufferGeometry {
  geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  if (!bb || bb.isEmpty()) return geometry.clone()

  const center = (bb.min[axis] + bb.max[axis]) / 2
  const size = new THREE.Vector3()
  bb.getSize(size)
  const margin = Math.max(size.x, size.y, size.z, 1) * 0.5 + 10

  const boxW = axis === "x" ? size.x / 2 + margin : size.x + margin * 2
  const boxH = axis === "y" ? size.y / 2 + margin : size.y + margin * 2
  const boxD = axis === "z" ? size.z / 2 + margin : size.z + margin * 2
  const halfBox = new THREE.BoxGeometry(boxW, boxH, boxD)
  const cx = (bb.min.x + bb.max.x) / 2
  const cy = (bb.min.y + bb.max.y) / 2
  const cz = (bb.min.z + bb.max.z) / 2
  halfBox.translate(
    axis === "x" ? center + boxW / 2 : cx,
    axis === "y" ? center + boxH / 2 : cy,
    axis === "z" ? center + boxD / 2 : cz
  )

  const evaluator = new Evaluator()
  evaluator.useGroups = false

  const srcBrush = buildValidCsgBrush(geometry)
  const cutBrush = new Brush(halfBox)
  cutBrush.updateMatrixWorld(true)
  const halfBrush = evaluator.evaluate(srcBrush, cutBrush, INTERSECTION)
  const halfGeom = halfBrush.geometry

  const posNonIdx = halfGeom.index ? halfGeom.toNonIndexed() : halfGeom.clone()
  for (const key of Object.keys(posNonIdx.attributes)) {
    if (key !== "position") posNonIdx.deleteAttribute(key)
  }

  const posAttr = posNonIdx.attributes.position
  if (posAttr && posAttr.count >= 3) {
    const eps = 1e-4
    const kept: number[] = []
    for (let i = 0; i + 2 < posAttr.count; i += 3) {
      const c0 =
        axis === "x"
          ? posAttr.getX(i)
          : axis === "y"
            ? posAttr.getY(i)
            : posAttr.getZ(i)
      const c1 =
        axis === "x"
          ? posAttr.getX(i + 1)
          : axis === "y"
            ? posAttr.getY(i + 1)
            : posAttr.getZ(i + 1)
      const c2 =
        axis === "x"
          ? posAttr.getX(i + 2)
          : axis === "y"
            ? posAttr.getY(i + 2)
            : posAttr.getZ(i + 2)
      if (
        Math.abs(c0 - center) < eps &&
        Math.abs(c1 - center) < eps &&
        Math.abs(c2 - center) < eps
      ) {
        continue
      }
      kept.push(
        posAttr.getX(i),
        posAttr.getY(i),
        posAttr.getZ(i),
        posAttr.getX(i + 1),
        posAttr.getY(i + 1),
        posAttr.getZ(i + 1),
        posAttr.getX(i + 2),
        posAttr.getY(i + 2),
        posAttr.getZ(i + 2)
      )
    }
    if (kept.length > 0 && kept.length < posAttr.count * 3) {
      posNonIdx.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(kept, 3)
      )
    }
  }

  const negNonIdx = mirrorBufferGeometry(posNonIdx, axis, false)
  negNonIdx.deleteAttribute("normal")
  if (center !== 0) {
    negNonIdx.translate(
      axis === "x" ? 2 * center : 0,
      axis === "y" ? 2 * center : 0,
      axis === "z" ? 2 * center : 0
    )
  }

  const result = mergeGeometries([posNonIdx, negNonIdx], false) ?? posNonIdx.clone()
  result.computeBoundingBox()
  result.computeVertexNormals()
  result.computeBoundingSphere()

  halfBox.dispose()
  halfGeom.dispose()
  posNonIdx.dispose()
  negNonIdx.dispose()
  return result
}

