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
