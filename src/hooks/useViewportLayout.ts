import * as React from "react"

export const PHONE_LANDSCAPE_MAX_HEIGHT = 520
export const PHONE_LANDSCAPE_MIN_WIDTH = 760
export const DUAL_PANEL_LANDSCAPE_MIN_WIDTH = 800

export function isPhoneLandscapeViewport(width: number, height: number): boolean {
  return width >= PHONE_LANDSCAPE_MIN_WIDTH && height <= PHONE_LANDSCAPE_MAX_HEIGHT && width > height
}

export function isPortraitMobileViewport(width: number, height: number): boolean {
  return width < PHONE_LANDSCAPE_MIN_WIDTH || (width <= 900 && height > PHONE_LANDSCAPE_MAX_HEIGHT)
}

export function isSinglePanelOnlyViewport(width: number, height: number): boolean {
  return (
    isPortraitMobileViewport(width, height) ||
    (isPhoneLandscapeViewport(width, height) && width < DUAL_PANEL_LANDSCAPE_MIN_WIDTH)
  )
}

export interface ViewportLayoutState {
  width: number
  height: number
  isPhoneLandscape: boolean
  isPortraitMobile: boolean
  isSinglePanelOnly: boolean
}

const SERVER_SNAPSHOT: ViewportLayoutState = {
  width: 1280,
  height: 800,
  isPhoneLandscape: false,
  isPortraitMobile: false,
  isSinglePanelOnly: false,
}

function buildSnapshot(width: number, height: number): ViewportLayoutState {
  return {
    width,
    height,
    isPhoneLandscape: isPhoneLandscapeViewport(width, height),
    isPortraitMobile: isPortraitMobileViewport(width, height),
    isSinglePanelOnly: isSinglePanelOnlyViewport(width, height),
  }
}

let cachedSnapshot: ViewportLayoutState | null = null
let pendingRafId: number | null = null
let listenersAttached = false
const subscribers = new Set<() => void>()

function getSnapshot(): ViewportLayoutState {
  if (typeof window === "undefined") return SERVER_SNAPSHOT
  const width = window.innerWidth
  const height = window.innerHeight
  if (!cachedSnapshot || cachedSnapshot.width !== width || cachedSnapshot.height !== height) {
    cachedSnapshot = buildSnapshot(width, height)
  }
  return cachedSnapshot
}

function getIsPhoneLandscapeSnapshot(): boolean {
  return getSnapshot().isPhoneLandscape
}

function getServerSnapshot(): ViewportLayoutState {
  return SERVER_SNAPSHOT
}

function getServerIsPhoneLandscapeSnapshot(): boolean {
  return false
}

function flushViewportUpdate() {
  pendingRafId = null
  const prev = cachedSnapshot
  const next = getSnapshot()
  if (prev === next) return
  for (const listener of subscribers) {
    listener()
  }
}

function scheduleViewportUpdate() {
  if (pendingRafId !== null || typeof window === "undefined") return
  pendingRafId = window.requestAnimationFrame(flushViewportUpdate)
}

function attachListeners() {
  if (listenersAttached || typeof window === "undefined") return
  listenersAttached = true
  window.addEventListener("resize", scheduleViewportUpdate)
  window.addEventListener("orientationchange", scheduleViewportUpdate)
  window.visualViewport?.addEventListener("resize", scheduleViewportUpdate)
}

function detachListeners() {
  if (!listenersAttached || typeof window === "undefined") return
  listenersAttached = false
  if (pendingRafId !== null) {
    window.cancelAnimationFrame(pendingRafId)
    pendingRafId = null
  }
  window.removeEventListener("resize", scheduleViewportUpdate)
  window.removeEventListener("orientationchange", scheduleViewportUpdate)
  window.visualViewport?.removeEventListener("resize", scheduleViewportUpdate)
}

function subscribe(listener: () => void): () => void {
  subscribers.add(listener)
  attachListeners()
  return () => {
    subscribers.delete(listener)
    if (subscribers.size === 0) {
      detachListeners()
    }
  }
}

export function useViewportLayout(): ViewportLayoutState {
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}

export function useIsPhoneLandscape(): boolean {
  return React.useSyncExternalStore(
    subscribe,
    getIsPhoneLandscapeSnapshot,
    getServerIsPhoneLandscapeSnapshot
  )
}
