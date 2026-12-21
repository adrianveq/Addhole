import * as React from "react"
import type { LineCutState } from "../../types/editor"
import { ACCENT_GRADIENT, inp, rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { useT } from "../../i18n/LanguageContext"
import { hasLineBlade } from "../../three/lineCutOps"
import { RESET_ORANGE, miniChip, sectionHead, sectionTitle } from "./shared"

export interface LineCutSectionProps {
  rSm: number
  accent: string
  accentBorder: string
  lineCutState: LineCutState
  setLineCutState: React.Dispatch<React.SetStateAction<LineCutState>>
  onApplyLineCut: (mode: "both" | "deleteSmallest") => void
  onDeleteCutHoverChange?: (hovered: boolean) => void
  onInvertCut?: () => void
  cutError: string | null
}

export function LineCutSection({
  rSm,
  accent,
  accentBorder,
  lineCutState,
  setLineCutState,
  onApplyLineCut,
  onDeleteCutHoverChange,
  onInvertCut,
  cutError,
}: LineCutSectionProps) {
  const t = useT()
  const canCut = hasLineBlade(lineCutState)

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={sectionHead}>
          <span style={sectionTitle}>{t("inspector.cut.lineBlade")}</span>
          <button
            type="button"
            disabled={!canCut}
            title={t("inspector.cut.lineClear")}
            aria-label={t("inspector.cut.lineClear")}
            onClick={() =>
              setLineCutState((prev) => ({
                ...prev,
                frontA: null,
                frontB: null,
                backA: null,
                backB: null,
              }))
            }
            style={{
              ...miniChip(),
              color: RESET_ORANGE,
              opacity: canCut ? 1 : 0.35,
              cursor: canCut ? "pointer" : "default",
            }}
          >
            <Icon name="reset" size={10} />
          </button>
        </div>
        <div style={{ fontSize: 11, color: "#94A3B8", lineHeight: 1.4 }}>
          {t("inspector.cut.lineHint")}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={sectionHead}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={sectionTitle}>{t("inspector.cut.curveMargin")}</span>
            <button
              type="button"
              disabled={Math.abs(lineCutState.marginMm - 2) < 0.05}
              title={t("inspector.cut.resetParam")}
              aria-label={t("inspector.cut.resetMargin")}
              onClick={() =>
                setLineCutState((prev) => ({ ...prev, marginMm: 2 }))
              }
              style={{
                ...miniChip(),
                color: RESET_ORANGE,
                opacity: Math.abs(lineCutState.marginMm - 2) >= 0.05 ? 1 : 0.35,
                cursor:
                  Math.abs(lineCutState.marginMm - 2) >= 0.05 ? "pointer" : "default",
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
            {lineCutState.marginMm.toFixed(1)} mm
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={15}
          step={0.5}
          value={Math.min(15, lineCutState.marginMm)}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (Number.isFinite(v)) {
              setLineCutState((prev) => ({ ...prev, marginMm: v }))
            }
          }}
          style={{
            width: "100%",
            accentColor: accent,
            cursor: "pointer",
            margin: 0,
            ...rangePctStyle(Math.min(15, lineCutState.marginMm), 0, 15),
          }}
        />
      </div>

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
          onClick={() => onApplyLineCut("both")}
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
          onClick={() => onApplyLineCut("deleteSmallest")}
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
            backgroundColor: lineCutState.invertDeleteSide
              ? "rgba(56,189,248,0.18)"
              : "rgba(255,255,255,0.06)",
            border: lineCutState.invertDeleteSide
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
