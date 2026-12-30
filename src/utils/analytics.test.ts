import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  ANALYTICS_OPTOUT_KEY,
  UMAMI_DISABLED_KEY,
  __resetAnalyticsStateForTests,
  getDurationBucket,
  getFileSizeBucket,
  isAnalyticsEnabled,
  isLocalAnalyticsHost,
  setAnalyticsEnabled,
  trackAppError,
  trackExport,
  trackImport,
  trackToolUsed,
} from "./analytics"

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    },
  }
}

describe("analytics helpers", () => {
  it("classifies duration buckets accurately", () => {
    expect(getDurationBucket(0)).toBe("<30s")
    expect(getDurationBucket(29_999)).toBe("<30s")
    expect(getDurationBucket(30_000)).toBe("30s-2m")
    expect(getDurationBucket(119_999)).toBe("30s-2m")
    expect(getDurationBucket(120_000)).toBe("2m-10m")
    expect(getDurationBucket(600_000)).toBe("10m-30m")
    expect(getDurationBucket(1_800_000)).toBe(">30m")
    expect(getDurationBucket(Number.NaN)).toBe("<30s")
  })

  it("classifies file size buckets accurately", () => {
    expect(getFileSizeBucket(1024)).toBe("<100kb")
    expect(getFileSizeBucket(100 * 1024)).toBe("100kb-1mb")
    expect(getFileSizeBucket(1024 * 1024)).toBe("1mb-10mb")
    expect(getFileSizeBucket(10 * 1024 * 1024)).toBe(">10mb")
    expect(getFileSizeBucket(Number.POSITIVE_INFINITY)).toBe("<100kb")
  })

  it("detects local hosts and file protocol", () => {
    expect(isLocalAnalyticsHost("localhost", "http:")).toBe(true)
    expect(isLocalAnalyticsHost("127.0.0.1", "http:")).toBe(true)
    expect(isLocalAnalyticsHost("[::1]", "http:")).toBe(true)
    expect(isLocalAnalyticsHost("printer.local", "http:")).toBe(true)
    expect(isLocalAnalyticsHost("addhole.adivi.pl", "file:")).toBe(true)
    expect(isLocalAnalyticsHost("addhole.adivi.pl", "https:")).toBe(false)
    expect(isLocalAnalyticsHost("", "https:")).toBe(true)
  })
})

describe("analytics opt-out and session guards", () => {
  const originalWindow = globalThis.window
  let trackSpy: ReturnType<typeof vi.fn>
  let storage: Storage

  beforeEach(() => {
    __resetAnalyticsStateForTests()
    storage = createMemoryStorage()
    trackSpy = vi.fn()
    vi.stubGlobal("window", {
      localStorage: storage,
      location: {
        hostname: "addhole.adivi.pl",
        protocol: "https:",
      },
      umami: { track: trackSpy },
    })
  })

  afterEach(() => {
    __resetAnalyticsStateForTests()
    if (originalWindow === undefined) {
      vi.unstubAllGlobals()
    } else {
      vi.stubGlobal("window", originalWindow)
    }
  })

  it("syncs opt-out keys in localStorage and suppresses events when disabled", () => {
    expect(isAnalyticsEnabled()).toBe(true)

    setAnalyticsEnabled(false)
    expect(isAnalyticsEnabled()).toBe(false)
    expect(storage.getItem(ANALYTICS_OPTOUT_KEY)).toBe("1")
    expect(storage.getItem(UMAMI_DISABLED_KEY)).toBe("1")

    trackExport("stl", { multi: false })
    trackImport("stl", 50_000)
    trackToolUsed("bevel")
    trackAppError("runtime")
    expect(trackSpy).not.toHaveBeenCalled()

    setAnalyticsEnabled(true)
    expect(isAnalyticsEnabled()).toBe(true)
    expect(storage.getItem(ANALYTICS_OPTOUT_KEY)).toBeNull()
    expect(storage.getItem(UMAMI_DISABLED_KEY)).toBeNull()

    trackExport("3mf", { multi: true })
    expect(trackSpy).toHaveBeenCalledWith("export", { format: "3mf", multi: true })
  })

  it("deduplicates tool_used events per session", () => {
    trackToolUsed("Bevel")
    trackToolUsed("bevel")
    trackToolUsed("hollow")
    expect(trackSpy).toHaveBeenCalledTimes(2)
    expect(trackSpy).toHaveBeenNthCalledWith(1, "tool_used", { tool: "bevel" })
    expect(trackSpy).toHaveBeenNthCalledWith(2, "tool_used", { tool: "hollow" })
  })

  it("caps app_error events at 5 per session", () => {
    for (let i = 0; i < 8; i += 1) {
      trackAppError("runtime")
    }
    expect(trackSpy).toHaveBeenCalledTimes(5)
    expect(trackSpy).toHaveBeenCalledWith("app_error", { kind: "runtime" })
  })
})
