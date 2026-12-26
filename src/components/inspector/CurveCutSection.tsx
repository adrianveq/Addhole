import * as React from "react"
import type { OrganicCutState } from "../../types/editor"
import {
  ACCENT_GRADIENT,
  inp,
  neutralChipBtn,
  rangePctStyle,
} from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { fmt } from "../../utils/format"
import { useT } from "../../i18n/LanguageContext"
import {
  computeBestFitFrame,
  resampleClosedLoop3D,
} from "../../three/organicCutOps"
import { RESET_ORANGE, miniChip, sectionHead, sectionTitle } from "./shared"

export interface CurveCutSectionProps {
  rSm: number
  accent: string
  accentBorder: string
  organicCutState: OrganicCutState
  setOrganicCutState: React.Dispatch<React.SetStateAction<OrganicCutState>>
  hasSelfIntersection: boolean
  onApplyCurveCut: (mode: "both" | "deleteSmallest") => void
  onResampleCurvePoints?: (targetCount: number) => void
  onDeleteCutHoverChange?: (hovered: boolean) => void
  onInvertCut?: () => void
  cutError: string | null
}

export function CurveCutSection({
  rSm,
  accent,
  accentBorder,
  organicCutState,
  setOrganicCutState,
  hasSelfIntersection,
  onApplyCurveCut,
  onResampleCurvePoints,
  onDeleteCutHoverChange,
  onInvertCut,
  cutError,
}: CurveCutSectionProps) {
  const t = useT()
  const ptCount = organicCutState.points.length
  const canCut = ptCount >= 3
  const selectionMode = organicCutState.selectionMode ?? "point"
  const [altHeld, setAltHeld] = React.useState(false)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltHeld(true)
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltHeld(false)
    }
    const onBlur = () => setAltHeld(false)
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onBlur)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [])
  const effectiveSelectionMode = altHeld ? "loop" : selectionMode
  const edgeBendMm = organicCutState.edgeBendMm ?? 0
  const displayedPtCount = ptCount >= 3 ? ptCount : organicCutState.autoLoopPoints

  const applyPointCount = (target: number) => {
    const clamped = Math.max(4, Math.min(32, Math.round(target)))
    if (organicCutState.points.length >= 3 && onResampleCurvePoints) {
      onResampleCurvePoints(clamped)
      return
    }
    setOrganicCutState((prev) => {
      if (prev.points.length < 3) {
        return { ...prev, autoLoopPoints: clamped }
      }
      const resampled = resampleClosedLoop3D(prev.points, clamped)
      const frame = computeBestFitFrame(prev.points)
      return {
        ...prev,
        autoLoopPoints: clamped,
        points: resampled.map((v) => ({
          pos: { x: v.x, y: v.y, z: v.z },
          normal: {
            x: frame.normal.x,
            y: frame.normal.y,
            z: frame.normal.z,
          },
        })),
      }
    })
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={sectionHead}>
          <span style={sectionTitle}>{t("inspector.cut.curveSelection")}</span>
          <button
            type="button"
            disabled={ptCount === 0}
            title={t("inspector.cut.curveClear")}
            aria-label={t("inspector.cut.curveClear")}
            onClick={() =>
              setOrganicCutState((prev) => ({
                ...prev,
                points: [],
                closed: false,
                edgeBendMm: 0,
              }))
            }
            style={{
              ...miniChip(),
              color: RESET_ORANGE,
              opacity: ptCount > 0 ? 1 : 0.35,
              cursor: ptCount > 0 ? "pointer" : "default",
            }}
          >
            <Icon name="reset" size={10} />
          </button>
        </div>
        <div style={{ display: "flex", gap: 5 }}>
          {(["point", "loop"] as const).map((mode) => {
            const active = effectiveSelectionMode === mode
            const label =
              mode === "point"
                ? t("inspector.cut.curveSelPoint")
                : t("inspector.cut.curveSelLoop")
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                title={mode === "loop" ? `${label} (Alt)` : undefined}
                onClick={() =>
                  setOrganicCutState((prev) => ({
                    ...prev,
                    selectionMode: mode,
                  }))
                }
                style={{
                  ...neutralChipBtn(active),
                  height: 28,
                  flex: 1,
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {label}
              </button>
            )
          })}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={sectionHead}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={sectionTitle}>{t("inspector.cut.curvePoints")}</span>
            <button
              type="button"
              disabled={displayedPtCount === 6}
              title={t("inspector.cut.resetParam")}
              aria-label={t("inspector.cut.resetPoints")}
              onClick={() => applyPointCount(6)}
              style={{
                ...miniChip(),
                color: RESET_ORANGE,
                opacity: displayedPtCount !== 6 ? 1 : 0.35,
                cursor: displayedPtCount !== 6 ? "pointer" : "default",
              }}
            >
              <Icon name="reset" size={10} />
            </button>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "#CBD5E1",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {displayedPtCount}
          </span>
        </div>
        <input
          type="range"
          min={4}
          max={32}
          step={2}
          value={Math.max(4, Math.min(32, displayedPtCount))}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (Number.isFinite(v)) applyPointCount(v)
          }}
          style={{
            width: "100%",
            accentColor: accent,
            cursor: "pointer",
            margin: 0,
            ...rangePctStyle(Math.max(4, Math.min(32, displayedPtCount)), 4, 32),
          }}
        />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={sectionHead}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={sectionTitle}>{t("inspector.cut.curveMargin")}</span>
            <button
              type="button"
              disabled={Math.abs(organicCutState.marginMm - 2) < 0.05}
              title={t("inspector.cut.resetParam")}
              aria-label={t("inspector.cut.resetMargin")}
              onClick={() =>
                setOrganicCutState((prev) => ({ ...prev, marginMm: 2 }))
              }
              style={{
                ...miniChip(),
                color: RESET_ORANGE,
                opacity: Math.abs(organicCutState.marginMm - 2) >= 0.05 ? 1 : 0.35,
                cursor:
                  Math.abs(organicCutState.marginMm - 2) >= 0.05
                    ? "pointer"
                    : "default",
              }}
            >
              <Icon name="reset" size={10} />
            </button>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "#CBD5E1",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {fmt(organicCutState.marginMm)} mm
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={15}
          step={0.5}
          value={Math.min(15, organicCutState.marginMm)}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (Number.isFinite(v)) {
              setOrganicCutState((prev) => ({ ...prev, marginMm: v }))
            }
          }}
          style={{
            width: "100%",
            accentColor: accent,
            cursor: "pointer",
            margin: 0,
            ...rangePctStyle(Math.min(15, organicCutState.marginMm), 0, 15),
          }}
        />
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={sectionHead}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={sectionTitle}>{t("inspector.cut.curveEdgeBend")}</span>
            <button
              type="button"
              disabled={Math.abs(edgeBendMm) < 0.05}
              title={t("inspector.cut.resetParam")}
              aria-label={t("inspector.cut.resetEdgeBend")}
              onClick={() =>
                setOrganicCutState((prev) => ({ ...prev, edgeBendMm: 0 }))
              }
              style={{
                ...miniChip(),
                color: RESET_ORANGE,
                opacity: Math.abs(edgeBendMm) >= 0.05 ? 1 : 0.35,
                cursor: Math.abs(edgeBendMm) >= 0.05 ? "pointer" : "default",
              }}
            >
              <Icon name="reset" size={10} />
            </button>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "#CBD5E1",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {edgeBendMm > 0 ? "+" : ""}
            {fmt(edgeBendMm)} mm
          </span>
        </div>
        <input
          type="range"
          min={-6}
          max={6}
          step={0.2}
          value={edgeBendMm}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (Number.isFinite(v)) {
              setOrganicCutState((prev) => ({ ...prev, edgeBendMm: v }))
            }
          }}
          style={{
            width: "100%",
            accentColor: accent,
            cursor: "pointer",
            margin: 0,
            ...rangePctStyle(edgeBendMm, -6, 6),
          }}
        />
      </div>

      {hasSelfIntersection && (
        <div style={{ fontSize: 11, color: "#FCA5A5", lineHeight: 1.35 }}>
          {t("inspector.cut.curveSelfIntersect")}
        </div>
      )}

      {cutError && (
        <div style={{ fontSize: 11, color: "#F87171", lineHeight: 1.35 }}>
          {cutError}
        </div>
      )}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr auto",
          gap: 6,
          paddingTop: 10,
          borderTop: "1px solid rgba(255,255,255,0.12)",
        }}
      >
        <button
          type="button"
          disabled={!canCut}
          onClick={() => onApplyCurveCut("both")}
          style={{
            height: inp.height,
            borderRadius: rSm,
            backgroundColor: accent,
            backgroundImage: ACCENT_GRADIENT,
            border: `1px solid ${accentBorder}`,
            color: "#FFFFFF",
            fontWeight: 700,
            fontSize: 12.5,
            cursor: canCut ? "pointer" : "default",
            opacity: canCut ? 1 : 0.45,
            width: "100%",
          }}
        >
          {t("inspector.cut.actionCut")}
        </button>
        <button
          type="button"
          disabled={!canCut}
          title={t("inspector.cut.curveDeleteHint")}
          onClick={() => onApplyCurveCut("deleteSmallest")}
          onMouseEnter={() => onDeleteCutHoverChange?.(true)}
          onMouseLeave={() => onDeleteCutHoverChange?.(false)}
          style={{
            height: inp.height,
            borderRadius: rSm,
            backgroundColor: accent,
            backgroundImage: ACCENT_GRADIENT,
            border: `1px solid ${accentBorder}`,
            color: "#FFFFFF",
            fontWeight: 700,
            fontSize: 12.5,
            cursor: canCut ? "pointer" : "default",
            opacity: canCut ? 1 : 0.45,
            width: "100%",
          }}
        >
          {t("inspector.cut.curveDeleteSmallest")}
        </button>
        <button
          type="button"
          title={t("inspector.cut.invert")}
          aria-label={t("inspector.cut.invert")}
          disabled={!canCut}
          onClick={onInvertCut}
          style={{
            height: inp.height,
            padding: "0 8px",
            borderRadius: rSm,
            backgroundColor: organicCutState.invertDeleteSide
              ? "rgba(56,189,248,0.18)"
              : "rgba(255,255,255,0.06)",
            border: organicCutState.invertDeleteSide
              ? "1px solid rgba(56,189,248,0.45)"
              : "1px solid rgba(255,255,255,0.16)",
            color: "#E2E8F0",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: canCut ? "pointer" : "default",
            opacity: canCut ? 1 : 0.45,
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 3v10" />
            <path d="M2.5 5.5L5 3l2.5 2.5" />
            <path d="M11 13V3" />
            <path d="M8.5 10.5L11 13l2.5-2.5" />
          </svg>
        </button>
      </div>
    </div>
  )
}
