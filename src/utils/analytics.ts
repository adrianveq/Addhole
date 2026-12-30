import { setDiagnosticErrorSink } from "./diagnostics"
import { safeGetItem, safeRemoveItem, safeSetItem } from "./safeStorage"

export const ANALYTICS_OPTOUT_KEY = "addhole_analytics_optout"
export const UMAMI_DISABLED_KEY = "umami.disabled"

const UMAMI_SCRIPT_ID = "addhole-umami-script"
const MAX_ERROR_EVENTS_PER_SESSION = 5

export type DurationBucket = "<30s" | "30s-2m" | "2m-10m" | "10m-30m" | ">30m"
export type FileSizeBucket = "<100kb" | "100kb-1mb" | "1mb-10mb" | ">10mb"
export type ExportAnalyticsFormat =
  | "stl"
  | "stl_zip"
  | "3mf"
  | "obj"
  | "glb"
  | "pdf_drawing"
export type ImportAnalyticsFormat =
  | "stl"
  | "3mf"
  | "obj"
  | "glb"
  | "step"
  | "svg"
  | "image"
  | "aho"
  | "ref_model"
export type AppErrorAnalyticsKind =
  | "crash"
  | "webgl_lost"
  | "export_fail"
  | "import_fail"
  | "quota"
  | "runtime"

export type AnalyticsPayloadValue = string | number | boolean
export type AnalyticsPayload = Record<string, AnalyticsPayloadValue>

interface UmamiTracker {
  track: (eventName?: string, eventData?: AnalyticsPayload) => void
}

declare global {
  interface Window {
    umami?: UmamiTracker
  }
}

let initialized = false
let scriptInjected = false
let sessionStartedAt = Date.now()
let sessionEngaged = false
let sessionFlushed = false
let errorEventsSent = 0
const usedTools = new Set<string>()

export function getDurationBucket(ms: number): DurationBucket {
  if (!Number.isFinite(ms) || ms < 30_000) return "<30s"
  if (ms < 120_000) return "30s-2m"
  if (ms < 600_000) return "2m-10m"
  if (ms < 1_800_000) return "10m-30m"
  return ">30m"
}

export function getFileSizeBucket(sizeBytes: number): FileSizeBucket {
  if (!Number.isFinite(sizeBytes) || sizeBytes < 100 * 1024) return "<100kb"
  if (sizeBytes < 1024 * 1024) return "100kb-1mb"
  if (sizeBytes < 10 * 1024 * 1024) return "1mb-10mb"
  return ">10mb"
}

export function isLocalAnalyticsHost(
  hostname: string,
  protocol?: string
): boolean {
  if (protocol === "file:") return true
  const host = hostname.trim().toLowerCase()
  if (!host) return true
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "[::1]" ||
    host === "::1" ||
    host.endsWith(".local")
  ) {
    return true
  }
  return false
}

export function isAnalyticsEnabled(): boolean {
  return safeGetItem(ANALYTICS_OPTOUT_KEY) !== "1"
}

function canSendInCurrentEnv(): boolean {
  if (typeof window === "undefined") return false
  if (!isAnalyticsEnabled()) return false
  return !isLocalAnalyticsHost(window.location.hostname, window.location.protocol)
}

function getUmamiWebsiteId(): string {
  const raw = import.meta.env.VITE_UMAMI_WEBSITE_ID
  return typeof raw === "string" ? raw.trim() : ""
}

function injectUmamiScript(): void {
  if (scriptInjected) return
  if (typeof document === "undefined" || typeof window === "undefined") return
  if (!canSendInCurrentEnv()) return
  const websiteId = getUmamiWebsiteId()
  if (!websiteId) return
  if (document.getElementById(UMAMI_SCRIPT_ID)) {
    scriptInjected = true
    return
  }
  const script = document.createElement("script")
  script.id = UMAMI_SCRIPT_ID
  script.defer = true
  script.src = "/u/script.js"
  script.setAttribute("data-website-id", websiteId)
  script.setAttribute("data-host-url", `${window.location.origin}/u`)
  script.setAttribute("data-do-not-track", "true")
  document.head.appendChild(script)
  scriptInjected = true
}

export function setAnalyticsEnabled(enabled: boolean): void {
  if (enabled) {
    safeRemoveItem(ANALYTICS_OPTOUT_KEY)
    safeRemoveItem(UMAMI_DISABLED_KEY)
    injectUmamiScript()
  } else {
    safeSetItem(ANALYTICS_OPTOUT_KEY, "1")
    safeSetItem(UMAMI_DISABLED_KEY, "1")
  }
}

export function trackEvent(name: string, data?: AnalyticsPayload): void {
  if (!canSendInCurrentEnv()) return
  try {
    window.umami?.track(name, data)
  } catch {
    // Never throw or interrupt editor flows from analytics
  }
}

export function trackExport(
  format: ExportAnalyticsFormat,
  meta: { multi: boolean }
): void {
  sessionEngaged = true
  trackEvent("export", { format, multi: meta.multi })
}

export function trackImport(
  format: ImportAnalyticsFormat,
  sizeBytes?: number
): void {
  sessionEngaged = true
  if (typeof sizeBytes === "number" && Number.isFinite(sizeBytes) && sizeBytes > 0) {
    trackEvent("import", { format, size: getFileSizeBucket(sizeBytes) })
    return
  }
  trackEvent("import", { format })
}

export function trackToolUsed(tool: string): void {
  const normalized = tool.trim().toLowerCase()
  if (!normalized) return
  sessionEngaged = true
  if (usedTools.has(normalized)) return
  usedTools.add(normalized)
  trackEvent("tool_used", { tool: normalized })
}

export function trackProjectSave(): void {
  sessionEngaged = true
  trackEvent("project_save", { format: "aho" })
}

export function trackPlatePreset(
  type: "fdm" | "resin" | "custom" | "special"
): void {
  trackEvent("plate_preset", { type })
}

export function trackAppError(kind: AppErrorAnalyticsKind): void {
  if (errorEventsSent >= MAX_ERROR_EVENTS_PER_SESSION) return
  if (!canSendInCurrentEnv()) return
  errorEventsSent += 1
  trackEvent("app_error", { kind })
}

function flushSessionDuration(): void {
  if (sessionFlushed) return
  if (!canSendInCurrentEnv()) return
  sessionFlushed = true
  trackEvent("session_duration", {
    bucket: getDurationBucket(Date.now() - sessionStartedAt),
    engaged: sessionEngaged,
  })
}

export function initAnalytics(): void {
  if (initialized || typeof window === "undefined") return
  initialized = true
  sessionStartedAt = Date.now()
  sessionFlushed = false
  sessionEngaged = false

  if (isAnalyticsEnabled()) {
    safeRemoveItem(UMAMI_DISABLED_KEY)
    injectUmamiScript()
  } else {
    safeSetItem(UMAMI_DISABLED_KEY, "1")
  }

  setDiagnosticErrorSink((_error, context) => {
    const source = typeof context?.source === "string" ? context.source : ""
    // ErrorBoundary reports its own "crash" event directly to avoid double counting.
    if (source === "ErrorBoundary") return
    trackAppError(source === "webgl.contextlost" ? "webgl_lost" : "runtime")
  })

  window.addEventListener("appinstalled", () => {
    trackEvent("pwa_install")
  })

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        flushSessionDuration()
      }
    })
  }
  window.addEventListener("pagehide", () => {
    flushSessionDuration()
  })
}

export function __resetAnalyticsStateForTests(): void {
  initialized = false
  scriptInjected = false
  sessionStartedAt = Date.now()
  sessionEngaged = false
  sessionFlushed = false
  errorEventsSent = 0
  usedTools.clear()
}
