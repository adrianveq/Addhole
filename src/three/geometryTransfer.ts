import * as THREE from "three"
import type { GroupChild, SceneObject } from "../types/editor"

export type GeometryData = {
  position: Float32Array
  index?: Uint16Array | Uint32Array
  normal?: Float32Array
  color?: Float32Array
  groups?: Array<{ start: number; count: number; materialIndex: number }>
}

export type PackedGroupChild = Omit<GroupChild, "geometry"> & {
  geometry: GeometryData
}

export type PackedSceneObject = Omit<SceneObject, "geometry" | "groupChildren"> & {
  geometry: GeometryData
  groupChildren?: PackedGroupChild[]
}

export function packGeometry(geometry: THREE.BufferGeometry): GeometryData {
  const position = geometry.getAttribute("position")
  if (!position) throw new Error("Geometry has no position data.")
  const index = geometry.index?.array
  const normal = geometry.getAttribute("normal")
  const color = geometry.getAttribute("color")
  const groups = geometry.groups.length
    ? geometry.groups.map((g) => ({
        start: g.start,
        count: g.count,
        materialIndex: g.materialIndex ?? 0,
      }))
    : undefined
  return {
    position: Float32Array.from(position.array as ArrayLike<number>),
    ...(index
      ? {
          index:
            index instanceof Uint16Array
              ? index.slice()
              : Uint32Array.from(index),
        }
      : {}),
    ...(normal
      ? { normal: Float32Array.from(normal.array as ArrayLike<number>) }
      : {}),
    ...(color
      ? { color: Float32Array.from(color.array as ArrayLike<number>) }
      : {}),
    ...(groups ? { groups } : {}),
  }
}

export function unpackGeometry(data: GeometryData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(data.position, 3))
  if (data.index) geometry.setIndex(new THREE.BufferAttribute(data.index, 1))
  if (data.normal) {
    geometry.setAttribute("normal", new THREE.BufferAttribute(data.normal, 3))
  }
  if (data.color) {
    geometry.setAttribute("color", new THREE.BufferAttribute(data.color, 3))
  }
  if (data.groups?.length) {
    for (const g of data.groups) {
      geometry.addGroup(g.start, g.count, g.materialIndex)
    }
  }
  if (!data.normal) geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

export function packSceneObject(object: SceneObject): PackedSceneObject {
  return {
    ...object,
    inflateBaseGeometry: undefined,
    deformBaseGeometry: undefined,
    hollowBaseGeometry: undefined,
    bevelBaseGeometry: undefined,
    geometry: packGeometry(object.geometry),
    groupChildren: object.groupChildren?.map((child) => ({
      ...child,
      geometry: packGeometry(child.geometry),
    })),
  }
}

export function unpackSceneObject(object: PackedSceneObject) {
  return {
    ...object,
    geometry: unpackGeometry(object.geometry),
    groupChildren: object.groupChildren?.map((child) => ({
      ...child,
      geometry: unpackGeometry(child.geometry),
    })),
  }
}
