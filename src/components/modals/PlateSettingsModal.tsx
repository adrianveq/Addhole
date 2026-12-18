import * as React from "react"
import { PlateAxisVisibility } from "../../types/editor"
import { ACCENT_GRADIENT, iconBtn, inp, lbl, modalBackdrop } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"

export function PlateSettingsModal({
  glass,
  radius,
  rSm,
  accent,
  onClose,
  plateSizeText,
  setPlateSizeText,
  plateStepText,
  setPlateStepText,
  plateAxes,
  setPlateAxes,
  applyPlateSettings,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  onClose: () => void
  plateSizeText: string
  setPlateSizeText: React.Dispatch<React.SetStateAction<string>>
  plateStepText: string
  setPlateStepText: React.Dispatch<React.SetStateAction<string>>
  plateAxes: PlateAxisVisibility
  setPlateAxes: React.Dispatch<React.SetStateAction<PlateAxisVisibility>>
  applyPlateSettings: () => void
}) {
  return (
    <div onClick={onClose} style={modalBackdrop}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth: 320,
          borderRadius: radius,
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
          }}
        >
          <strong style={{ fontSize: 15 }}>Build Plate Settings</strong>
          <button type="button" onClick={onClose} style={iconBtn("#94A3B8")}>
            <Icon name="x" size={15} />
          </button>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 8,
          }}
        >
          <label style={lbl}>
            <span>Plate Size (cm)</span>
            <StepperNumberInput
              className="adivi-num-input"
              type="number"
              min={5}
              max={100}
              step={1}
              stepBy={1}
              value={plateSizeText}
              onChange={(e) => setPlateSizeText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyPlateSettings()
              }}
              style={inp}
            />
          </label>
          <label style={lbl}>
            <span>Major Grid (cm)</span>
            <StepperNumberInput
              className="adivi-num-input"
              type="number"
              min={1}
              max={25}
              step={1}
              stepBy={1}
              value={plateStepText}
              onChange={(e) => setPlateStepText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") applyPlateSettings()
              }}
              style={inp}
            />
          </label>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          {(["x", "y", "z"] as const).map((axis) => (
            <label
              key={axis}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                color: "#CBD5E1",
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={plateAxes[axis]}
                onChange={(event) =>
                  setPlateAxes((current) => ({
                    ...current,
                    [axis]: event.target.checked,
                  }))
                }
                style={{ accentColor: accent }}
              />
              {axis.toUpperCase()} Axis
            </label>
          ))}
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              height: 32,
              padding: "0 12px",
              borderRadius: rSm,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "transparent",
              color: "#CBD5E1",
              fontSize: 12.5,
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={applyPlateSettings}
            style={{
              height: 32,
              padding: "0 14px",
              borderRadius: rSm,
              border: "none",
              backgroundColor: accent,
              backgroundImage: ACCENT_GRADIENT,
              color: "#FFF",
              fontSize: 12.5,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  )
}
