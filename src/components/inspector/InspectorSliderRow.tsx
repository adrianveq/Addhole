import * as React from "react"
import { rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { RESET_ORANGE, miniChip, sectionHead, sectionTitle } from "./shared"

export interface InspectorSliderRowProps {
  label: string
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
}

export function InspectorSliderRow({
  label,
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
}: InspectorSliderRowProps) {
  const clamped = Math.max(min, Math.min(max, value))
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
      <div style={sectionHead}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={sectionTitle}>{label}</span>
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
        min={min}
        max={max}
        step={step}
        value={clamped}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (Number.isFinite(v)) onChange(v)
        }}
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
