import * as React from "react"
import { useT } from "../../i18n/LanguageContext"
import { iconBtn, MODAL_WIDTH_LG, modalBackdrop } from "../../styles/uiStyles"
import { useIsPhoneLandscape } from "../../hooks/useViewportLayout"
import { Icon } from "../Icon"
import { ShortcutsTabContent } from "./ShortcutsTabContent"

export function ShortcutsModal({
  glass,
  radius,
  accentBorder,
  onClose,
}: {
  glass: React.CSSProperties
  radius: number
  accentBorder: string
  onClose: () => void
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
          maxWidth: MODAL_WIDTH_LG,
          maxHeight: isPhoneLandscape ? "calc(100dvh - 16px)" : "88dvh",
          boxSizing: "border-box",
          borderRadius: radius,
          padding: isPhoneLandscape ? "12px 14px" : 20,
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
            alignItems: "center",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Icon name="keyboard" size={18} />
            <span style={{ fontSize: 15, fontWeight: 700, color: "#F8FAFC" }}>
              {t("menu.shortcuts")}
            </span>
          </div>
          <button type="button" onClick={onClose} style={iconBtn("#94A3B8")}>
            <Icon name="x" size={16} />
          </button>
        </div>
        <ShortcutsTabContent accentBorder={accentBorder} />
      </div>
    </div>
  )
}
