import * as React from "react"

export interface HierarchyDropTarget {
  id: string
  placement: "before" | "after" | "inside"
}

export function resolveDropTarget(
  clientX: number,
  clientY: number,
  draggedId: string
): HierarchyDropTarget | null {
  const element = document
    .elementFromPoint(clientX, clientY)
    ?.closest<HTMLElement>("[data-hierarchy-id]")
  const id = element?.dataset.hierarchyId
  if (!element || !id || id === draggedId) return null

  const rect = element.getBoundingClientRect()
  const relativeY = (clientY - rect.top) / rect.height
  const placement =
    element.dataset.hierarchyContainer === "true" &&
    relativeY >= 0.25 &&
    relativeY <= 0.75
      ? "inside"
      : relativeY < 0.5
        ? "before"
        : "after"
  return { id, placement }
}

export function useHierarchyDrag(params: {
  scrollRef: React.MutableRefObject<HTMLDivElement | null>
  accentBorder: string
  moveObjectInHierarchy: (
    id: string,
    targetId: string,
    placement: "before" | "after" | "inside"
  ) => void
}) {
  const { scrollRef, accentBorder, moveObjectInHierarchy } = params
  const [draggingObjectId, setDraggingObjectId] = React.useState<string | null>(
    null
  )
  const [dropTarget, setDropTarget] =
    React.useState<HierarchyDropTarget | null>(null)
  const [dragPointerId, setDragPointerId] = React.useState<number | null>(null)
  const suppressClickRef = React.useRef(false)
  const dragSessionRef = React.useRef<{
    id: string
    pointerId: number
    pointerType: string
    startX: number
    startY: number
    lastX: number
    lastY: number
    isDragging: boolean
    longPressTimer: number | null
  } | null>(null)

  const beginHierarchyDrag = (
    id: string,
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (event.button !== 0 || !event.isPrimary) return
    if (
      event.target instanceof Element &&
      event.target.closest("button, input, textarea, select")
    ) {
      return
    }
    if (dragSessionRef.current?.longPressTimer != null) {
      window.clearTimeout(dragSessionRef.current.longPressTimer)
    }
    const isTouch = event.pointerType === "touch"
    const session = {
      id,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      isDragging: false,
      longPressTimer: null as number | null,
    }
    if (isTouch) {
      session.longPressTimer = window.setTimeout(() => {
        const current = dragSessionRef.current
        if (!current || current !== session || current.isDragging) return
        current.longPressTimer = null
        current.isDragging = true
        suppressClickRef.current = true
        setDraggingObjectId(current.id)
        setDropTarget(
          resolveDropTarget(current.lastX, current.lastY, current.id)
        )
        navigator.vibrate?.(15)
      }, 350)
    }
    dragSessionRef.current = session
    setDragPointerId(event.pointerId)
  }

  React.useEffect(() => {
    if (dragPointerId === null) return

    const clearSessionTimer = (session: typeof dragSessionRef.current) => {
      if (session && session.longPressTimer != null) {
        window.clearTimeout(session.longPressTimer)
        session.longPressTimer = null
      }
    }

    const onPointerMove = (event: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || session.pointerId !== event.pointerId) return
      session.lastX = event.clientX
      session.lastY = event.clientY
      if (!session.isDragging) {
        const dist = Math.hypot(
          event.clientX - session.startX,
          event.clientY - session.startY
        )
        if (session.pointerType === "touch") {
          if (dist > 8) {
            clearSessionTimer(session)
            dragSessionRef.current = null
            setDragPointerId(null)
          }
          return
        }
        if (dist < 6) {
          return
        }
        session.isDragging = true
        setDraggingObjectId(session.id)
      }
      const scrollEl = scrollRef.current
      if (scrollEl) {
        const rect = scrollEl.getBoundingClientRect()
        const edgePx = 28
        if (event.clientY < rect.top + edgePx) {
          scrollEl.scrollTop -= 8
        } else if (event.clientY > rect.bottom - edgePx) {
          scrollEl.scrollTop += 8
        }
      }
      setDropTarget(
        resolveDropTarget(event.clientX, event.clientY, session.id)
      )
    }

    const onTouchMove = (event: TouchEvent) => {
      if (dragSessionRef.current?.isDragging) {
        event.preventDefault()
      }
    }

    const onContextMenu = (event: MouseEvent) => {
      if (dragSessionRef.current?.pointerType === "touch") {
        event.preventDefault()
      }
    }

    const finishDrag = (event: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || session.pointerId !== event.pointerId) return
      clearSessionTimer(session)
      if (session.isDragging) {
        const destination = resolveDropTarget(
          event.clientX,
          event.clientY,
          session.id
        )
        if (destination) {
          moveObjectInHierarchy(
            session.id,
            destination.id,
            destination.placement
          )
        }
        suppressClickRef.current = true
        window.setTimeout(() => {
          suppressClickRef.current = false
        }, 0)
      }
      dragSessionRef.current = null
      setDragPointerId(null)
      setDraggingObjectId(null)
      setDropTarget(null)
    }

    const cancelDrag = (event: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || session.pointerId !== event.pointerId) return
      if (session.isDragging && session.pointerType === "touch") return
      clearSessionTimer(session)
      dragSessionRef.current = null
      setDragPointerId(null)
      setDraggingObjectId(null)
      setDropTarget(null)
    }

    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("touchmove", onTouchMove, { passive: false })
    window.addEventListener("contextmenu", onContextMenu)
    window.addEventListener("pointerup", finishDrag)
    window.addEventListener("pointercancel", cancelDrag)
    return () => {
      clearSessionTimer(dragSessionRef.current)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("touchmove", onTouchMove)
      window.removeEventListener("contextmenu", onContextMenu)
      window.removeEventListener("pointerup", finishDrag)
      window.removeEventListener("pointercancel", cancelDrag)
    }
  }, [dragPointerId, moveObjectInHierarchy, scrollRef])

  const hierarchyDropStyle = (id: string): React.CSSProperties => {
    if (dropTarget?.id !== id) return {}
    if (dropTarget.placement === "inside") {
      return {
        boxShadow: `inset 0 0 0 1px ${accentBorder}`,
        backgroundColor: "rgba(13,148,136,0.22)",
      }
    }
    return {
      boxShadow:
        dropTarget.placement === "before"
          ? `inset 0 2px ${accentBorder}`
          : `inset 0 -2px ${accentBorder}`,
    }
  }

  return {
    draggingObjectId,
    suppressClickRef,
    beginHierarchyDrag,
    hierarchyDropStyle,
  }
}
