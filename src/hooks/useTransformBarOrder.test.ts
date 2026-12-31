import { describe, expect, it } from "vitest"
import { computeReorderedSecondaryOrder, SecondaryToolId } from "./useTransformBarOrder"

function renderLayout(
  order: SecondaryToolId[],
  availableCount: number,
  visibleCount: number,
  activeId?: SecondaryToolId
) {
  const available = order.slice(0, availableCount)
  const visible = available.slice(0, visibleCount)
  const overflow = available.slice(visibleCount)
  let promotedActiveId: SecondaryToolId | null = null
  if (activeId) {
    const idx = overflow.indexOf(activeId)
    if (idx >= 0) {
      const [item] = overflow.splice(idx, 1)
      promotedActiveId = item
      const displaced = visible[visible.length - 1]
      visible[visible.length - 1] = item
      if (displaced) overflow.unshift(displaced)
    }
  }
  return { visible, overflow, promotedActiveId }
}

describe("computeReorderedSecondaryOrder", () => {
  const baseOrder: SecondaryToolId[] = [
    "measure",
    "bevel",
    "hollow",
    "cut",
    "deform",
    "inflate",
    "text",
  ]

  it("moves an overflow tool onto the bar at start, middle, and end", () => {
    const { visible, overflow } = renderLayout(baseOrder, 6, 3)
    expect(visible).toEqual(["measure", "bevel", "hollow"])
    expect(overflow).toEqual(["cut", "deform", "inflate"])

    const toStart = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "cut",
      targetZone: "bar",
      insertIndex: 0,
    })
    expect(renderLayout(toStart, 6, 3).visible).toEqual(["cut", "measure", "bevel"])
    expect(renderLayout(toStart, 6, 3).overflow).toEqual(["hollow", "deform", "inflate"])
    expect(toStart[6]).toBe("text")

    const toMiddle = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "inflate",
      targetZone: "bar",
      insertIndex: 1,
    })
    expect(renderLayout(toMiddle, 6, 3).visible).toEqual(["measure", "inflate", "bevel"])
    expect(renderLayout(toMiddle, 6, 3).overflow).toEqual(["hollow", "cut", "deform"])

    const toEnd = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "cut",
      targetZone: "bar",
      insertIndex: 3,
    })
    expect(renderLayout(toEnd, 6, 3).visible).toEqual(["measure", "bevel", "cut"])
    expect(renderLayout(toEnd, 6, 3).overflow).toEqual(["hollow", "deform", "inflate"])
  })

  it("moves a bar tool into the overflow menu at top, middle, and bottom", () => {
    const { visible, overflow } = renderLayout(baseOrder, 6, 3)

    const toTop = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "measure",
      targetZone: "overflow",
      insertIndex: 0,
    })
    expect(renderLayout(toTop, 6, 3).visible).toEqual(["bevel", "hollow", "cut"])
    expect(renderLayout(toTop, 6, 3).overflow).toEqual(["measure", "deform", "inflate"])

    const toMiddle = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "measure",
      targetZone: "overflow",
      insertIndex: 2,
    })
    expect(renderLayout(toMiddle, 6, 3).visible).toEqual(["bevel", "hollow", "cut"])
    expect(renderLayout(toMiddle, 6, 3).overflow).toEqual(["deform", "measure", "inflate"])

    const toBottom = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "bevel",
      targetZone: "overflow",
      insertIndex: 3,
    })
    expect(renderLayout(toBottom, 6, 3).visible).toEqual(["measure", "hollow", "cut"])
    expect(renderLayout(toBottom, 6, 3).overflow).toEqual(["deform", "inflate", "bevel"])
  })

  it("moves a bar tool into overflow when overflow has only one item", () => {
    const { visible, overflow } = renderLayout(baseOrder, 4, 3)
    expect(overflow).toEqual(["cut"])

    const next = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "measure",
      targetZone: "overflow",
      insertIndex: 0,
    })
    expect(renderLayout(next, 4, 3).visible).toEqual(["bevel", "hollow", "cut"])
    expect(renderLayout(next, 4, 3).overflow).toEqual(["measure"])
  })

  it("reorders tools within the bar and within the overflow menu", () => {
    const { visible, overflow } = renderLayout(baseOrder, 6, 3)

    const barReordered = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "measure",
      targetZone: "bar",
      insertIndex: 3,
    })
    expect(renderLayout(barReordered, 6, 3).visible).toEqual(["bevel", "hollow", "measure"])

    const menuReordered = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "inflate",
      targetZone: "overflow",
      insertIndex: 0,
    })
    expect(renderLayout(menuReordered, 6, 3).overflow).toEqual(["inflate", "cut", "deform"])
  })

  it("handles dragging between overflow and bar when an overflow tool is promoted active", () => {
    // Matches screenshot: deform is active and promoted into the last visible slot
    const { visible, overflow, promotedActiveId } = renderLayout(baseOrder, 6, 3, "deform")
    expect(visible).toEqual(["measure", "bevel", "deform"])
    expect(overflow).toEqual(["hollow", "cut", "inflate"])
    expect(promotedActiveId).toBe("deform")

    const cutToStart = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "cut",
      targetZone: "bar",
      insertIndex: 0,
      promotedActiveId,
    })
    expect(renderLayout(cutToStart, 6, 3, "deform").visible).toEqual(["cut", "measure", "deform"])
    expect(renderLayout(cutToStart, 6, 3, "deform").overflow).toEqual(["bevel", "hollow", "inflate"])

    // Dropping on the promoted active slot still places the tool visibly on the bar
    const hollowToPromotedSlot = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "hollow",
      targetZone: "bar",
      insertIndex: 2,
      promotedActiveId,
    })
    expect(renderLayout(hollowToPromotedSlot, 6, 3, "deform").visible).toEqual([
      "measure",
      "hollow",
      "deform",
    ])
    expect(renderLayout(hollowToPromotedSlot, 6, 3, "deform").overflow).toEqual([
      "bevel",
      "cut",
      "inflate",
    ])

    // Dragging a visible bar tool down into the overflow menu
    const measureToTop = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "measure",
      targetZone: "overflow",
      insertIndex: 0,
      promotedActiveId,
    })
    expect(renderLayout(measureToTop, 6, 3, "deform").visible).toEqual([
      "bevel",
      "hollow",
      "deform",
    ])
    expect(renderLayout(measureToTop, 6, 3, "deform").overflow).toEqual([
      "measure",
      "cut",
      "inflate",
    ])

    // Reordering inside the overflow menu while another tool is promoted active
    const inflateToTop = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "inflate",
      targetZone: "overflow",
      insertIndex: 0,
      promotedActiveId,
    })
    expect(renderLayout(inflateToTop, 6, 3, "deform").visible).toEqual([
      "measure",
      "bevel",
      "deform",
    ])
    expect(renderLayout(inflateToTop, 6, 3, "deform").overflow).toEqual([
      "inflate",
      "hollow",
      "cut",
    ])

    // Dragging the promoted active tool itself onto slot 0 pins it permanently
    const deformPinned = computeReorderedSecondaryOrder({
      order: baseOrder,
      visibleIds: visible,
      overflowIds: overflow,
      draggedId: "deform",
      targetZone: "bar",
      insertIndex: 0,
      promotedActiveId,
    })
    expect(renderLayout(deformPinned, 6, 3).visible).toEqual(["deform", "measure", "bevel"])
    expect(renderLayout(deformPinned, 6, 3).overflow).toEqual(["hollow", "cut", "inflate"])
  })

  it("preserves hidden tools like text at their original index", () => {
    const orderWithTextFirst: SecondaryToolId[] = [
      "text",
      "measure",
      "bevel",
      "hollow",
      "cut",
      "deform",
      "inflate",
    ]
    const available = orderWithTextFirst.filter((id) => id !== "text")
    const next = computeReorderedSecondaryOrder({
      order: orderWithTextFirst,
      visibleIds: available.slice(0, 3),
      overflowIds: available.slice(3),
      draggedId: "cut",
      targetZone: "bar",
      insertIndex: 0,
    })
    expect(next[0]).toBe("text")
    expect(next.slice(1, 4)).toEqual(["cut", "measure", "bevel"])
  })
})
