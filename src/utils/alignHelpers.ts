import * as THREE from "three"
import { SceneControllerHandle } from "../types/editor"

export function computeAlignDeltas(
  selectedIds: string[],
  scene: SceneControllerHandle,
  axis: "x" | "y" | "z",
  mode: "min" | "center" | "max"
): Map<string, number> | null {
  const entries: Array<{ id: string; box: THREE.Box3 }> = []
  const globalBox = new THREE.Box3()
  for (const id of selectedIds) {
    const mesh = scene.objectMap.get(id) || scene.meshMap.get(id)
    if (!mesh) continue
    mesh.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(mesh)
    entries.push({ id, box })
    globalBox.union(box)
  }
  if (entries.length < 2) return null

  const targetVal =
    mode === "min"
      ? globalBox.min[axis]
      : mode === "max"
        ? globalBox.max[axis]
        : (globalBox.min[axis] + globalBox.max[axis]) / 2

  const deltaMap = new Map<string, number>()
  for (const { id, box } of entries) {
    const curVal =
      mode === "min"
        ? box.min[axis]
        : mode === "max"
          ? box.max[axis]
          : (box.min[axis] + box.max[axis]) / 2
    deltaMap.set(id, (targetVal - curVal) / 10)
  }
  return deltaMap
}

export function computeDistributeDeltas(
  selectedIds: string[],
  scene: SceneControllerHandle,
  axis: "x" | "y" | "z"
): Map<string, number> | null {
  const entries: Array<{
    id: string
    box: THREE.Box3
    center: number
    size: number
  }> = []
  for (const id of selectedIds) {
    const mesh = scene.objectMap.get(id) || scene.meshMap.get(id)
    if (!mesh) continue
    mesh.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(mesh)
    entries.push({
      id,
      box,
      center: (box.min[axis] + box.max[axis]) / 2,
      size: box.max[axis] - box.min[axis],
    })
  }
  if (entries.length < 3) return null
  entries.sort((a, b) => a.center - b.center)
  const firstMin = entries[0].box.min[axis]
  const lastMax = entries[entries.length - 1].box.max[axis]
  const totalSpan = lastMax - firstMin
  const sumSizes = entries.reduce((acc, e) => acc + e.size, 0)
  const gap = (totalSpan - sumSizes) / (entries.length - 1)

  const deltaMap = new Map<string, number>()
  let cursor = firstMin + entries[0].size + gap
  for (let i = 1; i < entries.length - 1; i++) {
    const e = entries[i]
    deltaMap.set(e.id, (cursor - e.box.min[axis]) / 10)
    cursor += e.size + gap
  }
  return deltaMap
}
