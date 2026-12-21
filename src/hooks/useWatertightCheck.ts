import * as React from "react"
import type { SceneObject } from "../types/editor"
import {
  checkMeshWatertight,
  type WatertightReport,
} from "../three/meshWatertight"

export interface WatertightCheckResult {
  object: SceneObject
  report: WatertightReport
}

/**
 * Checks whether the currently selected single solid mesh is watertight.
 * Uses WeakMap caching inside `checkMeshWatertight` so re-renders are O(1).
 */
export function useWatertightCheck(
  selectedObj: SceneObject | null
): WatertightCheckResult | null {
  return React.useMemo(() => {
    if (
      !selectedObj ||
      selectedObj.isAssembly ||
      selectedObj.isHole ||
      selectedObj.isGhostContext ||
      !selectedObj.geometry
    ) {
      return null
    }
    const pos = selectedObj.geometry.getAttribute("position")
    if (!pos) return null
    const triCount = selectedObj.geometry.index
      ? Math.floor(selectedObj.geometry.index.count / 3)
      : Math.floor(pos.count / 3)
    // Skip very dense meshes (> 350k tris) during live selection to avoid UI jank
    if (triCount === 0 || triCount > 350000) return null

    const report = checkMeshWatertight(selectedObj.geometry)
    if (report.isWatertight && !report.invertedVolume) return null
    return { object: selectedObj, report }
  }, [selectedObj])
}
