export const fmt = (n: number): string =>
  Number.isFinite(n) ? n.toFixed(2) : "0.00"

export const fmtTransform = (n: number): string =>
  Number.isFinite(n) ? n.toFixed(2) : "0.00"

export const uid = (tag = "obj"): string =>
  `${tag}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Formats an integer with a non-breaking space as the thousands separator (e.g. 1 234 567). Locale independent. */
export function formatInt(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, "\u00A0")
}
