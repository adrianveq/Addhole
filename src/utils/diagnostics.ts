import { formatInt } from "./formatNumber"
import { APP_VERSION } from "../constants/editorConfig"

export interface DiagnosticEntry {
  time: string
  type: "event" | "error"
  name: string
  detail?: string
}

export interface DiagnosticSceneStats {
  objectCount: number
  triangleCount: number
  selectedCount: number
}

export type DiagnosticErrorSink = (
  error: unknown,
  context: Record<string, unknown>
) => void

const MAX_ENTRIES = 25
const entries: DiagnosticEntry[] = []
const sessionStartedAt = Date.now()
let gpuInfo = "unknown"
let errorSink: DiagnosticErrorSink | null = null
let sceneStatsProvider: (() => DiagnosticSceneStats) | null = null
let globalListenersInstalled = false

function pushEntry(entry: DiagnosticEntry): void {
  entries.push(entry)
  if (entries.length > MAX_ENTRIES) {
    entries.splice(0, entries.length - MAX_ENTRIES)
  }
}

function formatUptime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSec / 3600)
  const mins = Math.floor((totalSec % 3600) / 60)
  const secs = totalSec % 60
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`
  if (mins > 0) return `${mins}m ${secs}s`
  return `${secs}s`
}

export function setDiagnosticErrorSink(sink: DiagnosticErrorSink | null): void {
  errorSink = sink
}

export function setDiagnosticSceneStatsProvider(
  provider: (() => DiagnosticSceneStats) | null
): void {
  sceneStatsProvider = provider
}

export function recordDiagnosticEvent(name: string, detail?: string): void {
  pushEntry({
    time: new Date().toISOString(),
    type: "event",
    name,
    detail: detail ? detail.slice(0, 240) : undefined,
  })
}

export function recordDiagnosticError(
  name: string,
  error: unknown,
  context?: Record<string, unknown>
): void {
  const message =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === "string"
        ? error
        : String(error ?? "Unknown error")
  pushEntry({
    time: new Date().toISOString(),
    type: "error",
    name,
    detail: message.slice(0, 400),
  })
  if (errorSink) {
    try {
      errorSink(error, { source: name, appVersion: APP_VERSION, gpuInfo, ...context })
    } catch {
      // Never throw from diagnostic sinks
    }
  }
}

export function captureWebGLInfo(gl: WebGLRenderingContext | WebGL2RenderingContext): void {
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info")
    if (ext) {
      const renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)
      if (typeof renderer === "string" && renderer.trim()) {
        gpuInfo = renderer.trim().slice(0, 160)
        return
      }
    }
    const fallback = gl.getParameter(gl.RENDERER)
    if (typeof fallback === "string" && fallback.trim()) {
      gpuInfo = fallback.trim().slice(0, 160)
    }
  } catch {
    // Some browsers restrict WebGL renderer info
  }
}

export function installGlobalErrorListeners(): void {
  if (globalListenersInstalled || typeof window === "undefined") return
  globalListenersInstalled = true

  window.addEventListener("error", (event) => {
    recordDiagnosticError("window.error", event.error ?? event.message, {
      filename: event.filename || undefined,
      lineno: event.lineno || undefined,
      colno: event.colno || undefined,
    })
  })

  window.addEventListener("unhandledrejection", (event) => {
    recordDiagnosticError("window.unhandledrejection", event.reason)
  })
}

export function buildDiagnosticReport(options?: {
  note?: string
  uiLang?: string
  objectCount?: number
  error?: { message: string; stack?: string }
}): string {
  const isStandalone =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true)

  const nav =
    typeof navigator !== "undefined"
      ? (navigator as Navigator & { deviceMemory?: number })
      : null

  const swActive =
    typeof navigator !== "undefined" &&
    Boolean(navigator.serviceWorker?.controller)

  const lines: string[] = [
    `Addhole Diagnostic Report`,
    `Version: ${APP_VERSION}`,
    `Time: ${new Date().toISOString()}`,
    `Uptime: ${formatUptime(Date.now() - sessionStartedAt)}`,
    `Path: ${typeof window !== "undefined" ? window.location.pathname : "n/a"}`,
    `Viewport: ${typeof window !== "undefined" ? `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio || 1}x` : "n/a"}`,
    `PWA Standalone: ${isStandalone ? "yes" : "no"}`,
    `Online: ${nav ? (nav.onLine ? "yes" : "no") : "n/a"} | SW active: ${swActive ? "yes" : "no"}`,
    `UI Language: ${options?.uiLang || "n/a"} | Browser Language: ${nav ? nav.language : "n/a"}`,
    `Platform: ${nav ? nav.platform : "n/a"}`,
    `Hardware: ${nav?.hardwareConcurrency ? `${nav.hardwareConcurrency} cores` : "n/a"}${typeof nav?.deviceMemory === "number" ? `, ${nav.deviceMemory} GB RAM` : ""}`,
    `User-Agent: ${nav ? nav.userAgent : "n/a"}`,
    `GPU: ${gpuInfo}`,
  ]

  let stats: DiagnosticSceneStats | null = null
  if (sceneStatsProvider) {
    try {
      stats = sceneStatsProvider()
    } catch {
      stats = null
    }
  }
  if (stats) {
    lines.push(
      `Scene: ${stats.objectCount} objects, ${formatInt(stats.triangleCount)} tris, ${stats.selectedCount} selected`
    )
  } else if (typeof options?.objectCount === "number") {
    lines.push(`Scene objects: ${options.objectCount}`)
  }

  if (options?.note?.trim()) {
    lines.push("", "Note:", options.note.trim())
  }

  if (options?.error) {
    lines.push("", "Error:", options.error.message)
    if (options.error.stack) {
      lines.push(options.error.stack.slice(0, 1500))
    }
  }

  if (entries.length > 0) {
    lines.push("", "Recent events:")
    for (const entry of entries) {
      lines.push(
        `- [${entry.time}] ${entry.type.toUpperCase()} ${entry.name}${entry.detail ? `: ${entry.detail}` : ""}`
      )
    }
  }

  return lines.join("\n")
}
