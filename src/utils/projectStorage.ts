import * as THREE from "three"
import { gunzipSync, gzipSync } from "fflate"
import { IDB_NAME, IDB_STORE } from "../constants/editorConfig"
import {
  PlateAxisVisibility,
  SavedMeasurement,
  SceneObject,
  TEXT_FONT_IDS,
  TextFontId,
} from "../types/editor"
import {
  connectedComponentCount,
  hasActiveDeform,
  sanitizeDeformParams,
} from "../three/geometryOps"
import { compactIndexedGeometry } from "../three/meshTopology"
import { uid } from "./format"

export type StoredGeometryBlob = {
  position: Float32Array
  index?: Uint16Array | Uint32Array
  colors?: Float32Array
}

const idbBlobCache = new WeakMap<THREE.BufferGeometry, StoredGeometryBlob>()
const persistedIdbGeomKeys = new Set<string>()

function geomIdbKey(uuid: string): string {
  return `geom:${uuid}`
}

function getOrCreateGeometryBlob(
  geom: THREE.BufferGeometry
): StoredGeometryBlob {
  const cached = idbBlobCache.get(geom)
  if (cached) return cached

  const posAttr = geom.getAttribute("position")
  const position = posAttr
    ? posAttr.array instanceof Float32Array
      ? new Float32Array(posAttr.array)
      : Float32Array.from(posAttr.array as ArrayLike<number>)
    : new Float32Array(0)

  const rawIndex = geom.index?.array
  const index = rawIndex
    ? rawIndex instanceof Uint16Array
      ? new Uint16Array(rawIndex)
      : rawIndex instanceof Uint32Array
        ? new Uint32Array(rawIndex)
        : Uint32Array.from(rawIndex as ArrayLike<number>)
    : undefined

  const colorAttr = geom.getAttribute("color")
  const colors = colorAttr
    ? colorAttr.array instanceof Float32Array
      ? new Float32Array(colorAttr.array)
      : Float32Array.from(colorAttr.array as ArrayLike<number>)
    : undefined

  const blob: StoredGeometryBlob = {
    position,
    ...(index ? { index } : {}),
    ...(colors ? { colors } : {}),
  }
  idbBlobCache.set(geom, blob)
  return blob
}

function deserializeStoredGeometryBlob(
  blob: StoredGeometryBlob
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.BufferAttribute(blob.position, 3))
  if (blob.index) {
    g.setIndex(new THREE.BufferAttribute(blob.index, 1))
  }
  if (blob.colors && blob.colors.length >= g.attributes.position.count * 3) {
    g.setAttribute("color", new THREE.BufferAttribute(blob.colors, 3))
  }
  g.computeVertexNormals()
  const out = blob.index ? g : compactIndexedGeometry(g, true)
  idbBlobCache.set(out, {
    position:
      (out.getAttribute("position").array as Float32Array) ?? blob.position,
    ...(out.index
      ? { index: out.index.array as Uint16Array | Uint32Array }
      : {}),
    ...(out.getAttribute("color")
      ? { colors: out.getAttribute("color").array as Float32Array }
      : {}),
  })
  return out
}

export function serializeGeometry(
  geom: THREE.BufferGeometry,
  binary = false
): number[] | Float32Array {
  const pos = geom.getAttribute("position")
  if (!pos) return binary ? new Float32Array(0) : []
  const index = geom.index
  if (!index) {
    const arr = pos.array as Float32Array
    return binary ? new Float32Array(arr) : Array.from(arr)
  }
  const vertCount = index.count
  if (binary) {
    const out = new Float32Array(vertCount * 3)
    for (let i = 0; i < vertCount; i++) {
      const vi = index.getX(i)
      const o = i * 3
      out[o] = pos.getX(vi)
      out[o + 1] = pos.getY(vi)
      out[o + 2] = pos.getZ(vi)
    }
    return out
  }
  const out = new Array<number>(vertCount * 3)
  for (let i = 0; i < vertCount; i++) {
    const vi = index.getX(i)
    const o = i * 3
    out[o] = pos.getX(vi)
    out[o + 1] = pos.getY(vi)
    out[o + 2] = pos.getZ(vi)
  }
  return out
}

export function deserializeGeometry(
  coords: number[] | Float32Array
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  const safeCoords = coords.length - (coords.length % 3)
  const arr =
    coords.length === safeCoords ? coords : coords.slice(0, safeCoords)
  g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3))
  g.computeVertexNormals()
  return compactIndexedGeometry(g, true)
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

function serializeVertexColors(
  geom: THREE.BufferGeometry,
  binary = false
): number[] | Float32Array | undefined {
  const colors = geom.getAttribute("color")
  if (!colors) return undefined
  const index = geom.index
  if (!index) {
    return binary
      ? new Float32Array(colors.array as Float32Array)
      : Array.from(colors.array)
  }
  const vertCount = index.count
  if (binary) {
    const out = new Float32Array(vertCount * 3)
    for (let i = 0; i < vertCount; i++) {
      const vi = index.getX(i)
      const o = i * 3
      out[o] = colors.getX(vi)
      out[o + 1] = colors.getY(vi)
      out[o + 2] = colors.getZ(vi)
    }
    return out
  }
  const out = new Array<number>(vertCount * 3)
  for (let i = 0; i < vertCount; i++) {
    const vi = index.getX(i)
    const o = i * 3
    out[o] = colors.getX(vi)
    out[o + 1] = colors.getY(vi)
    out[o + 2] = colors.getZ(vi)
  }
  return out
}

function deserializeGeometryWithColors(
  coords: number[] | Float32Array,
  colors?: number[] | Float32Array
): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  const safeCoords = coords.length - (coords.length % 3)
  const arr =
    coords.length === safeCoords ? coords : coords.slice(0, safeCoords)
  g.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3))
  if (colors && colors.length >= g.attributes.position.count * 3) {
    const colorSlice =
      colors.length === g.attributes.position.count * 3
        ? colors
        : colors.slice(0, g.attributes.position.count * 3)
    g.setAttribute("color", new THREE.Float32BufferAttribute(colorSlice, 3))
  }
  g.computeVertexNormals()
  return compactIndexedGeometry(g, true)
}

export function serializeProjectPayload(
  objects: SceneObject[],
  gridSizeCm: number,
  gridStepCm: number,
  plateName = "Plate",
  plateAxes: PlateAxisVisibility = { x: true, y: true, z: true },
  binary = false,
  measurements: SavedMeasurement[] = [],
  gridDepthCm?: number,
  printerLabel?: string
) {
  const depthCm = gridDepthCm ?? gridSizeCm
  return {
    format: "addhole-3d-project",
    version: 2,
    savedAt: new Date().toISOString(),
    plate: {
      name: plateName,
      gridSizeCm,
      gridDepthCm: depthCm,
      gridStepCm,
      axes: plateAxes,
      ...(printerLabel ? { printerLabel } : {}),
    },
    measurements: measurements.map((m) => ({
      id: m.id,
      pointA: [...m.pointA],
      pointB: [...m.pointB],
      objectIdA: m.objectIdA,
      localPointA: m.localPointA ? [...m.localPointA] : undefined,
      objectIdB: m.objectIdB,
      localPointB: m.localPointB ? [...m.localPointB] : undefined,
      offset: [...m.offset],
      axis: m.axis ?? null,
      distanceCm: m.distanceCm,
      visible: m.visible !== false,
      label: m.label,
      ...(m.kind ? { kind: m.kind } : {}),
      ...(m.localChainPoints && m.localChainPoints.length >= 2
        ? { localChainPoints: m.localChainPoints.map((p) => [...p] as [number, number, number]) }
        : {}),
    })),
    objects: objects.map((o) => ({
      id: o.id,
      name: o.name,
      color: o.color,
      opacity: o.opacity ?? 1,
      materialType: o.materialType,
      isHole: Boolean(o.isHole),
      partCount: o.partCount || 1,
      visible: o.visible !== false,
      scale: { ...o.scale },
      pos: { ...o.pos },
      rot: { ...o.rot },
      transformHome: o.transformHome ? { ...o.transformHome, scale: { ...o.transformHome.scale }, pos: { ...o.transformHome.pos }, rot: { ...o.transformHome.rot } } : undefined,
      baseDim: { ...o.baseDim },
      instanceGroupId: o.instanceGroupId,
      primitiveKind: o.primitiveKind,
      pipeDimensions: o.pipeDimensions ? { ...o.pipeDimensions } : undefined,
      torusDimensions: o.torusDimensions ? { ...o.torusDimensions } : undefined,
      prismWalls: o.prismWalls,
      primitiveParams: o.primitiveParams ? { ...o.primitiveParams } : undefined,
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
      deform: o.deform ? { ...o.deform } : undefined,
      deformBaseCoords: o.deformBaseGeometry
        ? serializeGeometry(o.deformBaseGeometry, binary)
        : undefined,
      deformBaseVertexColors: o.deformBaseGeometry
        ? serializeVertexColors(o.deformBaseGeometry, binary)
        : undefined,
      hollowMm: o.hollowMm,
      hollowOpenTop: o.hollowOpenTop,
      hollowOpenBottom: o.hollowOpenBottom,
      hollowOpenTopMm: o.hollowOpenTopMm,
      hollowOpenBottomMm: o.hollowOpenBottomMm,
      hollowBaseCoords: o.hollowBaseGeometry
        ? serializeGeometry(o.hollowBaseGeometry, binary)
        : undefined,
      hollowBaseVertexColors: o.hollowBaseGeometry
        ? serializeVertexColors(o.hollowBaseGeometry, binary)
        : undefined,
      bevelModifiers:
        o.bevelModifiers && o.bevelModifiers.length > 0
          ? o.bevelModifiers.map((m) => ({
              ...m,
              edges: m.edges.map((e) => ({ ...e })),
            }))
          : undefined,
      bevelBaseCoords: o.bevelBaseGeometry
        ? serializeGeometry(o.bevelBaseGeometry, binary)
        : undefined,
      bevelBaseVertexColors: o.bevelBaseGeometry
        ? serializeVertexColors(o.bevelBaseGeometry, binary)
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
            materialType: c.materialType,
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

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null
}

function sanitizeVec3(raw: unknown, fallback = 0) {
  const rec = asRecord(raw)
  return {
    x: finiteNum(rec?.x, fallback),
    y: finiteNum(rec?.y, fallback),
    z: finiteNum(rec?.z, fallback),
  }
}

function sanitizeScale3(raw: unknown) {
  const rec = asRecord(raw)
  const sx = finiteNum(rec?.sx, 1)
  const sy = finiteNum(rec?.sy, 1)
  const sz = finiteNum(rec?.sz, 1)
  return {
    sx: Math.abs(sx) > 1e-6 ? sx : 1,
    sy: Math.abs(sy) > 1e-6 ? sy : 1,
    sz: Math.abs(sz) > 1e-6 ? sz : 1,
  }
}

export function deserializeProjectPayload(data: any): {
  objects: SceneObject[]
  gridSizeCm: number
  gridDepthCm: number
  gridStepCm: number
  plateName: string
  printerLabel: string
  plateAxes: PlateAxisVisibility
  measurements: SavedMeasurement[]
} {
  if (!data || !Array.isArray(data.objects)) {
    throw new Error("Invalid .aho project file")
  }
  const geomBlobs: Map<string, StoredGeometryBlob> | undefined =
    data.__geomBlobs instanceof Map ? data.__geomBlobs : undefined
  const resolvedByRef = new Map<string, THREE.BufferGeometry>()

  const resolveGeometry = (
    geomRef: unknown,
    coords: unknown,
    vertexColors: unknown
  ): THREE.BufferGeometry => {
    if (typeof geomRef === "string" && geomBlobs?.has(geomRef)) {
      const existing = resolvedByRef.get(geomRef)
      if (existing) return existing
      const restored = deserializeStoredGeometryBlob(geomBlobs.get(geomRef)!)
      restored.uuid = geomRef
      resolvedByRef.set(geomRef, restored)
      return restored
    }
    if (Array.isArray(coords) || coords instanceof Float32Array) {
      return deserializeGeometryWithColors(
        coords,
        Array.isArray(vertexColors) || vertexColors instanceof Float32Array
          ? vertexColors
          : undefined
      )
    }
    if (typeof geomRef === "string") {
      throw new Error(`Missing cached geometry blob: ${geomRef}`)
    }
    return deserializeGeometryWithColors([])
  }

  const objects = data.objects.map((raw: any) => {
    const geometry = resolveGeometry(
      raw.geomRef,
      raw.coords,
      raw.vertexColors
    )
    return {
      id: raw.id || uid(),
      name: raw.name || "Object",
      color: raw.color || "#E2E8F0",
      opacity: raw.opacity ?? 1,
      materialType: raw.materialType,
      isHole: Boolean(raw.isHole),
      partCount: raw.partCount || connectedComponentCount(geometry),
      visible: raw.visible !== false,
      geometry,
      instanceGroupId: raw.instanceGroupId,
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
      primitiveParams: raw.primitiveParams ? { ...raw.primitiveParams } : undefined,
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
            ...(Number.isFinite(Number(raw.textData.letterSpacing))
              ? { letterSpacing: Number(raw.textData.letterSpacing) }
              : {}),
            ...(Number.isFinite(Number(raw.textData.bendRadiusMm))
              ? { bendRadiusMm: Number(raw.textData.bendRadiusMm) }
              : {}),
            ...(Number.isFinite(Number(raw.textData.surfaceOffsetMm))
              ? { surfaceOffsetMm: Number(raw.textData.surfaceOffsetMm) }
              : {}),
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
        typeof raw.inflateBaseGeomRef === "string" ||
        Array.isArray(raw.inflateBaseCoords) ||
        raw.inflateBaseCoords instanceof Float32Array
          ? resolveGeometry(
              raw.inflateBaseGeomRef,
              raw.inflateBaseCoords,
              raw.inflateBaseVertexColors
            )
          : undefined,
      deform:
        raw.deform && typeof raw.deform === "object" && hasActiveDeform(raw.deform)
          ? sanitizeDeformParams(raw.deform)
          : undefined,
      deformBaseGeometry:
        typeof raw.deformBaseGeomRef === "string" ||
        Array.isArray(raw.deformBaseCoords) ||
        raw.deformBaseCoords instanceof Float32Array
          ? resolveGeometry(
              raw.deformBaseGeomRef,
              raw.deformBaseCoords,
              raw.deformBaseVertexColors
            )
          : undefined,
      hollowMm:
        typeof raw.hollowMm === "number" && raw.hollowMm >= 0.05
          ? raw.hollowMm
          : undefined,
      hollowOpenTop: raw.hollowOpenTop ? true : undefined,
      hollowOpenBottom: raw.hollowOpenBottom ? true : undefined,
      hollowOpenTopMm:
        typeof raw.hollowOpenTopMm === "number" && Number.isFinite(raw.hollowOpenTopMm)
          ? Math.max(0, raw.hollowOpenTopMm)
          : undefined,
      hollowOpenBottomMm:
        typeof raw.hollowOpenBottomMm === "number" && Number.isFinite(raw.hollowOpenBottomMm)
          ? Math.max(0, raw.hollowOpenBottomMm)
          : undefined,
      hollowBaseGeometry:
        typeof raw.hollowBaseGeomRef === "string" ||
        Array.isArray(raw.hollowBaseCoords) ||
        raw.hollowBaseCoords instanceof Float32Array
          ? resolveGeometry(
              raw.hollowBaseGeomRef,
              raw.hollowBaseCoords,
              raw.hollowBaseVertexColors
            )
          : undefined,
      bevelModifiers:
        Array.isArray(raw.bevelModifiers) && raw.bevelModifiers.length > 0
          ? raw.bevelModifiers
              .filter(
                (m: any) =>
                  m &&
                  typeof m.id === "string" &&
                  typeof m.sizeMm === "number" &&
                  Number.isFinite(m.sizeMm) &&
                  Array.isArray(m.edges)
              )
              .map((m: any) => ({
                id: m.id,
                enabled: m.enabled !== false,
                profile: m.profile === "fillet" ? ("fillet" as const) : ("chamfer" as const),
                sizeMm: Math.max(0, Number(m.sizeMm)),
                edges: m.edges,
              }))
          : undefined,
      bevelBaseGeometry:
        typeof raw.bevelBaseGeomRef === "string" ||
        Array.isArray(raw.bevelBaseCoords) ||
        raw.bevelBaseCoords instanceof Float32Array
          ? resolveGeometry(
              raw.bevelBaseGeomRef,
              raw.bevelBaseCoords,
              raw.bevelBaseVertexColors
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
            materialType: c.materialType,
            isHole: Boolean(c.isHole),
            visible: c.visible !== false,
            geometry: resolveGeometry(c.geomRef, c.coords, c.vertexColors),
          }))
        : undefined,
    }
  })
  const gridSizeCm = data.plate?.gridSizeCm || 20
  const gridDepthCm = data.plate?.gridDepthCm || gridSizeCm
  return {
    objects: sanitizeObjectTree(objects),
    gridSizeCm,
    gridDepthCm,
    gridStepCm: data.plate?.gridStepCm || 5,
    printerLabel:
      typeof data.plate?.printerLabel === "string"
        ? data.plate.printerLabel
        : "",
    plateAxes: {
      x: data.plate?.axes?.x !== false,
      y: data.plate?.axes?.y !== false,
      z: data.plate?.axes?.z !== false,
    },
    measurements: Array.isArray(data.measurements)
      ? data.measurements
          .filter(
            (m: any) =>
              m &&
              Array.isArray(m.pointA) &&
              m.pointA.length === 3 &&
              Array.isArray(m.pointB) &&
              m.pointB.length === 3
          )
          .map((m: any) => ({
            id: typeof m.id === "string" && m.id ? m.id : uid(),
            pointA: [
              finiteNum(m.pointA[0], 0),
              finiteNum(m.pointA[1], 0),
              finiteNum(m.pointA[2], 0),
            ] as [number, number, number],
            pointB: [
              finiteNum(m.pointB[0], 0),
              finiteNum(m.pointB[1], 0),
              finiteNum(m.pointB[2], 0),
            ] as [number, number, number],
            objectIdA: typeof m.objectIdA === "string" ? m.objectIdA : undefined,
            localPointA:
              Array.isArray(m.localPointA) && m.localPointA.length === 3
                ? ([
                    finiteNum(m.localPointA[0], 0),
                    finiteNum(m.localPointA[1], 0),
                    finiteNum(m.localPointA[2], 0),
                  ] as [number, number, number])
                : undefined,
            objectIdB: typeof m.objectIdB === "string" ? m.objectIdB : undefined,
            localPointB:
              Array.isArray(m.localPointB) && m.localPointB.length === 3
                ? ([
                    finiteNum(m.localPointB[0], 0),
                    finiteNum(m.localPointB[1], 0),
                    finiteNum(m.localPointB[2], 0),
                  ] as [number, number, number])
                : undefined,
            offset:
              Array.isArray(m.offset) && m.offset.length === 3
                ? ([
                    finiteNum(m.offset[0], 0),
                    finiteNum(m.offset[1], 0),
                    finiteNum(m.offset[2], 0),
                  ] as [number, number, number])
                : ([0, 0, 0] as [number, number, number]),
            axis:
              m.axis === "x" || m.axis === "y" || m.axis === "z"
                ? m.axis
                : null,
            distanceCm: finiteNum(m.distanceCm, 0),
            visible: m.visible !== false,
            label: typeof m.label === "string" ? m.label : undefined,
            kind:
              m.kind === "distance" ||
              m.kind === "edge" ||
              m.kind === "circle" ||
              m.kind === "arc"
                ? m.kind
                : undefined,
            localChainPoints:
              Array.isArray(m.localChainPoints) && m.localChainPoints.length >= 2
                ? m.localChainPoints
                    .filter((p: unknown) => Array.isArray(p) && p.length === 3)
                    .map(
                      (p: number[]) =>
                        [
                          finiteNum(p[0], 0),
                          finiteNum(p[1], 0),
                          finiteNum(p[2], 0),
                        ] as [number, number, number]
                    )
                : undefined,
          }))
      : [],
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

export function buildIncrementalAutosaveManifest(
  objects: SceneObject[],
  gridSizeCm: number,
  gridStepCm: number,
  plateName = "Plate",
  plateAxes: PlateAxisVisibility = { x: true, y: true, z: true },
  measurements: SavedMeasurement[] = [],
  gridDepthCm?: number,
  printerLabel?: string
): {
  manifest: any
  geometriesByUuid: Map<string, THREE.BufferGeometry>
} {
  const geometriesByUuid = new Map<string, THREE.BufferGeometry>()
  const register = (geom: THREE.BufferGeometry): string => {
    geometriesByUuid.set(geom.uuid, geom)
    return geom.uuid
  }

  const depthCm = gridDepthCm ?? gridSizeCm
  const manifest = {
    format: "addhole-3d-project",
    version: 2,
    incrementalGeometries: true,
    savedAt: new Date().toISOString(),
    plate: {
      name: plateName,
      gridSizeCm,
      gridDepthCm: depthCm,
      gridStepCm,
      axes: plateAxes,
      ...(printerLabel ? { printerLabel } : {}),
    },
    measurements: measurements.map((m) => ({
      id: m.id,
      pointA: [...m.pointA],
      pointB: [...m.pointB],
      objectIdA: m.objectIdA,
      localPointA: m.localPointA ? [...m.localPointA] : undefined,
      objectIdB: m.objectIdB,
      localPointB: m.localPointB ? [...m.localPointB] : undefined,
      offset: [...m.offset],
      axis: m.axis ?? null,
      distanceCm: m.distanceCm,
      visible: m.visible !== false,
      label: m.label,
      ...(m.kind ? { kind: m.kind } : {}),
      ...(m.localChainPoints && m.localChainPoints.length >= 2
        ? { localChainPoints: m.localChainPoints.map((p) => [...p] as [number, number, number]) }
        : {}),
    })),
    objects: objects.map((o) => ({
      id: o.id,
      name: o.name,
      color: o.color,
      opacity: o.opacity ?? 1,
      materialType: o.materialType,
      isHole: Boolean(o.isHole),
      partCount: o.partCount || 1,
      visible: o.visible !== false,
      scale: { ...o.scale },
      pos: { ...o.pos },
      rot: { ...o.rot },
      transformHome: o.transformHome
        ? {
            ...o.transformHome,
            scale: { ...o.transformHome.scale },
            pos: { ...o.transformHome.pos },
            rot: { ...o.transformHome.rot },
          }
        : undefined,
      baseDim: { ...o.baseDim },
      instanceGroupId: o.instanceGroupId,
      primitiveKind: o.primitiveKind,
      pipeDimensions: o.pipeDimensions ? { ...o.pipeDimensions } : undefined,
      torusDimensions: o.torusDimensions ? { ...o.torusDimensions } : undefined,
      prismWalls: o.prismWalls,
      primitiveParams: o.primitiveParams ? { ...o.primitiveParams } : undefined,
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
      inflateBaseGeomRef: o.inflateBaseGeometry
        ? register(o.inflateBaseGeometry)
        : undefined,
      deform: o.deform ? { ...o.deform } : undefined,
      deformBaseGeomRef: o.deformBaseGeometry
        ? register(o.deformBaseGeometry)
        : undefined,
      hollowMm: o.hollowMm,
      hollowOpenTop: o.hollowOpenTop,
      hollowOpenBottom: o.hollowOpenBottom,
      hollowOpenTopMm: o.hollowOpenTopMm,
      hollowOpenBottomMm: o.hollowOpenBottomMm,
      hollowBaseGeomRef: o.hollowBaseGeometry
        ? register(o.hollowBaseGeometry)
        : undefined,
      bevelModifiers:
        o.bevelModifiers && o.bevelModifiers.length > 0
          ? o.bevelModifiers.map((m) => ({
              ...m,
              edges: m.edges.map((e) => ({ ...e })),
            }))
          : undefined,
      bevelBaseGeomRef: o.bevelBaseGeometry
        ? register(o.bevelBaseGeometry)
        : undefined,
      parentId: o.parentId ?? null,
      isAssembly: o.isAssembly || undefined,
      type: o.type,
      groupOriginWorld: o.groupOriginWorld
        ? { ...o.groupOriginWorld }
        : undefined,
      geomRef: register(o.geometry),
      groupChildren: o.groupChildren
        ? o.groupChildren.map((c) => ({
            name: c.name,
            color: c.color,
            opacity: c.opacity ?? 1,
            materialType: c.materialType,
            isHole: Boolean(c.isHole),
            visible: c.visible !== false,
            geomRef: register(c.geometry),
          }))
        : undefined,
    })),
  }

  return { manifest, geometriesByUuid }
}

function isQuotaExceededError(err: unknown): boolean {
  const e = err as { name?: string; code?: number; message?: string } | null
  if (!e) return false
  return (
    e.name === "QuotaExceededError" ||
    e.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    e.code === 22 ||
    e.code === 1014 ||
    /quota/i.test(String(e.message ?? ""))
  )
}

let incrementalAutosaveQueue: Promise<unknown> = Promise.resolve()

async function runIncrementalAutosaveToIdb(
  objects: SceneObject[],
  gridSizeCm: number,
  gridStepCm: number,
  plateName = "Plate",
  plateAxes: PlateAxisVisibility = { x: true, y: true, z: true },
  measurements: SavedMeasurement[] = [],
  gridDepthCm?: number,
  printerLabel?: string
): Promise<"ok" | "quota" | "error"> {
  let db: IDBDatabase | null = null
  try {
    const { manifest, geometriesByUuid } = buildIncrementalAutosaveManifest(
      objects,
      gridSizeCm,
      gridStepCm,
      plateName,
      plateAxes,
      measurements,
      gridDepthCm,
      printerLabel
    )
    const activeIdbKeys = new Set<string>()
    for (const uuid of geometriesByUuid.keys()) {
      activeIdbKeys.add(geomIdbKey(uuid))
    }

    db = await openIdb()
    const newlyPersisted: string[] = []
    const removedKeys: string[] = []
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(IDB_STORE, "readwrite")
      const store = tx.objectStore(IDB_STORE)

      const keysReq = store.getAllKeys()
      keysReq.onsuccess = () => {
        const existingKeys = new Set<string>(
          (keysReq.result || []).filter(
            (key): key is string => typeof key === "string"
          )
        )

        for (const [uuid, geom] of geometriesByUuid) {
          const key = geomIdbKey(uuid)
          if (!persistedIdbGeomKeys.has(key) || !existingKeys.has(key)) {
            store.put(getOrCreateGeometryBlob(geom), key)
            newlyPersisted.push(key)
          }
        }

        for (const existingKey of existingKeys) {
          if (
            existingKey.startsWith("geom:") &&
            !activeIdbKeys.has(existingKey)
          ) {
            store.delete(existingKey)
            removedKeys.push(existingKey)
          }
        }

        store.put(manifest, "latest")
      }
      keysReq.onerror = () => reject(keysReq.error)

      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () =>
        reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"))
    })
    for (const key of newlyPersisted) persistedIdbGeomKeys.add(key)
    for (const key of removedKeys) persistedIdbGeomKeys.delete(key)
    return "ok"
  } catch (err) {
    return isQuotaExceededError(err) ? "quota" : "error"
  } finally {
    db?.close()
  }
}

export function saveIncrementalAutosaveToIdb(
  objects: SceneObject[],
  gridSizeCm: number,
  gridStepCm: number,
  plateName = "Plate",
  plateAxes: PlateAxisVisibility = { x: true, y: true, z: true },
  measurements: SavedMeasurement[] = [],
  gridDepthCm?: number,
  printerLabel?: string
): Promise<"ok" | "quota" | "error"> {
  const run = () =>
    runIncrementalAutosaveToIdb(
      objects,
      gridSizeCm,
      gridStepCm,
      plateName,
      plateAxes,
      measurements,
      gridDepthCm,
      printerLabel
    )
  const next = incrementalAutosaveQueue.then(run, run)
  incrementalAutosaveQueue = next.then(
    () => undefined,
    () => undefined
  )
  return next
}

export async function saveAutosaveToIdb(payload: unknown): Promise<void> {
  let db: IDBDatabase | null = null
  try {
    db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(IDB_STORE, "readwrite")
      tx.objectStore(IDB_STORE).put(payload, "latest")
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () =>
        reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"))
    })
  } catch {
    // Ignore storage quota or private mode failures
  } finally {
    db?.close()
  }
}

function collectManifestGeomRefs(data: unknown): Set<string> {
  const refs = new Set<string>()
  const root = asRecord(data)
  if (!root || !Array.isArray(root.objects)) return refs
  for (const rawObj of root.objects) {
    const obj = asRecord(rawObj)
    if (!obj) continue
    if (typeof obj.geomRef === "string") refs.add(obj.geomRef)
    if (typeof obj.inflateBaseGeomRef === "string") {
      refs.add(obj.inflateBaseGeomRef)
    }
    if (typeof obj.deformBaseGeomRef === "string") {
      refs.add(obj.deformBaseGeomRef)
    }
    if (typeof obj.hollowBaseGeomRef === "string") {
      refs.add(obj.hollowBaseGeomRef)
    }
    if (typeof obj?.bevelBaseGeomRef === "string") {
      refs.add(obj.bevelBaseGeomRef)
    }
    if (Array.isArray(obj?.groupChildren)) {
      for (const child of obj.groupChildren) {
        if (typeof child?.geomRef === "string") refs.add(child.geomRef)
      }
    }
  }
  return refs
}

export async function clearAutosaveFromIdb(): Promise<void> {
  let db: IDBDatabase | null = null
  try {
    db = await openIdb()
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(IDB_STORE, "readwrite")
      tx.objectStore(IDB_STORE).clear()
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () =>
        reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"))
    })
    persistedIdbGeomKeys.clear()
  } catch {
    // Ignore storage errors (private mode, blocked IndexedDB)
  } finally {
    db?.close()
  }
}

let persistentStorageRequested = false

export function requestPersistentStorageOnce(): void {
  if (persistentStorageRequested) return
  if (
    typeof navigator === "undefined" ||
    typeof navigator.storage?.persist !== "function"
  ) {
    return
  }
  persistentStorageRequested = true
  void navigator.storage.persist().catch(() => {})
}

export function encodeProjectFileBytes(payload: unknown): Uint8Array {
  const utf8 = new TextEncoder().encode(JSON.stringify(payload))
  return gzipSync(utf8, { level: 1 })
}

export function decodeProjectFileBytes(input: ArrayBuffer | Uint8Array): unknown {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  const plain =
    bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
      ? gunzipSync(bytes)
      : bytes
  return JSON.parse(new TextDecoder().decode(plain))
}

export async function loadAutosaveFromIdb(): Promise<any | null> {
  let db: IDBDatabase | null = null
  try {
    db = await openIdb()
    const res = await new Promise<any>((resolve, reject) => {
      const tx = db!.transaction(IDB_STORE, "readonly")
      tx.onerror = () => reject(tx.error)
      tx.onabort = () =>
        reject(tx.error ?? new DOMException("Transaction aborted", "AbortError"))
      const store = tx.objectStore(IDB_STORE)
      const getReq = store.get("latest")
      getReq.onsuccess = () => {
        const latest = getReq.result || null
        if (!latest) {
          resolve(null)
          return
        }
        const refs = collectManifestGeomRefs(latest)
        if (refs.size === 0) {
          resolve(latest)
          return
        }
        const geomBlobs = new Map<string, StoredGeometryBlob>()
        let remaining = refs.size
        for (const uuid of refs) {
          const key = geomIdbKey(uuid)
          const blobReq = store.get(key)
          blobReq.onsuccess = () => {
            if (blobReq.result) {
              geomBlobs.set(uuid, blobReq.result as StoredGeometryBlob)
              persistedIdbGeomKeys.add(key)
            }
            remaining--
            if (remaining === 0) {
              resolve({ ...latest, __geomBlobs: geomBlobs })
            }
          }
          blobReq.onerror = () => reject(blobReq.error)
        }
      }
      getReq.onerror = () => reject(getReq.error)
    })
    return res
  } catch {
    return null
  } finally {
    db?.close()
  }
}
