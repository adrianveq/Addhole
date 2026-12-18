import * as React from "react"
import type { BevelProfile, LengthUnit } from "../../types/editor"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { fmt } from "../../utils/format"
import { Icon } from "../Icon"
import { blockIdlePointer, blockOverlayEvent } from "./CalloutOverlays"
import type { BevelHandleLabelState } from "./useViewportBevel"

export function BevelValueLabel({
  label,
  lengthUnit,
  focusToken = 0,
  onCommitSize,
  onToggleProfile,
}: {
  label: BevelHandleLabelState
  lengthUnit: LengthUnit
  focusToken?: number
  onCommitSize: (entryId: string, sizeMm: number) => void
  onToggleProfile: (entryId: string, profile: BevelProfile) => void
}) {
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const [draft, setDraft] = React.useState<string | undefined>(undefined)
  const shown = fmt(lengthToDisplay(label.sizeMm / 10, lengthUnit))

  // Reset draft whenever the user switches to a different bevel entry
  React.useEffect(() => {
    setDraft(undefined)
  }, [label.entryId])

  // Auto-focus value after clicking an edge in the viewport (without selecting text)
  React.useEffect(() => {
    if (!focusToken) return
    const raf = requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return
      el.focus()
    })
    return () => cancelAnimationFrame(raf)
  }, [focusToken, label.entryId])

  const parseToMm = (raw: string): number | null => {
    const parsed = parseFloat(raw.replace(/,/g, ".").trim())
    if (!Number.isFinite(parsed)) return null
    return Math.max(
      0,
      Math.min(50, Math.round(lengthFromDisplay(parsed, lengthUnit) * 10 * 100) / 100)
    )
  }

  const commitRaw = (raw: string) => {
    const nextMm = parseToMm(raw)
    if (nextMm !== null && Math.abs(nextMm - label.sizeMm) > 1e-6) {
      onCommitSize(label.entryId, nextMm)
    }
    setDraft(undefined)
  }

  const bump = (dir: 1 | -1, shiftKey: boolean) => {
    const curMm = parseToMm(draft ?? shown) ?? label.sizeMm
    const stepMm = shiftKey ? 1 : 0.1
    const nextMm = Math.max(0, Math.min(50, Math.round((curMm + dir * stepMm) * 100) / 100))
    setDraft(undefined)
    onCommitSize(label.entryId, nextMm)
  }

  const nextProfile: BevelProfile = label.profile === "fillet" ? "chamfer" : "fillet"

  return (
    <div
      style={{
        position: "absolute",
        left: label.x,
        top: label.y,
        transform: "translate(-50%, -100%)",
        display: "inline-flex",
        alignItems: "center",
        height: 24,
        borderRadius: 6,
        border: `1px solid ${label.color}`,
        backgroundColor: "rgba(26, 32, 40, 0.94)",
        color: "#F8FAFC",
        boxShadow: `0 0 0 1px ${label.color}, 0 4px 14px rgba(0,0,0,0.4)`,
        pointerEvents: "auto",
        zIndex: 18,
        overflow: "hidden",
      }}
      onPointerDown={blockOverlayEvent}
      onPointerMove={blockIdlePointer}
      onPointerUp={blockOverlayEvent}
      onClick={blockOverlayEvent}
    >
      <button
        type="button"
        title={label.profile === "fillet" ? "Fillet" : "Chamfer"}
        aria-label={label.profile === "fillet" ? "Switch to chamfer" : "Switch to fillet"}
        onMouseDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
        onClick={(e) => {
          e.stopPropagation()
          onToggleProfile(label.entryId, nextProfile)
        }}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          width: 24,
          height: "100%",
          padding: 0,
          border: "none",
          borderRight: "1px solid rgba(255,255,255,0.12)",
          background: "transparent",
          color: label.color,
          cursor: "pointer",
        }}
      >
        <Icon name={label.profile === "fillet" ? "fillet" : "chamfer"} size={13} />
      </button>
      <input
        ref={inputRef}
        className="adivi-num-input"
        type="text"
        inputMode="decimal"
        aria-label={`Bevel size (${lengthUnit})`}
        value={draft !== undefined ? draft : shown}
        onFocus={() => {
          setDraft(undefined)
        }}
        onMouseDown={(e) => {
          e.stopPropagation()
        }}
        onChange={(e) => {
          setDraft(e.target.value)
        }}
        onBlur={() => setDraft(undefined)}
        onPointerDown={blockOverlayEvent}
        onPointerMove={blockIdlePointer}
        onPointerUp={blockOverlayEvent}
        onClick={blockOverlayEvent}
        onKeyUp={blockOverlayEvent}
        onKeyDown={(e) => {
          e.stopPropagation()
          const isPrintable =
            e.key.length === 1 &&
            /[0-9.,]/.test(e.key) &&
            !e.ctrlKey &&
            !e.metaKey
          if (isPrintable && draft === undefined) {
            e.preventDefault()
            setDraft(e.key)
            return
          }
          if (e.key === "Backspace" && draft === undefined) {
            e.preventDefault()
            setDraft("")
            return
          }
          if (e.key === "ArrowUp") {
            e.preventDefault()
            bump(1, e.shiftKey)
          } else if (e.key === "ArrowDown") {
            e.preventDefault()
            bump(-1, e.shiftKey)
          } else if (e.key === "Enter") {
            e.preventDefault()
            commitRaw(e.currentTarget.value)
          } else if (e.key === "Escape") {
            e.preventDefault()
            setDraft(undefined)
            e.currentTarget.blur()
          }
        }}
        style={{
          width: 52,
          height: "100%",
          border: "none",
          background: "transparent",
          color: "#F8FAFC",
          padding: "0 4px",
          fontSize: 12,
          fontWeight: 700,
          fontVariantNumeric: "tabular-nums",
          textAlign: "center",
          outline: "none",
          boxSizing: "border-box",
          userSelect: "text",
          caretColor: draft === undefined ? "transparent" : "#F8FAFC",
        }}
      />
      <span
        style={{
          fontSize: 10.5,
          fontWeight: 600,
          color: "rgba(226, 232, 240, 0.72)",
          paddingRight: 6,
          pointerEvents: "none",
          userSelect: "none",
        }}
      >
        {lengthUnit}
      </span>
    </div>
  )
}
