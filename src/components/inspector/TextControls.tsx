import * as React from "react"
import { LengthUnit, TEXT_FONT_OPTIONS, TextFontId } from "../../types/editor"
import { loadTextFont, injectFontFaces } from "../../three/textShape"
import { fmt } from "../../utils/format"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { inp } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { useT } from "../../i18n/LanguageContext"

export const textFieldTitle: React.CSSProperties = {
  fontSize: 12.5,
  fontWeight: 700,
  color: "#94A3B8",
  lineHeight: "16px",
  textAlign: "left",
  alignSelf: "stretch",
}

const textStepBtn: React.CSSProperties = {
  width: 32,
  height: 28,
  borderRadius: 5,
  border: "1px solid rgba(255,255,255,0.16)",
  backgroundColor: "rgba(255,255,255,0.07)",
  color: "#F8FAFC",
  padding: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
  cursor: "pointer",
  fontSize: 16,
  fontWeight: 400,
  boxSizing: "border-box",
}

export function TextMmField({
  label,
  valueMm,
  lengthUnit,
  minMm,
  maxMm,
  stepMm,
  onChangeMm,
  onBlurField,
}: {
  label: string
  valueMm: number
  lengthUnit: LengthUnit
  minMm: number
  maxMm?: number
  stepMm: number
  onChangeMm: (nextMm: number) => void
  onBlurField?: () => void
}) {
  const t = useT()
  const display = fmt(lengthToDisplay(valueMm / 10, lengthUnit))
  const clamp = (mm: number) => {
    let next = Math.max(minMm, mm)
    if (maxMm !== undefined) next = Math.min(maxMm, next)
    return next
  }
  const bump = (direction: -1 | 1) => {
    onChangeMm(clamp(valueMm + direction * stepMm))
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={textFieldTitle}>{label}</span>
      <div style={{ display: "flex", alignItems: "center", width: "100%" }}>
        <button
          type="button"
          title={t("inspector.text.decrease", { label })}
          aria-label={t("inspector.text.decrease", { label })}
          onClick={() => bump(-1)}
          style={textStepBtn}
        >
          −
        </button>
        <input
          className="adivi-num-input"
          type="number"
          aria-label={label}
          min={lengthToDisplay(minMm / 10, lengthUnit)}
          step={lengthToDisplay(stepMm / 10, lengthUnit)}
          value={display}
          onChange={(event) => {
            const parsed = Number(event.target.value.replace(",", "."))
            if (!Number.isFinite(parsed)) return
            const mm = lengthFromDisplay(parsed, lengthUnit) * 10
            if (mm >= minMm) onChangeMm(clamp(mm))
          }}
          onBlur={onBlurField}
          style={{
            ...inp,
            flex: 1,
            minWidth: 0,
            textAlign: "center",
            margin: "0 4px",
          }}
        />
        <button
          type="button"
          title={t("inspector.text.increase", { label })}
          aria-label={t("inspector.text.increase", { label })}
          onClick={() => bump(1)}
          style={textStepBtn}
        >
          +
        </button>
      </div>
    </div>
  )
}

export function TextFontPicker({
  value,
  onChange,
  rSm,
}: {
  value: TextFontId
  onChange: (id: TextFontId) => void
  rSm: number
}) {
  const [open, setOpen] = React.useState(false)
  const rootRef = React.useRef<HTMLDivElement>(null)
  React.useEffect(() => {
    injectFontFaces()
  }, [])
  React.useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    window.addEventListener("mousedown", close)
    return () => window.removeEventListener("mousedown", close)
  }, [open])
  const current = TEXT_FONT_OPTIONS.find((font) => font.id === value)

  return (
    <div
      ref={rootRef}
      className="adivi-text-font-picker"
      style={{ position: "relative", width: "100%" }}
    >
      <button
        type="button"
        className="adivi-text-font-picker-trigger"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => setOpen((v) => !v)}
        style={{
          ...inp,
          width: "100%",
          textAlign: "left",
          padding: "0 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          cursor: "pointer",
          backgroundColor: "#121923",
          color: "#F8FAFC",
        }}
      >
        <span style={{ fontFamily: current?.fontFamily }}>
          {current?.label ?? "Font"}
        </span>
        <Icon name="chevron-down" size={12} />
      </button>
      {open && (
        <div
          role="listbox"
          className="adivi-text-font-picker-menu"
          style={{
            position: "absolute",
            top: "calc(100% + 4px)",
            left: 0,
            right: 0,
            zIndex: 40,
            padding: 4,
            borderRadius: rSm,
            border: "1px solid rgba(255,255,255,0.14)",
            backgroundColor: "#121923",
            boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
            display: "flex",
            flexDirection: "column",
            gap: 2,
            maxHeight: 220,
            overflowY: "auto",
          }}
        >
          {TEXT_FONT_OPTIONS.map((font) => {
            const active = font.id === value
            return (
              <button
                key={font.id}
                type="button"
                className="adivi-text-font-picker-option"
                role="option"
                aria-selected={active}
                onClick={() => {
                  setOpen(false)
                  void loadTextFont(font.id).then(() => onChange(font.id))
                }}
                style={{
                  height: 30,
                  borderRadius: Math.max(4, rSm - 1),
                  border: active
                    ? "1px solid rgba(94, 234, 212, 0.55)"
                    : "1px solid transparent",
                  background: active
                    ? "rgba(13,148,136,0.22)"
                    : "rgba(255,255,255,0.04)",
                  color: "#F8FAFC",
                  fontFamily: font.fontFamily,
                  fontSize: 13.5,
                  fontWeight: active ? 700 : 600,
                  textAlign: "left",
                  padding: "0 8px",
                  cursor: "pointer",
                }}
              >
                {font.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
