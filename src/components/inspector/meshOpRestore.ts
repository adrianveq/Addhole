import * as THREE from "three"
import type { SceneObject } from "../../types/editor"

export type MeshOpRestore = {
  objectId: string
  geometry: THREE.BufferGeometry
  baseDim: SceneObject["baseDim"]
  partCount: number
  primitiveKind?: SceneObject["primitiveKind"]
  boxEdgeTreatment?: SceneObject["boxEdgeTreatment"]
  boxEdgeSizeMm?: number
  cylinderEdgeTreatment?: SceneObject["cylinderEdgeTreatment"]
  cylinderEdgeSizeMm?: number
  isAssembly?: boolean
  type?: SceneObject["type"]
  groupChildren?: SceneObject["groupChildren"]
  groupOriginWorld?: SceneObject["groupOriginWorld"]
  inflateBaseGeometry?: THREE.BufferGeometry
  inflateMm?: number
  hollowBaseGeometry?: THREE.BufferGeometry
  hollowMm?: number
  hollowOpenTop?: boolean
  hollowOpenBottom?: boolean
}

export function captureMeshOpRestore(o: SceneObject): MeshOpRestore {
  return {
    objectId: o.id,
    geometry: o.geometry.clone(),
    baseDim: { ...o.baseDim },
    partCount: o.partCount,
    primitiveKind: o.primitiveKind,
    boxEdgeTreatment: o.boxEdgeTreatment,
    boxEdgeSizeMm: o.boxEdgeSizeMm,
    cylinderEdgeTreatment: o.cylinderEdgeTreatment,
    cylinderEdgeSizeMm: o.cylinderEdgeSizeMm,
    isAssembly: o.isAssembly,
    type: o.type,
    groupChildren: o.groupChildren,
    groupOriginWorld: o.groupOriginWorld
      ? { ...o.groupOriginWorld }
      : undefined,
    inflateBaseGeometry: o.inflateBaseGeometry?.clone(),
    inflateMm: o.inflateMm,
    hollowBaseGeometry: o.hollowBaseGeometry?.clone(),
    hollowMm: o.hollowMm,
    hollowOpenTop: o.hollowOpenTop,
    hollowOpenBottom: o.hollowOpenBottom,
  }
}

export function disposeMeshOpRestore(snap: MeshOpRestore) {
  snap.geometry.dispose()
  snap.inflateBaseGeometry?.dispose()
  snap.hollowBaseGeometry?.dispose()
}

export function restoreFromMeshOp(
  o: SceneObject,
  snap: MeshOpRestore
): SceneObject {
  o.geometry.dispose()
  o.inflateBaseGeometry?.dispose()
  o.hollowBaseGeometry?.dispose()
  return {
    ...o,
    geometry: snap.geometry.clone(),
    baseDim: { ...snap.baseDim },
    partCount: snap.partCount,
    primitiveKind: snap.primitiveKind,
    boxEdgeTreatment: snap.boxEdgeTreatment,
    boxEdgeSizeMm: snap.boxEdgeSizeMm,
    cylinderEdgeTreatment: snap.cylinderEdgeTreatment,
    cylinderEdgeSizeMm: snap.cylinderEdgeSizeMm,
    isAssembly: snap.isAssembly,
    type: snap.type,
    groupChildren: snap.groupChildren,
    groupOriginWorld: snap.groupOriginWorld
      ? { ...snap.groupOriginWorld }
      : undefined,
    inflateBaseGeometry: snap.inflateBaseGeometry?.clone(),
    inflateMm: snap.inflateMm,
    hollowBaseGeometry: snap.hollowBaseGeometry?.clone(),
    hollowMm: snap.hollowMm,
    hollowOpenTop: snap.hollowOpenTop,
    hollowOpenBottom: snap.hollowOpenBottom,
  }
}
