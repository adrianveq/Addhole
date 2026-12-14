import {
  baseDimCmFromGeometry,
  findConnectedComponents,
} from "../three/geometryOps"
import {
  clearedPrimitiveEdgeFields,
  primitiveHasActiveEdgeBevel,
  SceneObject,
  TransformHome,
} from "../types/editor"
import { objectLocalMatrix } from "./objectGroups"

export const IDENTITY_TRANSFORM_HOME: TransformHome = {
  scale: { sx: 1, sy: 1, sz: 1 },
  pos: { x: 0, y: 0, z: 0 },
  rot: { x: 0, y: 0, z: 0 },
}

export function getTransformHome(o: SceneObject): TransformHome {
  return o.transformHome ?? IDENTITY_TRANSFORM_HOME
}

export function isScaleAwayFromHome(o: SceneObject): boolean {
  const h = getTransformHome(o).scale
  return (
    Math.abs(o.scale.sx - h.sx) > 1e-4 ||
    Math.abs(o.scale.sy - h.sy) > 1e-4 ||
    Math.abs(o.scale.sz - h.sz) > 1e-4
  )
}

export function isPosAwayFromHome(o: SceneObject): boolean {
  const h = getTransformHome(o).pos
  return (
    Math.abs(o.pos.x - h.x) > 1e-3 ||
    Math.abs(o.pos.y - h.y) > 1e-3 ||
    Math.abs(o.pos.z - h.z) > 1e-3
  )
}

export function isRotAwayFromHome(o: SceneObject): boolean {
  const h = getTransformHome(o).rot
  return (
    Math.abs(o.rot.x - h.x) > 1e-4 ||
    Math.abs(o.rot.y - h.y) > 1e-4 ||
    Math.abs(o.rot.z - h.z) > 1e-4
  )
}

function bakeAcceptedTransform(
  o: SceneObject,
  updated: SceneObject,
  clearPrimitiveKind: boolean
): SceneObject {
  if (o.isAssembly) return updated

  const bake = objectLocalMatrix(updated)
    .invert()
    .multiply(objectLocalMatrix(o))
  const geometry = o.geometry.clone().applyMatrix4(bake)
  geometry.computeBoundingBox()
  geometry.computeVertexNormals()
  const inflateBaseGeometry = o.inflateBaseGeometry
    ? o.inflateBaseGeometry.clone().applyMatrix4(bake)
    : undefined
  if (inflateBaseGeometry) {
    inflateBaseGeometry.computeBoundingBox()
    inflateBaseGeometry.computeVertexNormals()
  }
  const deformBaseGeometry = o.deformBaseGeometry
    ? o.deformBaseGeometry.clone().applyMatrix4(bake)
    : undefined
  if (deformBaseGeometry) {
    deformBaseGeometry.computeBoundingBox()
    deformBaseGeometry.computeVertexNormals()
  }
  const hollowBaseGeometry = o.hollowBaseGeometry
    ? o.hollowBaseGeometry.clone().applyMatrix4(bake)
    : undefined
  if (hollowBaseGeometry) {
    hollowBaseGeometry.computeBoundingBox()
    hollowBaseGeometry.computeVertexNormals()
  }
  return {
    ...updated,
    geometry,
    ...(inflateBaseGeometry ? { inflateBaseGeometry } : {}),
    ...(deformBaseGeometry ? { deformBaseGeometry } : {}),
    ...(hollowBaseGeometry ? { hollowBaseGeometry } : {}),
    baseDim: baseDimCmFromGeometry(geometry),
    partCount: findConnectedComponents(geometry).length,
    ...(clearPrimitiveKind
      ? {
          primitiveKind: undefined,
          ...clearedPrimitiveEdgeFields(),
        }
      : {}),
  }
}

export function acceptScaleAsHome(o: SceneObject): SceneObject {
  const home = getTransformHome(o)
  const updated: SceneObject = {
    ...o,
    scale: { sx: 1, sy: 1, sz: 1 },
    transformHome: {
      ...home,
      scale: { sx: 1, sy: 1, sz: 1 },
    },
  }
  const hasBakedEdges = primitiveHasActiveEdgeBevel(o)
  return bakeAcceptedTransform(o, updated, hasBakedEdges)
}

export function acceptPosAsHome(o: SceneObject): SceneObject {
  const home = getTransformHome(o)
  const updated: SceneObject = {
    ...o,
    pos: { x: 0, y: 0, z: 0 },
    transformHome: {
      ...home,
      pos: { x: 0, y: 0, z: 0 },
    },
  }
  return bakeAcceptedTransform(o, updated, true)
}


export function acceptRotAsHome(o: SceneObject): SceneObject {
  const home = getTransformHome(o)
  const updated: SceneObject = {
    ...o,
    rot: { x: 0, y: 0, z: 0 },
    transformHome: {
      ...home,
      rot: { x: 0, y: 0, z: 0 },
    },
  }
  return bakeAcceptedTransform(o, updated, true)
}