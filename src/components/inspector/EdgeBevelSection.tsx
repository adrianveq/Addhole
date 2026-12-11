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
import {
  TransformSectionActions,
  limitToTwoDecimals,
  sectionHead,
  sectionTitle,
} from "./shared"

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
          {PRIMITIVE_EDGE_SECTION_LABELS[edgeKind]} edges
        </span>
        <TransformSectionActions
          modified={edgeTreatment !== "none"}
          acceptTitle="Accept edge treatment as mesh"
          onAccept={() =>
            patchObject(selectedObj.id, (object) => ({
              ...object,
              primitiveKind: undefined,
              ...clearedPrimitiveEdgeFields(),
            }))
          }
          resetTitle="Reset edge treatment"
          onReset={() => updateEdgeTreatment("none")}
        />
      </div>
      <div style={{ display: "flex", gap: 5 }}>
        {(
          [
            { value: "none", label: "None" },
            { value: "chamfer", label: "Chamfer" },
            { value: "fillet", label: "Fillet" },
          ] as const
        ).map(({ value, label }) => (
          <button
            key={value}
            type="button"
            aria-pressed={edgeTreatment === value}
            onClick={() => updateEdgeTreatment(value)}
            style={{
              ...neutralChipBtn(edgeTreatment === value),
              height: 25,
              flex: 1,
              fontSize: 11.5,
              fontWeight: 700,
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {edgeTreatment !== "none" && (
        <label style={lbl}>
          <span>Edge size ({lengthUnit})</span>
          <StepperNumberInput
            segmented
            className="adivi-num-input"
            type="number"
            aria-label={`Edge size (${lengthUnit})`}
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
