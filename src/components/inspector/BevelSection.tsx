import * as React from "react"
import {
  resolveBevelEntryColor,
  type BevelModifierEntry,
  type BevelProfile,
  type BevelSelectionScope,
  type LengthUnit,
  type SceneObject,
} from "../../types/editor"
import type { BevelClampingWarning } from "../../three/bevelGeometry"
import { BEVEL_MAX_SHARP_SEGMENTS, BEVEL_MAX_TRIANGLES } from "../../three/bevelTopology"
import type { BevelTopologyStatus } from "../viewport/useViewportBevel"
import { fmt } from "../../utils/format"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { ACCENT_GRADIENT, iconBtn, inp, neutralChipBtn, rangePctStyle } from "../../styles/uiStyles"
import { StepperNumberInput } from "../StepperNumberInput"
import { Icon } from "../Icon"
import { PrintFriendlyBadge } from "../PrintFriendlyBadge"
import { useT } from "../../i18n/LanguageContext"
import {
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
    patch: Partial<
      Pick<
        BevelModifierEntry,
        "name" | "enabled" | "profile" | "sizeMm" | "edges"
      >
    >,
    commitImmediate?: boolean
  ) => void
  onSizeDragStart: () => void
  onSizeDragEnd: () => void
  onDeleteEntry: (id: string) => void
  onToggleAllEnabled: (enabled: boolean) => void
  onReorderEntries: (
    fromId: string,
    targetId: string,
    placement: "before" | "after"
  ) => void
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
  onToggleAllEnabled,
  onReorderEntries,
  onBake,
  onReset,
}: BevelSectionProps) {
  const t = useT()
  const [altHeld, setAltHeld] = React.useState(false)
  const [renamingId, setRenamingId] = React.useState<string | null>(null)
  const [renameText, setRenameText] = React.useState("")
  const [showComputing, setShowComputing] = React.useState(false)
  const [draggingId, setDraggingId] = React.useState<string | null>(null)
  const [dropTarget, setDropTarget] = React.useState<{
    id: string
    placement: "before" | "after"
  } | null>(null)
  const rowRefs = React.useRef<Record<string, HTMLDivElement | null>>({})
  const dragSessionRef = React.useRef<{
    id: string
    pointerId: number
    pointerType: string
    startX: number
    startY: number
    lastX: number
    lastY: number
    active: boolean
    longPressTimer: number | null
  } | null>(null)
  const [dragPointerId, setDragPointerId] = React.useState<number | null>(null)
  const dropTargetRef = React.useRef(dropTarget)
  dropTargetRef.current = dropTarget
  const suppressClickRef = React.useRef(false)

  React.useEffect(() => {
    if (dragPointerId === null) return

    const clearSessionTimer = (session: typeof dragSessionRef.current) => {
      if (session && session.longPressTimer != null) {
        window.clearTimeout(session.longPressTimer)
        session.longPressTimer = null
      }
    }

    const resolveTarget = (
      clientY: number,
      dragId: string
    ): { id: string; placement: "before" | "after" } | null => {
      let best: { id: string; placement: "before" | "after"; dist: number } | null =
        null
      for (const e of entries) {
        const el = rowRefs.current[e.id]
        if (!el) continue
        const rect = el.getBoundingClientRect()
        if (rect.height <= 0) continue
        const midY = rect.top + rect.height / 2
        const dist = Math.abs(clientY - midY)
        if (clientY >= rect.top - 4 && clientY <= rect.bottom + 4) {
          if (e.id === dragId) return null
          return {
            id: e.id,
            placement: clientY < midY ? "before" : "after",
          }
        }
        if (!best || dist < best.dist) {
          best = {
            id: e.id,
            placement: clientY < midY ? "before" : "after",
            dist,
          }
        }
      }
      if (!best || best.id === dragId) return null
      return { id: best.id, placement: best.placement }
    }

    const onPointerMove = (ev: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || ev.pointerId !== session.pointerId) return
      session.lastX = ev.clientX
      session.lastY = ev.clientY
      if (!session.active) {
        const dist = Math.hypot(
          ev.clientX - session.startX,
          ev.clientY - session.startY
        )
        if (session.pointerType === "touch") {
          if (dist > 8) {
            clearSessionTimer(session)
            dragSessionRef.current = null
            setDragPointerId(null)
          }
          return
        }
        if (dist < 6) {
          return
        }
        session.active = true
        suppressClickRef.current = true
        setDraggingId(session.id)
      }
      setDropTarget(resolveTarget(ev.clientY, session.id))
    }

    const onTouchMove = (ev: TouchEvent) => {
      if (dragSessionRef.current?.active) {
        ev.preventDefault()
      }
    }

    const onContextMenu = (ev: MouseEvent) => {
      if (dragSessionRef.current?.pointerType === "touch") {
        ev.preventDefault()
      }
    }

    const finishDrag = (ev: PointerEvent, commit: boolean) => {
      const session = dragSessionRef.current
      if (!session || ev.pointerId !== session.pointerId) return
      clearSessionTimer(session)
      const target = dropTargetRef.current
      const wasActive = session.active
      dragSessionRef.current = null
      setDragPointerId(null)
      setDraggingId(null)
      setDropTarget(null)
      if (commit && wasActive && target && target.id !== session.id) {
        onReorderEntries(session.id, target.id, target.placement)
      }
      if (wasActive) {
        window.setTimeout(() => {
          suppressClickRef.current = false
        }, 0)
      }
    }

    const onPointerUp = (ev: PointerEvent) => finishDrag(ev, true)
    const onPointerCancel = (ev: PointerEvent) => finishDrag(ev, false)

    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerCancel)
    window.addEventListener("touchmove", onTouchMove, { passive: false })
    window.addEventListener("contextmenu", onContextMenu)
    return () => {
      clearSessionTimer(dragSessionRef.current)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerCancel)
      window.removeEventListener("touchmove", onTouchMove)
      window.removeEventListener("contextmenu", onContextMenu)
    }
  }, [dragPointerId, entries, onReorderEntries])

  React.useEffect(() => {
    if (!isBusy) {
      setShowComputing(false)
      return
    }
    const timer = window.setTimeout(() => setShowComputing(true), 280)
    return () => window.clearTimeout(timer)
  }, [isBusy])

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltHeld(true)
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt") setAltHeld(false)
    }
    const onBlur = () => setAltHeld(false)
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onBlur)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [])

  const effectiveScope: BevelSelectionScope = altHeld ? "loop" : selectionScope
  const activeEntry =
    entries.find((e) => e.id === activeEntryId) ?? entries[0] ?? null

  const sizeMm = activeEntry?.sizeMm ?? 1
  const maxDimMm = selectedObj.baseDim
    ? Math.max(
        selectedObj.baseDim.x * Math.abs(selectedObj.scale.sx),
        selectedObj.baseDim.y * Math.abs(selectedObj.scale.sy),
        selectedObj.baseDim.z * Math.abs(selectedObj.scale.sz)
      ) * 10
    : 20
  const maxAllowedMm = Math.min(
    500,
    Math.max(50, Math.ceil(maxDimMm / 10) * 10)
  )
  const sliderMaxMm = Math.min(
    maxAllowedMm,
    Math.max(10, Math.ceil(Math.max(maxDimMm * 0.5, sizeMm) / 5) * 5)
  )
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
    !showComputing
  const canReset =
    isSingleMeshSelected &&
    !selectedObj.isAssembly &&
    (hasAppliedBevels || hasAnyEdges) &&
    !showComputing
  const anyEnabled = entries.some((e) => e.enabled)
  const canToggleAll = canReset
  const canAddEntry = entries.every((e) => e.edges.length > 0)

  const maxWarning = warnings.reduce<BevelClampingWarning | null>(
    (acc, w) => (!acc || w.appliedMm < acc.appliedMm ? w : acc),
    null
  )

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!isSingleMeshSelected || selectedObj.isAssembly ? (
        <>
          <div style={sectionHead}>
            <span style={sectionTitle}>{t("inspector.bevel.title")}</span>
          </div>
          <div style={{ fontSize: 11.5, color: "#94A3B8", lineHeight: 1.4 }}>
            {t("inspector.bevel.selectSingle")}
          </div>
        </>
      ) : status?.tooDense ? (
        <>
          <div style={sectionHead}>
            <span style={sectionTitle}>{t("inspector.bevel.title")}</span>
          </div>
          <div style={{ fontSize: 11.5, color: "#FBBF24", lineHeight: 1.45 }}>
            {t("inspector.bevel.tooDense", {
              max: Math.round(BEVEL_MAX_TRIANGLES / 1000),
              maxEdges: Math.round(BEVEL_MAX_SHARP_SEGMENTS / 1000),
            })}
          </div>
        </>
      ) : (
        <>
          {/* Selection scope */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 5,
              paddingBottom: 10,
              borderBottom: "1px solid rgba(255,255,255,0.1)",
            }}
          >
            <span style={sectionTitle}>{t("inspector.bevel.scope")}</span>
            <div style={{ display: "flex", gap: 5 }}>
              {(
                [
                  { value: "chain", label: t("inspector.bevel.scopeChain") },
                  { value: "loop", label: t("inspector.bevel.scopeLoop") },
                  { value: "edge", label: t("inspector.bevel.scopeEdge") },
                ] as const
              ).map(({ value, label }) => {
                const active = effectiveScope === value
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    title={value === "loop" ? `${label} (Alt)` : undefined}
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

          {/* List of bevels on object (only when at least one bevel has edges) */}
          {hasAnyEdges && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                paddingBottom: 10,
                borderBottom: "1px solid rgba(255,255,255,0.1)",
              }}
            >
            <div style={sectionHead}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <span style={sectionTitle}>
                  {t("inspector.bevel.listLabel")}
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: accentBorder,
                    lineHeight: "16px",
                  }}
                >
                  ({entries.length})
                </span>
              </span>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 4,
              }}
            >
              {entries.map((entry, idx) => {
                const isSelected = entry.id === activeEntry?.id
                const pastelColor = resolveBevelEntryColor(
                  entry,
                  idx,
                  accentBorder
                )
                const profileShort =
                  entry.profile === "fillet"
                    ? t("inspector.bevel.shortFillet")
                    : t("inspector.bevel.shortChamfer")
                const defaultLabel = `${profileShort} · ${fmt(
                  lengthToDisplay(entry.sizeMm / 10, lengthUnit)
                )} ${lengthUnit}`
                const displayName = entry.name?.trim() || defaultLabel
                const commitRename = () => {
                  const nextName = renameText.trim() || undefined
                  if (nextName !== (entry.name?.trim() || undefined)) {
                    onUpdateEntry(entry.id, { name: nextName }, false)
                  }
                  setRenamingId(null)
                }
                const isDraggingThis =
                  draggingId === entry.id && dragSessionRef.current?.active
                const rowDropShadow =
                  dropTarget?.id === entry.id
                    ? dropTarget.placement === "before"
                      ? `inset 0 2px ${accentBorder}`
                      : `inset 0 -2px ${accentBorder}`
                    : undefined
                return (
                  <div
                    key={entry.id}
                    ref={(el) => {
                      rowRefs.current[entry.id] = el
                    }}
                    onPointerDown={(e) => {
                      if (
                        e.button !== 0 ||
                        !e.isPrimary ||
                        renamingId === entry.id ||
                        entries.length < 2
                      ) {
                        return
                      }
                      const target = e.target as HTMLElement | null
                      if (target?.closest("button, input, textarea, select")) return
                      if (dragSessionRef.current?.longPressTimer != null) {
                        window.clearTimeout(dragSessionRef.current.longPressTimer)
                      }
                      const isTouch = e.pointerType === "touch"
                      const session = {
                        id: entry.id,
                        pointerId: e.pointerId,
                        pointerType: e.pointerType,
                        startX: e.clientX,
                        startY: e.clientY,
                        lastX: e.clientX,
                        lastY: e.clientY,
                        active: false,
                        longPressTimer: null as number | null,
                      }
                      if (isTouch) {
                        session.longPressTimer = window.setTimeout(() => {
                          const current = dragSessionRef.current
                          if (!current || current !== session || current.active) return
                          current.longPressTimer = null
                          current.active = true
                          suppressClickRef.current = true
                          setDraggingId(current.id)
                          navigator.vibrate?.(15)
                        }, 350)
                      }
                      dragSessionRef.current = session
                      setDragPointerId(e.pointerId)
                    }}
                    onClick={() => {
                      if (suppressClickRef.current) return
                      setActiveEntryId(entry.id)
                    }}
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
                      boxShadow: rowDropShadow,
                      opacity: isDraggingThis ? 0.55 : entry.enabled ? 1 : 0.5,
                      cursor: isDraggingThis ? "grabbing" : "pointer",
                      touchAction: isDraggingThis ? "none" : "pan-y",
                      userSelect: "none",
                      WebkitTouchCallout: "none",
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
                      {renamingId === entry.id ? (
                        <input
                          autoFocus
                          value={renameText}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameText(e.target.value)}
                          onBlur={commitRename}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              commitRename()
                            } else if (e.key === "Escape") {
                              setRenamingId(null)
                            }
                          }}
                          style={{
                            width: "100%",
                            height: 20,
                            borderRadius: 4,
                            border: `1px solid ${accentBorder}`,
                            background: "#1A2028",
                            color: "#FFF",
                            fontSize: 12,
                            padding: "0 5px",
                            outline: "none",
                          }}
                        />
                      ) : (
                        <span
                          onDoubleClick={(e) => {
                            e.stopPropagation()
                            setRenamingId(entry.id)
                            setRenameText(displayName)
                          }}
                          title={displayName}
                          style={{
                            minWidth: 0,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {displayName}
                        </span>
                      )}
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
              disabled={!canAddEntry}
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
                cursor: canAddEntry ? "pointer" : "default",
                opacity: canAddEntry ? 1 : 0.45,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
              }}
            >
              <Icon name="plus" size={12} />
              <span>{t("inspector.bevel.add")}</span>
            </button>
          </div>
          )}

          {/* Profile toggle: Chamfer / Fillet */}
          <div style={{ display: "flex", gap: 5 }}>
            {(
              [
                { value: "chamfer", label: t("inspector.edges.chamfer"), icon: "chamfer" },
                { value: "fillet", label: t("inspector.edges.fillet"), icon: "fillet" },
              ] as const
            ).map(({ value, label, icon }) => {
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
                  <Icon name={icon} size={14} />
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
              {showComputing && (
                <span style={{ fontSize: 10.5, color: "#94A3B8" }}>
                  {t("inspector.bevel.computing")}
                </span>
              )}
            </div>
            <StepperNumberInput
              segmented
              decimals={2}
              className="addhole-num-input"
              type="number"
              aria-label={t("inspector.edges.size", { unit: lengthUnit })}
              min={0}
              max={lengthUnit === "mm" ? maxAllowedMm : maxAllowedMm / 10}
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
                    maxAllowedMm,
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
              max={sliderMaxMm}
              step={0.1}
              disabled={!activeEntry}
              value={Math.min(sliderMaxMm, Math.max(0, sizeMm))}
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
                ...rangePctStyle(Math.min(sliderMaxMm, Math.max(0, sizeMm)), 0, sliderMaxMm),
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
              <span>{`${fmt(lengthToDisplay(sliderMaxMm / 10, lengthUnit))} ${lengthUnit}`}</span>
            </div>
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
              display: "flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <button
              type="button"
              disabled={!canBake}
              title={t("inspector.bevel.bake")}
              onClick={onBake}
              style={{
                height: 32,
                flex: 1,
                borderRadius: rSm,
                backgroundColor: canBake ? accent : "rgba(255,255,255,0.06)",
                backgroundImage: canBake ? ACCENT_GRADIENT : undefined,
                border: canBake
                  ? `1px solid ${accentBorder}`
                  : "1px solid rgba(255,255,255,0.12)",
                color: canBake ? "#FFFFFF" : "#94A3B8",
                fontWeight: 700,
                fontSize: 12.5,
                cursor: canBake ? "pointer" : "default",
                opacity: canBake ? 1 : 0.5,
                whiteSpace: "nowrap",
              }}
            >
              {t("inspector.bevel.bakeBtn")}
            </button>
            <button
              type="button"
              title={
                anyEnabled
                  ? t("inspector.bevel.hideAll")
                  : t("inspector.bevel.showAll")
              }
              aria-label={
                anyEnabled
                  ? t("inspector.bevel.hideAll")
                  : t("inspector.bevel.showAll")
              }
              disabled={!canToggleAll}
              onClick={() => onToggleAllEnabled(!anyEnabled)}
              style={{
                ...neutralChipBtn(false),
                width: 32,
                height: 32,
                flexShrink: 0,
                borderRadius: rSm,
                color: canToggleAll ? "#CBD5E1" : "#94A3B8",
                cursor: canToggleAll ? "pointer" : "default",
                opacity: canToggleAll ? 1 : 0.45,
                padding: 0,
              }}
            >
              <Icon name={anyEnabled ? "eye" : "eye-off"} size={16} />
            </button>
            <button
              type="button"
              title={t("inspector.bevel.removeAll")}
              aria-label={t("inspector.bevel.removeAll")}
              disabled={!canReset}
              onClick={onReset}
              style={{
                ...neutralChipBtn(false),
                width: 32,
                height: 32,
                flexShrink: 0,
                borderRadius: rSm,
                color: canReset ? "#FCA5A5" : "#94A3B8",
                cursor: canReset ? "pointer" : "default",
                opacity: canReset ? 1 : 0.45,
                padding: 0,
              }}
            >
              <Icon name="trash" size={16} />
            </button>
          </div>
        </>
      )}
    </div>
  )
}
