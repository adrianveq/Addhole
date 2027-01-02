import * as React from "react"
import * as THREE from "three"
import {
  ArrayParams,
  DEFAULT_ARRAY_PARAMS,
  EditingGroupState,
  SceneObject,
  ToolMode,
  Vec3,
} from "../types/editor"
import { uid } from "../utils/format"
import { trackToolUsed } from "../utils/analytics"
import {
  computeArrayTransforms,
  computeSelectionBoundsMm,
} from "../three/arrayOps"
import {
  applyWorldMatrixToObject,
  assemblyCsgSignature,
  assemblyHasVisibleHole,
  assemblyShowsUnifiedPreview,
  canGroupSelection,
  descendantsOf,
  duplicateSelectionTree,
  groupSelectionAtCenter,
  isHoleWithinAssembly,
  isVisibleWithinAssembly,
  nextCopyName,
  nextGroupName,
  selectionBBoxCenterInParent,
  selectionRoots,
  worldMatrixOf,
} from "../utils/objectGroups"
import { releaseSceneObjectGeometrySlots } from "../utils/geometryLifecycle"
import { createGroupCsgTask, packSceneObject } from "../three/groupCsgWorker"
import type { AssemblyCsgCacheEntry } from "./useAssemblyCsgCache"

export function useArrayState(params: {
  arrayParams: ArrayParams
  setArrayParams: React.Dispatch<React.SetStateAction<ArrayParams>>
  toolMode: ToolMode
  setToolMode: React.Dispatch<React.SetStateAction<ToolMode>>
  objects: SceneObject[]
  selectedIds: string[]
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  editingGroupState: EditingGroupState | null
  currentFolderId: string | null
  setEditingTextId: React.Dispatch<React.SetStateAction<string | null>>
  setInspectorCollapsed: React.Dispatch<React.SetStateAction<boolean>>
  histFlags: { canUndo: boolean; canRedo: boolean }
  handleUndo: () => void
  handleRedo: () => void
  getLastPastTs: () => number
  getLastFutureTs: () => number
  commitObjects: (
    updater: (prev: SceneObject[]) => SceneObject[],
    recordHistory?: boolean
  ) => void
  revealClonedRootsRef: React.MutableRefObject<(ids: string[]) => void>
  assemblyCsgCacheRef: React.MutableRefObject<Map<string, AssemblyCsgCacheEntry>>
  cancelledAssemblyCsgRef: React.MutableRefObject<Map<string, string>>
  runCsgTask: (
    payload: Parameters<typeof createGroupCsgTask>[0]
  ) => Promise<{ geometry: THREE.BufferGeometry; partCount: number }>
  setLoadingText: React.Dispatch<React.SetStateAction<string>>
}) {
  const {
    arrayParams,
    setArrayParams,
    toolMode,
    setToolMode,
    objects,
    selectedIds,
    setSelectedIds,
    editingGroupState,
    currentFolderId,
    setEditingTextId,
    setInspectorCollapsed,
    histFlags,
    handleUndo,
    handleRedo,
    getLastPastTs,
    getLastFutureTs,
    commitObjects,
    revealClonedRootsRef,
    assemblyCsgCacheRef,
    cancelledAssemblyCsgRef,
    runCsgTask,
    setLoadingText,
  } = params

  const arrayParamsRef = React.useRef<ArrayParams>(arrayParams)
  arrayParamsRef.current = arrayParams
  const arrayHistoryRef = React.useRef<{
    past: Array<{ params: ArrayParams; ts: number }>
    future: Array<{ params: ArrayParams; ts: number }>
    lastEditTs: number
  }>({ past: [], future: [], lastEditTs: 0 })
  const [arrayHistFlags, setArrayHistFlags] = React.useState({
    canUndo: false,
    canRedo: false,
  })
  const syncArrayHistFlags = React.useCallback(() => {
    setArrayHistFlags({
      canUndo: arrayHistoryRef.current.past.length > 0,
      canRedo: arrayHistoryRef.current.future.length > 0,
    })
  }, [])
  const clearArrayHistory = React.useCallback(() => {
    if (
      arrayHistoryRef.current.past.length === 0 &&
      arrayHistoryRef.current.future.length === 0 &&
      arrayHistoryRef.current.lastEditTs === 0
    ) {
      return
    }
    arrayHistoryRef.current = { past: [], future: [], lastEditTs: 0 }
    setArrayHistFlags({ canUndo: false, canRedo: false })
  }, [])

  const lastArrayModeRef =
    React.useRef<Exclude<ArrayParams["mode"], "off">>("linear")
  if (arrayParams.mode !== "off") {
    lastArrayModeRef.current = arrayParams.mode
  }
  const prevSelectedIdsRef = React.useRef<string[]>(selectedIds)
  const suspendedArrayRef = React.useRef<{
    ids: string[]
    params: ArrayParams
  } | null>(null)

  React.useEffect(() => {
    const prevIds = prevSelectedIdsRef.current
    prevSelectedIdsRef.current = selectedIds

    if (toolMode !== "move") {
      suspendedArrayRef.current = null
      clearArrayHistory()
      setArrayParams((prev) =>
        prev.mode === "off" ? prev : { ...prev, mode: "off" }
      )
      return
    }

    if (selectedIds.length === 0) {
      if (prevIds.length > 0 && arrayParamsRef.current.mode !== "off") {
        suspendedArrayRef.current = {
          ids: prevIds,
          params: arrayParamsRef.current,
        }
      }
      clearArrayHistory()
      setArrayParams((prev) =>
        prev.mode === "off" ? prev : { ...prev, mode: "off" }
      )
      return
    }

    if (prevIds.length === 0 && suspendedArrayRef.current) {
      const suspended = suspendedArrayRef.current
      suspendedArrayRef.current = null
      const sameSelection =
        suspended.ids.length === selectedIds.length &&
        (() => {
          const prevSet = new Set(suspended.ids)
          return selectedIds.every((id) => prevSet.has(id))
        })()
      if (arrayParamsRef.current.mode === "off" && sameSelection) {
        arrayParamsRef.current = suspended.params
        setArrayParams(suspended.params)
      }
    }
  }, [toolMode, selectedIds, clearArrayHistory])

  React.useEffect(() => {
    if (arrayParams.mode === "off") {
      clearArrayHistory()
    }
  }, [arrayParams.mode, clearArrayHistory])

  const setArrayParamsWithHistory = React.useCallback<
    React.Dispatch<React.SetStateAction<ArrayParams>>
  >(
    (updater) => {
      setArrayParams((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater
        if (next === prev) return prev
        if (next.mode === "off") {
          suspendedArrayRef.current = null
          arrayHistoryRef.current = { past: [], future: [], lastEditTs: 0 }
          setTimeout(syncArrayHistFlags, 0)
          arrayParamsRef.current = next
          return next
        }
        if (
          prev.mode !== "off" &&
          JSON.stringify(prev) !== JSON.stringify(next)
        ) {
          const now = Date.now()
          if (
            now - arrayHistoryRef.current.lastEditTs > 350 ||
            prev.mode !== next.mode
          ) {
            arrayHistoryRef.current.past.push({ params: prev, ts: now })
            if (arrayHistoryRef.current.past.length > 50) {
              arrayHistoryRef.current.past.shift()
            }
            arrayHistoryRef.current.future = []
            setTimeout(syncArrayHistFlags, 0)
          }
          arrayHistoryRef.current.lastEditTs = now
        }
        arrayParamsRef.current = next
        return next
      })
    },
    [syncArrayHistFlags]
  )

  const arrayCopyInfo = React.useMemo(() => {
    if (
      toolMode !== "move" ||
      arrayParams.mode === "off" ||
      selectedIds.length === 0
    ) {
      return {
        copies: 0,
        total: 0,
        capped: false,
        effectiveRadiusMm: arrayParams.radialRadiusMm,
        selectionSizeMm: undefined as Vec3 | undefined,
      }
    }
    const roots = selectionRoots(objects, selectedIds).filter(
      (r) => !r.isGhostContext
    )
    if (!roots.length) {
      return {
        copies: 0,
        total: 0,
        capped: false,
        effectiveRadiusMm: arrayParams.radialRadiusMm,
        selectionSizeMm: undefined as Vec3 | undefined,
      }
    }
    const bounds = computeSelectionBoundsMm(
      objects,
      roots.map((r) => r.id)
    )
    if (!bounds) {
      return {
        copies: 0,
        total: 0,
        capped: false,
        effectiveRadiusMm: arrayParams.radialRadiusMm,
        selectionSizeMm: undefined as Vec3 | undefined,
      }
    }
    const res = computeArrayTransforms({
      boundsCenterWorldMm: bounds.centerMm,
      boundsSizeWorldMm: bounds.sizeMm,
      localSizeMm: bounds.localSizeMm,
      sourceWorldQuaternion: bounds.singleWorldQuat,
      params: arrayParams,
    })
    return {
      copies: res.copies.length,
      total: res.totalRequestedCopies,
      capped: res.capped,
      effectiveRadiusMm: res.radiusMm ?? arrayParams.radialRadiusMm,
      selectionSizeMm: {
        x: bounds.sizeMm.x,
        y: bounds.sizeMm.y,
        z: bounds.sizeMm.z,
      },
    }
  }, [toolMode, arrayParams, selectedIds, objects])

  const handleOpenArray = React.useCallback(() => {
    if (selectedIds.length === 0) return
    setEditingTextId(null)
    setToolMode("move")
    setInspectorCollapsed(false)
    setArrayParams((prev) =>
      prev.mode === "off" ? { ...prev, mode: lastArrayModeRef.current } : prev
    )
  }, [selectedIds.length])

  const handleToggleArray = React.useCallback(() => {
    setArrayParams((prev) => {
      if (prev.mode === "off") {
        setInspectorCollapsed(false)
        return { ...prev, mode: lastArrayModeRef.current }
      }
      suspendedArrayRef.current = null
      return { ...prev, mode: "off" }
    })
  }, [])

  const handleResetArray = React.useCallback(() => {
    suspendedArrayRef.current = null
    lastArrayModeRef.current = "linear"
    arrayHistoryRef.current = { past: [], future: [], lastEditTs: 0 }
    setArrayHistFlags({ canUndo: false, canRedo: false })
    arrayParamsRef.current = DEFAULT_ARRAY_PARAMS
    setArrayParams(DEFAULT_ARRAY_PARAMS)
  }, [])

  const effectiveHandleUndo = React.useCallback(() => {
    const arrPast = arrayHistoryRef.current.past
    if (
      arrayParamsRef.current.mode !== "off" &&
      arrPast.length > 0 &&
      arrPast[arrPast.length - 1].ts >= getLastPastTs()
    ) {
      const entry = arrPast.pop()!
      const next = entry.params
      arrayHistoryRef.current.future.push({
        params: arrayParamsRef.current,
        ts: Date.now(),
      })
      arrayHistoryRef.current.lastEditTs = 0
      arrayParamsRef.current = next
      setArrayParams(next)
      syncArrayHistFlags()
      return
    }
    handleUndo()
  }, [getLastPastTs, handleUndo, syncArrayHistFlags])

  const effectiveHandleRedo = React.useCallback(() => {
    const arrFuture = arrayHistoryRef.current.future
    if (
      arrayParamsRef.current.mode !== "off" &&
      arrFuture.length > 0 &&
      arrFuture[arrFuture.length - 1].ts >= getLastFutureTs()
    ) {
      const entry = arrFuture.pop()!
      const next = entry.params
      arrayHistoryRef.current.past.push({
        params: arrayParamsRef.current,
        ts: Date.now(),
      })
      arrayHistoryRef.current.lastEditTs = 0
      arrayParamsRef.current = next
      setArrayParams(next)
      syncArrayHistFlags()
      return
    }
    handleRedo()
  }, [getLastFutureTs, handleRedo, syncArrayHistFlags])

  const effectiveHistFlags = React.useMemo(
    () => ({
      canUndo:
        histFlags.canUndo ||
        (arrayParams.mode !== "off" && arrayHistFlags.canUndo),
      canRedo:
        histFlags.canRedo ||
        (arrayParams.mode !== "off" && arrayHistFlags.canRedo),
    }),
    [
      histFlags.canUndo,
      histFlags.canRedo,
      arrayParams.mode,
      arrayHistFlags.canUndo,
      arrayHistFlags.canRedo,
    ]
  )

  const handleApplyArray = React.useCallback(() => {
    if (arrayParams.mode === "off" || !selectedIds.length) return
    trackToolUsed("array")
    const inGroup = Boolean(editingGroupState)

    if (!inGroup) {
      const roots = selectionRoots(objects, selectedIds).filter(
        (r) => !r.isGhostContext
      )
      if (!roots.length) return
      const rootIds = roots.map((r) => r.id)
      const bounds = computeSelectionBoundsMm(objects, rootIds)
      if (!bounds) return
      const result = computeArrayTransforms({
        boundsCenterWorldMm: bounds.centerMm,
        boundsSizeWorldMm: bounds.sizeMm,
        localSizeMm: bounds.localSizeMm,
        sourceWorldQuaternion: bounds.singleWorldQuat,
        params: arrayParams,
      })
      if (!result.copies.length) return

      const linkedIdBySourceId = new Map<string, string>()
      if (arrayParams.linkInstances) {
        for (const r of roots) {
          linkedIdBySourceId.set(r.id, r.instanceGroupId ?? uid("inst"))
        }
      }

      const updatedSources = objects.map((o) => {
        const nextInst = linkedIdBySourceId.get(o.id)
        if (!nextInst || o.instanceGroupId === nextInst) return o
        return { ...o, instanceGroupId: nextInst }
      })

      const namePool: SceneObject[] = [...updatedSources]
      const allClones: SceneObject[] = []
      const allClonedRootIds: string[] = []
      const allSourceIdByCloneId = new Map<string, string>()

      for (const copy of result.copies) {
        const { clones, rootCloneIds, sourceIdByCloneId } =
          duplicateSelectionTree(
            updatedSources,
            rootIds,
            currentFolderId,
            uid,
            { x: 0, y: 0 },
            namePool
          )
        const cloneRootSet = new Set(rootCloneIds)
        const transformedClones = clones.map((clone) => {
          const srcId = sourceIdByCloneId.get(clone.id)
          if (srcId) allSourceIdByCloneId.set(clone.id, srcId)
          if (!cloneRootSet.has(clone.id) || !srcId) return clone
          const srcRoot = updatedSources.find((o) => o.id === srcId)
          if (!srcRoot) return clone
          const targetWorld = copy.deltaMatrix
            .clone()
            .multiply(worldMatrixOf(updatedSources, srcRoot))
          const moved = applyWorldMatrixToObject(
            updatedSources,
            clone,
            targetWorld
          )
          return {
            ...moved,
            instanceGroupId: arrayParams.linkInstances
              ? linkedIdBySourceId.get(srcId)
              : undefined,
          }
        })
        allClones.push(...transformedClones)
        allClonedRootIds.push(...rootCloneIds)
        namePool.push(...transformedClones)
      }

      if (!allClones.length) return

      const combinedObjects = [...updatedSources, ...allClones]
      const allRootIds = [...rootIds, ...allClonedRootIds]
      const shouldGroup =
        arrayParams.groupResult &&
        allRootIds.length >= 2 &&
        canGroupSelection(combinedObjects, allRootIds, currentFolderId)

      const groupId = shouldGroup ? uid("grp") : null
      const groupName = shouldGroup ? nextGroupName(combinedObjects) : ""
      const centerMm = shouldGroup
        ? selectionBBoxCenterInParent(
            combinedObjects,
            allRootIds,
            currentFolderId
          )
        : null
      const finalPreviewObjects =
        shouldGroup && groupId && centerMm
          ? groupSelectionAtCenter(
              combinedObjects,
              allRootIds,
              currentFolderId,
              groupId,
              groupName,
              centerMm
            )
          : combinedObjects

      const missingCsg: Array<{ asm: SceneObject; sig: string }> = []
      for (const asm of allClones) {
        if (
          !asm.isAssembly ||
          !assemblyShowsUnifiedPreview(finalPreviewObjects, asm)
        ) {
          continue
        }
        const sig = assemblyCsgSignature(finalPreviewObjects, asm)
        const srcId = allSourceIdByCloneId.get(asm.id)
        const srcAsm = srcId
          ? updatedSources.find((o) => o.id === srcId && o.isAssembly)
          : undefined
        const cached = srcId ? assemblyCsgCacheRef.current.get(srcId) : undefined
        if (
          cached &&
          srcAsm &&
          cached.sig === assemblyCsgSignature(updatedSources, srcAsm)
        ) {
          assemblyCsgCacheRef.current.set(asm.id, {
            sig,
            geometry: cached.geometry.clone(),
            partCount: cached.partCount,
          })
          cancelledAssemblyCsgRef.current.delete(asm.id)
        } else {
          missingCsg.push({ asm, sig })
        }
      }

      if (shouldGroup && groupId) {
        const newGroup = finalPreviewObjects.find((o) => o.id === groupId)
        if (newGroup && assemblyHasVisibleHole(finalPreviewObjects, groupId)) {
          const hasVisibleSolids = descendantsOf(
            finalPreviewObjects,
            groupId
          ).some(
            (child) =>
              !child.isAssembly &&
              !child.isGhostContext &&
              isVisibleWithinAssembly(finalPreviewObjects, child, groupId) &&
              !isHoleWithinAssembly(finalPreviewObjects, child, groupId)
          )
          if (hasVisibleSolids) {
            missingCsg.push({
              asm: newGroup,
              sig: assemblyCsgSignature(finalPreviewObjects, newGroup),
            })
          }
        }
      }

      const finishCommit = () => {
        commitObjects(() => finalPreviewObjects)
        if (shouldGroup && groupId) {
          setSelectedIds([groupId])
        } else {
          setSelectedIds(allRootIds)
          revealClonedRootsRef.current(allClonedRootIds)
        }
        suspendedArrayRef.current = null
        setArrayParams((prev) => ({ ...prev, mode: "off" }))
      }

      if (!missingCsg.length) {
        finishCommit()
        return
      }

      void (async () => {
        setLoadingText("Updating group...")
        try {
          for (const { asm, sig } of missingCsg) {
            const subset = [asm, ...descendantsOf(finalPreviewObjects, asm.id)]
            const { geometry, partCount } = await runCsgTask({
              type: "assembly",
              objects: subset.map(packSceneObject),
              groupId: asm.id,
            })
            assemblyCsgCacheRef.current.set(asm.id, {
              sig,
              geometry,
              partCount,
            })
            cancelledAssemblyCsgRef.current.delete(asm.id)
          }
          finishCommit()
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") {
            for (const clone of allClones) {
              releaseSceneObjectGeometrySlots(clone)
            }
            return
          }
          console.error(error)
          finishCommit()
        } finally {
          setLoadingText("")
        }
      })()
      return
    }

    // Inside group isolation
    const sources = objects.filter(
      (o) => selectedIds.includes(o.id) && !o.isGhostContext
    )
    if (!sources.length) return
    const sourceIds = sources.map((o) => o.id)
    const bounds = computeSelectionBoundsMm(objects, sourceIds)
    if (!bounds) return
    const result = computeArrayTransforms({
      boundsCenterWorldMm: bounds.centerMm,
      boundsSizeWorldMm: bounds.sizeMm,
      localSizeMm: bounds.localSizeMm,
      sourceWorldQuaternion: bounds.singleWorldQuat,
      params: arrayParams,
    })
    if (!result.copies.length) return

    const linkedIdBySourceId = new Map<string, string>()
    if (arrayParams.linkInstances) {
      for (const s of sources) {
        linkedIdBySourceId.set(s.id, s.instanceGroupId ?? uid("inst"))
      }
    }
    const updatedSources = objects.map((o) => {
      const nextInst = linkedIdBySourceId.get(o.id)
      if (!nextInst || o.instanceGroupId === nextInst) return o
      return { ...o, instanceGroupId: nextInst }
    })

    const namePool = [...updatedSources]
    const allClones: SceneObject[] = []
    for (let cIdx = 0; cIdx < result.copies.length; cIdx++) {
      const copy = result.copies[cIdx]
      for (let i = 0; i < sources.length; i++) {
        const src = sources[i]
        const nextName = nextCopyName(src.name, namePool)
        const baseClone: SceneObject = {
          ...src,
          id: uid(`arr_${cIdx}_${i}`),
          name: nextName,
          geometry: src.geometry.clone(),
          scale: { ...src.scale },
          pos: { ...src.pos },
          rot: { ...src.rot },
          baseDim: { ...src.baseDim },
          isGroupMember: true,
          isGhostContext: false,
          groupChildren: undefined,
          instanceGroupId: arrayParams.linkInstances
            ? linkedIdBySourceId.get(src.id)
            : undefined,
        }
        const targetWorld = copy.deltaMatrix
          .clone()
          .multiply(worldMatrixOf(updatedSources, src))
        const moved = applyWorldMatrixToObject(
          updatedSources,
          baseClone,
          targetWorld
        )
        allClones.push(moved)
        namePool.push(moved)
      }
    }
    if (!allClones.length) return
    const cloneIds = allClones.map((c) => c.id)
    commitObjects(() => [...updatedSources, ...allClones])
    setSelectedIds([...sourceIds, ...cloneIds])
    revealClonedRootsRef.current(cloneIds)
    suspendedArrayRef.current = null
    setArrayParams((prev) => ({ ...prev, mode: "off" }))
  }, [
    arrayParams,
    selectedIds,
    editingGroupState,
    objects,
    currentFolderId,
    commitObjects,
  ])

  return {
    arrayParamsRef,
    setArrayParamsWithHistory,
    arrayCopyInfo,
    handleOpenArray,
    handleToggleArray,
    handleResetArray,
    effectiveHandleUndo,
    effectiveHandleRedo,
    effectiveHistFlags,
    handleApplyArray,
  }
}
