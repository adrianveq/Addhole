import * as React from "react"

const LONG_PRESS_MS = 500
const MOVE_THRESHOLD_PX = 10

export function useLongPressHandlers({
  onClick,
  onLongPress,
}: {
  onClick: () => void
  onLongPress: () => void
}) {
  const timerRef = React.useRef<number | null>(null)
  const pointerIdRef = React.useRef<number | null>(null)
  const startRef = React.useRef<{ x: number; y: number } | null>(null)
  const firedRef = React.useRef(false)
  const onLongPressRef = React.useRef(onLongPress)
  onLongPressRef.current = onLongPress

  const clearTimer = React.useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    pointerIdRef.current = null
    startRef.current = null
  }, [])

  React.useEffect(() => clearTimer, [clearTimer])

  const onPointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "touch") return
      clearTimer()
      firedRef.current = false
      pointerIdRef.current = e.pointerId
      startRef.current = { x: e.clientX, y: e.clientY }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        pointerIdRef.current = null
        startRef.current = null
        firedRef.current = true
        navigator.vibrate?.(12)
        onLongPressRef.current()
      }, LONG_PRESS_MS)
    },
    [clearTimer]
  )

  const onPointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "touch" || pointerIdRef.current !== e.pointerId) return
      const start = startRef.current
      if (!start) return
      const dx = e.clientX - start.x
      const dy = e.clientY - start.y
      if (dx * dx + dy * dy > MOVE_THRESHOLD_PX * MOVE_THRESHOLD_PX) {
        clearTimer()
      }
    },
    [clearTimer]
  )

  const onPointerEnd = React.useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType !== "touch") return
      clearTimer()
    },
    [clearTimer]
  )

  const handleClick = React.useCallback(() => {
    if (firedRef.current) {
      firedRef.current = false
      return
    }
    onClick()
  }, [onClick])

  const handleContextMenu = React.useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault()
      e.stopPropagation()
      const hadActiveTouch = pointerIdRef.current !== null
      clearTimer()
      if (firedRef.current) {
        firedRef.current = false
        return
      }
      if (hadActiveTouch) {
        firedRef.current = true
      }
      onLongPressRef.current()
    },
    [clearTimer]
  )

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: onPointerEnd,
    onPointerCancel: onPointerEnd,
    onPointerLeave: onPointerEnd,
    onClick: handleClick,
    onContextMenu: handleContextMenu,
  }
}
