import * as React from "react"
import { LengthUnit } from "../types/editor"
import { fmt } from "../utils/format"
import { lengthFromDisplay, lengthToDisplay } from "../utils/dimUnits"
import { inp } from "../styles/uiStyles"
import { StepperNumberInput } from "./StepperNumberInput"
import { BottomBarPopover } from "./BottomBarPopover"
import { useT } from "../i18n/LanguageContext"

export interface SnapOptionsPopoverProps {
  anchorRef: React.RefObject<HTMLElement | null>
  onClose: () => void
  glass: React.CSSProperties
  rSm: number
  accentBorder: string
  snapEnabled: boolean
  setSnapEnabled: React.Dispatch<React.SetStateAction<boolean>>
  objectSnapEnabled: boolean
  setObjectSnapEnabled: React.Dispatch<React.SetStateAction<boolean>>
  snapStepMm: number
  setSnapStepMm: React.Dispatch<React.SetStateAction<number>>
  lengthUnit: LengthUnit
}

export function SnapOptionsPopover({
  anchorRef,
  onClose,
  glass,
  rSm,
  accentBorder,
  snapEnabled,
  setSnapEnabled,
  objectSnapEnabled,
  setObjectSnapEnabled,
  snapStepMm,
  setSnapStepMm,
  lengthUnit,
}: SnapOptionsPopoverProps) {
  const t = useT()
  const [stepText, setStepText] = React.useState(() =>
    fmt(lengthToDisplay(snapStepMm / 10, lengthUnit))
  )
  const editingRef = React.useRef(false)

  React.useEffect(() => {
    if (!editingRef.current) {
      setStepText(fmt(lengthToDisplay(snapStepMm / 10, lengthUnit)))
    }
  }, [snapStepMm, lengthUnit])

  const checkboxStyle: React.CSSProperties = {
    margin: 0,
    accentColor: accentBorder,
    cursor: "pointer",
    flexShrink: 0,
  }

  return (
    <BottomBarPopover
      anchorRef={anchorRef}
      onClose={onClose}
      glass={glass}
      rSm={rSm}
      ariaLabel={t("bottom.snapOptions")}
    >
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 104px",
          alignItems: "center",
          gap: 10,
        }}
      >
        <label
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            cursor: "pointer",
            userSelect: "none",
            minWidth: 0,
          }}
        >
          <input
            type="checkbox"
            checked={snapEnabled}
            onChange={(e) => setSnapEnabled(e.target.checked)}
            style={checkboxStyle}
          />
          <span style={{ fontSize: 12.5, fontWeight: 700, color: "#CBD5E1" }}>
            {t("snap.grid")}
          </span>
        </label>
        <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
          <StepperNumberInput
            decimals={2}
            className="addhole-num-input"
            type="number"
            min={0.01}
            step={lengthUnit === "mm" ? 0.5 : 0.1}
            stepBy={lengthUnit === "mm" ? 0.5 : 0.1}
            disabled={!snapEnabled}
            value={stepText}
            aria-label={t("inspector.snap.interval", { unit: lengthUnit })}
            onFocus={() => {
              editingRef.current = true
            }}
            onChange={(e) => {
              const raw = e.target.value
              setStepText(raw)
              const val = Number(raw.replace(",", "."))
              const mm = lengthFromDisplay(val, lengthUnit) * 10
              if (Number.isFinite(mm) && mm >= 0.01) {
                setSnapStepMm(Math.round(mm * 100) / 100)
              }
            }}
            onBlur={(e) => {
              editingRef.current = false
              const val = Number(e.target.value.replace(",", "."))
              const mm = lengthFromDisplay(val, lengthUnit) * 10
              const nextMm =
                Number.isFinite(mm) && mm >= 0.01
                  ? Math.max(0.01, Math.round(mm * 100) / 100)
                  : snapStepMm
              setSnapStepMm(nextMm)
              setStepText(fmt(lengthToDisplay(nextMm / 10, lengthUnit)))
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur()
                onClose()
              }
            }}
            style={{
              ...inp,
              minWidth: 0,
              opacity: snapEnabled ? 1 : 0.45,
            }}
          />
          <span
            style={{
              color: "#94A3B8",
              fontSize: 11.5,
              whiteSpace: "nowrap",
              width: 22,
              flexShrink: 0,
            }}
          >
            {lengthUnit}
          </span>
        </div>
      </div>

      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          width: "100%",
          cursor: "pointer",
          userSelect: "none",
        }}
        title={t("snap.objectsHint")}
      >
        <input
          type="checkbox"
          checked={objectSnapEnabled}
          onChange={(e) => setObjectSnapEnabled(e.target.checked)}
          style={checkboxStyle}
        />
        <span style={{ fontSize: 12.5, fontWeight: 700, color: "#CBD5E1" }}>
          {t("snap.objects")}
        </span>
      </label>
    </BottomBarPopover>
  )
}
