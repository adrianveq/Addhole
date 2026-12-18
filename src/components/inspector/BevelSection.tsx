import * as React from "react"
import {
  bevelEntryColor,
  type BevelModifierEntry,
  type BevelProfile,
  type BevelSelectionScope,
  type LengthUnit,
  type SceneObject,
} from "../../types/editor"
import type { BevelClampingWarning } from "../../three/bevelGeometry"
import type { BevelTopologyStatus } from "../viewport/useViewportBevel"
import { fmt } from "../../utils/format"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { iconBtn, inp, neutralChipBtn, rangePctStyle } from "../../styles/uiStyles"
import { StepperNumberInput } from "../StepperNumberInput"
import { Icon } from "../Icon"
import { PrintFriendlyBadge } from "../PrintFriendlyBadge"
import { useT } from "../../i18n/LanguageContext"
import {
  RESET_ORANGE,
  limitToTwoDecimals,
  miniChip,
  sectionHead,
  sectionTitle,
} from "./shared"

export interface BevelSectionProps {
  selectedObj: SceneObject
  isSingleMeshSelected: boolean
  lengthUnit: LengthUnit
  rSm: number
  accent: string
  accentBorder: string
  entries: BevelModifierEntry[]
  activeEntryId: string | null
  setActiveEntryId: (id: string) => void
  selectionScope: BevelSelectionScope
  setSelectionScope: (scope: BevelSelectionScope) => void
  status: BevelTopologyStatus | null
  warnings: BevelClampingWarning[]
  error: string | null
  isBusy: boolean
  onAddEntry: () => void
  onUpdateEntry: (
    id: string,
    patch: Partial<Pick<BevelModifierEntry, "enabled" | "profile" | "sizeMm">>,
    commitImmediate?: boolean
  ) => void
  onSizeDragStart: () => void
  onSizeDragEnd: () => void
  onDeleteEntry: (id: string) => void
  onBake: () => void
  onReset: () => void
}

export function BevelSection({
  selectedObj,
  isSingleMeshSelected,
  lengthUnit,
  rSm,
  accent,
  accentBorder,
  entries,
  activeEntryId,
  setActiveEntryId,
  selectionScope,
  setSelectionScope,
  status,
  warnings,
  error,
  isBusy,
  onAddEntry,
  onUpdateEntry,
  onSizeDragStart,
  onSizeDragEnd,
  onDeleteEntry,
  onBake,
  onReset,
}: BevelSectionProps) {
  const t = useT()
  const activeEntry =
    entries.find((e) => e.id === activeEntryId) ?? entries[0] ?? null

  const sizeMm = activeEntry?.sizeMm ?? 1
  const [sizeInput, setSizeInput] = React.useState(() =>
    fmt(lengthToDisplay(sizeMm / 10, lengthUnit))
  )

  React.useEffect(() => {
    setSizeInput(fmt(lengthToDisplay(sizeMm / 10, lengthUnit)))
  }, [activeEntry?.id, sizeMm, lengthUnit])

  const hasAppliedBevels = Boolean(
    selectedObj.bevelBaseGeometry && (selectedObj.bevelModifiers?.length ?? 0) > 0
  )
  const hasAnyEdges = entries.some((e) => e.edges.length > 0)
  const canBake =
    isSingleMeshSelected &&
    !selectedObj.isAssembly &&
    (hasAppliedBevels || hasAnyEdges) &&
    !isBusy
  const canReset =
    isSingleMeshSelected &&
    !selectedObj.isAssembly &&
    (hasAppliedBevels || hasAnyEdges) &&
    !isBusy

  const maxWarning = warnings.reduce<BevelClampingWarning | null>(
    (acc, w) => (!acc || w.appliedMm < acc.appliedMm ? w : acc),
    null
  )

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={sectionHead}>
        <span style={sectionTitle}>{t("inspector.bevel.title")}</span>
        <button
          type="button"
          title={t("inspector.bevel.reset")}
          aria-label={t("inspector.bevel.reset")}
          disabled={!canReset}
          onClick={onReset}
          style={{
            ...miniChip(false),
            color: RESET_ORANGE,
            opacity: canReset ? 1 : 0.35,
            cursor: canReset ? "pointer" : "default",
          }}
        >
          <Icon name="reset" size={10} />
        </button>
      </div>

      {!isSingleMeshSelected || selectedObj.isAssembly ? (
        <div style={{ fontSize: 11.5, color: "#94A3B8", lineHeight: 1.4 }}>
          {t("inspector.bevel.selectSingle")}
        </div>
      ) : status?.tooDense ? (
        <div style={{ fontSize: 11.5, color: "#FBBF24", lineHeight: 1.45 }}>
          {t("inspector.bevel.tooDense", {
            count: Math.round(status.triCount / 1000),
          })}
        </div>
      ) : (
        <>
          {/* Profile toggle: Chamfer / Fillet */}
          <div style={{ display: "flex", gap: 5 }}>
            {(
              [
                { value: "chamfer", label: t("inspector.edges.chamfer") },
                { value: "fillet", label: t("inspector.edges.fillet") },
              ] as const
            ).map(({ value, label }) => {
              const active = (activeEntry?.profile ?? "chamfer") === value
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  disabled={!activeEntry}
                  onClick={() =>
                    activeEntry &&
                    onUpdateEntry(
                      activeEntry.id,
                      { profile: value as BevelProfile },
                      true
                    )
                  }
                  style={{
                    ...neutralChipBtn(active),
                    height: 28,
                    flex: 1,
                    gap: 5,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  <span>{label}</span>
                  {value === "chamfer" && (
                    <PrintFriendlyBadge title={t("inspector.text.printFriendly")} />
                  )}
                </button>
              )
            })}
          </div>

          {/* Size input + slider */}
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <div style={sectionHead}>
              <span style={sectionTitle}>
                {t("inspector.edges.size", { unit: lengthUnit })}
              </span>
              {isBusy && (
                <span style={{ fontSize: 10.5, color: "#94A3B8" }}>
                  {t("inspector.bevel.computing")}
                </span>
              )}
            </div>
            <StepperNumberInput
              className="adivi-num-input"
              type="number"
              aria-label={t("inspector.edges.size", { unit: lengthUnit })}
              min={0}
              max={lengthUnit === "mm" ? 50 : 5}
              step={lengthUnit === "mm" ? 0.1 : 0.01}
              stepBy={lengthUnit === "mm" ? 0.1 : 0.01}
              value={sizeInput}
              disabled={!activeEntry}
              onChange={(event) => {
                const raw = limitToTwoDecimals(event.currentTarget.value)
                setSizeInput(raw)
                const parsed = parseFloat(raw.replace(",", "."))
                if (!Number.isFinite(parsed) || !activeEntry) return
                const nextMm = Math.max(
                  0,
                  Math.min(
                    50,
                    Math.round(lengthFromDisplay(parsed, lengthUnit) * 10 * 100) /
                      100
                  )
                )
                onUpdateEntry(activeEntry.id, { sizeMm: nextMm }, true)
              }}
              onBlur={() => {
                setSizeInput(fmt(lengthToDisplay(sizeMm / 10, lengthUnit)))
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  event.currentTarget.blur()
                }
              }}
              style={inp}
            />
            <input
              type="range"
              aria-label={t("inspector.edges.size", { unit: lengthUnit })}
              min={0}
              max={10}
              step={0.1}
              disabled={!activeEntry}
              value={Math.min(10, Math.max(0, sizeMm))}
              onPointerDown={onSizeDragStart}
              onPointerUp={onSizeDragEnd}
              onPointerCancel={onSizeDragEnd}
              onChange={(event) => {
                const nextMm = Math.round(Number(event.currentTarget.value) * 100) / 100
                setSizeInput(fmt(lengthToDisplay(nextMm / 10, lengthUnit)))
                if (activeEntry) {
                  onUpdateEntry(activeEntry.id, { sizeMm: nextMm }, false)
                }
              }}
              style={{
                width: "100%",
                accentColor: accent,
                cursor: "pointer",
                margin: 0,
                ...rangePctStyle(Math.min(10, Math.max(0, sizeMm)), 0, 10),
              }}
            />
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 10.5,
                color: "#64748B",
              }}
            >
              <span>{`0 ${lengthUnit}`}</span>
              <span>{`${fmt(lengthToDisplay(10 / 10, lengthUnit))} ${lengthUnit}`}</span>
            </div>
          </div>

          {/* Selection scope */}
          <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
            <span style={sectionTitle}>{t("inspector.bevel.scope")}</span>
            <div style={{ display: "flex", gap: 5 }}>
              {(
                [
                  { value: "chain", label: t("inspector.bevel.scopeChain") },
                  { value: "loop", label: t("inspector.bevel.scopeLoop") },
                  { value: "edge", label: t("inspector.bevel.scopeEdge") },
                ] as const
              ).map(({ value, label }) => {
                const active = selectionScope === value
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSelectionScope(value)}
                    style={{
                      ...neutralChipBtn(active),
                      height: 28,
                      flex: 1,
                      fontSize: 12,
                      fontWeight: 700,
                    }}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </div>

          {/* List of bevels on object */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              paddingTop: 8,
              borderTop: "1px solid rgba(255,255,255,0.1)",
            }}
          >
            <div style={sectionHead}>
              <span style={sectionTitle}>
                {t("inspector.bevel.listTitle", { count: entries.length })}
              </span>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
                maxHeight: 160,
                overflowY: "auto",
              }}
            >
              {entries.map((entry, idx) => {
                const isSelected = entry.id === activeEntry?.id
                const pastelColor = bevelEntryColor(idx, accentBorder)
                const profileShort =
                  entry.profile === "fillet"
                    ? t("inspector.bevel.shortFillet")
                    : t("inspector.bevel.shortChamfer")
                return (
                  <div
                    key={entry.id}
                    onClick={() => setActiveEntryId(entry.id)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                      padding: "6px 7px",
                      borderRadius: Math.min(5, rSm),
                      backgroundColor: isSelected
                        ? "rgba(13,148,136,0.26)"
                        : "rgba(255,255,255,0.04)",
                      border: `1px solid ${
                        isSelected ? accentBorder : "transparent"
                      }`,
                      borderLeftWidth: isSelected ? 3 : 1,
                      opacity: entry.enabled ? 1 : 0.5,
                      cursor: "pointer",
                      fontSize: 12.5,
                      color: "#E2E8F0",
                    }}
                  >
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      <span
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: "50%",
                          backgroundColor: pastelColor,
                          flexShrink: 0,
                        }}
                      />
                      <span
                        style={{
                          minWidth: 0,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                          fontWeight: isSelected ? 700 : 400,
                        }}
                      >
                        {profileShort} ·{" "}
                        {fmt(lengthToDisplay(entry.sizeMm / 10, lengthUnit))}{" "}
                        {lengthUnit}
                      </span>
                    </span>
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        flexShrink: 0,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 11,
                          color: "#94A3B8",
                        }}
                      >
                        ({entry.edges.length})
                      </span>
                      <button
                        type="button"
                        title={
                          entry.enabled
                            ? t("inspector.bevel.disable")
                            : t("inspector.bevel.enable")
                        }
                        aria-label={
                          entry.enabled
                            ? t("inspector.bevel.disable")
                            : t("inspector.bevel.enable")
                        }
                        onClick={(ev) => {
                          ev.stopPropagation()
                          onUpdateEntry(entry.id, { enabled: !entry.enabled }, true)
                        }}
                        style={iconBtn("#94A3B8")}
                      >
                        <Icon name={entry.enabled ? "eye" : "eye-off"} size={13} />
                      </button>
                      <button
                        type="button"
                        title={t("inspector.bevel.remove")}
                        aria-label={t("inspector.bevel.remove")}
                        onClick={(ev) => {
                          ev.stopPropagation()
                          onDeleteEntry(entry.id)
                        }}
                        style={iconBtn("#FCA5A5")}
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    </span>
                  </div>
                )
              })}
            </div>

            <button
              type="button"
              onClick={onAddEntry}
              style={{
                height: 30,
                width: "100%",
                borderRadius: rSm,
                backgroundColor: "rgba(255,255,255,0.06)",
                border: "1px solid rgba(255,255,255,0.16)",
                color: "#E2E8F0",
                fontWeight: 700,
                fontSize: 12,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
              }}
            >
              <Icon name="plus" size={12} />
              <span>{t("inspector.bevel.add")}</span>
            </button>

            {!hasAnyEdges && (
              <div style={{ fontSize: 10.5, color: "#94A3B8", lineHeight: 1.35 }}>
                {t("inspector.bevel.pickHint")}
              </div>
            )}
          </div>

          {maxWarning && (
            <div style={{ fontSize: 11, color: "#FBBF24", lineHeight: 1.35 }}>
              {t("inspector.bevel.clampedWarning", {
                max: fmt(lengthToDisplay(maxWarning.appliedMm / 10, lengthUnit)),
                unit: lengthUnit,
              })}
            </div>
          )}

          {error && (
            <div style={{ fontSize: 11, color: "#F87171", lineHeight: 1.35 }}>
              {error}
            </div>
          )}

          <div
            style={{
              paddingTop: 8,
              borderTop: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            <button
              type="button"
              disabled={!canBake}
              onClick={onBake}
              style={{
                height: 32,
                width: "100%",
                borderRadius: rSm,
                backgroundColor: canBake ? accent : "rgba(255,255,255,0.06)",
                border: canBake
                  ? `1px solid ${accentBorder}`
                  : "1px solid rgba(255,255,255,0.12)",
                color: canBake ? "#FFFFFF" : "#94A3B8",
                fontWeight: 700,
                fontSize: 12.5,
                cursor: canBake ? "pointer" : "default",
                opacity: canBake ? 1 : 0.5,
              }}
            >
              {t("inspector.bevel.bakeBtn")}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
