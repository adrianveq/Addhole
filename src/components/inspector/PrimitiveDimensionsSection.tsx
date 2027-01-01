import * as React from "react"
import {
  DEFAULT_PRISM_WALLS,
  LengthUnit,
  PipeDimensions,
  PrimitiveParams,
  SceneObject,
  getPrimitiveParamDefaults,
} from "../../types/editor"
import { fmt } from "../../utils/format"
import { lengthToDisplay } from "../../utils/dimUnits"
import { inp, lbl } from "../../styles/uiStyles"
import { StepperNumberInput } from "../StepperNumberInput"
import { IntSliderRow } from "./InspectorSliderRow"
import { limitToTwoDecimals, sectionTitle } from "./shared"
import { useT } from "../../i18n/LanguageContext"

export type PrimitiveShapeParamKey = keyof PrimitiveParams | "prismWalls"

export function hasVisiblePrimitiveShapeControls(obj: SceneObject): boolean {
  if (obj.primitiveShapeApplied) return false
  const applied = obj.primitiveAppliedParams
  switch (obj.primitiveKind) {
    case "prism":
      return !applied?.prismWalls
    case "cylinder":
      return !applied?.sides
    case "pipe":
      return true
    case "cone":
    case "pyramid":
      return !applied?.sides || !applied?.topRatio
    case "sphere":
    case "hemisphere":
      return !applied?.segments
    case "torus":
      return true
    case "arch":
      return !applied?.segments || !applied?.archRatio
    default:
      return false
  }
}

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
  primitiveParams: Required<PrimitiveParams>
  updatePrimitiveParams: (
    partial: Partial<PrimitiveParams>,
    recordHistoryOverride?: boolean
  ) => void
  onAcceptParam?: (key: PrimitiveShapeParamKey) => void
  accent: string
}

export function PrimitiveDimensionsSection({
  selectedObj,
  lengthUnit,
  prismWalls,
  prismEditSessionRef,
  updatePrismWalls,
  ringKind,
  ringDimensions,
  ringInputs,
  setRingInputs,
  ringEditSessionRef,
  updateRingDimension,
  primitiveParams,
  updatePrimitiveParams,
  onAcceptParam,
  accent,
}: PrimitiveDimensionsSectionProps) {
  const t = useT()
  const acceptTitle = t("inspector.prim.accept")
  const kind = selectedObj.primitiveKind
  const defaults = getPrimitiveParamDefaults(kind)
  const applied = selectedObj.primitiveAppliedParams
  const showParam = (key: PrimitiveShapeParamKey) => !applied?.[key]
  const acceptParam = onAcceptParam
    ? (key: PrimitiveShapeParamKey) => () => onAcceptParam(key)
    : undefined
  const showShapeParams =
    kind === "cylinder" ||
    kind === "cone" ||
    kind === "pyramid" ||
    kind === "sphere" ||
    kind === "hemisphere" ||
    kind === "torus" ||
    kind === "pipe" ||
    kind === "arch"

  return (
    <>
      {selectedObj.primitiveKind === "prism" && showParam("prismWalls") && (
        <IntSliderRow
          label={t("inspector.prim.wallsOf", { kind: t("prim.prism") })}
          value={prismWalls}
          defaultValue={DEFAULT_PRISM_WALLS}
          min={3}
          max={32}
          accent={accent}
          acceptTitle={acceptTitle}
          onAccept={acceptParam?.("prismWalls")}
          onChange={(walls, rec) => {
            if (rec) prismEditSessionRef.current = null
            updatePrismWalls(walls)
          }}
          onBlur={() => {
            prismEditSessionRef.current = null
          }}
        />
      )}

      {ringKind && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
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
                    decimals={2}
                    className="addhole-num-input"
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

      {showShapeParams && kind && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          {(kind === "cylinder" || kind === "pipe") && showParam("sides") && (
            <IntSliderRow
              label={t("inspector.prim.sidesOf", { kind: t(`prim.${kind}`) })}
              value={primitiveParams.sides}
              defaultValue={defaults.sides}
              min={3}
              max={64}
              accent={accent}
              acceptTitle={acceptTitle}
              onAccept={acceptParam?.("sides")}
              onChange={(sides, rec) => updatePrimitiveParams({ sides }, rec)}
            />
          )}
          {kind === "cone" && (
            <>
              {showParam("sides") && (
                <IntSliderRow
                  label={t("inspector.prim.sidesOf", { kind: t(`prim.${kind}`) })}
                  value={primitiveParams.sides}
                  defaultValue={defaults.sides}
                  min={3}
                  max={64}
                  accent={accent}
                  acceptTitle={acceptTitle}
                  onAccept={acceptParam?.("sides")}
                  onChange={(sides, rec) => updatePrimitiveParams({ sides }, rec)}
                />
              )}
              {showParam("topRatio") && (
                <IntSliderRow
                  label={t("inspector.prim.topRadius")}
                  value={Math.round(primitiveParams.topRatio * 100)}
                  defaultValue={Math.round(defaults.topRatio * 100)}
                  min={0}
                  max={100}
                  accent={accent}
                  acceptTitle={acceptTitle}
                  onAccept={acceptParam?.("topRatio")}
                  onChange={(pct, rec) => updatePrimitiveParams({ topRatio: pct / 100 }, rec)}
                />
              )}
            </>
          )}
          {kind === "pyramid" && (
            <>
              {showParam("sides") && (
                <IntSliderRow
                  label={t("inspector.prim.sidesOf", { kind: t(`prim.${kind}`) })}
                  value={primitiveParams.sides}
                  defaultValue={defaults.sides}
                  min={3}
                  max={24}
                  accent={accent}
                  acceptTitle={acceptTitle}
                  onAccept={acceptParam?.("sides")}
                  onChange={(sides, rec) => updatePrimitiveParams({ sides }, rec)}
                />
              )}
              {showParam("topRatio") && (
                <IntSliderRow
                  label={t("inspector.prim.topRadius")}
                  value={Math.round(primitiveParams.topRatio * 100)}
                  defaultValue={Math.round(defaults.topRatio * 100)}
                  min={0}
                  max={100}
                  accent={accent}
                  acceptTitle={acceptTitle}
                  onAccept={acceptParam?.("topRatio")}
                  onChange={(pct, rec) => updatePrimitiveParams({ topRatio: pct / 100 }, rec)}
                />
              )}
            </>
          )}
          {(kind === "sphere" || kind === "hemisphere") && showParam("segments") && (
            <IntSliderRow
              label={t("inspector.prim.segmentsOf", { kind: t(`prim.${kind}`) })}
              value={primitiveParams.segments}
              defaultValue={defaults.segments}
              min={6}
              max={48}
              accent={accent}
              acceptTitle={acceptTitle}
              onAccept={acceptParam?.("segments")}
              onChange={(segments, rec) => updatePrimitiveParams({ segments }, rec)}
            />
          )}
          {kind === "torus" && (
            <>
              {showParam("sides") && (
                <IntSliderRow
                  label={t("inspector.prim.sidesOf", { kind: t(`prim.${kind}`) })}
                  value={primitiveParams.sides}
                  defaultValue={defaults.sides}
                  min={6}
                  max={48}
                  accent={accent}
                  acceptTitle={acceptTitle}
                  onAccept={acceptParam?.("sides")}
                  onChange={(sides, rec) => updatePrimitiveParams({ sides }, rec)}
                />
              )}
              {showParam("tubeSegments") && (
                <IntSliderRow
                  label={t("inspector.prim.tubeSegments")}
                  value={primitiveParams.tubeSegments}
                  defaultValue={defaults.tubeSegments}
                  min={4}
                  max={24}
                  accent={accent}
                  acceptTitle={acceptTitle}
                  onAccept={acceptParam?.("tubeSegments")}
                  onChange={(tubeSegments, rec) => updatePrimitiveParams({ tubeSegments }, rec)}
                />
              )}
            </>
          )}
          {kind === "arch" && (
            <>
              {showParam("segments") && (
                <IntSliderRow
                  label={t("inspector.prim.segmentsOf", { kind: t(`prim.${kind}`) })}
                  value={primitiveParams.segments}
                  defaultValue={defaults.segments}
                  min={4}
                  max={36}
                  accent={accent}
                  acceptTitle={acceptTitle}
                  onAccept={acceptParam?.("segments")}
                  onChange={(segments, rec) => updatePrimitiveParams({ segments }, rec)}
                />
              )}
              {showParam("archRatio") && (
                <IntSliderRow
                  label={t("inspector.prim.archRatio")}
                  value={Math.round(primitiveParams.archRatio * 100)}
                  defaultValue={Math.round(defaults.archRatio * 100)}
                  min={20}
                  max={85}
                  accent={accent}
                  acceptTitle={acceptTitle}
                  onAccept={acceptParam?.("archRatio")}
                  onChange={(pct, rec) => updatePrimitiveParams({ archRatio: pct / 100 }, rec)}
                />
              )}
            </>
          )}
        </div>
      )}
    </>
  )
}
