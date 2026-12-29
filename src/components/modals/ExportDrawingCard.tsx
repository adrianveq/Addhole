import * as React from "react"
import { useT } from "../../i18n/LanguageContext"
import type { SavedMeasurement, SceneObject } from "../../types/editor"
import { downloadBlob } from "../../utils/format"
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

  const mountedRef = React.useRef(true)
  const activeCancelRef = React.useRef<(() => void) | null>(null)

  React.useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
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

  const runGeneratePdf = async () => {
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
      onProgress: (info) => {
        if (!mountedRef.current) return
        if (info.stage === "prepare") {
          setProgressText(
            t("modal.drawing.progressPrepare", {
              current: info.current,
              total: info.total,
            })
          )
        } else if (info.stage === "render") {
          setProgressText(
            t("modal.drawing.progressRender", {
              current: info.current,
              total: info.total,
            })
          )
        } else {
          setProgressText(t("modal.drawing.progressPdf"))
        }
      },
    })
  }

  const handlePreviewPdf = async () => {
    if (activeRoots.length === 0 || busy) return
    const previewWin = window.open("", "_blank")
    setBusy(true)
    try {
      const result = await runGeneratePdf()
      if (!result || !mountedRef.current) {
        previewWin?.close()
        return
      }
      const url = URL.createObjectURL(result.blob)
      if (previewWin) {
        previewWin.location.href = url
      } else {
        const a = document.createElement("a")
        a.href = url
        a.target = "_blank"
        a.rel = "noopener noreferrer"
        a.click()
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000)
    } catch (err) {
      previewWin?.close()
      if (err instanceof Error && err.name === "AbortError") return
      console.error(err)
      alert(
        err instanceof Error ? err.message : t("modal.drawing.renderError")
      )
    } finally {
      activeCancelRef.current = null
      if (mountedRef.current) {
        setBusy(false)
        setProgressText("")
      }
    }
  }

  const handleDownloadPdf = async () => {
    if (activeRoots.length === 0 || busy) return
    setBusy(true)
    try {
      const result = await runGeneratePdf()
      if (!result || !mountedRef.current) return
      downloadBlob(result.blob, result.filename)
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return
      console.error(err)
      alert(
        err instanceof Error ? err.message : t("modal.drawing.renderError")
      )
    } finally {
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

        {busy && (
          <div
            role="progressbar"
            aria-label={progressText || t("modal.drawing.progressPdf")}
            style={{
              height: 2,
              width: "100%",
              borderRadius: 999,
              background: "rgba(255,255,255,0.08)",
              overflow: "hidden",
            }}
          >
            <div
              className="addhole-progress-indeterminate"
              style={{ background: "#14B8A6" }}
            />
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
