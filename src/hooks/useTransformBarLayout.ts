import * as React from "react"

export const LANDSCAPE_SAFE_GAP = 16
export const LANDSCAPE_MAX_SECONDARY_SLOTS = 4
export const LANDSCAPE_TRANSFORM_GROUP_W = 132
export const LANDSCAPE_GROUP_GAP = 6
export const LANDSCAPE_SLOT_STEP = 32
export const LANDSCAPE_SECONDARY_BTN_W = 30
export const LANDSCAPE_SECONDARY_CHROME = 6
export const LANDSCAPE_ROW2_OFFSET_Y = 5

export function estimateExpandedInspectorWidth(viewportWidth: number): number {
  return Math.max(205, Math.min(252, Math.round(viewportWidth * 0.36)))
}

export interface RectLike {
  left: number
  right: number
  top: number
  bottom: number
  width: number
  height: number
}

export interface ComputeTransformBarLandscapeInput {
  viewportWidth: number
  topBarRect: RectLike | null
  inspectorRect: RectLike | null
  objectsRect: RectLike | null
  secondaryCount: number
  safeInsetLeft?: number
  safeInsetRight?: number
}

export interface TransformBarLandscapeLayout {
  active: true
  useSecondRow: boolean
  centerX: number
  maxSlots: number
  actualBarWidth: number
  freeLeft: number
  freeRight: number
  contextualMaxWidth: number
}

export interface TransformBarLayoutInactive {
  active: false
}

export type TransformBarLayoutResult =
  | TransformBarLandscapeLayout
  | TransformBarLayoutInactive

function hasVisibleRect(rect: RectLike | null): rect is RectLike {
  return Boolean(rect && rect.width > 0 && rect.height > 0)
}

export function computeTransformBarLandscapeWidth(
  secondaryCount: number,
  maxSlots: number
): number {
  const renderedSecondaryButtons =
    secondaryCount > maxSlots
      ? Math.max(1, maxSlots - 1) + 1
      : Math.max(0, secondaryCount)
  if (renderedSecondaryButtons === 0) {
    return LANDSCAPE_TRANSFORM_GROUP_W
  }
  return (
    LANDSCAPE_TRANSFORM_GROUP_W +
    LANDSCAPE_GROUP_GAP +
    LANDSCAPE_SECONDARY_CHROME +
    renderedSecondaryButtons * LANDSCAPE_SECONDARY_BTN_W +
    Math.max(0, renderedSecondaryButtons - 1) * 2
  )
}

export function computeTransformBarLandscapeLayout({
  viewportWidth,
  topBarRect,
  inspectorRect,
  objectsRect,
  secondaryCount,
  safeInsetLeft = 0,
  safeInsetRight = 0,
}: ComputeTransformBarLandscapeInput): TransformBarLandscapeLayout {
  const minSecondarySlots = Math.min(Math.max(1, secondaryCount), 2)
  const minBarWidth =
    LANDSCAPE_TRANSFORM_GROUP_W +
    LANDSCAPE_GROUP_GAP +
    LANDSCAPE_SECONDARY_CHROME +
    minSecondarySlots * LANDSCAPE_SECONDARY_BTN_W +
    Math.max(0, minSecondarySlots - 1) * 2

  const edgeLeft = Math.max(10, safeInsetLeft)
  const edgeRight = viewportWidth - Math.max(10, safeInsetRight)
  const expandedInspectorW = estimateExpandedInspectorWidth(viewportWidth)
  const hasInspector = hasVisibleRect(inspectorRect)
  const stableInspectorLeft = hasInspector
    ? Math.min(inspectorRect.left, inspectorRect.right - expandedInspectorW)
    : edgeRight - expandedInspectorW

  const row1Left = hasVisibleRect(topBarRect)
    ? topBarRect.right + LANDSCAPE_SAFE_GAP
    : edgeLeft + 256
  const row1Right = stableInspectorLeft - LANDSCAPE_SAFE_GAP
  const row1Free = row1Right - row1Left

  const row2Top = (hasVisibleRect(topBarRect) ? topBarRect.bottom : 40) + LANDSCAPE_ROW2_OFFSET_Y
  const row2Left =
    hasVisibleRect(objectsRect) && objectsRect.bottom > row2Top - 2
      ? objectsRect.right + LANDSCAPE_SAFE_GAP
      : edgeLeft
  const row2Right = hasInspector
    ? stableInspectorLeft - LANDSCAPE_SAFE_GAP
    : edgeRight

  const useSecondRow = row1Free < minBarWidth
  const freeLeft = useSecondRow ? row2Left : row1Left
  const freeRight = useSecondRow ? row2Right : row1Right
  const freeWidth = Math.max(minBarWidth, freeRight - freeLeft)

  const secondaryBudget =
    freeWidth -
    LANDSCAPE_TRANSFORM_GROUP_W -
    LANDSCAPE_GROUP_GAP -
    LANDSCAPE_SECONDARY_CHROME
  const rawMaxSlots = Math.max(1, Math.floor((secondaryBudget + 2) / LANDSCAPE_SLOT_STEP))
  const maxSlots =
    rawMaxSlots >= secondaryCount
      ? secondaryCount
      : Math.min(LANDSCAPE_MAX_SECONDARY_SLOTS, rawMaxSlots)
  const actualBarWidth = computeTransformBarLandscapeWidth(secondaryCount, maxSlots)

  const minCenter = freeLeft + actualBarWidth / 2
  const maxCenter = freeRight - actualBarWidth / 2
  const centerX =
    minCenter <= maxCenter
      ? Math.min(maxCenter, Math.max(minCenter, viewportWidth / 2))
      : (freeLeft + freeRight) / 2

  const contextualMaxWidth = Math.max(160, Math.floor(row2Right - row2Left))

  return {
    active: true,
    useSecondRow,
    centerX: Math.round(centerX * 2) / 2,
    maxSlots,
    actualBarWidth,
    freeLeft,
    freeRight,
    contextualMaxWidth,
  }
}

function readElementRect(el: Element | null): RectLike | null {
  if (!el) return null
  const r = el.getBoundingClientRect()
  return {
    left: r.left,
    right: r.right,
    top: r.top,
    bottom: r.bottom,
    width: r.width,
    height: r.height,
  }
}

export interface UseTransformBarLayoutOptions {
  viewportWidth: number
  viewportHeight: number
  isPhoneLandscape: boolean
  objectsCollapsed: boolean
  inspectorCollapsed: boolean
  toolMode: string
  textToolActive: boolean
  secondaryCount: number
}

export function useTransformBarLayout({
  viewportWidth,
  viewportHeight,
  isPhoneLandscape,
  objectsCollapsed,
  inspectorCollapsed,
  toolMode,
  textToolActive,
  secondaryCount,
}: UseTransformBarLayoutOptions): TransformBarLayoutResult {
  const [landscapeLayout, setLandscapeLayout] =
    React.useState<TransformBarLandscapeLayout | null>(null)

  React.useLayoutEffect(() => {
    if (!isPhoneLandscape) {
      setLandscapeLayout((prev) => (prev === null ? prev : null))
      return
    }

    const topBarEl = document.querySelector(".addhole-top-toolbar > div:first-child")
    const inspectorEl = document.querySelector(".addhole-inspector-panel")
    const objectsEl = document.querySelector(".addhole-objects-panel")

    const measure = () => {
      const next = computeTransformBarLandscapeLayout({
        viewportWidth,
        topBarRect: readElementRect(topBarEl),
        inspectorRect: readElementRect(inspectorEl),
        objectsRect: readElementRect(objectsEl),
        secondaryCount,
      })
      setLandscapeLayout((prev) => {
        if (
          prev &&
          prev.useSecondRow === next.useSecondRow &&
          prev.centerX === next.centerX &&
          prev.maxSlots === next.maxSlots &&
          prev.actualBarWidth === next.actualBarWidth &&
          prev.freeLeft === next.freeLeft &&
          prev.freeRight === next.freeRight &&
          prev.contextualMaxWidth === next.contextualMaxWidth
        ) {
          return prev
        }
        return next
      })
    }

    let pendingRaf: number | null = null
    const scheduleMeasure = () => {
      if (pendingRaf !== null) return
      pendingRaf = window.requestAnimationFrame(() => {
        pendingRaf = null
        measure()
      })
    }

    measure()
    scheduleMeasure()

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(scheduleMeasure)
      for (const el of [topBarEl, inspectorEl, objectsEl]) {
        if (el) ro.observe(el)
      }
    }

    return () => {
      if (pendingRaf !== null) window.cancelAnimationFrame(pendingRaf)
      ro?.disconnect()
    }
  }, [
    viewportWidth,
    viewportHeight,
    isPhoneLandscape,
    objectsCollapsed,
    inspectorCollapsed,
    toolMode,
    textToolActive,
    secondaryCount,
  ])

  if (!isPhoneLandscape) {
    return { active: false }
  }

  if (landscapeLayout) {
    return landscapeLayout
  }

  return computeTransformBarLandscapeLayout({
    viewportWidth,
    topBarRect: null,
    inspectorRect: null,
    objectsRect: null,
    secondaryCount,
  })
}
