import { Icon } from "../Icon"
import { axisInk } from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface AlignSectionProps {
  rSm: number
  accentBorder: string
  handleAlignSelected: (axis: "x" | "y" | "z", mode: "min" | "center" | "max") => void
  handleDistributeSelected?: (axis: "x" | "y" | "z") => void
  canDistribute?: boolean
  onAlignHoverChange?: (
    preview: { axis: "x" | "y" | "z"; mode: "min" | "center" | "max" | "distribute" } | null
  ) => void
}

export function AlignSection({
  rSm,
  handleDistributeSelected,
  canDistribute = false,
  onAlignHoverChange,
}: AlignSectionProps) {
  const t = useT()
  if (!canDistribute || !handleDistributeSelected) return null
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        paddingBottom: 10,
        borderBottom: "1px solid rgba(255,255,255,0.12)",
      }}
    >
      <span style={{ fontSize: 12.5, fontWeight: 700, color: "#94A3B8" }}>
        {t("inspector.distribute.title")}
      </span>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: 4,
        }}
      >
        {(["x", "y", "z"] as const).map((ax) => (
          <button
            key={ax}
            type="button"
            title={t("inspector.distribute.btn", { axis: ax.toUpperCase() })}
            onClick={() => handleDistributeSelected(ax)}
            onPointerEnter={() =>
              onAlignHoverChange?.({ axis: ax, mode: "distribute" })
            }
            onPointerLeave={() => onAlignHoverChange?.(null)}
            style={{
              height: 26,
              borderRadius: Math.min(4, rSm),
              border: "1px solid rgba(255,255,255,0.14)",
              backgroundColor: "rgba(255,255,255,0.06)",
              color: "#E2E8F0",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              padding: 0,
            }}
          >
            <Icon
              name={`distribute-${ax}`}
              size={16}
              accent={axisInk(ax)}
            />
          </button>
        ))}
      </div>
    </div>
  )
}
