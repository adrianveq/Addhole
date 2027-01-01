import * as React from "react"
import { inp } from "../styles/uiStyles"
import { StepperNumberInput } from "./StepperNumberInput"
import { BottomBarPopover } from "./BottomBarPopover"
import { useT } from "../i18n/LanguageContext"

export interface OverhangOptionsPopoverProps {
  anchorRef: React.RefObject<HTMLElement | null>
  onClose: () => void
  glass: React.CSSProperties
  rSm: number
  accentBorder: string
  showOverhangs: boolean
  setShowOverhangs: React.Dispatch<React.SetStateAction<boolean>>
  overhangAngleDeg: number
  setOverhangAngleDeg: React.Dispatch<React.SetStateAction<number>>
}

const clampAngle = (value: number) => Math.max(15, Math.min(80, Math.round(value)))

export function OverhangOptionsPopover({
  anchorRef,
  onClose,
  glass,
  rSm,
  accentBorder,
  showOverhangs,
  setShowOverhangs,
  overhangAngleDeg,
  setOverhangAngleDeg,
}: OverhangOptionsPopoverProps) {
  const t = useT()
  const [angleText, setAngleText] = React.useState(() => String(overhangAngleDeg))
  const editingRef = React.useRef(false)

  React.useEffect(() => {
    if (!editingRef.current) {
      setAngleText(String(overhangAngleDeg))
    }
  }, [overhangAngleDeg])

  return (
    <BottomBarPopover
      anchorRef={anchorRef}
      onClose={onClose}
      glass={glass}
      rSm={rSm}
      ariaLabel={t("overhang.options")}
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
          title={t("overhang.hint")}
        >
          <input
            type="checkbox"
            checked={showOverhangs}
            onChange={(e) => setShowOverhangs(e.target.checked)}
            style={{
              margin: 0,
              accentColor: accentBorder,
              cursor: "pointer",
              flexShrink: 0,
            }}
          />
          <span style={{ fontSize: 12.5, fontWeight: 700, color: "#CBD5E1" }}>
            {t("overhang.show")}
          </span>
        </label>

        <div
          title={t("bottom.overhangAngleTitle")}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 5,
            minWidth: 0,
            opacity: showOverhangs ? 1 : 0.45,
          }}
        >
          <StepperNumberInput
            className="addhole-num-input"
            type="number"
            aria-label={t("bottom.overhangAngleTitle")}
            min={15}
            max={80}
            step={1}
            stepBy={1}
            disabled={!showOverhangs}
            value={angleText}
            onFocus={() => {
              editingRef.current = true
            }}
            onChange={(e) => {
              const raw = e.target.value
              setAngleText(raw)
              const parsed = Number(raw.replace(",", "."))
              if (Number.isFinite(parsed)) {
                setOverhangAngleDeg(clampAngle(parsed))
              }
            }}
            onBlur={(e) => {
              editingRef.current = false
              const parsed = Number(e.target.value.replace(",", "."))
              const next = Number.isFinite(parsed)
                ? clampAngle(parsed)
                : overhangAngleDeg
              setOverhangAngleDeg(next)
              setAngleText(String(next))
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur()
                onClose()
              }
            }}
            style={{ ...inp, minWidth: 0 }}
          />
          <span
            style={{
              color: "#94A3B8",
              fontSize: 12,
              whiteSpace: "nowrap",
              width: 22,
              flexShrink: 0,
            }}
          >
            °
          </span>
        </div>
      </div>
    </BottomBarPopover>
  )
}
