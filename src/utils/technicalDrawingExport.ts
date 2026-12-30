import * as THREE from "three"
import { normalizeMaterialType, type MaterialType } from "../three/materialTypes"
import type { SavedMeasurement, SceneObject } from "../types/editor"
import { groupTouchingDrawingRoots } from "./drawingContactGroups"
import { descendantsOf, worldMatrixOf } from "./objectGroups"
import type { ExportPartItem } from "./projectFileActions"
import { svgsToA4PdfBlob } from "./technicalDrawingPdf"
import {
  computePartsBoundsMm,
  renderTechnicalDrawingViews,
} from "./technicalDrawingRenderer"
import {
  type DrawingBoundsMm,
  type DrawingManualMeasurement,
  type DrawingOrientation,
  type DrawingSheetLabels,
  buildTechnicalDrawingSvg,
  computeDrawingLayout,
} from "./technicalDrawingSheet"

export function sanitizePdfFilename(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_")
    .replace(/\s+/g, "_")
  return cleaned || "adivi_addhole_drawing"
}

function pointWithinBounds(
  pt: THREE.Vector3,
  bounds: DrawingBoundsMm,
  marginMm = 2
): boolean {
  return (
    pt.x >= bounds.minX - marginMm &&
    pt.x <= bounds.maxX + marginMm &&
    pt.y >= bounds.minY - marginMm &&
    pt.y <= bounds.maxY + marginMm &&
    pt.z >= bounds.minZ - marginMm &&
    pt.z <= bounds.maxZ + marginMm
  )
}

function resolveMeasurementsForRoots(
  clusterRoots: SceneObject[],
  objects: SceneObject[],
  measurements: SavedMeasurement[],
  bounds: DrawingBoundsMm
): DrawingManualMeasurement[] {
  if (measurements.length === 0) return []
  const byId = new Map(objects.map((o) => [o.id, o]))
  const subtreeIds = new Set<string>()
  for (const root of clusterRoots) {
    subtreeIds.add(root.id)
    for (const d of descendantsOf(objects, root.id)) subtreeIds.add(d.id)
  }

  const out: DrawingManualMeasurement[] = []
  for (const m of measurements) {
    if (m.visible === false) continue

    const objA = m.objectIdA ? byId.get(m.objectIdA) : undefined
    const objB = m.objectIdB ? byId.get(m.objectIdB) : undefined

    const a =
      m.localPointA && objA
        ? new THREE.Vector3(...m.localPointA).applyMatrix4(
            worldMatrixOf(objects, objA)
          )
        : new THREE.Vector3(...m.pointA)
    const b =
      m.localPointB && objB
        ? new THREE.Vector3(...m.localPointB).applyMatrix4(
            worldMatrixOf(objects, objB)
          )
        : new THREE.Vector3(...m.pointB)

    const hasA = Boolean(m.objectIdA)
    const hasB = Boolean(m.objectIdB)
    const inA = hasA && subtreeIds.has(m.objectIdA!)
    const inB = hasB && subtreeIds.has(m.objectIdB!)

    const belongs =
      hasA && hasB
        ? inA && inB
        : hasA
          ? inA
          : hasB
            ? inB
            : pointWithinBounds(a, bounds) && pointWithinBounds(b, bounds)

    if (!belongs) continue

    out.push({
      pointA: [a.x, a.y, a.z],
      pointB: [b.x, b.y, b.z],
      axis: m.axis ?? null,
      label: m.label,
    })
  }
  return out
}

export interface DrawingProgressInfo {
  stage: "prepare" | "render" | "pdf"
  current: number
  total: number
}

interface CachedPageEntry {
  layout: ReturnType<typeof computeDrawingLayout>
  bounds: ReturnType<typeof computePartsBoundsMm>
  rendered: ReturnType<typeof renderTechnicalDrawingViews>
  rootName: string
  partCount: number
  manualMeasurements: DrawingManualMeasurement[]
}

const MAX_PAGE_CACHE_ENTRIES = 32
const MAX_PDF_CACHE_ENTRIES = 6

const pageRenderCache = new Map<string, CachedPageEntry>()
const fullPdfCache = new Map<string, { blob: Blob; filename: string }>()
const geometryIds = new WeakMap<object, number>()
let nextGeometryId = 1

function getGeometryId(geo: unknown): number {
  if (!geo || typeof geo !== "object") return 0
  const existing = geometryIds.get(geo)
  if (existing !== undefined) return existing
  const id = nextGeometryId++
  geometryIds.set(geo, id)
  return id
}

function setBounded<K, V>(map: Map<K, V>, key: K, value: V, limit: number): void {
  if (map.has(key)) map.delete(key)
  map.set(key, value)
  while (map.size > limit) {
    const oldest = map.keys().next().value
    if (oldest === undefined) break
    map.delete(oldest)
  }
}

function createAbortError(): Error {
  const err = new Error("Aborted")
  err.name = "AbortError"
  return err
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw createAbortError()
}

function buildClusterRenderSignature(
  clusterRoots: SceneObject[],
  objects: SceneObject[],
  measurements: SavedMeasurement[],
  orientation: DrawingOrientation
): string {
  const seenIds = new Set<string>()
  const subtree: SceneObject[] = []
  for (const root of clusterRoots) {
    for (const o of [root, ...descendantsOf(objects, root.id)]) {
      if (seenIds.has(o.id)) continue
      seenIds.add(o.id)
      subtree.push(o)
    }
  }
  const objSig = subtree.map((o) => ({
    id: o.id,
    name: o.name,
    type: o.type,
    parentId: o.parentId,
    geo: getGeometryId(o.geometry),
    pos: o.pos,
    rot: o.rot,
    scale: o.scale,
    color: o.color,
    materialType: o.materialType ?? "plastic",
    isHole: o.isHole,
    visible: o.visible,
    partCount: o.partCount,
    groupChildren: o.groupChildren,
  }))
  const measSig = measurements
    .filter(
      (m) =>
        m.visible !== false &&
        ((m.objectIdA && seenIds.has(m.objectIdA)) ||
          (m.objectIdB && seenIds.has(m.objectIdB)) ||
          (!m.objectIdA && !m.objectIdB))
    )
    .map((m) => ({
      id: m.id,
      a: m.pointA,
      b: m.pointB,
      la: m.localPointA,
      lb: m.localPointB,
      oa: m.objectIdA,
      ob: m.objectIdB,
      axis: m.axis ?? null,
      label: m.label,
    }))
  return JSON.stringify({ orientation, objSig, measSig })
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0)
  })
}

export interface GenerateDrawingPdfParams {
  roots: SceneObject[]
  objects?: SceneObject[]
  measurements?: SavedMeasurement[]
  title: string
  titleEdited: boolean
  defaultTitle: string
  author: string
  orientation: DrawingOrientation
  lengthUnit: "mm" | "cm"
  labels: DrawingSheetLabels
  buildPartsForRootIds: (rootIds: string[]) => {
    promise: Promise<ExportPartItem[]>
    cancel: () => void
  }
  onTaskStarted?: (cancel: () => void) => void
  onProgress?: (info: DrawingProgressInfo) => void
  signal?: AbortSignal
}

function attachClusterPartMaterials(
  parts: ExportPartItem[],
  clusterRoots: SceneObject[],
  objects: SceneObject[]
): ExportPartItem[] {
  const fallbackMat = normalizeMaterialType(clusterRoots[0]?.materialType)
  if (parts.length === 1 && clusterRoots.length === 1) {
    return [{ ...parts[0], materialType: fallbackMat }]
  }
  const byName = new Map<string, MaterialType>()
  for (const root of clusterRoots) {
    const subtree = [root, ...descendantsOf(objects, root.id)].filter(
      (o) => !o.isHole && !o.groupChildren?.length
    )
    for (const obj of subtree) {
      const clean = obj.name.replace(/\.[^/.]+$/, "").trim().toLowerCase()
      if (clean && !byName.has(clean)) {
        byName.set(clean, normalizeMaterialType(obj.materialType))
      }
    }
  }
  return parts.map((p) => {
    const clean = p.name.replace(/\.[^/.]+$/, "").trim().toLowerCase()
    const matched = byName.get(clean)
    return {
      ...p,
      materialType: matched ?? fallbackMat,
    }
  })
}

export async function generateTechnicalDrawingPdf(
  params: GenerateDrawingPdfParams
): Promise<{ blob: Blob; filename: string } | null> {
  const {
    roots,
    objects = [],
    measurements = [],
    title,
    titleEdited,
    defaultTitle,
    author,
    orientation,
    lengthUnit,
    labels,
    buildPartsForRootIds,
    onTaskStarted,
    onProgress,
    signal,
  } = params

  if (roots.length === 0) return null
  throwIfAborted(signal)

  const dateStr = new Date().toISOString().slice(0, 10)
  const customPrefix = titleEdited ? title.trim() : ""

  const clusters = groupTouchingDrawingRoots(roots, objects)
  const clusterSigs = clusters.map((cluster) =>
    buildClusterRenderSignature(cluster, objects, measurements, orientation)
  )
  const pdfSig = JSON.stringify({
    clusterSigs,
    title: title.trim(),
    titleEdited,
    defaultTitle,
    author,
    lengthUnit,
    dateStr,
    labels,
  })
  const cachedPdf = fullPdfCache.get(pdfSig)
  if (cachedPdf) {
    setBounded(fullPdfCache, pdfSig, cachedPdf, MAX_PDF_CACHE_ENTRIES)
    return cachedPdf
  }

  const pageEntries: Array<CachedPageEntry & { pageTitle: string }> = []

  const total = clusters.length
  for (let i = 0; i < total; i++) {
    throwIfAborted(signal)
    const cluster = clusters[i]
    const clusterSig = clusterSigs[i]
    const rootName = cluster[0].name.replace(/\.[^/.]+$/, "")
    const pageTitle =
      total === 1
        ? title.trim() || (cluster.length === 1 ? rootName : defaultTitle)
        : customPrefix
          ? `${customPrefix} - ${rootName}`
          : rootName

    const cachedPage = pageRenderCache.get(clusterSig)
    if (cachedPage) {
      setBounded(pageRenderCache, clusterSig, cachedPage, MAX_PAGE_CACHE_ENTRIES)
      pageEntries.push({ ...cachedPage, pageTitle })
      continue
    }

    onProgress?.({ stage: "prepare", current: i + 1, total })
    const task = buildPartsForRootIds(cluster.map((r) => r.id))
    onTaskStarted?.(task.cancel)
    const parts = await task.promise
    try {
      throwIfAborted(signal)
      if (!parts.length) continue
      onProgress?.({ stage: "render", current: i + 1, total })
      await yieldToMain()
      throwIfAborted(signal)
      const texturedParts = attachClusterPartMaterials(parts, cluster, objects)
      const bounds = computePartsBoundsMm(texturedParts)
      const layout = computeDrawingLayout(
        bounds.sizeX,
        bounds.sizeY,
        bounds.sizeZ,
        orientation
      )
      const rendered = renderTechnicalDrawingViews(
        texturedParts,
        bounds,
        layout,
        { showHiddenLines: false }
      )
      const manualMeasurements = resolveMeasurementsForRoots(
        cluster,
        objects,
        measurements,
        bounds
      )
      const entry: CachedPageEntry = {
        layout,
        bounds,
        rendered,
        rootName,
        partCount: parts.length,
        manualMeasurements,
      }
      setBounded(pageRenderCache, clusterSig, entry, MAX_PAGE_CACHE_ENTRIES)
      pageEntries.push({ ...entry, pageTitle })
    } finally {
      for (const p of parts) p.geometry.dispose()
    }
  }

  throwIfAborted(signal)
  if (pageEntries.length === 0) return null

  const svgPages = pageEntries.map((entry, idx) =>
    buildTechnicalDrawingSvg({
      layout: entry.layout,
      bounds: entry.bounds,
      views: {
        front: entry.rendered.front,
        side: entry.rendered.side,
        top: entry.rendered.top,
        iso: entry.rendered.iso,
      },
      isoScaleLabel: entry.rendered.isoScaleLabel,
      title: entry.pageTitle,
      author,
      unit: lengthUnit,
      partCount: entry.partCount,
      pageNumber: idx + 1,
      pageCount: pageEntries.length,
      dateStr,
      labels,
      manualMeasurements: entry.manualMeasurements,
    })
  )

  onProgress?.({ stage: "pdf", current: pageEntries.length, total: pageEntries.length })
  await yieldToMain()
  throwIfAborted(signal)
  const blob = await svgsToA4PdfBlob(svgPages, orientation)
  const base = sanitizePdfFilename(title.trim() || defaultTitle)
  const result = { blob, filename: `${base}.pdf` }
  setBounded(fullPdfCache, pdfSig, result, MAX_PDF_CACHE_ENTRIES)
  return result
}
