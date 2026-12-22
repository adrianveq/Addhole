/** Formats an integer with a non-breaking space as the thousands separator (e.g. 1 234 567). Locale independent. */
export function formatInt(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0")
}
