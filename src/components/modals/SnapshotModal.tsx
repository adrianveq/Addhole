import * as React from "react"
import { SnapAction } from "../../types/editor"
import { ACCENT_GRADIENT, iconBtn, MODAL_WIDTH_MD, MODAL_WIDTH_SM, modalBackdrop } from "../../styles/uiStyles"
import { useT } from "../../i18n/LanguageContext"
import { Icon } from "../Icon"
import { useIsPhoneLandscape } from "../../hooks/useViewportLayout"

export function SnapshotModal({
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  onClose,
  snapIncludeModel,
  setSnapIncludeModel,
  snapIncludePlate,
  setSnapIncludePlate,
  snapIncludeBg,
  setSnapIncludeBg,
  snapAction,
  setSnapAction,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  onClose: () => void
  snapIncludeModel: boolean
  setSnapIncludeModel: React.Dispatch<React.SetStateAction<boolean>>
  snapIncludePlate: boolean
  setSnapIncludePlate: React.Dispatch<React.SetStateAction<boolean>>
  snapIncludeBg: boolean
  setSnapIncludeBg: React.Dispatch<React.SetStateAction<boolean>>
  snapAction: SnapAction
  setSnapAction: React.Dispatch<React.SetStateAction<SnapAction>>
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
          maxWidth: isPhoneLandscape ? MODAL_WIDTH_MD : MODAL_WIDTH_SM,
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
          <strong style={{ fontSize: 15 }}>{t("menu.snapshotSettings")}</strong>
          <button type="button" onClick={onClose} style={iconBtn("#94A3B8")}>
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
                  alignItems: "start",
                }
              : {
                  display: "flex",
                  flexDirection: "column",
                  gap: 14,
                }
          }
        >
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <span
            style={{
              fontSize: 11.5,
              color: "#94A3B8",
              fontWeight: 700,
            }}
          >
            {t("modal.snap.include")}
          </span>
          {[
            {
              label: t("modal.snap.model"),
              val: snapIncludeModel,
              set: setSnapIncludeModel,
            },
            {
              label: t("modal.snap.plate"),
              val: snapIncludePlate,
              set: setSnapIncludePlate,
            },
            {
              label: t("modal.snap.bg"),
              val: snapIncludeBg,
              set: setSnapIncludeBg,
            },
          ].map((item) => (
            <label
              key={item.label}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "6px 8px",
                borderRadius: rSm,
                backgroundColor: "rgba(255,255,255,0.05)",
                fontSize: 12.5,
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={item.val}
                onChange={(e) => item.set(e.target.checked)}
                style={{
                  accentColor: accent,
                  width: 15,
                  height: 15,
                  cursor: "pointer",
                }}
              />
              <span>{item.label}</span>
            </label>
          ))}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span
            style={{
              fontSize: 11.5,
              color: "#94A3B8",
              fontWeight: 700,
            }}
          >
            {t("modal.snap.defaultAction")}
          </span>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 6,
            }}
          >
            {(["clipboard", "file"] as const).map((act) => (
              <button
                key={act}
                type="button"
                onClick={() => setSnapAction(act)}
                style={{
                  height: 30,
                  borderRadius: rSm,
                  border: `1px solid ${snapAction === act ? accentBorder : "rgba(255,255,255,0.14)"}`,
                  backgroundColor:
                    snapAction === act ? accent : "rgba(255,255,255,0.06)",
                  color: "#FFF",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {act === "clipboard"
                  ? t("modal.snap.copyClipboard")
                  : t("modal.snap.savePng")}
              </button>
            ))}
          </div>
        </div>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", flexShrink: 0 }}>
          <button
            type="button"
            onClick={onClose}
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
            Done
          </button>
        </div>
      </div>
    </div>
  )
}
