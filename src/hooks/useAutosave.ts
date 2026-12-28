import * as React from "react"
import {
  EditingGroupState,
  PlateAxisVisibility,
  SavedMeasurement,
  SceneObject,
} from "../types/editor"
import {
  deserializeProjectPayload,
  loadAutosaveFromIdb,
  saveIncrementalAutosaveToIdb,
} from "../utils/projectStorage"

interface UseAutosaveOptions {
  hydratedRef: React.MutableRefObject<boolean>
  editingGroupState: unknown
  objects: SceneObject[]
  gridSizeCm: number
  gridDepthCm: number
  gridStepCm: number
  plateName: string
  printerLabel: string
  plateAxes: PlateAxisVisibility
  setPlateAxes: React.Dispatch<React.SetStateAction<PlateAxisVisibility>>
  setGridSizeCm: React.Dispatch<React.SetStateAction<number>>
  setGridDepthCm: React.Dispatch<React.SetStateAction<number>>
  setGridStepCm: React.Dispatch<React.SetStateAction<number>>
  setPlateSizeText: React.Dispatch<React.SetStateAction<string>>
  setPlateDepthText: React.Dispatch<React.SetStateAction<string>>
  setPlateStepText: React.Dispatch<React.SetStateAction<string>>
  setPlatePrinterLabel: React.Dispatch<React.SetStateAction<string>>
  setPlateName: React.Dispatch<React.SetStateAction<string>>
  syncLiveGeometries: (objects: SceneObject[], nextEditingGroup: EditingGroupState | null) => void
  setObjects: React.Dispatch<React.SetStateAction<SceneObject[]>>
  setSceneStructureRevision: React.Dispatch<React.SetStateAction<number>>
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  measurements?: SavedMeasurement[]
  setMeasurements?: React.Dispatch<React.SetStateAction<SavedMeasurement[]>>
  onQuotaExceeded?: () => void
  onSaveSuccess?: () => void
}

export function useAutosave({
  hydratedRef,
  editingGroupState,
  objects,
  gridSizeCm,
  gridDepthCm,
  gridStepCm,
  plateName,
  printerLabel,
  plateAxes,
  setPlateAxes,
  setGridSizeCm,
  setGridDepthCm,
  setGridStepCm,
  setPlateSizeText,
  setPlateDepthText,
  setPlateStepText,
  setPlatePrinterLabel,
  setPlateName,
  syncLiveGeometries,
  setObjects,
  setSceneStructureRevision,
  setSelectedIds,
  measurements = [],
  setMeasurements,
  onQuotaExceeded,
  onSaveSuccess,
}: UseAutosaveOptions) {
  const callbacksRef = React.useRef({ onQuotaExceeded, onSaveSuccess })
  callbacksRef.current = { onQuotaExceeded, onSaveSuccess }
  const hydrationPromiseRef = React.useRef<Promise<void> | null>(null)
  const [hydrationFinished, setHydrationFinished] = React.useState(false)
  // Restore autosaved project from IndexedDB
  React.useEffect(() => {
    let cancelled = false
    if (!hydratedRef.current) {
      hydratedRef.current = true
      hydrationPromiseRef.current = (async () => {
        const saved = await loadAutosaveFromIdb()
        if (saved) {
          try {
            const restored = deserializeProjectPayload(saved)
            const restoredGridSizeCm =
              restored.gridSizeCm === 25 && !restored.printerLabel ? 20 : restored.gridSizeCm
            const restoredGridDepthCm =
              restored.gridDepthCm === 25 && !restored.printerLabel
                ? restoredGridSizeCm
                : restored.gridDepthCm
            setPlateAxes(restored.plateAxes)
            setGridSizeCm(restoredGridSizeCm)
            setGridDepthCm(restoredGridDepthCm)
            setGridStepCm(restored.gridStepCm)
            setPlateSizeText(String(restoredGridSizeCm))
            setPlateDepthText(String(restoredGridDepthCm))
            setPlateStepText(String(restored.gridStepCm))
            setPlatePrinterLabel(restored.printerLabel)
            setPlateName(restored.plateName)
            setMeasurements?.(restored.measurements)
            syncLiveGeometries(restored.objects, null)
            setObjects(restored.objects)
            setSceneStructureRevision((revision) => revision + 1)
            setSelectedIds(
              restored.objects[0] ? [restored.objects[0].id] : []
            )
          } catch {
            // Ignore corrupted autosave
          }
        }
      })()
    }
    void (hydrationPromiseRef.current ?? Promise.resolve()).finally(() => {
      if (!cancelled) setHydrationFinished(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Debounced incremental autosave (writes only changed geometry blobs + lightweight manifest)
  React.useEffect(() => {
    if (!hydrationFinished || editingGroupState) return
    let idleHandle: number | null = null
    const ric = (
      window as Window & {
        requestIdleCallback?: (
          cb: () => void,
          opts?: { timeout: number }
        ) => number
        cancelIdleCallback?: (id: number) => void
      }
    ).requestIdleCallback
    const cic = (
      window as Window & {
        cancelIdleCallback?: (id: number) => void
      }
    ).cancelIdleCallback

    const timer = window.setTimeout(() => {
      const runSave = () => {
        idleHandle = null
        void saveIncrementalAutosaveToIdb(
          objects,
          gridSizeCm,
          gridStepCm,
          plateName,
          plateAxes,
          measurements,
          gridDepthCm,
          printerLabel
        ).then((status) => {
          if (status === "quota") {
            callbacksRef.current.onQuotaExceeded?.()
          } else if (status === "ok") {
            callbacksRef.current.onSaveSuccess?.()
          }
        })
      }
      if (typeof ric === "function") {
        idleHandle = ric(runSave, { timeout: 1500 })
      } else {
        runSave()
      }
    }, 650)
    return () => {
      window.clearTimeout(timer)
      if (idleHandle !== null && typeof cic === "function") {
        cic(idleHandle)
      }
    }
  }, [hydrationFinished, objects, measurements, gridSizeCm, gridDepthCm, gridStepCm, plateName, printerLabel, plateAxes, editingGroupState])
}
