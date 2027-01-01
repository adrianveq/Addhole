import * as React from "react"
import { SceneControllerHandle, SceneObject } from "../types/editor"
import { useAppearanceLiveEdit } from "../components/AppearancePopover"

export interface UseInspectorAppearancePopoverOptions {
  selectedObj: SceneObject
  inspectorCollapsed: boolean
  isEditingText: boolean
  panelRef: React.RefObject<HTMLDivElement | null>
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
  beginHistorySession: () => void
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
}

export function useInspectorAppearancePopover({
  selectedObj,
  inspectorCollapsed,
  isEditingText,
  panelRef,
  patchObject,
  beginHistorySession,
  sceneRef,
}: UseInspectorAppearancePopoverOptions) {
  const [appearanceOpen, setAppearanceOpen] = React.useState(false)
  const appearanceAnchorRef = React.useRef<HTMLDivElement | null>(null)
  const appearancePopoverRef = React.useRef<HTMLDivElement | null>(null)
  const [appearancePopoverPos, setAppearancePopoverPos] = React.useState<{
    left: number
    top: number
  } | null>(null)
  const colorEditSessionRef = React.useRef<string | null>(null)

  const liveEdit = useAppearanceLiveEdit(
    selectedObj,
    patchObject,
    beginHistorySession,
    sceneRef,
    colorEditSessionRef,
    appearanceOpen
  )

  React.useEffect(() => {
    if (!appearanceOpen) return
    const closePopovers = (event: PointerEvent) => {
      if (appearanceAnchorRef.current?.contains(event.target as Node)) return
      if (appearancePopoverRef.current?.contains(event.target as Node)) return
      if (liveEdit.appearanceColorPickingRef.current) {
        liveEdit.appearanceColorPickingRef.current = false
        colorEditSessionRef.current = null
        return
      }
      setAppearanceOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        setAppearanceOpen(false)
      }
    }
    document.addEventListener("pointerdown", closePopovers, true)
    window.addEventListener("keydown", closeOnEscape, true)
    return () => {
      document.removeEventListener("pointerdown", closePopovers, true)
      window.removeEventListener("keydown", closeOnEscape, true)
    }
  }, [appearanceOpen, liveEdit.appearanceColorPickingRef])

  const updateAppearancePopoverPosition = React.useCallback(() => {
    const anchor = appearanceAnchorRef.current
    const popover = appearancePopoverRef.current
    if (!anchor || !popover) return

    const anchorRect = anchor.getBoundingClientRect()
    const popoverRect = popover.getBoundingClientRect()
    const margin = window.innerHeight <= 520 ? 8 : 14

    let top = anchorRect.bottom + 6
    if (top + popoverRect.height > window.innerHeight - margin) {
      const aboveTop = anchorRect.top - popoverRect.height - 6
      top =
        aboveTop >= margin
          ? aboveTop
          : Math.max(margin, window.innerHeight - margin - popoverRect.height)
    }

    const maxLeft = Math.max(margin, window.innerWidth - margin - popoverRect.width)
    const desiredLeft = anchorRect.right - popoverRect.width
    const left = Math.min(Math.max(margin, desiredLeft), maxLeft)

    setAppearancePopoverPos((prev) =>
      prev && prev.left === left && prev.top === top ? prev : { left, top }
    )
  }, [])

  React.useLayoutEffect(() => {
    if (!appearanceOpen) {
      setAppearancePopoverPos(null)
      return
    }
    updateAppearancePopoverPosition()
    window.addEventListener("scroll", updateAppearancePopoverPosition, true)
    window.addEventListener("resize", updateAppearancePopoverPosition)
    return () => {
      window.removeEventListener("scroll", updateAppearancePopoverPosition, true)
      window.removeEventListener("resize", updateAppearancePopoverPosition)
    }
  }, [
    appearanceOpen,
    inspectorCollapsed,
    selectedObj.id,
    selectedObj.isHole,
    selectedObj.vectorData,
    isEditingText,
    updateAppearancePopoverPosition,
  ])

  return {
    appearanceOpen,
    setAppearanceOpen,
    appearanceAnchorRef,
    appearancePopoverRef,
    appearancePopoverPos,
    colorEditSessionRef,
    ...liveEdit,
  }
}
