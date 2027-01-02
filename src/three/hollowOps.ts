import * as THREE from "three"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { SceneObject } from "../types/editor"
import {
  baseDimCmFromGeometry,
  clearedPrimitiveEdgeFields,
  evaluateCsgUnion,
  findConnectedComponents,
  getManifoldApi,
  hasCurvedDeform,
  signedVolumeAndCentroid,
} from "./geometryOps"
import { buildPlaneOffsetInset } from "./hollowInset"
import { buildSdfInnerCore } from "./hollowSdf"
import {
  checkMeshWatertight,
  tryFastWatertightRepair,
} from "./meshWatertight"
import type {
  CrossSectionInstance,
  ManifoldApi,
  ManifoldInstance,
} from "./manifoldTypes"

const HOLLOW_MIN_MM = 0.1
const HOLLOW_MAX_MM = 20
const HOLLOW_MIN_CAVITY_MM = 0.4
const DEFAULT_OPEN_OFFSET_MM = 1
const MAX_OPEN_OFFSET_MM = 20
const MIN_SLICE_INSET_MM = 0.2

function clampOpenOffsetMm(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_OPEN_OFFSET_MM
  return Math.round(Math.min(MAX_OPEN_OFFSET_MM, Math.max(0, value)) * 100) / 100
}

function geometrySignedVolume(geometry: THREE.BufferGeometry): number {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute | undefined
  if (!position) return 0
  return signedVolumeAndCentroid(position, geometry.getIndex()).volume
}

function worldRotationQuat(rot: { x: number; y: number; z: number }): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(rot.x),
      THREE.MathUtils.degToRad(rot.y),
      THREE.MathUtils.degToRad(rot.z),
      "ZYX"
    )
  )
}

function rotatedBounds(
  geometry: THREE.BufferGeometry,
  quat: THREE.Quaternion
): THREE.Box3 | null {
  const position = geometry.getAttribute("position")
  if (!position || position.count === 0) return null
  const box = new THREE.Box3()
  const v = new THREE.Vector3()
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).applyQuaternion(quat)
    box.expandByPoint(v)
  }
  return box.isEmpty() ? null : box
}

function bufferGeometryToManifold(
  api: ManifoldApi,
  source: THREE.BufferGeometry
): ManifoldInstance | null {
  const { Manifold, Mesh } = api
  let g = source.index ? source.toNonIndexed() : source.clone()
  for (const key of Object.keys(g.attributes)) {
    if (key !== "position") g.deleteAttribute(key)
  }
  const merged = mergeVertices(g, 1e-6)
  if (merged !== g) g.dispose()
  g = merged
  const p = g.getAttribute("position")
  const rawIx = g.index?.array
  if (!p || !rawIx) {
    g.dispose()
    return null
  }

  const triVerts: number[] = []
  const va = new THREE.Vector3()
  const vb = new THREE.Vector3()
  const vc = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  let volume = 0
  for (let i = 0; i + 2 < rawIx.length; i += 3) {
    const ia = Number(rawIx[i])
    const ib = Number(rawIx[i + 1])
    const ic = Number(rawIx[i + 2])
    if (ia === ib || ib === ic || ic === ia) continue
    va.fromBufferAttribute(p, ia)
    vb.fromBufferAttribute(p, ib)
    vc.fromBufferAttribute(p, ic)
    ab.subVectors(vb, va)
    ac.subVectors(vc, va)
    if (ab.cross(ac).lengthSq() < 1e-12) continue
    volume += va.dot(vb.cross(vc))
    triVerts.push(ia, ib, ic)
  }
  if (triVerts.length < 12) {
    g.dispose()
    return null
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
    vertProperties: Float32Array.from(p.array as ArrayLike<number>),
    triVerts: new Uint32Array(triVerts),
  })
  g.dispose()

  try {
    const result = new Manifold(mesh)
    if (result.status() === "NoError") return result
    result.delete()
  } catch {
    // Retry after Manifold vertex merge
  }
  try {
    mesh.merge()
    const merged = new Manifold(mesh)
    if (merged.status() === "NoError") return merged
    merged.delete()
  } catch {
    // Give up on non-manifold core
  }
  return null
}

function manifoldToBufferGeometry(manifold: ManifoldInstance): THREE.BufferGeometry | null {
  const mesh = manifold.getMesh()
  if (!mesh || !mesh.vertProperties?.length || !mesh.triVerts?.length) return null
  const indexed = new THREE.BufferGeometry()
  indexed.setAttribute(
    "position",
    new THREE.BufferAttribute(Float32Array.from(mesh.vertProperties), mesh.numProp)
  )
  indexed.setIndex(new THREE.BufferAttribute(Uint32Array.from(mesh.triVerts), 1))
  const nonIndexed = indexed.toNonIndexed()
  indexed.dispose()
  return nonIndexed
}

/**
 * Slices the inner hollow cavity at `offsetMm` inward from its top / bottom
 * pole (in world-Z orientation) and extrudes that 2D cross-section straight
 * up / down past the outer shell. Unlike a flat plane clip, this keeps the
 * outer walls and height of spheres, domes, boxes, and organic meshes intact.
 */
function buildCoreOpeningCutters(
  coreGeometry: THREE.BufferGeometry,
  outerGeometry: THREE.BufferGeometry,
  rot: { x: number; y: number; z: number },
  openTop: boolean,
  openBottom: boolean,
  openTopOffsetMm: number,
  openBottomOffsetMm: number
): THREE.BufferGeometry[] {
  if (!openTop && !openBottom) return []
  const api = getManifoldApi()
  if (!api?.Manifold || !api?.Mesh) return []

  const quat = worldRotationQuat(rot)
  const invQuat = quat.clone().invert()
  const coreRotated = coreGeometry.clone()
  coreRotated.applyQuaternion(quat)

  coreRotated.computeBoundingBox()
  const coreBox = coreRotated.boundingBox
  const outerBox = rotatedBounds(outerGeometry, quat)
  if (!coreBox || coreBox.isEmpty() || !outerBox) {
    coreRotated.dispose()
    return []
  }
  const coreSpanZ = coreBox.max.z - coreBox.min.z
  if (!(coreSpanZ > MIN_SLICE_INSET_MM * 2)) {
    coreRotated.dispose()
    return []
  }

  let coreManifold: ManifoldInstance | null = null
  const cutters: THREE.BufferGeometry[] = []
  try {
    coreManifold = bufferGeometryToManifold(api, coreRotated)
    if (!coreManifold) return []

    const pad = 2
    const minSliceZ = coreBox.min.z + MIN_SLICE_INSET_MM
    const maxSliceZ = coreBox.max.z - MIN_SLICE_INSET_MM

    const extrudeSlice = (sliceZ: number, zStart: number, zEnd: number) => {
      const height = zEnd - zStart
      if (!(height > 0.05)) return
      let cs: CrossSectionInstance | null = null
      let extruded: ManifoldInstance | null = null
      let translated: ManifoldInstance | null = null
      try {
        if (!coreManifold) return
        cs = coreManifold.slice(sliceZ)
        if (!cs || cs.isEmpty()) return
        extruded = cs.extrude(height)
        translated = extruded.translate([0, 0, zStart])
        const geom = manifoldToBufferGeometry(translated)
        if (geom) {
          geom.applyQuaternion(invQuat)
          cutters.push(geom)
        }
      } catch {
        // Skip this opening if slicing/extruding fails
      } finally {
        translated?.delete?.()
        extruded?.delete?.()
        cs?.delete?.()
      }
    }

    if (openTop) {
      const offset = Math.max(MIN_SLICE_INSET_MM, clampOpenOffsetMm(openTopOffsetMm))
      const sliceZ = THREE.MathUtils.clamp(coreBox.max.z - offset, minSliceZ, maxSliceZ)
      extrudeSlice(sliceZ, sliceZ, outerBox.max.z + pad)
    }

    if (openBottom) {
      const offset = Math.max(MIN_SLICE_INSET_MM, clampOpenOffsetMm(openBottomOffsetMm))
      const sliceZ = THREE.MathUtils.clamp(coreBox.min.z + offset, minSliceZ, maxSliceZ)
      extrudeSlice(sliceZ, outerBox.min.z - pad, sliceZ)
    }
  } finally {
    coreManifold?.delete?.()
    coreRotated.dispose()
  }

  return cutters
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
  const current = Math.round(Math.min(thickness, maxSafeWallThickness(outer)) * 100) / 100
  if (current < 0.05) return null
  const inset = buildPlaneOffsetInset(outer, -current)
  if (
    inset.flippedTriangles === 0 &&
    inset.collapsedTriangles === 0 &&
    insetFits(outer, inset.geometry)
  ) {
    return { geometry: inset.geometry, thickness: current }
  }
  inset.geometry.dispose()
  return null
}

const HOLLOW_FAST_PATH_MAX_TRIS = 2000
interface CachedHollowCore {
  key: string
  coreGeometry: THREE.BufferGeometry
  wallThicknessMm: number
}

// Single-entry cache keyed by geometry signature + scale + thickness so it hits
// on both the main thread and inside the Web Worker (where geometries are unpacked fresh).
let lastHollowCoreCache: CachedHollowCore | null = null

function getGeometryTriCount(geometry: THREE.BufferGeometry): number {
  const index = geometry.getIndex()
  if (index) return Math.floor(index.count / 3)
  const pos = geometry.getAttribute("position")
  return pos ? Math.floor(pos.count / 3) : 0
}

function buildGeometrySignature(geometry: THREE.BufferGeometry): string {
  const pos = geometry.getAttribute("position")
  const index = geometry.getIndex()
  const vertCount = pos ? pos.count : 0
  const idxCount = index ? index.count : 0
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  const b = bb
    ? `${bb.min.x.toFixed(3)},${bb.min.y.toFixed(3)},${bb.min.z.toFixed(3)}|${bb.max.x.toFixed(3)},${bb.max.y.toFixed(3)},${bb.max.z.toFixed(3)}`
    : "empty"
  let sample = ""
  if (pos && vertCount > 0) {
    const step = Math.max(1, Math.floor(vertCount / 8))
    for (let i = 0; i < vertCount; i += step) {
      sample += `${pos.getX(i).toFixed(2)},${pos.getY(i).toFixed(2)},${pos.getZ(i).toFixed(2)};`
    }
  }
  return `${vertCount}:${idxCount}:${b}:${sample}`
}

function getCachedHollowCore(key: string): CachedHollowCore | null {
  return lastHollowCoreCache && lastHollowCoreCache.key === key
    ? lastHollowCoreCache
    : null
}

function setCachedHollowCore(
  key: string,
  coreGeometry: THREE.BufferGeometry,
  wallThicknessMm: number
): void {
  if (lastHollowCoreCache && lastHollowCoreCache.coreGeometry !== coreGeometry) {
    lastHollowCoreCache.coreGeometry.dispose()
  }
  lastHollowCoreCache = { key, coreGeometry, wallThicknessMm }
}

function isManifoldValid(geometry: THREE.BufferGeometry): boolean {
  const api = getManifoldApi()
  if (!api?.Manifold || !api?.Mesh) return true
  const inst = bufferGeometryToManifold(api, geometry)
  if (!inst) return false
  inst.delete()
  return true
}

/**
 * Ensures a geometry is a closed, outward-oriented watertight 2-manifold solid.
 * Attempts fast geometry-preserving repair before giving up and returning null.
 */
function ensureWatertightGeometry(
  geometry: THREE.BufferGeometry
): { geometry: THREE.BufferGeometry; owned: boolean } | null {
  const report = checkMeshWatertight(geometry)
  if (report.isWatertight && !report.invertedVolume) {
    return { geometry, owned: false }
  }
  const repaired = tryFastWatertightRepair(geometry, {
    manifoldApi: getManifoldApi(),
  })
  if (repaired.report.isWatertight && !repaired.report.invertedVolume) {
    return {
      geometry: repaired.geometry,
      owned: repaired.geometry !== geometry,
    }
  }
  if (repaired.geometry !== geometry) {
    repaired.geometry.dispose()
  }
  return null
}

/**
 * Converts a Surface Nets SDF core to a Manifold once and collapses strictly
 * coplanar grid faces with a tiny tolerance (<= 0.005 mm, at most 2% of wall
 * thickness). This removes dense checkerboards on flat CAD walls while making
 * it impossible to push curved organic walls outward through the outer skin.
 */
function simplifySdfCoreCoplanar(
  sdfCoreRaw: THREE.BufferGeometry,
  wallThicknessMm: number,
  skipSimplify = false
): THREE.BufferGeometry | null {
  const api = getManifoldApi()
  if (!api?.Manifold || !api?.Mesh) {
    const ensured = ensureWatertightGeometry(sdfCoreRaw)
    if (!ensured) return null
    return ensured.owned ? ensured.geometry : sdfCoreRaw.clone()
  }

  let inst = bufferGeometryToManifold(api, sdfCoreRaw)
  if (!inst) {
    const ensured = ensureWatertightGeometry(sdfCoreRaw)
    if (!ensured) return null
    inst = bufferGeometryToManifold(api, ensured.geometry)
    if (ensured.owned) ensured.geometry.dispose()
    if (!inst) return null
  }

  if (skipSimplify) {
    try {
      return manifoldToBufferGeometry(inst)
    } finally {
      inst.delete()
    }
  }

  const coplanarTol = Math.min(0.005, Math.max(1e-4, wallThicknessMm * 0.02))
  let simplified: ManifoldInstance | null = null
  try {
    simplified = inst.simplify(coplanarTol)
    return manifoldToBufferGeometry(simplified)
  } catch {
    return manifoldToBufferGeometry(inst)
  } finally {
    simplified?.delete?.()
    inst.delete()
  }
}

function subtractCore(
  scaled: THREE.BufferGeometry,
  coreGeometry: THREE.BufferGeometry,
  rot: { x: number; y: number; z: number },
  openTop: boolean,
  openBottom: boolean,
  openTopOffsetMm: number,
  openBottomOffsetMm: number
): THREE.BufferGeometry | null {
  const openingCutters = buildCoreOpeningCutters(
    coreGeometry,
    scaled,
    rot,
    openTop,
    openBottom,
    openTopOffsetMm,
    openBottomOffsetMm
  )

  let hollowed: THREE.BufferGeometry
  try {
    hollowed = evaluateCsgUnion(
      [{ geometry: scaled }],
      [
        { geometry: coreGeometry },
        ...openingCutters.map((geometry) => ({ geometry })),
      ]
    )
  } catch {
    return null
  } finally {
    for (const g of openingCutters) g.dispose()
  }

  const outerVolume = Math.abs(geometrySignedVolume(scaled))
  const hollowVolume = Math.abs(geometrySignedVolume(hollowed))
  const removed = outerVolume - hollowVolume
  if (
    !(
      hollowVolume > outerVolume * 0.01 &&
      removed > Math.max(0.5, outerVolume * 1e-4)
    )
  ) {
    hollowed.dispose()
    return null
  }

  // Never silently return a broken / non-manifold hollowed mesh (e.g. from CSG fallback).
  const ensured = ensureWatertightGeometry(hollowed)
  if (!ensured) {
    hollowed.dispose()
    return null
  }
  if (ensured.owned) {
    hollowed.dispose()
    return ensured.geometry
  }
  return hollowed
}

function hollowScaledBase(
  obj: SceneObject,
  base: THREE.BufferGeometry,
  wallThicknessMm: number,
  openTop: boolean,
  openBottom: boolean,
  openTopOffsetMm: number,
  openBottomOffsetMm: number,
  allowFastCore = true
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
  let scaled = base.clone()
  if (hasScale && scalable) scaled.scale(sx, sy, sz)

  // Validate / repair the outer solid before hollowing so Manifold never silently
  // falls back to three-bvh-csg and emits a broken non-manifold shell.
  const ensuredOuter = ensureWatertightGeometry(scaled)
  if (!ensuredOuter) {
    scaled.dispose()
    throw new Error(
      "Mesh is not watertight and cannot be safely hollowed. Repair or remesh it first."
    )
  }
  if (ensuredOuter.owned) {
    scaled.dispose()
    scaled = ensuredOuter.geometry
  }

  const triCount = getGeometryTriCount(scaled)
  const tryFastCore =
    allowFastCore &&
    !hasCurvedDeform(obj.deform) &&
    (Boolean(obj.primitiveKind) ||
      (obj.bevelModifiers?.length ?? 0) > 0 ||
      triCount <= HOLLOW_FAST_PATH_MAX_TRIS)

  const cacheKey = `${buildGeometrySignature(base)}|${sx.toFixed(4)}|${sy.toFixed(4)}|${sz.toFixed(4)}|${requested.toFixed(2)}|${tryFastCore ? "f" : "s"}`
  const cached = getCachedHollowCore(cacheKey)

  let hollowed: THREE.BufferGeometry | null = null
  let finalThickness = requested

  if (cached) {
    hollowed = subtractCore(
      scaled,
      cached.coreGeometry,
      obj.rot,
      openTop,
      openBottom,
      openTopOffsetMm,
      openBottomOffsetMm
    )
    if (hollowed) {
      finalThickness = cached.wallThicknessMm
    }
  }

  // Fast path: coplanar-deduplicated plane-intersection inset (uniform wall
  // thickness at sharp corners, flat-to-curved seams, and fan-triangulated walls).
  // Falls back to SDF if any triangle flips/collapses or the core is non-manifold.
  if (!hollowed && tryFastCore) {
    const fastCore = buildInnerCore(scaled, requested)
    if (fastCore) {
      if (isManifoldValid(fastCore.geometry)) {
        hollowed = subtractCore(
          scaled,
          fastCore.geometry,
          obj.rot,
          openTop,
          openBottom,
          openTopOffsetMm,
          openBottomOffsetMm
        )
        if (hollowed) {
          finalThickness = fastCore.thickness
          setCachedHollowCore(cacheKey, fastCore.geometry, finalThickness)
        } else {
          fastCore.geometry.dispose()
        }
      } else {
        fastCore.geometry.dispose()
      }
    }
  }

  // Fallback: SDF + Surface Nets for wavy, irregular, or self-intersecting meshes.
  // Collapse strictly coplanar flat-wall quads (<= 0.005 mm) via Manifold.simplify()
  // without altering curved or thin organic walls.
  if (!hollowed) {
    const sdfThickness = Math.round(Math.min(requested, maxSafeWallThickness(scaled)) * 100) / 100
    if (sdfThickness >= 0.05) {
      const sdfCoreRaw = buildSdfInnerCore(scaled, sdfThickness)
      if (sdfCoreRaw) {
        const skipSimplify = triCount > HOLLOW_FAST_PATH_MAX_TRIS
        const sdfCore = simplifySdfCoreCoplanar(
          sdfCoreRaw,
          sdfThickness,
          skipSimplify
        )
        sdfCoreRaw.dispose()
        if (sdfCore) {
          hollowed = subtractCore(
            scaled,
            sdfCore,
            obj.rot,
            openTop,
            openBottom,
            openTopOffsetMm,
            openBottomOffsetMm
          )
          if (hollowed) {
            finalThickness = sdfThickness
            setCachedHollowCore(cacheKey, sdfCore, finalThickness)
          } else {
            sdfCore.dispose()
          }
        }
      }
    }
  }

  scaled.dispose()

  if (!hollowed) {
    throw new Error("Could not hollow this mesh. Try a thinner wall or remesh first.")
  }

  if (hasScale && scalable) {
    hollowed.scale(1 / sx, 1 / sy, 1 / sz)
    const postScale = ensureWatertightGeometry(hollowed)
    if (!postScale) {
      hollowed.dispose()
      throw new Error(
        "Could not create a watertight hollow shell for this mesh. Try a thinner wall or remesh first."
      )
    }
    if (postScale.owned) {
      hollowed.dispose()
      hollowed = postScale.geometry
    }
  }
  hollowed.computeVertexNormals()
  hollowed.computeBoundingBox()
  hollowed.computeBoundingSphere()
  return { geometry: hollowed, wallThicknessMm: finalThickness }
}

export function applyHollowModifier(
  obj: SceneObject,
  wallThicknessMm: number,
  openTop: boolean,
  openBottom: boolean,
  openTopMm = DEFAULT_OPEN_OFFSET_MM,
  openBottomMm = DEFAULT_OPEN_OFFSET_MM,
  options?: { allowFastCore?: boolean }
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
    return {
      wallThicknessMm: 0,
      object: {
        ...obj,
        geometry: base,
        hollowBaseGeometry: undefined,
        hollowMm: undefined,
        hollowOpenTop: undefined,
        hollowOpenBottom: undefined,
        hollowOpenTopMm: undefined,
        hollowOpenBottomMm: undefined,
        partCount: Math.max(1, findConnectedComponents(base).length),
      },
    }
  }
  const topOffset = clampOpenOffsetMm(openTopMm)
  const bottomOffset = clampOpenOffsetMm(openBottomMm)
  try {
    const hollowed = hollowScaledBase(
      obj,
      base,
      rounded,
      openTop,
      openBottom,
      topOffset,
      bottomOffset,
      options?.allowFastCore ?? true
    )
    return {
      wallThicknessMm: hollowed.wallThicknessMm,
      object: {
        ...obj,
        geometry: hollowed.geometry,
        hollowBaseGeometry: base,
        hollowMm: hollowed.wallThicknessMm,
        hollowOpenTop: openTop,
        hollowOpenBottom: openBottom,
        hollowOpenTopMm: openTop ? topOffset : undefined,
        hollowOpenBottomMm: openBottom ? bottomOffset : undefined,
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
    hollowOpenTopMm: undefined,
    hollowOpenBottomMm: undefined,
    baseDim: baseDimCmFromGeometry(obj.geometry),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}
