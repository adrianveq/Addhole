import * as React from "react"
import { useT } from "../../i18n/LanguageContext"
import { Z } from "../../styles/uiStyles"

export interface AutosaveQuotaBannerProps {
  glass: React.CSSProperties
  rSm: number
  bottom: number
  onSaveProject: () => void
  onClose: () => void
}

export const AutosaveQuotaBanner = React.memo(function AutosaveQuotaBanner({
  glass,
  rSm,
  bottom,
  onSaveProject,
  onClose,
}: AutosaveQuotaBannerProps) {
  const t = useT()
  return (
    <div
      role="alert"
      className="addhole-mode-banner"
      style={{
        ...glass,
        position: "absolute",
        bottom,
        left: "50%",
        transform: "translateX(-50%)",
        borderColor: "rgba(239, 68, 68, 0.72)",
        backgroundColor: "rgba(38, 14, 14, 0.9)",
        borderRadius: rSm,
        padding: "6px 10px",
        display: "flex",
        alignItems: "center",
        gap: 8,
        fontSize: 12.5,
        zIndex: Z.banner,
        maxWidth: "calc(100vw - 16px)",
        width: "max-content",
        boxSizing: "border-box",
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
      }}
    >
      <span aria-hidden="true" style={{ color: "#FCA5A5", fontSize: 14, lineHeight: 1 }}>
        ⚠
      </span>
      <span style={{ color: "#FEE2E2", fontWeight: 600, minWidth: 0, lineHeight: 1.25 }}>
        {t("app.warn.autosaveQuota")}
      </span>
      <button
        type="button"
        onClick={onSaveProject}
        style={{
          height: 24,
          padding: "0 10px",
          borderRadius: 4,
          border: "1px solid rgba(248, 113, 113, 0.7)",
          backgroundColor: "#EF4444",
          color: "#FFFFFF",
          fontSize: 12,
          fontWeight: 700,
          cursor: "pointer",
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        {t("app.warn.autosaveQuotaSave")}
      </button>
      <button
        type="button"
        aria-label={t("modal.cancel")}
        onClick={onClose}
        style={{
          background: "transparent",
          border: "none",
          color: "#CBD5E1",
          fontSize: 16,
          lineHeight: 1,
          cursor: "pointer",
          padding: "0 2px",
        }}
      >
        ×
      </button>
    </div>
  )
})
