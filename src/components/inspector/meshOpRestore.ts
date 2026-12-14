import * as THREE from "three"
import type { SceneObject } from "../../types/editor"
import { releaseGeometry, retainGeometry } from "../../utils/geometryLifecycle"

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
  deformBaseGeometry?: THREE.BufferGeometry
  deform?: SceneObject["deform"]
  hollowBaseGeometry?: THREE.BufferGeometry
  hollowMm?: number
  hollowOpenTop?: boolean
  hollowOpenBottom?: boolean
}

export function captureMeshOpRestore(o: SceneObject): MeshOpRestore {
  const held = new Set<THREE.BufferGeometry>()
  const hold = (g?: THREE.BufferGeometry) => {
    if (g && !held.has(g)) {
      held.add(g)
      retainGeometry(g)
    }
    return g
  }
  return {
    objectId: o.id,
    geometry: hold(o.geometry)!,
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
    inflateBaseGeometry: hold(o.inflateBaseGeometry),
    inflateMm: o.inflateMm,
    deformBaseGeometry: hold(o.deformBaseGeometry),
    deform: o.deform ? { ...o.deform } : undefined,
    hollowBaseGeometry: hold(o.hollowBaseGeometry),
    hollowMm: o.hollowMm,
    hollowOpenTop: o.hollowOpenTop,
    hollowOpenBottom: o.hollowOpenBottom,
  }
}

export function disposeMeshOpRestore(snap: MeshOpRestore) {
  const seen = new Set<THREE.BufferGeometry>()
  const drop = (g?: THREE.BufferGeometry) => {
    if (g && !seen.has(g)) {
      seen.add(g)
      releaseGeometry(g)
    }
  }
  drop(snap.geometry)
  drop(snap.inflateBaseGeometry)
  drop(snap.deformBaseGeometry)
  drop(snap.hollowBaseGeometry)
}

export function restoreFromMeshOp(
  o: SceneObject,
  snap: MeshOpRestore
): SceneObject {
  return {
    ...o,
    geometry: snap.geometry,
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
    inflateBaseGeometry: snap.inflateBaseGeometry,
    inflateMm: snap.inflateMm,
    deformBaseGeometry: snap.deformBaseGeometry,
    deform: snap.deform ? { ...snap.deform } : undefined,
    hollowBaseGeometry: snap.hollowBaseGeometry,
    hollowMm: snap.hollowMm,
    hollowOpenTop: snap.hollowOpenTop,
    hollowOpenBottom: snap.hollowOpenBottom,
  }
}
