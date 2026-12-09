import * as THREE from "three"
import { IDB_NAME, IDB_STORE } from "../constants/editorConfig"
import {
  PlateAxisVisibility,
  SceneObject,
  TEXT_FONT_IDS,
  TextFontId,
} from "../types/editor"
import { findConnectedComponents } from "../three/geometryOps"
import { uid } from "./format"

export function serializeGeometry(geom: THREE.BufferGeometry, binary = false): number[] | Float32Array {
  const ni = geom.index ? geom.toNonIndexed() : geom
  const arr = ni.attributes.position.array as Float32Array
  const res = binary ? new Float32Array(arr) : Array.from(arr)
  if (ni !== geom) ni.dispose()
  return res
}

export function deserializeGeometry(coords: number[] | Float32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  const safeCoords = coords.length - (coords.length % 3)
  const arr = coords.length === safeCoords ? coords : coords.slice(0, safeCoords)
  g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3))
  g.computeVertexNormals()
  return g
}

function sanitizeObjectTree(objects: SceneObject[]): SceneObject[] {
  const reservedIds = new Set(
    objects.map((object) => object.id).filter((id) => typeof id === "string")
  )
  const usedIds = new Set<string>()
  const firstIdBySourceId = new Map<string, string>()
  const uniqueObjects = objects.map((object) => {
    const sourceId = typeof object.id === "string" ? object.id : ""
    let id = sourceId
    if (!id || usedIds.has(id)) {
      do {
        id = uid()
      } while (reservedIds.has(id) || usedIds.has(id))
    } else {
      firstIdBySourceId.set(sourceId, id)
    }
    usedIds.add(id)
    return { ...object, id }
  })

  const objectsById = new Map(uniqueObjects.map((object) => [object.id, object]))
  for (const object of uniqueObjects) {
    const parentId =
      typeof object.parentId === "string"
        ? firstIdBySourceId.get(object.parentId)
        : undefined
    const parent = parentId ? objectsById.get(parentId) : undefined
    object.parentId = parent?.isAssembly ? parent.id : null
  }

  const resolved = new Set<string>()
  for (const start of uniqueObjects) {
    if (resolved.has(start.id)) continue
    const path: SceneObject[] = []
    const pathIndexes = new Map<string, number>()
    let current: SceneObject | undefined = start
    while (current && !resolved.has(current.id)) {
      if (pathIndexes.has(current.id)) {
        path[path.length - 1].parentId = null
        break
      }
      pathIndexes.set(current.id, path.length)
      path.push(current)
      current = current.parentId
        ? objectsById.get(current.parentId)
        : undefined
    }
    for (const object of path) resolved.add(object.id)
  }

  return uniqueObjects
}

function serializeVertexColors(geom: THREE.BufferGeometry, binary = false): number[] | Float32Array | undefined {
  const nonIndexed = geom.index ? geom.toNonIndexed() : geom
  const colors = nonIndexed.getAttribute("color")
  const result = colors
    ? binary
      ? new Float32Array(colors.array as Float32Array)
      : Array.from(colors.array)
    : undefined
  if (nonIndexed !== geom) nonIndexed.dispose()
  return result
}

function deserializeGeometryWithColors(
  coords: number[] | Float32Array,
  colors?: number[] | Float32Array
): THREE.BufferGeometry {
  const geometry = deserializeGeometry(coords)
  if (colors && colors.length >= geometry.attributes.position.count * 3) {
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
  }
  return geometry
}

export function serializeProjectPayload(
  objects: SceneObject[],
  gridSizeCm: number,
  gridStepCm: number,
  plateName = "Plate",
  plateAxes: PlateAxisVisibility = { x: true, y: true, z: true },
  binary = false
) {
  return {
    format: "adivi-3d-project",
    version: 2,
    savedAt: new Date().toISOString(),
    plate: { name: plateName, gridSizeCm, gridStepCm, axes: plateAxes },
    objects: objects.map((o) => ({
      id: o.id,
      name: o.name,
      color: o.color,
      opacity: o.opacity ?? 1,
      isHole: Boolean(o.isHole),
      partCount: o.partCount || 1,
      visible: o.visible !== false,
      scale: { ...o.scale },
      pos: { ...o.pos },
      rot: { ...o.rot },
      transformHome: o.transformHome ? { ...o.transformHome, scale: { ...o.transformHome.scale }, pos: { ...o.transformHome.pos }, rot: { ...o.transformHome.rot } } : undefined,
      baseDim: { ...o.baseDim },
      primitiveKind: o.primitiveKind,
      pipeDimensions: o.pipeDimensions ? { ...o.pipeDimensions } : undefined,
      torusDimensions: o.torusDimensions ? { ...o.torusDimensions } : undefined,
      prismWalls: o.prismWalls,
      vectorData: o.vectorData
        ? {
            ...o.vectorData,
            points: o.vectorData.points.map((point) => ({ ...point })),
          }
        : undefined,
      textData: o.textData ? { ...o.textData } : undefined,
      edgeTreatment: o.edgeTreatment,
      edgeSizeMm: o.edgeSizeMm,
      boxEdgeTreatment: o.boxEdgeTreatment,
      boxEdgeSizeMm: o.boxEdgeSizeMm,
      cylinderEdgeTreatment: o.cylinderEdgeTreatment,
      cylinderEdgeSizeMm: o.cylinderEdgeSizeMm,
      inflateMm: o.inflateMm,
      inflateBaseCoords: o.inflateBaseGeometry
        ? serializeGeometry(o.inflateBaseGeometry, binary)
        : undefined,
      inflateBaseVertexColors: o.inflateBaseGeometry
        ? serializeVertexColors(o.inflateBaseGeometry, binary)
        : undefined,
      hollowMm: o.hollowMm,
      hollowOpenTop: o.hollowOpenTop,
      hollowOpenBottom: o.hollowOpenBottom,
      hollowBaseCoords: o.hollowBaseGeometry
        ? serializeGeometry(o.hollowBaseGeometry, binary)
        : undefined,
      hollowBaseVertexColors: o.hollowBaseGeometry
        ? serializeVertexColors(o.hollowBaseGeometry, binary)
        : undefined,
      parentId: o.parentId ?? null,
      isAssembly: o.isAssembly || undefined,
      type: o.type,
      groupOriginWorld: o.groupOriginWorld ? { ...o.groupOriginWorld } : undefined,
      coords: serializeGeometry(o.geometry, binary),
      vertexColors: serializeVertexColors(o.geometry, binary),
      groupChildren: o.groupChildren
        ? o.groupChildren.map((c) => ({
            name: c.name,
            color: c.color,
            opacity: c.opacity ?? 1,
            isHole: Boolean(c.isHole),
            visible: c.visible !== false,
            coords: serializeGeometry(c.geometry, binary),
            vertexColors: serializeVertexColors(c.geometry, binary),
          }))
        : undefined,
    })),
  }
}

function finiteNum(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function sanitizeVec3(raw: any, fallback = 0) {
  return {
    x: finiteNum(raw?.x, fallback),
    y: finiteNum(raw?.y, fallback),
    z: finiteNum(raw?.z, fallback),
  }
}

function sanitizeScale3(raw: any) {
  const sx = finiteNum(raw?.sx, 1)
  const sy = finiteNum(raw?.sy, 1)
  const sz = finiteNum(raw?.sz, 1)
  return {
    sx: Math.abs(sx) > 1e-6 ? sx : 1,
    sy: Math.abs(sy) > 1e-6 ? sy : 1,
    sz: Math.abs(sz) > 1e-6 ? sz : 1,
  }
}

export function deserializeProjectPayload(data: any): {
  objects: SceneObject[]
  gridSizeCm: number
  gridStepCm: number
  plateName: string
  plateAxes: PlateAxisVisibility
} {
  if (!data || !Array.isArray(data.objects)) {
    throw new Error("Invalid .adiv project file")
  }
  const objects = data.objects.map((raw: any) => {
    const geometry = deserializeGeometryWithColors(
      raw.coords || [],
      raw.vertexColors
    )
    return {
      id: raw.id || uid(),
      name: raw.name || "Object",
      color: raw.color || "#E2E8F0",
      opacity: raw.opacity ?? 1,
      isHole: Boolean(raw.isHole),
      partCount: raw.partCount || findConnectedComponents(geometry).length,
      visible: raw.visible !== false,
      geometry,
      primitiveKind: raw.primitiveKind,
      pipeDimensions: raw.pipeDimensions
        ? {
            outerDiameterMm: raw.pipeDimensions.outerDiameterMm,
            holeDiameterMm: raw.pipeDimensions.holeDiameterMm,
          }
        : undefined,
      torusDimensions: raw.torusDimensions
        ? {
            outerDiameterMm: raw.torusDimensions.outerDiameterMm,
            holeDiameterMm: raw.torusDimensions.holeDiameterMm,
          }
        : undefined,
      prismWalls: raw.prismWalls,
      vectorData: raw.vectorData
        ? {
            points: (raw.vectorData.points || []).map((point: { x: number; y: number; z: number }) => ({ ...point })),
            style: raw.vectorData.style === "outline" ? "outline" : "fill",
            borderWidthMm: Number(raw.vectorData.borderWidthMm) || 2,
            borderAlignment:
              raw.vectorData.borderAlignment === "inside" ||
              raw.vectorData.borderAlignment === "outside"
                ? raw.vectorData.borderAlignment
                : "center",
            heightMm: Number(raw.vectorData.heightMm) || 10,
            widthMm: Number(raw.vectorData.widthMm) || 50,
            height2dMm: Number(raw.vectorData.height2dMm) || 50,
          }
        : undefined,
      textData: raw.textData
        ? {
            content:
              typeof raw.textData.content === "string"
                ? raw.textData.content
                : "Text",
            fontId:
              typeof raw.textData.fontId === "string" &&
              TEXT_FONT_IDS.has(raw.textData.fontId as TextFontId)
                ? (raw.textData.fontId as TextFontId)
                : "lato_bold",
            sizeMm: Number(raw.textData.sizeMm) || 20,
            heightMm: Number(raw.textData.heightMm) || 5,
          }
        : undefined,
      edgeTreatment: raw.edgeTreatment,
      edgeSizeMm: raw.edgeSizeMm,
      boxEdgeTreatment: raw.boxEdgeTreatment,
      boxEdgeSizeMm: raw.boxEdgeSizeMm,
      cylinderEdgeTreatment: raw.cylinderEdgeTreatment,
      cylinderEdgeSizeMm: raw.cylinderEdgeSizeMm,
      inflateMm:
        typeof raw.inflateMm === "number" && Math.abs(raw.inflateMm) >= 1e-6
          ? raw.inflateMm
          : undefined,
      inflateBaseGeometry:
        Array.isArray(raw.inflateBaseCoords) || raw.inflateBaseCoords instanceof Float32Array
          ? deserializeGeometryWithColors(
              raw.inflateBaseCoords,
              raw.inflateBaseVertexColors
            )
          : undefined,
      hollowMm:
        typeof raw.hollowMm === "number" && raw.hollowMm >= 0.05
          ? raw.hollowMm
          : undefined,
      hollowOpenTop: raw.hollowOpenTop ? true : undefined,
      hollowOpenBottom: raw.hollowOpenBottom ? true : undefined,
      hollowBaseGeometry:
        Array.isArray(raw.hollowBaseCoords) || raw.hollowBaseCoords instanceof Float32Array
          ? deserializeGeometryWithColors(
              raw.hollowBaseCoords,
              raw.hollowBaseVertexColors
            )
          : undefined,
      baseDim: {
        x: Math.max(0.01, finiteNum(raw.baseDim?.x, 2)),
        y: Math.max(0.01, finiteNum(raw.baseDim?.y, 2)),
        z: Math.max(0.01, finiteNum(raw.baseDim?.z, 2)),
      },
      scale: sanitizeScale3(raw.scale),
      pos: sanitizeVec3(raw.pos, 0),
      rot: sanitizeVec3(raw.rot, 0),
      transformHome: raw.transformHome
        ? {
            scale: sanitizeScale3(raw.transformHome.scale),
            pos: sanitizeVec3(raw.transformHome.pos, 0),
            rot: sanitizeVec3(raw.transformHome.rot, 0),
          }
        : undefined,
      parentId: typeof raw.parentId === "string" ? raw.parentId : null,
      isAssembly: Boolean(raw.isAssembly) || undefined,
      type: raw.type,
      groupOriginWorld: raw.groupOriginWorld,
      groupChildren: raw.groupChildren
        ? raw.groupChildren.map((c: any) => ({
            name: c.name,
            color: c.color,
            opacity: c.opacity ?? 1,
            isHole: Boolean(c.isHole),
            visible: c.visible !== false,
            geometry: deserializeGeometryWithColors(
              c.coords || [],
              c.vertexColors
            ),
          }))
        : undefined,
    }
  })
  return {
    objects: sanitizeObjectTree(objects),
    gridSizeCm: data.plate?.gridSizeCm || 20,
    gridStepCm: data.plate?.gridStepCm || 5,
    plateAxes: {
      x: data.plate?.axes?.x !== false,
      y: data.plate?.axes?.y !== false,
      z: data.plate?.axes?.z !== false,
    },
    plateName:
      typeof data.plate?.name === "string" && data.plate.name.trim()
        ? data.plate.name.trim() === "Plate 1"
          ? "Plate"
          : data.plate.name.trim()
        : "Plate",
  }
}

async function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(IDB_STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveAutosaveToIdb(payload: any): Promise<void> {
  try {
    const db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite")
      tx.objectStore(IDB_STORE).put(payload, "latest")
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export async function loadAutosaveFromIdb(): Promise<any | null> {
  try {
    const db = await openIdb()
    const res = await new Promise<any>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly")
      const getReq = tx.objectStore(IDB_STORE).get("latest")
      getReq.onsuccess = () => resolve(getReq.result || null)
      getReq.onerror = () => reject(getReq.error)
    })
    db.close()
    return res
  } catch {
    return null
  }
}
