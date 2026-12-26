import * as React from "react"
import type { EditorSnapshot } from "../types/editor"
import {
  disposeEditorSnapshot,
  disposeFutureStack,
  evictPastOverCap,
} from "../utils/geometryLifecycle"
import { recordDiagnosticEvent } from "../utils/diagnostics"

export interface UseUndoRedoOptions {
  historyCap: number
  captureSnapshot: () => EditorSnapshot
  applySnapshot: (snapshot: EditorSnapshot) => void
}

/**
 * Manages the editor's undo/redo history stacks and exposes flag state and handlers.
 */
export function useUndoRedo({
  historyCap,
  captureSnapshot,
  applySnapshot,
}: UseUndoRedoOptions) {
  const historyRef = React.useRef<{
    past: EditorSnapshot[]
    future: EditorSnapshot[]
  }>({ past: [], future: [] })
  const lastPastTsRef = React.useRef(0)
  const lastFutureTsRef = React.useRef(0)

  const captureSnapshotRef = React.useRef(captureSnapshot)
  captureSnapshotRef.current = captureSnapshot

  const [histFlags, setHistFlags] = React.useState({
    canUndo: false,
    canRedo: false,
  })

  const syncHistFlags = React.useCallback(() => {
    setHistFlags({
      canUndo: historyRef.current.past.length > 0,
      canRedo: historyRef.current.future.length > 0,
    })
  }, [])

  const pushPast = React.useCallback(
    (snapshot: EditorSnapshot) => {
      historyRef.current.past.push(snapshot)
      lastPastTsRef.current = Date.now()
      evictPastOverCap(historyRef.current.past, historyCap)
      disposeFutureStack(historyRef.current.future)
      historyRef.current.future = []
      lastFutureTsRef.current = 0
      setTimeout(syncHistFlags, 0)
    },
    [historyCap, syncHistFlags]
  )

  const beginHistorySession = React.useCallback(() => {
    pushPast(captureSnapshotRef.current())
  }, [pushPast])

  const handleUndo = React.useCallback(() => {
    if (!historyRef.current.past.length) return
    const previous = historyRef.current.past.pop()!
    historyRef.current.future.push(captureSnapshotRef.current())
    lastFutureTsRef.current = Date.now()
    if (!historyRef.current.past.length) {
      lastPastTsRef.current = 0
    }
    applySnapshot(previous)
    recordDiagnosticEvent("undo")
    disposeEditorSnapshot(previous)
    setTimeout(syncHistFlags, 0)
  }, [applySnapshot, syncHistFlags])

  const handleRedo = React.useCallback(() => {
    if (!historyRef.current.future.length) return
    const next = historyRef.current.future.pop()!
    historyRef.current.past.push(captureSnapshotRef.current())
    lastPastTsRef.current = Date.now()
    if (!historyRef.current.future.length) {
      lastFutureTsRef.current = 0
    }
    evictPastOverCap(historyRef.current.past, historyCap)
    applySnapshot(next)
    recordDiagnosticEvent("redo")
    disposeEditorSnapshot(next)
    setTimeout(syncHistFlags, 0)
  }, [applySnapshot, historyCap, syncHistFlags])

  const clearHistory = React.useCallback(() => {
    disposeFutureStack(historyRef.current.past)
    disposeFutureStack(historyRef.current.future)
    historyRef.current = { past: [], future: [] }
    lastPastTsRef.current = 0
    lastFutureTsRef.current = 0
    syncHistFlags()
  }, [syncHistFlags])

  const getLastPastTs = React.useCallback(() => lastPastTsRef.current, [])
  const getLastFutureTs = React.useCallback(() => lastFutureTsRef.current, [])

  return {
    historyRef,
    histFlags,
    syncHistFlags,
    pushPast,
    beginHistorySession,
    handleUndo,
    handleRedo,
    clearHistory,
    getLastPastTs,
    getLastFutureTs,
  }
}
