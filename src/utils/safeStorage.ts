export function safeGetItem(key: string): string | null {
  try {
    if (typeof window === "undefined") return null
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

export function safeGetItemWithLegacy(key: string, legacyKey: string): string | null {
  const current = safeGetItem(key)
  if (current !== null) return current
  const legacy = safeGetItem(legacyKey)
  if (legacy !== null) {
    safeSetItem(key, legacy)
    safeRemoveItem(legacyKey)
  }
  return legacy
}

export function safeSetItem(key: string, value: string): void {
  try {
    if (typeof window === "undefined") return
    window.localStorage.setItem(key, value)
  } catch {
    // Ignore storage failures (private mode, sandboxed iframe, quota exceeded)
  }
}

export function safeRemoveItem(key: string): void {
  try {
    if (typeof window === "undefined") return
    window.localStorage.removeItem(key)
  } catch {
    // Ignore storage failures (private mode, sandboxed iframe)
  }
}
