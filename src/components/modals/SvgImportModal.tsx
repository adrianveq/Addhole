import * as React from "react"
import { LengthUnit, SvgModalState } from "../../types/editor"
import { lengthStep } from "../../utils/dimUnits"
import { ACCENT_GRADIENT, iconBtn, inp, lbl, MODAL_WIDTH_LG, MODAL_WIDTH_MD, modalBackdrop, neutralChipBtn } from "../../styles/uiStyles"
import { useT } from "../../i18n/LanguageContext"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import { displayLengthText, storeLengthText } from "./modalUtils"
import { useIsPhoneLandscape } from "../../hooks/useViewportLayout"

export function SvgImportModal({
  glass,
  radius,
  rSm,
  accent,
  lengthUnit,
  svgModal,
  setSvgModal,
  confirmSvgImport,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  lengthUnit: LengthUnit
  svgModal: SvgModalState
  setSvgModal: React.Dispatch<React.SetStateAction<SvgModalState | null>>
  confirmSvgImport: () => void
}) {
  const t = useT()
  const isPhoneLandscape = useIsPhoneLandscape()

  return (
    <div className="addhole-modal-backdrop" onClick={() => setSvgModal(null)} style={modalBackdrop}>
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
          gap: isPhoneLandscape ? 10 : 12,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            flexShrink: 0,
            gap: 8,
          }}
        >
          <strong
            style={{
              fontSize: isPhoneLandscape ? 14.5 : 15.5,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {t("modal.svg.title", { name: svgModal.an.fileName })}
          </strong>
          <button
            type="button"
            aria-label={t("modal.cancel")}
            onClick={() => setSvgModal(null)}
            style={iconBtn("#94A3B8")}
          >
            <Icon name="x" size={16} />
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
                  alignItems: "stretch",
                }
              : {
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }
          }
        >
          <div style={{ display: "flex", flexDirection: "column", gap: isPhoneLandscape ? 10 : 12, minWidth: 0 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
          }}
        >
          <span
            style={{ fontSize: 12.5, color: "#94A3B8", fontWeight: 700 }}
          >
            {t("modal.rbox.dimensions", { unit: lengthUnit })}
          </span>
          <button
            type="button"
            title={t("modal.svg.lockXY")}
            onClick={() =>
              setSvgModal((s) => (s ? { ...s, lockXY: !s.lockXY } : null))
            }
            style={neutralChipBtn(svgModal.lockXY)}
          >
            <Icon name={svgModal.lockXY ? "lock" : "unlock"} size={13} />
          </button>
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 8,
          }}
        >
          {(["dimX", "dimY", "dimZ"] as const).map((k, idx) => (
            <label key={k} style={lbl}>
              <span>
                {[
                  t("modal.svg.widthX"),
                  t("modal.svg.depthY"),
                  t("modal.svg.heightZ"),
                ][idx]}
              </span>
              <StepperNumberInput
                decimals={2}
                className="addhole-num-input"
                type="number"
                step={lengthStep(lengthUnit)}
                stepBy={lengthStep(lengthUnit)}
                value={displayLengthText(svgModal[k], lengthUnit)}
                onChange={(e) => {
                  const raw = e.target.value
                  const num = parseFloat(raw.replace(",", "."))
                  const asp =
                    svgModal.an.spanX > 0 && svgModal.an.spanY > 0
                      ? svgModal.an.spanY / svgModal.an.spanX
                      : 1
                  setSvgModal((s) => {
                    if (!s) return null
                    if (!s.lockXY || isNaN(num) || num <= 0 || k === "dimZ") {
                      return { ...s, [k]: storeLengthText(raw, lengthUnit) }
                    }
                    return k === "dimX"
                      ? {
                          ...s,
                          dimX: storeLengthText(raw, lengthUnit),
                          dimY: storeLengthText(String(num * asp), lengthUnit),
                        }
                      : {
                          ...s,
                          dimY: storeLengthText(raw, lengthUnit),
                          dimX: storeLengthText(String(num / asp), lengthUnit),
                        }
                  })
                }}
                style={inp}
              />
            </label>
          ))}
        </div>
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            fontSize: 12.5,
            color: "#CBD5E1",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={svgModal.splitByColor}
            onChange={(e) =>
              setSvgModal((s) =>
                s ? { ...s, splitByColor: e.target.checked } : null
              )
            }
            style={{ accentColor: accent, width: 15, height: 15 }}
          />
          <span>Import each SVG color as an editable group part</span>
        </label>
        {svgModal.layers.some((layer) => layer.isBg) && (
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12.5,
              color: "#CBD5E1",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={svgModal.layers
                .filter((layer) => layer.isBg)
                .every((layer) => layer.included)}
              onChange={(e) =>
                setSvgModal((s) =>
                  s
                    ? {
                        ...s,
                        layers: s.layers.map((layer) =>
                          layer.isBg
                            ? { ...layer, included: e.target.checked }
                            : layer
                        ),
                      }
                    : null
                )
              }
              style={{ accentColor: accent, width: 15, height: 15 }}
            />
            <span>Include detected SVG background color</span>
          </label>
        )}
        </div>
        <div
          className="addhole-inspector-scroll"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 5,
            maxHeight: isPhoneLandscape ? "none" : 165,
            minHeight: 0,
            overflowY: "auto",
            paddingRight: isPhoneLandscape ? 2 : 0,
          }}
        >
          {svgModal.layers.map((l, idx) => (
            <label
              key={l.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "6px 8px",
                borderRadius: Math.min(5, rSm),
                backgroundColor: "rgba(255,255,255,0.06)",
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={l.included}
                onChange={(e) =>
                  setSvgModal((s) =>
                    s
                      ? {
                          ...s,
                          layers: s.layers.map((it, i) =>
                            i === idx
                              ? { ...it, included: e.target.checked }
                              : it
                          ),
                        }
                      : null
                  )
                }
                style={{ accentColor: accent, width: 15, height: 15 }}
              />
              <span
                style={{
                  width: 13,
                  height: 13,
                  borderRadius: 99,
                  backgroundColor: l.color,
                  border: "1px solid rgba(255,255,255,0.5)",
                }}
              />
              <span>{l.name}</span>
            </label>
          ))}
        </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            onClick={() => setSvgModal(null)}
            style={{
              height: 34,
              padding: "0 14px",
              borderRadius: rSm,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "transparent",
              color: "#CBD5E1",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {t("modal.cancel")}
          </button>
          <button
            type="button"
            onClick={confirmSvgImport}
            style={{
              height: 34,
              padding: "0 16px",
              borderRadius: rSm,
              border: "none",
              backgroundColor: accent,
              backgroundImage: ACCENT_GRADIENT,
              color: "#FFF",
              fontWeight: 700,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            {t("modal.svg.extrude")}
          </button>
        </div>
      </div>
    </div>
  )
}
