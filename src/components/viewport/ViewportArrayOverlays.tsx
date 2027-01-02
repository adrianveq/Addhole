import * as React from "react"
import { ArrayParams, ToolMode } from "../../types/editor"
import { UI_COLORS } from "../../styles/uiStyles"
import type {
  ArrayDragOverlayState,
  ArrayHandlePill,
} from "./useViewportArrayPreview"

export interface ViewportArrayOverlaysProps {
  toolMode: ToolMode
  arrayParams?: ArrayParams
  onArrayParamsChange?: React.Dispatch<React.SetStateAction<ArrayParams>>
  arrayHandlePills: ArrayHandlePill[]
  arrayPillRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>
  arrayDragOverlay: ArrayDragOverlayState
  accentBorder: string
}

export function ViewportArrayOverlays({
  toolMode,
  arrayParams,
  onArrayParamsChange,
  arrayHandlePills,
  arrayPillRefs,
  arrayDragOverlay,
  accentBorder,
}: ViewportArrayOverlaysProps) {
  return (
    <>
      {toolMode === "move" &&
        arrayParams &&
        arrayParams.mode !== "off" &&
        onArrayParamsChange &&
        arrayHandlePills.map((pill) => {
          const stepCount = (delta: number) => {
            onArrayParamsChange((prev) => {
              if (pill.kind === "radial" && prev.mode === "radial") {
                return {
                  ...prev,
                  radialCount: Math.max(
                    pill.min,
                    Math.min(pill.max, prev.radialCount + delta)
                  ),
                }
              }
              if (pill.kind === "linear" && prev.mode === "linear") {
                return {
                  ...prev,
                  linearCount: Math.max(
                    pill.min,
                    Math.min(pill.max, prev.linearCount + delta)
                  ),
                }
              }
              if (pill.kind === "grid" && prev.mode === "grid" && pill.axis) {
                const cur =
                  pill.axis === "x"
                    ? prev.countX
                    : pill.axis === "y"
                      ? prev.countY
                      : prev.countZ
                const next = Math.max(pill.min, Math.min(pill.max, cur + delta))
                if (pill.axis === "x") return { ...prev, countX: next }
                if (pill.axis === "y") return { ...prev, countY: next }
                return { ...prev, countZ: next }
              }
              return prev
            })
          }
          const btnStyle: React.CSSProperties = {
            width: 22,
            height: 24,
            border: "none",
            background: "transparent",
            color: "#CBD5E1",
            fontSize: 13,
            lineHeight: 1,
            padding: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
          }
          return (
            <div
              key={pill.id}
              ref={(el) => {
                arrayPillRefs.current[pill.id] = el
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onWheel={(e) => {
                e.preventDefault()
                e.stopPropagation()
                stepCount(e.deltaY < 0 ? 1 : -1)
              }}
              style={{
                position: "absolute",
                left: pill.x,
                top: pill.y,
                transform: "translate(-50%, 0)",
                zIndex: 6,
                height: 24,
                borderRadius: 6,
                backgroundColor: UI_COLORS.pillBg,
                border: `1px solid ${pill.color}`,
                boxShadow: `0 0 0 1px ${pill.color}, 0 4px 14px rgba(0,0,0,0.4)`,
                display: "inline-flex",
                alignItems: "center",
                overflow: "hidden",
                userSelect: "none",
              }}
            >
              <button
                type="button"
                aria-label="Decrease count"
                disabled={pill.count <= pill.min}
                onClick={() => stepCount(-1)}
                style={{
                  ...btnStyle,
                  opacity: pill.count <= pill.min ? 0.35 : 1,
                  cursor: pill.count <= pill.min ? "default" : "pointer",
                }}
              >
                −
              </button>
              <span
                style={{
                  padding: "0 6px",
                  fontSize: 12,
                  fontWeight: 700,
                  color: UI_COLORS.text,
                  fontVariantNumeric: "tabular-nums",
                  whiteSpace: "nowrap",
                  lineHeight: 1,
                }}
              >
                {`${pill.count}`}
              </span>
              <button
                type="button"
                aria-label="Increase count"
                disabled={pill.count >= pill.max}
                onClick={() => stepCount(1)}
                style={{
                  ...btnStyle,
                  opacity: pill.count >= pill.max ? 0.35 : 1,
                  cursor: pill.count >= pill.max ? "default" : "pointer",
                }}
              >
                +
              </button>
            </div>
          )
        })}
      {arrayDragOverlay.visible && (
        <div
          style={{
            position: "absolute",
            left: arrayDragOverlay.x + 14,
            top: arrayDragOverlay.y - 28,
            pointerEvents: "none",
            zIndex: 6,
            height: 24,
            padding: "0 8px",
            display: "inline-flex",
            alignItems: "center",
            borderRadius: 6,
            backgroundColor: UI_COLORS.pillBg,
            border: `1px solid ${arrayDragOverlay.color || accentBorder}`,
            boxShadow: `0 0 0 1px ${arrayDragOverlay.color || accentBorder}, 0 4px 14px rgba(0,0,0,0.4)`,
            color: UI_COLORS.text,
            fontSize: 12,
            fontWeight: 700,
            fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap",
          }}
        >
          {arrayDragOverlay.label}
        </div>
      )}
    </>
  )
}
