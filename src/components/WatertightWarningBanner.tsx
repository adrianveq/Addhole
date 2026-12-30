import * as React from "react"
import type { WatertightReport } from "../three/meshWatertight"
import { useT } from "../i18n/LanguageContext"

export interface WatertightWarningBannerProps {
  report: WatertightReport
  objectName: string
  busy: boolean
  glass: React.CSSProperties
  rSm: number
  hasOtherBottomBanner?: boolean
  onRepair: () => void
}

export function WatertightWarningBanner({
  report,
  objectName,
  busy,
  glass,
  rSm,
  hasOtherBottomBanner = false,
  onRepair,
}: WatertightWarningBannerProps) {
  const t = useT()

  const detail = t("watertight.detail", {
    open: report.openEdgeCount,
    nonManifold: report.nonManifoldEdgeCount,
    duplicates: report.duplicateTriCount,
    winding: report.windingMismatchCount,
  })

  return (
    <div
      role="alert"
      className={`addhole-mode-banner${hasOtherBottomBanner ? " addhole-mode-banner--stacked" : ""}`}
      title={`${objectName}: ${detail}`}
      style={{
        ...glass,
        position: "absolute",
        bottom: hasOtherBottomBanner ? 104 : 58,
        left: "50%",
        transform: "translateX(-50%)",
        borderColor: "rgba(245, 158, 11, 0.72)",
        backgroundColor: "rgba(28, 22, 12, 0.88)",
        borderRadius: rSm,
        padding: "7px 12px",
        display: "flex",
        alignItems: "center",
        gap: 10,
        fontSize: 12.5,
        zIndex: 19,
        maxWidth: "calc(100vw - 32px)",
        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.45)",
      }}
    >
      <span
        aria-hidden="true"
        style={{
          color: "#FBBF24",
          fontSize: 14,
          lineHeight: 1,
          flexShrink: 0,
        }}
      >
        ⚠
      </span>
      <span
        style={{
          color: "#FEF3C7",
          fontWeight: 600,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {t("watertight.warning")}
        <span
          style={{
            marginLeft: 6,
            fontSize: 11,
            fontWeight: 500,
            color: "#FCD34D",
            opacity: 0.9,
          }}
        >
          ({report.openEdgeCount > 0 ? `${t("watertight.shortOpen")}:${report.openEdgeCount}` : ""}
          {report.nonManifoldEdgeCount > 0
            ? `${report.openEdgeCount > 0 ? " " : ""}${t("watertight.shortNonManifold")}:${report.nonManifoldEdgeCount}`
            : ""}
          {report.windingMismatchCount > 0
            ? `${report.openEdgeCount > 0 || report.nonManifoldEdgeCount > 0 ? " " : ""}${t("watertight.shortWinding")}:${report.windingMismatchCount}`
            : ""}
          {report.duplicateTriCount > 0
            ? `${report.openEdgeCount > 0 || report.nonManifoldEdgeCount > 0 || report.windingMismatchCount > 0 ? " " : ""}${t("watertight.shortDuplicates")}:${report.duplicateTriCount}`
            : ""}
          )
        </span>
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={onRepair}
        style={{
          height: 24,
          padding: "0 10px",
          borderRadius: 4,
          border: "1px solid rgba(251, 191, 36, 0.65)",
          backgroundColor: busy ? "rgba(245, 158, 11, 0.25)" : "#F59E0B",
          color: busy ? "#FEF3C7" : "#111827",
          fontSize: 12,
          fontWeight: 700,
          cursor: busy ? "wait" : "pointer",
          whiteSpace: "nowrap",
          flexShrink: 0,
        }}
      >
        {busy ? t("watertight.repairing") : t("watertight.repair")}
      </button>
    </div>
  )
}
