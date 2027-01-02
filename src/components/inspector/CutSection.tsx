import * as React from "react"
import * as THREE from "three"
import {
  DEFAULT_CUT_CONNECTOR,
  DEFAULT_PLANE_CUT_CONNECTOR_STATE,
  type ClippingPreviewState,
  type CutConnectorConfig,
  type CutPlaneState,
  type CutToolMode,
  type LengthUnit,
  type LineCutState,
  type OrganicCutState,
  type PlaneCutConnectorState,
  type SceneObject,
  type Vec3,
} from "../../types/editor"
import { cutPlaneQuaternion } from "../../three/cutPlaneOps"
import { DEFAULT_MAGNET_DEPTH_MM } from "../../three/cutConnectors"
import { hasActiveClipSection } from "../../three/clippingPreview"
import { CutConnectorControls } from "./CutConnectorControls"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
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
import { CurveCutSection } from "./CurveCutSection"
import { LineCutSection } from "./LineCutSection"
import { SectionCutSection } from "./SectionCutSection"
import {
  RESET_ORANGE,
  axisInk,
  miniChip,
  sectionHead,
  sectionTitle,
} from "./shared"

export interface CutSectionProps {
  rSm: number
  accent: string
  accentBorder: string
  lengthUnit: LengthUnit
  isSingleMeshSelected: boolean
  cutToolMode?: CutToolMode
  setCutToolMode?: (mode: CutToolMode) => void
  cutPlaneState: CutPlaneState
  setCutPlaneState: React.Dispatch<React.SetStateAction<CutPlaneState>>
  planeCutConnectorState?: PlaneCutConnectorState
  setPlaneCutConnectorState?: React.Dispatch<React.SetStateAction<PlaneCutConnectorState>>
  organicCutState?: OrganicCutState
  setOrganicCutState?: React.Dispatch<React.SetStateAction<OrganicCutState>>
  organicCutSelfIntersection?: boolean
  onApplyCurveCut?: (mode: "both" | "deleteSmallest") => void
  onResampleCurvePoints?: (targetCount: number) => void
  lineCutState?: LineCutState
  setLineCutState?: React.Dispatch<React.SetStateAction<LineCutState>>
  onApplyLineCut?: (mode: "both" | "deleteSmallest") => void
  cutBoundsCm: { min: Vec3; max: Vec3 }
  onResetCutPlane: () => void
  onApplyCut: () => void
  onDeleteCut: () => void
  onInvertCut: () => void
  onDeleteCutHoverChange: (hovered: boolean) => void
  cutError: string | null
  selectedObj?: SceneObject
  clippingPreview?: ClippingPreviewState
  setClippingPreview?: React.Dispatch<React.SetStateAction<ClippingPreviewState>>
  onConfirmBakeModifiers?: (targets: SceneObject[]) => Promise<boolean>
  patchObject?: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function CutSection({
  rSm,
  accent,
  accentBorder,
  lengthUnit,
  isSingleMeshSelected,
  cutToolMode = "plane",
  setCutToolMode,
  cutPlaneState,
  setCutPlaneState,
  planeCutConnectorState,
  setPlaneCutConnectorState,
  organicCutState,
  setOrganicCutState,
  organicCutSelfIntersection = false,
  onApplyCurveCut,
  onResampleCurvePoints,
  lineCutState,
  setLineCutState,
  onApplyLineCut,
  cutBoundsCm,
  onResetCutPlane,
  onApplyCut,
  onDeleteCut,
  onInvertCut,
  onDeleteCutHoverChange,
  cutError,
  selectedObj,
  clippingPreview,
  setClippingPreview,
  onConfirmBakeModifiers,
  patchObject,
}: CutSectionProps) {
  const t = useT()

  const normal = React.useMemo(
    () =>
      new THREE.Vector3(0, 0, 1)
        .applyQuaternion(cutPlaneQuaternion(cutPlaneState.rot))
        .normalize(),
    [cutPlaneState.rot]
  )

  const { minProj, maxProj, centerWorld } = React.useMemo(() => {
    const bMin = cutBoundsCm.min
    const bMax = cutBoundsCm.max
    let lo = Infinity
    let hi = -Infinity
    const v = new THREE.Vector3()
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          v.set(
            ix ? bMax.x : bMin.x,
            iy ? bMax.y : bMin.y,
            iz ? bMax.z : bMin.z
          )
          const d = v.dot(normal)
          if (d < lo) lo = d
          if (d > hi) hi = d
        }
      }
    }
    const cw = new THREE.Vector3(
      (bMin.x + bMax.x) / 2,
      (bMin.y + bMax.y) / 2,
      (bMin.z + bMax.z) / 2
    )
    return { minProj: lo, maxProj: hi, centerWorld: cw }
  }, [cutBoundsCm, normal])

  const spanNormal = Math.max(1e-4, maxProj - minProj)
  const curProj = new THREE.Vector3(
    cutPlaneState.pos.x,
    cutPlaneState.pos.y,
    cutPlaneState.pos.z
  ).dot(normal)
  const offsetCm = curProj - minProj
  const posPct = Number((((curProj - minProj) / spanNormal) * 100).toFixed(1))

  const isCutModified =
    Math.abs(posPct - 50) > 0.1 ||
    Math.abs(cutPlaneState.rot.x) > 0.05 ||
    Math.abs(cutPlaneState.rot.y) > 0.05

  const setOffsetAlongNormal = (targetOffsetCm: number) => {
    const clamped = Math.max(-0.05, Math.min(spanNormal + 0.05, targetOffsetCm))
    const centerProj = centerWorld.dot(normal)
    const targetProj = minProj + clamped
    const nextPos = centerWorld
      .clone()
      .addScaledVector(normal, targetProj - centerProj)
    setCutPlaneState((prev) => ({
      ...prev,
      pos: {
        x: Number(nextPos.x.toFixed(2)),
        y: Number(nextPos.y.toFixed(2)),
        z: Number(nextPos.z.toFixed(2)),
      },
    }))
  }

  const updateRot = (axis: "x" | "y" | "z", deg: number) => {
    setCutPlaneState((prev) => ({
      ...prev,
      rot: { ...prev.rot, [axis]: Number(deg.toFixed(1)) },
    }))
  }

  if (!isSingleMeshSelected) {
    return (
      <div style={{ fontSize: 12, color: "#94A3B8", lineHeight: 1.4 }}>
        {t("inspector.cut.selectSingle")}
      </div>
    )
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {setCutToolMode && (
        <div style={{ display: "flex", gap: 5 }}>
          {(["plane", "section", "curve", "line"] as const).map((mode) => {
            const active = cutToolMode === mode
            const hasSectionClip =
              mode === "section" &&
              hasActiveClipSection(selectedObj?.clipSection)
            const label =
              mode === "plane"
                ? t("inspector.cut.modePlane")
                : mode === "section"
                  ? t("inspector.cut.modeSection")
                  : mode === "curve"
                    ? t("inspector.cut.modeCurve")
                    : t("inspector.cut.modeLine")
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                aria-label={label}
                title={label}
                onClick={() => setCutToolMode(mode)}
                style={{
                  ...neutralChipBtn(active),
                  position: "relative",
                  height: 30,
                  flex: 1,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "0 4px",
                }}
              >
                {hasSectionClip && (
                  <span
                    aria-hidden="true"
                    style={{
                      position: "absolute",
                      top: 3,
                      right: 3,
                      width: 6,
                      height: 6,
                      borderRadius: "50%",
                      background: "#F59E0B",
                      boxShadow: "0 0 0 1px rgba(15, 23, 42, 0.7)",
                    }}
                  />
                )}
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  style={{ flexShrink: 0 }}
                >
                  {mode === "plane" ? (
                    <>
                      <rect x="5" y="4" width="14" height="16" rx="1.5" strokeWidth="2" opacity="0.65" />
                      <line x1="2" y1="12" x2="22" y2="12" strokeWidth="2.6" />
                    </>
                  ) : mode === "section" ? (
                    <>
                      <rect x="4" y="4" width="16" height="16" rx="1.5" strokeWidth="2" opacity="0.65" />
                      <line x1="12" y1="4" x2="12" y2="20" strokeWidth="2.2" />
                      <line x1="4" y1="12" x2="20" y2="12" strokeWidth="2.2" />
                      <path d="M12 4h6.5A1.5 1.5 0 0 1 20 5.5V12h-8V4Z" fill="currentColor" stroke="none" opacity="0.45" />
                    </>
                  ) : mode === "curve" ? (
                    <>
                      <path
                        d="M4.5 12.5C4.5 7.5 8.5 5 13 6C17.5 7 20 9 19.5 13.2C19 17.2 15.2 19 11 18.2C7 17.4 4.5 16.2 4.5 12.5Z"
                        strokeWidth="2.3"
                      />
                      <circle cx="4.8" cy="12.2" r="2.2" fill="currentColor" stroke="none" />
                      <circle cx="13" cy="6" r="2.2" fill="currentColor" stroke="none" />
                      <circle cx="18.7" cy="14.8" r="2.2" fill="currentColor" stroke="none" />
                    </>
                  ) : (
                    <>
                      <line x1="4" y1="20" x2="20" y2="4" strokeWidth="2.6" />
                      <circle cx="4" cy="20" r="2.6" fill="currentColor" stroke="none" />
                      <circle cx="20" cy="4" r="2.6" fill="currentColor" stroke="none" />
                    </>
                  )}
                </svg>
              </button>
            )
          })}
        </div>
      )}

      {cutToolMode === "section" &&
      selectedObj &&
      patchObject ? (
        <SectionCutSection
          selectedObj={selectedObj}
          rSm={rSm}
          accent={accent}
          accentBorder={accentBorder}
          onConfirmBakeModifiers={onConfirmBakeModifiers}
          patchObject={patchObject}
        />
      ) : cutToolMode === "line" &&
      lineCutState &&
      setLineCutState &&
      onApplyLineCut ? (
        <LineCutSection
          rSm={rSm}
          accent={accent}
          accentBorder={accentBorder}
          lineCutState={lineCutState}
          setLineCutState={setLineCutState}
          onApplyLineCut={onApplyLineCut}
          onDeleteCutHoverChange={onDeleteCutHoverChange}
          onInvertCut={onInvertCut}
          cutError={cutError}
        />
      ) : cutToolMode === "curve" &&
      organicCutState &&
      setOrganicCutState &&
      onApplyCurveCut ? (
        <CurveCutSection
          rSm={rSm}
          accent={accent}
          accentBorder={accentBorder}
          organicCutState={organicCutState}
          setOrganicCutState={setOrganicCutState}
          hasSelfIntersection={organicCutSelfIntersection}
          onApplyCurveCut={onApplyCurveCut}
          onResampleCurvePoints={onResampleCurvePoints}
          onDeleteCutHoverChange={onDeleteCutHoverChange}
          onInvertCut={onInvertCut}
          cutError={cutError}
        />
      ) : (
      <>
      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={sectionHead}>
          <span style={sectionTitle}>{t("inspector.cut.position")}</span>
          <button
            type="button"
            disabled={!isCutModified}
            title={t("inspector.cut.reset")}
            aria-label={t("inspector.cut.reset")}
            onClick={onResetCutPlane}
            style={{
              ...miniChip(),
              color: RESET_ORANGE,
              opacity: isCutModified ? 1 : 0.35,
              cursor: isCutModified ? "pointer" : "default",
            }}
          >
            <Icon name="reset" size={10} />
          </button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
          <label style={lbl}>
            <span>
              <span style={{ color: axisInk("z") }}>Z</span> ({lengthUnit})
            </span>
            <StepperNumberInput
              decimals={2}
              className="addhole-num-input"
              type="number"
              value={lengthToDisplay(offsetCm, lengthUnit).toFixed(2)}
              stepBy={lengthUnit === "mm" ? 1 : 0.1}
              step={lengthUnit === "mm" ? 1 : 0.1}
              onChange={(e) => {
                const v = Number(e.target.value)
                if (Number.isFinite(v)) {
                  setOffsetAlongNormal(lengthFromDisplay(v, lengthUnit))
                }
              }}
              aria-label={`${t("inspector.cut.position")} (${lengthUnit})`}
              style={inp}
            />
          </label>
          <label style={lbl}>
            <span>
              <span style={{ color: axisInk("z") }}>Z</span> (%)
            </span>
            <StepperNumberInput
              decimals={2}
              className="addhole-num-input"
              type="number"
              value={posPct.toFixed(2)}
              stepBy={1}
              step={1}
              onChange={(e) => {
                const v = Number(e.target.value)
                if (Number.isFinite(v)) {
                  const clamped = Math.max(0, Math.min(100, v))
                  setOffsetAlongNormal((clamped / 100) * spanNormal)
                }
              }}
              aria-label={`${t("inspector.cut.position")} (%)`}
              style={inp}
            />
          </label>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={0.5}
          value={Math.max(0, Math.min(100, posPct))}
          onChange={(e) => {
            const v = Number(e.target.value)
            if (Number.isFinite(v)) {
              const clamped = Math.max(0, Math.min(100, v))
              setOffsetAlongNormal((clamped / 100) * spanNormal)
            }
          }}
          aria-label={`${t("inspector.cut.position")} (%) slider`}
          style={{
            width: "100%",
            accentColor: accent,
            cursor: "pointer",
            margin: 0,
            ...rangePctStyle(Math.max(0, Math.min(100, posPct)), 0, 100),
          }}
        />
      </div>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 5,
        }}
      >
        <div style={sectionHead}>
          <span style={sectionTitle}>{t("inspector.cut.rotation")}</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 6 }}>
          {(["x", "y"] as const).map((axis) => (
            <label key={axis} style={lbl}>
              <span>
                <span style={{ color: axisInk(axis) }}>{axis.toUpperCase()}</span> (°)
              </span>
              <StepperNumberInput
                className="addhole-num-input"
                type="number"
                value={Number(cutPlaneState.rot[axis].toFixed(1))}
                stepBy={5}
                step={5}
                onChange={(e) => {
                  const v = Number(e.target.value)
                  if (Number.isFinite(v)) updateRot(axis, v)
                }}
                aria-label={`${t("inspector.cut.rotation")} ${axis.toUpperCase()}`}
                style={inp}
              />
            </label>
          ))}
        </div>
      </div>

      {planeCutConnectorState && setPlaneCutConnectorState && (() => {
        const cfg = planeCutConnectorState.config ?? DEFAULT_CUT_CONNECTOR
        const autoSize = planeCutConnectorState.autoSizeMm ?? 6
        const autoHeight =
          cfg.type === "magnet"
            ? DEFAULT_MAGNET_DEPTH_MM
            : planeCutConnectorState.autoHeightMm ?? 4
        const patchPlaneConnector = (patch: Partial<CutConnectorConfig>) => {
          setPlaneCutConnectorState((prev) => {
            const nextCfg = { ...(prev.config ?? DEFAULT_CUT_CONNECTOR), ...patch }
            if (nextCfg.type === "none") {
              return {
                ...DEFAULT_PLANE_CUT_CONNECTOR_STATE,
                config: nextCfg,
              }
            }
            return { ...prev, config: nextCfg }
          })
        }
        return (
          <CutConnectorControls
            connector={cfg}
            onPatch={patchPlaneConnector}
            autoSizeMm={autoSize}
            autoHeightMm={autoHeight}
            rSm={rSm}
            accent={accent}
          />
        )
      })()}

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
          title={t("inspector.cut.cutBothHint")}
          onClick={onApplyCut}
          style={{
            height: inp.height,
            borderRadius: rSm,
            backgroundColor: accent,
            backgroundImage: ACCENT_GRADIENT,
            border: `1px solid ${accentBorder}`,
            color: "#FFFFFF",
            fontWeight: 700,
            fontSize: 12.5,
            cursor: "pointer",
            width: "100%",
          }}
        >
          {t("inspector.cut.actionCut")}
        </button>
        <button
          type="button"
          title={t("inspector.cut.curveDeleteHint")}
          onClick={onDeleteCut}
          onMouseEnter={() => onDeleteCutHoverChange(true)}
          onMouseLeave={() => onDeleteCutHoverChange(false)}
          style={{
            height: inp.height,
            borderRadius: rSm,
            backgroundColor: accent,
            backgroundImage: ACCENT_GRADIENT,
            border: `1px solid ${accentBorder}`,
            color: "#FFFFFF",
            fontWeight: 700,
            fontSize: 12.5,
            cursor: "pointer",
            width: "100%",
          }}
        >
          {t("inspector.cut.actionDeleteCut")}
        </button>
        <button
          type="button"
          title={t("inspector.cut.invert")}
          aria-label={t("inspector.cut.invert")}
          onClick={onInvertCut}
          style={{
            height: inp.height,
            padding: "0 8px",
            borderRadius: rSm,
            backgroundColor: "rgba(255,255,255,0.06)",
            border: "1px solid rgba(255,255,255,0.16)",
            color: "#E2E8F0",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
          }}
        >
          <Icon name="invert" size={14} strokeWidth={2.2} />
        </button>
      </div>
      </>
      )}
    </div>
  )
}
