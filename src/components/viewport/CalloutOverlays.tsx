import * as React from "react"
import type { LengthUnit } from "../../types/editor"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { fmtTransform } from "../../utils/format"
import {
  SNAP_ROTATION_DEG_STEP,
  SNAP_ROTATION_SHIFT_DEG_STEP,
  snapToStep,
} from "../../utils/transformSnap"
import { TRANSFORM_AXIS_CSS } from "../../three/transformBoxRig"

export type DimAxis = "x" | "y" | "z"

export interface CalloutEdgeView {
  axis: DimAxis
  ex1: number
  ey1: number
  ex2: number
  ey2: number
  x1: number
  y1: number
  x2: number
  y2: number
  lx: number
  ly: number
  length: number
  color: string
}

export interface DimCalloutViewBase {
  id: string
  edges: CalloutEdgeView[]
  labelAxis?: DimAxis
  labelX?: number
  labelY?: number
  moveDeltaCm?: number
  valueCm?: number
  rotationValueDeg?: number
}

export function dimensionArrow(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  atStart: boolean
) {
  const dx = x2 - x1
  const dy = y2 - y1
  const len = Math.hypot(dx, dy) || 1
  const ux = dx / len
  const uy = dy / len
  const px = -uy * 3.25
  const py = ux * 3.25
  const tipX = atStart ? x1 : x2
  const tipY = atStart ? y1 : y2
  const sign = atStart ? 1 : -1
  const baseX = tipX + sign * ux * 8
  const baseY = tipY + sign * uy * 8
  return `M ${tipX} ${tipY} L ${baseX + px} ${baseY + py} L ${baseX - px} ${baseY - py} Z`
}

export function blockOverlayEvent(e: React.SyntheticEvent) {
  e.stopPropagation()
}

/** Let an in-progress corner drag keep receiving pointermove. */
export function blockIdlePointer(e: React.PointerEvent) {
  if (e.buttons === 0) e.stopPropagation()
}

export function TransformAxisValueLabel({
  inputRef,
  callout,
  lengthUnit,
  mode,
  draft,
  formatRotationDisplay,
  formatOffsetDisplay,
  onDraft,
  onFocus,
  onCommit,
  onCancel,
}: {
  inputRef: React.RefObject<HTMLInputElement>
  callout: DimCalloutViewBase
  lengthUnit: LengthUnit
  mode: "offset" | "size" | "rotation"
  draft?: string
  formatRotationDisplay: (deg: number) => string
  formatOffsetDisplay: (cm: number, unit: LengthUnit) => string
  onDraft: (value: string) => void
  onFocus: () => void
  onCommit: (raw: string) => void
  onCancel: () => void
}) {
  const axis = callout.labelAxis ?? callout.edges[0]?.axis ?? "z"
  const valueCm =
    mode === "offset"
      ? (callout.moveDeltaCm ?? 0)
      : mode === "size"
        ? (callout.valueCm ?? 0)
        : 0
  const rotDeg = callout.rotationValueDeg ?? 0
  const shown =
    mode === "rotation"
      ? formatRotationDisplay(rotDeg)
      : mode === "size"
        ? fmtTransform(lengthToDisplay(valueCm, lengthUnit))
        : formatOffsetDisplay(valueCm, lengthUnit)
  const color = TRANSFORM_AXIS_CSS[axis]
  const lx = callout.labelX ?? callout.edges[0]?.lx ?? 0
  const ly = callout.labelY ?? callout.edges[0]?.ly ?? 0

  const bump = (dir: 1 | -1, shiftKey: boolean) => {
    const curDisplay = parseFloat((draft ?? shown).replace(/,/g, "."))
    if (mode === "rotation") {
      const curDeg = Number.isFinite(curDisplay) ? curDisplay : rotDeg
      const step = shiftKey ? SNAP_ROTATION_SHIFT_DEG_STEP : SNAP_ROTATION_DEG_STEP
      const nextDeg = snapToStep(curDeg + dir * step, step)
      onDraft(formatRotationDisplay(nextDeg))
      return
    }
    const stepCm = 0.05
    const curCm = Number.isFinite(curDisplay)
      ? lengthFromDisplay(curDisplay, lengthUnit)
      : valueCm
    const nextCm = curCm + dir * stepCm
    onDraft(formatOffsetDisplay(nextCm, lengthUnit))
  }

  return (
    <label
      style={{
        position: "absolute",
        left: lx,
        top: ly,
        transform: "translate(-50%, -50%)",
        display: "flex",
        alignItems: "center",
        pointerEvents: "auto",
        zIndex: 6,
        rotate: "0deg",
      }}
      onPointerDown={blockOverlayEvent}
      onPointerMove={blockIdlePointer}
      onPointerUp={blockOverlayEvent}
      onClick={blockOverlayEvent}
    >
      <input
        ref={inputRef}
        className="addhole-num-input"
        type="text"
        inputMode="decimal"
        aria-label={
          mode === "offset"
            ? `${axis.toUpperCase()} move offset (${lengthUnit})`
            : mode === "rotation"
              ? `${axis.toUpperCase()} rotation (degrees)`
              : `${axis.toUpperCase()} size (${lengthUnit})`
        }
        value={draft !== undefined ? draft : shown}
        onFocus={(e) => {
          onFocus()
          e.currentTarget.select()
        }}
        onMouseDown={(e) => {
          e.stopPropagation()
          onFocus()
        }}
        onChange={(e) => {
          if (draft === undefined) {
            onFocus()
            onDraft(e.target.value)
            return
          }
          onDraft(e.target.value)
        }}
        onBlur={() => onCancel()}
        onPointerDown={blockOverlayEvent}
        onPointerMove={blockIdlePointer}
        onPointerUp={blockOverlayEvent}
        onClick={blockOverlayEvent}
        onKeyUp={blockOverlayEvent}
        onKeyDown={(e) => {
          e.stopPropagation()
          const isPrintable =
            e.key.length === 1 &&
            /[0-9.,\-]/.test(e.key) &&
            !e.ctrlKey &&
            !e.metaKey
          if (isPrintable && draft === undefined) {
            e.preventDefault()
            onFocus()
            onDraft(e.key)
            return
          }
          if (e.key === "ArrowUp") {
            e.preventDefault()
            bump(1, e.shiftKey)
          } else if (e.key === "ArrowDown") {
            e.preventDefault()
            bump(-1, e.shiftKey)
          } else if (e.key === "Enter") {
            e.preventDefault()
            onCommit(e.currentTarget.value)
            e.currentTarget.blur()
          } else if (e.key === "Escape") {
            e.preventDefault()
            onCancel()
            e.currentTarget.blur()
          }
        }}
        style={{
          width: 72,
          height: 24,
          borderRadius: 5,
          border: `1px solid ${color}`,
          backgroundColor: "rgba(26, 32, 40, 0.94)",
          color: "#F8FAFC",
          padding: "0 6px",
          fontSize: 12,
          fontWeight: 700,
          textAlign: "center",
          outline: "none",
          boxSizing: "border-box",
          userSelect: "text",
          boxShadow: `0 0 0 1px ${color}, 0 4px 14px rgba(0,0,0,0.4)`,
        }}
      />
    </label>
  )
}

export function CornerDimensionCallout({
  callout,
  lengthUnit,
  drafts,
  inputRefs,
  onDraft,
  onFocusAxis,
  onShiftProportional,
  onCommit,
  onCancel,
  onStartDragOffset,
}: {
  callout: DimCalloutViewBase
  lengthUnit: LengthUnit
  drafts: Partial<Record<DimAxis, string>>
  inputRefs: React.MutableRefObject<
    Partial<Record<DimAxis, HTMLInputElement | null>>
  >
  onDraft: (axis: DimAxis, value: string) => void
  onFocusAxis: (axis: DimAxis, handleId: string) => void
  onShiftProportional: () => void
  onCommit: (
    handleId: string,
    axis: DimAxis,
    raw: string,
    uniform: boolean,
    symmetric: boolean
  ) => void
  onCancel: (axis: DimAxis) => void
  onStartDragOffset?: (axis: DimAxis, e: React.PointerEvent) => void
}) {
  return (
    <>
      <svg
        width="100%"
        height="100%"
        style={{
          position: "absolute",
          inset: 0,
          overflow: "visible",
          pointerEvents: "none",
        }}
      >
        {callout.edges.map((edge) => (
          <g key={edge.axis}>
            <line
              x1={edge.ex1}
              y1={edge.ey1}
              x2={edge.x1}
              y2={edge.y1}
              stroke="#94A3B8"
              strokeWidth={1}
              opacity={0.45}
            />
            <line
              x1={edge.ex2}
              y1={edge.ey2}
              x2={edge.x2}
              y2={edge.y2}
              stroke="#94A3B8"
              strokeWidth={1}
              opacity={0.45}
            />
            <line
              x1={edge.x1}
              y1={edge.y1}
              x2={edge.x2}
              y2={edge.y2}
              stroke={edge.color}
              strokeWidth={1.5}
              opacity={0.8}
            />
            {onStartDragOffset && (
              <line
                x1={edge.x1}
                y1={edge.y1}
                x2={edge.x2}
                y2={edge.y2}
                stroke="transparent"
                strokeWidth={12}
                strokeLinecap="round"
                style={{ pointerEvents: "stroke", cursor: "grab" }}
                onPointerDown={(e) => {
                  e.preventDefault()
                  blockOverlayEvent(e)
                  onStartDragOffset(edge.axis, e)
                }}
                onPointerMove={blockIdlePointer}
                onPointerUp={blockOverlayEvent}
                onClick={blockOverlayEvent}
              />
            )}
            <path
              d={dimensionArrow(edge.x1, edge.y1, edge.x2, edge.y2, true)}
              fill={edge.color}
              opacity={0.8}
            />
            <path
              d={dimensionArrow(edge.x1, edge.y1, edge.x2, edge.y2, false)}
              fill={edge.color}
              opacity={0.8}
            />
          </g>
        ))}
      </svg>
      {callout.edges.map((edge) => (
        <label
          key={edge.axis}
          style={{
            position: "absolute",
            left: edge.lx,
            top: edge.ly,
            transform: "translate(-50%, -50%)",
            display: "flex",
            alignItems: "center",
            gap: 4,
            pointerEvents: "auto",
            zIndex: 5,
          }}
          onPointerDown={blockOverlayEvent}
          onPointerMove={blockIdlePointer}
          onPointerUp={blockOverlayEvent}
          onClick={blockOverlayEvent}
          onKeyDownCapture={(e) => {
            if (e.key !== "Tab" || callout.edges.length < 2) return
            e.preventDefault()
            e.stopPropagation()
            const currentInput = inputRefs.current[edge.axis]
            const currentIndex = callout.edges.findIndex(
              (item) => item.axis === edge.axis
            )
            const nextIndex =
              (currentIndex + (e.shiftKey ? -1 : 1) + callout.edges.length) %
              callout.edges.length
            const nextAxis = callout.edges[nextIndex]?.axis
            if (currentInput) {
              onCommit(
                callout.id,
                edge.axis,
                currentInput.value,
                false,
                false
              )
            }
            if (nextAxis) {
              requestAnimationFrame(() => {
                const nextInput = inputRefs.current[nextAxis]
                if (nextInput) {
                  nextInput.focus()
                  nextInput.select()
                }
              })
            }
          }}
          onKeyDown={blockOverlayEvent}
          onKeyUp={blockOverlayEvent}
        >
          <input
            ref={(el) => {
              inputRefs.current[edge.axis] = el
            }}
            className="addhole-num-input"
            type="text"
            inputMode="decimal"
            aria-label={`${edge.axis.toUpperCase()} dimension in ${lengthUnit}`}
            value={
              drafts[edge.axis] !== undefined
                ? drafts[edge.axis]
                : fmtTransform(edge.length)
            }
            onFocus={(e) => {
              onFocusAxis(edge.axis, callout.id)
              e.currentTarget.select()
            }}
            onChange={(e) => {
              if (drafts[edge.axis] === undefined) {
                onFocusAxis(edge.axis, callout.id)
                onDraft(edge.axis, e.target.value)
                return
              }
              onDraft(edge.axis, e.target.value)
            }}
            onBlur={() => onCancel(edge.axis)}
            onPointerDown={blockOverlayEvent}
            onPointerMove={blockIdlePointer}
            onPointerUp={blockOverlayEvent}
            onClick={blockOverlayEvent}
            onKeyUp={blockOverlayEvent}
            onKeyDown={(e) => {
              e.stopPropagation()
              const isPrintable =
                e.key.length === 1 &&
                /[0-9.,\-]/.test(e.key) &&
                !e.ctrlKey &&
                !e.metaKey
              if (isPrintable && drafts[edge.axis] === undefined) {
                e.preventDefault()
                onFocusAxis(edge.axis, callout.id)
                onDraft(edge.axis, e.key)
                return
              }
              if (e.shiftKey && e.key !== "Escape") onShiftProportional()
              if (e.key === "Enter") {
                e.preventDefault()
                onCommit(
                  callout.id,
                  edge.axis,
                  e.currentTarget.value,
                  e.shiftKey,
                  e.ctrlKey || e.altKey || e.metaKey
                )
                e.currentTarget.blur()
              } else if (e.key === "Escape") {
                e.preventDefault()
                onCancel(edge.axis)
                e.currentTarget.blur()
              }
            }}
            style={{
              width: 68,
              height: 22,
              borderRadius: 5,
              border: `1px solid ${edge.color}`,
              backgroundColor: "rgba(26, 32, 40, 0.92)",
              color: "#F8FAFC",
              padding: "0 4px",
              fontSize: 12,
              fontWeight: 700,
              textAlign: "center",
              outline: "none",
              boxSizing: "border-box",
              userSelect: "text",
              boxShadow: `0 0 0 1px ${edge.color}, 0 4px 14px rgba(0,0,0,0.35)`,
            }}
          />
        </label>
      ))}
    </>
  )
}
