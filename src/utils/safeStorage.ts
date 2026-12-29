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

export function clearStoredSettings(excludeKeys: readonly string[] = []): void {
  try {
    if (typeof window === "undefined") return
    const excluded = new Set(excludeKeys)
    const keysToRemove: string[] = []
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i)
      if (!key || excluded.has(key)) continue
      if (key.startsWith("addhole") || key.startsWith("adivi")) {
        keysToRemove.push(key)
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key)
    }
  } catch {
    // Ignore storage failures (private mode, sandboxed iframe)
  }
}
