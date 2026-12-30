import * as React from "react"
import {
  buildDiagnosticReport,
  recordDiagnosticError,
} from "../utils/diagnostics"
import { trackAppError } from "../utils/analytics"

interface ErrorBoundaryState {
  hasError: boolean
  message: string
  stack?: string
  copied: boolean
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
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error.",
      stack: error?.stack,
    }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("AddHole ErrorBoundary:", error)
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
          background: "#1A2028",
          color: "#F8FAFC",
          padding: 24,
          textAlign: "center",
        }}
      >
        <h2 style={{ margin: 0, fontSize: 18 }}>Something went wrong</h2>
        <p style={{ margin: 0, fontSize: 13, color: "#94A3B8", maxWidth: 460 }}>
          {this.state.message}
        </p>
        <p style={{ margin: 0, fontSize: 12, color: "#64748B", maxWidth: 460 }}>
          Your recent work is autosaved locally in your browser. Reloading should restore it.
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
            {this.state.copied ? "Copied!" : "Copy error details"}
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
            Reload Addhole
          </button>
        </div>
      </div>
    )
  }
}
