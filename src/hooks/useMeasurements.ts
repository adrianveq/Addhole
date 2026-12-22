import * as React from "react"
import * as THREE from "three"
import type {
  ConfirmDialogState,
  EditingGroupState,
  EditorSnapshot,
  SavedMeasurement,
  SceneObject,
} from "../types/editor"
import { uid } from "../utils/format"
import { makeSnapshot } from "../utils/appHelpers"
import { parentWorldMatrix, worldMatrixOf } from "../utils/objectGroups"
import type { TranslationKey } from "../i18n/translations"

interface UseMeasurementsOptions {
  measurementsRef: React.MutableRefObject<SavedMeasurement[]>
  setMeasurements: React.Dispatch<React.SetStateAction<SavedMeasurement[]>>
  measureProportional: boolean
  objectsRef: React.MutableRefObject<SceneObject[]>
  editingGroupStateRef: React.MutableRefObject<EditingGroupState | null>
  selectedIdsRef: React.MutableRefObject<string[]>
  currentFolderIdRef: React.MutableRefObject<string | null>
  pushPastRef: React.MutableRefObject<((snap: EditorSnapshot) => void) | null>
  commitObjectsRef: React.MutableRefObject<
    ((updater: (prev: SceneObject[]) => SceneObject[], recordHistory?: boolean) => void) | null
  >
  setConfirmDialog: React.Dispatch<React.SetStateAction<ConfirmDialogState | null>>
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
}

export function useMeasurements({
  measurementsRef,
  setMeasurements,
  measureProportional,
  objectsRef,
  editingGroupStateRef,
  selectedIdsRef,
  currentFolderIdRef,
  pushPastRef,
  commitObjectsRef,
  setConfirmDialog,
  t,
}: UseMeasurementsOptions) {
  const handleSaveMeasurement = React.useCallback(
    (entry: Omit<SavedMeasurement, "id" | "visible"> & { id?: string }) => {
      pushPastRef.current?.(
        makeSnapshot(
          objectsRef.current,
          editingGroupStateRef.current,
          selectedIdsRef.current,
          currentFolderIdRef.current,
          measurementsRef.current
        )
      )
      setMeasurements((prev) => [
        ...prev,
        {
          ...entry,
          id: entry.id || uid(),
          visible: true,
        },
      ])
    },
    []
  )

  const handleUpdateMeasurementOffset = React.useCallback(
    (
      id: string,
      offset: [number, number, number],
      axis: "x" | "y" | "z" | null,
      distanceCm: number
    ) => {
      setMeasurements((prev) =>
        prev.map((m) => (m.id === id ? { ...m, offset, axis, distanceCm } : m))
      )
    },
    []
  )

  const handleSyncMeasurementDistances = React.useCallback(
    (updates: Array<{ id: string; distanceCm: number }>) => {
      if (updates.length === 0) return
      const map = new Map(updates.map((u) => [u.id, u.distanceCm]))
      setMeasurements((prev) => {
        let changed = false
        const next = prev.map((m) => {
          const d = map.get(m.id)
          if (d !== undefined && Math.abs(d - m.distanceCm) > 1e-3) {
            changed = true
            return { ...m, distanceCm: d }
          }
          return m
        })
        return changed ? next : prev
      })
    },
    []
  )

  const handleToggleMeasurementVisible = React.useCallback((id: string) => {
    setMeasurements((prev) =>
      prev.map((m) => (m.id === id ? { ...m, visible: !m.visible } : m))
    )
  }, [])

  const handleDeleteMeasurement = React.useCallback((id: string) => {
    pushPastRef.current?.(
      makeSnapshot(
        objectsRef.current,
        editingGroupStateRef.current,
        selectedIdsRef.current,
        currentFolderIdRef.current,
        measurementsRef.current
      )
    )
    setMeasurements((prev) => prev.filter((m) => m.id !== id))
  }, [])

  const handleClearMeasurements = React.useCallback(() => {
    const count = measurementsRef.current.length
    if (count === 0) return
    if (count === 1) {
      pushPastRef.current?.(
        makeSnapshot(
          objectsRef.current,
          editingGroupStateRef.current,
          selectedIdsRef.current,
          currentFolderIdRef.current,
          measurementsRef.current
        )
      )
      setMeasurements([])
      return
    }
    setConfirmDialog({
      title: t("app.confirm.deleteMeasuresTitle"),
      message: t("app.confirm.deleteMeasuresMsg", { count }),
      confirmLabel: t("app.confirm.deleteAll"),
      onConfirm: () => {
        pushPastRef.current?.(
          makeSnapshot(
            objectsRef.current,
            editingGroupStateRef.current,
            selectedIdsRef.current,
            currentFolderIdRef.current,
            measurementsRef.current
          )
        )
        setMeasurements([])
        setConfirmDialog(null)
      },
    })
  }, [t])

  const [flashingMeasure, setFlashingMeasure] = React.useState<{
    id: string
    seq: number
  } | null>(null)
  const flashMeasureTimerRef = React.useRef<number | null>(null)

  React.useEffect(
    () => () => {
      if (flashMeasureTimerRef.current !== null) {
        window.clearTimeout(flashMeasureTimerRef.current)
      }
    },
    []
  )

  const handleFlashMeasurement = React.useCallback((id: string) => {
    if (flashMeasureTimerRef.current !== null) {
      window.clearTimeout(flashMeasureTimerRef.current)
    }
    setFlashingMeasure((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }))
    flashMeasureTimerRef.current = window.setTimeout(() => {
      setFlashingMeasure(null)
      flashMeasureTimerRef.current = null
    }, 680)
  }, [])

  const handleScaleMeasurement = React.useCallback(
    (id: string, factor: number) => {
      if (!Number.isFinite(factor) || factor <= 0 || Math.abs(factor - 1) <= 1e-6) return
      const m = measurementsRef.current.find((item) => item.id === id)
      if (!m) return

      commitObjectsRef.current?.((prev) => {
        const byId = new Map(prev.map((o) => [o.id, o]))
        const findRootAssembly = (objId: string): string | null => {
          let cur = byId.get(objId)
          let topAsm: string | null = cur?.isAssembly ? cur.id : null
          while (cur?.parentId) {
            const p = byId.get(cur.parentId)
            if (!p) break
            if (p.isAssembly) topAsm = p.id
            cur = p
          }
          return topAsm
        }

        let targetIds: string[] = []
        if (m.objectIdA && m.objectIdB) {
          const rootA = findRootAssembly(m.objectIdA)
          const rootB = findRootAssembly(m.objectIdB)
          if (rootA && rootA === rootB) {
            const collectKids = (pid: string): string[] => {
              const out: string[] = []
              for (const o of prev) {
                if (o.parentId === pid) {
                  if (o.isAssembly) out.push(...collectKids(o.id))
                  else out.push(o.id)
                }
              }
              return out
            }
            const kids = collectKids(rootA)
            targetIds = kids.length > 0 ? kids : [rootA]
          } else if (m.objectIdA === m.objectIdB) {
            targetIds = [m.objectIdA]
          } else {
            // Measuring between two different objects: translate one object instead of scaling
            const objA = byId.get(m.objectIdA)
            const objB = byId.get(m.objectIdB)
            const a =
              m.localPointA && objA
                ? new THREE.Vector3(...m.localPointA).applyMatrix4(worldMatrixOf(prev, objA))
                : new THREE.Vector3(...m.pointA)
            const b =
              m.localPointB && objB
                ? new THREE.Vector3(...m.localPointB).applyMatrix4(worldMatrixOf(prev, objB))
                : new THREE.Vector3(...m.pointB)
            const delta = b.clone().sub(a)
            const moveWorld =
              m.axis === "x"
                ? new THREE.Vector3(delta.x * (factor - 1), 0, 0)
                : m.axis === "y"
                  ? new THREE.Vector3(0, delta.y * (factor - 1), 0)
                  : m.axis === "z"
                    ? new THREE.Vector3(0, 0, delta.z * (factor - 1))
                    : delta.multiplyScalar(factor - 1)
            const sel = new Set(selectedIdsRef.current)
            const aSelected = sel.has(m.objectIdA) || (rootA ? sel.has(rootA) : false)
            const bSelected = sel.has(m.objectIdB) || (rootB ? sel.has(rootB) : false)
            const moveA = aSelected && !bSelected
            const movingId = moveA ? (rootA ?? m.objectIdA) : (rootB ?? m.objectIdB)
            if (moveA) moveWorld.negate()
            return prev.map((obj) => {
              if (obj.id !== movingId) return obj
              let moveLocal = moveWorld
              if (obj.parentId) {
                const inv = parentWorldMatrix(prev, obj.parentId).invert()
                const origin = new THREE.Vector3(0, 0, 0).applyMatrix4(inv)
                moveLocal = moveWorld.clone().applyMatrix4(inv).sub(origin)
              }
              return {
                ...obj,
                pos: {
                  x: obj.pos.x + moveLocal.x / 10,
                  y: obj.pos.y + moveLocal.y / 10,
                  z: obj.pos.z + moveLocal.z / 10,
                },
              }
            })
          }
        } else {
          targetIds = selectedIdsRef.current
        }

        if (targetIds.length === 0) return prev
        const targetSet = new Set(targetIds)

        // Compute scale factors per axis (uniform if proportional or diagonal, single-axis if axial & unlocked)
        let fx = factor
        let fy = factor
        let fz = factor
        if (!measureProportional) {
          if (m.axis === "x" || m.axis === "y" || m.axis === "z") {
            fx = m.axis === "x" ? factor : 1
            fy = m.axis === "y" ? factor : 1
            fz = m.axis === "z" ? factor : 1
          } else {
            const singleObj = targetIds.length === 1 ? byId.get(targetIds[0]) : undefined
            const dx =
              singleObj &&
              m.localPointA &&
              m.localPointB &&
              m.objectIdA === singleObj.id &&
              m.objectIdB === singleObj.id
                ? Math.abs(m.localPointB[0] - m.localPointA[0]) * Math.abs(singleObj.scale.sx)
                : Math.abs(m.pointB[0] - m.pointA[0])
            const dy =
              singleObj &&
              m.localPointA &&
              m.localPointB &&
              m.objectIdA === singleObj.id &&
              m.objectIdB === singleObj.id
                ? Math.abs(m.localPointB[1] - m.localPointA[1]) * Math.abs(singleObj.scale.sy)
                : Math.abs(m.pointB[1] - m.pointA[1])
            const dz =
              singleObj &&
              m.localPointA &&
              m.localPointB &&
              m.objectIdA === singleObj.id &&
              m.objectIdB === singleObj.id
                ? Math.abs(m.localPointB[2] - m.localPointA[2]) * Math.abs(singleObj.scale.sz)
                : Math.abs(m.pointB[2] - m.pointA[2])
            const len = Math.hypot(dx, dy, dz)
            const dom: "x" | "y" | "z" =
              dx >= dy && dx >= dz ? "x" : dy >= dx && dy >= dz ? "y" : "z"
            const domVal = dom === "x" ? dx : dom === "y" ? dy : dz
            if (len > 1e-6 && domVal >= len * 0.95) {
              fx = dom === "x" ? factor : 1
              fy = dom === "y" ? factor : 1
              fz = dom === "z" ? factor : 1
            }
          }
        }

        let px = 0
        let py = 0
        let pz = 0
        if (targetIds.length > 1) {
          for (const tid of targetIds) {
            const o = byId.get(tid)
            if (o) {
              px += o.pos.x
              py += o.pos.y
              pz += o.pos.z
            }
          }
          px /= targetIds.length
          py /= targetIds.length
          pz /= targetIds.length
        }

        return prev.map((obj) => {
          if (!targetSet.has(obj.id)) return obj
          return {
            ...obj,
            ...(targetIds.length > 1
              ? {
                  pos: {
                    x: px + (obj.pos.x - px) * fx,
                    y: py + (obj.pos.y - py) * fy,
                    z: pz + (obj.pos.z - pz) * fz,
                  },
                }
              : {}),
            scale: {
              sx: obj.scale.sx * fx,
              sy: obj.scale.sy * fy,
              sz: obj.scale.sz * fz,
            },
          }
        })
      }, true)
    },
    [measureProportional]
  )

  return {
    flashingMeasure,
    handleSaveMeasurement,
    handleUpdateMeasurementOffset,
    handleSyncMeasurementDistances,
    handleToggleMeasurementVisible,
    handleDeleteMeasurement,
    handleClearMeasurements,
    handleFlashMeasurement,
    handleScaleMeasurement,
  }
}
