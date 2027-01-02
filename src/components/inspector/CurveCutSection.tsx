import * as React from "react"
import {
  DEFAULT_CUT_CONNECTOR,
  type CutConnectorConfig,
  type OrganicCutState,
} from "../../types/editor"
import {
  DEFAULT_MAGNET_DEPTH_MM,
  computeAutoConnectorHeightMm,
  computeAutoConnectorSizeMm,
} from "../../three/cutConnectors"
import { CutConnectorControls } from "./CutConnectorControls"
import {
  ACCENT_GRADIENT,
  inp,
  neutralChipBtn,
} from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { fmt } from "../../utils/format"
import { useT } from "../../i18n/LanguageContext"
import {
  computeBestFitFrame,
  resampleClosedLoop3D,
} from "../../three/organicCutOps"
import { RESET_ORANGE, miniChip, sectionHead, sectionTitle } from "./shared"
import { InspectorSliderRow } from "./InspectorSliderRow"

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
  const autoConnectorSizeMm = React.useMemo(
    () => (ptCount >= 3 ? computeAutoConnectorSizeMm(organicCutState.points) : 6),
    [organicCutState.points, ptCount]
  )
  const autoConnectorHeightMm = React.useMemo(
    () =>
      organicCutState.connector?.type === "magnet"
        ? DEFAULT_MAGNET_DEPTH_MM
        : ptCount >= 3
          ? computeAutoConnectorHeightMm(organicCutState.points)
          : 4,
    [organicCutState.connector?.type, organicCutState.points, ptCount]
  )
  const patchConnector = (patch: Partial<CutConnectorConfig>) =>
    setOrganicCutState((prev) => ({
      ...prev,
      connector: { ...(prev.connector ?? DEFAULT_CUT_CONNECTOR), ...patch },
    }))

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
                title={
                  mode === "loop"
                    ? t("inspector.cut.curveSelLoopHint")
                    : t("inspector.cut.curveSelPointHint")
                }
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

      <InspectorSliderRow
        label={t("inspector.cut.curvePoints")}
        labelTitle={t("inspector.cut.curvePointsHint")}
        valueLabel={String(displayedPtCount)}
        value={displayedPtCount}
        min={4}
        max={32}
        step={2}
        accent={accent}
        canReset={displayedPtCount !== 12}
        resetTitle={t("inspector.cut.resetParam")}
        resetAriaLabel={t("inspector.cut.resetPoints")}
        onReset={() => applyPointCount(12)}
        onChange={applyPointCount}
      />

      <InspectorSliderRow
        label={t("inspector.cut.curveMargin")}
        labelTitle={t("inspector.cut.curveMarginHint")}
        valueLabel={`${fmt(organicCutState.marginMm)} mm`}
        value={organicCutState.marginMm}
        min={0}
        max={15}
        step={0.1}
        accent={accent}
        canReset={Math.abs(organicCutState.marginMm - 5) >= 0.05}
        resetTitle={t("inspector.cut.resetParam")}
        resetAriaLabel={t("inspector.cut.resetMargin")}
        onReset={() =>
          setOrganicCutState((prev) => ({ ...prev, marginMm: 5 }))
        }
        onChange={(v) =>
          setOrganicCutState((prev) => ({ ...prev, marginMm: v }))
        }
      />

      <InspectorSliderRow
        label={t("inspector.cut.curveEdgeBend")}
        labelTitle={t("inspector.cut.curveEdgeBendHint")}
        valueLabel={`${edgeBendMm > 0 ? "+" : ""}${fmt(edgeBendMm)} mm`}
        value={edgeBendMm}
        min={-6}
        max={6}
        step={0.2}
        accent={accent}
        canReset={Math.abs(edgeBendMm) >= 0.05}
        resetTitle={t("inspector.cut.resetParam")}
        resetAriaLabel={t("inspector.cut.resetEdgeBend")}
        onReset={() =>
          setOrganicCutState((prev) => ({ ...prev, edgeBendMm: 0 }))
        }
        onChange={(v) =>
          setOrganicCutState((prev) => ({ ...prev, edgeBendMm: v }))
        }
      />

      <CutConnectorControls
        connector={organicCutState.connector}
        onPatch={patchConnector}
        autoSizeMm={autoConnectorSizeMm}
        autoHeightMm={autoConnectorHeightMm}
        rSm={rSm}
        accent={accent}
      />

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
          title={t("inspector.cut.cutBothHint")}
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
          <Icon name="invert" size={14} strokeWidth={2.2} />
        </button>
      </div>
    </div>
  )
}
