import * as THREE from "three"
import type { BevelClampingWarning } from "./bevelGeometry"
import { BevelModifierEntry, GroupChild, SceneObject } from "../types/editor"
import { recordDiagnosticEvent } from "../utils/diagnostics"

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
  | {
      type: "simplify"
      geometry: GeometryData
      ratio: number
    }
  | {
      type: "hollow"
      geometry: GeometryData
      scale: { sx: number; sy: number; sz: number }
      rot: { x: number; y: number; z: number }
      thicknessMm: number
      openTop: boolean
      openBottom: boolean
      openTopMm: number
      openBottomMm: number
      tryFastCore?: boolean
    }
  | {
      type: "subtract"
      solid: GeometryData
      hole: GeometryData
    }
  | {
      type: "intersect"
      solid: GeometryData
      hole: GeometryData
    }
  | {
      type: "remesh"
      geometry: GeometryData
      scale: { sx: number; sy: number; sz: number }
      targetTriangleLevel: number
      preserveHardEdges: boolean
    }
  | {
      type: "clayPolish"
      geometry: GeometryData
      scale: { sx: number; sy: number; sz: number }
      strength: number
    }
  | {
      type: "symmetrize"
      geometry: GeometryData
      axis: "x" | "y" | "z"
    }
  | {
      type: "mirror"
      geometry: GeometryData
      axis: "x" | "y" | "z"
      recenter: boolean
    }
  | {
      type: "bevel"
      geometry: GeometryData
      scale: { sx: number; sy: number; sz: number }
      entries: BevelModifierEntry[]
    }
  | {
      type: "repairMesh"
      geometry: GeometryData
      scale: { sx: number; sy: number; sz: number }
    }

export type GroupCsgWorkerMessage = {
  id: number
  request: GroupCsgRequest
}

type GroupCsgGeometryResponse = {
  id: number
  geometry: GeometryData
  partCount: number
  bevelWarnings?: BevelClampingWarning[]
}

type GroupCsgExportResponse = {
  id: number
  parts: Array<{
    geometry: GeometryData
    name: string
    color: string
  }>
}

type GroupCsgErrorResponse = {
  id: number
  error: string
}

type GroupCsgProgressResponse = {
  id: number
  progress: number
  stage?: string
  exact?: boolean
}

type GroupCsgWorkerResponse =
  | GroupCsgGeometryResponse
  | GroupCsgExportResponse
  | GroupCsgErrorResponse
  | GroupCsgProgressResponse

type GeometryTaskResult = {
  geometry: THREE.BufferGeometry
  partCount: number
  bevelWarnings?: BevelClampingWarning[]
}

type ExportTaskResult = Array<{
  geometry: THREE.BufferGeometry
  name: string
  color: string
}>

type PendingTask =
  | {
      kind: "geometry"
      resolve: (value: GeometryTaskResult) => void
      reject: (error: Error) => void
      onProgress?: (progress: number, stage?: string, exact?: boolean) => void
    }
  | {
      kind: "export"
      resolve: (value: ExportTaskResult) => void
      reject: (error: Error) => void
      onProgress?: (progress: number, stage?: string, exact?: boolean) => void
    }

type QueuedTask = {
  id: number
  request: GroupCsgRequest
  buffers: Transferable[]
}

let sharedWorker: Worker | null = null
let nextRequestId = 1
let inFlightId: number | null = null
const pendingTasks = new Map<number, PendingTask>()
const taskQueue: QueuedTask[] = []

function ensureGroupCsgWorker(): Worker {
  if (sharedWorker) return sharedWorker

  const worker = new Worker(new URL("./groupCsg.worker.ts", import.meta.url), {
    type: "module",
  })

  worker.onmessage = (event: MessageEvent<GroupCsgWorkerResponse>) => {
    const { id } = event.data
    if ("progress" in event.data) {
      pendingTasks.get(id)?.onProgress?.(event.data.progress, event.data.stage, event.data.exact)
      return
    }
    inFlightId = null
    const task = pendingTasks.get(id)
    if (task) {
      pendingTasks.delete(id)
      if ("error" in event.data) {
        task.reject(new Error(event.data.error))
      } else if ("geometry" in event.data) {
        if (task.kind !== "geometry") {
          task.reject(new Error("Unexpected geometry worker response."))
        } else {
          task.resolve({
            geometry: unpackGeometry(event.data.geometry),
            partCount: event.data.partCount,
            ...(event.data.bevelWarnings
              ? { bevelWarnings: event.data.bevelWarnings }
              : {}),
          })
        }
      } else if ("parts" in event.data) {
        if (task.kind !== "export") {
          task.reject(new Error("Unexpected export worker response."))
        } else {
          task.resolve(
            event.data.parts.map((part) => ({
              ...part,
              geometry: unpackGeometry(part.geometry),
            }))
          )
        }
      } else {
        task.reject(new Error("Unexpected geometry worker response."))
      }
    }
    pumpGroupCsgQueue()
  }

  worker.onerror = (event) => {
    const message = event.message || "Geometry worker failed."
    failActiveWorkerTasks(new Error(message))
    sharedWorker = null
    worker.terminate()
  }

  sharedWorker = worker
  return worker
}

function pumpGroupCsgQueue(): void {
  if (inFlightId !== null || taskQueue.length === 0) return
  const worker = ensureGroupCsgWorker()
  const job = taskQueue.shift()
  if (!job) return
  inFlightId = job.id
  worker.postMessage({ id: job.id, request: job.request }, job.buffers)
}

function failActiveWorkerTasks(error: Error): void {
  if (inFlightId !== null) {
    pendingTasks.get(inFlightId)?.reject(error)
    pendingTasks.delete(inFlightId)
    inFlightId = null
  }
  while (taskQueue.length > 0) {
    const job = taskQueue.shift()
    if (!job) continue
    pendingTasks.get(job.id)?.reject(error)
    pendingTasks.delete(job.id)
  }
}

function rejectCancelledTask(id: number): void {
  const task = pendingTasks.get(id)
  if (!task) return
  pendingTasks.delete(id)
  const error = new Error("Geometry operation cancelled.")
  error.name = "AbortError"
  task.reject(error)
}

function cancelGroupCsgTask(id: number): void {
  recordDiagnosticEvent("worker_cancel")
  const queuedIndex = taskQueue.findIndex((job) => job.id === id)
  if (queuedIndex >= 0) {
    taskQueue.splice(queuedIndex, 1)
    rejectCancelledTask(id)
    return
  }
  if (inFlightId === id) {
    rejectCancelledTask(id)
    inFlightId = null
    if (sharedWorker) {
      sharedWorker.terminate()
      sharedWorker = null
    }
    pumpGroupCsgQueue()
  }
}

function scheduleTask<T extends PendingTask["kind"]>(
  request: GroupCsgRequest,
  kind: T,
  onProgress?: (progress: number, stage?: string, exact?: boolean) => void
): {
  promise: Promise<T extends "export" ? ExportTaskResult : GeometryTaskResult>
  cancel: () => void
} {
  const id = nextRequestId++
  let settled = false
  const promise = new Promise<
    T extends "export" ? ExportTaskResult : GeometryTaskResult
  >((resolve, reject) => {
    pendingTasks.set(id, {
      kind,
      onProgress,
      resolve: (value: GeometryTaskResult | ExportTaskResult) => {
        if (settled) return
        settled = true
        resolve(value as T extends "export" ? ExportTaskResult : GeometryTaskResult)
      },
      reject: (error) => {
        if (settled) return
        settled = true
        reject(error)
      },
    } as PendingTask)
    taskQueue.push({
      id,
      request,
      buffers: transferables(request),
    })
    pumpGroupCsgQueue()
  })

  return {
    promise,
    cancel: () => {
      if (settled) return
      cancelGroupCsgTask(id)
    },
  }
}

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

function transferables(request: GroupCsgRequest): Transferable[] {
  const geometries =
    request.type === "update"
      ? [...request.solids, ...request.holes].map((item) => item.geometry)
      : request.type === "simplify" ||
          request.type === "hollow" ||
          request.type === "remesh" ||
          request.type === "clayPolish" ||
          request.type === "symmetrize" ||
          request.type === "mirror" ||
          request.type === "bevel" ||
          request.type === "repairMesh"
        ? [request.geometry]
        : request.type === "subtract"
          ? [request.solid, request.hole]
          : "objects" in request && Array.isArray(request.objects)
            ? request.objects.flatMap((object) => [
                object.geometry,
                ...(object.groupChildren || []).map((child) => child.geometry),
              ])
            : []
  return geometries.flatMap((geometry) => [
    geometry.position.buffer,
    ...(geometry.index ? [geometry.index.buffer] : []),
    ...(geometry.normal ? [geometry.normal.buffer] : []),
    ...(geometry.color ? [geometry.color.buffer] : []),
  ])
}

export function createGroupCsgTask(
  request: Exclude<GroupCsgRequest, { type: "export" }>,
  onProgress?: (progress: number, stage?: string, exact?: boolean) => void
): {
  promise: Promise<GeometryTaskResult>
  cancel: () => void
} {
  return scheduleTask(request, "geometry", onProgress)
}

export function createGroupCsgExportTask(
  request: Extract<GroupCsgRequest, { type: "export" }>,
  onProgress?: (progress: number, stage?: string, exact?: boolean) => void
): {
  promise: Promise<ExportTaskResult>
  cancel: () => void
} {
  return scheduleTask(request, "export", onProgress)
}

export type { PackedSceneObject }