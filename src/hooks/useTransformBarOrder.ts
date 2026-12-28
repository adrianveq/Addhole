import * as React from "react"
import { safeGetItemWithLegacy, safeSetItem } from "../utils/safeStorage"

export type ToolGroup = "transform" | "secondary"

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

export function useTransformBarOrder() {
  const [orders, setOrders] = React.useState<ToolOrders>(loadOrders)
  const [dragging, setDragging] = React.useState<{ group: ToolGroup; id: string } | null>(null)

  const ordersRef = React.useRef(orders)
  ordersRef.current = orders
  const transformGroupRef = React.useRef<HTMLDivElement | null>(null)
  const secondaryGroupRef = React.useRef<HTMLDivElement | null>(null)
  const suppressClickRef = React.useRef(false)
  const cleanupRef = React.useRef<(() => void) | null>(null)

  React.useEffect(() => () => cleanupRef.current?.(), [])

  const consumeSuppressedClick = React.useCallback(() => {
    const was = suppressClickRef.current
    suppressClickRef.current = false
    return was
  }, [])

  const onToolPointerDown = React.useCallback(
    (group: ToolGroup, id: string, e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return
      cleanupRef.current?.()

      const startX = e.clientX
      const pointerId = e.pointerId
      const snapshot = ordersRef.current[group]
      let current: string[] = snapshot
      let started = false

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
        cleanupRef.current = null
      }

      const finish = (cancel: boolean) => {
        detach()
        setDragging(null)
        if (!started) return
        suppressClickRef.current = true
        window.setTimeout(() => { suppressClickRef.current = false }, 0)
        if (cancel) setGroup(snapshot)
        else safeSetItem(STORAGE_KEY, JSON.stringify(ordersRef.current))
      }

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        if (!started) {
          if (Math.abs(ev.clientX - startX) < DRAG_THRESHOLD_PX) return
          started = true
          setDragging({ group, id })
        }
        ev.preventDefault()

        const container = group === "transform" ? transformGroupRef.current : secondaryGroupRef.current
        const buttons = container ? Array.from(container.querySelectorAll<HTMLButtonElement>("button[data-tool-id]")) : []
        if (!buttons.length || !buttons.some((b) => b.dataset.toolId === id)) return

        const rect = container!.getBoundingClientRect()
        const x = Math.max(rect.left + 1, Math.min(rect.right - 1, ev.clientX))
        const targetBtn = buttons.find((b) => x <= b.getBoundingClientRect().right) ?? buttons[buttons.length - 1]
        const targetId = targetBtn.dataset.toolId
        const from = current.indexOf(id)
        const to = targetId ? current.indexOf(targetId) : -1
        if (from === -1 || to === -1 || from === to) return

        const next = current.slice()
        next.splice(to, 0, next.splice(from, 1)[0])
        setGroup(next)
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
    dragging,
    onToolPointerDown,
    consumeSuppressedClick,
  }
}
