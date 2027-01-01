import * as React from "react"
import { safeGetItemWithLegacy, safeSetItem } from "../utils/safeStorage"

const clampWidth = (raw: string | null, fallback = 308): number => {
  const stored = raw === null ? NaN : Number(raw)
  return Number.isFinite(stored) ? Math.max(220, Math.min(520, stored)) : fallback
}

export function usePanelLayout() {
  const [objectsListHeight, setObjectsListHeight] = React.useState<number>(() => {
    const saved = Number(
      safeGetItemWithLegacy("addhole-objects-panel-height", "adivi-objects-panel-height")
    )
    return Number.isFinite(saved) && saved >= 88 && saved <= 520 ? saved : 235
  })
  React.useEffect(() => {
    safeSetItem("addhole-objects-panel-height", String(objectsListHeight))
    document.documentElement.style.setProperty(
      "--addhole-mobile-objects-height",
      `${objectsListHeight}px`
    )
    document.documentElement.style.setProperty(
      "--addhole-mobile-inspector-height",
      `${objectsListHeight}px`
    )
  }, [objectsListHeight])

  const [objectsPanelWidth, setObjectsPanelWidth] = React.useState<number>(() =>
    clampWidth(safeGetItemWithLegacy("addhole.objectsPanelWidth", "adivi.objectsPanelWidth"))
  )
  const [inspectorPanelWidth, setInspectorPanelWidth] = React.useState<number>(() =>
    clampWidth(safeGetItemWithLegacy("addhole.inspectorPanelWidth", "adivi.inspectorPanelWidth"))
  )

  React.useEffect(() => {
    safeSetItem("addhole.objectsPanelWidth", String(objectsPanelWidth))
  }, [objectsPanelWidth])
  React.useEffect(() => {
    safeSetItem("addhole.inspectorPanelWidth", String(inspectorPanelWidth))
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
