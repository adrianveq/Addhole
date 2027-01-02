import * as THREE from "three"
import type { LineCutPoint, LineCutState, SceneObject, Vec3 } from "../types/editor"
import type { LocalCutPiece } from "./cutPlaneOps"
import {
  signedMeshVolume,
  toLocalCutPieces,
  toSingleLocalCutPiece,
} from "./organicCutOps"
import {
  applyCutConnectorToPieces,
  buildLineCutConnectorGeometries,
  disposeCutConnectorGeometries,
} from "./cutConnectors"
import {
  canonicalizeCutNormal,
  classifyCutPiecesByNormal,
} from "./cutClassification"
import { sampleOpenMixedCurve } from "./curveSampling"

function toVec3(v: Vec3): THREE.Vector3 {
  return new THREE.Vector3(v.x, v.y, v.z)
}

function fromVec3(v: THREE.Vector3): Vec3 {
  return { x: v.x, y: v.y, z: v.z }
}

/**
 * Intersects a screen-space ray (NDC) with a world-space plane perpendicular to `viewDir`
 * at distance `depth` along `viewDir` from `planeRef`.
 */
function intersectScreenPointWithViewPlane(
  ndcX: number,
  ndcY: number,
  camera: THREE.Camera,
  planeRef: THREE.Vector3,
  viewDir: THREE.Vector3,
  depth: number
): THREE.Vector3 {
  const planePoint = planeRef.clone().addScaledVector(viewDir, depth)
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(viewDir, planePoint)
  const raycaster = new THREE.Raycaster()
  raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera)
  const out = new THREE.Vector3()
  if (raycaster.ray.intersectPlane(plane, out)) {
    return out
  }
  return raycaster.ray.origin.clone().addScaledVector(raycaster.ray.direction, Math.max(1, depth))
}

/**
 * Computes the front and back 3D endpoints (in the target mesh's local space, mm)
 * for a line drawn across the screen from `clientA` to `clientB`.
 * Bounded strictly to the target mesh's depth range along the camera view vector.
 */
export function computeCameraBladeEndpoints(
  clientA: { x: number; y: number },
  clientB: { x: number; y: number },
  rect: DOMRect,
  camera: THREE.Camera,
  mesh: THREE.Mesh
): { frontA: Vec3; frontB: Vec3; backA: Vec3; backB: Vec3 } | null {
  if (rect.width < 1 || rect.height < 1 || !mesh.geometry) return null
  if (Math.hypot(clientB.x - clientA.x, clientB.y - clientA.y) < 3) return null

  mesh.updateMatrixWorld(true)
  mesh.geometry.computeBoundingBox()
  const bb = mesh.geometry.boundingBox
  if (!bb || bb.isEmpty()) return null

  const viewDir = new THREE.Vector3()
  camera.getWorldDirection(viewDir).normalize()
  const camPos = new THREE.Vector3()
  camera.getWorldPosition(camPos)

  let minDepth = Infinity
  let maxDepth = -Infinity
  let minT = Infinity
  let maxT = -Infinity

  // Sample rays along segment A→B to hug the exact width AND depth of the
  // intersected limb/part instead of spanning empty space or the whole bbox.
  const wasVis = mesh.visible
  const origMat = mesh.material as THREE.Material | THREE.Material[]
  const mats = Array.isArray(origMat) ? origMat : [origMat]
  const prevSides = mats.map((m) => m.side)
  mesh.visible = true
  for (const m of mats) m.side = THREE.DoubleSide
  const rc = new THREE.Raycaster()
  const samples = 49
  const step = 1 / (samples - 1)
  const tmpPt = new THREE.Vector3()
  let hitCount = 0
  for (let i = 0; i < samples; i++) {
    const t = i * step
    const sx = clientA.x + (clientB.x - clientA.x) * t
    const sy = clientA.y + (clientB.y - clientA.y) * t
    const ndcX = ((sx - rect.left) / rect.width) * 2 - 1
    const ndcY = -((sy - rect.top) / rect.height) * 2 + 1
    rc.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera)
    const hits = rc.intersectObject(mesh, false)
    if (hits.length > 0) {
      if (t < minT) minT = t
      if (t > maxT) maxT = t
      for (let h = 0; h < hits.length; h++) {
        tmpPt.copy(hits[h].point).sub(camPos)
        const d = tmpPt.dot(viewDir)
        if (d < minDepth) minDepth = d
        if (d > maxDepth) maxDepth = d
        hitCount++
      }
    }
  }
  for (let i = 0; i < mats.length; i++) mats[i].side = prevSides[i]
  mesh.visible = wasVis

  // When no ray along A→B hit the mesh (e.g. drawing a line to separate a loose part),
  // fall back to the mesh bounding box depth range and keep the full drawn segment.
  if (hitCount === 0 || !Number.isFinite(minDepth) || !Number.isFinite(maxDepth)) {
    minT = 0
    maxT = 1
    minDepth = Infinity
    maxDepth = -Infinity
    const corners = [
      new THREE.Vector3(bb.min.x, bb.min.y, bb.min.z),
      new THREE.Vector3(bb.max.x, bb.min.y, bb.min.z),
      new THREE.Vector3(bb.min.x, bb.max.y, bb.min.z),
      new THREE.Vector3(bb.max.x, bb.max.y, bb.min.z),
      new THREE.Vector3(bb.min.x, bb.min.y, bb.max.z),
      new THREE.Vector3(bb.max.x, bb.min.y, bb.max.z),
      new THREE.Vector3(bb.min.x, bb.max.y, bb.max.z),
      new THREE.Vector3(bb.max.x, bb.max.y, bb.max.z),
    ]
    for (const c of corners) {
      c.applyMatrix4(mesh.matrixWorld).sub(camPos)
      const d = c.dot(viewDir)
      if (d < minDepth) minDepth = d
      if (d > maxDepth) maxDepth = d
    }
    if (!Number.isFinite(minDepth) || !Number.isFinite(maxDepth)) return null
  }

  // Trim endpoints tightly to the actual geometry crossed along A→B
  // (actual visual margin is applied dynamically from state.marginMm).
  // When A or B lies outside the silhouette (minT > 0 / maxT < 1), pad by one
  // sample step so the blade never stops slightly inside the curved boundary.
  const paddedMinT = minT > 0 ? Math.max(0, minT - step) : 0
  const paddedMaxT = maxT < 1 ? Math.min(1, maxT + step) : 1
  const trimA = {
    x: clientA.x + (clientB.x - clientA.x) * paddedMinT,
    y: clientA.y + (clientB.y - clientA.y) * paddedMinT,
  }
  const trimB = {
    x: clientA.x + (clientB.x - clientA.x) * paddedMaxT,
    y: clientA.y + (clientB.y - clientA.y) * paddedMaxT,
  }

  const nearFloor = camera instanceof THREE.PerspectiveCamera ? Math.max(0.5, camera.near + 0.5) : -Infinity
  const dFront = Math.max(nearFloor, minDepth)
  const dBack = Math.max(dFront + 0.5, maxDepth)

  const ax = ((trimA.x - rect.left) / rect.width) * 2 - 1
  const ay = -((trimA.y - rect.top) / rect.height) * 2 + 1
  const bx = ((trimB.x - rect.left) / rect.width) * 2 - 1
  const by = -((trimB.y - rect.top) / rect.height) * 2 + 1

  const wFrontA = intersectScreenPointWithViewPlane(ax, ay, camera, camPos, viewDir, dFront)
  const wFrontB = intersectScreenPointWithViewPlane(bx, by, camera, camPos, viewDir, dFront)
  const wBackA = intersectScreenPointWithViewPlane(ax, ay, camera, camPos, viewDir, dBack)
  const wBackB = intersectScreenPointWithViewPlane(bx, by, camera, camPos, viewDir, dBack)

  const invWorld = mesh.matrixWorld.clone().invert()
  return {
    frontA: fromVec3(wFrontA.applyMatrix4(invWorld)),
    frontB: fromVec3(wFrontB.applyMatrix4(invWorld)),
    backA: fromVec3(wBackA.applyMatrix4(invWorld)),
    backB: fromVec3(wBackB.applyMatrix4(invWorld)),
  }
}

/**
 * Re-fits the front/back depth span of every control pair along the blade's
 * depth direction so bending a line onto a thicker part of a tapered/curved mesh
 * (e.g. pulling the midpoint down on a cone) always cuts completely through the
 * local cross-section.
 */
export function refitLineBladeDepth(
  state: LineCutState,
  mesh: THREE.Mesh
): LineCutState {
  const pairs = getLineControlPairs(state)
  if (pairs.length < 2 || !mesh.geometry) return state

  mesh.geometry.computeBoundingBox()
  const bb = mesh.geometry.boundingBox
  if (!bb || bb.isEmpty()) return state

  const f0 = toVec3(pairs[0].front)
  const b0 = toVec3(pairs[0].back)
  const depthDir = b0.clone().sub(f0)
  if (depthDir.lengthSq() < 1e-6) return state
  depthDir.normalize()

  const curMidPts = pairs.map((p) =>
    toVec3(p.front).add(toVec3(p.back)).multiplyScalar(0.5)
  )
  let curMinD = Infinity
  let curMaxD = -Infinity
  for (const p of pairs) {
    const df = toVec3(p.front).sub(f0).dot(depthDir)
    const db = toVec3(p.back).sub(f0).dot(depthDir)
    if (df < curMinD) curMinD = df
    if (db < curMinD) curMinD = db
    if (df > curMaxD) curMaxD = df
    if (db > curMaxD) curMaxD = db
  }

  const samples = sampleOpenMixedCurve(
    curMidPts,
    pairs.map((p) => Boolean(p.sharp)),
    Math.min(48, Math.max(16, (curMidPts.length - 1) * 12))
  )

  // Compute generous ray start/end distance in local space
  const bbSize = new THREE.Vector3()
  bb.getSize(bbSize)
  const diag = Math.max(10, bbSize.length())

  const wasVis = mesh.visible
  const origMat = mesh.material as THREE.Material | THREE.Material[]
  const mats = Array.isArray(origMat) ? origMat : [origMat]
  const prevSides = mats.map((m) => m.side)
  mesh.visible = true
  for (const m of mats) m.side = THREE.DoubleSide
  mesh.updateMatrixWorld(true)

  const invWorld = mesh.matrixWorld.clone().invert()
  const rc = new THREE.Raycaster()
  const rayOriginWorld = new THREE.Vector3()
  const rayDirWorld = depthDir.clone().transformDirection(mesh.matrixWorld).normalize()
  const tmpLocal = new THREE.Vector3()
  const hitIntervals: Array<{ lo: number; hi: number }> = []

  for (let i = 0; i < samples.length; i++) {
    const startLocal = samples[i].clone().addScaledVector(depthDir, -diag)
    rayOriginWorld.copy(startLocal).applyMatrix4(mesh.matrixWorld)
    rc.set(rayOriginWorld, rayDirWorld)
    const hits = rc.intersectObject(mesh, false)
    if (hits.length === 0) continue
    const depths: number[] = []
    for (let h = 0; h < hits.length; h++) {
      tmpLocal.copy(hits[h].point).applyMatrix4(invWorld).sub(f0)
      depths.push(tmpLocal.dot(depthDir))
    }
    depths.sort((a, b) => a - b)
    // Group consecutive hits into solid intervals (even/odd pairs) and keep
    // each solid interval separately so hollow gaps are not bridged.
    for (let k = 0; k + 1 < depths.length; k += 2) {
      hitIntervals.push({ lo: depths[k], hi: depths[k + 1] })
    }
    if (depths.length % 2 === 1 && depths.length >= 3) {
      const last = depths[depths.length - 1]
      hitIntervals.push({ lo: depths[depths.length - 2], hi: last })
    }
  }

  for (let i = 0; i < mats.length; i++) mats[i].side = prevSides[i]
  mesh.visible = wasVis

  if (hitIntervals.length === 0) return state

  let newMinD = curMinD
  let newMaxD = curMaxD
  for (const iv of hitIntervals) {
    if (iv.hi >= curMinD - 1 && iv.lo <= curMaxD + 1) {
      if (iv.lo < newMinD) newMinD = iv.lo
      if (iv.hi > newMaxD) newMaxD = iv.hi
    }
  }
  if (newMaxD - newMinD < 0.5) return state

  const nextPairs: LineCutPoint[] = pairs.map((p) => {
    const pf = toVec3(p.front)
    const pb = toVec3(p.back)
    const mid = pf.clone().add(pb).multiplyScalar(0.5)
    const midD = mid.clone().sub(f0).dot(depthDir)
    const base = mid.clone().addScaledVector(depthDir, -midD)
    return {
      ...p,
      front: fromVec3(base.clone().addScaledVector(depthDir, newMinD)),
      back: fromVec3(base.clone().addScaledVector(depthDir, newMaxD)),
    }
  })
  const first = nextPairs[0]
  const last = nextPairs[nextPairs.length - 1]
  return {
    ...state,
    frontA: first.front,
    backA: first.back,
    frontB: last.front,
    backB: last.back,
    points: nextPairs,
  }
}

export function hasLineBlade(state: LineCutState): boolean {
  if (state.points && state.points.length >= 2) return true
  return Boolean(state.frontA && state.frontB && state.backA && state.backB)
}

/**
 * Returns the ordered control pairs (front/back) along the cut line.
 * Falls back to [A, B] when `state.points` is absent.
 */
export function getLineControlPairs(state: LineCutState): LineCutPoint[] {
  if (state.points && state.points.length >= 2) return state.points
  if (state.frontA && state.frontB && state.backA && state.backB) {
    return [
      { front: state.frontA, back: state.backA },
      { front: state.frontB, back: state.backB },
    ]
  }
  return []
}

export function sampleLineBladeStrip(
  state: LineCutState,
  worldScale = 1
): {
  fronts: THREE.Vector3[]
  backs: THREE.Vector3[]
  normals: THREE.Vector3[]
  planeNormal: THREE.Vector3
} | null {
  const rawPairs = getLineControlPairs(state)
  if (rawPairs.length < 2) return null

  let fronts: THREE.Vector3[]
  let backs: THREE.Vector3[]
  if (rawPairs.length >= 3) {
    const sharpFlags = rawPairs.map((p) => Boolean(p.sharp))
    const segs = Math.min(96, Math.max(12, (rawPairs.length - 1) * 12))
    fronts = sampleOpenMixedCurve(rawPairs.map((p) => toVec3(p.front)), sharpFlags, segs)
    backs = sampleOpenMixedCurve(rawPairs.map((p) => toVec3(p.back)), sharpFlags, segs)
  } else {
    fronts = [toVec3(rawPairs[0].front), toVec3(rawPairs[1].front)]
    backs = [toVec3(rawPairs[0].back), toVec3(rawPairs[1].back)]
  }

  const n = fronts.length
  const firstDir = fronts[1].clone().sub(fronts[0])
  const lastDir = fronts[n - 1].clone().sub(fronts[n - 2])
  const depth0 = backs[0].clone().sub(fronts[0])
  if (firstDir.lengthSq() < 1e-6 || depth0.lengthSq() < 1e-6) return null

  const planeNormal = new THREE.Vector3().crossVectors(
    fronts[n - 1].clone().sub(fronts[0]),
    depth0
  )
  if (planeNormal.lengthSq() < 1e-8) {
    planeNormal.crossVectors(firstDir, depth0)
  }
  if (planeNormal.lengthSq() < 1e-8) return null
  planeNormal.normalize()

  const margin = Math.max(0, state.marginMm) / Math.max(1e-4, worldScale)
  if (margin > 1e-5) {
    if (firstDir.lengthSq() > 1e-8) {
      firstDir.normalize()
      fronts[0].addScaledVector(firstDir, -margin)
    }
    const firstBDir = backs[1].clone().sub(backs[0])
    if (firstBDir.lengthSq() > 1e-8) {
      firstBDir.normalize()
      backs[0].addScaledVector(firstBDir, -margin)
    }
    if (lastDir.lengthSq() > 1e-8) {
      lastDir.normalize()
      fronts[n - 1].addScaledVector(lastDir, margin)
    }
    const lastBDir = backs[n - 1].clone().sub(backs[n - 2])
    if (lastBDir.lengthSq() > 1e-8) {
      lastBDir.normalize()
      backs[n - 1].addScaledVector(lastBDir, margin)
    }
    for (let i = 0; i < n; i++) {
      const dd = backs[i].clone().sub(fronts[i])
      if (dd.lengthSq() > 1e-8) {
        dd.normalize()
        fronts[i].addScaledVector(dd, -margin)
        backs[i].addScaledVector(dd, margin)
      }
    }
  }

  const normals: THREE.Vector3[] = []
  for (let i = 0; i < n; i++) {
    const prev = fronts[Math.max(0, i - 1)]
    const next = fronts[Math.min(n - 1, i + 1)]
    const tangent = next.clone().sub(prev)
    const depth = backs[i].clone().sub(fronts[i])
    const nm = new THREE.Vector3().crossVectors(tangent, depth)
    if (nm.lengthSq() < 1e-8) {
      nm.copy(normals[i - 1] ?? planeNormal)
    } else {
      nm.normalize()
    }
    normals.push(nm)
  }

  return { fronts, backs, normals, planeNormal }
}

/**
 * Builds the preview blade ribbon quad strip (in local object space, mm).
 * For a straight 2-point line this is 2 triangles; for 3+ points it is a smooth curved ribbon.
 */
export function buildLinePreviewQuadGeometry(
  state: LineCutState,
  worldScale = 1
): THREE.BufferGeometry | null {
  const strip = sampleLineBladeStrip(state, worldScale)
  if (!strip) return null
  const n = strip.fronts.length
  const positions = new Float32Array(n * 2 * 3)
  for (let i = 0; i < n; i++) {
    const f = strip.fronts[i]
    const b = strip.backs[i]
    const fi = i * 2 * 3
    positions[fi] = f.x
    positions[fi + 1] = f.y
    positions[fi + 2] = f.z
    const bi = (i * 2 + 1) * 3
    positions[bi] = b.x
    positions[bi + 1] = b.y
    positions[bi + 2] = b.z
  }
  const indices: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const f0 = i * 2
    const b0 = f0 + 1
    const f1 = (i + 1) * 2
    const b1 = f1 + 1
    indices.push(f0, f1, b1, f0, b1, b0)
  }
  const geom = new THREE.BufferGeometry()
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geom.setIndex(indices)
  geom.userData.stripCount = n
  geom.computeVertexNormals()
  return geom
}

/**
 * Builds a watertight extruded cutting blade ribbon (in local space, mm)
 * with guaranteed positive signed volume for Manifold CSG.
 * For 2 points this is an exact 8-vertex, 12-triangle wedge.
 */
export function buildLineCutterGeometry(
  state: LineCutState,
  worldScale = 1
): THREE.BufferGeometry | null {
  const strip = sampleLineBladeStrip(state, worldScale)
  if (!strip) return null
  const n = strip.fronts.length
  const hk = Math.max(0.01, (state.kerfMm || 0.04) * 0.5)

  // Vertex layout:
  // +normal front/back: fPlus = i, bPlus = n + i
  // -normal front/back: fMinus = 2*n + i, bMinus = 3*n + i
  const positions = new Float32Array(n * 4 * 3)
  const tmp = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    const nm = strip.normals[i]
    const f = strip.fronts[i]
    const b = strip.backs[i]

    tmp.copy(f).addScaledVector(nm, hk)
    positions[i * 3] = tmp.x
    positions[i * 3 + 1] = tmp.y
    positions[i * 3 + 2] = tmp.z

    tmp.copy(b).addScaledVector(nm, hk)
    positions[(n + i) * 3] = tmp.x
    positions[(n + i) * 3 + 1] = tmp.y
    positions[(n + i) * 3 + 2] = tmp.z

    tmp.copy(f).addScaledVector(nm, -hk)
    positions[(2 * n + i) * 3] = tmp.x
    positions[(2 * n + i) * 3 + 1] = tmp.y
    positions[(2 * n + i) * 3 + 2] = tmp.z

    tmp.copy(b).addScaledVector(nm, -hk)
    positions[(3 * n + i) * 3] = tmp.x
    positions[(3 * n + i) * 3 + 1] = tmp.y
    positions[(3 * n + i) * 3 + 2] = tmp.z
  }

  const indices: number[] = []
  for (let i = 0; i < n - 1; i++) {
    const fp0 = i
    const fp1 = i + 1
    const bp0 = n + i
    const bp1 = n + i + 1
    const fm0 = 2 * n + i
    const fm1 = 2 * n + i + 1
    const bm0 = 3 * n + i
    const bm1 = 3 * n + i + 1

    // +normal face
    indices.push(fp0, fp1, bp1, fp0, bp1, bp0)
    // -normal face
    indices.push(fm0, bm1, fm1, fm0, bm0, bm1)
    // front edge
    indices.push(fp0, fm0, fm1, fp0, fm1, fp1)
    // back edge
    indices.push(bp1, bm1, bm0, bp1, bm0, bp0)
  }

  // start cap (i = 0)
  indices.push(n, 3 * n, 2 * n, n, 2 * n, 0)
  // end cap (i = n - 1)
  const e = n - 1
  indices.push(e, 2 * n + e, 3 * n + e, e, 3 * n + e, n + e)

  const geom = new THREE.BufferGeometry()
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geom.setIndex(indices)

  if (signedMeshVolume(geom) < 0) {
    const arr = geom.index!.array as Uint16Array | Uint32Array
    for (let i = 0; i < arr.length; i += 3) {
      const tmpIdx = arr[i + 1]
      arr[i + 1] = arr[i + 2]
      arr[i + 2] = tmpIdx
    }
  }

  geom.computeVertexNormals()
  geom.computeBoundingBox()
  geom.computeBoundingSphere()
  return geom
}

export function getLineBladePlane(
  state: LineCutState
): { origin: THREE.Vector3; normal: THREE.Vector3 } | null {
  const strip = sampleLineBladeStrip(state)
  if (!strip) return null
  const normal = canonicalizeCutNormal(strip.planeNormal)
  // Average all sampled points so bending the line moves the reference origin
  // with the curve (prevents both halves falling on the same side of the chord).
  const origin = new THREE.Vector3()
  const n = strip.fronts.length
  for (let i = 0; i < n; i++) {
    origin.add(strip.fronts[i]).add(strip.backs[i])
  }
  origin.divideScalar(n * 2)
  return { origin, normal }
}

/**
 * Classifies every separated part against the line blade plane so that cutting
 * multiple limbs in a single swipe (e.g. both legs) treats ALL pieces on the
 * same side consistently, and bent cuts never flip colors via bbox fallback.
 */
export function classifyLineCutPieces(
  parts: THREE.BufferGeometry[],
  state: LineCutState,
  offsets?: THREE.Vector3[]
): boolean[] {
  const count = parts.length
  if (count === 0) return []
  const invert = Boolean(state.invertDeleteSide)
  const plane = getLineBladePlane(state)
  if (!plane) {
    return parts.map((_, i) => (invert ? i === 0 : i === count - 1))
  }
  return classifyCutPiecesByNormal(
    parts,
    plane.origin,
    plane.normal,
    invert,
    offsets
  ).discardMask
}

/**
 * Async worker-backed camera-bounded line split for a SceneObject.
 * When `state.kerfMm <= 0` and `intersectFn` is provided, performs an exact
 * 0.000 mm gapless split using `(solid \ H, solid ∩ H)` so Unify restores the
 * original seamless solid. Falls back to the kerf wedge when `kerfMm > 0` or
 * when a single cut does not separate the object in `"both"` mode.
 */
export async function splitObjectByLineAsync(
  obj: SceneObject,
  state: LineCutState,
  subtractFn: (
    solid: THREE.BufferGeometry,
    hole: THREE.BufferGeometry
  ) => Promise<THREE.BufferGeometry>,
  mode: "both" | "deleteSmallest" | "deleteLargest" = "both",
  intersectFn?: (
    solid: THREE.BufferGeometry,
    mask: THREE.BufferGeometry
  ) => Promise<THREE.BufferGeometry>,
  worldScale = 1,
  unionFn?: (
    solidA: THREE.BufferGeometry,
    solidB: THREE.BufferGeometry
  ) => Promise<THREE.BufferGeometry>,
  objWorldMatrix?: THREE.Matrix4
): Promise<{ pieces: LocalCutPiece[] } | { status: "not_split" | "invalid" }> {
  if (obj.isAssembly || !obj.geometry || !hasLineBlade(state)) {
    return { status: "invalid" }
  }

  // Always use the local bounded blade wedge (never extrude a half-box through the
  // whole object bbox, which would accidentally cut the opposite side of rings/arches).
  // `intersectFn` is reserved for clipping key connectors to the original solid.

  const blade = buildLineCutterGeometry(state, worldScale)
  if (!blade) return { status: "invalid" }

  const beforeParts = Math.max(1, obj.partCount || 1)
  let subtracted: THREE.BufferGeometry
  try {
    subtracted = await subtractFn(obj.geometry, blade)
  } finally {
    blade.dispose()
  }

  let allRes = toLocalCutPieces(subtracted, beforeParts, "both")
  if ("status" in allRes && beforeParts > 1 && mode === "both") {
    allRes = toLocalCutPieces(subtracted, 1, "both")
  }
  if ("status" in allRes) {
    if (mode !== "both") {
      subtracted.dispose()
      return allRes
    }
    const single = toSingleLocalCutPiece(subtracted)
    subtracted.dispose()
    return single
  }
  subtracted.dispose()
  if (mode === "both" || allRes.pieces.length < 2) {
    // Classify before appending any dowel so count===2 midpoint split is preserved.
    const preClass =
      allRes.pieces.length >= 2
        ? classifyCutPiecesByNormal(
            allRes.pieces.map((p) => p.geometry),
            getLineBladePlane(state)?.origin ?? new THREE.Vector3(),
            getLineBladePlane(state)?.normal ?? new THREE.Vector3(0, 0, 1),
            Boolean(state.invertDeleteSide),
            allRes.pieces.map((p) => p.localOffsetMm)
          )
        : null
    if (state.connector && state.connector.type !== "none" && unionFn && allRes.pieces.length >= 2) {
      const conn = buildLineCutConnectorGeometries(state, state.connector, objWorldMatrix)
      if (conn) {
        try {
          await applyCutConnectorToPieces(
            allRes.pieces,
            conn,
            subtractFn,
            unionFn,
            preClass?.isPositive,
            obj.geometry,
            intersectFn
          )
        } catch (err) {
          for (const p of allRes.pieces) p.geometry.dispose()
          throw err
        } finally {
          disposeCutConnectorGeometries(conn)
        }
      }
    }
    // Keep blue (non-discarded) pieces first so selection after cut matches Plane cut
    if (allRes.pieces.length >= 2 && preClass) {
      const blue: LocalCutPiece[] = []
      const gray: LocalCutPiece[] = []
      for (let i = 0; i < allRes.pieces.length; i++) {
        const isDowel = allRes.pieces[i].suffix === " Dowel"
        const isGray = isDowel || (preClass.discardMask[i] ?? false)
        if (isGray) gray.push(allRes.pieces[i])
        else blue.push(allRes.pieces[i])
      }
      if (blue.length > 0) return { pieces: [...blue, ...gray] }
    }
    return allRes
  }

  const discardMask = classifyLineCutPieces(
    allRes.pieces.map((p) => p.geometry),
    state,
    allRes.pieces.map((p) => p.localOffsetMm)
  )
  const kept: LocalCutPiece[] = []
  for (let i = 0; i < allRes.pieces.length; i++) {
    if (discardMask[i]) {
      allRes.pieces[i].geometry.dispose()
    } else {
      kept.push(allRes.pieces[i])
    }
  }
  if (kept.length === 0) {
    return { status: "not_split" }
  }
  if (state.connector && state.connector.type !== "none" && unionFn) {
    const conn = buildLineCutConnectorGeometries(state, state.connector, objWorldMatrix)
    if (conn) {
      try {
        await applyCutConnectorToPieces(
          kept,
          conn,
          subtractFn,
          unionFn,
          kept.map(() => Boolean(state.invertDeleteSide)),
          obj.geometry,
          intersectFn
        )
      } catch (err) {
        for (const p of kept) p.geometry.dispose()
        throw err
      } finally {
        disposeCutConnectorGeometries(conn)
      }
    }
  }
  return { pieces: kept }
}
