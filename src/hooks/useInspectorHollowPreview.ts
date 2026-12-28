import * as React from "react"
import { SceneObject, ToolMode } from "../types/editor"
import { applyHollowModifier, baseDimCmFromGeometry, hasCurvedDeform } from "../three/geometryOps"
import { createGroupCsgTask, packGeometry } from "../three/groupCsgWorker"
import {
  MeshOpRestore,
  captureMeshOpRestore,
  disposeMeshOpRestore,
  restoreFromMeshOp,
} from "../components/inspector/meshOpRestore"
import { SHOW_OPEN_FACES } from "../components/inspector/HollowSection"

const FLAT_TOP_PRIMITIVES = new Set(["box", "cylinder", "prism", "pipe", "text"])
const FLAT_BOTTOM_PRIMITIVES = new Set([
  "box",
  "cylinder",
  "prism",
  "pipe",
  "text",
  "hemisphere",
  "cone",
  "pyramid",
  "wedge",
])

function defaultOpenOffsetMm(obj: SceneObject, side: "top" | "bottom"): number {
  const upright =
    Math.abs(obj.rot.x) < 1e-2 && Math.abs(obj.rot.y) < 1e-2
  if (upright && obj.primitiveKind) {
    const flatSet = side === "top" ? FLAT_TOP_PRIMITIVES : FLAT_BOTTOM_PRIMITIVES
    if (flatSet.has(obj.primitiveKind)) return 0
  }
  return 1
}

export interface UseInspectorHollowPreviewOptions {
  selectedObj: SceneObject
  selectedIds: string[]
  isSingleMeshSelected: boolean
  toolMode: ToolMode
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function useInspectorHollowPreview({
  selectedObj,
  selectedIds,
  isSingleMeshSelected,
  toolMode,
  patchObject,
}: UseInspectorHollowPreviewOptions) {
  const [wallInput, setWallInput] = React.useState("0.00")
  const [openTop, setOpenTop] = React.useState(false)
  const [openBottom, setOpenBottom] = React.useState(false)
  const [openTopMm, setOpenTopMm] = React.useState(() =>
    defaultOpenOffsetMm(selectedObj, "top")
  )
  const [openBottomMm, setOpenBottomMm] = React.useState(() =>
    defaultOpenOffsetMm(selectedObj, "bottom")
  )
  const [hollowMessage, setHollowMessage] = React.useState<{
    text: string
    error: boolean
  } | null>(null)
  const hollowEditSessionRef = React.useRef<string | null>(null)
  const hollowJobRef = React.useRef<{
    id: string
    thickness: number
    openTop: boolean
    openBottom: boolean
    openTopMm: number
    openBottomMm: number
  } | null>(null)
  const hollowFrameRef = React.useRef<number | null>(null)
  const hollowWorkerTaskRef = React.useRef<ReturnType<
    typeof createGroupCsgTask
  > | null>(null)
  const hollowAutoStartRef = React.useRef<string | null>(null)
  const [hollowBusy, setHollowBusy] = React.useState<{
    progress: number
    startedAt: number
  } | null>(null)
  const hollowPendingRestoreRef = React.useRef<Map<string, MeshOpRestore>>(
    new Map()
  )
  const hollowSuppressedRef = React.useRef<Set<string>>(new Set())
  const prevToolModeRef = React.useRef(toolMode)

  const wallThickness = (() => {
    const parsed = parseFloat(wallInput.replace(",", "."))
    if (!Number.isFinite(parsed)) return 0
    return Math.min(20, Math.max(0, Math.round(parsed * 100) / 100))
  })()
  const hollowPreviewThickness = wallThickness >= 0.05 ? wallThickness : 0
  const hollowActive = Math.abs(selectedObj.hollowMm ?? 0) > 1e-6
  const canResetHollow = isSingleMeshSelected && hollowActive

  React.useEffect(() => {
    if (hollowEditSessionRef.current === `${selectedObj.id}:active`) return
    setWallInput((selectedObj.hollowMm ?? 0).toFixed(2))
    setOpenTop(selectedObj.hollowOpenTop ?? false)
    setOpenBottom(selectedObj.hollowOpenBottom ?? false)
    setOpenTopMm(
      selectedObj.hollowOpenTopMm ?? defaultOpenOffsetMm(selectedObj, "top")
    )
    setOpenBottomMm(
      selectedObj.hollowOpenBottomMm ?? defaultOpenOffsetMm(selectedObj, "bottom")
    )
  }, [
    selectedObj.id,
    selectedObj.hollowMm,
    selectedObj.hollowOpenTop,
    selectedObj.hollowOpenBottom,
    selectedObj.hollowOpenTopMm,
    selectedObj.hollowOpenBottomMm,
  ])

  React.useEffect(() => {
    return () => {
      if (hollowFrameRef.current != null) {
        window.cancelAnimationFrame(hollowFrameRef.current)
        hollowFrameRef.current = null
      }
      hollowWorkerTaskRef.current?.cancel()
      hollowWorkerTaskRef.current = null
      hollowJobRef.current = null
      for (const snap of hollowPendingRestoreRef.current.values()) {
        disposeMeshOpRestore(snap)
      }
      hollowPendingRestoreRef.current.clear()
    }
  }, [])

  const cancelHollowPreview = () => {
    if (hollowFrameRef.current != null) {
      window.cancelAnimationFrame(hollowFrameRef.current)
      hollowFrameRef.current = null
    }
    hollowWorkerTaskRef.current?.cancel()
    hollowWorkerTaskRef.current = null
    hollowJobRef.current = null
    setHollowBusy(null)
  }

  const revertPendingHollow = React.useCallback(
    (id: string) => {
      const map = hollowPendingRestoreRef.current
      const snap = map.get(id)
      if (!snap) return
      patchObject(id, (object) => restoreFromMeshOp(object, snap), false)
      disposeMeshOpRestore(snap)
      map.delete(id)
      if (hollowAutoStartRef.current === id) {
        hollowAutoStartRef.current = null
      }
    },
    [patchObject]
  )

  const runHollowPreview = (
    id: string,
    thickness: number,
    cutTop: boolean,
    cutBottom: boolean,
    cutTopMm = openTopMm,
    cutBottomMm = openBottomMm
  ) => {
    hollowWorkerTaskRef.current?.cancel()
    hollowWorkerTaskRef.current = null

    if (thickness < 0.05) {
      const pending = hollowPendingRestoreRef.current
      const snap = pending.get(id)
      patchObject(
        id,
        (object) =>
          applyHollowModifier(object, 0, cutTop, cutBottom, cutTopMm, cutBottomMm).object,
        false
      )
      if (snap) {
        disposeMeshOpRestore(snap)
        pending.delete(id)
      }
      setHollowMessage(null)
      return
    }

    const baseGeom = selectedObj.hollowBaseGeometry ?? selectedObj.geometry
    if (selectedObj.id === id) {
      const pending = hollowPendingRestoreRef.current
      if (!pending.has(id)) {
        pending.set(id, captureMeshOpRestore(selectedObj))
      }
      const roundedThickness = Math.round(thickness * 100) / 100
      const roundedTopMm = Math.round(cutTopMm * 100) / 100
      const roundedBottomMm = Math.round(cutBottomMm * 100) / 100
      setHollowMessage(null)
      const startedAt = performance.now()
      setHollowBusy({ progress: 0.05, startedAt })
      const task = createGroupCsgTask(
        {
          type: "hollow",
          geometry: packGeometry(baseGeom),
          scale: { ...selectedObj.scale },
          rot: { ...selectedObj.rot },
          thicknessMm: roundedThickness,
          openTop: SHOW_OPEN_FACES && cutTop,
          openBottom: SHOW_OPEN_FACES && cutBottom,
          openTopMm: roundedTopMm,
          openBottomMm: roundedBottomMm,
          tryFastCore:
            !hasCurvedDeform(selectedObj.deform) &&
            Boolean(
              selectedObj.primitiveKind || (selectedObj.bevelModifiers?.length ?? 0) > 0
            ),
        },
        (progress) =>
          setHollowBusy((cur) =>
            cur && cur.startedAt === startedAt
              ? { ...cur, progress: Math.max(cur.progress, progress) }
              : cur
          )
      )
      hollowWorkerTaskRef.current = task
      task.promise
        .then(({ geometry, partCount }) => {
          if (hollowWorkerTaskRef.current !== task) {
            geometry.dispose()
            return
          }
          hollowWorkerTaskRef.current = null
          setHollowBusy(null)
          patchObject(
            id,
            (object) => ({
              ...object,
              geometry,
              hollowBaseGeometry: baseGeom,
              hollowMm: roundedThickness,
              hollowOpenTop: SHOW_OPEN_FACES && cutTop,
              hollowOpenBottom: SHOW_OPEN_FACES && cutBottom,
              hollowOpenTopMm: SHOW_OPEN_FACES && cutTop ? roundedTopMm : undefined,
              hollowOpenBottomMm: SHOW_OPEN_FACES && cutBottom ? roundedBottomMm : undefined,
              partCount,
              baseDim: baseDimCmFromGeometry(geometry),
            }),
            false
          )
          setHollowMessage(null)
        })
        .catch((err: unknown) => {
          if (hollowWorkerTaskRef.current === task) {
            hollowWorkerTaskRef.current = null
            setHollowBusy(null)
          }
          if (err instanceof Error && err.name === "AbortError") return
          setHollowMessage({
            text: err instanceof Error ? err.message : "Hollow failed.",
            error: true,
          })
        })
      return
    }

    let message: { text: string; error: boolean } | null = null
    patchObject(
      id,
      (object) => {
        if (thickness >= 0.05) {
          const pending = hollowPendingRestoreRef.current
          if (!pending.has(id)) {
            pending.set(id, captureMeshOpRestore(object))
          }
        }
        const result = applyHollowModifier(
          object,
          thickness,
          SHOW_OPEN_FACES && cutTop,
          SHOW_OPEN_FACES && cutBottom,
          cutTopMm,
          cutBottomMm
        )
        if (result.error) {
          message = { text: result.error, error: true }
        } else if (
          result.wallThicknessMm > 0 &&
          result.wallThicknessMm < thickness - 0.049
        ) {
          message = {
            text: `Thickness reduced to ${result.wallThicknessMm.toFixed(2)} mm so the cavity stays open.`,
            error: false,
          }
        }
        return result.object
      },
      false
    )
    setHollowMessage(message)
  }

  const queueHollowPreview = (
    id: string,
    thickness: number,
    cutTop: boolean,
    cutBottom: boolean,
    cutTopMm = openTopMm,
    cutBottomMm = openBottomMm
  ) => {
    hollowJobRef.current = {
      id,
      thickness,
      openTop: cutTop,
      openBottom: cutBottom,
      openTopMm: cutTopMm,
      openBottomMm: cutBottomMm,
    }
    if (hollowFrameRef.current != null) return
    hollowFrameRef.current = window.requestAnimationFrame(() => {
      hollowFrameRef.current = null
      const job = hollowJobRef.current
      hollowJobRef.current = null
      if (!job) return
      runHollowPreview(
        job.id,
        job.thickness,
        job.openTop,
        job.openBottom,
        job.openTopMm,
        job.openBottomMm
      )
    })
  }

  const beginHollowEdit = (id: string) => {
    hollowSuppressedRef.current.delete(id)
    const first = hollowEditSessionRef.current !== `${id}:active`
    if (first) hollowEditSessionRef.current = `${id}:active`
    return first
  }

  React.useEffect(() => {
    if (toolMode !== "hollow") {
      hollowAutoStartRef.current = null
      return
    }
    if (!isSingleMeshSelected) return
    const id = selectedObj.id
    if (hollowSuppressedRef.current.has(id) || hollowActive) return
    if (hollowEditSessionRef.current === `${id}:active`) return
    setWallInput("0.00")
  }, [toolMode, selectedObj.id, isSingleMeshSelected, hollowActive])

  React.useEffect(() => {
    const prev = prevToolModeRef.current
    prevToolModeRef.current = toolMode
    if (prev === "hollow" && toolMode !== "hollow") {
      cancelHollowPreview()
      for (const snap of hollowPendingRestoreRef.current.values()) {
        disposeMeshOpRestore(snap)
      }
      hollowPendingRestoreRef.current.clear()
      hollowEditSessionRef.current = null
      hollowAutoStartRef.current = null
      hollowSuppressedRef.current.clear()
    }
  }, [toolMode])

  React.useEffect(() => {
    if (toolMode !== "hollow") return
    const keep = new Set(selectedIds)
    for (const [id, snap] of [...hollowPendingRestoreRef.current.entries()]) {
      if (!keep.has(id)) {
        disposeMeshOpRestore(snap)
        hollowPendingRestoreRef.current.delete(id)
      }
    }
  }, [selectedIds, toolMode])

  return {
    wallInput,
    setWallInput,
    openTop,
    setOpenTop,
    openBottom,
    setOpenBottom,
    openTopMm,
    setOpenTopMm,
    openBottomMm,
    setOpenBottomMm,
    hollowMessage,
    setHollowMessage,
    hollowBusy,
    wallThickness,
    hollowPreviewThickness,
    hollowActive,
    canResetHollow,
    hollowEditSessionRef,
    hollowSuppressedRef,
    hollowAutoStartRef,
    hollowPendingRestoreRef,
    cancelHollowPreview,
    revertPendingHollow,
    runHollowPreview,
    queueHollowPreview,
    beginHollowEdit,
  }
}
