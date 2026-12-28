import * as React from "react"
import { DeformAxis, DeformCurve, DeformMode } from "../../types/editor"
import { inp, neutralChipBtn } from "../../styles/uiStyles"
import { StepperNumberInput } from "../StepperNumberInput"
import { axisInk, sectionHead, sectionTitle } from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface DeformAxisModeControlsProps {
  activeTab: "taper" | "twist" | "bend"
  activeAxis: DeformAxis
  activeMode: DeformMode
  activeTaperCurve: DeformCurve
  minInput: string
  maxInput: string
  onAxisChange: (axis: DeformAxis) => void
  onModeChange: (mode: DeformMode) => void
  onTaperCurveChange: (curve: DeformCurve) => void
  onRangeFocus: () => void
  onMinChange: (raw: string) => void
  onMinBlur: (raw: string) => void
  onMaxChange: (raw: string) => void
  onMaxBlur: (raw: string) => void
}

const subLabelStyle: React.CSSProperties = {
  ...sectionTitle,
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
}

export const DeformAxisModeControls = React.memo(function DeformAxisModeControls({
  activeTab,
  activeAxis,
  activeMode,
  activeTaperCurve,
  minInput,
  maxInput,
  onAxisChange,
  onModeChange,
  onTaperCurveChange,
  onRangeFocus,
  onMinChange,
  onMinBlur,
  onMaxChange,
  onMaxBlur,
}: DeformAxisModeControlsProps) {
  const t = useT()
  const modes: DeformMode[] =
    activeTab === "twist"
      ? ["top", "bottom", "middle"]
      : ["top", "bottom", "middle", "both"]

  return (
    <>
      <div style={{ display: "flex", gap: 5 }}>
        {(["x", "y", "z"] as DeformAxis[]).map((axis) => {
          const active = activeAxis === axis
          const color = axisInk(axis)
          return (
            <button
              key={axis}
              type="button"
              aria-pressed={active}
              onClick={() => onAxisChange(axis)}
              style={{
                ...neutralChipBtn(active),
                height: 28,
                flex: 1,
                fontSize: 12,
                fontWeight: 700,
                color,
              }}
            >
              {axis.toUpperCase()}
            </button>
          )
        })}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={sectionHead}>
          <span style={subLabelStyle}>{t("inspector.deform.mode")}</span>
        </div>
        <div style={{ display: "flex", gap: 5 }}>
          {modes.map((mode) => {
            const active = activeMode === mode
            const label =
              mode === "top"
                ? t("inspector.deform.modeTop")
                : mode === "bottom"
                  ? t("inspector.deform.modeBottom")
                  : mode === "middle"
                    ? t("inspector.deform.modeMiddle")
                    : t("inspector.deform.modeBoth")
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                aria-label={label}
                title={label}
                onClick={() => onModeChange(mode)}
                style={{
                  ...neutralChipBtn(active),
                  height: 28,
                  flex: 1,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "0 4px",
                }}
              >
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  style={{ flexShrink: 0 }}
                >
                  <rect x="6" y="4" width="12" height="16" rx="1.5" opacity="0.5" />
                  {mode === "bottom" ? (
                    <rect x="6" y="12" width="12" height="8" rx="1" fill="currentColor" stroke="none" />
                  ) : mode === "middle" ? (
                    <rect x="6" y="9" width="12" height="6" fill="currentColor" stroke="none" />
                  ) : mode === "top" ? (
                    <rect x="6" y="4" width="12" height="8" rx="1" fill="currentColor" stroke="none" />
                  ) : (
                    <>
                      <rect x="6" y="4" width="12" height="5" rx="1" fill="currentColor" stroke="none" />
                      <rect x="6" y="15" width="12" height="5" rx="1" fill="currentColor" stroke="none" />
                    </>
                  )}
                </svg>
              </button>
            )
          })}
        </div>
        {activeTab === "taper" && (
          <div style={{ display: "flex", gap: 5, marginTop: 2 }}>
            {(["linear", "smooth"] as DeformCurve[]).map((curve) => {
              const active = activeTaperCurve === curve
              const label =
                curve === "linear"
                  ? t("inspector.deform.curveLinear")
                  : t("inspector.deform.curveSmooth")
              return (
                <button
                  key={curve}
                  type="button"
                  aria-pressed={active}
                  aria-label={label}
                  title={label}
                  onClick={() => onTaperCurveChange(curve)}
                  style={{
                    ...neutralChipBtn(active),
                    height: 26,
                    flex: 1,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 5,
                    fontSize: 10.5,
                    fontWeight: 600,
                    padding: "0 6px",
                  }}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    style={{ flexShrink: 0 }}
                  >
                    {curve === "linear" ? (
                      <path d="M4 18L12 6l8 12" />
                    ) : (
                      <path d="M4 18c2-12 14-12 16 0" />
                    )}
                  </svg>
                  <span>{label}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={subLabelStyle}>{t("inspector.deform.zoneMin")}</span>
          <StepperNumberInput
            className="addhole-num-input"
            type="number"
            aria-label={t("inspector.deform.zoneMin")}
            step={5}
            stepBy={5}
            min={0}
            max={100}
            value={minInput}
            onFocus={onRangeFocus}
            onChange={(event) => onMinChange(event.currentTarget.value)}
            onBlur={(event) => onMinBlur(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                event.currentTarget.blur()
              }
            }}
            style={inp}
          />
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span style={subLabelStyle}>{t("inspector.deform.zoneMax")}</span>
          <StepperNumberInput
            className="addhole-num-input"
            type="number"
            aria-label={t("inspector.deform.zoneMax")}
            step={5}
            stepBy={5}
            min={0}
            max={100}
            value={maxInput}
            onFocus={onRangeFocus}
            onChange={(event) => onMaxChange(event.currentTarget.value)}
            onBlur={(event) => onMaxBlur(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                event.currentTarget.blur()
              }
            }}
            style={inp}
          />
        </div>
      </div>
    </>
  )
})
