import * as React from "react"
import { safeGetItem, safeSetItem } from "../utils/safeStorage"

const clampWidth = (raw: string | null, fallback = 308): number => {
  const stored = raw === null ? NaN : Number(raw)
  return Number.isFinite(stored) ? Math.max(220, Math.min(520, stored)) : fallback
}

export function usePanelLayout() {
  const [objectsListHeight, setObjectsListHeight] = React.useState<number>(() => {
    const saved = Number(safeGetItem("adivi-objects-panel-height"))
    return Number.isFinite(saved) && saved >= 88 && saved <= 520 ? saved : 235
  })
  React.useEffect(() => {
    safeSetItem("adivi-objects-panel-height", String(objectsListHeight))
    document.documentElement.style.setProperty(
      "--adivi-mobile-objects-height",
      `${objectsListHeight}px`
    )
  }, [objectsListHeight])

  const [objectsPanelWidth, setObjectsPanelWidth] = React.useState<number>(() =>
    clampWidth(safeGetItem("adivi.objectsPanelWidth"))
  )
  const [inspectorPanelWidth, setInspectorPanelWidth] = React.useState<number>(() =>
    clampWidth(safeGetItem("adivi.inspectorPanelWidth"))
  )

  React.useEffect(() => {
    safeSetItem("adivi.objectsPanelWidth", String(objectsPanelWidth))
  }, [objectsPanelWidth])
  React.useEffect(() => {
    safeSetItem("adivi.inspectorPanelWidth", String(inspectorPanelWidth))
  }, [inspectorPanelWidth])

  return {
    objectsListHeight,
    setObjectsListHeight,
    objectsPanelWidth,
    setObjectsPanelWidth,
    inspectorPanelWidth,
    setInspectorPanelWidth,
  }
}
