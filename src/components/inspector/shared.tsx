import * as React from "react"
import { neutralChipBtn } from "../../styles/uiStyles"
import { Icon } from "../Icon"

export const axisInk = (ax: "x" | "y" | "z") =>
  ax === "x" ? "#EB9090" : ax === "y" ? "#78D896" : "#84B4F8"

export const RESET_ORANGE = "#F6C09A"
export const ACCEPT_GREEN = "#9DD9B4"

export function limitToTwoDecimals(value: string): string {
  const decimalIndex = value.indexOf(".")
  return decimalIndex < 0 ? value : value.slice(0, decimalIndex + 3)
}

export const sectionHead: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  height: 16,
  minHeight: 16,
}

export const sectionTitle: React.CSSProperties = {
  fontSize: 12.5,
  fontWeight: 700,
  color: "#94A3B8",
  lineHeight: "16px",
}

/** Same height as the section title so these controls never grow the panel. */
export const miniChip = (active = false): React.CSSProperties => ({
  ...neutralChipBtn(active),
  height: 16,
  minWidth: 16,
  padding: 0,
  borderRadius: 4,
  flexShrink: 0,
})

export function TransformSectionActions({
  modified,
  acceptTitle,
  onAccept,
  resetTitle,
  onReset,
  children,
}: {
  modified: boolean
  acceptTitle: string
  onAccept: () => void
  resetTitle: string
  onReset: () => void
  children?: React.ReactNode
}) {
  return (
    <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
      {modified && (
        <>
          <button
            type="button"
            title={acceptTitle}
            onClick={onAccept}
            style={{ ...miniChip(false), color: ACCEPT_GREEN }}
          >
            <Icon name="check" size={10} />
          </button>
          <button
            type="button"
            title={resetTitle}
            onClick={onReset}
            style={{ ...miniChip(false), color: RESET_ORANGE }}
          >
            <Icon name="reset" size={10} />
          </button>
        </>
      )}
      {children}
    </div>
  )
}
