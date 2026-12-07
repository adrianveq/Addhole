import * as THREE from "three"
import { GroupChild, SceneObject } from "../types/editor"

export type GeometryData = {
  position: Float32Array
  index?: Uint16Array | Uint32Array
  normal?: Float32Array
  color?: Float32Array
}

type PackedGroupChild = Omit<GroupChild, "geometry"> & {
  geometry: GeometryData
}

type PackedSceneObject = Omit<SceneObject, "geometry" | "groupChildren"> & {
  geometry: GeometryData
  groupChildren?: PackedGroupChild[]
}

export type GroupCsgRequest =
  | {
      type: "update"
      solids: Array<{ geometry: GeometryData; color: string }>
      holes: Array<{ geometry: GeometryData }>
    }
  | {
      type: "unify"
      objects: PackedSceneObject[]
      groupId: string
    }
  | {
      type: "assembly"
      objects: PackedSceneObject[]
      groupId: string
    }
  | {
      type: "export"
      objects: PackedSceneObject[]
      objectIds: string[]
    }

type GroupCsgResponse =
  | { geometry: GeometryData; partCount: number }
  | {
      parts: Array<{
        geometry: GeometryData
        name: string
        color: string
      }>
    }
  | { error: string }

export function packGeometry(geometry: THREE.BufferGeometry): GeometryData {
  const position = geometry.getAttribute("position")
  if (!position) throw new Error("Geometry has no position data.")
  const index = geometry.index?.array
  const normal = geometry.getAttribute("normal")
  const color = geometry.getAttribute("color")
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
  }
}

export function unpackGeometry(data: GeometryData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(data.position, 3))
  if (data.index) geometry.setIndex(new THREE.BufferAttribute(data.index, 1))
  if (data.normal) geometry.setAttribute("normal", new THREE.BufferAttribute(data.normal, 3))
  if (data.color) geometry.setAttribute("color", new THREE.BufferAttribute(data.color, 3))
  if (!data.normal) geometry.computeVertexNormals()
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  return geometry
}

export function packSceneObject(object: SceneObject): PackedSceneObject {
  return {
    ...object,
    inflateBaseGeometry: undefined,
    hollowBaseGeometry: undefined,
    geometry: packGeometry(object.geometry),
    groupChildren: object.groupChildren?.map((child) => ({
      ...child,
      geometry: packGeometry(child.geometry),
    })),
  }
}

function transferables(request: GroupCsgRequest): Transferable[] {
  const geometries =
    request.type === "update"
      ? [...request.solids, ...request.holes].map((item) => item.geometry)
      : request.objects.flatMap((object) => [
          object.geometry,
          ...(object.groupChildren || []).map((child) => child.geometry),
        ])
  return geometries.flatMap((geometry) => [
    geometry.position.buffer,
    ...(geometry.index ? [geometry.index.buffer] : []),
    ...(geometry.normal ? [geometry.normal.buffer] : []),
    ...(geometry.color ? [geometry.color.buffer] : []),
  ])
}

export function createGroupCsgTask(
  request: Exclude<GroupCsgRequest, { type: "export" }>
): {
  promise: Promise<{ geometry: THREE.BufferGeometry; partCount: number }>
  cancel: () => void
} {
  const worker = new Worker(new URL("./groupCsg.worker.ts", import.meta.url), {
    type: "module",
  })
  const buffers = transferables(request)
  let rejectTask: (error: Error) => void = () => {}
  let settled = false
  const promise = new Promise<{ geometry: THREE.BufferGeometry; partCount: number }>((resolve, reject) => {
    rejectTask = reject
    worker.onmessage = (event: MessageEvent<GroupCsgResponse>) => {
      settled = true
      worker.terminate()
      if ("error" in event.data) {
        reject(new Error(event.data.error))
      } else if ("geometry" in event.data) {
        resolve({
          geometry: unpackGeometry(event.data.geometry),
          partCount: event.data.partCount,
        })
      } else {
        reject(new Error("Unexpected geometry worker response."))
      }
    }
    worker.onerror = (event) => {
      settled = true
      worker.terminate()
      reject(new Error(event.message || "Geometry worker failed."))
    }
    worker.postMessage(request, buffers)
  })
  return {
    promise,
    cancel: () => {
      if (settled) return
      settled = true
      worker.terminate()
      const error = new Error("Geometry operation cancelled.")
      error.name = "AbortError"
      rejectTask(error)
    },
  }
}

export function createGroupCsgExportTask(request: Extract<
  GroupCsgRequest,
  { type: "export" }
>): {
  promise: Promise<
    Array<{
      geometry: THREE.BufferGeometry
      name: string
      color: string
    }>
  >
  cancel: () => void
} {
  const worker = new Worker(new URL("./groupCsg.worker.ts", import.meta.url), {
    type: "module",
  })
  const buffers = transferables(request)
  let rejectTask: (error: Error) => void = () => {}
  let settled = false
  const promise = new Promise<
    Array<{
      geometry: THREE.BufferGeometry
      name: string
      color: string
    }>
  >((resolve, reject) => {
    rejectTask = reject
    worker.onmessage = (event: MessageEvent<GroupCsgResponse>) => {
      settled = true
      worker.terminate()
      if ("error" in event.data) {
        reject(new Error(event.data.error))
      } else if ("parts" in event.data) {
        resolve(
          event.data.parts.map((part) => ({
            ...part,
            geometry: unpackGeometry(part.geometry),
          }))
        )
      } else {
        reject(new Error("Unexpected export worker response."))
      }
    }
    worker.onerror = (event) => {
      settled = true
      worker.terminate()
      reject(new Error(event.message || "Geometry export worker failed."))
    }
    worker.postMessage(request, buffers)
  })
  return {
    promise,
    cancel: () => {
      if (settled) return
      settled = true
      worker.terminate()
      const error = new Error("Geometry operation cancelled.")
      error.name = "AbortError"
      rejectTask(error)
    },
  }
}

export type { PackedSceneObject }
