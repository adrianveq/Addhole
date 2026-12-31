import * as React from "react"
import { safeGetItemWithLegacy, safeSetItem } from "../utils/safeStorage"

export type ToolGroup = "transform" | "secondary"
export type ToolSourceZone = "bar" | "overflow"

export type SecondaryDropTarget =
  | { zone: "bar"; insertIndex: number; indicatorX: number }
  | { zone: "overflow"; insertIndex: number; indicatorY: number }
  | { zone: "moreBtn" }

export interface TransformBarDragState {
  group: ToolGroup
  id: string
  source: ToolSourceZone
  pointerX: number
  pointerY: number
  dropTarget: SecondaryDropTarget | null
}

export interface SecondaryLayoutSnapshot {
  visibleIds: SecondaryToolId[]
  overflowIds: SecondaryToolId[]
  promotedActiveId: SecondaryToolId | null
}

const DEFAULTS = {
  transform: ["transform", "move", "rotate", "scale"] as const,
  secondary: ["measure", "bevel", "hollow", "cut", "deform", "inflate", "text"] as const,
}

export type TransformToolId = (typeof DEFAULTS.transform)[number]
export type SecondaryToolId = (typeof DEFAULTS.secondary)[number]

type ToolOrders = { transform: TransformToolId[]; secondary: SecondaryToolId[] }

const STORAGE_KEY = "addhole-toolbar-tool-order"
const LEGACY_STORAGE_KEY = "adivi-toolbar-tool-order"
const DRAG_THRESHOLD_PX = 5

function sanitize<T extends string>(saved: unknown, defaults: readonly T[]): T[] {
  const valid = new Set<string>(defaults)
  const out = Array.isArray(saved)
    ? [...new Set(saved.filter((id): id is T => typeof id === "string" && valid.has(id)))]
    : []
  return [...out, ...defaults.filter((id) => !out.includes(id))]
}

function loadOrders(): ToolOrders {
  try {
    const parsed = JSON.parse(safeGetItemWithLegacy(STORAGE_KEY, LEGACY_STORAGE_KEY) || "null")
    return {
      transform: sanitize(parsed?.transform, DEFAULTS.transform),
      secondary: sanitize(parsed?.secondary, DEFAULTS.secondary),
    }
  } catch {
    return { transform: [...DEFAULTS.transform], secondary: [...DEFAULTS.secondary] }
  }
}

export function computeReorderedSecondaryOrder({
  order,
  visibleIds,
  overflowIds,
  draggedId,
  targetZone,
  insertIndex,
  promotedActiveId = null,
}: {
  order: SecondaryToolId[]
  visibleIds: SecondaryToolId[]
  overflowIds: SecondaryToolId[]
  draggedId: SecondaryToolId
  targetZone: "bar" | "overflow"
  insertIndex: number
  promotedActiveId?: SecondaryToolId | null
}): SecondaryToolId[] {
  const availableSet = new Set<SecondaryToolId>([...visibleIds, ...overflowIds])
  if (!availableSet.has(draggedId)) return order

  const availableOrder = order.filter((id) => availableSet.has(id))
  const visibleCount = visibleIds.length
  const hasPromoted = Boolean(promotedActiveId && availableSet.has(promotedActiveId))

  let nextAvailable: SecondaryToolId[]

  if (targetZone === "bar") {
    const oldIdx = visibleIds.indexOf(draggedId)
    let slot = oldIdx !== -1 && oldIdx < insertIndex ? insertIndex - 1 : insertIndex
    const maxSlot =
      hasPromoted && draggedId !== promotedActiveId && visibleCount >= 2
        ? visibleCount - 2
        : Math.max(0, visibleCount - 1)
    slot = Math.max(0, Math.min(slot, maxSlot))

    const rest = availableOrder.filter((id) => id !== draggedId)
    rest.splice(slot, 0, draggedId)
    nextAvailable = rest
  } else {
    const oldOverflowIdx = overflowIds.indexOf(draggedId)

    if (oldOverflowIdx !== -1) {
      let target = oldOverflowIdx < insertIndex ? insertIndex - 1 : insertIndex
      target = Math.max(0, Math.min(target, overflowIds.length - 1))
      const nextOverflow = overflowIds.filter((id) => id !== draggedId)
      nextOverflow.splice(target, 0, draggedId)

      if (hasPromoted && promotedActiveId) {
        const regularBar = visibleIds.slice(0, Math.max(0, visibleCount - 1))
        const displaced = nextOverflow[0]
        const remainingOverflow = nextOverflow.slice(1)
        const promotedPos = Math.max(
          0,
          Math.min(
            remainingOverflow.length,
            availableOrder.indexOf(promotedActiveId) - visibleCount
          )
        )
        remainingOverflow.splice(promotedPos, 0, promotedActiveId)
        nextAvailable = displaced
          ? [...regularBar, displaced, ...remainingOverflow]
          : [...regularBar, ...remainingOverflow]
      } else {
        nextAvailable = [...visibleIds, ...nextOverflow]
      }
    } else if (hasPromoted && draggedId === promotedActiveId) {
      const regularBar = visibleIds.slice(0, Math.max(0, visibleCount - 1))
      const displaced = overflowIds[0]
      const remainingOverflow = overflowIds.slice(1)
      const insertAt = Math.max(0, Math.min(insertIndex - 1, remainingOverflow.length))
      remainingOverflow.splice(insertAt, 0, draggedId)
      nextAvailable = displaced
        ? [...regularBar, displaced, ...remainingOverflow]
        : [...regularBar, ...remainingOverflow]
    } else {
      const remVisible = visibleIds.filter((id) => id !== draggedId)
      const insertAt = Math.max(0, Math.min(insertIndex, overflowIds.length))
      const nextOverflow = overflowIds.slice()
      nextOverflow.splice(insertAt, 0, draggedId)

      const promotedFromOverflow = nextOverflow.find((id) => id !== draggedId)
      if (!promotedFromOverflow) return order

      const overflowRest = nextOverflow.filter((id) => id !== promotedFromOverflow)
      if (hasPromoted && promotedActiveId) {
        const barPart = [...remVisible.filter((id) => id !== promotedActiveId), promotedFromOverflow]
        nextAvailable = [...barPart, ...overflowRest, promotedActiveId]
      } else {
        nextAvailable = [...remVisible, promotedFromOverflow, ...overflowRest]
      }
    }
  }

  const unavailable: Array<{ id: SecondaryToolId; index: number }> = []
  order.forEach((id, index) => {
    if (!availableSet.has(id)) unavailable.push({ id, index })
  })
  const result = nextAvailable.slice()
  for (const entry of unavailable) {
    result.splice(Math.min(entry.index, result.length), 0, entry.id)
  }
  return result
}

function hitTestSecondaryDrop(
  clientX: number,
  clientY: number,
  source: ToolSourceZone,
  draggedId: string,
  layout: SecondaryLayoutSnapshot,
  secondaryGroupEl: HTMLDivElement | null,
  overflowMenuEl: HTMLDivElement | null,
  moreButtonEl: HTMLButtonElement | null
): SecondaryDropTarget | null {
  if (overflowMenuEl) {
    const menuRect = overflowMenuEl.getBoundingClientRect()
    if (
      clientX >= menuRect.left - 4 &&
      clientX <= menuRect.right + 4 &&
      clientY >= menuRect.top - 4 &&
      clientY <= menuRect.bottom + 4
    ) {
      const items = Array.from(
        overflowMenuEl.querySelectorAll<HTMLButtonElement>("button[data-overflow-tool-id]")
      )
      if (items.length > 0) {
        let insertIndex = items.length
        for (let i = 0; i < items.length; i++) {
          const r = items[i].getBoundingClientRect()
          if (clientY < r.top + r.height / 2) {
            insertIndex = i
            break
          }
        }
        const scrollTop = overflowMenuEl.scrollTop
        let indicatorY: number
        if (insertIndex === 0) {
          indicatorY = items[0].getBoundingClientRect().top - menuRect.top + scrollTop - 1
        } else if (insertIndex === items.length) {
          indicatorY = items[items.length - 1].getBoundingClientRect().bottom - menuRect.top + scrollTop + 1
        } else {
          const prevBottom = items[insertIndex - 1].getBoundingClientRect().bottom
          const nextTop = items[insertIndex].getBoundingClientRect().top
          indicatorY = (prevBottom + nextTop) / 2 - menuRect.top + scrollTop
        }
        return { zone: "overflow", insertIndex, indicatorY: Math.max(2, indicatorY) }
      }
    }
  }

  if (source === "bar" && !overflowMenuEl && moreButtonEl) {
    const moreRect = moreButtonEl.getBoundingClientRect()
    if (
      clientX >= moreRect.left &&
      clientX <= moreRect.right + 4 &&
      clientY >= moreRect.top - 6 &&
      clientY <= moreRect.bottom + 6
    ) {
      return { zone: "moreBtn" }
    }
  }

  if (secondaryGroupEl) {
    const groupRect = secondaryGroupEl.getBoundingClientRect()
    if (
      clientX >= groupRect.left - 4 &&
      clientX <= groupRect.right + 4 &&
      clientY >= groupRect.top - 6 &&
      clientY <= groupRect.bottom + 6
    ) {
      const buttons = Array.from(
        secondaryGroupEl.querySelectorAll<HTMLButtonElement>("button[data-tool-id]")
      )
      if (buttons.length > 0) {
        let insertIndex = buttons.length
        for (let i = 0; i < buttons.length; i++) {
          const r = buttons[i].getBoundingClientRect()
          if (clientX < r.left + r.width / 2) {
            insertIndex = i
            break
          }
        }
        if (
          layout.promotedActiveId &&
          draggedId !== layout.promotedActiveId &&
          buttons.length >= 2
        ) {
          insertIndex = Math.min(insertIndex, buttons.length - 1)
        }
        let indicatorX: number
        if (insertIndex === 0) {
          indicatorX = buttons[0].getBoundingClientRect().left - groupRect.left - 1
        } else if (insertIndex === buttons.length) {
          indicatorX = buttons[buttons.length - 1].getBoundingClientRect().right - groupRect.left + 1
        } else {
          const prevRight = buttons[insertIndex - 1].getBoundingClientRect().right
          const nextLeft = buttons[insertIndex].getBoundingClientRect().left
          indicatorX = (prevRight + nextLeft) / 2 - groupRect.left
        }
        return { zone: "bar", insertIndex, indicatorX: Math.max(1, indicatorX) }
      }
    }
  }

  return null
}

export function useTransformBarOrder() {
  const [orders, setOrders] = React.useState<ToolOrders>(loadOrders)
  const [dragging, setDragging] = React.useState<TransformBarDragState | null>(null)

  const ordersRef = React.useRef(orders)
  ordersRef.current = orders
  const transformGroupRef = React.useRef<HTMLDivElement | null>(null)
  const secondaryGroupRef = React.useRef<HTMLDivElement | null>(null)
  const overflowMenuRef = React.useRef<HTMLDivElement | null>(null)
  const moreButtonRef = React.useRef<HTMLButtonElement | null>(null)
  const secondaryLayoutRef = React.useRef<SecondaryLayoutSnapshot>({
    visibleIds: [],
    overflowIds: [],
    promotedActiveId: null,
  })
  const suppressClickRef = React.useRef(false)
  const cleanupRef = React.useRef<(() => void) | null>(null)

  React.useEffect(() => () => cleanupRef.current?.(), [])

  const consumeSuppressedClick = React.useCallback(() => {
    const was = suppressClickRef.current
    suppressClickRef.current = false
    return was
  }, [])

  const onToolPointerDown = React.useCallback(
    (
      group: ToolGroup,
      id: string,
      e: React.PointerEvent<HTMLButtonElement>,
      source: ToolSourceZone = "bar"
    ) => {
      if (e.pointerType === "mouse" && e.button !== 0) return
      cleanupRef.current?.()

      const startX = e.clientX
      const startY = e.clientY
      const pointerId = e.pointerId
      const snapshot = ordersRef.current[group]
      let current: string[] = snapshot
      let started = false
      let lastDropTarget: SecondaryDropTarget | null = null
      const prevBodyCursor = document.body.style.cursor

      const setGroup = (next: string[]) => {
        current = next
        const updated = { ...ordersRef.current, [group]: next } as ToolOrders
        ordersRef.current = updated
        setOrders(updated)
      }

      const detach = () => {
        window.removeEventListener("pointermove", onMove)
        window.removeEventListener("pointerup", onUp)
        window.removeEventListener("pointercancel", onCancel)
        window.removeEventListener("keydown", onKeyDown)
        document.body.style.cursor = prevBodyCursor
        cleanupRef.current = null
      }

      const finish = (cancel: boolean) => {
        detach()
        setDragging(null)
        if (!started) return
        suppressClickRef.current = true
        window.setTimeout(() => {
          suppressClickRef.current = false
        }, 0)

        if (group === "transform") {
          if (cancel) setGroup(snapshot)
          else safeSetItem(STORAGE_KEY, JSON.stringify(ordersRef.current))
          return
        }

        if (cancel || !lastDropTarget) return

        const layout = secondaryLayoutRef.current
        const targetZone = lastDropTarget.zone === "moreBtn" ? "overflow" : lastDropTarget.zone
        const insertIndex = lastDropTarget.zone === "moreBtn" ? 0 : lastDropTarget.insertIndex
        const nextSecondary = computeReorderedSecondaryOrder({
          order: ordersRef.current.secondary,
          visibleIds: layout.visibleIds,
          overflowIds: layout.overflowIds,
          draggedId: id as SecondaryToolId,
          targetZone,
          insertIndex,
          promotedActiveId: layout.promotedActiveId,
        })
        const changed = nextSecondary.some((item, idx) => item !== ordersRef.current.secondary[idx])
        if (changed) {
          setGroup(nextSecondary)
          safeSetItem(STORAGE_KEY, JSON.stringify(ordersRef.current))
        }
      }

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        if (!started) {
          if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < DRAG_THRESHOLD_PX) return
          started = true
          document.body.style.cursor = "grabbing"
        }
        ev.preventDefault()

        if (group === "transform") {
          setDragging({
            group,
            id,
            source,
            pointerX: ev.clientX,
            pointerY: ev.clientY,
            dropTarget: null,
          })
          const container = transformGroupRef.current
          const buttons = container
            ? Array.from(container.querySelectorAll<HTMLButtonElement>("button[data-tool-id]"))
            : []
          if (!buttons.length || !buttons.some((b) => b.dataset.toolId === id)) return

          const rect = container!.getBoundingClientRect()
          const x = Math.max(rect.left + 1, Math.min(rect.right - 1, ev.clientX))
          const targetBtn =
            buttons.find((b) => x <= b.getBoundingClientRect().right) ?? buttons[buttons.length - 1]
          const targetId = targetBtn.dataset.toolId
          const from = current.indexOf(id)
          const to = targetId ? current.indexOf(targetId) : -1
          if (from === -1 || to === -1 || from === to) return

          const next = current.slice()
          next.splice(to, 0, next.splice(from, 1)[0])
          setGroup(next)
          return
        }

        const dropTarget = hitTestSecondaryDrop(
          ev.clientX,
          ev.clientY,
          source,
          id,
          secondaryLayoutRef.current,
          secondaryGroupRef.current,
          overflowMenuRef.current,
          moreButtonRef.current
        )
        lastDropTarget = dropTarget
        setDragging({
          group,
          id,
          source,
          pointerX: ev.clientX,
          pointerY: ev.clientY,
          dropTarget,
        })
      }

      const onUp = (ev: PointerEvent) => ev.pointerId === pointerId && finish(false)
      const onCancel = (ev: PointerEvent) => ev.pointerId === pointerId && finish(true)
      const onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === "Escape" && started) {
          ev.stopPropagation()
          finish(true)
        }
      }

      window.addEventListener("pointermove", onMove, { passive: false })
      window.addEventListener("pointerup", onUp)
      window.addEventListener("pointercancel", onCancel)
      window.addEventListener("keydown", onKeyDown)
      cleanupRef.current = detach
    },
    []
  )

  return {
    transformOrder: orders.transform,
    secondaryOrder: orders.secondary,
    transformGroupRef,
    secondaryGroupRef,
    overflowMenuRef,
    moreButtonRef,
    secondaryLayoutRef,
    dragging,
    onToolPointerDown,
    consumeSuppressedClick,
  }
}
