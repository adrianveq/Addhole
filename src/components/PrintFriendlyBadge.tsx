import * as React from "react"

export function NozzleIconSvg() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path
        d="M2 2.2h6v2.2L5.8 6.8H4.2L2 4.4V2.2Z"
        fill="currentColor"
      />
      <path
        d="M5 7.8v0.6a0.9 0.9 0 0 1-0.9 0.9H2"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function PrintFriendlyBadge({
  title,
  color = "#94A3B8",
}: {
  title: string
  color?: string
}) {
  return (
    <span
      title={title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: 11,
        height: 11,
        flexShrink: 0,
        color,
      }}
    >
      <NozzleIconSvg />
    </span>
  )
}
