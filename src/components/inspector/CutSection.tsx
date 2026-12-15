import * as React from "react"
import type { CutPlaneState, LengthUnit } from "../../types/editor"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { inp, lbl } from "../../styles/uiStyles"
import { StepperNumberInput } from "../StepperNumberInput"
import { Icon } from "../Icon"
import { useT } from "../../i18n/LanguageContext"
import {
  RESET_ORANGE,
  axisInk,
  miniChip,
  sectionHead,
  sectionTitle,
} from "./shared"

export interface CutSectionProps {
  rSm: number
  accent: string
  accentBorder: string
  lengthUnit: LengthUnit
  isSingleMeshSelected: boolean
  cutPlaneState: CutPlaneState
  setCutPlaneState: React.Dispatch<React.SetStateAction<CutPlaneState>>
  cutZRangeCm: { min: number; max: number }
  onResetCutPlane: () => void
  onApplyCut: () => void
  cutError: string | null
}

export function CutSection({
  rSm,
  accent,
  accentBorder,
  lengthUnit,
  isSingleMeshSelected,
  cutPlaneState,
  setCutPlaneState,
  cutZRangeCm,
  onResetCutPlane,
  onApplyCut,
  cutError,
}: CutSectionProps) {
  const t = useT()
  const spanZ = Math.max(1e-4, cutZRangeCm.max - cutZRangeCm.min)
  const zPct = Number(
    (((cutPlaneState.pos.z - cutZRangeCm.min) / spanZ) * 100).toFixed(1)
  )
  const isCutModified =
    Math.abs(zPct - 50) > 0.1 ||
    Math.abs(cutPlaneState.rot.x) > 0.05 ||
    Math.abs(cutPlaneState.rot.y) > 0.05

  const updatePosPct = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, pct))
    const cmVal = cutZRangeCm.min + (clamped / 100) * spanZ
    setCutPlaneState((prev) => ({
      ...prev,
      pos: { ...prev.pos, z: Number(cmVal.toFixed(3)) },
    }))
  }

  const updatePosUnit = (displayVal: number) => {
    const cmVal = Math.max(
      cutZRangeCm.min - 0.05,
      Math.min(cutZRangeCm.max + 0.05, lengthFromDisplay(displayVal, lengthUnit))
    )
    setCutPlaneState((prev) => ({
      ...prev,
      pos: { ...prev.pos, z: Number(cmVal.toFixed(3)) },
    }))
  }

  const updateRot = (axis: "x" | "y" | "z", deg: number) => {
    setCutPlaneState((prev) => ({
      ...prev,
      rot: { ...prev.rot, [axis]: Number(deg.toFixed(1)) },
    }))
  }

  if (!isSingleMeshSelected) {
    return (
      <div style={{ fontSize: 12, color: "#94A3B8", lineHeight: 1.4 }}>
        {t("inspector.cut.selectSingle")}
      </div>
    )
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={sectionHead}>
          <span style={sectionTitle}>{t("inspector.cut.position")}</span>
          <button
            type="button"
            disabled={!isCutModified}
            title={t("inspector.cut.reset")}
            aria-label={t("inspector.cut.reset")}
            onClick={onResetCutPlane}
            style={{
              ...miniChip(),
              color: RESET_ORANGE,
              opacity: isCutModified ? 1 : 0.35,
              cursor: isCutModified ? "pointer" : "default",
            }}
          >
            <Icon name="reset" size={10} />
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
          <label style={lbl}>
            <span>
              <span style={{ color: axisInk("z") }}>Z</span> ({lengthUnit})
            </span>
            <StepperNumberInput
              className="adivi-num-input"
              type="number"
              value={Number(
                lengthToDisplay(cutPlaneState.pos.z, lengthUnit).toFixed(2)
              )}
              stepBy={lengthUnit === "mm" ? 1 : 0.1}
              step={lengthUnit === "mm" ? 1 : 0.1}
              onChange={(e) => {
                const v = Number(e.target.value)
                if (Number.isFinite(v)) updatePosUnit(v)
              }}
              aria-label={`${t("inspector.cut.position")} Z (${lengthUnit})`}
              style={inp}
            />
          </label>
          <label style={lbl}>
            <span>
              <span style={{ color: axisInk("z") }}>Z</span> (%)
            </span>
            <StepperNumberInput
              className="adivi-num-input"
              type="number"
              value={zPct}
              stepBy={1}
              step={1}
              onChange={(e) => {
                const v = Number(e.target.value)
                if (Number.isFinite(v)) updatePosPct(v)
              }}
              aria-label={`${t("inspector.cut.position")} Z (%)`}
              style={inp}
            />
          </label>
        </div>
      </div>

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
          <span style={sectionTitle}>{t("inspector.cut.rotation")}</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
          {(["x", "y"] as const).map((axis) => (
            <label key={axis} style={lbl}>
              <span>
                <span style={{ color: axisInk(axis) }}>{axis.toUpperCase()}</span> (°)
              </span>
              <StepperNumberInput
                className="adivi-num-input"
                type="number"
                value={Number(cutPlaneState.rot[axis].toFixed(1))}
                stepBy={5}
                step={5}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (Number.isFinite(v)) updateRot(axis, v)
                }}
                aria-label={`${t("inspector.cut.rotation")} ${axis.toUpperCase()}`}
                style={inp}
              />
            </label>
          ))}
        </div>
      </div>

      {cutError && (
        <div style={{ fontSize: 11, color: "#F87171", lineHeight: 1.35 }}>
          {cutError}
        </div>
      )}

      <button
        type="button"
        onClick={onApplyCut}
        style={{
          height: inp.height,
          borderRadius: rSm,
          backgroundColor: accent,
          border: `1px solid ${accentBorder}`,
          color: "#FFFFFF",
          fontWeight: 700,
          fontSize: 12.5,
          cursor: "pointer",
          width: "100%",
        }}
      >
        {t("inspector.cut.apply")}
      </button>
    </div>
  )
}
