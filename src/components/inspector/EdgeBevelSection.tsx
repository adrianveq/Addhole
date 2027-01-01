import * as React from "react"
import {
  BoxEdgeTreatment,
  LengthUnit,
  PRIMITIVE_EDGE_SECTION_LABELS,
  SceneObject,
} from "../../types/editor"
import { fmt } from "../../utils/format"
import { lengthToDisplay } from "../../utils/dimUnits"
import { inp, neutralChipBtn, rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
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
  updateEdgeSize: (
    input: HTMLInputElement | number,
    reportInvalid?: boolean
  ) => boolean
  accent: string
  onBakePrimitive?: () => void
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
  accent,
  onBakePrimitive,
  patchObject,
}: EdgeBevelSectionProps) {
  const t = useT()
  const minDisplay = lengthUnit === "mm" ? 0.5 : 0.05
  const maxDisplay = lengthToDisplay(
    Math.max(
      0.1,
      Math.min(edgeDimensionsMm.x, edgeDimensionsMm.y, edgeDimensionsMm.z) / 2 -
        0.1
    ) / 10,
    lengthUnit
  )
  const stepDisplay = lengthUnit === "mm" ? 0.5 : 0.05
  const currentDisplay = Math.max(
    minDisplay,
    Math.min(maxDisplay, lengthToDisplay(edgeSizeMm / 10, lengthUnit))
  )

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div style={sectionHead}>
        <span style={sectionTitle}>
          {t("inspector.edges.suffix", { kind: t(`prim.${edgeKind}`) })}
          {edgeTreatment !== "none" ? ` (${lengthUnit})` : ""}
        </span>
        <TransformSectionActions
          modified={edgeTreatment !== "none"}
          acceptTitle={t("inspector.edges.accept")}
          onAccept={() => {
            if (onBakePrimitive) {
              onBakePrimitive()
              return
            }
            patchObject(selectedObj.id, (object) => ({
              ...object,
              primitiveEdgesApplied: true,
            }))
          }}
          resetTitle={t("inspector.edges.reset")}
          onReset={() => updateEdgeTreatment("none")}
        />
      </div>
      <div style={{ display: "flex", gap: 5 }}>
        {(
          [
            { value: "chamfer", label: t("inspector.edges.chamfer"), icon: "chamfer" },
            { value: "fillet", label: t("inspector.edges.fillet"), icon: "fillet" },
          ] as const
        ).map(({ value, label, icon }) => {
          const active = edgeTreatment === value
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              onClick={() => updateEdgeTreatment(active ? "none" : value)}
              style={{
                ...neutralChipBtn(active),
                height: 28,
                flex: 1,
                gap: 5,
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              <Icon name={icon} size={14} />
              <span>{label}</span>
              {value === "chamfer" && (
                <PrintFriendlyBadge title={t("inspector.text.printFriendly")} />
              )}
            </button>
          )
        })}
      </div>
      {edgeTreatment !== "none" && (
        <>
          <StepperNumberInput
            segmented
            decimals={2}
            className="addhole-num-input"
            type="number"
            aria-label={t("inspector.edges.size", { unit: lengthUnit })}
            min={minDisplay}
            max={maxDisplay}
            step={stepDisplay}
            stepBy={stepDisplay}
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
          <input
            type="range"
            aria-label={t("inspector.edges.size", { unit: lengthUnit })}
            min={minDisplay}
            max={Math.max(minDisplay, maxDisplay)}
            step={lengthUnit === "mm" ? 0.1 : 0.01}
            value={currentDisplay}
            onChange={(event) => {
              const parsed = Number(event.target.value)
              if (!Number.isFinite(parsed)) return
              setEdgeSizeInput(fmt(parsed))
              updateEdgeSize(parsed)
            }}
            style={{
              width: "100%",
              accentColor: accent,
              cursor: "pointer",
              margin: 0,
              ...rangePctStyle(
                currentDisplay,
                minDisplay,
                Math.max(minDisplay + 0.01, maxDisplay)
              ),
            }}
          />
        </>
      )}
    </div>
  )
}
