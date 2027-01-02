import * as React from "react"
import {
  createGroupCsgExportTask,
  packSceneObject,
} from "../three/groupCsgWorker"
import { selectionRoots } from "../utils/objectGroups"
import {
  buildExportFilename,
  exportPartsTo3mfBlob,
  exportPartsToGlbBlob,
  exportPartsToObjBlob,
  exportPartsToStlBlob,
  exportPartsToStlZipBlob,
} from "../utils/projectFileActions"
import type { ExportFormat } from "../utils/exportVolume"
import { downloadBlob } from "../utils/format"
import { recordDiagnosticEvent } from "../utils/diagnostics"
import { trackAppError, trackExport } from "../utils/analytics"
import type { TranslationKey } from "../i18n/translations"
import type {
  SceneControllerHandle,
  SceneObject,
  SnapAction,
} from "../types/editor"

type MeshExportKey = "stl" | "3mf" | "zip" | "obj" | "glb"

interface MeshExporterConfig {
  diagEvent: string
  analyticsFormat: "stl" | "3mf" | "stl_zip" | "obj" | "glb"
  ext: "stl" | "3mf" | "zip" | "obj" | "glb"
  errKey: TranslationKey
  errMsgKey: TranslationKey
  toBlob: typeof exportPartsToStlBlob
}

const MESH_EXPORTERS: Record<MeshExportKey, MeshExporterConfig> = {
  stl: {
    diagEvent: "export_stl",
    analyticsFormat: "stl",
    ext: "stl",
    errKey: "app.err.exportStl",
    errMsgKey: "app.err.exportStlMsg",
    toBlob: exportPartsToStlBlob,
  },
  "3mf": {
    diagEvent: "export_3mf",
    analyticsFormat: "3mf",
    ext: "3mf",
    errKey: "app.err.export3mf",
    errMsgKey: "app.err.export3mfMsg",
    toBlob: exportPartsTo3mfBlob,
  },
  zip: {
    diagEvent: "export_zip",
    analyticsFormat: "stl_zip",
    ext: "zip",
    errKey: "app.err.exportZip",
    errMsgKey: "app.err.exportZipMsg",
    toBlob: exportPartsToStlZipBlob,
  },
  obj: {
    diagEvent: "export_obj",
    analyticsFormat: "obj",
    ext: "obj",
    errKey: "app.err.exportObj",
    errMsgKey: "app.err.exportObjMsg",
    toBlob: exportPartsToObjBlob,
  },
  glb: {
    diagEvent: "export_glb",
    analyticsFormat: "glb",
    ext: "glb",
    errKey: "app.err.exportGlb",
    errMsgKey: "app.err.exportGlbMsg",
    toBlob: exportPartsToGlbBlob,
  },
}

export interface UseExportActionsOptions {
  objects: SceneObject[]
  selectedIds: string[]
  sceneRef: React.RefObject<SceneControllerHandle | null>
  runCsgExportTask: (
    request: Parameters<typeof createGroupCsgExportTask>[0]
  ) => ReturnType<typeof createGroupCsgExportTask>["promise"]
  setLoadingText: React.Dispatch<React.SetStateAction<string>>
  setExportModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  setSnapshotModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  setCopiedShot: React.Dispatch<React.SetStateAction<boolean>>
  snapIncludeModel: boolean
  snapIncludePlate: boolean
  snapIncludeBg: boolean
  snapAction: SnapAction
  onError?: (message: string) => void
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
}

export function useExportActions({
  objects,
  selectedIds,
  sceneRef,
  runCsgExportTask,
  setLoadingText,
  setExportModalOpen,
  setSnapshotModalOpen,
  setCopiedShot,
  snapIncludeModel,
  snapIncludePlate,
  snapIncludeBg,
  snapAction,
  onError,
  t,
}: UseExportActionsOptions) {
  const getExportRoots = (hasSelection: boolean) => {
    if (hasSelection) {
      return selectionRoots(objects, selectedIds).filter(
        (object) => object.visible && !object.isHole && !object.isGhostContext
      )
    }
    return objects.filter((object) => {
      if (!object.visible || object.isHole || object.isGhostContext) return false
      const parent = object.parentId
        ? objects.find((item) => item.id === object.parentId)
        : undefined
      return !parent?.isAssembly
    })
  }

  const prepareExportParts = async (roots: SceneObject[]) => {
    setLoadingText(t("app.loading.export"))
    await new Promise((resolve) => setTimeout(resolve, 20))
    return runCsgExportTask({
      type: "export",
      objects: objects.map(packSceneObject),
      objectIds: roots.map((object) => object.id),
    })
  }

  const runMeshExport = async (
    format: MeshExportKey,
    hasSel = selectedIds.length > 0
  ) => {
    const roots = getExportRoots(hasSel)
    if (!roots.length) return
    const cfg = MESH_EXPORTERS[format]
    recordDiagnosticEvent(
      cfg.diagEvent,
      `${roots.length} roots${hasSel ? " (selected)" : ""}`
    )
    try {
      const parts = await prepareExportParts(roots)
      if (!parts.length) throw new Error(t("app.err.noExportGeom"))
      downloadBlob(
        await cfg.toBlob(parts),
        buildExportFilename(roots, hasSel, cfg.ext)
      )
      trackExport(cfg.analyticsFormat, { multi: roots.length > 1 })
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return
      trackAppError("export_fail")
      console.error(error)
      const message =
        error instanceof Error
          ? t(cfg.errMsgKey, { msg: error.message })
          : t(cfg.errKey)
      onError?.(message)
    } finally {
      setLoadingText("")
    }
  }

  const handleExportStl = (hasSel = selectedIds.length > 0) =>
    runMeshExport("stl", hasSel)
  const handleExport3mf = (hasSel = selectedIds.length > 0) =>
    runMeshExport("3mf", hasSel)
  const handleExportZip = (hasSel = selectedIds.length > 0) =>
    runMeshExport("zip", hasSel)
  const handleExportObj = (hasSel = selectedIds.length > 0) =>
    runMeshExport("obj", hasSel)
  const handleExportGlb = (hasSel = selectedIds.length > 0) =>
    runMeshExport("glb", hasSel)

  const buildDrawingPartsTask = React.useCallback(
    (rootIds: string[]) => {
      if (!rootIds.length) {
        return {
          promise: Promise.resolve([]),
          cancel: () => {},
        }
      }
      return createGroupCsgExportTask({
        type: "export",
        objects: objects.map(packSceneObject),
        objectIds: rootIds,
      })
    },
    [objects]
  )

  const handleConfirmExport = (
    format: ExportFormat,
    scope: "selected" | "all"
  ) => {
    setExportModalOpen(false)
    const hasSel = scope === "selected"
    if (format === "3mf") void handleExport3mf(hasSel)
    else if (format === "zip") void handleExportZip(hasSel)
    else if (format === "obj") void handleExportObj(hasSel)
    else if (format === "glb") void handleExportGlb(hasSel)
    else void handleExportStl(hasSel)
  }

  const executeSnapshot = async () => {
    if (!sceneRef.current?.captureCustomSnapshot) return
    const blob = await sceneRef.current.captureCustomSnapshot({
      includeModel: snapIncludeModel,
      includePlate: snapIncludePlate,
      includeBg: snapIncludeBg,
    })
    setSnapshotModalOpen(false)
    if (!blob) return

    if (snapAction === "file") {
      downloadBlob(
        blob,
        `addhole_snapshot_${new Date()
          .toISOString()
          .slice(0, 19)
          .replace(/[:T]/g, "-")}.png`
      )
      setCopiedShot(true)
      setTimeout(() => setCopiedShot(false), 1600)
    } else if (navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blob }),
      ])
      setCopiedShot(true)
      setTimeout(() => setCopiedShot(false), 1600)
    }
  }

  return {
    getExportRoots,
    prepareExportParts,
    handleExportStl,
    handleExport3mf,
    handleExportZip,
    handleExportObj,
    handleExportGlb,
    buildDrawingPartsTask,
    handleConfirmExport,
    executeSnapshot,
  }
}
