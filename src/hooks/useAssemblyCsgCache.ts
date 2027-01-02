import * as React from "react"
import * as THREE from "three"
import { SceneControllerHandle, SceneObject } from "../types/editor"
import {
  assemblyCsgSignature,
  assemblyShowsUnifiedPreview,
  descendantsOf,
} from "../utils/objectGroups"
import {
  createGroupCsgExportTask,
  createGroupCsgTask,
  packSceneObject,
} from "../three/groupCsgWorker"

export interface AssemblyCsgCacheEntry {
  sig: string
  geometry: THREE.BufferGeometry
  partCount: number
}

export function useAssemblyCsgCache(params: {
  objectsRef: React.MutableRefObject<SceneObject[]>
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  activeCsgTaskRef: React.MutableRefObject<
    | ReturnType<typeof createGroupCsgTask>
    | ReturnType<typeof createGroupCsgExportTask>
    | null
  >
  setCanCancelCsgTask: React.Dispatch<React.SetStateAction<boolean>>
  setLoadingText: React.Dispatch<React.SetStateAction<string>>
  advanceLoadingProgress: (
    fraction: number,
    stage?: string,
    exact?: boolean
  ) => void
}) {
  const {
    objectsRef,
    sceneRef,
    activeCsgTaskRef,
    setCanCancelCsgTask,
    setLoadingText,
    advanceLoadingProgress,
  } = params

  const assemblyCsgCacheRef = React.useRef<Map<string, AssemblyCsgCacheEntry>>(
    new Map()
  )
  const assemblyCsgFlightRef = React.useRef<
    Map<
      string,
      {
        sig: string
        quiet: boolean
        task: ReturnType<typeof createGroupCsgTask>
      }
    >
  >(new Map())
  const assemblyCsgWaitRef = React.useRef<
    Map<string, { sig: string; quiet: boolean; timer: number }>
  >(new Map())
  const assemblyCsgNextRef = React.useRef<
    Map<string, { sig: string; quiet: boolean }>
  >(new Map())
  const cancelledAssemblyCsgRef = React.useRef<Map<string, string>>(new Map())
  const [assemblyCsgVersion, setAssemblyCsgVersion] = React.useState(0)

  const shownAssemblyGeometry = (groupId: string) =>
    (
      sceneRef.current as {
        csgPreviewMap?: Map<string, { mesh: THREE.Mesh }>
      } | null
    )?.csgPreviewMap?.get(groupId)?.mesh.geometry

  const runAssemblyCsg = React.useCallback((groupId: string) => {
    if (assemblyCsgFlightRef.current.has(groupId)) return
    const currentObjects = objectsRef.current
    const group = currentObjects.find((o) => o.id === groupId && o.isAssembly)
    if (!group || !assemblyShowsUnifiedPreview(currentObjects, group)) return
    const sig = assemblyCsgSignature(currentObjects, group)
    if (assemblyCsgCacheRef.current.get(groupId)?.sig === sig) return
    if (cancelledAssemblyCsgRef.current.get(groupId) === sig) return

    const quiet =
      assemblyCsgNextRef.current.get(groupId)?.quiet ??
      assemblyCsgWaitRef.current.get(groupId)?.quiet ??
      true
    assemblyCsgNextRef.current.delete(groupId)
    const task = createGroupCsgTask(
      {
        type: "assembly",
        objects: [group, ...descendantsOf(currentObjects, groupId)].map(
          packSceneObject
        ),
        groupId,
      },
      quiet ? undefined : advanceLoadingProgress
    )
    assemblyCsgFlightRef.current.set(groupId, { sig, quiet, task })
    if (!quiet) {
      activeCsgTaskRef.current = task
      setCanCancelCsgTask(true)
      setLoadingText("Updating group...")
    }
    task.promise
      .then(({ geometry, partCount }) => {
        const latestObjects = objectsRef.current
        const latest = latestObjects.find(
          (object) => object.id === groupId && object.isAssembly
        )
        const latestSig =
          latest && assemblyShowsUnifiedPreview(latestObjects, latest)
            ? assemblyCsgSignature(latestObjects, latest)
            : null
        if (latestSig !== sig) {
          geometry.dispose()
          if (latestSig) {
            assemblyCsgNextRef.current.set(groupId, { sig: latestSig, quiet })
          }
          return
        }
        const prev = assemblyCsgCacheRef.current.get(groupId)
        assemblyCsgCacheRef.current.set(groupId, { sig, geometry, partCount })
        const shown = shownAssemblyGeometry(groupId)
        if (prev && prev.geometry !== geometry && prev.geometry !== shown) {
          prev.geometry.dispose()
        }
        cancelledAssemblyCsgRef.current.delete(groupId)
        setAssemblyCsgVersion((version) => version + 1)
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name === "AbortError") {
          cancelledAssemblyCsgRef.current.set(groupId, sig)
        } else {
          console.error(error)
        }
      })
      .finally(() => {
        if (assemblyCsgFlightRef.current.get(groupId)?.sig === sig) {
          assemblyCsgFlightRef.current.delete(groupId)
        }
        if (activeCsgTaskRef.current === task) {
          activeCsgTaskRef.current = null
          setCanCancelCsgTask(false)
        }
        if (!quiet) setLoadingText("")
        if (assemblyCsgNextRef.current.has(groupId)) {
          assemblyCsgNextRef.current.delete(groupId)
          runAssemblyCsg(groupId)
        }
      })
  }, [])

  const requestAssemblyCsg = React.useCallback(
    (groupId: string, options?: { quiet?: boolean }) => {
      const quiet = Boolean(options?.quiet)
      const currentObjects = objectsRef.current
      const group = currentObjects.find(
        (object) => object.id === groupId && object.isAssembly
      )
      if (!group || !assemblyShowsUnifiedPreview(currentObjects, group)) return
      const sig = assemblyCsgSignature(currentObjects, group)
      if (assemblyCsgCacheRef.current.get(groupId)?.sig === sig) return
      if (cancelledAssemblyCsgRef.current.get(groupId) === sig) return

      const flight = assemblyCsgFlightRef.current.get(groupId)
      if (flight) {
        if (flight.sig !== sig) {
          assemblyCsgNextRef.current.set(groupId, { sig, quiet })
        }
        return
      }

      const waiting = assemblyCsgWaitRef.current.get(groupId)
      if (waiting?.sig === sig) return
      if (waiting) window.clearTimeout(waiting.timer)
      const timer = window.setTimeout(() => {
        assemblyCsgWaitRef.current.delete(groupId)
        runAssemblyCsg(groupId)
      }, 150)
      assemblyCsgWaitRef.current.set(groupId, { sig, quiet, timer })
    },
    [runAssemblyCsg]
  )

  return {
    assemblyCsgCacheRef,
    assemblyCsgFlightRef,
    assemblyCsgWaitRef,
    assemblyCsgNextRef,
    cancelledAssemblyCsgRef,
    assemblyCsgVersion,
    setAssemblyCsgVersion,
    runAssemblyCsg,
    requestAssemblyCsg,
  }
}
