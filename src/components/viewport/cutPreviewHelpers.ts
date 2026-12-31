import * as THREE from "three"
import {
  buildCutPartCavityOverlay,
  CUT_ACCENT_HEX,
  CUT_DELETE_EMISSIVE_HEX,
  CUT_DELETE_HOVER_HEX,
  CUT_DISCARD_PREVIEW_OPACITY,
} from "../../three/clippingPreview"

/**
 * Renders exact/fast split preview parts into `group`, matching the shared
 * color convention (kept = sky blue, discarded = semi-transparent original /
 * red on Delete Cut hover). Parts share geometry buffers with the cache so
 * they are flagged `userData.sharedGeometry = true`.
 */
export function addSplitPreviewPartsToGroup(
  group: THREE.Group,
  parts: THREE.BufferGeometry[],
  discardMask: boolean[],
  sourceMat: THREE.MeshStandardMaterial,
  matWorld: THREE.Matrix4,
  isDeleteHover: boolean
): void {
  for (let i = 0; i < parts.length; i++) {
    const isDiscardSide = Boolean(discardMask[i])
    const partMat = sourceMat.clone()
    partMat.clippingPlanes = null
    partMat.side = THREE.DoubleSide
    partMat.vertexColors = false
    if (isDiscardSide) {
      if (isDeleteHover) {
        partMat.color.set(CUT_DELETE_HOVER_HEX)
        partMat.transparent = true
        partMat.opacity = 0.44
        partMat.depthWrite = false
        partMat.emissive.set(CUT_DELETE_EMISSIVE_HEX)
        partMat.emissiveIntensity = 0.12
      } else {
        partMat.transparent = true
        partMat.opacity = Math.min(sourceMat.opacity, CUT_DISCARD_PREVIEW_OPACITY)
        partMat.depthWrite = false
      }
    } else {
      partMat.color.set(CUT_ACCENT_HEX)
      partMat.transparent = sourceMat.opacity < 1
      partMat.opacity = sourceMat.opacity
      partMat.depthWrite = sourceMat.opacity >= 1
      partMat.emissive.set("#000000")
      partMat.emissiveIntensity = 0
    }
    partMat.needsUpdate = true

    const partMesh = new THREE.Mesh(parts[i], partMat)
    partMesh.userData = { sharedGeometry: true }
    partMesh.matrixAutoUpdate = false
    partMesh.matrix.copy(matWorld)
    partMesh.updateMatrixWorld(true)
    partMesh.renderOrder = isDiscardSide ? 1 : 0
    partMesh.raycast = () => {}
    group.add(partMesh)

    const partGeom = parts[i]
    const partTriCount = partGeom.index
      ? Math.floor(partGeom.index.count / 3)
      : Math.floor((partGeom.getAttribute("position")?.count ?? 0) / 3)
    if (!isDiscardSide && partTriCount <= 50_000) {
      const cavityOverlay = buildCutPartCavityOverlay(
        partGeom,
        partMat,
        partMesh.renderOrder + 1
      )
      cavityOverlay.matrixAutoUpdate = false
      cavityOverlay.matrix.copy(matWorld)
      cavityOverlay.updateMatrixWorld(true)
      group.add(cavityOverlay)
    }
  }
}
