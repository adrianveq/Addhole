import * as THREE from "three"

export function disposeRefGroupChildren(
  refGroup: THREE.Group,
  disposeGeometry = true
): void {
  refGroup.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return
    if (disposeGeometry) child.geometry?.dispose()
    if (Array.isArray(child.material)) {
      for (const m of child.material) m?.dispose()
    } else {
      child.material?.dispose()
    }
  })
  refGroup.clear()
}
