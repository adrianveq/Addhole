import * as React from "react"
import { useT } from "../../i18n/LanguageContext"
import { Z } from "../../styles/uiStyles"

export interface LoadingOverlayProps {
  loadingText: string
  showLoadingOverlay: boolean
  loadingProgress: number | null
  loadingStage: string
  accentBorder: string
  canCancel: boolean
  onCancel: () => void
}

/**
 * Isolated progress overlay so the 200 ms elapsed-time ticker never re-renders App.tsx.
 */
export const LoadingOverlay = React.memo(function LoadingOverlay({
  loadingText,
  showLoadingOverlay,
  loadingProgress,
  loadingStage,
  accentBorder,
  canCancel,
  onCancel,
}: LoadingOverlayProps) {
  const t = useT()
  const [elapsedSec, setElapsedSec] = React.useState(0)
  const startedAtRef = React.useRef<number>(0)

  React.useEffect(() => {
    if (!loadingText) {
      startedAtRef.current = 0
      setElapsedSec(0)
      return
    }
    if (!startedAtRef.current) {
      startedAtRef.current = performance.now()
    }
    const timer = window.setInterval(() => {
      if (!startedAtRef.current) return
      setElapsedSec((performance.now() - startedAtRef.current) / 1000)
    }, 200)
    return () => window.clearInterval(timer)
  }, [loadingText])

  if (!loadingText || !showLoadingOverlay) return null

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        backgroundColor: "rgba(26,32,40,0.78)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 700,
        fontSize: 14,
        zIndex: Z.overlay,
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div>{loadingText}</div>
      <div
        style={{
          width: 240,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 6,
        }}
      >
        <div
          style={{
            width: "100%",
            height: 6,
            borderRadius: 999,
            backgroundColor: "rgba(255,255,255,0.14)",
            overflow: "hidden",
          }}
        >
          {loadingProgress !== null ? (
            <div
              style={{
                width: `${Math.min(100, Math.max(0, Math.round(loadingProgress)))}%`,
                height: "100%",
                borderRadius: 999,
                backgroundColor: accentBorder,
                transition: "width 120ms ease-out",
              }}
            />
          ) : (
            <div
              className="addhole-progress-indeterminate"
              style={{ backgroundColor: accentBorder }}
            />
          )}
        </div>
        <div
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: "#94A3B8",
            fontVariantNumeric: "tabular-nums",
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          {loadingProgress !== null && (
            <span>{Math.min(100, Math.max(0, Math.round(loadingProgress)))}%</span>
          )}
          {loadingStage && <span style={{ opacity: 0.9 }}>{loadingStage}</span>}
          {elapsedSec >= 0.4 && (
            <span style={{ opacity: 0.7 }}>{elapsedSec.toFixed(1)}s</span>
          )}
        </div>
      </div>
      {canCancel && (
        <button
          type="button"
          onClick={onCancel}
          style={{
            padding: "6px 16px",
            borderRadius: 5,
            border: "1px solid rgba(255,255,255,0.3)",
            background: "rgba(255,255,255,0.12)",
            color: "#FFF",
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          {t("modal.cancel")}
        </button>
      )}
    </div>
  )
})
