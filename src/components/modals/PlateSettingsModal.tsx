import * as React from "react"
import { createPortal } from "react-dom"
import { LengthUnit, PlateAxisVisibility } from "../../types/editor"
import { fmt } from "../../utils/format"
import { trackPlatePreset } from "../../utils/analytics"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import {
  PRINTER_PRESETS,
  PrinterPreset,
  findMatchingPrinterPreset,
  formatPlateMm,
} from "../../constants/printerPresets"
import { useLanguage } from "../../i18n/LanguageContext"
import {
  ACCENT_GRADIENT,
  iconBtn,
  inp,
  lbl,
  MODAL_WIDTH_LG,
  MODAL_WIDTH_MD,
  modalBackdrop,
  neutralChipBtn,
  Z,
} from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import { useIsPhoneLandscape } from "../../hooks/useViewportLayout"

function PrinterPresetPicker({
  matchedPreset,
  isCustomMode,
  specialPlate,
  onSelect,
  onSelectSpecial,
  rSm,
  isPl,
}: {
  matchedPreset: PrinterPreset | undefined
  isCustomMode: boolean
  specialPlate: "default" | "large" | "xlarge" | null
  onSelect: (preset: PrinterPreset | null) => void
  onSelectSpecial: (kind: "default" | "large" | "xlarge") => void
  rSm: number
  isPl: boolean
}) {
  const [open, setOpen] = React.useState(false)
  const [menuRect, setMenuRect] = React.useState<{
    top?: number
    bottom?: number
    left: number
    width: number
    maxHeight: number
  } | null>(null)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const menuRef = React.useRef<HTMLDivElement>(null)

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
      maxHeight: Math.min(340, Math.max(80, openUp ? spaceAbove : spaceBelow)),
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

  const renderLabel = (preset: PrinterPreset | null) =>
    preset ? (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "space-between",
          width: "100%",
          gap: 8,
          minWidth: 0,
        }}
      >
        <span
          style={{
            fontWeight: 400,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {preset.label}
        </span>
        <strong
          style={{
            fontWeight: 700,
            fontSize: 11.5,
            color: "#CBD5E1",
            flexShrink: 0,
            whiteSpace: "nowrap",
          }}
        >
          {formatPlateMm(preset.widthCm, preset.depthCm)}
        </strong>
      </span>
    ) : (
      <span style={{ fontWeight: 400, color: "#CBD5E1" }}>
        {isPl ? "Własny rozmiar" : "Custom size"}
      </span>
    )

  const fdmPresets = PRINTER_PRESETS.filter((p) => p.type === "fdm")
  const resinPresets = PRINTER_PRESETS.filter((p) => p.type === "resin")

  const renderGroupHeading = (title: string) => (
    <div
      style={{
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: "0.06em",
        textTransform: "uppercase",
        color: "#64748B",
        padding: "6px 8px 2px",
      }}
    >
      {title}
    </div>
  )

  const renderPresetOption = (preset: PrinterPreset) => {
    const active = matchedPreset?.id === preset.id
    return (
      <button
        key={preset.id}
        type="button"
        className="addhole-text-font-picker-option"
        role="option"
        aria-selected={active}
        title={`${preset.models} (${formatPlateMm(preset.widthCm, preset.depthCm)})`}
        onClick={() => {
          setOpen(false)
          onSelect(preset)
        }}
        style={{
          height: 30,
          flexShrink: 0,
          borderRadius: Math.max(4, rSm - 1),
          border: active
            ? "1px solid rgba(94, 234, 212, 0.55)"
            : "1px solid transparent",
          background: active
            ? "rgba(13,148,136,0.22)"
            : "rgba(255,255,255,0.04)",
          color: "#F8FAFC",
          fontSize: 12.5,
          fontWeight: 400,
          textAlign: "left",
          padding: "0 10px",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
        }}
      >
        {renderLabel(preset)}
      </button>
    )
  }

  const specialLabel = (kind: "default" | "large" | "xlarge") => {
    if (kind === "large") return { name: isPl ? "Duży" : "Large", dim: "1×1 m" }
    if (kind === "xlarge")
      return { name: isPl ? "Bardzo duży" : "Extra Large", dim: "10×10 m" }
    return { name: isPl ? "Domyślny" : "Default", dim: "200×200 mm" }
  }

  const renderSpecialContent = (kind: "default" | "large" | "xlarge") => {
    const info = specialLabel(kind)
    return (
      <span
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "space-between",
          width: "100%",
          gap: 8,
        }}
      >
        <span style={{ fontWeight: 400 }}>{info.name}</span>
        <strong style={{ fontWeight: 700, fontSize: 11.5, color: "#CBD5E1" }}>
          {info.dim}
        </strong>
      </span>
    )
  }

  const renderSpecialOption = (kind: "default" | "large" | "xlarge") => {
    const active = specialPlate === kind
    return (
      <button
        key={kind}
        type="button"
        className="addhole-text-font-picker-option"
        role="option"
        aria-selected={active}
        onClick={() => {
          setOpen(false)
          onSelectSpecial(kind)
        }}
        style={{
          height: 30,
          flexShrink: 0,
          borderRadius: Math.max(4, rSm - 1),
          border: active
            ? "1px solid rgba(94, 234, 212, 0.55)"
            : "1px solid transparent",
          background: active
            ? "rgba(13,148,136,0.22)"
            : "rgba(255,255,255,0.04)",
          color: "#F8FAFC",
          fontSize: 12.5,
          fontWeight: 400,
          textAlign: "left",
          padding: "0 10px",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
        }}
      >
        {renderSpecialContent(kind)}
      </button>
    )
  }

  return (
    <div ref={rootRef} style={{ position: "relative", width: "100%" }}>
      <button
        type="button"
        className="addhole-text-font-picker-trigger"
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
          height: 34,
          textAlign: "left",
          padding: "0 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          cursor: "pointer",
          backgroundColor: "#121923",
          color: "#F8FAFC",
          fontSize: 12.5,
        }}
      >
        {specialPlate ? renderSpecialContent(specialPlate) : renderLabel(matchedPreset ?? null)}
        <Icon name="chevron-down" size={12} />
      </button>
      {open &&
        menuRect &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            className="addhole-text-font-picker-menu"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: menuRect.top,
              bottom: menuRect.bottom,
              left: menuRect.left,
              width: menuRect.width,
              zIndex: Z.popover,
              padding: 4,
              borderRadius: rSm,
              border: "1px solid rgba(255,255,255,0.14)",
              backgroundColor: "#121923",
              boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
              display: "flex",
              flexDirection: "column",
              gap: 3,
              maxHeight: menuRect.maxHeight,
              overflowY: "auto",
            }}
          >
            <button
              type="button"
              className="addhole-text-font-picker-option"
              role="option"
              aria-selected={isCustomMode && !matchedPreset && !specialPlate}
              onClick={() => {
                setOpen(false)
                onSelect(null)
              }}
              style={{
                height: 30,
                flexShrink: 0,
                borderRadius: Math.max(4, rSm - 1),
                border:
                  isCustomMode && !matchedPreset && !specialPlate
                    ? "1px solid rgba(94, 234, 212, 0.55)"
                    : "1px solid transparent",
                background:
                  isCustomMode && !matchedPreset && !specialPlate
                    ? "rgba(13,148,136,0.22)"
                    : "rgba(255,255,255,0.04)",
                color: "#F8FAFC",
                fontSize: 12.5,
                fontWeight: 400,
                textAlign: "left",
                padding: "0 10px",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
              }}
            >
              {renderLabel(null)}
            </button>
            {renderSpecialOption("default")}
            {renderSpecialOption("large")}
            {renderSpecialOption("xlarge")}
            {renderGroupHeading(isPl ? "Drukarki 3D - FDM" : "3D Printers - FDM")}
            {fdmPresets.map(renderPresetOption)}
            {renderGroupHeading(
              isPl ? "Drukarki 3D - Żywiczne (SLA)" : "3D Printers - Resin (SLA)"
            )}
            {resinPresets.map(renderPresetOption)}
          </div>,
          document.body
        )}
    </div>
  )
}

export function PlateSettingsModal({
  glass,
  radius,
  rSm,
  accent,
  onClose,
  plateSizeText,
  setPlateSizeText,
  plateDepthText,
  setPlateDepthText,
  plateStepText,
  setPlateStepText,
  platePrinterLabel,
  setPlatePrinterLabel,
  plateAxes,
  setPlateAxes,
  lengthUnit,
  setLengthUnit,
  snapEnabled,
  setSnapEnabled,
  objectSnapEnabled,
  setObjectSnapEnabled,
  snapStepMm,
  setSnapStepMm,
  showOverhangs,
  setShowOverhangs,
  overhangAngleDeg,
  setOverhangAngleDeg,
  applyPlateSettings,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  onClose: () => void
  plateSizeText: string
  setPlateSizeText: React.Dispatch<React.SetStateAction<string>>
  plateDepthText: string
  setPlateDepthText: React.Dispatch<React.SetStateAction<string>>
  plateStepText: string
  setPlateStepText: React.Dispatch<React.SetStateAction<string>>
  platePrinterLabel: string
  setPlatePrinterLabel: React.Dispatch<React.SetStateAction<string>>
  plateAxes: PlateAxisVisibility
  setPlateAxes: React.Dispatch<React.SetStateAction<PlateAxisVisibility>>
  lengthUnit: LengthUnit
  setLengthUnit: React.Dispatch<React.SetStateAction<LengthUnit>>
  snapEnabled: boolean
  setSnapEnabled: React.Dispatch<React.SetStateAction<boolean>>
  objectSnapEnabled: boolean
  setObjectSnapEnabled: React.Dispatch<React.SetStateAction<boolean>>
  snapStepMm: number
  setSnapStepMm: React.Dispatch<React.SetStateAction<number>>
  showOverhangs: boolean
  setShowOverhangs: React.Dispatch<React.SetStateAction<boolean>>
  overhangAngleDeg: number
  setOverhangAngleDeg: React.Dispatch<React.SetStateAction<number>>
  applyPlateSettings: () => void
}) {
  const { lang } = useLanguage()
  const isPl = lang === "pl"
  const isPhoneLandscape = useIsPhoneLandscape()

  const parsedW = parseFloat(plateSizeText) || 0
  const parsedD = parseFloat(plateDepthText) || 0
  const detectedSpecial: "default" | "large" | "xlarge" | null = platePrinterLabel
    ? null
    : Math.abs(parsedW - 20) < 0.05 && Math.abs(parsedD - 20) < 0.05
      ? "default"
      : Math.abs(parsedW - 100) < 0.05 && Math.abs(parsedD - 100) < 0.05
        ? "large"
        : Math.abs(parsedW - 1000) < 0.05 && Math.abs(parsedD - 1000) < 0.05
          ? "xlarge"
          : null
  const [isCustomMode, setIsCustomMode] = React.useState(
    () =>
      !detectedSpecial &&
      !findMatchingPrinterPreset(parsedW, parsedD, platePrinterLabel)
  )
  const specialPlate = isCustomMode ? null : detectedSpecial
  const matchedPreset = isCustomMode
    ? undefined
    : findMatchingPrinterPreset(parsedW, parsedD, platePrinterLabel)

  const [draftUnit, setDraftUnit] = React.useState<LengthUnit>(lengthUnit)
  const [draftSnapEnabled, setDraftSnapEnabled] = React.useState(snapEnabled)
  const [draftObjectSnapEnabled, setDraftObjectSnapEnabled] = React.useState(objectSnapEnabled)
  const [draftShowOverhangs, setDraftShowOverhangs] = React.useState(showOverhangs)
  const [draftOverhangAngleDeg, setDraftOverhangAngleDeg] = React.useState<number>(overhangAngleDeg)
  const [draftOverhangAngleText, setDraftOverhangAngleText] = React.useState<string>(
    String(overhangAngleDeg)
  )
  const [draftSnapText, setDraftSnapText] = React.useState(() =>
    fmt(lengthToDisplay(snapStepMm / 10, lengthUnit))
  )

  const handleDraftUnitChange = (nextUnit: LengthUnit) => {
    if (nextUnit === draftUnit) return
    const curVal = Number(draftSnapText.replace(",", "."))
    const curMm = Number.isFinite(curVal)
      ? lengthFromDisplay(curVal, draftUnit) * 10
      : snapStepMm
    setDraftUnit(nextUnit)
    setDraftSnapText(fmt(lengthToDisplay(curMm / 10, nextUnit)))
  }

  const handlePresetSelect = (preset: PrinterPreset | null) => {
    trackPlatePreset(preset ? preset.type : "custom")
    if (!preset) {
      setIsCustomMode(true)
      setPlatePrinterLabel("")
      return
    }
    setIsCustomMode(false)
    setPlateSizeText(String(preset.widthCm))
    setPlateDepthText(String(preset.depthCm))
    setPlateStepText(String(preset.majorStepCm))
    setPlatePrinterLabel(preset.plateLabel)
    const isLarge = Math.max(preset.widthCm, preset.depthCm) > 50
    setDraftUnit(isLarge ? "cm" : "mm")
    setDraftSnapText(isLarge ? "0.5" : "0.5")
  }

  const handleSelectSpecial = (kind: "default" | "large" | "xlarge") => {
    trackPlatePreset("special")
    setIsCustomMode(false)
    setPlatePrinterLabel("")
    if (kind === "large") {
      setPlateSizeText("100")
      setPlateDepthText("100")
      setPlateStepText("10")
      setDraftUnit("cm")
      setDraftSnapText("0.5")
    } else if (kind === "xlarge") {
      setPlateSizeText("1000")
      setPlateDepthText("1000")
      setPlateStepText("10")
      setDraftUnit("cm")
      setDraftSnapText("0.5")
    } else {
      setPlateSizeText("20")
      setPlateDepthText("20")
      setPlateStepText("5")
      setDraftUnit("mm")
      setDraftSnapText("0.5")
    }
  }

  const handleApply = () => {
    const w = Math.max(
      5,
      Math.min(1000, Math.round((parseFloat(plateSizeText) || 20) * 10) / 10)
    )
    const d = Math.max(
      5,
      Math.min(1000, Math.round((parseFloat(plateDepthText) || w) * 10) / 10)
    )
    const snapVal = Number(draftSnapText.replace(",", "."))
    const nextSnapMm =
      Number.isFinite(snapVal) && snapVal >= 0.01
        ? Math.max(0.01, Math.round(lengthFromDisplay(snapVal, draftUnit) * 10 * 100) / 100)
        : Math.max(w, d) > 50
          ? 5
          : 0.5
    const parsedAngle = Number(draftOverhangAngleText.replace(",", "."))
    const nextAngle = Number.isFinite(parsedAngle)
      ? Math.max(15, Math.min(80, Math.round(parsedAngle)))
      : Math.max(15, Math.min(80, Math.round(draftOverhangAngleDeg)))
    setLengthUnit(draftUnit)
    setSnapEnabled(draftSnapEnabled)
    setObjectSnapEnabled(draftObjectSnapEnabled)
    setShowOverhangs(draftShowOverhangs)
    setOverhangAngleDeg(nextAngle)
    setSnapStepMm(nextSnapMm)
    applyPlateSettings()
  }

  return (
    <div className="addhole-modal-backdrop" onClick={onClose} style={modalBackdrop}>
      <div
        className="addhole-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth: isPhoneLandscape ? MODAL_WIDTH_LG : MODAL_WIDTH_MD,
          borderRadius: radius,
          padding: isPhoneLandscape ? "12px 14px" : 18,
          display: "flex",
          flexDirection: "column",
          gap: isPhoneLandscape ? 8 : 12,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            flexShrink: 0,
          }}
        >
          <strong style={{ fontSize: 15 }}>
            {isPl ? "Ustawienia stołu roboczego" : "Build Plate Settings"}
          </strong>
          <button type="button" onClick={onClose} style={iconBtn("#94A3B8")}>
            <Icon name="x" size={15} />
          </button>
        </div>

        <div
          className="addhole-modal-body"
          style={
            isPhoneLandscape
              ? {
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 12,
                  alignItems: "start",
                  paddingRight: 2,
                }
              : {
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                  paddingRight: 2,
                }
          }
        >
          <div style={{ display: "flex", flexDirection: "column", gap: isPhoneLandscape ? 10 : 12, minWidth: 0 }}>
        <div style={lbl}>
          <PrinterPresetPicker
            matchedPreset={matchedPreset}
            isCustomMode={isCustomMode}
            specialPlate={specialPlate}
            onSelect={handlePresetSelect}
            onSelectSpecial={handleSelectSpecial}
            rSm={rSm}
            isPl={isPl}
          />
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr 1fr",
            gap: 8,
            alignItems: "end",
          }}
        >
          {(() => {
            const unitLabel = draftUnit
            const toDisp = (cmText: string) => {
              const n = parseFloat(cmText.replace(",", "."))
              if (!Number.isFinite(n)) return cmText
              return String(Math.round(lengthToDisplay(n, draftUnit) * 100) / 100)
            }
            const fromDisp = (dispText: string) => {
              const n = parseFloat(dispText.replace(",", "."))
              if (!Number.isFinite(n)) return dispText
              return String(Math.round(lengthFromDisplay(n, draftUnit) * 100) / 100)
            }
            const mult = draftUnit === "mm" ? 10 : 1
            const toggleUnit = () =>
              handleDraftUnitChange(draftUnit === "mm" ? "cm" : "mm")
            const unitToggleSpan = (
              <span
                role="button"
                tabIndex={0}
                title={isPl ? "Kliknij, aby przełączyć mm / cm" : "Click to toggle mm / cm"}
                onClick={(e) => {
                  e.preventDefault()
                  toggleUnit()
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    toggleUnit()
                  }
                }}
                style={{ cursor: "pointer" }}
              >
                ({unitLabel})
              </span>
            )
            return (
              <>
                <label style={lbl}>
                  <span>X {unitToggleSpan}</span>
                  <StepperNumberInput
                    decimals={2}
                    className="addhole-num-input"
                    type="number"
                    min={5 * mult}
                    max={1000 * mult}
                    step={0.5 * mult}
                    stepBy={1 * mult}
                    value={toDisp(plateSizeText)}
                    onChange={(e) => {
                      setPlateSizeText(fromDisp(e.target.value))
                      setIsCustomMode(true)
                      setPlatePrinterLabel("")
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleApply()
                    }}
                    style={inp}
                  />
                </label>
                <label style={lbl}>
                  <span>Y {unitToggleSpan}</span>
                  <StepperNumberInput
                    decimals={2}
                    className="addhole-num-input"
                    type="number"
                    min={5 * mult}
                    max={1000 * mult}
                    step={0.5 * mult}
                    stepBy={1 * mult}
                    value={toDisp(plateDepthText)}
                    onChange={(e) => {
                      setPlateDepthText(fromDisp(e.target.value))
                      setIsCustomMode(true)
                      setPlatePrinterLabel("")
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleApply()
                    }}
                    style={inp}
                  />
                </label>
                <label style={lbl}>
                  <span>
                    {isPl ? "Siatka " : "Grid "}
                    {unitToggleSpan}
                  </span>
                  <StepperNumberInput
                    decimals={2}
                    className="addhole-num-input"
                    type="number"
                    min={1 * mult}
                    max={100 * mult}
                    step={1 * mult}
                    stepBy={1 * mult}
                    value={toDisp(plateStepText)}
                    onChange={(e) => setPlateStepText(fromDisp(e.target.value))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleApply()
                    }}
                    style={inp}
                  />
                </label>
              </>
            )
          })()}
        </div>

        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: isPhoneLandscape ? 8 : 10,
            minWidth: 0,
            paddingTop: isPhoneLandscape ? 0 : 12,
            borderTop: isPhoneLandscape ? "none" : "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 120px",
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
                checked={draftSnapEnabled}
                onChange={(e) => setDraftSnapEnabled(e.target.checked)}
                style={{
                  margin: 0,
                  accentColor: "var(--addhole-accent-border, #5399A2)",
                  cursor: "pointer",
                }}
              />
              <span style={{ fontSize: 12.5, fontWeight: 700, color: "#CBD5E1" }}>
                {isPl ? "Przyciągaj do siatki" : "Grid snap"}
              </span>
            </label>
            <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0 }}>
              <StepperNumberInput
                decimals={2}
                className="addhole-num-input"
                type="number"
                min={0.01}
                step={draftUnit === "mm" ? 0.5 : 0.1}
                stepBy={draftUnit === "mm" ? 0.5 : 0.1}
                disabled={!draftSnapEnabled}
                value={draftSnapText}
                onChange={(e) => setDraftSnapText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleApply()
                }}
                style={{
                  ...inp,
                  minWidth: 0,
                  opacity: draftSnapEnabled ? 1 : 0.45,
                }}
              />
              <span
                role="button"
                tabIndex={0}
                title={isPl ? "Kliknij, aby przełączyć mm / cm" : "Click to toggle mm / cm"}
                onClick={() =>
                  handleDraftUnitChange(draftUnit === "mm" ? "cm" : "mm")
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault()
                    handleDraftUnitChange(draftUnit === "mm" ? "cm" : "mm")
                  }
                }}
                style={{
                  color: "#94A3B8",
                  fontSize: 11.5,
                  whiteSpace: "nowrap",
                  cursor: "pointer",
                  width: 24,
                  flexShrink: 0,
                  textAlign: "left",
                }}
              >
                {draftUnit}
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
            title={
              isPl
                ? "Przyciąga modele do ścianek, krawędzi, środków, punktów i stołu (niezależnie od siatki)"
                : "Snaps models to faces, edges, centers, points, and the build plate (independent of grid)"
            }
          >
            <input
              type="checkbox"
              checked={draftObjectSnapEnabled}
              onChange={(e) => setDraftObjectSnapEnabled(e.target.checked)}
              style={{
                margin: 0,
                accentColor: "var(--addhole-accent-border, #5399A2)",
                cursor: "pointer",
                flexShrink: 0,
              }}
            />
            <span style={{ fontSize: 12.5, fontWeight: 700, color: "#CBD5E1" }}>
              {isPl ? "Przyciągaj do obiektów" : "Object snap"}
            </span>
          </label>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 120px",
            alignItems: "center",
            gap: 10,
            paddingTop: 12,
            borderTop: "1px solid rgba(255,255,255,0.1)",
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
            title={
              isPl
                ? "Podświetla ściany zwrócone w dół (gradient do czerwonego przy 90°)"
                : "Highlights downward-facing surfaces (gradient to red at 90°)"
            }
          >
            <input
              type="checkbox"
              checked={draftShowOverhangs}
              onChange={(e) => setDraftShowOverhangs(e.target.checked)}
              style={{
                margin: 0,
                accentColor: "var(--addhole-accent-border, #5399A2)",
                cursor: "pointer",
                flexShrink: 0,
              }}
            />
            <span style={{ fontSize: 12.5, fontWeight: 700, color: "#CBD5E1" }}>
              {isPl ? "Pokaż nawisy" : "Show overhangs"}
            </span>
          </label>

          <div
            title={
              isPl
                ? "Kąt początkowy gradientu (°)"
                : "Gradient start angle (°)"
            }
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              minWidth: 0,
              opacity: draftShowOverhangs ? 1 : 0.45,
            }}
          >
            <StepperNumberInput
              className="addhole-num-input"
              type="number"
              aria-label={isPl ? "Kąt początkowy nawisów (°)" : "Overhang start angle (°)"}
              min={15}
              max={80}
              step={1}
              stepBy={1}
              disabled={!draftShowOverhangs}
              value={draftOverhangAngleText}
              onChange={(e) => {
                const raw = e.target.value
                setDraftOverhangAngleText(raw)
                const parsed = Number(raw.replace(",", "."))
                if (Number.isFinite(parsed)) {
                  setDraftOverhangAngleDeg(Math.max(15, Math.min(80, Math.round(parsed))))
                }
              }}
              onBlur={() => {
                const parsed = Number(draftOverhangAngleText.replace(",", "."))
                const clamped = Number.isFinite(parsed)
                  ? Math.max(15, Math.min(80, Math.round(parsed)))
                  : draftOverhangAngleDeg
                setDraftOverhangAngleDeg(clamped)
                setDraftOverhangAngleText(String(clamped))
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleApply()
              }}
              style={{ ...inp, minWidth: 0 }}
            />
            <span
              style={{
                color: "#94A3B8",
                fontSize: 12,
                whiteSpace: "nowrap",
                width: 24,
                flexShrink: 0,
                textAlign: "left",
              }}
            >
              °
            </span>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            paddingTop: 12,
            borderTop: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <span style={{ fontSize: 12.5, fontWeight: 700, color: "#CBD5E1" }}>
            {isPl ? "Widoczne osie" : "Visible axes"}
          </span>
          <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
            {(["x", "y", "z"] as const).map((axis) => (
              <label
                key={axis}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  color: "#CBD5E1",
                  fontSize: 12.5,
                  cursor: "pointer",
                  userSelect: "none",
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
                  style={{ accentColor: accent, margin: 0, cursor: "pointer" }}
                />
                {axis.toUpperCase()}
              </label>
            ))}
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 120px",
            alignItems: "center",
            gap: 10,
            paddingTop: 12,
            borderTop: "1px solid rgba(255,255,255,0.1)",
          }}
        >
          <span style={{ fontSize: 12.5, fontWeight: 700, color: "#CBD5E1" }}>
            {isPl ? "Jednostki" : "Units"}
          </span>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 5,
            }}
          >
            {(["mm", "cm"] as const).map((unit) => {
              const active = draftUnit === unit
              return (
                <button
                  key={unit}
                  type="button"
                  onClick={() => handleDraftUnitChange(unit)}
                  style={{
                    ...neutralChipBtn(active),
                    height: 28,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {unit}
                </button>
              )
            })}
          </div>
        </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexShrink: 0 }}>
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
            {isPl ? "Anuluj" : "Cancel"}
          </button>
          <button
            type="button"
            onClick={handleApply}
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
            {isPl ? "Zastosuj" : "Apply"}
          </button>
        </div>
      </div>
    </div>
  )
}
