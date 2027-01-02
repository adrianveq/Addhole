import * as React from "react"
import { LengthUnit, SavedMeasurement } from "../../types/editor"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { fmtTransform } from "../../utils/format"
import { formatMeasurePrefix } from "../../three/measureTool"
import { iconBtn } from "../../styles/uiStyles"
import { useLanguage } from "../../i18n/LanguageContext"
import { Icon } from "../Icon"

export interface ObjectsMeasurementsSectionProps {
  measurements: SavedMeasurement[]
  measureProportional: boolean
  lengthUnit: LengthUnit
  rSm: number
  accentBorder: string
  onToggleMeasureProportional?: () => void
  onScaleMeasurement?: (id: string, factor: number) => void
  onToggleMeasurementVisible?: (id: string) => void
  onDeleteMeasurement?: (id: string) => void
  onClearMeasurements?: () => void
  onFlashMeasurement?: (id: string) => void
}

export function ObjectsMeasurementsSection({
  measurements,
  measureProportional,
  lengthUnit,
  rSm,
  accentBorder,
  onToggleMeasureProportional,
  onScaleMeasurement,
  onToggleMeasurementVisible,
  onDeleteMeasurement,
  onClearMeasurements,
  onFlashMeasurement,
}: ObjectsMeasurementsSectionProps) {
  const { t } = useLanguage()
  const [measurementsExpanded, setMeasurementsExpanded] = React.useState(true)
  const [editingMeasureId, setEditingMeasureId] = React.useState<string | null>(
    null
  )
  const [editingMeasureText, setEditingMeasureText] = React.useState("")

  if (measurements.length === 0) return null
  const anyVisible = measurements.some((m) => m.visible)

  const commitMeasureEdit = (m: SavedMeasurement) => {
    const parsed = parseFloat(editingMeasureText.replace(",", "."))
    setEditingMeasureId(null)
    const targetMm = lengthFromDisplay(parsed, lengthUnit) * 10
    if (Number.isFinite(targetMm) && targetMm > 0 && m.distanceCm > 0) {
      onScaleMeasurement?.(m.id, targetMm / m.distanceCm)
    }
  }

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        gap: 3,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          padding: "6px 7px",
          borderRadius: Math.min(5, rSm),
          backgroundColor: "rgba(255, 255, 255, 0.08)",
          border: "1px solid rgba(255,255,255,0.14)",
          fontSize: 12.5,
          fontWeight: 700,
        }}
      >
        <button
          type="button"
          onClick={() => setMeasurementsExpanded((v) => !v)}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            flex: 1,
            minWidth: 0,
            border: "none",
            background: "transparent",
            color: "inherit",
            font: "inherit",
            cursor: "pointer",
            padding: 0,
            textAlign: "left",
          }}
        >
          <span
            style={{
              color: "#A855F7",
              display: "inline-flex",
              alignItems: "center",
              flexShrink: 0,
            }}
          >
            <Icon
              name={measurementsExpanded ? "chevron-down" : "chevron-right"}
              size={14}
            />
          </span>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              color: "#A855F7",
              flexShrink: 0,
            }}
          >
            <Icon name="measure" size={14} />
          </span>
          <span
            style={{
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {t("measure.title")}{" "}
            <span style={{ color: "#A855F7", fontWeight: 700 }}>
              ({measurements.length})
            </span>
          </span>
        </button>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            flexShrink: 0,
          }}
        >
          {onToggleMeasureProportional && (
            <button
              type="button"
              title={
                measureProportional
                  ? t("measure.propOn")
                  : t("measure.propOff")
              }
              aria-label={t("measure.propAria")}
              onClick={(e) => {
                e.stopPropagation()
                onToggleMeasureProportional()
              }}
              style={iconBtn(measureProportional ? accentBorder : "#FCA5A5")}
            >
              <Icon
                name={measureProportional ? "lock" : "unlock"}
                size={12}
              />
            </button>
          )}
          {onToggleMeasurementVisible && (
            <button
              type="button"
              title={anyVisible ? t("measure.hideAll") : t("measure.showAll")}
              aria-label={
                anyVisible ? t("measure.hideAll") : t("measure.showAll")
              }
              onClick={(e) => {
                e.stopPropagation()
                const target = !anyVisible
                for (const m of measurements) {
                  if (m.visible !== target) {
                    onToggleMeasurementVisible(m.id)
                  }
                }
              }}
              style={iconBtn("#94A3B8")}
            >
              <Icon name={anyVisible ? "eye" : "eye-off"} size={13} />
            </button>
          )}
          {onClearMeasurements && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onClearMeasurements()
              }}
              title={t("measure.deleteAll")}
              aria-label={t("measure.deleteAll")}
              style={iconBtn("#FCA5A5")}
            >
              <Icon name="trash" size={13} />
            </button>
          )}
        </span>
      </div>
      {measurementsExpanded && (
        <div
          style={{
            marginLeft: 14,
            paddingLeft: 8,
            borderLeft: "1.5px solid rgba(168, 85, 247, 0.38)",
            display: "flex",
            flexDirection: "column",
            gap: 3,
          }}
        >
          {measurements.map((m, i) => {
            const displayDist = lengthToDisplay(m.distanceCm / 10, lengthUnit)
            const formattedDist = fmtTransform(displayDist)
            return (
              <div
                key={m.id}
                onClick={() => onFlashMeasurement?.(m.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                  padding: "4px 7px",
                  borderRadius: Math.min(5, rSm),
                  backgroundColor: "rgba(255,255,255,0.04)",
                  border: "1px solid transparent",
                  fontSize: 12,
                  opacity: m.visible ? 1 : 0.5,
                  cursor: "pointer",
                }}
              >
                <span
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                  title={t("measure.itemTitle", {
                    index: i + 1,
                    dist: formattedDist,
                    unit: lengthUnit,
                  })}
                >
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      color: "#A855F7",
                      flexShrink: 0,
                    }}
                  >
                    {m.kind === "circle" ? (
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      >
                        <circle cx="8" cy="8" r="4.5" />
                        <line x1="3.1" y1="12.9" x2="12.9" y2="3.1" />
                      </svg>
                    ) : m.kind === "arc" ? (
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      >
                        <circle cx="8" cy="8" r="4.5" />
                      </svg>
                    ) : m.kind === "edge" ? (
                      <svg
                        width="13"
                        height="13"
                        viewBox="0 0 16 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      >
                        <line x1="3.6" y1="12.4" x2="12.4" y2="3.6" />
                        <line
                          x1="2.2"
                          y1="11"
                          x2="5"
                          y2="13.8"
                          strokeWidth="1.5"
                        />
                        <line
                          x1="11"
                          y1="2.2"
                          x2="13.8"
                          y2="5"
                          strokeWidth="1.5"
                        />
                      </svg>
                    ) : (
                      <Icon name="measure" size={12} />
                    )}
                  </span>
                  {editingMeasureId === m.id ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      autoFocus
                      onFocus={(e) => e.currentTarget.select()}
                      value={editingMeasureText}
                      onChange={(e) => setEditingMeasureText(e.target.value)}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        e.stopPropagation()
                        if (e.key === "Enter") {
                          commitMeasureEdit(m)
                        } else if (e.key === "Escape") {
                          setEditingMeasureId(null)
                        }
                      }}
                      onBlur={() => commitMeasureEdit(m)}
                      style={{
                        width: 64,
                        height: 18,
                        borderRadius: 4,
                        border: "1px solid #A855F7",
                        backgroundColor: "rgba(15, 23, 42, 0.9)",
                        color: "#F8FAFC",
                        padding: "0 4px",
                        fontSize: 11.5,
                        fontWeight: 600,
                        outline: "none",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    />
                  ) : (
                    <span
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        setEditingMeasureId(m.id)
                        setEditingMeasureText(formattedDist)
                      }}
                      title={t("measure.editDim")}
                      style={{
                        fontVariantNumeric: "tabular-nums",
                        cursor: "text",
                      }}
                    >
                      {m.label ||
                        `${
                          m.kind === "circle" || m.kind === "edge"
                            ? ""
                            : formatMeasurePrefix(m.kind)
                        }${formattedDist} ${lengthUnit}`}
                    </span>
                  )}
                </span>
                <span
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    flexShrink: 0,
                  }}
                >
                  {onToggleMeasurementVisible && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onToggleMeasurementVisible(m.id)
                      }}
                      title={m.visible ? t("measure.hide") : t("measure.show")}
                      aria-label={
                        m.visible ? t("measure.hide") : t("measure.show")
                      }
                      style={iconBtn("#94A3B8")}
                    >
                      <Icon name={m.visible ? "eye" : "eye-off"} size={13} />
                    </button>
                  )}
                  {onDeleteMeasurement && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onDeleteMeasurement(m.id)
                      }}
                      title={t("measure.delete")}
                      aria-label={t("measure.delete")}
                      style={iconBtn("#FCA5A5")}
                    >
                      <Icon name="trash" size={13} />
                    </button>
                  )}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
