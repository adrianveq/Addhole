import * as React from "react"
import type { BevelClampingWarning } from "../three/bevelGeometry"
import {
  BEVEL_MAX_SHARP_SEGMENTS,
  BEVEL_MAX_TRIANGLES,
} from "../three/bevelTopology"
import type { BevelTopologyStatus } from "../components/viewport/useViewportBevel"
import {
  baseDimCmFromGeometry,
  clearedPrimitiveEdgeFields,
  connectedComponentCount,
  hasCurvedDeform,
} from "../three/geometryOps"
import { compactIndexedGeometry } from "../three/meshTopology"
import {
  applyBevelResultWithStack,
  getStageInputGeometry,
} from "../three/modifierStack"
import { createGroupCsgTask, packGeometry } from "../three/groupCsgWorker"
import { uid } from "../utils/format"
import type { TranslationKey } from "../i18n/translations"
import {
  BevelEdgeDescriptor,
  BevelModifierEntry,
  BevelProfile,
  BevelSelectionScope,
  ConfirmDialogState,
  nextBevelColorIndex,
  SceneObject,
  ToolMode,
} from "../types/editor"

export interface UseBevelActionsOptions {
  objectsRef: React.MutableRefObject<SceneObject[]>
  selectedIds: string[]
  selectedObj: SceneObject | null | undefined
  toolMode: ToolMode
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
  confirmBakeModifiersIfNeeded: (
    targets: SceneObject[],
    exclude?: Array<"Deform" | "Bevel" | "Hollow" | "Inflate">
  ) => Promise<boolean>
  setConfirmDialog: React.Dispatch<React.SetStateAction<ConfirmDialogState | null>>
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
}

export function useBevelActions({
  objectsRef,
  selectedIds,
  selectedObj,
  toolMode,
  patchObject,
  confirmBakeModifiersIfNeeded,
  setConfirmDialog,
  t,
}: UseBevelActionsOptions) {
  const [bevelEntries, setBevelEntries] = React.useState<BevelModifierEntry[]>([])
  const [activeBevelEntryId, setActiveBevelEntryId] = React.useState<string | null>(null)
  const [bevelSelectionScope, setBevelSelectionScope] =
    React.useState<BevelSelectionScope>("chain")
  const [bevelStatus, setBevelStatus] = React.useState<BevelTopologyStatus | null>(null)
  const [bevelWarnings, setBevelWarnings] = React.useState<BevelClampingWarning[]>([])
  const [bevelPreviewWarnings, setBevelPreviewWarnings] = React.useState<
    BevelClampingWarning[]
  >([])
  const [bevelError, setBevelError] = React.useState<string | null>(null)
  const [bevelBusy, setBevelBusy] = React.useState(false)
  const [bevelDragLive, setBevelDragLive] = React.useState(false)
  const [bevelDebouncing, setBevelDebouncing] = React.useState(false)
  const [bevelPreviewOnlyEdges, setBevelPreviewOnlyEdges] = React.useState<
    BevelEdgeDescriptor[] | null
  >(null)

  const bevelDebounceRef = React.useRef<number | null>(null)
  const bevelTaskRef = React.useRef<ReturnType<typeof createGroupCsgTask> | null>(null)
  const bevelLastCommittedSigRef = React.useRef<string>("")
  const bevelEntriesRef = React.useRef<BevelModifierEntry[]>([])
  bevelEntriesRef.current = bevelEntries

  const bevelObjectId =
    toolMode === "bevel" &&
    selectedIds.length === 1 &&
    selectedObj &&
    !selectedObj.isAssembly
      ? selectedObj.id
      : null
  const bevelSavedSig = React.useMemo(() => {
    const mods = selectedObj?.bevelModifiers
    if (!mods || mods.length === 0) return ""
    return JSON.stringify(mods)
  }, [selectedObj?.bevelModifiers])

  React.useEffect(() => {
    setBevelError(null)
    setBevelDragLive(false)
    setBevelDebouncing(false)
    setBevelPreviewOnlyEdges(null)
    if (bevelDebounceRef.current !== null) {
      window.clearTimeout(bevelDebounceRef.current)
      bevelDebounceRef.current = null
    }
    if (!bevelObjectId || !selectedObj) {
      if (bevelTaskRef.current) {
        bevelTaskRef.current.cancel()
        bevelTaskRef.current = null
      }
      setBevelBusy(false)
      setBevelWarnings([])
      setBevelPreviewWarnings([])
      setBevelEntries([])
      setActiveBevelEntryId(null)
      bevelLastCommittedSigRef.current = ""
      return
    }
    // Skip resetting local entries if this sig came from our own live auto-commit
    if (
      bevelSavedSig === bevelLastCommittedSigRef.current &&
      bevelEntriesRef.current.length > 0
    ) {
      return
    }
    bevelLastCommittedSigRef.current = bevelSavedSig
    if (selectedObj.bevelModifiers && selectedObj.bevelModifiers.length > 0) {
      const cloned = selectedObj.bevelModifiers.map((m, idx) => ({
        ...m,
        colorIndex: m.colorIndex ?? idx,
        edges: m.edges.map((e) => ({ ...e })),
      }))
      setBevelEntries(cloned)
      setActiveBevelEntryId(cloned[0].id)
    } else {
      const initial: BevelModifierEntry = {
        id: uid("bvl"),
        colorIndex: 0,
        enabled: true,
        profile: "chamfer",
        sizeMm: 1,
        edges: [],
      }
      setBevelEntries([initial])
      setActiveBevelEntryId(initial.id)
    }
  }, [bevelObjectId, bevelSavedSig])

  const runLiveBevelCompute = React.useCallback(
    async (nextEntries: BevelModifierEntry[]) => {
      if (bevelDebounceRef.current !== null) {
        window.clearTimeout(bevelDebounceRef.current)
        bevelDebounceRef.current = null
      }
      setBevelDebouncing(false)
      const currentObj = objectsRef.current.find((o) => o.id === bevelObjectId)
      if (!currentObj || currentObj.isAssembly) return
      const targetId = currentObj.id

      if (bevelTaskRef.current) {
        bevelTaskRef.current.cancel()
        bevelTaskRef.current = null
      }

      const nonEmpty = nextEntries.filter((e) => e.edges.length > 0)
      const enabledEntries = nonEmpty.filter((e) => e.enabled && e.sizeMm >= 0.05)
      setBevelError(null)

      if (enabledEntries.length === 0) {
        setBevelBusy(false)
        setBevelWarnings([])
        setBevelPreviewWarnings([])
        const nextMods = nonEmpty.length > 0 ? nonEmpty : undefined
        bevelLastCommittedSigRef.current = nextMods ? JSON.stringify(nextMods) : ""
        if (currentObj.bevelBaseGeometry) {
          const restored = currentObj.bevelBaseGeometry.clone()
          restored.computeBoundingBox()
          restored.computeBoundingSphere()
          const stacked = applyBevelResultWithStack(
            currentObj,
            restored,
            nextMods ? currentObj.bevelBaseGeometry : undefined,
            nextMods,
            { skipHollow: true }
          )
          if (stacked.pendingHollowBase) {
            const hollowBase = stacked.pendingHollowBase
            const hollowTask = createGroupCsgTask({
              type: "hollow",
              geometry: packGeometry(hollowBase),
              scale: { ...currentObj.scale },
              rot: { ...currentObj.rot },
              thicknessMm: currentObj.hollowMm!,
              openTop: Boolean(currentObj.hollowOpenTop),
              openBottom: Boolean(currentObj.hollowOpenBottom),
              openTopMm: currentObj.hollowOpenTopMm ?? 1,
              openBottomMm: currentObj.hollowOpenBottomMm ?? 1,
              tryFastCore: !hasCurvedDeform(currentObj.deform),
            })
            bevelTaskRef.current = hollowTask
            setBevelBusy(true)
            try {
              const { geometry: hollowed, partCount } = await hollowTask.promise
              if (bevelTaskRef.current !== hollowTask) {
                hollowed.dispose()
                return
              }
              bevelTaskRef.current = null
              patchObject(
                targetId,
                () => ({
                  ...stacked.object,
                  geometry: hollowed,
                  hollowBaseGeometry: hollowBase,
                  partCount: Math.max(1, partCount),
                  baseDim: baseDimCmFromGeometry(hollowed),
                }),
                true
              )
            } catch (err) {
              if (
                err instanceof Error &&
                (err.name === "AbortError" || /cancel/i.test(err.message))
              ) {
                return
              }
              console.error("[Addhole Bevel] Hollow reapply failed:", err)
              setBevelError(t("inspector.bevel.errHollowReapply"))
              patchObject(
                targetId,
                () => ({
                  ...stacked.object,
                  partCount: Math.max(
                    1,
                    connectedComponentCount(stacked.object.geometry)
                  ),
                  baseDim: baseDimCmFromGeometry(stacked.object.geometry),
                }),
                true
              )
            } finally {
              setBevelBusy(false)
              setBevelPreviewOnlyEdges(null)
            }
          } else {
            patchObject(
              targetId,
              () => ({
                ...stacked.object,
                partCount: Math.max(
                  1,
                  connectedComponentCount(stacked.object.geometry)
                ),
                baseDim: baseDimCmFromGeometry(stacked.object.geometry),
              }),
              true
            )
          }
        } else if (nextMods || currentObj.bevelModifiers?.length) {
          patchObject(
            targetId,
            (o) => ({
              ...o,
              bevelModifiers: nextMods,
            }),
            true
          )
        }
        return
      }

      if (
        !(await confirmBakeModifiersIfNeeded(
          [currentObj],
          ["Bevel", "Deform", "Hollow"]
        ))
      ) {
        if (currentObj.bevelModifiers && currentObj.bevelModifiers.length > 0) {
          const restored = currentObj.bevelModifiers.map((m, idx) => ({
            ...m,
            colorIndex: m.colorIndex ?? idx,
            edges: m.edges.map((e) => ({ ...e })),
          }))
          setBevelEntries(restored)
          setActiveBevelEntryId(restored[0].id)
        } else {
          const fresh: BevelModifierEntry = {
            id: uid("bvl"),
            colorIndex: 0,
            enabled: true,
            profile: "chamfer",
            sizeMm: 1,
            edges: [],
          }
          setBevelEntries([fresh])
          setActiveBevelEntryId(fresh.id)
        }
        return
      }

      const baseGeomSource = getStageInputGeometry(currentObj, "bevel")
      const task = createGroupCsgTask({
        type: "bevel",
        geometry: packGeometry(baseGeomSource),
        scale: { ...currentObj.scale },
        entries: enabledEntries,
      })
      bevelTaskRef.current = task
      setBevelBusy(true)

      try {
        const {
          geometry,
          partCount,
          bevelWarnings: workerWarnings,
        } = await task.promise
        if (bevelTaskRef.current !== task) {
          geometry.dispose()
          return
        }
        bevelTaskRef.current = null
        if (workerWarnings) {
          setBevelWarnings(workerWarnings)
        }
        const storedBase = currentObj.bevelBaseGeometry
          ? currentObj.bevelBaseGeometry
          : compactIndexedGeometry(baseGeomSource.clone(), true)
        const nextMods = nonEmpty.map((m) => ({
          ...m,
          edges: m.edges.map((e) => ({ ...e })),
        }))
        bevelLastCommittedSigRef.current = JSON.stringify(nextMods)
        const latestObj =
          objectsRef.current.find((o) => o.id === targetId) ?? currentObj
        const stacked = applyBevelResultWithStack(
          latestObj,
          geometry,
          storedBase,
          nextMods,
          { skipHollow: true }
        )
        if (stacked.pendingHollowBase) {
          const hollowBase = stacked.pendingHollowBase
          const hollowTask = createGroupCsgTask({
            type: "hollow",
            geometry: packGeometry(hollowBase),
            scale: { ...latestObj.scale },
            rot: { ...latestObj.rot },
            thicknessMm: latestObj.hollowMm!,
            openTop: Boolean(latestObj.hollowOpenTop),
            openBottom: Boolean(latestObj.hollowOpenBottom),
            openTopMm: latestObj.hollowOpenTopMm ?? 1,
            openBottomMm: latestObj.hollowOpenBottomMm ?? 1,
            tryFastCore: !hasCurvedDeform(latestObj.deform),
          })
          bevelTaskRef.current = hollowTask
          const { geometry: hollowed, partCount: hollowPartCount } =
            await hollowTask.promise
          if (bevelTaskRef.current !== hollowTask) {
            hollowed.dispose()
            return
          }
          bevelTaskRef.current = null
          patchObject(
            targetId,
            (o) => ({
              ...o,
              geometry: hollowed,
              bevelBaseGeometry: stacked.object.bevelBaseGeometry,
              bevelModifiers: stacked.object.bevelModifiers,
              deformBaseGeometry: stacked.object.deformBaseGeometry,
              hollowBaseGeometry: hollowBase,
              partCount: Math.max(1, hollowPartCount),
              baseDim: baseDimCmFromGeometry(hollowed),
              inflateBaseGeometry: undefined,
              inflateMm: undefined,
              primitiveKind: undefined,
              ...clearedPrimitiveEdgeFields(),
            }),
            true
          )
        } else {
          patchObject(
            targetId,
            (o) => ({
              ...o,
              geometry: stacked.object.geometry,
              bevelBaseGeometry: stacked.object.bevelBaseGeometry,
              bevelModifiers: stacked.object.bevelModifiers,
              deformBaseGeometry: stacked.object.deformBaseGeometry,
              hollowBaseGeometry: stacked.object.hollowBaseGeometry,
              partCount: Math.max(1, partCount),
              baseDim: baseDimCmFromGeometry(stacked.object.geometry),
              inflateBaseGeometry: undefined,
              inflateMm: undefined,
              primitiveKind: undefined,
              ...clearedPrimitiveEdgeFields(),
            }),
            true
          )
        }
      } catch (err) {
        if (
          err instanceof Error &&
          (err.name === "AbortError" || /cancel/i.test(err.message))
        ) {
          return
        }
        const msg = err instanceof Error ? err.message : ""
        if (msg.includes("BEVEL_NON_MANIFOLD")) {
          setBevelError(t("inspector.bevel.errNonManifold"))
        } else if (msg.includes("BEVEL_TOO_DENSE")) {
          setBevelError(
            t("inspector.bevel.tooDense", {
              max: Math.round(BEVEL_MAX_TRIANGLES / 1000),
              maxEdges: Math.round(BEVEL_MAX_SHARP_SEGMENTS / 1000),
            })
          )
        } else if (msg.includes("BEVEL_EMPTY_RESULT")) {
          setBevelError(t("inspector.bevel.errEmpty"))
        } else {
          console.error("[Addhole Bevel] Apply failed:", err)
          setBevelError(t("inspector.bevel.errFailed"))
        }
      } finally {
        if (bevelTaskRef.current === task || bevelTaskRef.current === null) {
          setBevelBusy(false)
          setBevelPreviewOnlyEdges(null)
        }
      }
    },
    [bevelObjectId, confirmBakeModifiersIfNeeded, objectsRef, patchObject, t]
  )

  const handleBevelAddEntry = React.useCallback(() => {
    setBevelError(null)
    const emptyExisting = bevelEntriesRef.current.find((e) => e.edges.length === 0)
    if (emptyExisting) {
      setActiveBevelEntryId(emptyExisting.id)
      return
    }
    setBevelEntries((prev) => {
      const existingInPrev = prev.find((e) => e.edges.length === 0)
      if (existingInPrev) {
        setActiveBevelEntryId(existingInPrev.id)
        return prev
      }
      const next: BevelModifierEntry = {
        id: uid("bvl"),
        colorIndex: nextBevelColorIndex(prev),
        enabled: true,
        profile: "chamfer",
        sizeMm: 1,
        edges: [],
      }
      setActiveBevelEntryId(next.id)
      return [...prev, next]
    })
  }, [])

  const handleBevelUpdateEntry = React.useCallback(
    (
      id: string,
      patch: Partial<
        Pick<
          BevelModifierEntry,
          "name" | "enabled" | "profile" | "sizeMm" | "edges"
        >
      >,
      commitImmediate = true
    ) => {
      setBevelError(null)
      setBevelPreviewOnlyEdges(null)
      const next = bevelEntriesRef.current.map((entry) =>
        entry.id === id ? { ...entry, ...patch } : entry
      )
      setBevelEntries(next)
      if ("name" in patch) {
        if (bevelObjectId) {
          patchObject(bevelObjectId, (obj) =>
            obj.bevelModifiers
              ? {
                  ...obj,
                  bevelModifiers: obj.bevelModifiers.map((entry) =>
                    entry.id === id ? { ...entry, name: patch.name } : entry
                  ),
                }
              : obj
          )
        }
        return
      }
      if (!commitImmediate) return
      if (patch.sizeMm !== undefined && patch.edges === undefined) {
        setBevelDebouncing(true)
        if (bevelDebounceRef.current !== null) {
          window.clearTimeout(bevelDebounceRef.current)
        }
        bevelDebounceRef.current = window.setTimeout(() => {
          bevelDebounceRef.current = null
          setBevelDebouncing(false)
          void runLiveBevelCompute(bevelEntriesRef.current)
        }, 220)
      } else {
        if (bevelDebounceRef.current !== null) {
          window.clearTimeout(bevelDebounceRef.current)
          bevelDebounceRef.current = null
          setBevelDebouncing(false)
        }
        void runLiveBevelCompute(next)
      }
    },
    [bevelObjectId, patchObject, runLiveBevelCompute]
  )

  const handleBevelDragSizeLive = React.useCallback(
    (entryId: string, sizeMm: number, profile?: BevelProfile) => {
      setBevelDragLive(true)
      setBevelPreviewOnlyEdges(null)
      setBevelError(null)
      setBevelEntries((prev) =>
        prev.map((entry) =>
          entry.id === entryId
            ? { ...entry, sizeMm, ...(profile ? { profile } : {}) }
            : entry
        )
      )
    },
    []
  )

  const handleBevelSizeDragStart = React.useCallback(() => {
    setBevelPreviewOnlyEdges(null)
    setBevelDragLive(true)
  }, [])

  const handleBevelSizeDragEnd = React.useCallback(() => {
    setBevelDragLive(false)
    void runLiveBevelCompute(bevelEntriesRef.current)
  }, [runLiveBevelCompute])

  const handleBevelDeleteEntry = React.useCallback(
    (id: string) => {
      setBevelError(null)
      setBevelPreviewOnlyEdges(null)
      const prev = bevelEntriesRef.current
      const remaining = prev.filter((e) => e.id !== id)
      let next: BevelModifierEntry[]
      if (remaining.length === 0) {
        const fresh: BevelModifierEntry = {
          id: uid("bvl"),
          enabled: true,
          profile: "chamfer",
          sizeMm: 1,
          edges: [],
        }
        setActiveBevelEntryId(fresh.id)
        next = [fresh]
      } else {
        if (activeBevelEntryId === id) {
          setActiveBevelEntryId(remaining[0].id)
        }
        next = remaining
      }
      setBevelEntries(next)
      void runLiveBevelCompute(next)
    },
    [activeBevelEntryId, runLiveBevelCompute]
  )

  const handleBevelToggleAllEnabled = React.useCallback(
    (enabled: boolean) => {
      const prev = bevelEntriesRef.current
      if (!prev.some((entry) => entry.enabled !== enabled)) return
      setBevelError(null)
      setBevelPreviewOnlyEdges(null)
      if (bevelDebounceRef.current !== null) {
        window.clearTimeout(bevelDebounceRef.current)
        bevelDebounceRef.current = null
        setBevelDebouncing(false)
      }
      const next = prev.map((entry) => ({ ...entry, enabled }))
      setBevelEntries(next)
      void runLiveBevelCompute(next)
    },
    [runLiveBevelCompute]
  )

  const handleBevelReorderEntries = React.useCallback(
    (fromId: string, targetId: string, placement: "before" | "after") => {
      if (fromId === targetId) return
      const prev = bevelEntriesRef.current
      const fromIdx = prev.findIndex((e) => e.id === fromId)
      if (fromIdx < 0) return
      const moved = prev[fromIdx]
      const without = prev.filter((e) => e.id !== fromId)
      const targetIdx = without.findIndex((e) => e.id === targetId)
      if (targetIdx < 0) return
      const insertIdx = placement === "before" ? targetIdx : targetIdx + 1
      const next = [
        ...without.slice(0, insertIdx),
        moved,
        ...without.slice(insertIdx),
      ]
      if (next.every((e, idx) => e.id === prev[idx]?.id)) return
      setBevelError(null)
      setBevelPreviewOnlyEdges(null)
      setBevelEntries(next)
      if (next.some((e) => e.enabled && e.edges.length > 0)) {
        void runLiveBevelCompute(next)
      } else if (bevelObjectId) {
        patchObject(bevelObjectId, (obj) =>
          obj.bevelModifiers ? { ...obj, bevelModifiers: next } : obj
        )
      }
    },
    [bevelObjectId, patchObject, runLiveBevelCompute]
  )

  const handleBevelToggleEdges = React.useCallback(
    (descriptors: BevelEdgeDescriptor[], shiftKey = false) => {
      if (!descriptors.length) return
      setBevelError(null)
      const sameDesc = (a: BevelEdgeDescriptor, b: BevelEdgeDescriptor) =>
        a.closed === b.closed &&
        a.sign === b.sign &&
        Math.hypot(
          a.mid[0] - b.mid[0],
          a.mid[1] - b.mid[1],
          a.mid[2] - b.mid[2]
        ) < 0.12

      let list = bevelEntriesRef.current
      if (shiftKey) {
        const owner = list.find((entry) =>
          descriptors.some((d) => entry.edges.some((e) => sameDesc(e, d)))
        )
        if (owner) {
          setActiveBevelEntryId(owner.id)
        }
        return
      }
      let targetId = activeBevelEntryId
      if (!list.length) {
        const fresh: BevelModifierEntry = {
          id: uid("bvl"),
          enabled: true,
          profile: "chamfer",
          sizeMm: 1,
          edges: [],
        }
        list = [fresh]
        targetId = fresh.id
        setActiveBevelEntryId(fresh.id)
      }
      const activeIdx = Math.max(
        0,
        list.findIndex((e) => e.id === targetId)
      )
      const active = list[activeIdx]
      const allPresentInActive = descriptors.every((d) =>
        active.edges.some((e) => sameDesc(e, d))
      )

      const next = list.map((entry, idx) => {
        if (idx === activeIdx) {
          if (allPresentInActive) {
            return {
              ...entry,
              edges: entry.edges.filter(
                (e) => !descriptors.some((d) => sameDesc(e, d))
              ),
            }
          }
          const nextEdges = [...entry.edges]
          for (const d of descriptors) {
            if (!nextEdges.some((e) => sameDesc(e, d))) {
              nextEdges.push(d)
            }
          }
          return { ...entry, edges: nextEdges }
        }
        if (allPresentInActive) return entry
        return {
          ...entry,
          edges: entry.edges.filter(
            (e) => !descriptors.some((d) => sameDesc(e, d))
          ),
        }
      })

      if (allPresentInActive) {
        setBevelPreviewOnlyEdges([])
      } else {
        const addedDescriptors = descriptors.filter(
          (d) => !active.edges.some((e) => sameDesc(e, d))
        )
        setBevelPreviewOnlyEdges(addedDescriptors)
      }
      setBevelEntries(next)
      void runLiveBevelCompute(next)
    },
    [activeBevelEntryId, runLiveBevelCompute]
  )

  const handleBevelSelectEdgesForDrag = React.useCallback(
    (
      descriptors: BevelEdgeDescriptor[]
    ): { entryId: string; sizeMm: number } | null => {
      if (!descriptors.length) return null
      setBevelError(null)
      const sameDesc = (a: BevelEdgeDescriptor, b: BevelEdgeDescriptor) =>
        a.closed === b.closed &&
        a.sign === b.sign &&
        Math.hypot(
          a.mid[0] - b.mid[0],
          a.mid[1] - b.mid[1],
          a.mid[2] - b.mid[2]
        ) < 0.12

      let list = bevelEntriesRef.current
      let targetId = activeBevelEntryId
      if (!list.length) {
        const fresh: BevelModifierEntry = {
          id: uid("bvl"),
          enabled: true,
          profile: "chamfer",
          sizeMm: 1,
          edges: [],
        }
        list = [fresh]
        targetId = fresh.id
        setActiveBevelEntryId(fresh.id)
      }
      const activeIdx = Math.max(
        0,
        list.findIndex((e) => e.id === targetId)
      )
      const active = list[activeIdx]
      const allPresentInActive = descriptors.every((d) =>
        active.edges.some((e) => sameDesc(e, d))
      )

      if (!allPresentInActive) {
        const next = list.map((entry, idx) => {
          if (idx === activeIdx) {
            const nextEdges = [...entry.edges]
            for (const d of descriptors) {
              if (!nextEdges.some((e) => sameDesc(e, d))) {
                nextEdges.push(d)
              }
            }
            return { ...entry, edges: nextEdges }
          }
          return {
            ...entry,
            edges: entry.edges.filter(
              (e) => !descriptors.some((d) => sameDesc(e, d))
            ),
          }
        })
        setBevelEntries(next)
      }
      setBevelPreviewOnlyEdges(null)
      setBevelDragLive(true)
      return { entryId: active.id, sizeMm: active.sizeMm }
    },
    [activeBevelEntryId]
  )

  const handleBakeBevel = React.useCallback(() => {
    if (!selectedObj) return
    setBevelError(null)
    if (bevelDebounceRef.current !== null) {
      window.clearTimeout(bevelDebounceRef.current)
      bevelDebounceRef.current = null
    }
    setBevelDebouncing(false)
    if (bevelTaskRef.current) {
      bevelTaskRef.current.cancel()
      bevelTaskRef.current = null
    }
    setBevelBusy(false)
    setBevelPreviewOnlyEdges(null)
    bevelLastCommittedSigRef.current = ""
    if (selectedObj.bevelBaseGeometry || selectedObj.bevelModifiers?.length) {
      patchObject(
        selectedObj.id,
        (o) => ({
          ...o,
          bevelBaseGeometry: undefined,
          bevelModifiers: undefined,
        }),
        true
      )
    }
    const fresh: BevelModifierEntry = {
      id: uid("bvl"),
      enabled: true,
      profile: "chamfer",
      sizeMm: 1,
      edges: [],
    }
    setBevelEntries([fresh])
    setActiveBevelEntryId(fresh.id)
  }, [patchObject, selectedObj])

  const executeResetBevel = React.useCallback(() => {
    if (!selectedObj) return
    setBevelError(null)
    if (bevelDebounceRef.current !== null) {
      window.clearTimeout(bevelDebounceRef.current)
      bevelDebounceRef.current = null
    }
    setBevelDebouncing(false)
    if (bevelTaskRef.current) {
      bevelTaskRef.current.cancel()
      bevelTaskRef.current = null
    }
    setBevelBusy(false)
    setBevelPreviewOnlyEdges(null)
    bevelLastCommittedSigRef.current = ""
    if (selectedObj.bevelBaseGeometry) {
      const restored = selectedObj.bevelBaseGeometry.clone()
      restored.computeBoundingBox()
      restored.computeBoundingSphere()
      const stacked = applyBevelResultWithStack(
        selectedObj,
        restored,
        undefined,
        undefined,
        { skipHollow: false }
      )
      patchObject(
        selectedObj.id,
        () => ({
          ...stacked.object,
          partCount: Math.max(
            1,
            connectedComponentCount(stacked.object.geometry)
          ),
          baseDim: baseDimCmFromGeometry(stacked.object.geometry),
        }),
        true
      )
    }
    const fresh: BevelModifierEntry = {
      id: uid("bvl"),
      enabled: true,
      profile: "chamfer",
      sizeMm: 1,
      edges: [],
    }
    setBevelEntries([fresh])
    setActiveBevelEntryId(fresh.id)
  }, [patchObject, selectedObj])

  const handleResetBevel = React.useCallback(() => {
    if (!selectedObj) return
    const count = bevelEntriesRef.current.length
    if (count > 1) {
      setConfirmDialog({
        title: t("app.confirm.deleteBevelsTitle"),
        message: t("app.confirm.deleteBevelsMsg", { count }),
        confirmLabel: t("app.confirm.deleteAll"),
        onConfirm: () => {
          executeResetBevel()
          setConfirmDialog(null)
        },
      })
      return
    }
    executeResetBevel()
  }, [executeResetBevel, selectedObj, setConfirmDialog, t])

  const bevelProps = React.useMemo(
    () => ({
      entries: bevelEntries,
      activeEntryId: activeBevelEntryId,
      setActiveEntryId: setActiveBevelEntryId,
      selectionScope: bevelSelectionScope,
      setSelectionScope: setBevelSelectionScope,
      status: bevelStatus,
      warnings: bevelDragLive ? bevelPreviewWarnings : bevelWarnings,
      error: bevelError,
      isBusy: bevelBusy,
      onAddEntry: handleBevelAddEntry,
      onUpdateEntry: handleBevelUpdateEntry,
      onSizeDragStart: handleBevelSizeDragStart,
      onSizeDragEnd: handleBevelSizeDragEnd,
      onDeleteEntry: handleBevelDeleteEntry,
      onToggleAllEnabled: handleBevelToggleAllEnabled,
      onReorderEntries: handleBevelReorderEntries,
      onBake: handleBakeBevel,
      onReset: handleResetBevel,
    }),
    [
      bevelEntries,
      activeBevelEntryId,
      setActiveBevelEntryId,
      bevelSelectionScope,
      setBevelSelectionScope,
      bevelStatus,
      bevelDragLive,
      bevelPreviewWarnings,
      bevelWarnings,
      bevelError,
      bevelBusy,
      handleBevelAddEntry,
      handleBevelUpdateEntry,
      handleBevelSizeDragStart,
      handleBevelSizeDragEnd,
      handleBevelDeleteEntry,
      handleBevelToggleAllEnabled,
      handleBevelReorderEntries,
      handleBakeBevel,
      handleResetBevel,
    ]
  )

  return {
    bevelProps,
    bevelObjectId,
    bevelEntries,
    activeBevelEntryId,
    setActiveBevelEntryId,
    bevelSelectionScope,
    setBevelSelectionScope,
    bevelStatus,
    setBevelStatus,
    bevelWarnings,
    bevelPreviewWarnings,
    setBevelPreviewWarnings,
    bevelError,
    setBevelError,
    bevelBusy,
    bevelDragLive,
    bevelDebouncing,
    bevelPreviewOnlyEdges,
    bevelEntriesRef,
    runLiveBevelCompute,
    handleBevelAddEntry,
    handleBevelUpdateEntry,
    handleBevelDragSizeLive,
    handleBevelSizeDragStart,
    handleBevelSizeDragEnd,
    handleBevelDeleteEntry,
    handleBevelToggleAllEnabled,
    handleBevelReorderEntries,
    handleBevelToggleEdges,
    handleBevelSelectEdgesForDrag,
    handleBakeBevel,
    executeResetBevel,
    handleResetBevel,
  }
}
