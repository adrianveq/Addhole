import * as React from "react"
import {
  buildDiagnosticReport,
  recordDiagnosticError,
} from "../utils/diagnostics"
import { trackAppError } from "../utils/analytics"

import { getSavedLanguage, translate } from "../i18n/LanguageContext"
import type { TranslationKey } from "../i18n/translations"
import { clearAutosaveFromIdb } from "../utils/projectStorage"
import { UI_COLORS } from "../styles/uiStyles"

function tr(key: TranslationKey, fallback: string): string {
  try {
    return translate(getSavedLanguage(), key)
  } catch {
    return fallback
  }
}

interface ErrorBoundaryState {
  hasError: boolean
  message: string
  stack?: string
  copied: boolean
  clearing: boolean
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: "",
    stack: undefined,
    copied: false,
    clearing: false,
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error.",
      stack: error?.stack,
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("Addhole ErrorBoundary:", error)
    recordDiagnosticError("ErrorBoundary", error, {
      componentStack: info.componentStack?.slice(0, 1000),
    })
    trackAppError("crash")
  }

  handleCopyReport = () => {
    const report = buildDiagnosticReport({
      error: {
        message: this.state.message,
        stack: this.state.stack,
      },
    })
    navigator.clipboard
      ?.writeText(report)
      .then(() => {
        this.setState({ copied: true })
        window.setTimeout(() => this.setState({ copied: false }), 2000)
      })
      .catch(() => {})
  }

  handleClearAndReload = () => {
    if (this.state.clearing) return
    this.setState({ clearing: true })
    void clearAutosaveFromIdb().finally(() => {
      window.location.reload()
    })
  }

  render() {
    if (!this.state.hasError) return this.props.children
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          background: UI_COLORS.bg,
          color: UI_COLORS.text,
          padding: 24,
          textAlign: "center",
        }}
      >
        <h2 style={{ margin: 0, fontSize: 18 }}>
          {tr("errorBoundary.title", "Something went wrong")}
        </h2>
        <p style={{ margin: 0, fontSize: 13, color: "#94A3B8", maxWidth: 460 }}>
          {this.state.message}
        </p>
        <p style={{ margin: 0, fontSize: 12, color: UI_COLORS.textMuted, maxWidth: 460 }}>
          {tr(
            "errorBoundary.autosaveHint",
            "Your recent work is autosaved locally in your browser. Reloading should restore it."
          )}
        </p>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
          <button
            type="button"
            onClick={this.handleCopyReport}
            style={{
              padding: "8px 14px",
              borderRadius: 6,
              border: "1px solid rgba(255,255,255,0.18)",
              background: "rgba(255,255,255,0.06)",
              color: "#E2E8F0",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {this.state.copied
              ? tr("errorBoundary.copied", "Copied!")
              : tr("errorBoundary.copyDetails", "Copy error details")}
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: "8px 16px",
              borderRadius: 6,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "#10727F",
              color: "#FFFFFF",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {tr("errorBoundary.reload", "Reload Addhole")}
          </button>
          <button
            type="button"
            disabled={this.state.clearing}
            onClick={this.handleClearAndReload}
            style={{
              padding: "8px 14px",
              borderRadius: 6,
              border: "1px solid rgba(239,68,68,0.45)",
              background: "rgba(239,68,68,0.16)",
              color: "#FCA5A5",
              fontWeight: 600,
              cursor: this.state.clearing ? "wait" : "pointer",
              opacity: this.state.clearing ? 0.6 : 1,
            }}
          >
            {tr("errorBoundary.clearAndReload", "Clear autosave & reload")}
          </button>
        </div>
      </div>
    )
  }
}
