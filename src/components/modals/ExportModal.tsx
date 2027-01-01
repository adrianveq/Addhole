import * as React from "react"
import { createPortal } from "react-dom"
import * as THREE from "three"
import { SavedMeasurement, SceneObject } from "../../types/editor"
import {
  EXPORT_MATERIALS,
  ExportFormat,
  ExportMaterialId,
  computeExportVolumeStats,
} from "../../utils/exportVolume"
import { safeGetItemWithLegacy, safeSetItem } from "../../utils/safeStorage"
import type { ExportPartItem } from "../../utils/projectFileActions"
import { MODAL_WIDTH_LG, MODAL_WIDTH_MD, modalBackdrop, Z } from "../../styles/uiStyles"
import { useT } from "../../i18n/LanguageContext"
import { Icon } from "../Icon"
import { PrintFriendlyBadge } from "../PrintFriendlyBadge"
import { useIsPhoneLandscape } from "../../hooks/useViewportLayout"
import { ExportDrawingCard } from "./ExportDrawingCard"

const STORAGE_FORMAT_KEY = "addhole.exportFormat"
const LEGACY_STORAGE_FORMAT_KEY = "adivi.exportFormat"
const STORAGE_MATERIAL_KEY = "addhole.exportMaterial"
const LEGACY_STORAGE_MATERIAL_KEY = "adivi.exportMaterial"
const SHOW_EXPORT_VOLUME_PANEL = false

function readStoredFormat(): ExportFormat {
  const raw = safeGetItemWithLegacy(STORAGE_FORMAT_KEY, LEGACY_STORAGE_FORMAT_KEY)
  return raw === "3mf" || raw === "zip" || raw === "obj" || raw === "glb"
    ? raw
    : "stl"
}

function readStoredMaterial(): ExportMaterialId {
  const raw = safeGetItemWithLegacy(STORAGE_MATERIAL_KEY, LEGACY_STORAGE_MATERIAL_KEY)
  return EXPORT_MATERIALS.some((m) => m.id === raw)
    ? (raw as ExportMaterialId)
    : "plastic"
}

function formatVolume(cm3: number): string {
  if (cm3 >= 100) return `${cm3.toFixed(1)} cm³`
  if (cm3 >= 1) return `${cm3.toFixed(2)} cm³`
  return `${cm3.toFixed(3)} cm³`
}

function formatWeight(grams: number): string {
  if (grams >= 1000) return `${(grams / 1000).toFixed(2)} kg`
  if (grams >= 100) return `${grams.toFixed(0)} g`
  if (grams >= 1) return `${grams.toFixed(1)} g`
  return `${grams.toFixed(2)} g`
}

function ExportMaterialPicker({
  value,
  rSm,
  onChange,
}: {
  value: ExportMaterialId
  rSm: number
  onChange: (next: ExportMaterialId) => void
}) {
  const t = useT()
  const [open, setOpen] = React.useState(false)
  const [menuRect, setMenuRect] = React.useState<{
    top?: number
    bottom?: number
    left: number
    width: number
    maxHeight: number
  } | null>(null)
  const rootRef = React.useRef<HTMLDivElement>(null)
  const menuRef = React.useRef<HTMLDivElement>(null)

  const measureMenuRect = React.useCallback(() => {
    const rect = rootRef.current?.getBoundingClientRect()
    if (!rect) return null
    const spaceBelow = window.innerHeight - rect.bottom - 8
    const spaceAbove = rect.top - 8
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow
    const width = Math.max(rect.width, 160)
    const left = Math.min(rect.left, Math.max(8, window.innerWidth - width - 8))
    return {
      top: openUp ? undefined : rect.bottom + 4,
      bottom: openUp ? window.innerHeight - rect.top + 4 : undefined,
      left,
      width,
      maxHeight: Math.min(340, Math.max(80, openUp ? spaceAbove : spaceBelow)),
    }
  }, [])

  React.useEffect(() => {
    if (!open) return
    const updateRect = () => {
      const next = measureMenuRect()
      if (next) setMenuRect(next)
    }
    window.addEventListener("resize", updateRect)
    return () => window.removeEventListener("resize", updateRect)
  }, [open, measureMenuRect])

  React.useEffect(() => {
    if (!open) return
    const close = (event: PointerEvent) => {
      const target = event.target as Node
      if (
        !rootRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setOpen(false)
      }
    }
    window.addEventListener("pointerdown", close)
    return () => window.removeEventListener("pointerdown", close)
  }, [open])

  const active =
    EXPORT_MATERIALS.find((m) => m.id === value) ?? EXPORT_MATERIALS[0]

  return (
    <div ref={rootRef} style={{ position: "relative", minWidth: 140 }}>
      <button
        id="export-material-select"
        type="button"
        className="addhole-text-font-picker-trigger"
        aria-expanded={open}
        aria-haspopup="listbox"
        onClick={() => {
          if (open) {
            setOpen(false)
          } else {
            const next = measureMenuRect()
            if (next) setMenuRect(next)
            setOpen(true)
          }
        }}
        style={{
          width: "100%",
          height: 30,
          borderRadius: Math.max(4, rSm - 1),
          border: "1px solid rgba(255,255,255,0.16)",
          backgroundColor: "#121923",
          color: "#F8FAFC",
          fontSize: 12,
          textAlign: "left",
          padding: "0 8px 0 10px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          cursor: "pointer",
        }}
      >
        <span
          style={{
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {t(active.labelKey)}
        </span>
        <Icon name="chevron-down" size={12} />
      </button>
      {open &&
        menuRect &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            className="addhole-text-font-picker-menu"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              top: menuRect.top,
              bottom: menuRect.bottom,
              left: menuRect.left,
              width: menuRect.width,
              zIndex: Z.popover,
              padding: 4,
              borderRadius: rSm,
              border: "1px solid rgba(255,255,255,0.14)",
              backgroundColor: "#121923",
              boxShadow: "0 8px 24px rgba(0,0,0,0.45)",
              display: "flex",
              flexDirection: "column",
              gap: 3,
              maxHeight: menuRect.maxHeight,
              overflowY: "auto",
            }}
          >
            {EXPORT_MATERIALS.map((mat) => {
              const isSelected = mat.id === value
              return (
                <button
                  key={mat.id}
                  type="button"
                  className="addhole-text-font-picker-option"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    setOpen(false)
                    onChange(mat.id)
                  }}
                  style={{
                    height: 30,
                    flexShrink: 0,
                    borderRadius: Math.max(4, rSm - 1),
                    border: isSelected
                      ? "1px solid rgba(94, 234, 212, 0.55)"
                      : "1px solid transparent",
                    background: isSelected
                      ? "rgba(13,148,136,0.22)"
                      : "rgba(255,255,255,0.04)",
                    color: "#F8FAFC",
                    fontSize: 12,
                    fontWeight: 400,
                    textAlign: "left",
                    padding: "0 10px",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                  }}
                >
                  {t(mat.labelKey)}
                </button>
              )
            })}
          </div>,
          document.body
        )}
    </div>
  )
}

export interface ExportModalProps {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  objects: SceneObject[]
  selectedIds: string[]
  assemblyCsgCacheRef: React.MutableRefObject<
    Map<
      string,
      { sig: string; geometry: THREE.BufferGeometry; partCount: number }
    >
  >
  getExportRoots: (selectedOnly: boolean) => SceneObject[]
  measurements: SavedMeasurement[]
  lengthUnit: "mm" | "cm"
  plateName: string
  buildDrawingPartsTask: (rootIds: string[]) => {
    promise: Promise<ExportPartItem[]>
    cancel: () => void
  }
  onClose: () => void
  onConfirmExport: (format: ExportFormat, scope: "selected" | "all") => void
}

export function ExportModal({
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  objects,
  selectedIds,
  assemblyCsgCacheRef,
  getExportRoots,
  measurements,
  lengthUnit,
  plateName,
  buildDrawingPartsTask,
  onClose,
  onConfirmExport,
}: ExportModalProps) {
  const t = useT()
  const isPhoneLandscape = useIsPhoneLandscape()
  const [format, setFormat] = React.useState<ExportFormat>(readStoredFormat)
  const [materialId, setMaterialId] =
    React.useState<ExportMaterialId>(readStoredMaterial)

  const selectedRoots = React.useMemo(
    () => (selectedIds.length > 0 ? getExportRoots(true) : []),
    [selectedIds.length, getExportRoots]
  )
  const allRoots = React.useMemo(() => getExportRoots(false), [getExportRoots])
  const hasPartialSelection =
    selectedRoots.length > 0 && selectedRoots.length < allRoots.length
  const [scope, setScope] = React.useState<"selected" | "all">(
    selectedRoots.length > 0 ? "selected" : "all"
  )

  const activeScope: "selected" | "all" =
    scope === "selected" && selectedRoots.length > 0 ? "selected" : "all"
  const activeRoots = activeScope === "selected" ? selectedRoots : allRoots

  const stats = React.useMemo(
    () =>
      SHOW_EXPORT_VOLUME_PANEL
        ? computeExportVolumeStats(objects, activeRoots, assemblyCsgCacheRef.current)
        : null,
    [objects, activeRoots, assemblyCsgCacheRef]
  )

  const activeMaterial =
    EXPORT_MATERIALS.find((m) => m.id === materialId) ?? EXPORT_MATERIALS[0]
  const estimatedGrams = (stats?.volumeCm3 ?? 0) * activeMaterial.densityGPerCm3

  const handleSelectFormat = (next: ExportFormat) => {
    setFormat(next)
    safeSetItem(STORAGE_FORMAT_KEY, next)
  }

  const handleSelectMaterial = (next: ExportMaterialId) => {
    setMaterialId(next)
    safeSetItem(STORAGE_MATERIAL_KEY, next)
  }

  const canExportZip = activeRoots.length > 1
  const effectiveFormat: ExportFormat =
    format === "zip" && !canExportZip ? "stl" : format

  const stlOptions: Array<{
    id: ExportFormat
    label: string
    desc: string
    disabled?: boolean
  }> = [
    { id: "stl", label: "STL", desc: t("modal.export.stlDesc") },
    {
      id: "zip",
      label: "STL (.zip)",
      desc: t("modal.export.zipDesc"),
      disabled: !canExportZip,
    },
  ]

  const secondaryOptions: Array<{
    id: ExportFormat
    label: string
    desc: string
    showPrintBadge?: boolean
  }> = [
    { id: "obj", label: "OBJ", desc: t("modal.export.objDesc") },
    { id: "glb", label: "GLB", desc: t("modal.export.glbDesc") },
    {
      id: "3mf",
      label: "3MF",
      desc: t("modal.export.threemfDesc"),
      showPrintBadge: true,
    },
  ]

  const renderFormatOption = (
    opt: {
      id: ExportFormat
      label: string
      desc: string
      showPrintBadge?: boolean
      disabled?: boolean
    },
    compact = false
  ) => {
    const active = effectiveFormat === opt.id
    return (
      <button
        key={opt.id}
        type="button"
        data-testid={`export-format-${opt.id}`}
        disabled={opt.disabled}
        title={opt.desc}
        onClick={() => {
          if (opt.disabled) return
          handleSelectFormat(opt.id)
        }}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: compact ? 6 : 10,
          padding: compact
            ? isPhoneLandscape
              ? "7px 8px"
              : "9px 10px"
            : isPhoneLandscape
              ? "7px 10px"
              : "9px 12px",
          borderRadius: rSm,
          border: `1px solid ${active ? accentBorder : "rgba(255,255,255,0.12)"}`,
          background: active ? `${accent}2E` : "rgba(255,255,255,0.03)",
          color: "#F8FAFC",
          textAlign: "left",
          cursor: opt.disabled ? "not-allowed" : "pointer",
          opacity: opt.disabled ? 0.45 : 1,
          minWidth: 0,
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: compact ? 5 : 6,
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 700 }}>{opt.label}</span>
            {opt.showPrintBadge && (
              <PrintFriendlyBadge title={t("inspector.text.printFriendly")} />
            )}
          </span>
          {!compact && (
            <span
              style={{
                fontSize: 11.5,
                color: "#94A3B8",
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {opt.desc}
            </span>
          )}
        </div>
        <span
          aria-hidden="true"
          style={{
            width: 16,
            height: 16,
            borderRadius: "50%",
            border: `2px solid ${active ? accentBorder : "rgba(255,255,255,0.28)"}`,
            background: active ? accentBorder : "transparent",
            flexShrink: 0,
          }}
        />
      </button>
    )
  }

  return (
    <div className="addhole-modal-backdrop" onClick={onClose} style={modalBackdrop}>
      <div
        role="dialog"
        aria-modal="true"
        className="addhole-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth:
            SHOW_EXPORT_VOLUME_PANEL && isPhoneLandscape
              ? MODAL_WIDTH_LG
              : MODAL_WIDTH_MD,
          borderRadius: radius,
          padding: isPhoneLandscape ? "12px 14px" : 18,
          display: "flex",
          flexDirection: "column",
          gap: isPhoneLandscape ? 10 : 14,
          overflow: "hidden",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexShrink: 0,
          }}
        >
          <strong style={{ fontSize: 15, display: "inline-flex", alignItems: "center", gap: 7 }}>
            <Icon name="download" size={18} />
            {t("modal.export.title")}
          </strong>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("modal.cancel")}
            style={{
              background: "none",
              border: "none",
              color: "#94A3B8",
              cursor: "pointer",
              padding: 4,
              display: "inline-flex",
            }}
          >
            <Icon name="x" size={16} />
          </button>
        </div>

        <div
          className="addhole-modal-body"
          style={
            SHOW_EXPORT_VOLUME_PANEL && isPhoneLandscape
              ? {
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 12,
                  alignItems: "start",
                  paddingRight: 2,
                }
              : {
                  display: "flex",
                  flexDirection: "column",
                  gap: 14,
                  paddingRight: 2,
                }
          }
        >
        <div style={{ display: "flex", flexDirection: "column", gap: isPhoneLandscape ? 10 : 14, minWidth: 0 }}>
        {hasPartialSelection && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600, color: "#94A3B8" }}>
              {t("modal.export.scope")}
            </span>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
              {(["selected", "all"] as const).map((item) => {
                const active = activeScope === item
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setScope(item)}
                    style={{
                      height: 32,
                      borderRadius: rSm,
                      border: `1px solid ${active ? accentBorder : "rgba(255,255,255,0.14)"}`,
                      background: active ? `${accent}33` : "rgba(255,255,255,0.04)",
                      color: active ? "#F8FAFC" : "#CBD5E1",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {item === "selected"
                      ? t("modal.export.scopeSelected", { count: selectedRoots.length })
                      : t("modal.export.scopeAll", { count: allRoots.length })}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 11.5, fontWeight: 600, color: "#94A3B8" }}>
            {t("modal.export.format")}
          </span>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
              {stlOptions.map((opt) => renderFormatOption(opt))}
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 6 }}>
              {secondaryOptions.map((opt) => renderFormatOption(opt, true))}
            </div>
          </div>
        </div>

        <div
          style={{
            height: 1,
            background: "rgba(255,255,255,0.08)",
          }}
        />

        <ExportDrawingCard
          activeRoots={activeRoots}
          activeScope={activeScope}
          objects={objects}
          measurements={measurements}
          lengthUnit={lengthUnit}
          plateName={plateName}
          rSm={rSm}
          isPhoneLandscape={isPhoneLandscape}
          buildDrawingPartsTask={buildDrawingPartsTask}
        />
        </div>

        {SHOW_EXPORT_VOLUME_PANEL && stats && (
          <div style={{ display: "flex", flexDirection: "column", gap: isPhoneLandscape ? 8 : 14, minWidth: 0 }}>
            <div
              style={{
                borderRadius: rSm,
                border: "1px solid rgba(255,255,255,0.1)",
                background: "rgba(15, 23, 42, 0.45)",
                padding: "10px 12px",
                display: "flex",
                flexDirection: "column",
                gap: 8,
                fontSize: 12,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", color: "#CBD5E1" }}>
                <span>{t("modal.export.volume")}</span>
                <strong style={{ fontVariantNumeric: "tabular-nums", color: "#F8FAFC" }}>
                  {formatVolume(stats.volumeCm3)}
                </strong>
              </div>

              <div
                style={{
                  height: 1,
                  background: "rgba(255,255,255,0.08)",
                  margin: "2px 0",
                }}
              />

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <label htmlFor="export-material-select" style={{ color: "#94A3B8" }}>
                  {t("modal.export.material")}
                </label>
                <ExportMaterialPicker
                  value={materialId}
                  rSm={rSm}
                  onChange={handleSelectMaterial}
                />
              </div>

              {activeMaterial.densityGPerCm3 > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", color: "#CBD5E1" }}>
                  <span>{t("modal.export.solidWeight")}</span>
                  <strong style={{ fontVariantNumeric: "tabular-nums", color: accentBorder }}>
                    ~{formatWeight(estimatedGrams)}
                    {activeMaterial.showMl ? ` (${stats.volumeCm3.toFixed(1)} mL)` : ""}
                  </strong>
                </div>
              )}
            </div>

            {stats.hasNonWatertight && (
              <div
                role="status"
                style={{
                  fontSize: 11,
                  color: "#FCD34D",
                  background: "rgba(245,158,11,0.12)",
                  border: "1px solid rgba(245,158,11,0.32)",
                  borderRadius: rSm,
                  padding: "7px 10px",
                  lineHeight: 1.35,
                }}
              >
                {t("modal.export.nonWatertightWarn")}
              </div>
            )}
          </div>
        )}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 8,
            paddingTop: 12,
            borderTop: "1px solid rgba(255,255,255,0.08)",
            flexShrink: 0,
          }}
        >
          <a
            href="https://www.adivi.pl/#kontakt"
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              height: 34,
              padding: "0 10px",
              borderRadius: rSm,
              border: "1px solid rgba(255,255,255,0.14)",
              background: "rgba(255,255,255,0.03)",
              color: "#94A3B8",
              fontSize: 11.5,
              lineHeight: 1.2,
              textDecoration: "none",
              minWidth: 0,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
              transition: "color 120ms ease, border-color 120ms ease, background 120ms ease",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.color = "#E2E8F0"
              e.currentTarget.style.borderColor = "rgba(255,255,255,0.26)"
              e.currentTarget.style.background = "rgba(255,255,255,0.07)"
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.color = "#94A3B8"
              e.currentTarget.style.borderColor = "rgba(255,255,255,0.14)"
              e.currentTarget.style.background = "rgba(255,255,255,0.03)"
            }}
          >
            {t("modal.export.trainingLink")}
          </a>
          <button
            type="button"
            data-testid="export-confirm-btn"
            disabled={activeRoots.length === 0}
            onClick={() => onConfirmExport(effectiveFormat, activeScope)}
            style={{
              height: 34,
              width: "100%",
              padding: "0 16px",
              borderRadius: rSm,
              border: `1px solid ${accentBorder}`,
              background: accent,
              color: "#FFFFFF",
              fontSize: 12.5,
              fontWeight: 700,
              whiteSpace: "nowrap",
              textAlign: "center",
              cursor: activeRoots.length > 0 ? "pointer" : "not-allowed",
              opacity: activeRoots.length > 0 ? 1 : 0.45,
            }}
          >
            {t("modal.export.confirmBtn", { count: activeRoots.length })}
          </button>
        </div>
      </div>
    </div>
  )
}
