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
  initialModelFile: unknown
  editingGroupState: unknown
  objects: SceneObject[]
  gridSizeCm: number
  gridStepCm: number
  plateName: string
  plateAxes: PlateAxisVisibility
  setPlateAxes: React.Dispatch<React.SetStateAction<PlateAxisVisibility>>
  setGridSizeCm: React.Dispatch<React.SetStateAction<number>>
  setGridStepCm: React.Dispatch<React.SetStateAction<number>>
  setPlateSizeText: React.Dispatch<React.SetStateAction<string>>
  setPlateStepText: React.Dispatch<React.SetStateAction<string>>
  setPlateName: React.Dispatch<React.SetStateAction<string>>
  syncLiveGeometries: (objects: SceneObject[], nextEditingGroup: EditingGroupState | null) => void
  setObjects: React.Dispatch<React.SetStateAction<SceneObject[]>>
  setSceneStructureRevision: React.Dispatch<React.SetStateAction<number>>
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  measurements?: SavedMeasurement[]
  setMeasurements?: React.Dispatch<React.SetStateAction<SavedMeasurement[]>>
}

export function useAutosave({
  hydratedRef,
  initialModelFile,
  editingGroupState,
  objects,
  gridSizeCm,
  gridStepCm,
  plateName,
  plateAxes,
  setPlateAxes,
  setGridSizeCm,
  setGridStepCm,
  setPlateSizeText,
  setPlateStepText,
  setPlateName,
  syncLiveGeometries,
  setObjects,
  setSceneStructureRevision,
  setSelectedIds,
  measurements = [],
  setMeasurements,
}: UseAutosaveOptions) {
  // Restore autosaved project from IndexedDB
  React.useEffect(() => {
    if (hydratedRef.current || initialModelFile) return
    hydratedRef.current = true
    ;(async () => {
      const saved = await loadAutosaveFromIdb()
      if (saved) {
        try {
          const restored = deserializeProjectPayload(saved)
          const restoredGridSizeCm =
            restored.gridSizeCm === 25 ? 20 : restored.gridSizeCm
          setPlateAxes(restored.plateAxes)
          setGridSizeCm(restoredGridSizeCm)
          setGridStepCm(restored.gridStepCm)
          setPlateSizeText(String(restoredGridSizeCm))
          setPlateStepText(String(restored.gridStepCm))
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
  }, [initialModelFile])

  // Debounced incremental autosave (writes only changed geometry blobs + lightweight manifest)
  React.useEffect(() => {
    if (editingGroupState) return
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
          measurements
        )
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
  }, [objects, measurements, gridSizeCm, gridStepCm, plateName, plateAxes, editingGroupState])
}
