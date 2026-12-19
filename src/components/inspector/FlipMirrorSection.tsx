import React from "react"
import { neutralChipBtn } from "../../styles/uiStyles"
import { axisInk } from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface FlipMirrorSectionProps {
  rSm: number
  handleMirrorAxis: (axis: "x" | "y" | "z", space?: "local" | "global") => void
  handleSymmetrizeAxis: (axis: "x" | "y" | "z", space?: "local" | "global") => void
  onMirrorHoverChange?: (
    preview: { mode: "mirror" | "flip"; axis: "x" | "y" | "z"; space?: "local" | "global" } | null
  ) => void
  mirrorSpace?: "local" | "global"
  setMirrorSpace?: (space: "local" | "global") => void
}

export function FlipMirrorSection({
  rSm,
  handleMirrorAxis,
  handleSymmetrizeAxis,
  onMirrorHoverChange,
  mirrorSpace,
  setMirrorSpace,
}: FlipMirrorSectionProps) {
  const t = useT()
  const [localSpace, setLocalSpace] = React.useState<"local" | "global">("local")
  const space = mirrorSpace ?? localSpace
  const setSpace = setMirrorSpace ?? setLocalSpace

  const groups = [
    {
      mode: "flip" as const,
      label: t("transform.flipGroup"),
      titleKey: "transform.flipAxis",
      onClick: (ax: "x" | "y" | "z") => handleMirrorAxis(ax, space),
    },
    {
      mode: "mirror" as const,
      label: t("transform.mirrorGroup"),
      titleKey: "transform.mirrorAxis",
      onClick: (ax: "x" | "y" | "z") => handleSymmetrizeAxis(ax, space),
    },
  ] as const

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        paddingTop: 10,
        borderTop: "1px solid rgba(255,255,255,0.12)",
      }}
    >
      {groups.map((group) => (
        <div
          key={group.mode}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <span style={{ fontSize: 12.5, fontWeight: 700, color: "#94A3B8" }}>
            {group.label}
          </span>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1fr)",
              gap: 4,
            }}
          >
            {(["x", "y", "z"] as const).map((ax) => {
              const color = axisInk(ax)
              return (
                <button
                  key={ax}
                  type="button"
                  title={t(group.titleKey, { axis: ax.toUpperCase() })}
                  onClick={() => {
                    onMirrorHoverChange?.(null)
                    group.onClick(ax)
                  }}
                  onPointerEnter={() =>
                    onMirrorHoverChange?.({ mode: group.mode, axis: ax, space })
                  }
                  onPointerLeave={() => onMirrorHoverChange?.(null)}
                  style={{
                    height: 26,
                    borderRadius: Math.min(4, rSm),
                    border: "1px solid rgba(255,255,255,0.14)",
                    backgroundColor: "rgba(255,255,255,0.06)",
                    color,
                    fontSize: 12,
                    fontWeight: 700,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    padding: 0,
                  }}
                >
                  {ax.toUpperCase()}
                </button>
              )
            })}
          </div>
        </div>
      ))}

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <span style={{ fontSize: 12.5, fontWeight: 700, color: "#94A3B8" }}>
          Space
        </span>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 4,
          }}
        >
          {(["local", "global"] as const).map((mode) => {
            const active = space === mode
            return (
              <button
                key={mode}
                type="button"
                onClick={() => setSpace(mode)}
                style={{
                  ...neutralChipBtn(active),
                  height: 28,
                  fontSize: 12,
                  fontWeight: 700,
                }}
              >
                {mode === "local" ? "Local" : "Global"}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
