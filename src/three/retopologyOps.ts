import * as THREE from "three"
import {
  mergeVertices,
  toCreasedNormals,
} from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { SceneObject } from "../types/editor"
import {
  baseDimCmFromGeometry,
  clearedPrimitiveEdgeFields,
  getManifoldApi,
} from "./geometryOps"
import type {
  CrossSectionInstance,
  ManifoldApi,
  ManifoldInstance,
} from "./manifoldTypes"

const RETOPO_TARGET_TRIS = [1200, 3500, 9000, 20000, 42000] as const
const MAX_RETOPO_TRIS = 60000

function edgeKey(a: number, b: number): string {
  return a < b ? `${a}_${b}` : `${b}_${a}`
}

function computeTriNormal(
  positions: Float32Array,
  a: number,
  b: number,
  c: number
): [number, number, number, number] {
  const abx = positions[b * 3] - positions[a * 3]
  const aby = positions[b * 3 + 1] - positions[a * 3 + 1]
  const abz = positions[b * 3 + 2] - positions[a * 3 + 2]
  const acx = positions[c * 3] - positions[a * 3]
  const acy = positions[c * 3 + 1] - positions[a * 3 + 1]
  const acz = positions[c * 3 + 2] - positions[a * 3 + 2]
  const nx = aby * acz - abz * acy
  const ny = abz * acx - abx * acz
  const nz = abx * acy - aby * acx
  const len = Math.sqrt(nx * nx + ny * ny + nz * nz)
  if (len > 1e-12) return [nx / len, ny / len, nz / len, len * 0.5]
  return [0, 0, 1, 0]
}

function pointInPoly2D(x: number, y: number, loops: Array<Array<[number, number]>>): boolean {
  let inside = false
  for (const poly of loops) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1]
      const xj = poly[j][0], yj = poly[j][1]
      const intersect =
        yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-30) + xi
      if (intersect) inside = !inside
    }
  }
  return inside
}

function distToSegmentsSq2D(
  x: number,
  y: number,
  loops: Array<Array<[number, number]>>
): number {
  let minSq = Infinity
  for (const poly of loops) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const ax = poly[j][0], ay = poly[j][1]
      const bx = poly[i][0], by = poly[i][1]
      const dx = bx - ax, dy = by - ay
      const lenSq = dx * dx + dy * dy
      let t = lenSq > 1e-18 ? ((x - ax) * dx + (y - ay) * dy) / lenSq : 0
      t = Math.max(0, Math.min(1, t))
      const px = ax + t * dx, py = ay + t * dy
      const dSq = (x - px) ** 2 + (y - py) ** 2
      if (dSq < minSq) minSq = dSq
    }
  }
  return minSq
}

/**
 * Replaces large planar patches with a regular 2D square grid (2 right triangles per cell)
 * stitched seamlessly to the original boundary via CrossSection + triangulate.
 */
function applyRegularGridToPlanarPatches(
  positions: Float32Array,
  indices: Uint32Array,
  L: number,
  api: ManifoldApi
): { positions: Float32Array; indices: Uint32Array } {
  const { CrossSection, triangulate } = api
  if (!CrossSection || !triangulate) return { positions, indices }

  const triCount = indices.length / 3
  const triNormals: Array<[number, number, number, number]> = new Array(triCount)
  const edgeToTris = new Map<string, number[]>()

  for (let t = 0; t < triCount; t++) {
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2]
    triNormals[t] = computeTriNormal(positions, a, b, c)
    for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
      const ek = edgeKey(u, v)
      let list = edgeToTris.get(ek)
      if (!list) {
        list = []
        edgeToTris.set(ek, list)
      }
      list.push(t)
    }
  }

  // Group coplanar triangles into patches
  const visited = new Uint8Array(triCount)
  const outPositions: number[] = Array.from(positions)
  const outIndices: number[] = []

  const addVertex = (x: number, y: number, z: number): number => {
    const idx = outPositions.length / 3
    outPositions.push(x, y, z)
    return idx
  }

  for (let start = 0; start < triCount; start++) {
    if (visited[start]) continue
    const [nx, ny, nz] = triNormals[start]
    const patch: number[] = [start]
    visited[start] = 1
    let patchArea = triNormals[start][3]

    const queue = [start]
    while (queue.length > 0) {
      const curr = queue.pop()!
      const a = indices[curr * 3], b = indices[curr * 3 + 1], c = indices[curr * 3 + 2]
      for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
        const adj = edgeToTris.get(edgeKey(u, v))
        if (!adj) continue
        for (const nb of adj) {
          if (visited[nb]) continue
          const [mx, my, mz, mArea] = triNormals[nb]
          if (nx * mx + ny * my + nz * mz > 0.9998) {
            visited[nb] = 1
            patch.push(nb)
            patchArea += mArea
            queue.push(nb)
          }
        }
      }
    }

    // Keep small or curved facets as-is
    if (patchArea < 4 * L * L) {
      for (const t of patch) {
        outIndices.push(indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2])
      }
      continue
    }

    // Extract directed boundary edges of this planar patch
    const patchSet = new Set(patch)
    const nextEdge = new Map<number, number[]>()
    for (const t of patch) {
      const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2]
      for (const [u, v] of [[a, b], [b, c], [c, a]] as const) {
        const adj = edgeToTris.get(edgeKey(u, v)) ?? []
        const bothInPatch = adj.length === 2 && patchSet.has(adj[0]) && patchSet.has(adj[1])
        if (!bothInPatch) {
          let list = nextEdge.get(u)
          if (!list) {
            list = []
            nextEdge.set(u, list)
          }
          list.push(v)
        }
      }
    }

    // Build closed boundary loops
    const loops3D: number[][] = []
    while (nextEdge.size > 0) {
      const firstEntry = nextEdge.entries().next().value as [number, number[]]
      const startV = firstEntry[0]
      const loop: number[] = [startV]
      let curr = startV
      let safety = 0
      while (safety++ < 100000) {
        const list = nextEdge.get(curr)
        if (!list || list.length === 0) {
          nextEdge.delete(curr)
          break
        }
        const nxt = list.pop()!
        if (list.length === 0) nextEdge.delete(curr)
        if (nxt === startV) break
        loop.push(nxt)
        curr = nxt
      }
      if (loop.length >= 3) loops3D.push(loop)
    }

    if (loops3D.length === 0) {
      for (const t of patch) {
        outIndices.push(indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2])
      }
      continue
    }

    // Orthonormal 2D basis (U, V) in plane with normal N
    const nVec = new THREE.Vector3(nx, ny, nz).normalize()
    const ref = Math.abs(nVec.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
    const uVec = new THREE.Vector3().crossVectors(ref, nVec).normalize()
    const vVec = new THREE.Vector3().crossVectors(nVec, uVec).normalize()
    const originIdx = loops3D[0][0]
    const origin = new THREE.Vector3(
      positions[originIdx * 3],
      positions[originIdx * 3 + 1],
      positions[originIdx * 3 + 2]
    )

    let uMin = Infinity, uMax = -Infinity, vMin = Infinity, vMax = -Infinity
    const loops2D: Array<Array<[number, number]>> = []
    const boundaryLookup = new Map<string, number>()

    for (const loop of loops3D) {
      const poly2D: Array<[number, number]> = []
      for (const vi of loop) {
        const px = positions[vi * 3] - origin.x
        const py = positions[vi * 3 + 1] - origin.y
        const pz = positions[vi * 3 + 2] - origin.z
        const u = px * uVec.x + py * uVec.y + pz * uVec.z
        const v = px * vVec.x + py * vVec.y + pz * vVec.z
        if (u < uMin) uMin = u
        if (u > uMax) uMax = u
        if (v < vMin) vMin = v
        if (v > vMax) vMax = v
        poly2D.push([u, v])
        boundaryLookup.set(`${Math.round(u * 1e4)}_${Math.round(v * 1e4)}`, vi)
      }
      loops2D.push(poly2D)
    }

    const iStart = Math.floor(uMin / L)
    const iEnd = Math.ceil(uMax / L)
    const jStart = Math.floor(vMin / L)
    const jEnd = Math.ceil(vMax / L)
    const marginSq = (0.18 * L) ** 2

    const interiorCells: Array<[number, number]> = []
    for (let i = iStart; i < iEnd; i++) {
      for (let j = jStart; j < jEnd; j++) {
        const u0 = i * L, u1 = (i + 1) * L
        const v0 = j * L, v1 = (j + 1) * L
        const corners: Array<[number, number]> = [
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1],
        ]
        let ok = true
        for (const [cu, cv] of corners) {
          if (!pointInPoly2D(cu, cv, loops2D) || distToSegmentsSq2D(cu, cv, loops2D) < marginSq) {
            ok = false
            break
          }
        }
        if (ok) interiorCells.push([i, j])
      }
    }

    if (interiorCells.length === 0) {
      for (const t of patch) {
        outIndices.push(indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2])
      }
      continue
    }

    let patchCs: CrossSectionInstance | null = null
    let gridCs: CrossSectionInstance | null = null
    let borderCs: CrossSectionInstance | null = null
    try {
      patchCs = new CrossSection(loops2D)
      const cellPolys: Array<Array<[number, number]>> = interiorCells.map(([i, j]) => [
        [i * L, j * L],
        [(i + 1) * L, j * L],
        [(i + 1) * L, (j + 1) * L],
        [i * L, (j + 1) * L],
      ])
      gridCs = new CrossSection(cellPolys)
      borderCs = patchCs.subtract(gridCs)
      const borderPolys = borderCs.toPolygons()
      const borderTris = triangulate(borderPolys) as Array<[number, number, number]>

      // Shared 2D -> 3D vertex cache for this patch
      const gridVertMap = new Map<string, number>()
      const getOrCreateVert = (u: number, v: number): number => {
        const key = `${Math.round(u * 1e4)}_${Math.round(v * 1e4)}`
        const orig = boundaryLookup.get(key)
        if (orig !== undefined) return orig
        let idx = gridVertMap.get(key)
        if (idx === undefined) {
          idx = addVertex(
            origin.x + u * uVec.x + v * vVec.x,
            origin.y + u * uVec.y + v * vVec.y,
            origin.z + u * uVec.z + v * vVec.z
          )
          gridVertMap.set(key, idx)
        }
        return idx
      }

      // 1. Emit regular grid squares (2 triangles each)
      for (const [i, j] of interiorCells) {
        const v00 = getOrCreateVert(i * L, j * L)
        const v10 = getOrCreateVert((i + 1) * L, j * L)
        const v11 = getOrCreateVert((i + 1) * L, (j + 1) * L)
        const v01 = getOrCreateVert(i * L, (j + 1) * L)
        outIndices.push(v00, v10, v11)
        outIndices.push(v00, v11, v01)
      }

      // 2. Emit border strip triangles
      const flatBorderVerts: Array<[number, number]> = []
      for (const poly of borderPolys) {
        for (const pt of poly) flatBorderVerts.push([pt[0], pt[1]])
      }
      for (const [ia, ib, ic] of borderTris) {
        const pa = flatBorderVerts[ia]
        const pb = flatBorderVerts[ib]
        const pc = flatBorderVerts[ic]
        if (!pa || !pb || !pc) continue
        outIndices.push(
          getOrCreateVert(pa[0], pa[1]),
          getOrCreateVert(pb[0], pb[1]),
          getOrCreateVert(pc[0], pc[1])
        )
      }
    } catch {
      for (const t of patch) {
        outIndices.push(indices[t * 3], indices[t * 3 + 1], indices[t * 3 + 2])
      }
    } finally {
      if (borderCs) borderCs.delete()
      if (gridCs) gridCs.delete()
      if (patchCs) patchCs.delete()
    }
  }

  return {
    positions: new Float32Array(outPositions),
    indices: new Uint32Array(outIndices),
  }
}

/**
 * Watertight surface retopology using manifold-3d:
 * regular square-grid triangulation on planar faces + preserved curved/sharp features.
 */
export function retopologyGeometry(
  baseGeometry: THREE.BufferGeometry,
  level: number
): THREE.BufferGeometry {
  const api = getManifoldApi()
  if (!api) return baseGeometry.clone()

  const { Manifold, Mesh } = api
  const clampedLevel = Math.max(1, Math.min(5, Math.round(level)))

  let clean = baseGeometry.index ? baseGeometry.toNonIndexed() : baseGeometry.clone()
  for (const key of Object.keys(clean.attributes)) {
    if (key !== "position") clean.deleteAttribute(key)
  }
  const preWeld = clean
  clean = mergeVertices(preWeld, 1e-5)
  preWeld.dispose()

  const posAttr = clean.getAttribute("position") as THREE.BufferAttribute | undefined
  const idxAttr = clean.getIndex()
  if (!posAttr || !idxAttr || idxAttr.count < 3) {
    clean.dispose()
    return baseGeometry.clone()
  }

  const mesh = new Mesh({
    numProp: 3,
    vertProperties: Float32Array.from(posAttr.array as ArrayLike<number>),
    triVerts: Uint32Array.from(idxAttr.array as ArrayLike<number>),
  })
  clean.dispose()

  let manifold: ManifoldInstance | null = null
  let original: ManifoldInstance | null = null
  let simplified: ManifoldInstance | null = null

  try {
    mesh.merge()
    manifold = new Manifold(mesh)
    if (manifold.status() !== "NoError" || manifold.isEmpty()) {
      return baseGeometry.clone()
    }

    const totalArea = manifold.surfaceArea()
    const bb = manifold.boundingBox()
    const sx = bb.max[0] - bb.min[0]
    const sy = bb.max[1] - bb.min[1]
    const sz = bb.max[2] - bb.min[2]
    const maxDim = Math.max(sx, sy, sz, 1e-3)
    const minDim = Math.max(Math.min(sx, sy, sz), 1e-3)

    const targetTris = RETOPO_TARGET_TRIS[clampedLevel - 1]
    let targetLen = Math.sqrt(totalArea / (0.5 * targetTris))
    const minSafeLen = Math.sqrt(totalArea / (0.5 * MAX_RETOPO_TRIS))
    targetLen = Math.max(minSafeLen, minDim * 0.02, Math.min(maxDim * 0.35, targetLen))

    original = manifold.asOriginal()
    simplified = original.refineToLength(targetLen)
    const outMesh = simplified.getMesh()
    const numProp = outMesh.numProp || 3
    const rawVerts = outMesh.vertProperties as Float32Array
    const rawTris = outMesh.triVerts as Uint32Array

    const vertCount = Math.floor(rawVerts.length / numProp)
    const positions = new Float32Array(vertCount * 3)
    for (let i = 0; i < vertCount; i++) {
      positions[i * 3] = rawVerts[i * numProp]
      positions[i * 3 + 1] = rawVerts[i * numProp + 1]
      positions[i * 3 + 2] = rawVerts[i * numProp + 2]
    }
    const indices = Uint32Array.from(rawTris)

    const gridded = applyRegularGridToPlanarPatches(positions, indices, targetLen, api)

    const indexed = new THREE.BufferGeometry()
    indexed.setAttribute("position", new THREE.BufferAttribute(gridded.positions, 3))
    indexed.setIndex(new THREE.BufferAttribute(gridded.indices, 1))

    const outGeo = toCreasedNormals(indexed, Math.PI / 6)
    indexed.dispose()
    outGeo.computeBoundingBox()
    outGeo.computeBoundingSphere()
    return outGeo
  } catch {
    return baseGeometry.clone()
  } finally {
    if (simplified) simplified.delete()
    if (original) original.delete()
    if (manifold) manifold.delete()
  }
}

export function retopologyObject(obj: SceneObject, level: number): SceneObject {
  if (obj.isAssembly) return obj
  const { sx, sy, sz } = obj.scale
  const ok = Math.abs(sx) > 1e-6 && Math.abs(sy) > 1e-6 && Math.abs(sz) > 1e-6
  const scaled = obj.geometry.clone()
  if (ok) scaled.scale(sx, sy, sz)

  const retopo = retopologyGeometry(scaled, level)
  scaled.dispose()
  if (ok) retopo.scale(1 / sx, 1 / sy, 1 / sz)
  retopo.computeBoundingBox()
  retopo.computeBoundingSphere()

  return {
    ...obj,
    geometry: retopo,
    partCount: 1,
    isAssembly: false,
    type: "mesh",
    groupChildren: undefined,
    groupOriginWorld: undefined,
    inflateBaseGeometry: undefined,
    inflateMm: undefined,
    deformBaseGeometry: undefined,
    deform: undefined,
    hollowBaseGeometry: undefined,
    hollowMm: undefined,
    hollowOpenTop: undefined,
    hollowOpenBottom: undefined,
    hollowOpenTopMm: undefined,
    hollowOpenBottomMm: undefined,
    bevelBaseGeometry: undefined,
    bevelModifiers: undefined,
    baseDim: baseDimCmFromGeometry(retopo),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}
