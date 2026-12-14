import * as THREE from "three"
import {
  EditingGroupState,
  EditorSnapshot,
  PrimitiveKind,
  SavedMeasurement,
  SceneObject,
} from "../types/editor"
import { createEditorSnapshot } from "../utils/geometryLifecycle"

export const HISTORY_CAP = 40

export const PRIMITIVE_LABELS: Record<PrimitiveKind, string> = {
  box: "Box",
  roundedBox: "Rounded Box",
  cylinder: "Cylinder",
  sphere: "Sphere",
  hemisphere: "Dome",
  cone: "Cone",
  pyramid: "Pyramid",
  prism: "Hex Prism",
  torus: "Torus",
  pipe: "Pipe",
  wedge: "Wedge",
  arch: "Arch",
  text: "Text",
}

export function copyDataViewBuffer(view: DataView): ArrayBuffer {
  const buffer = new ArrayBuffer(view.byteLength)
  new Uint8Array(buffer).set(
    new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
  )
  return buffer
}

export function flipGeometryWinding(geometry: THREE.BufferGeometry): void {
  const index = geometry.index
  if (index) {
    for (let i = 0; i + 2 < index.count; i += 3) {
      const second = index.getX(i + 1)
      index.setX(i + 1, index.getX(i + 2))
      index.setX(i + 2, second)
    }
    index.needsUpdate = true
    return
  }

  const position = geometry.getAttribute("position")
  if (!position) return
  for (let i = 0; i + 2 < position.count; i += 3) {
    const secondX = position.getX(i + 1)
    const secondY = position.getY(i + 1)
    const secondZ = position.getZ(i + 1)
    position.setXYZ(
      i + 1,
      position.getX(i + 2),
      position.getY(i + 2),
      position.getZ(i + 2)
    )
    position.setXYZ(i + 2, secondX, secondY, secondZ)
  }
  position.needsUpdate = true
}

export function contentLabelForTextName(content: string): string {
  const trimmed = content.trim().replace(/\s+/g, " ")
  return trimmed.length > 0 ? trimmed : PRIMITIVE_LABELS.text
}

export function shouldAutoSyncTextObjectName(
  nameWhenEditStarted: string,
  contentWhenEditStarted: string
): boolean {
  if (nameWhenEditStarted === PRIMITIVE_LABELS.text) return true
  return (
    nameWhenEditStarted === contentLabelForTextName(contentWhenEditStarted)
  )
}

export function isPrimitiveKind(value: string): value is PrimitiveKind {
  return Object.prototype.hasOwnProperty.call(PRIMITIVE_LABELS, value)
}

export function makeSnapshot(
  objects: SceneObject[],
  editingGroup: EditingGroupState | null,
  selectedIds: string[],
  currentFolderId: string | null = null,
  measurements?: SavedMeasurement[]
): EditorSnapshot {
  const snap = createEditorSnapshot(
    objects,
    editingGroup,
    selectedIds,
    currentFolderId
  )
  if (measurements) {
    snap.measurements = measurements.map((m) => ({ ...m }))
  }
  return snap
}
