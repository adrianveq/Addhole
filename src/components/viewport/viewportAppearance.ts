import * as THREE from "three"
import { isTextSceneObject, type SceneObject, type ToolMode } from "../../types/editor"
import { resolveSoloVisibility, type SoloMode } from "../../hooks/useSoloMode"
import { applyLiveClipPreview, hasActiveClipSection } from "../../three/clippingPreview"
import { applySceneObjectMeshAppearance } from "../../three/sceneHelpers"
import {
  computeToolFocusDimmedIds,
  computeViewportGhostIds,
} from "../../utils/objectGroups"

export interface SyncSceneAppearanceParams {
  objects: SceneObject[]
  selectedIds: string[]
  toolMode: ToolMode
  isOtherCutMode: boolean
  soloIds: string[] | null
  soloMode: SoloMode
  currentFolderId: string | null
  editingVectorId: string | null
  meshMap: Map<string, THREE.Mesh>
}

/**
 * Applies solo, focus-dimming, folder/vector ghosting, hole emissive, clip-section,
 * and cavity-overlay visibility across all scene meshes in a single pass.
 * Marks `material.needsUpdate = true` ONLY when shader-affecting flags actually change.
 */
export function syncSceneMeshesAppearance({
  objects,
  selectedIds,
  toolMode,
  isOtherCutMode,
  soloIds,
  soloMode,
  currentFolderId,
  editingVectorId,
  meshMap,
}: SyncSceneAppearanceParams): void {
  const { ghostIds: soloGhostIds, hiddenIds: soloHiddenIds } =
    resolveSoloVisibility(objects, soloIds, soloMode)
  const focusDimmedIds = computeToolFocusDimmedIds(objects, selectedIds, toolMode)
  const contextGhostIds = computeViewportGhostIds(
    objects,
    currentFolderId,
    editingVectorId
  )

  for (const obj of objects) {
    const m = meshMap.get(obj.id)
    if (!m) continue
    const isSoloHidden = Boolean(soloHiddenIds?.has(obj.id))
    const isSoloGhosted = Boolean(soloGhostIds?.has(obj.id))
    m.visible = m.userData.__hiddenByOrganicCut
      ? false
      : obj.visible !== false && !isSoloHidden
    const hideClipForCut = isOtherCutMode && selectedIds.includes(obj.id)
    if (hideClipForCut || !hasActiveClipSection(obj.clipSection)) {
      applyLiveClipPreview(m, null)
    }
    const mat = m.material
    const isFocusDimmed = focusDimmedIds.has(obj.id)
    const isContextGhost = contextGhostIds.has(obj.id)
    const isDimmed =
      Boolean(obj.isGhostContext) || isContextGhost || isFocusDimmed || isSoloGhosted
    if (mat instanceof THREE.MeshStandardMaterial) {
      const prevTransparent = mat.transparent
      const prevVertexColors = mat.vertexColors
      if (isDimmed) {
        mat.color.set("#64748B")
        mat.vertexColors = false
        mat.transparent = true
        mat.opacity = 0.22
        mat.depthWrite = false
        m.renderOrder = 1
      } else {
        applySceneObjectMeshAppearance(mat, m.geometry, obj, objects, selectedIds)
      }
      mat.emissive.set(
        obj.isHole && !isDimmed
          ? selectedIds.includes(obj.id)
            ? "#EF4444"
            : "#7F1D1D"
          : "#000000"
      )
      mat.emissiveIntensity =
        obj.isHole && !isDimmed
          ? selectedIds.includes(obj.id)
            ? 0.16
            : 0.12
          : 0
      if (
        mat.transparent !== prevTransparent ||
        mat.vertexColors !== prevVertexColors
      ) {
        mat.needsUpdate = true
      }
    }
    const cavityOverlay = m.getObjectByName("cavity_edges_overlay")
    if (cavityOverlay) {
      cavityOverlay.visible =
        obj.visible !== false &&
        !isSoloHidden &&
        !isDimmed &&
        !obj.isHole &&
        !isTextSceneObject(obj)
    }
  }
}
