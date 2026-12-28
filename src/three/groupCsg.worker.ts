import * as THREE from "three"
import {
  GroupCsgRequest,
  GroupCsgWorkerMessage,
  GeometryData,
  PackedSceneObject,
} from "./groupCsgWorker"
import {
  applyHollowModifier,
  buildBakedExportParts,
  buildCleanSolidGeometry,
  clayPolishObject,
  evaluateAssemblyCsg,
  evaluateCsgGroup,
  findConnectedComponents,
  getManifoldApi,
  ensureManifoldReady,
  intersectKeepingVoids,
  mirrorBufferGeometry,
  remeshObject,
  simplifyBufferGeometry,
  subtractKeepingVoids,
  symmetrizeBufferGeometry,
} from "./geometryOps"
import { applyBevelToGeometry, type BevelClampingWarning } from "./bevelGeometry"
import { tryFastWatertightRepair, preserveWatertight } from "./meshWatertight"

type GroupCsgResponse =
  | {
      id: number
      geometry: GeometryData
      partCount: number
      bevelWarnings?: BevelClampingWarning[]
    }
  | {
      id: number
      parts: Array<{
        geometry: GeometryData
        name: string
        color: string
      }>
    }
  | { id: number; error: string }
  | { id: number; progress: number; stage?: string; exact?: boolean }

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<GroupCsgWorkerMessage>) => void) | null
  postMessage: (message: GroupCsgResponse, transfer: Transferable[]) => void
}

function unpackGeometry(data: GeometryData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.BufferAttribute(data.position, 3))
  if (data.index) geometry.setIndex(new THREE.BufferAttribute(data.index, 1))
  if (data.normal) geometry.setAttribute("normal", new THREE.BufferAttribute(data.normal, 3))
  if (data.color) geometry.setAttribute("color", new THREE.BufferAttribute(data.color, 3))
  if (!data.normal) geometry.computeVertexNormals()
  return geometry
}

function unpackSceneObject(object: PackedSceneObject) {
  return {
    ...object,
    geometry: unpackGeometry(object.geometry),
    groupChildren: object.groupChildren?.map((child) => ({
      ...child,
      geometry: unpackGeometry(child.geometry),
    })),
  }
}

function packGeometry(geometry: THREE.BufferGeometry): GeometryData {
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

function postProgress(id: number, progress: number, stage?: string, exact?: boolean): void {
  workerScope.postMessage({ id, progress, stage, exact }, [])
}

function postGeometry(
  id: number,
  geometry: THREE.BufferGeometry,
  extra?: { bevelWarnings?: BevelClampingWarning[] }
): void {
  const data = packGeometry(geometry)
  workerScope.postMessage(
    {
      id,
      geometry: data,
      partCount: findConnectedComponents(geometry).length,
      ...(extra?.bevelWarnings ? { bevelWarnings: extra.bevelWarnings } : {}),
    },
    [
      data.position.buffer,
      ...(data.index ? [data.index.buffer] : []),
      ...(data.normal ? [data.normal.buffer] : []),
      ...(data.color ? [data.color.buffer] : []),
    ]
  )
}

workerScope.onmessage = async (event) => {
  const { id, request } = event.data
  try {
    postProgress(id, 0.08)
    await ensureManifoldReady()
    if (request.type === "simplify") {
      postProgress(id, 0.08, "Preparing mesh", true)
      const unpacked = unpackGeometry(request.geometry)
      const simplified = simplifyBufferGeometry(unpacked, request.ratio, (p, stage) => {
        postProgress(id, 0.08 + p * 0.87, stage, true)
      })
      unpacked.dispose()
      postProgress(id, 0.96, "Finalizing", true)
      postGeometry(id, simplified)
      simplified.dispose()
      return
    }
    if (request.type === "hollow") {
      postProgress(id, 0.2)
      const unpacked = unpackGeometry(request.geometry)
      const result = applyHollowModifier(
        {
          id: "hollow_worker",
          name: "hollow_worker",
          color: "#E2E8F0",
          opacity: 1,
          isHole: false,
          partCount: 1,
          visible: true,
          geometry: unpacked,
          baseDim: { x: 2, y: 2, z: 2 },
          scale: request.scale,
          pos: { x: 0, y: 0, z: 0 },
          rot: request.rot,
          primitiveKind: request.tryFastCore ? "box" : undefined,
        },
        request.thicknessMm,
        request.openTop,
        request.openBottom,
        request.openTopMm,
        request.openBottomMm
      )
      unpacked.dispose()
      if (result.error) {
        throw new Error(result.error)
      }
      postProgress(id, 0.9)
      postGeometry(id, result.object.geometry)
      result.object.geometry.dispose()
      return
    }
    if (request.type === "remesh") {
      postProgress(id, 0.2)
      const unpacked = unpackGeometry(request.geometry)
      const result = remeshObject(
        {
          id: "remesh_worker",
          name: "remesh_worker",
          color: "#E2E8F0",
          opacity: 1,
          isHole: false,
          partCount: 1,
          visible: true,
          geometry: unpacked,
          baseDim: { x: 2, y: 2, z: 2 },
          scale: request.scale,
          pos: { x: 0, y: 0, z: 0 },
          rot: { x: 0, y: 0, z: 0 },
        },
        request.targetTriangleLevel,
        request.preserveHardEdges
      )
      unpacked.dispose()
      postProgress(id, 0.9)
      postGeometry(id, result.geometry)
      result.geometry.dispose()
      return
    }
    if (request.type === "clayPolish") {
      postProgress(id, 0.2)
      const unpacked = unpackGeometry(request.geometry)
      const result = clayPolishObject(
        {
          id: "polish_worker",
          name: "polish_worker",
          color: "#E2E8F0",
          opacity: 1,
          isHole: false,
          partCount: 1,
          visible: true,
          geometry: unpacked,
          baseDim: { x: 2, y: 2, z: 2 },
          scale: request.scale,
          pos: { x: 0, y: 0, z: 0 },
          rot: { x: 0, y: 0, z: 0 },
        },
        request.strength
      )
      unpacked.dispose()
      postProgress(id, 0.9)
      postGeometry(id, result.geometry)
      result.geometry.dispose()
      return
    }
    if (request.type === "symmetrize") {
      postProgress(id, 0.25)
      const unpacked = unpackGeometry(request.geometry)
      const result = symmetrizeBufferGeometry(unpacked, request.axis)
      unpacked.dispose()
      postProgress(id, 0.9)
      postGeometry(id, result)
      result.dispose()
      return
    }
    if (request.type === "mirror") {
      postProgress(id, 0.25)
      const unpacked = unpackGeometry(request.geometry)
      const result = preserveWatertight(
        unpacked,
        mirrorBufferGeometry(unpacked, request.axis, request.recenter)
      )
      unpacked.dispose()
      postProgress(id, 0.9)
      postGeometry(id, result)
      result.dispose()
      return
    }
    if (request.type === "bevel") {
      postProgress(id, 0.2)
      const unpacked = unpackGeometry(request.geometry)
      try {
        const result = applyBevelToGeometry(unpacked, request.scale, request.entries)
        postProgress(id, 0.9)
        postGeometry(id, result.geometry, { bevelWarnings: result.warnings })
        result.geometry.dispose()
      } finally {
        unpacked.dispose()
      }
      return
    }
    if (request.type === "repairMesh") {
      postProgress(id, 0.2, "Analyzing topology")
      const unpacked = unpackGeometry(request.geometry)
      try {
        const result = tryFastWatertightRepair(unpacked, {
          manifoldApi: getManifoldApi(),
          allowPartial: true,
        })
        if (!result.repaired && !result.report.isWatertight) {
          const r = result.report
          throw new Error(
            `Could not close mesh without altering geometry (open: ${r.openEdgeCount}, non-manifold: ${r.nonManifoldEdgeCount}, duplicates: ${r.duplicateTriCount}, winding: ${r.windingMismatchCount}, tris: ${r.triCount}).`
          )
        }
        postProgress(id, 0.92, result.report.isWatertight ? "Repaired" : "Partially repaired")
        postGeometry(id, result.geometry)
        if (result.geometry !== unpacked) result.geometry.dispose()
      } finally {
        unpacked.dispose()
      }
      return
    }
    if (request.type === "subtract" || request.type === "intersect") {
      postProgress(id, 0.25)
      const solid = unpackGeometry(request.solid)
      const hole = unpackGeometry(request.hole)
      try {
        const result =
          request.type === "intersect"
            ? intersectKeepingVoids(solid, hole)
            : subtractKeepingVoids(solid, [{ geometry: hole }])
        postProgress(id, 0.9)
        postGeometry(id, result)
        result.dispose()
      } finally {
        solid.dispose()
        hole.dispose()
      }
      return
    }
    if (request.type === "update") {
      postProgress(id, 0.25)
      const result = evaluateCsgGroup(
        request.solids.map((item) => ({
          ...item,
          geometry: unpackGeometry(item.geometry),
        })),
        request.holes.map((item) => ({
          geometry: unpackGeometry(item.geometry),
        }))
      )
      postProgress(id, 0.9)
      postGeometry(id, result)
      return
    }

    postProgress(id, 0.18)
    const objects = request.objects.map(unpackSceneObject)
    if (request.type === "export") {
      postProgress(id, 0.3)
      const roots = request.objectIds
        .map((id) => objects.find((object) => object.id === id))
        .filter((object): object is NonNullable<typeof object> => Boolean(object))
      const parts = buildBakedExportParts(objects, roots).map((part) => ({
        ...part,
        geometry: packGeometry(part.geometry),
      }))
      postProgress(id, 0.92)
      workerScope.postMessage(
        { id, parts },
        parts.flatMap((part) => [
          part.geometry.position.buffer,
          ...(part.geometry.index ? [part.geometry.index.buffer] : []),
          ...(part.geometry.normal ? [part.geometry.normal.buffer] : []),
          ...(part.geometry.color ? [part.geometry.color.buffer] : []),
        ])
      )
      return
    }

    const group = objects.find((object) => object.id === request.groupId)
    if (!group) throw new Error("Group no longer exists.")
    if (request.type === "assembly") {
      postProgress(id, 0.3)
      const result = evaluateAssemblyCsg(objects, group)
      if (!result) throw new Error("Assembly has no visible solids.")
      postProgress(id, 0.9)
      postGeometry(id, result)
      return
    }
    postProgress(id, 0.3)
    const result = buildCleanSolidGeometry(group, objects)
    postProgress(id, 0.9)
    postGeometry(id, result)
  } catch (error) {
    workerScope.postMessage(
      {
        id,
        error: error instanceof Error ? error.message : "Geometry operation failed.",
      },
      []
    )
  }
}
