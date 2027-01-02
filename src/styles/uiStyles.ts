import * as React from "react"
import { safeGetItemWithLegacy, safeRemoveItem, safeSetItem } from "../utils/safeStorage"

export function rangePctStyle(
  value: number,
  min: number,
  max: number
): React.CSSProperties {
  const span = max - min
  const pct =
    span > 0 ? Math.max(0, Math.min(100, ((value - min) / span) * 100)) : 0
  return { "--range-pct": `${pct}%` } as React.CSSProperties
}

/** Centralized stacking layers across Addhole (see AGENTS.md: viewport overlays <= 6). */
export const Z = {
  viewportOverlay: 6,
  panel: 10,
  welcome: 11,
  banner: 20,
  modal: 30,
  overlay: 40,
  popover: 50,
} as const

export const MODAL_WIDTH_SM = 340
export const MODAL_WIDTH_MD = 420
export const MODAL_WIDTH_LG = 500

export const DEFAULT_UI_THEME = {
  accent: "#10727F",
  background: "#181E26",
  surface: "#10161F",
}

/** Centralized neutral & semantic UI color tokens (see :root in src/styles.css). */
export const UI_COLORS = {
  text: "var(--addhole-text, #E2E8F0)",
  textSecondary: "var(--addhole-text-secondary, #CBD5E1)",
  textMuted: "var(--addhole-text-muted, #94A3B8)",
  bg: "var(--addhole-bg, #181E26)",
  pillBg: "var(--addhole-bg-pill, rgba(24, 30, 38, 0.94))",
  pillBgSoft: "var(--addhole-bg-pill-soft, rgba(24, 30, 38, 0.85))",
  overlayBg: "var(--addhole-bg-overlay, rgba(24, 30, 38, 0.92))",
  surface: "var(--addhole-surface, #10161F)",
} as const

export const modalBackdrop: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  backgroundColor: "rgba(0, 0, 0, 0.72)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding:
    "max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left))",
  boxSizing: "border-box",
  zIndex: Z.modal,
}

export const neutralChipBtn = (active: boolean): React.CSSProperties => ({
  height: 24,
  minWidth: 26,
  padding: "0 6px",
  borderRadius: 5,
  border: active
    ? "1px solid var(--addhole-accent-border, #5399A2)"
    : "1px solid rgba(255,255,255,0.16)",
  backgroundColor: active
    ? "var(--addhole-accent-soft, rgba(13,148,136,0.22))"
    : "rgba(255,255,255,0.06)",
  color: active ? UI_COLORS.text : UI_COLORS.textSecondary,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  lineHeight: 1,
})

export const iconBtn = (color: string): React.CSSProperties => ({
  background: "none",
  border: "none",
  color,
  padding: 0,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
})

export const lbl: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 4,
  fontSize: 11.5,
  fontWeight: 600,
  color: UI_COLORS.textMuted,
  textAlign: "center",
}

export const inp: React.CSSProperties = {
  width: "100%",
  height: 28,
  borderRadius: 5,
  border: "1px solid rgba(255,255,255,0.16)",
  backgroundColor: "rgba(255,255,255,0.07)",
  color: UI_COLORS.text,
  padding: "0 4px",
  fontSize: 12.5,
  fontWeight: 700,
  textAlign: "center",
  outline: "none",
  boxSizing: "border-box",
}

export const DEFAULT_SURFACE_OPACITY = 0.7

export type UiTheme = {
  accent: string
  background: string
  surface: string
}

const THEME_STORAGE_KEY = "addhole-ui-colors"
const LEGACY_THEME_STORAGE_KEY = "adivi-ui-colors"

function expandHex(hex: string): string | null {
  const n = hex.trim().replace("#", "")
  const full = n.length === 3 ? n.split("").map((c) => c + c).join("") : n
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null
  return full.toLowerCase()
}

export function hexToRgba(hex: string, alpha: number): string {
  const full = expandHex(hex)
  if (!full) return `rgba(24, 30, 38, ${alpha})`
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function lightenHex(hex: string, amount: number): string {
  const full = expandHex(hex)
  if (!full) return DEFAULT_UI_THEME.accent
  const mix = (channel: number) =>
    Math.round(channel + (255 - channel) * amount)
      .toString(16)
      .padStart(2, "0")
  return `#${mix(parseInt(full.slice(0, 2), 16))}${mix(parseInt(full.slice(2, 4), 16))}${mix(parseInt(full.slice(4, 6), 16))}`
}

export function readStoredUiTheme(): Partial<UiTheme> {
  try {
    const raw = safeGetItemWithLegacy(THEME_STORAGE_KEY, LEGACY_THEME_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Partial<UiTheme>
    const next: Partial<UiTheme> = {}
    if (parsed.accent && expandHex(parsed.accent)) next.accent = `#${expandHex(parsed.accent)}`
    if (parsed.background && expandHex(parsed.background)) {
      next.background = `#${expandHex(parsed.background)}`
    }
    if (parsed.surface && expandHex(parsed.surface)) next.surface = `#${expandHex(parsed.surface)}`
    return next
  } catch {
    return {}
  }
}

export function writeStoredUiTheme(theme: UiTheme): void {
  safeSetItem(THEME_STORAGE_KEY, JSON.stringify(theme))
}

export function clearStoredUiTheme(): void {
  safeRemoveItem(THEME_STORAGE_KEY)
safeRemoveItem(LEGACY_THEME_STORAGE_KEY)
}

export const ACCENT_GRADIENT =
  "linear-gradient(to bottom, rgba(255, 255, 255, 0.06) 0%, rgba(255, 255, 255, 0) 100%)"

export const SPECIAL_TOOL_COLOR = "#3A7CA5"

export function createThemeHelpers(
  accent: string,
  accentBorder: string,
  radius: number,
  surface = DEFAULT_UI_THEME.surface
) {
  const rSm = Math.max(0, radius - 2)
  const surfaceFill = hexToRgba(surface, DEFAULT_SURFACE_OPACITY)

  const glass: React.CSSProperties = {
    backgroundColor: surfaceFill,
    backdropFilter: "blur(8px)",
    border: "1px solid rgba(255,255,255,0.08)",
    boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
    color: UI_COLORS.text,
  }

  const sqToolBtn = (active = false): React.CSSProperties => ({
    ...glass,
    width: 34,
    height: 34,
    borderRadius: rSm,
    backgroundColor: active ? accent : glass.backgroundColor,
    backgroundImage: active ? ACCENT_GRADIENT : undefined,
    borderColor: active ? accentBorder : "rgba(255,255,255,0.1)",
    color: active ? "#FFFFFF" : "#CBD5E1",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    flexShrink: 0,
    padding: 0,
  })

  const subtleSqBtn = (active = false): React.CSSProperties => ({
    ...glass,
    width: 30,
    height: 30,
    borderRadius: rSm,
    backgroundColor: active ? "rgba(255,255,255,0.12)" : glass.backgroundColor,
    borderColor: active ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.1)",
    color: active ? "#FFFFFF" : "#CBD5E1",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    flexShrink: 0,
    padding: 0,
  })

  const contextualBtnStyle = (active = false): React.CSSProperties => ({
    backgroundColor: active ? accent : surfaceFill,
    backgroundImage: active ? ACCENT_GRADIENT : undefined,
    backdropFilter: "blur(8px)",
    border: `1px solid ${active ? accentBorder : "rgba(255,255,255,0.1)"}`,
    color: active ? "#FFFFFF" : "#E2E8F0",
    height: 31,
    padding: "0 11px",
    borderRadius: rSm,
    fontSize: 12.5,
    fontWeight: 600,
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    cursor: "pointer",
  })

  const ctxMenuItemStyle: React.CSSProperties = {
    width: "100%",
    padding: "7px 10px",
    borderRadius: Math.min(5, rSm),
    border: "none",
    background: "transparent",
    color: UI_COLORS.text,
    fontSize: 12.5,
    fontWeight: 600,
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    cursor: "pointer",
    textAlign: "left",
  }

  return {
    rSm,
    glass,
    sqToolBtn,
    subtleSqBtn,
    contextualBtnStyle,
    ctxMenuItemStyle,
  }
}
