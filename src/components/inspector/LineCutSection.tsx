import * as React from "react"
import {
  DEFAULT_CUT_CONNECTOR,
  type CutConnectorConfig,
  type LineCutState,
} from "../../types/editor"
import {
  DEFAULT_MAGNET_DEPTH_MM,
  computeAutoLineConnectorHeightMm,
  computeAutoLineConnectorSizeMm,
} from "../../three/cutConnectors"
import { CutConnectorControls } from "./CutConnectorControls"
import { ACCENT_GRADIENT, inp } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { fmt } from "../../utils/format"
import { useT } from "../../i18n/LanguageContext"
import { hasLineBlade } from "../../three/lineCutOps"
import { RESET_ORANGE, miniChip } from "./shared"
import { InspectorSliderRow } from "./InspectorSliderRow"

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
  const autoConnectorSizeMm = React.useMemo(
    () => (canCut ? computeAutoLineConnectorSizeMm(lineCutState) : 6),
    [
      canCut,
      lineCutState.frontA,
      lineCutState.frontB,
      lineCutState.backA,
      lineCutState.backB,
      lineCutState.points,
    ]
  )
  const autoConnectorHeightMm = React.useMemo(
    () =>
      lineCutState.connector?.type === "magnet"
        ? DEFAULT_MAGNET_DEPTH_MM
        : canCut
          ? computeAutoLineConnectorHeightMm(lineCutState)
          : 4,
    [
      canCut,
      lineCutState.connector?.type,
      lineCutState.frontA,
      lineCutState.frontB,
      lineCutState.backA,
      lineCutState.backB,
      lineCutState.points,
    ]
  )
  const patchConnector = (patch: Partial<CutConnectorConfig>) =>
    setLineCutState((prev) => ({
      ...prev,
      connector: { ...(prev.connector ?? DEFAULT_CUT_CONNECTOR), ...patch },
    }))

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <div style={{ fontSize: 11, color: "#94A3B8", lineHeight: 1.4 }}>
          {t("inspector.cut.lineHint")}
        </div>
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
              points: undefined,
            }))
          }
          style={{
            ...miniChip(),
            color: RESET_ORANGE,
            opacity: canCut ? 1 : 0.35,
            cursor: canCut ? "pointer" : "default",
            flexShrink: 0,
          }}
        >
          <Icon name="reset" size={10} />
        </button>
      </div>

      <InspectorSliderRow
        label={t("inspector.cut.curveMargin")}
        labelTitle={t("inspector.cut.curveMarginHint")}
        valueLabel={`${fmt(lineCutState.marginMm)} mm`}
        value={lineCutState.marginMm}
        min={0}
        max={15}
        step={0.1}
        accent={accent}
        canReset={Math.abs(lineCutState.marginMm - 5) >= 0.05}
        resetTitle={t("inspector.cut.resetParam")}
        resetAriaLabel={t("inspector.cut.resetMargin")}
        onReset={() =>
          setLineCutState((prev) => ({ ...prev, marginMm: 5 }))
        }
        onChange={(v) =>
          setLineCutState((prev) => ({ ...prev, marginMm: v }))
        }
      />

      <CutConnectorControls
        connector={lineCutState.connector}
        onPatch={patchConnector}
        autoSizeMm={autoConnectorSizeMm}
        autoHeightMm={autoConnectorHeightMm}
        rSm={rSm}
        accent={accent}
      />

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
          title={t("inspector.cut.cutBothHint")}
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
          <Icon name="invert" size={14} strokeWidth={2.2} />
        </button>
      </div>
    </div>
  )
}
