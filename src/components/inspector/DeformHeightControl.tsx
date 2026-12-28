import * as React from "react"
import { LengthUnit } from "../../types/editor"
import { fmt } from "../../utils/format"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { inp, rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import { RESET_ORANGE, miniChip, sectionTitle } from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface DeformHeightControlProps {
  lengthUnit: LengthUnit
  heightInput: string
  currentHeightMm: number
  heightMinMm: number
  heightStepMm: number
  heightSliderMaxMm: number
  disabled: boolean
  accent: string
  accentBorder: string
  rSm: number
  onReset: () => void
  onFocus: () => void
  onInputChange: (raw: string) => void
  onInputBlur: (raw: string) => void
  onApply: () => void
  onSliderInput: (val: number) => void
  onSliderCommit: (mm: number) => void
  onSliderBlur: () => void
}

export const DeformHeightControl = React.memo(function DeformHeightControl({
  lengthUnit,
  heightInput,
  currentHeightMm,
  heightMinMm,
  heightStepMm,
  heightSliderMaxMm,
  disabled,
  accent,
  accentBorder,
  rSm,
  onReset,
  onFocus,
  onInputChange,
  onInputBlur,
  onApply,
  onSliderInput,
  onSliderCommit,
  onSliderBlur,
}: DeformHeightControlProps) {
  const t = useT()
  const label = t("inspector.deform.height", { unit: lengthUnit })
  const parsed = parseFloat(heightInput.replace(",", "."))
  const mm =
    Number.isFinite(parsed) && parsed > 0
      ? lengthFromDisplay(parsed, lengthUnit) * 10
      : currentHeightMm
  const clampedMm = Math.max(heightMinMm, Math.min(heightSliderMaxMm, mm))
  const sliderVal = lengthToDisplay(clampedMm / 10, lengthUnit)
  const sliderMin = lengthToDisplay(heightMinMm / 10, lengthUnit)
  const sliderMax = lengthToDisplay(heightSliderMaxMm / 10, lengthUnit)

  const lastSliderMmRef = React.useRef<number>(currentHeightMm)
  lastSliderMmRef.current = mm

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        paddingTop: 10,
        borderTop: "1px solid rgba(255,255,255,0.12)",
      }}
    >
      <div
        style={{
          ...sectionTitle,
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <span>{label}</span>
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
          decimals={2}
          className="addhole-num-input"
          type="number"
          aria-label={label}
          step={lengthToDisplay(heightStepMm / 10, lengthUnit)}
          stepBy={lengthToDisplay(heightStepMm / 10, lengthUnit)}
          min={sliderMin}
          value={heightInput}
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
          onClick={onApply}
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
          {t("inspector.deform.applyBtn")}
        </button>
      </div>
      <input
        type="range"
        aria-label={label}
        min={sliderMin}
        max={sliderMax}
        step={lengthToDisplay(heightStepMm / 10, lengthUnit)}
        value={sliderVal}
        onPointerDown={onFocus}
        onPointerUp={(event) => {
          const val = Number(event.currentTarget.value)
          const committedMm =
            Number.isFinite(val) && val > 0
              ? Math.max(0.1, lengthFromDisplay(val, lengthUnit) * 10)
              : lastSliderMmRef.current
          onSliderCommit(committedMm)
          // Avoid stale render-time currentHeightMm overwrite
          lastSliderMmRef.current = committedMm
          onSliderInput(Number(fmt(lengthToDisplay(committedMm / 10, lengthUnit))))
        }}
        onBlur={onSliderBlur}
        onInput={(event: React.FormEvent<HTMLInputElement>) => {
          const val = Number(event.currentTarget.value)
          if (!Number.isFinite(val) || val <= 0) return
          lastSliderMmRef.current = Math.max(0.1, lengthFromDisplay(val, lengthUnit) * 10)
          onSliderInput(val)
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
