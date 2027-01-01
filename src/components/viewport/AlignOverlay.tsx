import * as React from "react"
import { TRANSFORM_AXIS_CSS } from "../../three/transformBoxRig"
import { Z } from "../../styles/uiStyles"

export type AlignAxis = "x" | "y" | "z"
export type AlignMode = "min" | "center" | "max"
export type AlignPreviewMode = AlignMode | "distribute"

export interface AlignHandlePoint {
  axis: AlignAxis
  mode: AlignMode
  x: number
  y: number
  aligned: boolean
  occluded?: boolean
}

export interface AlignOverlayHostProps {
  updaterRef: React.MutableRefObject<((handles: AlignHandlePoint[]) => void) | null>
  activePreview: { axis: AlignAxis; mode: AlignPreviewMode } | null
  onHover: (preview: { axis: AlignAxis; mode: AlignPreviewMode } | null) => void
  onSelect: (axis: AlignAxis, mode: AlignMode) => void
}

const AXIS_LABELS: Record<AlignAxis, string> = {
  x: "X",
  y: "Y",
  z: "Z",
}

const MODE_LABELS: Record<AlignMode, string> = {
  min: "Min",
  center: "Center",
  max: "Max",
}

export const AlignOverlayHost = React.memo(function AlignOverlayHost({
  updaterRef,
  activePreview,
  onHover,
  onSelect,
}: AlignOverlayHostProps) {
  const [handles, setHandles] = React.useState<AlignHandlePoint[]>([])
  const btnRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map())
  const latestCoordsRef = React.useRef<Map<string, { x: number; y: number }>>(new Map())
  const activePreviewRef = React.useRef(activePreview)
  activePreviewRef.current = activePreview

  React.useEffect(() => {
    updaterRef.current = (next) => {
      for (const h of next) {
        const key = `${h.axis}-${h.mode}`
        latestCoordsRef.current.set(key, { x: h.x, y: h.y })
        const el = btnRefs.current.get(key)
        if (el) {
          el.style.display = h.occluded ? "none" : ""
          const hovered =
            activePreviewRef.current?.axis === h.axis &&
            activePreviewRef.current?.mode === h.mode
          el.style.transform = `translate3d(${h.x}px, ${h.y}px, 0) translate(-50%, -50%) scale(${hovered ? 1.3 : 1})`
        }
      }
      setHandles((prev) => {
        if (prev.length === 0 && next.length === 0) return prev
        if (
          prev.length === next.length &&
          prev.every(
            (p, i) =>
              p.axis === next[i].axis &&
              p.mode === next[i].mode &&
              p.aligned === next[i].aligned
          )
        ) {
          return prev
        }
        return next
      })
    }
    return () => {
      updaterRef.current = null
    }
  }, [updaterRef])

  if (handles.length === 0) return null

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        overflow: "hidden",
        zIndex: Z.panel,
      }}
    >
      {handles.map((h) => {
        const key = `${h.axis}-${h.mode}`
        const color = TRANSFORM_AXIS_CSS[h.axis]
        const isHovered =
          activePreview?.axis === h.axis && activePreview?.mode === h.mode
        const coords = latestCoordsRef.current.get(key) ?? h
        return (
          <button
            key={key}
            ref={(el) => {
              if (el) btnRefs.current.set(key, el)
              else btnRefs.current.delete(key)
            }}
            type="button"
            title={`${AXIS_LABELS[h.axis]} · ${MODE_LABELS[h.mode]}`}
            onPointerEnter={() => onHover({ axis: h.axis, mode: h.mode })}
            onPointerLeave={() => onHover(null)}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              onSelect(h.axis, h.mode)
            }}
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              display: h.occluded ? "none" : undefined,
              width: 14,
              height: 14,
              borderRadius: "50%",
              padding: 0,
              pointerEvents: "auto",
              cursor: "pointer",
              willChange: "transform",
              transform: `translate3d(${coords.x}px, ${coords.y}px, 0) translate(-50%, -50%) scale(${isHovered ? 1.3 : 1})`,
              border: "none",
              backgroundColor: h.aligned ? "#64748B" : color,
              opacity: h.aligned && !isHovered ? 0.65 : 1,
              boxShadow: isHovered
                ? `0 0 0 3px ${(h.aligned ? "#94A3B8" : color)}55, 0 2px 6px rgba(0,0,0,0.45)`
                : "0 1px 3px rgba(0,0,0,0.45)",
            }}
          />
        )
      })}
    </div>
  )
})
