import * as React from "react"
import type * as THREE from "three"
import type { SceneObject } from "../types/editor"
import { baseDimCmFromGeometry } from "../three/geometryUtils"
import { hasCurvedDeform } from "../three/deformOps"
import { createGroupCsgTask, packGeometry } from "../three/groupCsgWorker"
import { hasActiveHollow } from "../three/modifierStack"
import { useT } from "../i18n/LanguageContext"

export type HollowStackNotice = { text: string; error: boolean } | null

interface UseAsyncHollowRecalcOptions {
  objectId: string
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
  setNotice: React.Dispatch<React.SetStateAction<HollowStackNotice>>
}

/**
 * Re-evaluates Hollow in the background CSG worker after an upstream stack edit
 * (Deform / Inflate) so slider dragging stays smooth on the main thread.
 */
export function useAsyncHollowRecalc({
  objectId,
  patchObject,
  setNotice,
}: UseAsyncHollowRecalcOptions) {
  const t = useT()
  const taskRef = React.useRef<{ cancel: () => void } | null>(null)
  const debounceRef = React.useRef<number | null>(null)

  const cancelHollowAsync = React.useCallback(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current)
      debounceRef.current = null
    }
    if (taskRef.current) {
      taskRef.current.cancel()
      taskRef.current = null
    }
  }, [])

  React.useEffect(() => {
    cancelHollowAsync()
    return cancelHollowAsync
  }, [objectId, cancelHollowAsync])

  const startTask = React.useCallback(
    (
      obj: SceneObject,
      hollowBase: THREE.BufferGeometry,
      recommendBake?: boolean
    ) => {
      if (!hasActiveHollow(obj) || obj.isAssembly) return
      if (taskRef.current) {
        taskRef.current.cancel()
        taskRef.current = null
      }
      const tryFastCore =
        !hasCurvedDeform(obj.deform) &&
        Boolean(obj.primitiveKind || (obj.bevelModifiers?.length ?? 0) > 0)

      const task = createGroupCsgTask({
        type: "hollow",
        geometry: packGeometry(hollowBase),
        scale: { ...obj.scale },
        rot: { ...obj.rot },
        thicknessMm: obj.hollowMm!,
        openTop: Boolean(obj.hollowOpenTop),
        openBottom: Boolean(obj.hollowOpenBottom),
        openTopMm: obj.hollowOpenTopMm ?? 1,
        openBottomMm: obj.hollowOpenBottomMm ?? 1,
        tryFastCore,
      })
      taskRef.current = task
      task.promise
        .then(({ geometry: hollowed, partCount }) => {
          if (taskRef.current !== task) {
            hollowed.dispose()
            return
          }
          taskRef.current = null
          patchObject(
            obj.id,
            (latest) => ({
              ...latest,
              geometry: hollowed,
              hollowBaseGeometry: hollowBase,
              partCount: Math.max(1, partCount),
              baseDim: baseDimCmFromGeometry(hollowed),
            }),
            false
          )
          setNotice(
            recommendBake
              ? { text: t("inspector.stack.bakeHint"), error: false }
              : null
          )
        })
        .catch((err: unknown) => {
          if (taskRef.current === task) {
            taskRef.current = null
          }
          if (
            err instanceof Error &&
            (err.name === "AbortError" || /cancel/i.test(err.message))
          ) {
            return
          }
          setNotice({
            text: t("inspector.stack.hollowFailed"),
            error: true,
          })
        })
    },
    [patchObject, setNotice, t]
  )

  const runHollowAsync = React.useCallback(
    (
      obj: SceneObject,
      hollowBase: THREE.BufferGeometry,
      options?: { recommendBake?: boolean; debounceMs?: number }
    ) => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current)
        debounceRef.current = null
      }
      if (options?.debounceMs && options.debounceMs > 0) {
        debounceRef.current = window.setTimeout(() => {
          debounceRef.current = null
          startTask(obj, hollowBase, options.recommendBake)
        }, options.debounceMs)
        return
      }
      startTask(obj, hollowBase, options?.recommendBake)
    },
    [startTask]
  )

  return { runHollowAsync, cancelHollowAsync }
}
