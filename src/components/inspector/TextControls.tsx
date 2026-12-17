import * as React from "react"
import { createPortal } from "react-dom"
import {
  LengthUnit,
  TEXT_FONT_OPTIONS,
  TextFontId,
} from "../../types/editor"
import {
  getCustomTextFonts,
  injectFontFaces,
  loadTextFont,
  registerCustomTextFont,
  resolveTextFontMetaWithCustom,
} from "../../three/textShape"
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
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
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

function PolishFlagBadge({
  title,
  fallbackTitle,
}: {
  title?: string
  fallbackTitle: string
}) {
  return (
    <span
      title={title ?? fallbackTitle}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 12,
        height: 8,
        borderRadius: 1.5,
        overflow: "hidden",
        flexShrink: 0,
        verticalAlign: "middle",
      }}
    >
      <svg width="12" height="8" viewBox="0 0 12 8" aria-hidden="true">
        <rect width="12" height="4" y="0" fill="#F8FAFC" />
        <rect width="12" height="4" y="4" fill="#E05A6D" />
      </svg>
    </span>
  )
}

function NozzleIconSvg() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path
        d="M2 2.2h6v2.2L5.8 6.8H4.2L2 4.4V2.2Z"
        fill="currentColor"
      />
      <path
        d="M5 7.8v0.6a0.9 0.9 0 0 1-0.9 0.9H2"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

function DesignedFor3DBadge({
  title,
  accentColor,
}: {
  title: string
  accentColor: string
}) {
  return (
    <span
      title={title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 11,
        height: 11,
        flexShrink: 0,
        color: accentColor,
      }}
    >
      <NozzleIconSvg />
    </span>
  )
}

function PrintFriendlyBadge({ title }: { title: string }) {
  return (
    <span
      title={title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 11,
        height: 11,
        flexShrink: 0,
        color: "#94A3B8",
      }}
    >
      <NozzleIconSvg />
    </span>
  )
}

function StencilBridgeBadge({ title }: { title: string }) {
  return (
    <span
      title={title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 12,
        height: 11,
        flexShrink: 0,
        color: "#94A3B8",
      }}
    >
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
        <rect x="1.8" y="1" width="2.4" height="8" fill="currentColor" />
        <path d="M5.4 1a2.7 2.7 0 0 1 0 5.4V1Z" fill="currentColor" />
      </svg>
    </span>
  )
}

function renderFontLabel(
  font: {
    familyLabel: string
    fontFamily: string
    variantCount: number
    isPolish?: boolean
    polishAuthor?: string
    designedFor3d?: boolean
    printFriendly?: boolean
    isStencil?: boolean
  },
  labels: {
    designedFor3d: string
    printFriendly: string
    polishTypeface: string
    stencilBadge: string
    accentColor: string
  }
) {
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        minWidth: 0,
      }}
    >
      <span
        style={{
          fontFamily: font.fontFamily,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {font.familyLabel}
      </span>
      {font.variantCount > 1 && (
        <span
          style={{
            fontFamily: "var(--adivi-font-sans)",
            fontWeight: 400,
            fontSize: 11.5,
            opacity: 0.65,
            flexShrink: 0,
          }}
        >
          {`(${font.variantCount})`}
        </span>
      )}
      {font.isPolish && (
        <PolishFlagBadge
          title={font.polishAuthor}
          fallbackTitle={labels.polishTypeface}
        />
      )}
      {font.designedFor3d ? (
        <DesignedFor3DBadge
          title={labels.designedFor3d}
          accentColor={labels.accentColor}
        />
      ) : (
        font.printFriendly && (
          <PrintFriendlyBadge title={labels.printFriendly} />
        )
      )}
      {font.isStencil && <StencilBridgeBadge title={labels.stencilBadge} />}
    </span>
  )
}

export function TextFontPicker({
  value,
  onChange,
  rSm,
  accentBorder = "#5EEAD4",
}: {
  value: TextFontId
  onChange: (id: TextFontId) => void
  rSm: number
  accentBorder?: string
}) {
  const t = useT()
  const [open, setOpen] = React.useState(false)
  const [importError, setImportError] = React.useState<string | null>(null)
  const [menuRect, setMenuRect] = React.useState<{
    top?: number
    bottom?: number
    left: number
    width: number
    maxHeight: number
  } | null>(null)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const menuRef = React.useRef<HTMLDivElement>(null)
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  React.useEffect(() => {
    injectFontFaces()
  }, [])
  const measureMenuRect = React.useCallback(() => {
    const rect = rootRef.current?.getBoundingClientRect()
    if (!rect) return null
    const spaceBelow = window.innerHeight - rect.bottom - 8
    const spaceAbove = rect.top - 8
    const openUp = spaceBelow < 200 && spaceAbove > spaceBelow
    return {
      top: openUp ? undefined : rect.bottom + 4,
      bottom: openUp ? window.innerHeight - rect.top + 4 : undefined,
      left: rect.left,
      width: rect.width,
      maxHeight: Math.min(
        380,
        Math.max(120, openUp ? spaceAbove : spaceBelow)
      ),
    }
  }, [])
  React.useEffect(() => {
    if (!open) return
    const updateRect = () => {
      const next = measureMenuRect()
      if (next) setMenuRect(next)
    }
    window.addEventListener("resize", updateRect)
    return () => window.removeEventListener("resize", updateRect)
  }, [open, measureMenuRect])
  React.useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      const target = event.target as Node
      if (
        !rootRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false)
      }
    }
    window.addEventListener("pointerdown", close)
    return () => window.removeEventListener("pointerdown", close)
  }, [open])
  const current = resolveTextFontMetaWithCustom(value)
  const allOptions = [...getCustomTextFonts(), ...TEXT_FONT_OPTIONS]
  const badgeLabels = {
    designedFor3d: t("inspector.text.designedFor3d"),
    printFriendly: t("inspector.text.printFriendly"),
    polishTypeface: t("inspector.text.polishTypeface"),
    stencilBadge: t("inspector.text.stencilBadge"),
    accentColor: accentBorder,
  }

  const handleImportFile = async (file: File) => {
    setImportError(null)
    const buffer = await file.arrayBuffer()
    const meta = await registerCustomTextFont(buffer, file.name)
    if (!meta) {
      setImportError(t("inspector.text.importFontError"))
      return
    }
    setOpen(false)
    onChange(meta.id)
  }

  return (
    <div
      ref={rootRef}
      className="adivi-text-font-picker"
      style={{ position: "relative", width: "100%" }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".ttf,.otf,.woff"
        style={{ display: "none" }}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ""
          if (file) void handleImportFile(file)
        }}
      />
      <button
        type="button"
        className="adivi-text-font-picker-trigger"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          if (open) {
            setOpen(false)
          } else {
            const next = measureMenuRect()
            if (next) setMenuRect(next)
            setOpen(true)
          }
        }}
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
        {renderFontLabel(current, badgeLabels)}
        <Icon name="chevron-down" size={12} />
      </button>
      {open &&
        menuRect &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            className="adivi-text-font-picker-menu"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: menuRect.top,
              bottom: menuRect.bottom,
              left: menuRect.left,
              width: menuRect.width,
              zIndex: 99999,
              padding: 4,
              borderRadius: rSm,
              border: "1px solid rgba(255,255,255,0.14)",
              backgroundColor: "#121923",
              boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
              display: "flex",
              flexDirection: "column",
              gap: 4,
              maxHeight: menuRect.maxHeight,
              overflowY: "auto",
            }}
          >
            {allOptions.map((font) => {
              const active = font.familyLabel === current.familyLabel && font.id.startsWith("custom:") === current.id.startsWith("custom:") && (font.id === current.id || !font.id.startsWith("custom:"))
              return (
                <button
                  key={font.id}
                  type="button"
                  className="adivi-text-font-picker-option"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    setOpen(false)
                    void loadTextFont(font.id).then((loaded) => {
                      if (loaded) onChange(font.id)
                    })
                  }}
                  style={{
                    height: 38,
                    flexShrink: 0,
                    borderRadius: Math.max(4, rSm - 1),
                    border: active
                      ? "1px solid rgba(94, 234, 212, 0.55)"
                      : "1px solid transparent",
                    background: active
                      ? "rgba(13,148,136,0.22)"
                      : "rgba(255,255,255,0.04)",
                    color: "#F8FAFC",
                    fontSize: 17,
                    fontWeight: active ? 700 : 600,
                    textAlign: "left",
                    padding: "0 10px",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                  }}
                >
                  {renderFontLabel(font, badgeLabels)}
                </button>
              )
            })}
            <button
              type="button"
              onClick={() => {
                setImportError(null)
                fileInputRef.current?.click()
              }}
              style={{
                height: 34,
                flexShrink: 0,
                borderRadius: Math.max(4, rSm - 1),
                border: "1px dashed rgba(255, 255, 255, 0.22)",
                background: "rgba(255, 255, 255, 0.04)",
                color: "rgba(248, 250, 252, 0.85)",
                fontSize: 12,
                textAlign: "left",
                padding: "0 8px",
                cursor: "pointer",
              }}
            >
              {t("inspector.text.importFont")}
            </button>
            {importError && (
              <div
                style={{
                  fontSize: 11,
                  color: "#FCA5A5",
                  padding: "2px 6px",
                }}
              >
                {importError}
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  )
}
