import * as THREE from "three"
import {
  MeshBVH,
  acceleratedRaycast,
  computeBoundsTree,
  disposeBoundsTree,
} from "three-mesh-bvh"

/**
 * Minimum triangle count before building a BVH tree.
 * Small primitives and gizmo handles skip BVH construction overhead completely.
 */
export const BVH_MIN_TRIANGLES = 512

const disposeHooked = new WeakSet<THREE.BufferGeometry>()

function onGeometryDispose(event: { target: THREE.BufferGeometry }): void {
  if (event.target.boundsTree) {
    event.target.boundsTree = undefined
  }
}

export function getGeometryTriangleCount(geometry: THREE.BufferGeometry): number {
  if (geometry.index) return Math.floor(geometry.index.count / 3)
  const pos = geometry.getAttribute("position")
  return pos ? Math.floor(pos.count / 3) : 0
}

export function ensureBoundingBox(
  geometry: THREE.BufferGeometry
): THREE.Box3 | null {
  if (!geometry.boundingBox) {
    geometry.computeBoundingBox()
  }
  return geometry.boundingBox
}

/**
 * Lazily builds an indirect MeshBVH (never mutating `geometry.index` or vertex attributes)
 * for dense meshes and hooks automatic cleanup onto `geometry.dispose()`.
 */
export function ensureMeshBvh(
  geometry: THREE.BufferGeometry | null | undefined,
  minTriangles = BVH_MIN_TRIANGLES
): MeshBVH | null {
  if (!geometry || !geometry.isBufferGeometry) return null
  if (geometry.boundsTree instanceof MeshBVH) return geometry.boundsTree

  const pos = geometry.getAttribute("position")
  if (!pos || pos.count < 3) return null
  if (geometry.index && (geometry.index as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
    return null
  }

  const triCount = getGeometryTriangleCount(geometry)
  if (triCount < minTriangles) return null

  const bvh = new MeshBVH(geometry, {
    indirect: true,
    verbose: false,
    setBoundingBox: true,
  })
  geometry.boundsTree = bvh

  if (!disposeHooked.has(geometry)) {
    disposeHooked.add(geometry)
    geometry.addEventListener("dispose", onGeometryDispose)
  }

  return bvh
}

let installed = false

/**
 * Installs BVH-accelerated raycasting onto `THREE.Mesh.prototype.raycast`.
 * Dense meshes automatically build their BVH on first raycast without touching buffers.
 */
export function installMeshBvhRaycast(): void {
  if (installed) return
  installed = true

  THREE.BufferGeometry.prototype.computeBoundsTree = computeBoundsTree
  THREE.BufferGeometry.prototype.disposeBoundsTree = disposeBoundsTree

  THREE.Mesh.prototype.raycast = function bvhMeshRaycast(
    this: THREE.Mesh,
    raycaster: THREE.Raycaster,
    intersects: THREE.Intersection[]
  ): void {
    if (this.geometry) {
      ensureMeshBvh(this.geometry)
    }
    acceleratedRaycast.call(this, raycaster, intersects)
  }
}

export function withFirstHitOnly<T>(
  raycaster: THREE.Raycaster,
  fn: () => T
): T {
  const prev = raycaster.firstHitOnly
  raycaster.firstHitOnly = true
  try {
    return fn()
  } finally {
    raycaster.firstHitOnly = prev
  }
}

const _fallbackPoint = new THREE.Vector3()

/**
 * Computes the exact minimum world-space Z across all vertices of `geometry`
 * transformed by `matrixWorld`.
 * - O(1) when there is no X/Y tilt (reads cached local bounding box directly).
 * - O(log N) exact branch-and-bound over `MeshBVH` when tilted on dense meshes.
 * - Direct vertex scan fallback for small meshes or perspective matrices.
 */
export function computeMinWorldZForGeometry(
  geometry: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4
): number {
  const pos = geometry.getAttribute("position")
  if (!pos || pos.count === 0) return Infinity

  const e = matrixWorld.elements
  const isAffine =
    e[3] === 0 && e[7] === 0 && e[11] === 0 && e[15] === 1

  if (isAffine) {
    const gx = e[2]
    const gy = e[6]
    const gz = e[10]
    const tz = e[14]

    // Fast path O(1): upright object (only Z translation/scale and Z-axis yaw)
    if (Math.abs(gx) <= 1e-12 && Math.abs(gy) <= 1e-12) {
      const bb = ensureBoundingBox(geometry)
      if (!bb || bb.isEmpty()) return Infinity
      return (gz >= 0 ? gz * bb.min.z : gz * bb.max.z) + tz
    }

    // Exact O(log N) branch-and-bound on MeshBVH for tilted dense meshes
    const bvh = ensureMeshBvh(geometry)
    if (bvh) {
      let minZ = Infinity
      const boxLowerBound = (box: THREE.Box3) =>
        (gx >= 0 ? gx * box.min.x : gx * box.max.x) +
        (gy >= 0 ? gy * box.min.y : gy * box.max.y) +
        (gz >= 0 ? gz * box.min.z : gz * box.max.z) +
        tz

      bvh.shapecast({
        boundsTraverseOrder: boxLowerBound,
        intersectsBounds: (box, _isLeaf, score) => {
          const lb = score !== undefined ? score : boxLowerBound(box)
          return lb < minZ
        },
        intersectsTriangle: (tri) => {
          const za = gx * tri.a.x + gy * tri.a.y + gz * tri.a.z + tz
          const zb = gx * tri.b.x + gy * tri.b.y + gz * tri.b.z + tz
          const zc = gx * tri.c.x + gy * tri.c.y + gz * tri.c.z + tz
          if (za < minZ) minZ = za
          if (zb < minZ) minZ = zb
          if (zc < minZ) minZ = zc
          return false
        },
      })

      if (Number.isFinite(minZ)) return minZ
    }
  }

  // Fallback for small meshes (< 512 tris) or non-affine matrices
  let minZ = Infinity
  for (let i = 0; i < pos.count; i++) {
    _fallbackPoint.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld)
    if (_fallbackPoint.z < minZ) minZ = _fallbackPoint.z
  }
  return minZ
}
