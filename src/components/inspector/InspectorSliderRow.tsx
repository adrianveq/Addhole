import * as React from "react"
import { inp, rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import { ACCEPT_GREEN, RESET_ORANGE, miniChip, sectionHead, sectionTitle } from "./shared"

export interface InspectorSliderRowProps {
  label: string
  labelTitle?: string
  valueLabel: string
  value: number
  min: number
  max: number
  step: number
  accent: string
  canReset: boolean
  resetTitle: string
  resetAriaLabel: string
  onReset: () => void
  onChange: (value: number) => void
  onCommit?: () => void
}

export function InspectorSliderRow({
  label,
  labelTitle,
  valueLabel,
  value,
  min,
  max,
  step,
  accent,
  canReset,
  resetTitle,
  resetAriaLabel,
  onReset,
  onChange,
  onCommit,
}: InspectorSliderRowProps) {
  const clamped = Math.max(min, Math.min(max, value))
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <div style={sectionHead}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={sectionTitle} title={labelTitle}>
            {label}
          </span>
          <button
            type="button"
            disabled={!canReset}
            title={resetTitle}
            aria-label={resetAriaLabel}
            onClick={onReset}
            style={{
              ...miniChip(),
              color: RESET_ORANGE,
              opacity: canReset ? 1 : 0.35,
              cursor: canReset ? "pointer" : "default",
            }}
          >
            <Icon name="reset" size={10} />
          </button>
        </div>
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            color: "#CBD5E1",
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {valueLabel}
        </span>
      </div>
      <input
        type="range"
        title={labelTitle}
        min={min}
        max={max}
        step={step}
        value={clamped}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (Number.isFinite(v)) onChange(v)
        }}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        onBlur={onCommit}
        style={{
          width: "100%",
          accentColor: accent,
          cursor: "pointer",
          margin: 0,
          ...rangePctStyle(clamped, min, max),
        }}
      />
    </div>
  )
}

export interface IntSliderRowProps {
  label: string
  value: number
  defaultValue: number
  min: number
  max: number
  accent: string
  acceptTitle?: string
  onAccept?: () => void
  onChange: (value: number, recordHistoryOverride?: boolean) => void
  onBlur?: () => void
}

export function IntSliderRow({
  label,
  value,
  defaultValue,
  min,
  max,
  accent,
  acceptTitle,
  onAccept,
  onChange,
  onBlur,
}: IntSliderRowProps) {
  const clamped = Math.max(min, Math.min(max, Math.round(value)))
  const canReset = clamped !== defaultValue
  const commit = (raw: string) => {
    const n = Math.round(Number(raw))
    if (raw.trim() !== "" && Number.isInteger(n) && n >= min && n <= max) {
      onChange(n)
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <div style={sectionHead}>
        <span style={sectionTitle}>{label}</span>
        <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
          {onAccept && (
            <button
              type="button"
              title={acceptTitle ?? label}
              aria-label={acceptTitle ?? label}
              onClick={onAccept}
              style={{ ...miniChip(false), color: ACCEPT_GREEN }}
            >
              <Icon name="check" size={10} />
            </button>
          )}
          <button
            type="button"
            disabled={!canReset}
            title={label}
            aria-label={label}
            onClick={() => onChange(defaultValue, true)}
            style={{
              ...miniChip(),
              color: RESET_ORANGE,
              opacity: canReset ? 1 : 0.35,
              cursor: canReset ? "pointer" : "default",
            }}
          >
            <Icon name="reset" size={10} />
          </button>
        </div>
      </div>
      <StepperNumberInput
        segmented
        className="addhole-num-input"
        type="number"
        aria-label={label}
        min={min}
        max={max}
        step={1}
        stepBy={1}
        value={String(clamped)}
        onChange={(e) => commit(e.currentTarget.value)}
        onBlur={() => onBlur?.()}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            e.currentTarget.blur()
          }
        }}
        style={inp}
      />
      <input
        type="range"
        min={min}
        max={max}
        step={1}
        value={clamped}
        onChange={(e) => commit(e.target.value)}
        style={{
          width: "100%",
          accentColor: accent,
          cursor: "pointer",
          margin: 0,
          ...rangePctStyle(clamped, min, max),
        }}
      />
    </div>
  )
}
