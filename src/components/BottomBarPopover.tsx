import * as React from "react"
import { createPortal } from "react-dom"
import { UI_COLORS, Z } from "../styles/uiStyles"

export interface BottomBarPopoverProps {
  anchorRef: React.RefObject<HTMLElement | null>
  onClose: () => void
  glass: React.CSSProperties
  rSm: number
  ariaLabel: string
  width?: number
  children: React.ReactNode
}

export function BottomBarPopover({
  anchorRef,
  onClose,
  glass,
  rSm,
  ariaLabel,
  width = 264,
  children,
}: BottomBarPopoverProps) {
  const popoverRef = React.useRef<HTMLDivElement>(null)
  const onCloseRef = React.useRef(onClose)
  onCloseRef.current = onClose
  const [pos, setPos] = React.useState<{ bottom: number; left: number } | null>(null)

  const updatePosition = React.useCallback(() => {
    const rect = anchorRef.current?.getBoundingClientRect()
    if (!rect) return
    const left = Math.max(14, Math.min(window.innerWidth - width - 14, rect.left))
    const bottom = Math.max(14, window.innerHeight - rect.top + 8)
    setPos({ bottom, left })
  }, [anchorRef, width])

  React.useLayoutEffect(() => {
    updatePosition()
  }, [updatePosition])

  React.useEffect(() => {
    window.addEventListener("resize", updatePosition)
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node
      if (
        !popoverRef.current?.contains(target) &&
        !anchorRef.current?.contains(target)
      ) {
        onCloseRef.current()
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current()
    }
    window.addEventListener("pointerdown", onPointerDown)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("resize", updatePosition)
      window.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [anchorRef, updatePosition])

  if (!pos) return null

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label={ariaLabel}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      style={{
        ...glass,
        position: "fixed",
        bottom: pos.bottom,
        left: pos.left,
        width,
        maxWidth: "calc(100vw - 28px)",
        padding: "12px 14px",
        borderRadius: rSm,
        zIndex: Z.popover,
        display: "flex",
        flexDirection: "column",
        gap: 10,
        boxShadow: "0 8px 24px rgba(0,0,0,0.35)",
        fontFamily: "Inter, system-ui, sans-serif",
        color: UI_COLORS.text,
      }}
    >
      {children}
    </div>,
    document.body
  )
}
