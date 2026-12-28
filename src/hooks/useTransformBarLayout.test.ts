import { describe, expect, it } from "vitest"
import {
  computeTransformBarLandscapeLayout,
  LANDSCAPE_MAX_SECONDARY_SLOTS,
  LANDSCAPE_SAFE_GAP,
  type RectLike,
} from "./useTransformBarLayout"
import {
  isPhoneLandscapeViewport,
  isPortraitMobileViewport,
  isSinglePanelOnlyViewport,
} from "./useViewportLayout"

function rect(left: number, top: number, width: number, height: number): RectLike {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
  }
}

interface PhoneCase {
  name: string
  width: number
  height: number
  insetLeft: number
  insetRight: number
  insetTop?: number
  inspectorCollapsedW: number
  objectsCollapsedW: number
  inspectorExpanded: boolean
  objectsExpanded: boolean
  secondaryCount?: number
}

function buildSimulatedRects(c: PhoneCase) {
  const top = Math.max(8, c.insetTop ?? 0)
  const left = Math.max(10, c.insetLeft)
  const right = c.width - Math.max(10, c.insetRight)

  // 7 buttons * 32px + 6 gaps * 4px = 248px
  const topBarRect = rect(left, top, 248, 32)

  const singleOnly = isSinglePanelOnlyViewport(c.width, c.height)
  const hideObjects = singleOnly && c.inspectorExpanded
  const hideInspector = singleOnly && c.objectsExpanded

  const objectsRect = hideObjects
    ? rect(0, 0, 0, 0)
    : c.objectsExpanded
      ? rect(
          left,
          top + 37,
          Math.max(190, Math.min(236, Math.round(c.width * 0.34))),
          Math.max(120, c.height - top - 116)
        )
      : rect(left, top + 37, c.objectsCollapsedW, 32)

  const inspectorW = c.inspectorExpanded
    ? Math.max(205, Math.min(252, Math.round(c.width * 0.36)))
    : c.inspectorCollapsedW
  const inspectorH = c.inspectorExpanded
    ? Math.max(140, c.height - top - 52)
    : 32
  const inspectorRect = hideInspector
    ? rect(0, 0, 0, 0)
    : rect(right - inspectorW, top, inspectorW, inspectorH)

  return { topBarRect, objectsRect, inspectorRect }
}

const POPULAR_LANDSCAPE_PHONES: PhoneCase[] = [
  // Compact Android 640×360
  {
    name: "Compact Android 640×360 (collapsed, EN)",
    width: 640,
    height: 360,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 170,
    objectsCollapsedW: 120,
    inspectorExpanded: false,
    objectsExpanded: false,
  },
  {
    name: "Compact Android 640×360 (collapsed, PL long label)",
    width: 640,
    height: 360,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: false,
    objectsExpanded: false,
  },
  // iPhone SE 667×375 and browser-bar 667×320
  {
    name: "iPhone SE 667×375 (collapsed, PL)",
    width: 667,
    height: 375,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: false,
    objectsExpanded: false,
  },
  {
    name: "iPhone SE 667×320 (browser bar, inspector open)",
    width: 667,
    height: 320,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: true,
    objectsExpanded: false,
  },
  // User's exact screenshot viewport 681×506
  {
    name: "User screenshot 681×506 (collapsed, EN)",
    width: 681,
    height: 506,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 178,
    objectsCollapsedW: 130,
    inspectorExpanded: false,
    objectsExpanded: false,
  },
  {
    name: "User screenshot 681×506 (collapsed, PL)",
    width: 681,
    height: 506,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: false,
    objectsExpanded: false,
  },
  {
    name: "User screenshot 681×506 (objects open)",
    width: 681,
    height: 506,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: false,
    objectsExpanded: true,
  },
  // Galaxy S8/S9 740×360
  {
    name: "Galaxy S8/S9 740×360 (collapsed, PL)",
    width: 740,
    height: 360,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: false,
    objectsExpanded: false,
  },
  {
    name: "Galaxy S8/S9 740×360 (inspector open, single-panel)",
    width: 740,
    height: 360,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: true,
    objectsExpanded: false,
  },
  // Galaxy S21/S22 780×360 & 800×360 (dual-panel boundary)
  {
    name: "Galaxy S21 780×360 (dual panels open)",
    width: 780,
    height: 360,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: true,
    objectsExpanded: true,
  },
  {
    name: "Galaxy S22 800×360 (dual panels open)",
    width: 800,
    height: 360,
    insetLeft: 0,
    insetRight: 0,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: true,
    objectsExpanded: true,
  },
  // iPhone 13/14/15/16 844×390 (47px notch insets)
  {
    name: "iPhone 14 844×390 notched (collapsed, PL)",
    width: 844,
    height: 390,
    insetLeft: 47,
    insetRight: 47,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: false,
    objectsExpanded: false,
  },
  {
    name: "iPhone 14 844×390 notched (dual panels open)",
    width: 844,
    height: 390,
    insetLeft: 47,
    insetRight: 47,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: true,
    objectsExpanded: true,
  },
  // Pixel 8/9 & Galaxy S24 915×412 (32px notch insets)
  {
    name: "Pixel 8 / Galaxy S24 915×412 (collapsed, PL)",
    width: 915,
    height: 412,
    insetLeft: 32,
    insetRight: 32,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: false,
    objectsExpanded: false,
  },
  {
    name: "Pixel 8 / Galaxy S24 915×412 (dual panels open)",
    width: 915,
    height: 412,
    insetLeft: 32,
    insetRight: 32,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: true,
    objectsExpanded: true,
  },
  // iPhone 15/16 Pro Max 932×430 (59px Dynamic Island insets)
  {
    name: "iPhone 16 Pro Max 932×430 island (collapsed, PL)",
    width: 932,
    height: 430,
    insetLeft: 59,
    insetRight: 59,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: false,
    objectsExpanded: false,
  },
  {
    name: "iPhone 16 Pro Max 932×430 island (dual panels open)",
    width: 932,
    height: 430,
    insetLeft: 59,
    insetRight: 59,
    inspectorCollapsedW: 196,
    objectsCollapsedW: 132,
    inspectorExpanded: true,
    objectsExpanded: true,
  },
]

describe("viewport classification", () => {
  it("classifies portrait phones and keyboard-shrunk portrait as portrait mobile", () => {
    expect(isPortraitMobileViewport(390, 844)).toBe(true)
    expect(isPhoneLandscapeViewport(390, 844)).toBe(false)
    // On-screen keyboard open in portrait
    expect(isPortraitMobileViewport(390, 420)).toBe(true)
    expect(isPhoneLandscapeViewport(390, 420)).toBe(false)
    expect(isSinglePanelOnlyViewport(390, 420)).toBe(true)
  })

  it("classifies popular landscape phone sizes accurately", () => {
    // Narrower than 760px falls back cleanly to normal narrow/portrait layout
    expect(isPhoneLandscapeViewport(640, 360)).toBe(false)
    expect(isPortraitMobileViewport(640, 360)).toBe(true)
    expect(isPhoneLandscapeViewport(667, 375)).toBe(false)
    expect(isPortraitMobileViewport(667, 375)).toBe(true)
    expect(isPhoneLandscapeViewport(681, 506)).toBe(false)
    expect(isPortraitMobileViewport(681, 506)).toBe(true)
    expect(isPhoneLandscapeViewport(740, 360)).toBe(false)
    expect(isPortraitMobileViewport(740, 360)).toBe(true)

    // 760px+ landscape uses the single-row landscape layout
    expect(isPhoneLandscapeViewport(760, 360)).toBe(true)
    expect(isPhoneLandscapeViewport(844, 390)).toBe(true)
    expect(isPhoneLandscapeViewport(932, 430)).toBe(true)

    // Dual-panel threshold at 800px
    expect(isSinglePanelOnlyViewport(740, 360)).toBe(true)
    expect(isSinglePanelOnlyViewport(799, 360)).toBe(true)
    expect(isSinglePanelOnlyViewport(800, 360)).toBe(false)
    expect(isSinglePanelOnlyViewport(844, 390)).toBe(false)
  })
})

describe("computeTransformBarLandscapeLayout", () => {
  for (const c of POPULAR_LANDSCAPE_PHONES) {
    it(`avoids all overlaps on ${c.name}`, () => {
      const { topBarRect, objectsRect, inspectorRect } = buildSimulatedRects(c)
      const layout = computeTransformBarLandscapeLayout({
        viewportWidth: c.width,
        topBarRect,
        objectsRect,
        inspectorRect,
        secondaryCount: c.secondaryCount ?? 6,
        safeInsetLeft: c.insetLeft,
        safeInsetRight: c.insetRight,
      })

      const barLeft = layout.centerX - layout.actualBarWidth / 2
      const barRight = layout.centerX + layout.actualBarWidth / 2

      const secondaryCount = c.secondaryCount ?? 6
      expect(layout.maxSlots).toBeGreaterThanOrEqual(1)
      expect(
        layout.maxSlots <= LANDSCAPE_MAX_SECONDARY_SLOTS ||
          layout.maxSlots === secondaryCount
      ).toBe(true)
      expect(barLeft).toBeGreaterThanOrEqual(0)
      expect(barRight).toBeLessThanOrEqual(c.width)

      if (!layout.useSecondRow) {
        expect(barLeft).toBeGreaterThanOrEqual(topBarRect.right + LANDSCAPE_SAFE_GAP - 0.5)
        if (inspectorRect.width > 0) {
          expect(barRight).toBeLessThanOrEqual(inspectorRect.left - LANDSCAPE_SAFE_GAP + 0.5)
        }
      } else {
        const row2Top = topBarRect.bottom + 5
        if (objectsRect.width > 0 && objectsRect.bottom > row2Top - 2) {
          expect(barLeft).toBeGreaterThanOrEqual(objectsRect.right + LANDSCAPE_SAFE_GAP - 0.5)
        }
        if (inspectorRect.width > 0 && inspectorRect.bottom > row2Top - 2) {
          expect(barRight).toBeLessThanOrEqual(inspectorRect.left - LANDSCAPE_SAFE_GAP + 0.5)
        }
      }
    })
  }

  it("drops TransformBar to Row 2 on 681×506 (user screenshot) when Row 1 cannot fit cleanly", () => {
    const c = POPULAR_LANDSCAPE_PHONES.find((p) => p.name === "User screenshot 681×506 (collapsed, EN)")!
    const { topBarRect, objectsRect, inspectorRect } = buildSimulatedRects(c)
    const layout = computeTransformBarLandscapeLayout({
      viewportWidth: c.width,
      topBarRect,
      objectsRect,
      inspectorRect,
      secondaryCount: 6,
    })

    // Row 1 free span is ~220px, while minBarWidth is 206px; with longer label it drops to Row 2
    const plCase = POPULAR_LANDSCAPE_PHONES.find((p) => p.name === "User screenshot 681×506 (collapsed, PL)")!
    const plRects = buildSimulatedRects(plCase)
    const plLayout = computeTransformBarLandscapeLayout({
      viewportWidth: plCase.width,
      topBarRect: plRects.topBarRect,
      objectsRect: plRects.objectsRect,
      inspectorRect: plRects.inspectorRect,
      secondaryCount: 6,
    })

    expect(plLayout.useSecondRow).toBe(true)
    expect(plLayout.maxSlots).toBeGreaterThanOrEqual(3)
    expect(plLayout.maxSlots).toBeLessThanOrEqual(LANDSCAPE_MAX_SECONDARY_SLOTS)
    expect(layout.centerX - layout.actualBarWidth / 2).toBeGreaterThanOrEqual(
      layout.useSecondRow ? objectsRect.right + LANDSCAPE_SAFE_GAP - 0.5 : topBarRect.right + LANDSCAPE_SAFE_GAP - 0.5
    )
  })

  it("never collapses tools or jumps rows when expanding Transformuj", () => {
    const stabilityPhones = [
      { width: 640, height: 360, insetLeft: 0, insetRight: 0 },
      { width: 667, height: 375, insetLeft: 0, insetRight: 0 },
      { width: 681, height: 506, insetLeft: 0, insetRight: 0 },
      { width: 740, height: 360, insetLeft: 0, insetRight: 0 },
      { width: 800, height: 360, insetLeft: 0, insetRight: 0 },
      { width: 844, height: 390, insetLeft: 0, insetRight: 0 },
      { width: 844, height: 390, insetLeft: 47, insetRight: 47 },
      { width: 915, height: 412, insetLeft: 32, insetRight: 32 },
      { width: 932, height: 430, insetLeft: 59, insetRight: 59 },
    ]

    for (const p of stabilityPhones) {
      const collapsedRects = buildSimulatedRects({
        name: `${p.width}x${p.height} collapsed`,
        width: p.width,
        height: p.height,
        insetLeft: p.insetLeft,
        insetRight: p.insetRight,
        inspectorCollapsedW: 196,
        objectsCollapsedW: 132,
        inspectorExpanded: false,
        objectsExpanded: false,
      })
      const expandedRects = buildSimulatedRects({
        name: `${p.width}x${p.height} expanded`,
        width: p.width,
        height: p.height,
        insetLeft: p.insetLeft,
        insetRight: p.insetRight,
        inspectorCollapsedW: 196,
        objectsCollapsedW: 132,
        inspectorExpanded: true,
        objectsExpanded: false,
      })

      const collapsed = computeTransformBarLandscapeLayout({
        viewportWidth: p.width,
        ...collapsedRects,
        secondaryCount: 6,
        safeInsetLeft: p.insetLeft,
        safeInsetRight: p.insetRight,
      })
      const expanded = computeTransformBarLandscapeLayout({
        viewportWidth: p.width,
        ...expandedRects,
        secondaryCount: 6,
        safeInsetLeft: p.insetLeft,
        safeInsetRight: p.insetRight,
      })

      expect(expanded.maxSlots).toBeGreaterThanOrEqual(collapsed.maxSlots)
      expect(expanded.useSecondRow).toBe(collapsed.useSecondRow)
      expect(
        collapsed.maxSlots <= LANDSCAPE_MAX_SECONDARY_SLOTS ||
          collapsed.maxSlots === 6
      ).toBe(true)
      expect(
        expanded.maxSlots <= LANDSCAPE_MAX_SECONDARY_SLOTS ||
          expanded.maxSlots === 6
      ).toBe(true)
    }
  })

  it("shows at most 3 tools + overflow dots on wide landscape phones in Row 1", () => {
    const widePhones = [
      { width: 844, height: 390, insetLeft: 0, insetRight: 0 },
      { width: 915, height: 412, insetLeft: 32, insetRight: 32 },
      { width: 932, height: 430, insetLeft: 59, insetRight: 59 },
    ]

    for (const p of widePhones) {
      const rects = buildSimulatedRects({
        name: `${p.width}x${p.height}`,
        width: p.width,
        height: p.height,
        insetLeft: p.insetLeft,
        insetRight: p.insetRight,
        inspectorCollapsedW: 196,
        objectsCollapsedW: 132,
        inspectorExpanded: true,
        objectsExpanded: false,
      })
      const layout = computeTransformBarLandscapeLayout({
        viewportWidth: p.width,
        ...rects,
        secondaryCount: 6,
        safeInsetLeft: p.insetLeft,
        safeInsetRight: p.insetRight,
      })

      expect(layout.useSecondRow).toBe(false)
      expect(layout.maxSlots).toBe(LANDSCAPE_MAX_SECONDARY_SLOTS)
    }
  })

  it("shows all secondary tools without overflow dots when the viewport is wide enough", () => {
    const veryWideViewports = [
      { width: 1200, height: 460 },
      { width: 1366, height: 500 },
    ]

    for (const p of veryWideViewports) {
      const collapsedRects = buildSimulatedRects({
        name: `${p.width}x${p.height} collapsed`,
        width: p.width,
        height: p.height,
        insetLeft: 0,
        insetRight: 0,
        inspectorCollapsedW: 196,
        objectsCollapsedW: 132,
        inspectorExpanded: false,
        objectsExpanded: false,
      })
      const expandedRects = buildSimulatedRects({
        name: `${p.width}x${p.height} expanded`,
        width: p.width,
        height: p.height,
        insetLeft: 0,
        insetRight: 0,
        inspectorCollapsedW: 196,
        objectsCollapsedW: 132,
        inspectorExpanded: true,
        objectsExpanded: false,
      })

      const collapsed = computeTransformBarLandscapeLayout({
        viewportWidth: p.width,
        ...collapsedRects,
        secondaryCount: 6,
      })
      const expanded = computeTransformBarLandscapeLayout({
        viewportWidth: p.width,
        ...expandedRects,
        secondaryCount: 6,
      })

      expect(collapsed.useSecondRow).toBe(false)
      expect(collapsed.maxSlots).toBe(6)
      expect(expanded.useSecondRow).toBe(false)
      expect(expanded.maxSlots).toBe(6)
    }
  })
})
