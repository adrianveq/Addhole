import * as React from "react"
import { LengthUnit } from "../../types/editor"
import { fmt } from "../../utils/format"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { inp } from "../../styles/uiStyles"
import { StepperNumberInput } from "../StepperNumberInput"
import { limitToTwoDecimals, sectionTitle } from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface SnappingSectionProps {
  snapEnabled: boolean
  setSnapEnabled: React.Dispatch<React.SetStateAction<boolean>>
  snapStepMm: number
  setSnapStepMm: React.Dispatch<React.SetStateAction<number>>
  snapStepInput: string
  setSnapStepInput: React.Dispatch<React.SetStateAction<string>>
  lengthUnit: LengthUnit
  accentBorder: string
}

export function SnappingSection({
  snapEnabled,
  setSnapEnabled,
  snapStepMm,
  setSnapStepMm,
  snapStepInput,
  setSnapStepInput,
  lengthUnit,
  accentBorder,
}: SnappingSectionProps) {
  const t = useT()
  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "auto auto minmax(0, 1fr) auto",
        alignItems: "center",
        gap: 7,
        width: "100%",
        paddingTop: 8,
        borderTop: "1px solid rgba(255,255,255,0.12)",
      }}
    >
      <span style={sectionTitle}>{t("inspector.snap.label")}</span>
      <input
        type="checkbox"
        checked={snapEnabled}
        onChange={(event) => setSnapEnabled(event.currentTarget.checked)}
        aria-label={t("inspector.snap.enable")}
        title={t("inspector.snap.title")}
        style={{
          margin: 0,
          accentColor: accentBorder,
          cursor: "pointer",
        }}
      />
      <StepperNumberInput
        decimals={2}
        className="addhole-num-input"
        type="number"
        min={lengthToDisplay(0.001, lengthUnit)}
        step={lengthToDisplay(0.05, lengthUnit)}
        stepBy={lengthToDisplay(0.05, lengthUnit)}
        value={snapStepInput}
        aria-label={t("inspector.snap.interval", { unit: lengthUnit })}
        title={t("inspector.snap.interval", { unit: lengthUnit })}
        onChange={(event) => {
          const raw = limitToTwoDecimals(event.currentTarget.value)
          const value = Number(raw.replace(",", "."))
          const formatted = Number.isFinite(value) ? fmt(value) : raw
          event.currentTarget.value = formatted
          setSnapStepInput(formatted)
          const valueMm = lengthFromDisplay(value, lengthUnit) * 10
          if (Number.isFinite(valueMm) && valueMm >= 0.01) {
            setSnapStepMm(Math.round(valueMm * 100) / 100)
          }
        }}
        onBlur={(event) => {
          const value = Number(event.currentTarget.value.replace(",", "."))
          const valueMm = lengthFromDisplay(value, lengthUnit) * 10
          if (!Number.isFinite(valueMm) || valueMm < 0.01) {
            setSnapStepInput(fmt(lengthToDisplay(snapStepMm / 10, lengthUnit)))
            return
          }
          const normalizedMm = Math.max(0.01, Math.round(valueMm * 100) / 100)
          setSnapStepMm(normalizedMm)
          setSnapStepInput(fmt(lengthToDisplay(normalizedMm / 10, lengthUnit)))
        }}
        style={{ ...inp, minWidth: 0 }}
      />
      <span
        style={{
          color: "#CBD5E1",
          fontSize: 12,
          fontWeight: 400,
          whiteSpace: "nowrap",
        }}
      >
        {lengthUnit}
      </span>
    </div>
  )
}
