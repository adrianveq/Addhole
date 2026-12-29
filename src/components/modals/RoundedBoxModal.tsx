import * as React from "react"
import { BevelMode, LengthUnit } from "../../types/editor"
import { fmt } from "../../utils/format"
import { lengthFromDisplay, lengthStep, lengthToDisplay } from "../../utils/dimUnits"
import { ACCENT_GRADIENT, iconBtn, inp, lbl, MODAL_WIDTH_MD, modalBackdrop, neutralChipBtn } from "../../styles/uiStyles"
import { useT } from "../../i18n/LanguageContext"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import { PrintFriendlyBadge } from "../PrintFriendlyBadge"
import { displayLengthText, storeLengthText } from "./modalUtils"
import { useIsPhoneLandscape } from "../../hooks/useViewportLayout"

const RoundedBox3DPreview = React.lazy(() =>
  import("../RoundedBox3DPreview").then((m) => ({
    default: m.RoundedBox3DPreview,
  }))
)

export function RoundedBoxModal({
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  lengthUnit,
  onClose,
  rbDimCm,
  setRbDimCm,
  rbLockProp,
  setRbLockProp,
  bevelRadiusMm,
  setBevelRadiusMm,
  bevelMode,
  setBevelMode,
  confirmAddRoundedBox,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  lengthUnit: LengthUnit
  onClose: () => void
  rbDimCm: { x: string; y: string; z: string }
  setRbDimCm: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  rbLockProp: boolean
  setRbLockProp: React.Dispatch<React.SetStateAction<boolean>>
  bevelRadiusMm: number
  setBevelRadiusMm: React.Dispatch<React.SetStateAction<number>>
  bevelMode: BevelMode
  setBevelMode: React.Dispatch<React.SetStateAction<BevelMode>>
  confirmAddRoundedBox: () => void
}) {
  const t = useT()
  const isPhoneLandscape = useIsPhoneLandscape()

  return (
    <div className="addhole-modal-backdrop" onClick={onClose} style={modalBackdrop}>
      <div
        className="addhole-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth: MODAL_WIDTH_MD,
          borderRadius: radius,
          padding: isPhoneLandscape ? "12px 14px" : 18,
          display: "flex",
          flexDirection: "column",
          gap: isPhoneLandscape ? 10 : 14,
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
          <strong style={{ fontSize: 15.5 }}>{t("modal.rbox.title")}</strong>
          <button type="button" onClick={onClose} style={iconBtn("#94A3B8")}>
            <Icon name="x" size={16} />
          </button>
        </div>
        <div
          className="addhole-modal-body"
          style={{
            display: "grid",
            gridTemplateColumns: "150px 1fr",
            gap: isPhoneLandscape ? 12 : 14,
            alignItems: "center",
          }}
        >
          <React.Suspense fallback={<div style={{ width: 150, height: 150 }} />}>
            <RoundedBox3DPreview
              dimCm={{
                x: Math.max(0.1, parseFloat(rbDimCm.x) || 2),
                y: Math.max(0.1, parseFloat(rbDimCm.y) || 2),
                z: Math.max(0.1, parseFloat(rbDimCm.z) || 2),
              }}
              bevelMm={bevelRadiusMm}
              mode={bevelMode}
              accentBorder={accentBorder}
            />
          </React.Suspense>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span
                style={{
                  fontSize: 12,
                  color: "#CBD5E1",
                  fontWeight: 700,
                }}
              >
                {t("modal.rbox.dimensions", { unit: lengthUnit })}
              </span>
              <button
                type="button"
                title={t("inspector.scale.lock")}
                onClick={() => setRbLockProp((v) => !v)}
                style={neutralChipBtn(rbLockProp)}
              >
                <Icon name={rbLockProp ? "lock" : "unlock"} size={13} />
              </button>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 6,
              }}
            >
              {(["x", "y", "z"] as const).map((ax) => (
                <label key={ax} style={lbl}>
                  <span>
                    {ax.toUpperCase()} ({lengthUnit})
                  </span>
                  <StepperNumberInput
                    decimals={2}
                    className="addhole-num-input"
                    type="number"
                    step={lengthStep(lengthUnit)}
                    stepBy={lengthStep(lengthUnit)}
                    min={lengthUnit === "mm" ? 1 : 0.1}
                    value={displayLengthText(rbDimCm[ax], lengthUnit)}
                    onChange={(e) => {
                      const raw = e.target.value
                      const num = parseFloat(raw)
                      const dimensionCm = Number.isFinite(num)
                        ? lengthFromDisplay(num, lengthUnit)
                        : NaN
                      if (!rbLockProp || isNaN(num) || num <= 0) {
                        setRbDimCm((p) => ({
                          ...p,
                          [ax]: storeLengthText(raw, lengthUnit),
                        }))
                      } else {
                        const ratio =
                          dimensionCm /
                          Math.max(0.1, parseFloat(rbDimCm[ax]) || 2)
                        setRbDimCm({
                          x:
                            ax === "x"
                              ? storeLengthText(raw, lengthUnit)
                              : String((parseFloat(rbDimCm.x) || 2) * ratio),
                          y:
                            ax === "y"
                              ? storeLengthText(raw, lengthUnit)
                              : String((parseFloat(rbDimCm.y) || 2) * ratio),
                          z:
                            ax === "z"
                              ? storeLengthText(raw, lengthUnit)
                              : String((parseFloat(rbDimCm.z) || 2) * ratio),
                        })
                      }
                    }}
                    style={inp}
                  />
                </label>
              ))}
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 6,
              }}
            >
              {(["fillet", "chamfer"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setBevelMode(m)}
                  style={{
                    height: 28,
                    borderRadius: rSm,
                    border: `1px solid ${bevelMode === m ? accentBorder : "rgba(255,255,255,0.14)"}`,
                    backgroundColor:
                      bevelMode === m ? accent : "rgba(255,255,255,0.06)",
                    color: "#FFF",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 5,
                    fontSize: 12,
                    fontWeight: 700,
                    textTransform: "capitalize",
                    cursor: "pointer",
                  }}
                >
                  <span>
                    {m === "chamfer"
                      ? t("inspector.edges.chamfer")
                      : t("inspector.edges.fillet")}
                  </span>
                  {m === "chamfer" && (
                    <PrintFriendlyBadge
                      title={t("inspector.text.printFriendly")}
                      color={
                        bevelMode === "chamfer"
                          ? "rgba(255,255,255,0.88)"
                          : "#94A3B8"
                      }
                    />
                  )}
                </button>
              ))}
            </div>
            <label style={{ ...lbl, textAlign: "left", gap: 4 }}>
              <span>
                {bevelMode === "chamfer"
                  ? t("modal.rbox.chamferBevel", { unit: lengthUnit })
                  : t("modal.rbox.filletRadius", { unit: lengthUnit })}
              </span>
              <StepperNumberInput
                segmented
                decimals={2}
                className="addhole-num-input"
                type="number"
                min={lengthUnit === "mm" ? 0.5 : 0.05}
                max={lengthUnit === "mm" ? 25 : 2.5}
                step={lengthUnit === "mm" ? 0.5 : 0.05}
                stepBy={lengthUnit === "mm" ? 0.5 : 0.05}
                value={fmt(lengthToDisplay(bevelRadiusMm / 10, lengthUnit))}
                onChange={(e) => {
                  const parsed = parseFloat(e.target.value)
                  if (Number.isFinite(parsed)) {
                    setBevelRadiusMm(
                      Math.max(
                        0.1,
                        Math.min(
                          25,
                          lengthFromDisplay(parsed, lengthUnit) * 10
                        )
                      )
                    )
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") confirmAddRoundedBox()
                }}
                style={inp}
              />
            </label>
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
            {t("modal.cancel")}
          </button>
          <button
            type="button"
            onClick={confirmAddRoundedBox}
            style={{
              height: 32,
              padding: "0 16px",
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
            {t("modal.rbox.addToPlate")}
          </button>
        </div>
      </div>
    </div>
  )
}
