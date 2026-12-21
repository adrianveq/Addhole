import * as THREE from "three"

const cache = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry | null>()

/**
 * Extracts the triangles of a hollowed mesh that belong to the inner cavity
 * (everything that is not lying on the original outer surface). Used only for
 * the Hollow tool's x-ray preview.
 */
export function buildCavityGeometry(
  hollowed: THREE.BufferGeometry,
  base: THREE.BufferGeometry,
  thicknessMm: number
): THREE.BufferGeometry | null {
  if (hollowed === base) return null
  if (cache.has(hollowed)) return cache.get(hollowed) ?? null
  const result = compute(hollowed, base, thicknessMm)
  cache.set(hollowed, result)
  return result
}

function compute(
  hollowed: THREE.BufferGeometry,
  base: THREE.BufferGeometry,
  thickness: number
): THREE.BufferGeometry | null {
  const hSrc = hollowed.index ? hollowed.toNonIndexed() : hollowed
  const bSrc = base.index ? base.toNonIndexed() : base
  const hp = hSrc.getAttribute("position")
  const bp = bSrc.getAttribute("position")
  if (!hp || !bp) return null
  const tol = Math.max(0.05, thickness * 0.5)

  if (!base.boundingBox) base.computeBoundingBox()
  const bb = base.boundingBox
  if (!bb) return null
  const size = bb.getSize(new THREE.Vector3())
  const cell = Math.max(tol * 2, Math.max(size.x, size.y, size.z) / 40, 1e-3)
  const key = (i: number, j: number, k: number) => (i * 4096 + j) * 4096 + k
  const grid = new Map<number, number[]>()
  const bTris = Math.floor(bp.count / 3)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const tris: THREE.Triangle[] = []
  for (let t = 0; t < bTris; t++) {
    a.fromBufferAttribute(bp, t * 3)
    b.fromBufferAttribute(bp, t * 3 + 1)
    c.fromBufferAttribute(bp, t * 3 + 2)
    tris.push(new THREE.Triangle(a.clone(), b.clone(), c.clone()))
    const i0 = Math.floor((Math.min(a.x, b.x, c.x) - tol - bb.min.x) / cell)
    const i1 = Math.floor((Math.max(a.x, b.x, c.x) + tol - bb.min.x) / cell)
    const j0 = Math.floor((Math.min(a.y, b.y, c.y) - tol - bb.min.y) / cell)
    const j1 = Math.floor((Math.max(a.y, b.y, c.y) + tol - bb.min.y) / cell)
    const k0 = Math.floor((Math.min(a.z, b.z, c.z) - tol - bb.min.z) / cell)
    const k1 = Math.floor((Math.max(a.z, b.z, c.z) + tol - bb.min.z) / cell)
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++)
        for (let k = k0; k <= k1; k++) {
          const id = key(i + 1, j + 1, k + 1)
          const list = grid.get(id)
          if (list) list.push(t)
          else grid.set(id, [t])
        }
  }

  const out: number[] = []
  const centroid = new THREE.Vector3()
  const closest = new THREE.Vector3()
  const hTris = Math.floor(hp.count / 3)
  for (let t = 0; t < hTris; t++) {
    a.fromBufferAttribute(hp, t * 3)
    b.fromBufferAttribute(hp, t * 3 + 1)
    c.fromBufferAttribute(hp, t * 3 + 2)
    centroid.copy(a).add(b).add(c).divideScalar(3)
    const id = key(
      Math.floor((centroid.x - bb.min.x) / cell) + 1,
      Math.floor((centroid.y - bb.min.y) / cell) + 1,
      Math.floor((centroid.z - bb.min.z) / cell) + 1
    )
    let onOuter = false
    const list = grid.get(id)
    if (list) {
      const tolSq = (tol * 0.5) * (tol * 0.5)
      for (const bt of list) {
        tris[bt].closestPointToPoint(centroid, closest)
        if (closest.distanceToSquared(centroid) <= tolSq) {
          onOuter = true
          break
        }
      }
    }
    if (!onOuter) {
      out.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z)
    }
  }
  if (hSrc !== hollowed) hSrc.dispose()
  if (bSrc !== base) bSrc.dispose()
  if (!out.length) return null
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(out, 3))
  geometry.computeVertexNormals()
  return geometry
}
