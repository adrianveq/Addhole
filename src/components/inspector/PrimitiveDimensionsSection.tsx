import * as React from "react"
import { LengthUnit, PipeDimensions, SceneObject } from "../../types/editor"
import { fmt } from "../../utils/format"
import { lengthToDisplay } from "../../utils/dimUnits"
import { inp, lbl } from "../../styles/uiStyles"
import { StepperNumberInput } from "../StepperNumberInput"
import { limitToTwoDecimals, sectionTitle } from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface PrimitiveDimensionsSectionProps {
  selectedObj: SceneObject
  lengthUnit: LengthUnit
  prismWalls: number
  prismWallsInput: string
  setPrismWallsInput: React.Dispatch<React.SetStateAction<string>>
  prismEditSessionRef: React.MutableRefObject<string | null>
  updatePrismWalls: (
    input: HTMLInputElement | number,
    reportInvalid?: boolean
  ) => boolean
  ringKind: "pipe" | "torus" | null
  ringDimensions: PipeDimensions
  ringInputs: { outerDiameter: string; holeDiameter: string }
  setRingInputs: React.Dispatch<
    React.SetStateAction<{ outerDiameter: string; holeDiameter: string }>
  >
  ringEditSessionRef: React.MutableRefObject<string | null>
  updateRingDimension: (
    field: keyof PipeDimensions,
    input: HTMLInputElement,
    reportInvalid?: boolean
  ) => boolean
}

export function PrimitiveDimensionsSection({
  selectedObj,
  lengthUnit,
  prismWalls,
  prismWallsInput,
  setPrismWallsInput,
  prismEditSessionRef,
  updatePrismWalls,
  ringKind,
  ringDimensions,
  ringInputs,
  setRingInputs,
  ringEditSessionRef,
  updateRingDimension,
}: PrimitiveDimensionsSectionProps) {
  const t = useT()
  return (
    <>
      {selectedObj.primitiveKind === "prism" && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            paddingTop: 10,
            borderTop: "1px solid rgba(255,255,255,0.12)",
          }}
        >
          <span style={sectionTitle}>{t("prim.prism")}</span>
          <label style={lbl}>
            <span>{t("inspector.prim.walls")}</span>
            <div style={{ display: "flex", alignItems: "center", width: "100%" }}>
              <button
                type="button"
                title={t("inspector.prim.decreaseWalls")}
                disabled={prismWalls <= 3}
                onClick={() => updatePrismWalls(Math.max(3, prismWalls - 1))}
                style={{
                  ...inp,
                  width: 32,
                  height: 28,
                  padding: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  cursor: prismWalls <= 3 ? "default" : "pointer",
                  fontSize: 16,
                  fontWeight: 400,
                }}
              >
                −
              </button>
              <input
                className="adivi-num-input"
                type="number"
                aria-label={t("inspector.prim.walls")}
                min={3}
                max={64}
                step={1}
                value={prismWallsInput}
                onChange={(event) => {
                  event.currentTarget.setCustomValidity("")
                  setPrismWallsInput(event.target.value)
                  updatePrismWalls(event.currentTarget)
                }}
                onBlur={(event) => {
                  const valid = updatePrismWalls(event.currentTarget, true)
                  prismEditSessionRef.current = null
                  if (!valid) {
                    event.currentTarget.setCustomValidity("")
                    setPrismWallsInput(String(prismWalls))
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault()
                    event.currentTarget.blur()
                  }
                }}
                style={{ ...inp, flex: 1, minWidth: 0, margin: "0 4px" }}
              />
              <button
                type="button"
                title={t("inspector.prim.increaseWalls")}
                disabled={prismWalls >= 64}
                onClick={() => updatePrismWalls(Math.min(64, prismWalls + 1))}
                style={{
                  ...inp,
                  width: 32,
                  height: 28,
                  padding: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  cursor: prismWalls >= 64 ? "default" : "pointer",
                  fontSize: 16,
                  fontWeight: 400,
                }}
              >
                +
              </button>
            </div>
          </label>
        </div>
      )}

      {ringKind && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            paddingTop: 10,
            borderTop: "1px solid rgba(255,255,255,0.12)",
          }}
        >
          <span style={sectionTitle}>
            {t("inspector.prim.dimensions", { kind: t(`prim.${ringKind}`) })}
          </span>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: 6,
            }}
          >
            {(
              [
                {
                  key: "outerDiameter" as const,
                  dimension: "outerDiameterMm" as const,
                  label: t("inspector.prim.outer"),
                },
                {
                  key: "holeDiameter" as const,
                  dimension: "holeDiameterMm" as const,
                  label: t("inspector.prim.hole"),
                },
              ] as const
            ).map(({ key, dimension, label }) => {
              const minMm =
                dimension === "outerDiameterMm"
                  ? ringDimensions.holeDiameterMm + 1
                  : 1
              const maxMm =
                dimension === "holeDiameterMm"
                  ? ringDimensions.outerDiameterMm - 1
                  : undefined
              const minDisplay = lengthToDisplay(minMm / 10, lengthUnit)
              const maxDisplay =
                maxMm === undefined
                  ? undefined
                  : lengthToDisplay(maxMm / 10, lengthUnit)
              return (
                <label key={key} style={lbl}>
                  <span>
                    {label} ({lengthUnit})
                  </span>
                  <StepperNumberInput
                    className="adivi-num-input"
                    type="number"
                    aria-label={`${label} (${lengthUnit})`}
                    min={
                      dimension === "outerDiameterMm"
                        ? minDisplay
                        : 0
                    }
                    max={maxDisplay}
                    step={lengthUnit === "mm" ? 1 : 0.1}
                    stepBy={lengthUnit === "mm" ? 1 : 0.1}
                    value={ringInputs[key]}
                    onChange={(event) => {
                      event.currentTarget.setCustomValidity("")
                      const value = limitToTwoDecimals(
                        event.currentTarget.value
                      )
                      const parsed = Number(value.replace(",", "."))
                      const formatted = Number.isFinite(parsed) ? fmt(parsed) : value
                      event.currentTarget.value = formatted
                      setRingInputs((current) => ({
                        ...current,
                        [key]: formatted,
                      }))
                      updateRingDimension(dimension, event.currentTarget)
                    }}
                    onBlur={(event) => {
                      const valid = updateRingDimension(
                        dimension,
                        event.currentTarget,
                        true
                      )
                      ringEditSessionRef.current = null
                      if (valid) {
                        const parsed = Number(
                          event.currentTarget.value.replace(",", ".")
                        )
                        setRingInputs((current) => ({
                          ...current,
                          [key]: fmt(parsed),
                        }))
                      } else {
                        event.currentTarget.setCustomValidity("")
                        setRingInputs((current) => ({
                          ...current,
                          [key]: fmt(
                            lengthToDisplay(
                              ringDimensions[dimension] / 10,
                              lengthUnit
                            )
                          ),
                        }))
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault()
                        event.currentTarget.blur()
                      }
                    }}
                    style={inp}
                  />
                </label>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}
