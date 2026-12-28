import * as React from "react"
import {
  BoxEdgeTreatment,
  LengthUnit,
  PRIMITIVE_EDGE_SECTION_LABELS,
  PrimitiveKind,
  SceneObject,
  clearedPrimitiveEdgeFields,
} from "../../types/editor"
import { fmt } from "../../utils/format"
import { lengthToDisplay } from "../../utils/dimUnits"
import { inp, lbl, neutralChipBtn } from "../../styles/uiStyles"
import { StepperNumberInput } from "../StepperNumberInput"
import { PrintFriendlyBadge } from "../PrintFriendlyBadge"
import {
  TransformSectionActions,
  limitToTwoDecimals,
  sectionHead,
  sectionTitle,
} from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface EdgeBevelSectionProps {
  selectedObj: SceneObject
  edgeKind: keyof typeof PRIMITIVE_EDGE_SECTION_LABELS
  edgeTreatment: BoxEdgeTreatment
  edgeSizeMm: number
  edgeDimensionsMm: { x: number; y: number; z: number }
  lengthUnit: LengthUnit
  edgeSizeInput: string
  setEdgeSizeInput: React.Dispatch<React.SetStateAction<string>>
  edgeEditSessionRef: React.MutableRefObject<string | null>
  updateEdgeTreatment: (treatment: BoxEdgeTreatment) => void
  updateEdgeSize: (input: HTMLInputElement, reportInvalid?: boolean) => boolean
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function EdgeBevelSection({
  selectedObj,
  edgeKind,
  edgeTreatment,
  edgeSizeMm,
  edgeDimensionsMm,
  lengthUnit,
  edgeSizeInput,
  setEdgeSizeInput,
  edgeEditSessionRef,
  updateEdgeTreatment,
  updateEdgeSize,
  patchObject,
}: EdgeBevelSectionProps) {
  const t = useT()
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        paddingTop: 10,
        borderTop: "1px solid rgba(255,255,255,0.12)",
      }}
    >
      <div style={sectionHead}>
        <span style={sectionTitle}>
          {t("inspector.edges.suffix", { kind: t(`prim.${edgeKind}`) })}
        </span>
        <TransformSectionActions
          modified={edgeTreatment !== "none"}
          acceptTitle={t("inspector.edges.accept")}
          onAccept={() =>
            patchObject(selectedObj.id, (object) => ({
              ...object,
              primitiveKind: undefined,
              ...clearedPrimitiveEdgeFields(),
            }))
          }
          resetTitle={t("inspector.edges.reset")}
          onReset={() => updateEdgeTreatment("none")}
        />
      </div>
      <div style={{ display: "flex", gap: 5 }}>
        {(
          [
            { value: "none", label: t("inspector.edges.none") },
            { value: "chamfer", label: t("inspector.edges.chamfer") },
            { value: "fillet", label: t("inspector.edges.fillet") },
          ] as const
        ).map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={edgeTreatment === value}
            onClick={() => updateEdgeTreatment(value)}
            style={{
              ...neutralChipBtn(edgeTreatment === value),
              height: 28,
              flex: 1,
              gap: 5,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            <span>{label}</span>
            {value === "chamfer" && (
              <PrintFriendlyBadge title={t("inspector.text.printFriendly")} />
            )}
          </button>
        ))}
      </div>
      {edgeTreatment !== "none" && (
        <label style={lbl}>
          <span>{t("inspector.edges.size", { unit: lengthUnit })}</span>
          <StepperNumberInput
            segmented
            decimals={2}
            className="addhole-num-input"
            type="number"
            aria-label={t("inspector.edges.size", { unit: lengthUnit })}
            min={lengthUnit === "mm" ? 0.5 : 0.05}
            max={lengthToDisplay(
              Math.max(
                0.1,
                Math.min(
                  edgeDimensionsMm.x,
                  edgeDimensionsMm.y,
                  edgeDimensionsMm.z
                ) /
                  2 -
                  0.1
              ) / 10,
              lengthUnit
            )}
            step={lengthUnit === "mm" ? 0.5 : 0.05}
            stepBy={lengthUnit === "mm" ? 0.5 : 0.05}
            value={edgeSizeInput}
            onChange={(event) => {
              event.currentTarget.setCustomValidity("")
              const value = limitToTwoDecimals(event.currentTarget.value)
              const parsed = Number(value.replace(",", "."))
              const formatted = Number.isFinite(parsed) ? fmt(parsed) : value
              event.currentTarget.value = formatted
              setEdgeSizeInput(formatted)
              updateEdgeSize(event.currentTarget)
            }}
            onBlur={(event) => {
              const valid = updateEdgeSize(event.currentTarget, true)
              edgeEditSessionRef.current = null
              if (valid) {
                const parsed = Number(event.currentTarget.value.replace(",", "."))
                setEdgeSizeInput(fmt(parsed))
              } else {
                event.currentTarget.setCustomValidity("")
                setEdgeSizeInput(
                  fmt(lengthToDisplay(edgeSizeMm / 10, lengthUnit))
                )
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
      )}
    </div>
  )
}
