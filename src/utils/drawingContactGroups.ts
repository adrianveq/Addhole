import * as THREE from "three"
import { ensureBoundingBox, ensureMeshBvh } from "../three/meshBvh"
import type { SceneObject } from "../types/editor"
import { descendantsOf, worldMatrixOf } from "./objectGroups"

export const DEFAULT_DRAWING_TOUCH_TOLERANCE_MM = 0.2
const MAX_CONTACT_SAMPLE_VERTS = 512

interface RootMeshInfo {
  geometry: THREE.BufferGeometry
  worldMatrix: THREE.Matrix4
  invWorldMatrix: THREE.Matrix4
  invertible: boolean
  worldBox: THREE.Box3
  minWorldScale: number
}

function boxesTouch(a: THREE.Box3, b: THREE.Box3, tol: number): boolean {
  return (
    a.max.x + tol >= b.min.x &&
    b.max.x + tol >= a.min.x &&
    a.max.y + tol >= b.min.y &&
    b.max.y + tol >= a.min.y &&
    a.max.z + tol >= b.min.z &&
    b.max.z + tol >= a.min.z
  )
}

function collectRootMeshes(
  root: SceneObject,
  objects: SceneObject[]
): { meshes: RootMeshInfo[]; rootBox: THREE.Box3 } {
  const candidates = [root, ...descendantsOf(objects, root.id)]
  const meshes: RootMeshInfo[] = []
  const rootBox = new THREE.Box3()
  const sx = new THREE.Vector3()

  for (const item of candidates) {
    if (item.isHole || item.isAssembly || item.isGhostContext || item.visible === false) {
      continue
    }
    const localBox = ensureBoundingBox(item.geometry)
    if (!localBox) continue
    const pos = item.geometry.getAttribute("position")
    if (!pos || pos.count === 0) continue

    const worldMatrix = worldMatrixOf(objects, item)
    const invWorldMatrix = new THREE.Matrix4()
    const det = worldMatrix.determinant()
    const invertible = Math.abs(det) > 1e-12
    if (invertible) {
      invWorldMatrix.copy(worldMatrix).invert()
    }

    const worldBox = localBox.clone().applyMatrix4(worldMatrix)
    rootBox.union(worldBox)

    const m = worldMatrix.elements
    const lenX = sx.set(m[0], m[1], m[2]).length()
    const lenY = sx.set(m[4], m[5], m[6]).length()
    const lenZ = sx.set(m[8], m[9], m[10]).length()
    const minWorldScale = Math.max(1e-6, Math.min(lenX, lenY, lenZ))

    meshes.push({
      geometry: item.geometry,
      worldMatrix,
      invWorldMatrix,
      invertible,
      worldBox,
      minWorldScale,
    })
  }

  return { meshes, rootBox }
}

const _tmpWorld = new THREE.Vector3()
const _tmpLocal = new THREE.Vector3()
const _tmpHitWorld = new THREE.Vector3()
const _tmpToA = new THREE.Matrix4()
const _tmpHit = {
  point: new THREE.Vector3(),
  distance: 0,
  faceIndex: 0,
}

function hasVertexNearMesh(
  source: RootMeshInfo,
  target: RootMeshInfo,
  toleranceMm: number
): boolean {
  if (!target.invertible) return false
  const pos = source.geometry.getAttribute("position")
  if (!pos || pos.count === 0) return false
  const bvh = ensureMeshBvh(target.geometry, 1)
  if (!bvh) return false

  const stride = Math.max(1, Math.floor(pos.count / MAX_CONTACT_SAMPLE_VERTS))
  const tolSq = toleranceMm * toleranceMm
  const localMaxDist = toleranceMm / target.minWorldScale

  for (let i = 0; i < pos.count; i += stride) {
    _tmpWorld.fromBufferAttribute(pos, i).applyMatrix4(source.worldMatrix)
    if (
      _tmpWorld.x < target.worldBox.min.x - toleranceMm ||
      _tmpWorld.x > target.worldBox.max.x + toleranceMm ||
      _tmpWorld.y < target.worldBox.min.y - toleranceMm ||
      _tmpWorld.y > target.worldBox.max.y + toleranceMm ||
      _tmpWorld.z < target.worldBox.min.z - toleranceMm ||
      _tmpWorld.z > target.worldBox.max.z + toleranceMm
    ) {
      continue
    }
    _tmpLocal.copy(_tmpWorld).applyMatrix4(target.invWorldMatrix)
    const hit = bvh.closestPointToPoint(_tmpLocal, _tmpHit, 0, localMaxDist)
    if (!hit) continue
    _tmpHitWorld.copy(hit.point).applyMatrix4(target.worldMatrix)
    if (_tmpHitWorld.distanceToSquared(_tmpWorld) <= tolSq) {
      return true
    }
  }
  return false
}

function meshesTouch(
  a: RootMeshInfo,
  b: RootMeshInfo,
  toleranceMm: number
): boolean {
  if (!boxesTouch(a.worldBox, b.worldBox, toleranceMm)) return false

  const bvhA = ensureMeshBvh(a.geometry, 1)
  const bvhB = ensureMeshBvh(b.geometry, 1)
  if (!bvhA || !bvhB) return true

  if (a.invertible) {
    _tmpToA.multiplyMatrices(a.invWorldMatrix, b.worldMatrix)
    if (bvhA.intersectsGeometry(b.geometry, _tmpToA)) {
      return true
    }
  }

  return (
    hasVertexNearMesh(b, a, toleranceMm) ||
    hasVertexNearMesh(a, b, toleranceMm)
  )
}

function rootsTouch(
  a: { meshes: RootMeshInfo[]; rootBox: THREE.Box3 },
  b: { meshes: RootMeshInfo[]; rootBox: THREE.Box3 },
  toleranceMm: number
): boolean {
  if (a.meshes.length === 0 || b.meshes.length === 0) return false
  if (!boxesTouch(a.rootBox, b.rootBox, toleranceMm)) return false

  for (const mA of a.meshes) {
    for (const mB of b.meshes) {
      if (meshesTouch(mA, mB, toleranceMm)) return true
    }
  }
  return false
}

/**
 * Clusters ungrouped roots that physically touch or intersect (transitively)
 * so the PDF technical drawing renders each connected assembly as one object.
 */
export function groupTouchingDrawingRoots(
  roots: SceneObject[],
  objects: SceneObject[],
  toleranceMm = DEFAULT_DRAWING_TOUCH_TOLERANCE_MM
): SceneObject[][] {
  if (roots.length <= 1) return roots.map((r) => [r])

  const infos = roots.map((r) => collectRootMeshes(r, objects))
  const parent = roots.map((_, i) => i)

  const find = (x: number): number => {
    let curr = x
    while (parent[curr] !== curr) {
      parent[curr] = parent[parent[curr]]
      curr = parent[curr]
    }
    return curr
  }

  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) {
      if (ra < rb) parent[rb] = ra
      else parent[ra] = rb
    }
  }

  for (let i = 0; i < roots.length; i++) {
    for (let j = i + 1; j < roots.length; j++) {
      if (find(i) === find(j)) continue
      if (rootsTouch(infos[i], infos[j], toleranceMm)) {
        union(i, j)
      }
    }
  }

  const clusters = new Map<number, SceneObject[]>()
  for (let i = 0; i < roots.length; i++) {
    const key = find(i)
    const group = clusters.get(key)
    if (group) group.push(roots[i])
    else clusters.set(key, [roots[i]])
  }

  return Array.from(clusters.values())
}
