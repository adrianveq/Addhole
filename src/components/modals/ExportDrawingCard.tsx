import * as React from "react"
import { useT } from "../../i18n/LanguageContext"
import type { SavedMeasurement, SceneObject } from "../../types/editor"
import { downloadBlob } from "../../utils/format"
import { trackAppError, trackExport } from "../../utils/analytics"
import type { ExportPartItem } from "../../utils/projectFileActions"
import { safeGetItem, safeSetItem } from "../../utils/safeStorage"
import type { DrawingOrientation } from "../../utils/technicalDrawingSheet"
import { Icon } from "../Icon"

const STORAGE_DRAWING_AUTHOR_KEY = "addhole.drawingAuthor"
const STORAGE_DRAWING_ORIENTATION_KEY = "addhole.drawingOrientation"

function readStoredDrawingOrientation(): DrawingOrientation {
  return safeGetItem(STORAGE_DRAWING_ORIENTATION_KEY) === "portrait"
    ? "portrait"
    : "landscape"
}

function initPreviewLoadingWindow(
  win: Window | null,
  heading: string,
  statusText: string,
  cancelLabel: string,
  onCancel: () => void
): void {
  if (!win) return
  try {
    const doc = win.document
    doc.open()
    doc.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${heading.replace(/[<>&"]/g, "")}</title>
<style>
  html,body{height:100%;margin:0;background:#1A2028;color:#F8FAFC;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:flex;align-items:center;justify-content:center}
  .card{width:min(360px,86vw);padding:22px 24px;border-radius:12px;background:#222933;border:1px solid rgba(255,255,255,.14);box-shadow:0 18px 48px rgba(0,0,0,.42);display:flex;flex-direction:column;gap:12px}
  .title{font-size:15px;font-weight:700;letter-spacing:.01em}
  .status{font-size:12.5px;color:#94A3B8;min-height:18px}
  .track{height:3px;width:100%;border-radius:999px;background:rgba(255,255,255,.12);overflow:hidden}
  .bar{width:38%;height:100%;border-radius:999px;background:#5399A2;animation:slide 1.25s cubic-bezier(.4,0,.2,1) infinite}
  .actions{display:flex;justify-content:flex-end;margin-top:2px}
  .cancel{height:30px;padding:0 14px;border-radius:6px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);color:#F8FAFC;font-size:12px;font-weight:600;cursor:pointer}
  .cancel:hover{background:rgba(255,255,255,.15)}
  @keyframes slide{0%{transform:translateX(-100%)}100%{transform:translateX(260%)}}
</style>
</head>
<body>
  <div class="card">
    <div id="ah-pdf-title" class="title"></div>
    <div id="ah-pdf-status" class="status"></div>
    <div class="track"><div class="bar"></div></div>
    <div class="actions"><button id="ah-pdf-cancel" type="button" class="cancel"></button></div>
  </div>
</body>
</html>`)
    doc.close()
    const titleEl = doc.getElementById("ah-pdf-title")
    if (titleEl) titleEl.textContent = heading
    const statusEl = doc.getElementById("ah-pdf-status")
    if (statusEl) statusEl.textContent = statusText
    const cancelBtn = doc.getElementById("ah-pdf-cancel")
    if (cancelBtn) {
      cancelBtn.textContent = cancelLabel
      cancelBtn.addEventListener("click", () => {
        onCancel()
      })
    }
  } catch {
    // Ignore cross-origin or blocked document writes
  }
}

function updatePreviewLoadingStatus(win: Window | null, text: string): void {
  if (!win || win.closed) return
  try {
    const el = win.document.getElementById("ah-pdf-status")
    if (el) el.textContent = text
  } catch {
    // Ignore if window navigated away or is inaccessible
  }
}

export interface ExportDrawingCardProps {
  activeRoots: SceneObject[]
  activeScope: "selected" | "all"
  objects: SceneObject[]
  measurements: SavedMeasurement[]
  lengthUnit: "mm" | "cm"
  plateName: string
  rSm: number
  isPhoneLandscape: boolean
  buildDrawingPartsTask: (rootIds: string[]) => {
    promise: Promise<ExportPartItem[]>
    cancel: () => void
  }
}

export function ExportDrawingCard({
  activeRoots,
  activeScope,
  objects,
  measurements,
  lengthUnit,
  plateName,
  rSm,
  isPhoneLandscape,
  buildDrawingPartsTask,
}: ExportDrawingCardProps) {
  const t = useT()

  const defaultDrawingTitle = React.useMemo(() => {
    if (activeRoots.length === 1) {
      return activeRoots[0].name.replace(/\.[^/.]+$/, "")
    }
    return plateName || "Adivi Addhole"
  }, [activeRoots, plateName])

  const [title, setTitle] = React.useState(defaultDrawingTitle)
  const [titleEdited, setTitleEdited] = React.useState(false)
  const [author, setAuthor] = React.useState(
    () => safeGetItem(STORAGE_DRAWING_AUTHOR_KEY) ?? ""
  )
  const [orientation, setOrientation] = React.useState<DrawingOrientation>(
    readStoredDrawingOrientation
  )
  const [busy, setBusy] = React.useState(false)
  const [progressText, setProgressText] = React.useState("")
  const [errorText, setErrorText] = React.useState("")

  const mountedRef = React.useRef(true)
  const activeCancelRef = React.useRef<(() => void) | null>(null)
  const abortControllerRef = React.useRef<AbortController | null>(null)
  const previewWinRef = React.useRef<Window | null>(null)

  const handleCancelGeneration = React.useCallback(() => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    activeCancelRef.current?.()
    activeCancelRef.current = null
    const win = previewWinRef.current
    previewWinRef.current = null
    if (win && !win.closed) {
      win.close()
    }
    if (mountedRef.current) {
      setBusy(false)
      setProgressText("")
    }
  }, [])

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      abortControllerRef.current?.abort()
      activeCancelRef.current?.()
      activeCancelRef.current = null
    }
  }, [])

  React.useEffect(() => {
    setTitleEdited(false)
  }, [activeScope])

  React.useEffect(() => {
    if (!titleEdited) {
      setTitle(defaultDrawingTitle)
    }
  }, [defaultDrawingTitle, titleEdited])

  const handleToggleOrientation = () => {
    setOrientation((prev) => {
      const next: DrawingOrientation =
        prev === "landscape" ? "portrait" : "landscape"
      safeSetItem(STORAGE_DRAWING_ORIENTATION_KEY, next)
      return next
    })
  }

  const handleAuthorChange = (next: string) => {
    setAuthor(next)
    safeSetItem(STORAGE_DRAWING_AUTHOR_KEY, next)
  }

  const runGeneratePdf = async (
    signal: AbortSignal,
    onStatus?: (text: string) => void
  ) => {
    const { generateTechnicalDrawingPdf } = await import(
      "../../utils/technicalDrawingExport"
    )
    return generateTechnicalDrawingPdf({
      roots: activeRoots,
      objects,
      measurements,
      title,
      titleEdited,
      defaultTitle: defaultDrawingTitle,
      author,
      orientation,
      lengthUnit,
      labels: {
        front: t("modal.drawing.front"),
        side: t("modal.drawing.side"),
        top: t("modal.drawing.top"),
        view3d: t("modal.drawing.view3d"),
        scale: t("modal.drawing.scale"),
        units: t("modal.drawing.units"),
        dimensions: t("modal.drawing.dimensions"),
        parts: t("modal.drawing.parts"),
        author: t("modal.drawing.author"),
        date: t("modal.drawing.date"),
        sheet: t("modal.drawing.sheet"),
        createdIn: t("modal.drawing.createdIn"),
        untitled: t("modal.drawing.untitled"),
      },
      buildPartsForRootIds: buildDrawingPartsTask,
      onTaskStarted: (cancel) => {
        activeCancelRef.current = cancel
      },
      signal,
      onProgress: (info) => {
        if (!mountedRef.current || signal.aborted) return
        const text =
          info.stage === "prepare"
            ? t("modal.drawing.progressPrepare", {
                current: info.current,
                total: info.total,
              })
            : info.stage === "render"
              ? t("modal.drawing.progressRender", {
                  current: info.current,
                  total: info.total,
                })
              : t("modal.drawing.progressPdf")
        setProgressText(text)
        onStatus?.(text)
      },
    })
  }

  const handlePreviewPdf = async () => {
    if (activeRoots.length === 0 || busy) return
    const controller = new AbortController()
    abortControllerRef.current = controller
    const previewWin = window.open("", "_blank")
    if (previewWin) {
      try { previewWin.opener = null } catch { /* ignore */ }
    }
    previewWinRef.current = previewWin
    const initialStatus = t("modal.drawing.progressPrepare", {
      current: 1,
      total: activeRoots.length,
    })
    initPreviewLoadingWindow(
      previewWin,
      t("modal.export.drawingDesc"),
      initialStatus,
      t("modal.cancel"),
      handleCancelGeneration
    )
    setErrorText("")
    setBusy(true)
    setProgressText(initialStatus)
    try {
      const result = await runGeneratePdf(controller.signal, (text) => {
        updatePreviewLoadingStatus(previewWin, text)
      })
      if (!result || !mountedRef.current || controller.signal.aborted) {
        if (previewWin && !previewWin.closed) previewWin.close()
        return
      }
      const url = URL.createObjectURL(result.blob)
      if (previewWin && !previewWin.closed) {
        previewWin.location.href = url
      } else {
        downloadBlob(result.blob, result.filename)
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
    } catch (err) {
      if (previewWin && !previewWin.closed) previewWin.close()
      if (err instanceof Error && err.name === "AbortError") return
      console.error(err)
      if (mountedRef.current) {
        setErrorText(
          err instanceof Error ? err.message : t("modal.drawing.renderError")
        )
      }
    } finally {
      if (previewWinRef.current === previewWin) previewWinRef.current = null
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
      activeCancelRef.current = null
      if (mountedRef.current) {
        setBusy(false)
        setProgressText("")
      }
    }
  }

  const handleDownloadPdf = async () => {
    if (activeRoots.length === 0 || busy) return
    const controller = new AbortController()
    abortControllerRef.current = controller
    setBusy(true)
    setErrorText("")
    setProgressText(
      t("modal.drawing.progressPrepare", {
        current: 1,
        total: activeRoots.length,
      })
    )
    try {
      const result = await runGeneratePdf(controller.signal)
      if (!result || !mountedRef.current || controller.signal.aborted) return
      downloadBlob(result.blob, result.filename)
      trackExport("pdf_drawing", { multi: activeRoots.length > 1 })
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return
      trackAppError("export_fail")
      console.error(err)
      if (mountedRef.current) {
        setErrorText(
          err instanceof Error ? err.message : t("modal.drawing.renderError")
        )
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
      activeCancelRef.current = null
      if (mountedRef.current) {
        setBusy(false)
        setProgressText("")
      }
    }
  }

  const disabled = activeRoots.length === 0
  const actionDisabled = disabled || busy

  const iconBtnStyle = (color: string): React.CSSProperties => ({
    width: 30,
    height: 30,
    borderRadius: Math.max(4, rSm - 1),
    border: "1px solid rgba(255,255,255,0.16)",
    background: "rgba(255,255,255,0.05)",
    color,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 0,
    cursor: actionDisabled ? "not-allowed" : "pointer",
    opacity: busy ? 0.5 : 1,
  })

  const inputStyle: React.CSSProperties = {
    minWidth: 0,
    height: 28,
    padding: "0 8px",
    borderRadius: Math.max(4, rSm - 1),
    border: "1px solid rgba(255,255,255,0.14)",
    backgroundColor: "#121923",
    color: "#F8FAFC",
    fontSize: 11.5,
    outline: "none",
  }

  const orientTooltip =
    orientation === "landscape"
      ? t("modal.drawing.orientLandscape")
      : t("modal.drawing.orientPortrait")

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 11.5, fontWeight: 600, color: "#94A3B8" }}>
        {t("modal.export.docsSection")}
      </span>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 8,
          padding: isPhoneLandscape ? "7px 10px" : "9px 12px",
          borderRadius: rSm,
          border: "1px solid rgba(255,255,255,0.12)",
          background: "rgba(255,255,255,0.03)",
          color: "#F8FAFC",
          opacity: disabled ? 0.45 : 1,
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            minWidth: 0,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>
              {t("modal.export.drawingLabel")}
            </span>
            <span
              style={{
                fontSize: 11.5,
                color: busy ? "#5EEAD4" : "#94A3B8",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {busy
                ? progressText || t("modal.drawing.progressPdf")
                : t("modal.export.drawingDesc")}
            </span>
          </div>
          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              disabled={actionDisabled}
              title={orientTooltip}
              aria-label={orientTooltip}
              onClick={handleToggleOrientation}
              style={iconBtnStyle("#CBD5E1")}
            >
              <Icon
                name={orientation === "landscape" ? "pageLandscape" : "pagePortrait"}
                size={16}
              />
            </button>
            <button
              type="button"
              disabled={actionDisabled}
              title={t("modal.drawing.previewBtn")}
              aria-label={t("modal.drawing.previewBtn")}
              onClick={() => void handlePreviewPdf()}
              style={iconBtnStyle("#CBD5E1")}
            >
              <Icon name="eye" size={16} />
            </button>
            <button
              type="button"
              disabled={actionDisabled}
              title={t("modal.drawing.downloadPdfBtn")}
              aria-label={t("modal.drawing.downloadPdfBtn")}
              onClick={() => void handleDownloadPdf()}
              style={iconBtnStyle("#F8FAFC")}
            >
              <Icon name="download" size={16} />
            </button>
          </div>
        </div>

        {errorText && !busy && (
          <div style={{ fontSize: 11.5, color: "#FCA5A5", lineHeight: 1.4 }}>
            {errorText}
          </div>
        )}

        {busy && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <div
              role="progressbar"
              aria-label={progressText || t("modal.drawing.progressPdf")}
              style={{
                flex: 1,
                height: 3,
                borderRadius: 999,
                background: "rgba(255,255,255,0.12)",
                overflow: "hidden",
              }}
            >
              <div
                className="addhole-progress-indeterminate"
                style={{ background: "#5399A2" }}
              />
            </div>
            <button
              type="button"
              onClick={handleCancelGeneration}
              style={{
                height: 22,
                padding: "0 8px",
                borderRadius: Math.max(4, rSm - 2),
                border: "1px solid rgba(255,255,255,0.18)",
                background: "rgba(255,255,255,0.08)",
                color: "#F8FAFC",
                fontSize: 11,
                fontWeight: 600,
                cursor: "pointer",
                flexShrink: 0,
              }}
            >
              {t("modal.cancel")}
            </button>
          </div>
        )}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 6,
            paddingTop: 8,
            borderTop: "1px solid rgba(255,255,255,0.08)",
          }}
        >
          <input
            type="text"
            disabled={disabled}
            value={title}
            onChange={(e) => {
              setTitleEdited(true)
              setTitle(e.target.value)
            }}
            placeholder={t("modal.drawing.namePlaceholder")}
            aria-label={t("modal.drawing.namePlaceholder")}
            style={inputStyle}
          />
          <input
            type="text"
            disabled={disabled}
            value={author}
            onChange={(e) => handleAuthorChange(e.target.value)}
            placeholder={t("modal.drawing.authorPlaceholder")}
            aria-label={t("modal.drawing.authorPlaceholder")}
            style={inputStyle}
          />
        </div>
      </div>
    </div>
  )
}
