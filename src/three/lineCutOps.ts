import * as THREE from "three"
import type { LineCutState, SceneObject, Vec3 } from "../types/editor"
import type { LocalCutPiece } from "./cutPlaneOps"
import {
  signedMeshVolume,
  toLocalCutPieces,
  toSingleLocalCutPiece,
} from "./organicCutOps"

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

  // Do not create a cut plane when no ray along A→B hit the mesh
  if (hitCount === 0 || !Number.isFinite(minDepth) || !Number.isFinite(maxDepth)) {
    return null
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

export function hasLineBlade(state: LineCutState): boolean {
  return Boolean(state.frontA && state.frontB && state.backA && state.backB)
}

function getExtendedCorners(
  state: LineCutState,
  worldScale = 1
): {
  fA: THREE.Vector3
  fB: THREE.Vector3
  bA: THREE.Vector3
  bB: THREE.Vector3
  normal: THREE.Vector3
} | null {
  if (!state.frontA || !state.frontB || !state.backA || !state.backB) return null
  const fA = toVec3(state.frontA)
  const fB = toVec3(state.frontB)
  const bA = toVec3(state.backA)
  const bB = toVec3(state.backB)

  const dirF = fB.clone().sub(fA)
  const dirB = bB.clone().sub(bA)
  const depthVec = bA.clone().sub(fA)
  if (dirF.lengthSq() < 1e-6 || depthVec.lengthSq() < 1e-6) return null

  const normal = new THREE.Vector3().crossVectors(dirF, depthVec)
  if (normal.lengthSq() < 1e-8) return null
  normal.normalize()

  const margin = Math.max(0, state.marginMm) / Math.max(1e-4, worldScale)
  if (margin > 1e-5) {
    dirF.normalize()
    dirB.normalize()
    fA.addScaledVector(dirF, -margin)
    fB.addScaledVector(dirF, margin)
    bA.addScaledVector(dirB, -margin)
    bB.addScaledVector(dirB, margin)
    // Also expand front/back depth by margin so the blade cleanly clears the surface
    const depthDirA = bA.clone().sub(fA).normalize()
    const depthDirB = bB.clone().sub(fB).normalize()
    fA.addScaledVector(depthDirA, -margin)
    bA.addScaledVector(depthDirA, margin)
    fB.addScaledVector(depthDirB, -margin)
    bB.addScaledVector(depthDirB, margin)
  }

  return { fA, fB, bA, bB, normal }
}

/**
 * Builds the 2-triangle preview blade quad (in local object space, mm).
 */
export function buildLinePreviewQuadGeometry(
  state: LineCutState,
  worldScale = 1
): THREE.BufferGeometry | null {
  const c = getExtendedCorners(state, worldScale)
  if (!c) return null
  const positions = new Float32Array([
    c.fA.x, c.fA.y, c.fA.z,
    c.fB.x, c.fB.y, c.fB.z,
    c.bB.x, c.bB.y, c.bB.z,
    c.bA.x, c.bA.y, c.bA.z,
  ])
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3])
  const geom = new THREE.BufferGeometry()
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geom.setIndex(new THREE.BufferAttribute(indices, 1))
  geom.computeVertexNormals()
  return geom
}

/**
 * Builds a watertight 8-vertex, 12-triangle cutting blade wedge (in local space, mm)
 * with guaranteed positive signed volume for Manifold CSG.
 */
export function buildLineCutterGeometry(
  state: LineCutState,
  worldScale = 1
): THREE.BufferGeometry | null {
  const c = getExtendedCorners(state, worldScale)
  if (!c) return null
  const hk = Math.max(0.01, (state.kerfMm || 0.04) * 0.5)

  const verts = [
    c.fA.clone().addScaledVector(c.normal, hk),  // 0
    c.fB.clone().addScaledVector(c.normal, hk),  // 1
    c.bB.clone().addScaledVector(c.normal, hk),  // 2
    c.bA.clone().addScaledVector(c.normal, hk),  // 3
    c.fA.clone().addScaledVector(c.normal, -hk), // 4
    c.fB.clone().addScaledVector(c.normal, -hk), // 5
    c.bB.clone().addScaledVector(c.normal, -hk), // 6
    c.bA.clone().addScaledVector(c.normal, -hk), // 7
  ]

  const positions = new Float32Array(8 * 3)
  for (let i = 0; i < 8; i++) {
    positions[i * 3] = verts[i].x
    positions[i * 3 + 1] = verts[i].y
    positions[i * 3 + 2] = verts[i].z
  }

  const indices = new Uint16Array([
    // +normal face
    0, 1, 2, 0, 2, 3,
    // -normal face
    4, 6, 5, 4, 7, 6,
    // front edge (A-B)
    0, 4, 5, 0, 5, 1,
    // right edge (B)
    1, 5, 6, 1, 6, 2,
    // back edge (B-A)
    2, 6, 7, 2, 7, 3,
    // left edge (A)
    3, 7, 4, 3, 4, 0,
  ])

  const geom = new THREE.BufferGeometry()
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geom.setIndex(new THREE.BufferAttribute(indices, 1))

  if (signedMeshVolume(geom) < 0) {
    const arr = geom.index!.array as Uint16Array
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1]
      arr[i + 1] = arr[i + 2]
      arr[i + 2] = tmp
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
  const c = getExtendedCorners(state)
  if (!c) return null
  const normal = c.normal.clone().normalize()
  // Canonical orientation so drawing A→B or B→A always assigns the same +/- sides
  // (matches Plane cut: +Z = top/discarded by default, -Z = bottom/kept blue).
  if (Math.abs(normal.z) > 0.25) {
    if (normal.z < 0) normal.negate()
  } else if (Math.abs(normal.y) > 0.25) {
    if (normal.y < 0) normal.negate()
  } else if (normal.x < 0) {
    normal.negate()
  }
  const origin = c.fA
    .clone()
    .add(c.fB)
    .add(c.bA)
    .add(c.bB)
    .multiplyScalar(0.25)
  return { origin, normal }
}

function geometryBboxVolume(geom: THREE.BufferGeometry): number {
  geom.computeBoundingBox()
  const bb = geom.boundingBox
  if (!bb || bb.isEmpty()) return 0
  const s = new THREE.Vector3()
  bb.getSize(s)
  return s.x * s.y * s.z
}

/**
 * Classifies every separated part against the line blade plane so that cutting
 * multiple limbs in a single swipe (e.g. both legs) treats ALL pieces on the
 * same side consistently (discarding both legs together instead of just one).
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
  if (!plane || count < 2) {
    return parts.map((_, i) => (invert ? i === 0 : i === count - 1))
  }

  let volPos = 0
  let volNeg = 0
  const center = new THREE.Vector3()
  const isPos: boolean[] = []
  for (let i = 0; i < count; i++) {
    const g = parts[i]
    g.computeBoundingBox()
    const bb = g.boundingBox
    const vol = geometryBboxVolume(g)
    if (bb && !bb.isEmpty()) {
      bb.getCenter(center)
    } else {
      center.set(0, 0, 0)
    }
    if (offsets && offsets[i]) {
      center.add(offsets[i])
    }
    const side = center.sub(plane.origin).dot(plane.normal) >= 0
    isPos.push(side)
    if (side) volPos += vol
    else volNeg += vol
  }

  // If all pieces fell on the same side (unusual geometry), fallback to smallest piece
  if (volPos <= 0 || volNeg <= 0) {
    return parts.map((_, i) => (invert ? i === 0 : i === count - 1))
  }

  // Always discard the canonical positive side by default (never flips at 50% volume,
  // consistent with Plane cut: +normal = gray/red discarded, -normal = blue kept).
  const discardPos = !invert
  return isPos.map((s) => (discardPos ? s : !s))
}

/**
 * Computes how far the half-space cutter must be extruded along `normal` so that
 * it completely encompasses `geometry`'s bounding box along the cut direction.
 */
export function computeHalfSpaceDepth(
  geometry: THREE.BufferGeometry,
  origin: THREE.Vector3,
  normal: THREE.Vector3
): number {
  geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  if (!bb || bb.isEmpty()) return 50
  let maxDist = 0
  const corner = new THREE.Vector3()
  for (let ix = 0; ix < 2; ix++) {
    for (let iy = 0; iy < 2; iy++) {
      for (let iz = 0; iz < 2; iz++) {
        corner.set(
          ix ? bb.max.x : bb.min.x,
          iy ? bb.max.y : bb.min.y,
          iz ? bb.max.z : bb.min.z
        )
        const d = Math.abs(corner.sub(origin).dot(normal))
        if (d > maxDist) maxDist = d
      }
    }
  }
  return Math.max(1, maxDist + 2)
}

/**
 * Builds a watertight 8-vertex half-space box extruded from the line cut quad
 * strictly along `side * normal` by `depth` mm (with canonical plane orientation).
 * Shared cutting quad sits at offset `0` (exact 0.000 mm gap for zero-kerf cuts).
 */
export function buildLineHalfSpaceGeometry(
  state: LineCutState,
  side: 1 | -1,
  depth: number
): THREE.BufferGeometry | null {
  const c = getExtendedCorners(state)
  const plane = getLineBladePlane(state)
  if (!c || !plane) return null
  const n = plane.normal.clone().multiplyScalar(side)
  const d = Math.max(0.5, depth)

  const verts = [
    c.fA.clone(),                         // 0
    c.fB.clone(),                         // 1
    c.bB.clone(),                         // 2
    c.bA.clone(),                         // 3
    c.fA.clone().addScaledVector(n, d),   // 4
    c.fB.clone().addScaledVector(n, d),   // 5
    c.bB.clone().addScaledVector(n, d),   // 6
    c.bA.clone().addScaledVector(n, d),   // 7
  ]

  const positions = new Float32Array(8 * 3)
  for (let i = 0; i < 8; i++) {
    positions[i * 3] = verts[i].x
    positions[i * 3 + 1] = verts[i].y
    positions[i * 3 + 2] = verts[i].z
  }

  const indices = new Uint16Array([
    0, 1, 2, 0, 2, 3,
    4, 6, 5, 4, 7, 6,
    0, 4, 5, 0, 5, 1,
    1, 5, 6, 1, 6, 2,
    2, 6, 7, 2, 7, 3,
    3, 7, 4, 3, 4, 0,
  ])

  const geom = new THREE.BufferGeometry()
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3))
  geom.setIndex(new THREE.BufferAttribute(indices, 1))

  if (signedMeshVolume(geom) < 0) {
    const arr = geom.index!.array as Uint16Array
    for (let i = 0; i < arr.length; i += 3) {
      const tmp = arr[i + 1]
      arr[i + 1] = arr[i + 2]
      arr[i + 2] = tmp
    }
  }

  geom.computeVertexNormals()
  geom.computeBoundingBox()
  geom.computeBoundingSphere()
  return geom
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
  worldScale = 1
): Promise<{ pieces: LocalCutPiece[] } | { status: "not_split" | "invalid" }> {
  if (obj.isAssembly || !obj.geometry || !hasLineBlade(state)) {
    return { status: "invalid" }
  }

  // Always use the local bounded blade wedge (never extrude a half-box through the
  // whole object bbox, which would accidentally cut the opposite side of rings/arches).
  void intersectFn

  const blade = buildLineCutterGeometry(state, worldScale)
  if (!blade) return { status: "invalid" }

  const beforeParts = Math.max(1, obj.partCount || 1)
  let subtracted: THREE.BufferGeometry
  try {
    subtracted = await subtractFn(obj.geometry, blade)
  } finally {
    blade.dispose()
  }

  const allRes = toLocalCutPieces(subtracted, beforeParts, "both")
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
  return { pieces: kept }
}
