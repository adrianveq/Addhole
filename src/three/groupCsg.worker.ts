import * as THREE from "three"
import { GroupCsgRequest, GroupCsgWorkerMessage } from "./groupCsgWorker"
import {
  GeometryData,
  packGeometry,
  unpackGeometry,
  unpackSceneObject,
} from "./geometryTransfer"
import {
  applyHollowModifier,
  buildBakedExportParts,
  buildCleanSolidGeometry,
  clayPolishObject,
  connectedComponentCount,
  evaluateAssemblyCsg,
  evaluateCsgGroup,
  getManifoldApi,
  ensureManifoldReady,
  intersectKeepingVoids,
  mirrorBufferGeometry,
  remeshObject,
  simplifyBufferGeometry,
  splitGeometryIntoParts,
  subtractKeepingVoids,
  symmetrizeBufferGeometry,
  unionKeepingVoids,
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
        groupId?: string
        groupName?: string
      }>
    }
  | { id: number; splitParts: GeometryData[] }
  | { id: number; error: string }
  | { id: number; progress: number; stage?: string; exact?: boolean }

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<GroupCsgWorkerMessage>) => void) | null
  postMessage: (message: GroupCsgResponse, transfer: Transferable[]) => void
}

function postProgress(id: number, progress: number, stage?: string, exact?: boolean): void {
  workerScope.postMessage({ id, progress, stage, exact }, [])
}

function disposeSceneObjects(
  objects: Array<{
    geometry: THREE.BufferGeometry
    groupChildren?: Array<{ geometry: THREE.BufferGeometry }>
  }>
): void {
  const seen = new Set<THREE.BufferGeometry>()
  for (const obj of objects) {
    if (!seen.has(obj.geometry)) {
      seen.add(obj.geometry)
      obj.geometry.dispose()
    }
    if (obj.groupChildren) {
      for (const child of obj.groupChildren) {
        if (!seen.has(child.geometry)) {
          seen.add(child.geometry)
          child.geometry.dispose()
        }
      }
    }
  }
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
      partCount: connectedComponentCount(geometry),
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
      try {
        const simplified = simplifyBufferGeometry(unpacked, request.ratio, (p, stage) => {
          postProgress(id, 0.08 + p * 0.87, stage, true)
        })
        postProgress(id, 0.96, "Finalizing", true)
        postGeometry(id, simplified)
        if (simplified !== unpacked) simplified.dispose()
      } finally {
        unpacked.dispose()
      }
      return
    }
    if (request.type === "hollow") {
      postProgress(id, 0.2)
      const unpacked = unpackGeometry(request.geometry)
      try {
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
          request.openBottomMm,
          { allowFastCore: request.tryFastCore }
        )
        if (result.error) {
          if (result.object.geometry !== unpacked) result.object.geometry.dispose()
          throw new Error(result.error)
        }
        postProgress(id, 0.9)
        postGeometry(id, result.object.geometry)
        if (result.object.geometry !== unpacked) result.object.geometry.dispose()
      } finally {
        unpacked.dispose()
      }
      return
    }
    if (request.type === "remesh") {
      postProgress(id, 0.2)
      const unpacked = unpackGeometry(request.geometry)
      try {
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
        postProgress(id, 0.9)
        postGeometry(id, result.geometry)
        if (result.geometry !== unpacked) result.geometry.dispose()
      } finally {
        unpacked.dispose()
      }
      return
    }
    if (request.type === "clayPolish") {
      postProgress(id, 0.2)
      const unpacked = unpackGeometry(request.geometry)
      try {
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
        postProgress(id, 0.9)
        postGeometry(id, result.geometry)
        if (result.geometry !== unpacked) result.geometry.dispose()
      } finally {
        unpacked.dispose()
      }
      return
    }
    if (request.type === "symmetrize") {
      postProgress(id, 0.25)
      const unpacked = unpackGeometry(request.geometry)
      try {
        const result = symmetrizeBufferGeometry(unpacked, request.axis)
        postProgress(id, 0.9)
        postGeometry(id, result)
        if (result !== unpacked) result.dispose()
      } finally {
        unpacked.dispose()
      }
      return
    }
    if (request.type === "mirror") {
      postProgress(id, 0.25)
      const unpacked = unpackGeometry(request.geometry)
      try {
        const mirrored = mirrorBufferGeometry(unpacked, request.axis, request.recenter)
        const result = preserveWatertight(unpacked, mirrored)
        if (mirrored !== result && mirrored !== unpacked) mirrored.dispose()
        postProgress(id, 0.9)
        postGeometry(id, result)
        if (result !== unpacked) result.dispose()
      } finally {
        unpacked.dispose()
      }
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
    if (request.type === "subtractSplit") {
      postProgress(id, 0.25)
      const solid = unpackGeometry(request.solid)
      const hole = unpackGeometry(request.hole)
      try {
        const result = subtractKeepingVoids(solid, [{ geometry: hole }])
        const parts = splitGeometryIntoParts(result)
        postProgress(id, 0.9)
        if (parts.length < 2) {
          for (const p of parts) {
            if (p !== result) p.dispose()
          }
          result.dispose()
          workerScope.postMessage({ id, splitParts: [] }, [])
        } else {
          const packed = parts.map((p) => packGeometry(p))
          const transfer = packed.flatMap((data) => [
            data.position.buffer,
            ...(data.index ? [data.index.buffer] : []),
            ...(data.normal ? [data.normal.buffer] : []),
            ...(data.color ? [data.color.buffer] : []),
          ])
          for (const p of parts) {
            if (p !== result) p.dispose()
          }
          result.dispose()
          workerScope.postMessage({ id, splitParts: packed }, transfer)
        }
      } finally {
        solid.dispose()
        hole.dispose()
      }
      return
    }
    if (request.type === "union") {
      postProgress(id, 0.25)
      const solidA = unpackGeometry(request.solidA)
      const solidB = unpackGeometry(request.solidB)
      try {
        const raw = unionKeepingVoids(solidA, solidB)
        const repaired = tryFastWatertightRepair(raw, { manifoldApi: getManifoldApi() })
        const result = repaired.repaired && repaired.geometry !== raw ? repaired.geometry : raw
        if (result !== raw) raw.dispose()
        postProgress(id, 0.9)
        postGeometry(id, result)
        result.dispose()
      } finally {
        solidA.dispose()
        solidB.dispose()
      }
      return
    }
    if (request.type === "subtract" || request.type === "intersect") {
      postProgress(id, 0.25)
      const solid = unpackGeometry(request.solid)
      const hole = unpackGeometry(request.hole)
      try {
        const raw =
          request.type === "intersect"
            ? intersectKeepingVoids(solid, hole)
            : subtractKeepingVoids(solid, [{ geometry: hole }])
        const repaired = tryFastWatertightRepair(raw, { manifoldApi: getManifoldApi() })
        const result = repaired.repaired && repaired.geometry !== raw ? repaired.geometry : raw
        if (result !== raw) raw.dispose()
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
      const solids = request.solids.map((item) => ({
        ...item,
        geometry: unpackGeometry(item.geometry),
      }))
      const holes = request.holes.map((item) => ({
        geometry: unpackGeometry(item.geometry),
      }))
      try {
        const result = evaluateCsgGroup(solids, holes)
        postProgress(id, 0.9)
        postGeometry(id, result)
        result.dispose()
      } finally {
        for (const s of solids) s.geometry.dispose()
        for (const h of holes) h.geometry.dispose()
      }
      return
    }

    postProgress(id, 0.18)
    const objects = request.objects.map(unpackSceneObject)
    try {
      if (request.type === "export") {
        postProgress(id, 0.3)
        const roots = request.objectIds
          .map((objId) => objects.find((object) => object.id === objId))
          .filter((object): object is NonNullable<typeof object> => Boolean(object))
        const parts = buildBakedExportParts(objects, roots).map((part) => {
          const packed = packGeometry(part.geometry)
          part.geometry.dispose()
          return {
            ...part,
            geometry: packed,
          }
        })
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
        result.dispose()
        return
      }
      postProgress(id, 0.3)
      const result = buildCleanSolidGeometry(group, objects)
      postProgress(id, 0.9)
      postGeometry(id, result)
      result.dispose()
    } finally {
      disposeSceneObjects(objects)
    }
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
