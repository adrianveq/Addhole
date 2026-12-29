import * as THREE from "three"
import { normalizeMaterialType, type MaterialType } from "../three/materialTypes"
import type { SavedMeasurement, SceneObject } from "../types/editor"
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

function resolveMeasurementsForRoot(
  root: SceneObject,
  objects: SceneObject[],
  measurements: SavedMeasurement[],
  bounds: DrawingBoundsMm
): DrawingManualMeasurement[] {
  if (measurements.length === 0) return []
  const byId = new Map(objects.map((o) => [o.id, o]))
  const subtreeIds = new Set<string>([
    root.id,
    ...descendantsOf(objects, root.id).map((d) => d.id),
  ])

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
}

function attachPartMaterials(
  parts: ExportPartItem[],
  root: SceneObject,
  objects: SceneObject[]
): ExportPartItem[] {
  const rootMat = normalizeMaterialType(root.materialType)
  if (parts.length === 1) {
    return [{ ...parts[0], materialType: rootMat }]
  }
  const subtree = descendantsOf(objects, root.id).filter(
    (o) => !o.isHole && !o.groupChildren?.length
  )
  const byName = new Map<string, MaterialType>()
  for (const obj of subtree) {
    const clean = obj.name.replace(/\.[^/.]+$/, "").trim().toLowerCase()
    if (clean && !byName.has(clean)) {
      byName.set(clean, normalizeMaterialType(obj.materialType))
    }
  }
  return parts.map((p) => {
    const clean = p.name.replace(/\.[^/.]+$/, "").trim().toLowerCase()
    const matched = byName.get(clean)
    return {
      ...p,
      materialType: matched ?? rootMat,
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
  } = params

  if (roots.length === 0) return null

  const dateStr = new Date().toISOString().slice(0, 10)
  const customPrefix = titleEdited ? title.trim() : ""

  const pageEntries: Array<{
    layout: ReturnType<typeof computeDrawingLayout>
    bounds: ReturnType<typeof computePartsBoundsMm>
    rendered: ReturnType<typeof renderTechnicalDrawingViews>
    pageTitle: string
    partCount: number
    manualMeasurements: DrawingManualMeasurement[]
  }> = []

  const total = roots.length
  for (let i = 0; i < total; i++) {
    const root = roots[i]
    onProgress?.({ stage: "prepare", current: i + 1, total })
    const task = buildPartsForRootIds([root.id])
    onTaskStarted?.(task.cancel)
    const parts = await task.promise
    try {
      if (!parts.length) continue
      onProgress?.({ stage: "render", current: i + 1, total })
      await yieldToMain()
      const texturedParts = attachPartMaterials(parts, root, objects)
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
      const manualMeasurements = resolveMeasurementsForRoot(
        root,
        objects,
        measurements,
        bounds
      )
      const rootName = root.name.replace(/\.[^/.]+$/, "")
      const pageTitle =
        roots.length === 1
          ? title.trim() || rootName
          : customPrefix
            ? `${customPrefix} — ${rootName}`
            : rootName
      pageEntries.push({
        layout,
        bounds,
        rendered,
        pageTitle,
        partCount: parts.length,
        manualMeasurements,
      })
    } finally {
      for (const p of parts) p.geometry.dispose()
    }
  }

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
  const blob = await svgsToA4PdfBlob(svgPages, orientation)
  const base = sanitizePdfFilename(title.trim() || defaultTitle)
  return { blob, filename: `${base}.pdf` }
}
