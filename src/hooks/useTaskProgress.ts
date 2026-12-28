import * as React from "react"
import {
  createGroupCsgExportTask,
  createGroupCsgTask,
} from "../three/groupCsgWorker"

export function useTaskProgress() {
  const [loadingText, setLoadingText] = React.useState("")
  const [showLoadingOverlay, setShowLoadingOverlay] = React.useState(false)
  const [loadingProgress, setLoadingProgress] = React.useState<number | null>(null)
  const [loadingStage, setLoadingStage] = React.useState("")
  const [canCancelCsgTask, setCanCancelCsgTask] = React.useState(false)
  const [canCancelImportTask, setCanCancelImportTask] = React.useState(false)
  const activeImportAbortRef = React.useRef<AbortController | null>(null)
  const activeCsgTaskRef = React.useRef<
    | ReturnType<typeof createGroupCsgTask>
    | ReturnType<typeof createGroupCsgExportTask>
    | null
  >(null)

  React.useEffect(() => {
    if (!loadingText) {
      setShowLoadingOverlay(false)
      setLoadingProgress(null)
      setLoadingStage("")
      return
    }
    const showTimer = window.setTimeout(() => {
      setShowLoadingOverlay(true)
    }, 180)
    return () => {
      window.clearTimeout(showTimer)
    }
  }, [loadingText])

  const advanceLoadingProgress = React.useCallback(
    (fraction: number, stage?: string, exact?: boolean) => {
      if (stage) setLoadingStage(stage)
      if (!exact) return
      const pct = Math.max(0, Math.min(99, Math.round(fraction * 100)))
      setLoadingProgress((prev) => (prev === null ? pct : Math.max(prev, pct)))
    },
    []
  )

  const runCsgTask = React.useCallback(
    async (request: Parameters<typeof createGroupCsgTask>[0]) => {
      const task = createGroupCsgTask(request, advanceLoadingProgress)
      activeCsgTaskRef.current = task
      setCanCancelCsgTask(true)
      try {
        const result = await task.promise
        setLoadingProgress((prev) => (prev === null ? null : 100))
        return result
      } finally {
        if (activeCsgTaskRef.current === task) activeCsgTaskRef.current = null
        setCanCancelCsgTask(false)
      }
    },
    [advanceLoadingProgress]
  )

  const runCsgExportTask = React.useCallback(
    async (request: Parameters<typeof createGroupCsgExportTask>[0]) => {
      const task = createGroupCsgExportTask(request, advanceLoadingProgress)
      activeCsgTaskRef.current = task
      setCanCancelCsgTask(true)
      try {
        const result = await task.promise
        setLoadingProgress((prev) => (prev === null ? null : 100))
        return result
      } finally {
        if (activeCsgTaskRef.current === task) activeCsgTaskRef.current = null
        setCanCancelCsgTask(false)
      }
    },
    [advanceLoadingProgress]
  )

  const cancelActiveTask = React.useCallback(() => {
    activeCsgTaskRef.current?.cancel()
    activeImportAbortRef.current?.abort()
  }, [])

  return {
    loadingText,
    setLoadingText,
    showLoadingOverlay,
    setShowLoadingOverlay,
    loadingProgress,
    setLoadingProgress,
    loadingStage,
    canCancelCsgTask,
    setCanCancelCsgTask,
    canCancelImportTask,
    setCanCancelImportTask,
    activeImportAbortRef,
    activeCsgTaskRef,
    advanceLoadingProgress,
    runCsgTask,
    runCsgExportTask,
    cancelActiveTask,
  }
}
