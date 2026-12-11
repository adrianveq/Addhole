import pkg from "../../package.json"

export const APP_VERSION = `v${pkg.version}`
export const OCCT_CDN = "https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist"

/** Assembly-only: show each child with its own color instead of one unified mesh. */
export const GROUP_COLOR_TRANSPARENT = "__group_transparent__"

export function isGroupColorTransparent(color: string | undefined): boolean {
  return color === GROUP_COLOR_TRANSPARENT
}

export const PALETTE = [
  "#E2E8F0",
  "#38BDF8",
  "#F59E0B",
  "#10B981",
  "#D946EF",
  "#A78BFA",
  "#1E293B",
]

export const IDB_NAME = "Adivi3DStudioDB"
export const IDB_STORE = "autosave"
