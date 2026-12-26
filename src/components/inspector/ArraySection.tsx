import * as React from "react"
import {
  type ArrayAxis,
  type ArrayParams,
  type ArraySpacingMode,
  type LengthUnit,
  type Vec3,
} from "../../types/editor"
import { MAX_ARRAY_COPIES } from "../../three/arrayOps"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { snapToStep } from "../../utils/transformSnap"
import {
  ACCENT_GRADIENT,
  inp,
  lbl,
  neutralChipBtn,
  rangePctStyle,
} from "../../styles/uiStyles"
import { StepperNumberInput } from "../StepperNumberInput"
import { Icon } from "../Icon"
import { useT } from "../../i18n/LanguageContext"
import { RESET_ORANGE, axisInk, miniChip, sectionHead, sectionTitle } from "./shared"

export interface ArraySectionProps {
  arrayParams: ArrayParams
  setArrayParams: React.Dispatch<React.SetStateAction<ArrayParams>>
  onApplyArray: () => void
  onResetArray: () => void
  lengthUnit: LengthUnit
  setLengthUnit?: React.Dispatch<React.SetStateAction<LengthUnit>>
  snapEnabled: boolean
  snapStepMm: number
  rSm: number
  accent: string
  accentBorder: string
  canGroup: boolean
  copyCountInfo: { copies: number; total: number; capped: boolean }
  effectiveRadiusMm?: number
  selectionSizeMm?: Vec3
}

const subLabelStyle: React.CSSProperties = {
  fontSize: 11.5,
  fontWeight: 600,
  color: "#94A3B8",
}

const inlineCheckboxLabelStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  fontSize: 12,
  fontWeight: 600,
  color: "#CBD5E1",
  cursor: "pointer",
  userSelect: "none",
}

export function ArraySection({
  arrayParams,
  setArrayParams,
  onApplyArray,
  onResetArray,
  lengthUnit,
  setLengthUnit,
  snapEnabled,
  snapStepMm,
  rSm,
  accent,
  accentBorder,
  copyCountInfo,
  effectiveRadiusMm,
  selectionSizeMm,
}: ArraySectionProps) {
  const t = useT()
  const isActive = arrayParams.mode !== "off"
  const distStepMm = snapEnabled && snapStepMm > 0 ? snapStepMm : 1
  const stepDist = lengthToDisplay(distStepMm / 10, lengthUnit)
  const radiusSliderStepMm = snapEnabled && snapStepMm > 0 ? Math.max(0.1, snapStepMm) : 0.1
  const angleSliderStepDeg = snapEnabled ? 5 : 1

  const isGridSpanMode = arrayParams.spacingMode === "total"

  const toggleLengthUnit = React.useCallback(() => {
    setLengthUnit?.((prev) => (prev === "mm" ? "cm" : "mm"))
  }, [setLengthUnit])

  const unitBtnStyle: React.CSSProperties = {
    border: "none",
    background: "transparent",
    color: "#94A3B8",
    padding: 0,
    font: "inherit",
    fontWeight: 400,
    cursor: setLengthUnit ? "pointer" : "default",
  }

  const patch = React.useCallback(
    (partial: Partial<ArrayParams>) => {
      setArrayParams((prev) => ({ ...prev, ...partial }))
    },
    [setArrayParams]
  )

  const switchLinearSpacingMode = React.useCallback(
    (nextMode: "total" | "step") => {
      setArrayParams((prev) => {
        if (prev.linearSpacingMode === nextMode) return prev
        const segments = Math.max(1, Math.round(prev.linearCount) - 1)
        const factor = nextMode === "step" ? 1 / segments : segments
        return {
          ...prev,
          linearSpacingMode: nextMode,
          linearOffsetMm: {
            x: Number((prev.linearOffsetMm.x * factor).toFixed(2)),
            y: Number((prev.linearOffsetMm.y * factor).toFixed(2)),
            z: Number((prev.linearOffsetMm.z * factor).toFixed(2)),
          },
        }
      })
    },
    [setArrayParams]
  )

  const switchGridSpacingMode = React.useCallback(
    (nextMode: ArraySpacingMode) => {
      setArrayParams((prev) => {
        if (prev.spacingMode === nextMode) return prev
        const nextOffset: Vec3 = { ...prev.offsetMm }
        const axes: ArrayAxis[] = ["x", "y", "z"]
        for (const ax of axes) {
          const cnt = ax === "x" ? prev.countX : ax === "y" ? prev.countY : prev.countZ
          const sz = selectionSizeMm?.[ax] ?? 20
          const off = prev.offsetMm[ax]
          if (prev.spacingMode === "gap" && nextMode === "total") {
            const step = off < 0 ? -(sz + Math.abs(off)) : sz + off
            nextOffset[ax] =
              cnt > 1 ? Number(((cnt - 1) * step).toFixed(2)) : Number((sz * 2).toFixed(2))
          } else if (prev.spacingMode === "total" && nextMode === "gap") {
            const step = cnt > 1 ? off / (cnt - 1) : sz + 5
            nextOffset[ax] =
              step >= 0
                ? Math.max(0, Number((step - sz).toFixed(2)))
                : -Math.max(0.1, Number((Math.abs(step) - sz).toFixed(2)))
          }
        }
        return { ...prev, spacingMode: nextMode, offsetMm: nextOffset }
      })
    },
    [selectionSizeMm, setArrayParams]
  )

  const patchLinearOffset = React.useCallback(
    (ax: ArrayAxis, rawDisplay: number) => {
      if (!Number.isFinite(rawDisplay)) return
      const cmVal = lengthFromDisplay(rawDisplay, lengthUnit)
      const mmVal = Number((cmVal * 10).toFixed(2))
      setArrayParams((prev) => ({
        ...prev,
        linearOffsetMm: { ...prev.linearOffsetMm, [ax]: mmVal },
      }))
    },
    [lengthUnit, setArrayParams]
  )

  const patchGridOffset = React.useCallback(
    (ax: ArrayAxis, rawDisplay: number) => {
      if (!Number.isFinite(rawDisplay)) return
      const cmVal = lengthFromDisplay(rawDisplay, lengthUnit)
      const mmVal = Number((cmVal * 10).toFixed(2))
      setArrayParams((prev) => ({
        ...prev,
        offsetMm: { ...prev.offsetMm, [ax]: mmVal },
      }))
    },
    [lengthUnit, setArrayParams]
  )

  const setCountAxis = (ax: ArrayAxis, raw: number) => {
    if (!Number.isFinite(raw)) return
    const max = ax === "z" ? 20 : 50
    const next = Math.max(1, Math.min(max, Math.round(raw)))
    if (ax === "x") patch({ countX: next })
    else if (ax === "y") patch({ countY: next })
    else patch({ countZ: next })
  }

  const countForAxis = (ax: ArrayAxis) =>
    ax === "x"
      ? arrayParams.countX
      : ax === "y"
        ? arrayParams.countY
        : arrayParams.countZ

  const fmtLen = (mm: number) => Number(lengthToDisplay(mm / 10, lengthUnit).toFixed(2))

  const liveRadiusMm =
    arrayParams.radialPivot === "plateCenter" && effectiveRadiusMm !== undefined
      ? effectiveRadiusMm
      : arrayParams.radialRadiusMm
  const radiusSliderMaxMm = Math.max(
    100,
    Math.ceil((Math.max(0, liveRadiusMm) * 1.5) / 10) * 10
  )

  const absAngleDeg = Math.min(360, Math.max(15, Math.abs(arrayParams.radialAngleDeg)))
  const canApply = copyCountInfo.copies > 0

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        paddingTop: 10,
        borderTop: "1px solid rgba(255,255,255,0.12)",
      }}
    >
      <div style={sectionHead}>
        <span style={sectionTitle}>
          {t("inspector.array.title")}
          {isActive && (
            <span style={{ color: "#94A3B8", fontWeight: 500 }}>
              {" · "}
              {arrayParams.mode === "linear"
                ? t("inspector.array.linear")
                : arrayParams.mode === "grid"
                  ? t("inspector.array.grid")
                  : t("inspector.array.radial")}
            </span>
          )}
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 4 }}>
        {(["off", "linear", "grid", "radial"] as const).map((mode) => {
          const active = arrayParams.mode === mode
          const label =
            mode === "off"
              ? t("inspector.edges.none")
              : mode === "linear"
                ? t("inspector.array.linear")
                : mode === "grid"
                  ? t("inspector.array.grid")
                  : t("inspector.array.radial")
          const icon =
            mode === "off"
              ? "ban"
              : mode === "linear"
                ? "arrayLinear"
                : mode === "grid"
                  ? "arrayGrid"
                  : "arrayRadial"
          return (
            <button
              key={mode}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={active}
              onClick={() => patch({ mode })}
              style={{
                ...neutralChipBtn(active),
                height: 30,
                padding: 0,
              }}
            >
              <Icon name={icon} size={18} />
            </button>
          )
        })}
      </div>

      {arrayParams.mode === "linear" && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={subLabelStyle}>{t("inspector.array.count")}</span>
            <StepperNumberInput
              segmented
              style={{ ...inp, flex: 1, minWidth: 0 }}
              min={2}
              max={64}
              step={1}
              stepBy={1}
              value={arrayParams.linearCount}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10)
                if (Number.isFinite(v)) {
                  patch({ linearCount: Math.max(2, Math.min(64, v)) })
                }
              }}
            />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
            {(["x", "y", "z"] as const).map((ax) => (
              <label key={ax} style={lbl}>
                <span style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <span style={{ color: axisInk(ax) }}>{ax.toUpperCase()}</span>
                  <button
                    type="button"
                    title={t("inspector.scale.cycleUnit")}
                    aria-label={`${ax.toUpperCase()} (${lengthUnit})`}
                    onClick={(e) => {
                      e.preventDefault()
                      toggleLengthUnit()
                    }}
                    style={{ ...unitBtnStyle, marginLeft: 2 }}
                  >
                    ({lengthUnit})
                  </button>
                </span>
                <StepperNumberInput
                  decimals={2}
                  style={inp}
                  step={stepDist}
                  stepBy={stepDist}
                  value={fmtLen(arrayParams.linearOffsetMm[ax])}
                  onChange={(e) => patchLinearOffset(ax, parseFloat(e.target.value))}
                />
              </label>
            ))}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
            {(["total", "step"] as const).map((sm) => {
              const active = arrayParams.linearSpacingMode === sm
              return (
                <button
                  key={sm}
                  type="button"
                  aria-pressed={active}
                  onClick={() => switchLinearSpacingMode(sm)}
                  style={{
                    ...neutralChipBtn(active),
                    height: 26,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {sm === "total" ? t("inspector.array.span") : t("inspector.array.step")}
                </button>
              )
            })}
          </div>
        </>
      )}

      {arrayParams.mode === "grid" && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={subLabelStyle}>{t("inspector.array.count")}</span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
              {(["x", "y", "z"] as const).map((ax) => (
                <label key={ax} style={lbl}>
                  <span style={{ color: axisInk(ax) }}>{ax.toUpperCase()}</span>
                  <StepperNumberInput
                    style={inp}
                    min={1}
                    max={ax === "z" ? 20 : 50}
                    step={1}
                    stepBy={1}
                    value={countForAxis(ax)}
                    onChange={(e) => setCountAxis(ax, parseInt(e.target.value, 10))}
                  />
                </label>
              ))}
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
            {(["x", "y", "z"] as const).map((ax) => {
              const disabled = countForAxis(ax) <= 1
              return (
                <label
                  key={ax}
                  style={{ ...lbl, opacity: disabled ? 0.45 : 1 }}
                >
                  <span style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ color: axisInk(ax) }}>{ax.toUpperCase()}</span>
                    <button
                      type="button"
                      title={t("inspector.scale.cycleUnit")}
                      aria-label={`${ax.toUpperCase()} (${lengthUnit})`}
                      onClick={(e) => {
                        e.preventDefault()
                        toggleLengthUnit()
                      }}
                      style={{ ...unitBtnStyle, marginLeft: 2 }}
                    >
                      ({lengthUnit})
                    </button>
                  </span>
                  <StepperNumberInput
                    decimals={2}
                    style={inp}
                    disabled={disabled}
                    step={stepDist}
                    stepBy={stepDist}
                    value={fmtLen(arrayParams.offsetMm[ax])}
                    onChange={(e) => patchGridOffset(ax, parseFloat(e.target.value))}
                  />
                </label>
              )
            })}
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
            {(["gap", "total"] as const).map((sm) => {
              const active = (isGridSpanMode ? "total" : "gap") === sm
              return (
                <button
                  key={sm}
                  type="button"
                  aria-pressed={active}
                  onClick={() => switchGridSpacingMode(sm)}
                  style={{
                    ...neutralChipBtn(active),
                    height: 26,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {sm === "gap" ? t("inspector.array.gap") : t("inspector.array.span")}
                </button>
              )
            })}
          </div>

          {arrayParams.countX > 1 && arrayParams.countY > 1 && (
            <label style={inlineCheckboxLabelStyle}>
              <input
                type="checkbox"
                checked={arrayParams.stagger}
                onChange={(e) => patch({ stagger: e.target.checked })}
                style={{ accentColor: accentBorder, cursor: "pointer", margin: 0 }}
              />
              <span>{t("inspector.array.staggerShort")}</span>
            </label>
          )}
        </>
      )}

      {arrayParams.mode === "radial" && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={subLabelStyle}>{t("inspector.array.axis")}</span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 4 }}>
              {(["x", "y", "z"] as const).map((ax) => {
                const active = arrayParams.radialAxis === ax
                return (
                  <button
                    key={ax}
                    type="button"
                    aria-pressed={active}
                    onClick={() => patch({ radialAxis: ax })}
                    style={{
                      ...neutralChipBtn(active),
                      height: 26,
                      fontSize: 12,
                      fontWeight: 700,
                      color: axisInk(ax),
                    }}
                  >
                    {ax.toUpperCase()}
                  </button>
                )
              })}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span style={subLabelStyle}>{t("inspector.array.count")}</span>
            <StepperNumberInput
              segmented
              style={{ ...inp, flex: 1, minWidth: 0 }}
              min={2}
              max={64}
              step={1}
              stepBy={1}
              value={arrayParams.radialCount}
              onChange={(e) => {
                const v = parseInt(e.target.value, 10)
                if (Number.isFinite(v)) {
                  patch({ radialCount: Math.max(2, Math.min(64, v)) })
                }
              }}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <span style={subLabelStyle}>
              {t("inspector.array.radius")}{" "}
              <button
                type="button"
                title={t("inspector.scale.cycleUnit")}
                aria-label={`${t("inspector.array.radius")} (${lengthUnit})`}
                onClick={toggleLengthUnit}
                style={unitBtnStyle}
              >
                ({lengthUnit})
              </button>
            </span>
            <StepperNumberInput
              segmented
              decimals={2}
              style={{ ...inp, flex: 1, minWidth: 0 }}
              min={0}
              max={fmtLen(1000)}
              step={stepDist}
              stepBy={stepDist}
              value={fmtLen(liveRadiusMm)}
              onChange={(e) => {
                const v = parseFloat(e.target.value)
                if (Number.isFinite(v)) {
                  const mm = Math.max(
                    0,
                    Math.min(1000, lengthFromDisplay(v, lengthUnit) * 10)
                  )
                  patch({
                    radialPivot: "radius",
                    radialRadiusMm: Number(mm.toFixed(2)),
                  })
                }
              }}
            />
            <input
              type="range"
              aria-label={t("inspector.array.radius")}
              min={0}
              max={radiusSliderMaxMm}
              step={radiusSliderStepMm}
              value={Math.min(radiusSliderMaxMm, Math.max(0, liveRadiusMm))}
              onChange={(e) => {
                const rawMm = parseFloat(e.target.value)
                if (Number.isFinite(rawMm)) {
                  const snappedMm =
                    snapEnabled && snapStepMm > 0
                      ? snapToStep(rawMm, snapStepMm)
                      : rawMm
                  const mm = Math.max(0, Math.min(1000, snappedMm))
                  patch({
                    radialPivot: "radius",
                    radialRadiusMm: Number(mm.toFixed(2)),
                  })
                }
              }}
              style={{
                width: "100%",
                accentColor: accent,
                cursor: "pointer",
                margin: 0,
                ...rangePctStyle(
                  Math.min(radiusSliderMaxMm, Math.max(0, liveRadiusMm)),
                  0,
                  radiusSliderMaxMm
                ),
              }}
            />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <div style={sectionHead}>
              <span style={subLabelStyle}>{t("inspector.array.angle")}</span>
              <button
                type="button"
                disabled={arrayParams.radialAngleDeg === 360}
                title={t("inspector.array.reset")}
                aria-label={t("inspector.array.reset")}
                onClick={() => patch({ radialAngleDeg: 360 })}
                style={{
                  ...miniChip(false),
                  color: RESET_ORANGE,
                  opacity: arrayParams.radialAngleDeg === 360 ? 0.35 : 1,
                  cursor: arrayParams.radialAngleDeg === 360 ? "default" : "pointer",
                }}
              >
                <Icon name="reset" size={10} />
              </button>
            </div>
            <StepperNumberInput
              segmented
              style={{ ...inp, flex: 1, minWidth: 0 }}
              min={-360}
              max={360}
              step={5}
              stepBy={15}
              value={arrayParams.radialAngleDeg}
              onChange={(e) => {
                const v = parseFloat(e.target.value)
                if (Number.isFinite(v)) {
                  patch({ radialAngleDeg: Math.max(-360, Math.min(360, v)) })
                }
              }}
            />
            <input
              type="range"
              aria-label={t("inspector.array.angle")}
              min={15}
              max={360}
              step={angleSliderStepDeg}
              value={absAngleDeg}
              onChange={(e) => {
                const mag = Math.max(15, Math.min(360, parseFloat(e.target.value)))
                if (Number.isFinite(mag)) {
                  setArrayParams((prev) => ({
                    ...prev,
                    radialAngleDeg: prev.radialAngleDeg < 0 ? -mag : mag,
                  }))
                }
              }}
              style={{
                width: "100%",
                accentColor: accent,
                cursor: "pointer",
                margin: 0,
                ...rangePctStyle(absAngleDeg, 15, 360),
              }}
            />
          </div>
        </>
      )}

      {isActive && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            paddingTop: 10,
            borderTop: "1px solid rgba(255,255,255,0.12)",
          }}
        >
          {copyCountInfo.capped && (
            <div style={{ fontSize: 11, color: "#FDBA74", fontWeight: 600, textAlign: "center" }}>
              {t("inspector.array.capped", { max: MAX_ARRAY_COPIES })}
            </div>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              disabled={!canApply}
              onClick={onApplyArray}
              style={{
                height: 32,
                flex: 1,
                borderRadius: rSm,
                backgroundColor: canApply ? accent : "rgba(255,255,255,0.06)",
                backgroundImage: canApply ? ACCENT_GRADIENT : undefined,
                border: canApply
                  ? `1px solid ${accentBorder}`
                  : "1px solid rgba(255,255,255,0.12)",
                color: canApply ? "#FFFFFF" : "#94A3B8",
                fontWeight: 700,
                fontSize: 12.5,
                cursor: canApply ? "pointer" : "default",
                opacity: canApply ? 1 : 0.5,
                whiteSpace: "nowrap",
              }}
            >
              {`${t("inspector.array.apply")} (+${copyCountInfo.copies})`}
            </button>
            <button
              type="button"
              title={t("inspector.array.reset")}
              aria-label={t("inspector.array.reset")}
              onClick={onResetArray}
              style={{
                ...neutralChipBtn(false),
                width: 32,
                height: 32,
                flexShrink: 0,
                borderRadius: rSm,
                color: RESET_ORANGE,
                padding: 0,
              }}
            >
              <Icon name="reset" size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
