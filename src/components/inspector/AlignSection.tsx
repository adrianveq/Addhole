import { Icon } from "../Icon"
import { axisInk } from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface AlignSectionProps {
  rSm: number
  accentBorder: string
  handleAlignSelected: (axis: "x" | "y" | "z", mode: "min" | "center" | "max") => void
  onAlignHoverChange?: (
    preview: { axis: "x" | "y" | "z"; mode: "min" | "center" | "max" } | null
  ) => void
}

export function AlignSection({
  rSm,
  accentBorder,
  handleAlignSelected,
  onAlignHoverChange,
}: AlignSectionProps) {
  const t = useT()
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
        {t("inspector.align.title")}
      </span>
      {(["x", "y", "z"] as const).map((ax) => (
        <div
          key={ax}
          style={{
            display: "grid",
            gridTemplateColumns: "24px repeat(3, 1fr)",
            gap: 4,
            alignItems: "center",
          }}
        >
          <span
            style={{
              fontSize: 12,
              fontWeight: 800,
              color: axisInk(ax),
              textTransform: "uppercase",
            }}
          >
            {ax}
          </span>
          {(["min", "center", "max"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              title={t("inspector.align.btn", {
                axis: ax.toUpperCase(),
                mode: t(`inspector.align.${mode}` as const),
              })}
              onClick={() => handleAlignSelected(ax, mode)}
              onPointerEnter={() => onAlignHoverChange?.({ axis: ax, mode })}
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
                name={`align-${ax}-${mode}`}
                size={16}
                accent={accentBorder}
              />
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}
