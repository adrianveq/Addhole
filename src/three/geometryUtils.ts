import * as THREE from "three"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"

export function normalizeBottomCenter(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.computeBoundingBox()
  const bb = g.boundingBox!
  g.translate(
    -(bb.min.x + bb.max.x) / 2,
    -(bb.min.y + bb.max.y) / 2,
    -bb.min.z
  )
  g.computeVertexNormals()
  return g
}

/** Weld UV / primitive seams so solid distance-field ops see one closed surface. */
export function sealCoincidentVertices(
  geometry: THREE.BufferGeometry,
  tolerance = 1e-5
): THREE.BufferGeometry {
  const stripped = geometry.clone()
  for (const key of Object.keys(stripped.attributes)) {
    if (key !== "position") stripped.deleteAttribute(key)
  }
  const sealed = mergeVertices(stripped, tolerance)
  if (sealed !== stripped) stripped.dispose()
  sealed.clearGroups()
  sealed.computeVertexNormals()
  return sealed
}

/** Axis-aligned size of geometry in display centimetres (mm world ÷ 10). */
export function baseDimCmFromGeometry(g: THREE.BufferGeometry): {
  x: number
  y: number
  z: number
} {
  g.computeBoundingBox()
  const bb = g.boundingBox
  if (!bb || bb.isEmpty()) return { x: 2, y: 2, z: 2 }
  return {
    x: Math.max(0.01, (bb.max.x - bb.min.x) / 10),
    y: Math.max(0.01, (bb.max.y - bb.min.y) / 10),
    z: Math.max(0.01, (bb.max.z - bb.min.z) / 10),
  }
}

/** Bake mesh `scale` into vertex positions; returns the same geometry when scale is ~1. */
export function cloneGeometryWithScale(
  geom: THREE.BufferGeometry,
  sx: number,
  sy: number,
  sz: number
): THREE.BufferGeometry {
  if (
    Math.abs(sx - 1) < 1e-6 &&
    Math.abs(sy - 1) < 1e-6 &&
    Math.abs(sz - 1) < 1e-6
  ) {
    return geom
  }
  const g = geom.clone()
  g.applyMatrix4(new THREE.Matrix4().makeScale(sx, sy, sz))
  g.computeBoundingBox()
  g.computeVertexNormals()
  return g
}

/**
 * Mirror a BufferGeometry along a local axis (`x`, `y`, or `z`), reversing
 * triangle winding across all vertex attributes so outward normals, UVs, and
 * vertex colors stay valid.
 */
export function mirrorBufferGeometry(
  geometry: THREE.BufferGeometry,
  axis: "x" | "y" | "z",
  recenter = true
): THREE.BufferGeometry {
  const base = geometry.index ? geometry.toNonIndexed() : geometry.clone()
  const pos = base.attributes.position
  if (!pos || pos.count === 0) return base

  let centerOffset = 0
  if (recenter) {
    base.computeBoundingBox()
    const bb = base.boundingBox
    if (bb && !bb.isEmpty()) {
      centerOffset = bb.min[axis] + bb.max[axis]
    }
  }

  const sx = axis === "x" ? -1 : 1
  const sy = axis === "y" ? -1 : 1
  const sz = axis === "z" ? -1 : 1
  const attrs = Object.entries(base.attributes).filter(
    ([name]) => name !== "normal"
  )

  for (let i = 0; i + 2 < pos.count; i += 3) {
    for (const [, attr] of attrs) {
      if (attr === pos) {
        const x0 = pos.getX(i) * sx
        const y0 = pos.getY(i) * sy
        const z0 = pos.getZ(i) * sz
        const x1 = pos.getX(i + 1) * sx
        const y1 = pos.getY(i + 1) * sy
        const z1 = pos.getZ(i + 1) * sz
        const x2 = pos.getX(i + 2) * sx
        const y2 = pos.getY(i + 2) * sy
        const z2 = pos.getZ(i + 2) * sz
        pos.setXYZ(i, x0, y0, z0)
        pos.setXYZ(i + 1, x2, y2, z2)
        pos.setXYZ(i + 2, x1, y1, z1)
      } else {
        const itemSize = attr.itemSize
        const arr = attr.array as Float32Array | Uint8Array | Uint16Array | Int32Array
        const off1 = (i + 1) * itemSize
        const off2 = (i + 2) * itemSize
        for (let k = 0; k < itemSize; k++) {
          const tmp = arr[off1 + k]
          arr[off1 + k] = arr[off2 + k]
          arr[off2 + k] = tmp
        }
      }
    }
  }

  for (const [, attr] of attrs) {
    attr.needsUpdate = true
  }

  if (recenter && centerOffset !== 0) {
    base.translate(
      axis === "x" ? centerOffset : 0,
      axis === "y" ? centerOffset : 0,
      axis === "z" ? centerOffset : 0
    )
  }
  base.computeBoundingBox()
  base.computeVertexNormals()
  base.computeBoundingSphere()
  return base
}
