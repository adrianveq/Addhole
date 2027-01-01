import type { SceneObject, ToolMode } from "../types/editor"

/** Tools whose settings live in the inspector; flash the collapsed panel header when selected. */
export const INSPECTOR_HINT_TOOL_MODES = new Set<ToolMode>(["inflate", "hollow", "bevel"])

export const PANEL_HINT_FLASH_MS = 900

export function isInspectorHintToolMode(mode: ToolMode): boolean {
  return INSPECTOR_HINT_TOOL_MODES.has(mode)
}

export function isTransformLikeToolMode(mode: ToolMode): boolean {
  return (
    mode === "transform" ||
    mode === "move" ||
    mode === "rotate" ||
    mode === "scale"
  )
}

/** Mesh-like row in the objects list (not a folder / assembly container). */
export function isObjectsPanelMeshEntry(object: SceneObject): boolean {
  if (object.isAssembly) return false
  if ((object.groupChildren?.length || 0) > 1) return false
  return true
}