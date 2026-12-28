import * as React from "react"
import { inp, rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import { RESET_ORANGE, miniChip, sectionTitle } from "./shared"

export interface DeformParamControlProps {
  label: string
  unit: string
  inputValue: string
  min: number
  max: number
  sliderMin: number
  sliderMax: number
  step: number
  fallbackNumeric: number
  disabled: boolean
  applyLabel: string
  accent: string
  accentBorder: string
  rSm: number
  isHeavyModel: boolean
  onReset: () => void
  onFocus: () => void
  onInputChange: (raw: string) => void
  onInputBlur: (raw: string) => void
  onApplySingle: () => void
  onSliderInput: (val: number) => void
  onSliderCommit: (val: number, isHeavy: boolean) => void
  onSliderBlur: () => void
}

export const DeformParamControl = React.memo(function DeformParamControl({
  label,
  unit,
  inputValue,
  min,
  max,
  sliderMin,
  sliderMax,
  step,
  fallbackNumeric,
  disabled,
  applyLabel,
  accent,
  accentBorder,
  rSm,
  isHeavyModel,
  onReset,
  onFocus,
  onInputChange,
  onInputBlur,
  onApplySingle,
  onSliderInput,
  onSliderCommit,
  onSliderBlur,
}: DeformParamControlProps) {
  const parsed = parseFloat(inputValue.replace(",", "."))
  const sliderVal = Number.isFinite(parsed)
    ? Math.max(sliderMin, Math.min(sliderMax, Math.round(parsed)))
    : Math.max(sliderMin, Math.min(sliderMax, Math.round(fallbackNumeric)))

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div
        style={{
          ...sectionTitle,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span>
          {label} ({unit})
        </span>
        <button
          type="button"
          title={label}
          disabled={disabled}
          onClick={onReset}
          style={{
            ...miniChip(false),
            color: RESET_ORANGE,
            opacity: disabled ? 0.4 : 1,
            cursor: disabled ? "default" : "pointer",
          }}
        >
          <Icon name="reset" size={10} />
        </button>
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <StepperNumberInput
          segmented
          className="addhole-num-input"
          type="number"
          aria-label={`${label} (${unit})`}
          step={step}
          stepBy={step}
          min={min}
          max={max}
          value={inputValue}
          onFocus={onFocus}
          onChange={(event) => onInputChange(event.currentTarget.value)}
          onBlur={(event) => onInputBlur(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
          style={{ ...inp, flex: 1, minWidth: 0 }}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={onApplySingle}
          style={{
            height: 32,
            width: 74,
            padding: 0,
            borderRadius: rSm,
            backgroundColor: disabled ? "rgba(255,255,255,0.06)" : accent,
            border: disabled
              ? "1px solid rgba(255,255,255,0.12)"
              : `1px solid ${accentBorder}`,
            color: disabled ? "#94A3B8" : "#FFFFFF",
            fontWeight: 700,
            fontSize: 12.5,
            cursor: disabled ? "default" : "pointer",
            opacity: disabled ? 0.55 : 1,
            flexShrink: 0,
          }}
        >
          {applyLabel}
        </button>
      </div>
      <input
        type="range"
        aria-label={label}
        min={sliderMin}
        max={sliderMax}
        step={step}
        value={sliderVal}
        onPointerDown={onFocus}
        onPointerUp={(event) => {
          onSliderCommit(Number(event.currentTarget.value), isHeavyModel)
        }}
        onKeyUp={(event) => {
          if (
            event.key === "ArrowLeft" ||
            event.key === "ArrowRight" ||
            event.key === "ArrowUp" ||
            event.key === "ArrowDown" ||
            event.key === "Home" ||
            event.key === "End"
          ) {
            onSliderCommit(Number(event.currentTarget.value), isHeavyModel)
          }
        }}
        onBlur={onSliderBlur}
        onInput={(event: React.FormEvent<HTMLInputElement>) => {
          onSliderInput(Number(event.currentTarget.value))
        }}
        onChange={() => {}}
        style={{
          width: "100%",
          accentColor: accent,
          cursor: "pointer",
          margin: 0,
          ...rangePctStyle(sliderVal, sliderMin, sliderMax),
        }}
      />
    </div>
  )
})
