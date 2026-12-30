import * as React from "react"
import type {
  EditingGroupState,
  SceneControllerHandle,
  SceneObject,
  ToolMode,
  VectorPoint,
} from "../types/editor"
import { directChildrenInFolder } from "../utils/objectGroups"

export interface UseKeyboardShortcutsOptions {
  objects: SceneObject[]
  selectedIds: string[]
  primarySelectedId: string | null
  isModalOpen: boolean
  closeTopModal?: () => void
  contextMenuOpen: boolean
  closeContextMenu: () => void
  layOnFaceMode: boolean
  closeLayOnFaceMode: () => void
  addMenuOpen: boolean
  closeAddMenu: () => void
  marqueeSelectMode: boolean
  closeMarqueeSelectMode: () => void
  editingVectorId: string | null
  vectorPreviousIsOrtho: boolean
  cancelVectorShortcut: () => void
  currentFolderId: string | null
  navigateFolderBack: () => void
  editingGroupState: EditingGroupState | null
  exitGroupIsolation: () => void
  editingTextId: string | null
  exitTextEditor: () => void
  selectToolMode: (mode: ToolMode) => void
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  clipboardCount: number
  copySelected: () => void
  cutSelected: () => void
  pasteSelected: () => void
  handleUndo: () => void
  handleRedo: () => void
  duplicateSelected: () => void
  requestDeleteObjects: (ids: string[]) => void
  handleDropToPlate: () => void
  patchSelected: (updater: (o: SceneObject) => SceneObject) => void
  snapEnabled: boolean
  snapStepMm: number
  snapPositionValue: (val: number) => number
  sceneRef: React.RefObject<SceneControllerHandle | null>
  setVectorDraftPoints?: React.Dispatch<React.SetStateAction<VectorPoint[]>>
  toolMode?: ToolMode
  soloActive?: boolean
  exitSolo?: () => void
  toggleSolo?: () => void
  powerDuplicateSelected?: () => void
  canGroupSelected?: boolean
  handleGroupSelected?: () => void | Promise<void>
  canUngroupSelected?: boolean
  handleUngroupSelected?: () => void
  openAddMenu?: () => void
  unhideAllObjects?: () => void
  toggleGroupIsolation?: () => void
  toggleSelectedHole?: () => void
  toggleLayOnFace?: () => void
  canLayOnFace?: boolean
  toggleOrthoMode?: () => void
  selectAllInView?: () => void
  openShortcuts?: () => void
}

/**
 * Registers global keyboard shortcuts for the 3D editor (selection, clipboard,
 * undo/redo, tool modes, nudging, and Escape dismissal).
 */
export function useKeyboardShortcuts(opts: UseKeyboardShortcutsOptions): void {
  const optsRef = React.useRef(opts)
  optsRef.current = opts

  React.useEffect(() => {
    const onUndoRedoCapture = (e: KeyboardEvent) => {
      const { isModalOpen, handleUndo, handleRedo } = optsRef.current
      if (isModalOpen) return
      const ctrl = e.ctrlKey || e.metaKey
      if (!ctrl || e.altKey) return
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      const inputType =
        tag === "INPUT" ? ((target as HTMLInputElement).type || "").toLowerCase() : ""
      const allowGlobalUndo = target?.dataset?.allowGlobalUndo === "true"
      const isTextEditing =
        !allowGlobalUndo &&
        (tag === "TEXTAREA" ||
          Boolean(target?.isContentEditable) ||
          (tag === "INPUT" &&
            ["text", "search", "email", "password", "url"].includes(inputType)))
      if (isTextEditing) return

      const key = e.key.toLowerCase()
      const isZ = key === "z" || (!/^[a-z]$/.test(key) && e.code === "KeyZ")
      const isY = key === "y" || (!/^[a-z]$/.test(key) && e.code === "KeyY")
      if (!e.shiftKey && isZ) {
        e.preventDefault()
        e.stopPropagation()
        handleUndo()
      } else if ((isY && !e.shiftKey) || (isZ && e.shiftKey)) {
        e.preventDefault()
        e.stopPropagation()
        handleRedo()
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const {
        objects,
        selectedIds,
        primarySelectedId,
        isModalOpen,
        closeTopModal,
        contextMenuOpen,
        closeContextMenu,
        layOnFaceMode,
        closeLayOnFaceMode,
        addMenuOpen,
        closeAddMenu,
        marqueeSelectMode,
        closeMarqueeSelectMode,
        editingVectorId,
        cancelVectorShortcut,
        currentFolderId,
        navigateFolderBack,
        editingGroupState,
        exitGroupIsolation,
        editingTextId,
        exitTextEditor,
        selectToolMode,
        setSelectedIds,
        clipboardCount,
        copySelected,
        cutSelected,
        pasteSelected,
        duplicateSelected,
        requestDeleteObjects,
        handleDropToPlate,
        patchSelected,
        snapEnabled,
        snapStepMm,
        snapPositionValue,
        sceneRef,
        toolMode,
        soloActive,
        exitSolo,
        toggleSolo,
        powerDuplicateSelected,
        canGroupSelected,
        handleGroupSelected,
        canUngroupSelected,
        handleUngroupSelected,
        openAddMenu,
        unhideAllObjects,
        toggleGroupIsolation,
        toggleSelectedHole,
        toggleLayOnFace,
        canLayOnFace,
        toggleOrthoMode,
        selectAllInView,
        openShortcuts,
      } = optsRef.current
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      const isRangeInput =
        tag === "INPUT" &&
        (target as HTMLInputElement).type === "range"
      const ctrl = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()

      if (isModalOpen) {
        if (key === "escape" && closeTopModal) {
          e.preventDefault()
          closeTopModal()
        }
        return
      }
      if (
        (tag === "INPUT" && !isRangeInput) ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        Boolean(target?.isContentEditable)
      ) {
        return
      }
      if (isRangeInput) {
        return
      }

      if (key === "escape") {
        if (sceneRef.current?.isKeyboardAxisTransformActive?.()) return
        if (contextMenuOpen) closeContextMenu()
        else if (layOnFaceMode) closeLayOnFaceMode()
        else if (addMenuOpen) closeAddMenu()
        else if (marqueeSelectMode) closeMarqueeSelectMode()
        else if (editingVectorId) cancelVectorShortcut()
        else if (soloActive && exitSolo) exitSolo()
        else if (currentFolderId) navigateFolderBack()
        else if (editingGroupState) exitGroupIsolation()
        else if (editingTextId) exitTextEditor()
        return
      }
      if (ctrl && !e.altKey && !e.shiftKey && key === "g") {
        e.preventDefault()
        if (canGroupSelected && handleGroupSelected) void handleGroupSelected()
        return
      }
      if (ctrl && !e.altKey && e.shiftKey && key === "g") {
        e.preventDefault()
        if (canUngroupSelected && handleUngroupSelected) handleUngroupSelected()
        return
      }
      if (!ctrl && !e.altKey && e.shiftKey && key === "a") {
        e.preventDefault()
        openAddMenu?.()
        return
      }
      if (!ctrl && !e.altKey && e.shiftKey && key === "d" && selectedIds.length > 0) {
        e.preventDefault()
        powerDuplicateSelected?.()
        return
      }
      if (!ctrl && e.altKey && !e.shiftKey && (key === "h" || e.code === "KeyH")) {
        e.preventDefault()
        unhideAllObjects?.()
        return
      }
      if (!ctrl && !e.altKey && e.key === "?") {
        e.preventDefault()
        openShortcuts?.()
        return
      }
      if (!ctrl && !e.altKey && (e.key === "/" || e.code === "NumpadDivide")) {
        e.preventDefault()
        toggleSolo?.()
        return
      }
      if (!ctrl && !e.altKey && key === "tab") {
        e.preventDefault()
        toggleGroupIsolation?.()
        return
      }
      if (
        !ctrl &&
        !e.altKey &&
        (key === "x" || key === "y" || key === "z") &&
        selectedIds.length > 0 &&
        toolMode &&
        ["move", "rotate", "scale", "transform"].includes(toolMode)
      ) {
        if (
          sceneRef.current?.startKeyboardAxisTransform?.(
            key as "x" | "y" | "z",
            e.shiftKey
          )
        ) {
          e.preventDefault()
          return
        }
      }
      if (ctrl && key === "a") {
        e.preventDefault()
        if (selectAllInView) {
          selectAllInView()
        } else {
          setSelectedIds(
            directChildrenInFolder(objects, currentFolderId).map((o) => o.id)
          )
        }
        return
      }
      if (ctrl && key === "c" && selectedIds.length > 0) {
        e.preventDefault()
        copySelected()
        return
      }
      if (ctrl && key === "x" && selectedIds.length > 0) {
        e.preventDefault()
        cutSelected()
        return
      }
      if (ctrl && key === "v" && clipboardCount > 0) {
        e.preventDefault()
        pasteSelected()
        return
      }
      if (!ctrl && !e.altKey && !e.shiftKey && key === "a" && selectedIds.length > 0) {
        selectToolMode("transform")
        return
      }
      if (!ctrl && !e.altKey && !e.shiftKey && key === "g" && selectedIds.length > 0) {
        selectToolMode("move")
        return
      }
      if (!ctrl && !e.altKey && !e.shiftKey && key === "o" && selectedIds.length > 0) {
        selectToolMode("hollow")
        return
      }
      if (!ctrl && !e.altKey && !e.shiftKey && key === "e" && selectedIds.length > 0) {
        selectToolMode("deform")
        return
      }
      if (!ctrl && !e.altKey && !e.shiftKey && key === "l" && canLayOnFace) {
        e.preventDefault()
        toggleLayOnFace?.()
        return
      }
      if (!ctrl && !e.altKey && !e.shiftKey && key === "q" && selectedIds.length > 0) {
        e.preventDefault()
        toggleSelectedHole?.()
        return
      }
      if (!ctrl && !e.altKey && !e.shiftKey && key === "p") {
        e.preventDefault()
        toggleOrthoMode?.()
        return
      }
      if (!ctrl && !e.altKey && key === "m" && selectedIds.length > 0) {
        selectToolMode("move")
        return
      }
      if (!ctrl && !e.altKey && key === "t" && selectedIds.length > 0) {
        selectToolMode("transform")
        return
      }
      if (!ctrl && !e.altKey && key === "r" && selectedIds.length > 0) {
        selectToolMode("rotate")
        return
      }
      if (!ctrl && !e.altKey && key === "s" && selectedIds.length > 0) {
        selectToolMode("scale")
        return
      }
      if (!ctrl && !e.altKey && key === "i" && selectedIds.length > 0) {
        selectToolMode("inflate")
        return
      }
      if (!ctrl && !e.altKey && key === "b" && selectedIds.length > 0) {
        selectToolMode("bevel")
        return
      }
      if (!ctrl && !e.altKey && key === "c" && selectedIds.length > 0) {
        selectToolMode("cut")
        return
      }
      if (!ctrl && !e.altKey && key === "u" && selectedIds.length > 0) {
        selectToolMode("measure")
        return
      }
      if (ctrl && key === "d" && selectedIds.length > 0) {
        e.preventDefault()
        duplicateSelected()
        return
      }
      if (
        (e.key === "Delete" || e.key === "Backspace") &&
        selectedIds.length > 0
      ) {
        e.preventDefault()
        requestDeleteObjects(selectedIds)
        return
      }
      if (key === "d" && !ctrl && !e.altKey && !e.shiftKey && selectedIds.length > 0) {
        e.preventDefault()
        handleDropToPlate()
        return
      }
      if (key === "f" && !ctrl && !e.altKey) {
        e.preventDefault()
        sceneRef.current?.focusObject(primarySelectedId)
        return
      }
      if (key === "h" && !ctrl && !e.altKey && !e.shiftKey && selectedIds.length > 0) {
        e.preventDefault()
        patchSelected((o) => ({ ...o, visible: !o.visible }))
        return
      }
      if (
        ["arrowup", "arrowdown", "arrowleft", "arrowright"].includes(key) &&
        selectedIds.length > 0
      ) {
        e.preventDefault()
        const step = e.shiftKey ? 0.5 : snapEnabled ? snapStepMm / 10 : 0.1
        const screenRight =
          key === "arrowleft" ? -step : key === "arrowright" ? step : 0
        const screenUp =
          key === "arrowup" ? step : key === "arrowdown" ? -step : 0
        if (ctrl && (key === "arrowup" || key === "arrowdown")) {
          patchSelected((o) => ({
            ...o,
            pos: {
              ...o.pos,
              z: snapPositionValue(
                o.pos.z + (key === "arrowup" ? step : -step)
              ),
            },
          }))
        } else {
          const { dx, dy } =
            sceneRef.current?.planarNudgeDelta(screenRight, screenUp) ?? {
              dx: screenRight,
              dy: screenUp,
            }
          patchSelected((o) => ({
            ...o,
            pos: {
              ...o.pos,
              x: snapPositionValue(o.pos.x + dx),
              y: snapPositionValue(o.pos.y + dy),
            },
          }))
        }
      }
    }

    window.addEventListener("keydown", onUndoRedoCapture, true)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("keydown", onUndoRedoCapture, true)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [])
}
