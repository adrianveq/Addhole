import * as React from "react"
import { LengthUnit } from "../../types/editor"
import { TRANSFORM_AXIS_CSS } from "../../three/transformBoxRig"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { fmtTransform } from "../../utils/format"
import {
  SNAP_ROTATION_DEG_STEP,
  SNAP_ROTATION_SHIFT_DEG_STEP,
  snapToStep,
} from "../../utils/transformSnap"
import { blockIdlePointer, blockOverlayEvent } from "./CalloutOverlays"
import {
  DimCalloutView,
  formatOffsetDisplay,
  formatRotationDisplay,
} from "./viewportSceneHelpers"

export function TransformAxisValueLabel({
  inputRef,
  callout,
  lengthUnit,
  mode,
  draft,
  onDraft,
  onFocus,
  onCommit,
  onCancel,
}: {
  inputRef: React.RefObject<HTMLInputElement>
  callout: DimCalloutView
  lengthUnit: LengthUnit
  mode: "offset" | "size" | "rotation"
  draft?: string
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
