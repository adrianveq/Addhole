import * as THREE from "three"
import type { BevelClampingWarning } from "./bevelGeometry"
import { BevelModifierEntry, GroupChild, SceneObject } from "../types/editor"
import { recordDiagnosticEvent } from "../utils/diagnostics"

import {
  GeometryData,
  PackedSceneObject,
  packGeometry,
  packSceneObject,
  unpackGeometry,
} from "./geometryTransfer"

export type { GeometryData, PackedSceneObject }
export { packGeometry, packSceneObject, unpackGeometry }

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
      type: "subtractSplit"
      solid: GeometryData
      hole: GeometryData
    }
  | {
      type: "intersect"
      solid: GeometryData
      hole: GeometryData
    }
  | {
      type: "union"
      solidA: GeometryData
      solidB: GeometryData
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
    groupId?: string
    groupName?: string
  }>
}

type GroupCsgSplitResponse = {
  id: number
  splitParts: GeometryData[]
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
  | GroupCsgSplitResponse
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
  groupId?: string
  groupName?: string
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
  | {
      kind: "split"
      resolve: (value: THREE.BufferGeometry[]) => void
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
    if (sharedWorker !== worker) return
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
      } else if ("splitParts" in event.data) {
        if (task.kind !== "split") {
          task.reject(new Error("Unexpected split worker response."))
        } else {
          task.resolve(event.data.splitParts.map((part) => unpackGeometry(part)))
        }
      } else {
        task.reject(new Error("Unexpected geometry worker response."))
      }
    }
    pumpGroupCsgQueue()
  }

  worker.onmessageerror = () => {
    if (sharedWorker !== worker) return
    failActiveWorkerTasks(new Error("Geometry worker response could not be deserialized."))
    sharedWorker = null
    worker.terminate()
  }

  worker.onerror = (event) => {
    if (sharedWorker !== worker) return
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
  try {
    worker.postMessage({ id: job.id, request: job.request }, job.buffers)
  } catch (error) {
    inFlightId = null
    const task = pendingTasks.get(job.id)
    if (task) {
      pendingTasks.delete(job.id)
      task.reject(error instanceof Error ? error : new Error(String(error)))
    }
    pumpGroupCsgQueue()
  }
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

type TaskResultFor<T extends PendingTask["kind"]> = T extends "export"
  ? ExportTaskResult
  : T extends "split"
    ? THREE.BufferGeometry[]
    : GeometryTaskResult

function scheduleTask<T extends PendingTask["kind"]>(
  request: GroupCsgRequest,
  kind: T,
  onProgress?: (progress: number, stage?: string, exact?: boolean) => void
): {
  promise: Promise<TaskResultFor<T>>
  cancel: () => void
} {
  const id = nextRequestId++
  let settled = false
  const promise = new Promise<TaskResultFor<T>>((resolve, reject) => {
    pendingTasks.set(id, {
      kind,
      onProgress,
      resolve: (value: GeometryTaskResult | ExportTaskResult | THREE.BufferGeometry[]) => {
        if (settled) return
        settled = true
        resolve(value as TaskResultFor<T>)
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
        : request.type === "subtract" ||
            request.type === "subtractSplit" ||
            request.type === "intersect"
          ? [request.solid, request.hole]
          : request.type === "union"
            ? [request.solidA, request.solidB]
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
  request: Exclude<GroupCsgRequest, { type: "export" | "subtractSplit" }>,
  onProgress?: (progress: number, stage?: string, exact?: boolean) => void
): {
  promise: Promise<GeometryTaskResult>
  cancel: () => void
} {
  return scheduleTask(request, "geometry", onProgress)
}

export function createGroupCsgSplitTask(
  request: Extract<GroupCsgRequest, { type: "subtractSplit" }>,
  onProgress?: (progress: number, stage?: string, exact?: boolean) => void
): {
  promise: Promise<THREE.BufferGeometry[]>
  cancel: () => void
} {
  return scheduleTask(request, "split", onProgress)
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