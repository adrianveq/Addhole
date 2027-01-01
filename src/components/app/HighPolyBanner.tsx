import { formatInt } from "../../utils/format"
import * as React from "react"
import { useT } from "../../i18n/LanguageContext"
import { Z } from "../../styles/uiStyles"

export interface HighPolyBannerProps {
  triangles: number
  busy: boolean
  glass: React.CSSProperties
  rSm: number
  bottom: number
  onReduce: () => void
  onClose: () => void
}

export const HighPolyBanner = React.memo(function HighPolyBanner({
  triangles,
  busy,
  glass,
  rSm,
  bottom,
  onReduce,
  onClose,
}: HighPolyBannerProps) {
  const t = useT()
  return (
    <div
      role="status"
      className="addhole-mode-banner"
      style={{
        ...glass,
        position: "absolute",
        bottom,
        left: "50%",
        transform: "translateX(-50%)",
        borderColor: "rgba(245, 158, 11, 0.72)",
        backgroundColor: "rgba(28, 22, 12, 0.88)",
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
      <span aria-hidden="true" style={{ color: "#FBBF24", fontSize: 14, lineHeight: 1 }}>⚠</span>      <span style={{ color: "#FEF3C7", fontWeight: 600, minWidth: 0, lineHeight: 1.25 }}>
        {t("highPoly.warning", { count: formatInt(triangles) })}
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={onReduce}
        style={{
          height: 24,
          padding: "0 10px",
          borderRadius: 4,
          border: "1px solid rgba(251, 191, 36, 0.65)",
          backgroundColor: busy ? "rgba(245, 158, 11, 0.25)" : "#F59E0B",
          color: "#111827",
          fontSize: 12,
          fontWeight: 700,
          cursor: busy ? "wait" : "pointer",
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        {t("highPoly.reduce")}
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
