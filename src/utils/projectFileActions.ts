import * as THREE from "three"
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js"
import {
  PlateAxisVisibility,
  SavedMeasurement,
  SceneObject,
} from "../types/editor"
import { mergeBakedGeometries } from "../three/geometryOps"
import { copyDataViewBuffer } from "./appHelpers"
import { downloadBlob } from "./format"
import { export3mf } from "./fileLoaders"
import { serializeProjectPayload } from "./projectStorage"

export interface ExportPartItem {
  geometry: THREE.BufferGeometry
  color: string
  name: string
}

export function buildExportFilename(
  roots: SceneObject[],
  hasSelection: boolean,
  ext: "stl" | "3mf"
): string {
  if (!hasSelection) return `adivi_plate_all.${ext}`
  const base = roots[0].name.replace(/\.[^/.]+$/, "")
  return roots.length === 1 ? `${base}.${ext}` : `${base}_selected.${ext}`
}

export function saveProjectToFile(params: {
  objects: SceneObject[]
  gridSizeCm: number
  gridDepthCm?: number
  gridStepCm: number
  plateName: string
  printerLabel?: string
  plateAxes: PlateAxisVisibility
  measurements: SavedMeasurement[]
}): void {
  const payload = serializeProjectPayload(
    params.objects,
    params.gridSizeCm,
    params.gridStepCm,
    params.plateName,
    params.plateAxes,
    false,
    params.measurements,
    params.gridDepthCm,
    params.printerLabel
  )
  downloadBlob(
    new Blob([JSON.stringify(payload)], { type: "application/json" }),
    `addhole_project_${new Date().toISOString().slice(0, 10)}.ah3d`
  )
}

export function exportPartsToStlBlob(parts: ExportPartItem[]): Blob {
  const geometry = mergeBakedGeometries(parts.map((part) => part.geometry))
  const stl = new STLExporter().parse(new THREE.Mesh(geometry), {
    binary: true,
  })
  geometry.dispose()
  for (const part of parts) part.geometry.dispose()
  return new Blob([copyDataViewBuffer(stl)], {
    type: "application/octet-stream",
  })
}

export function exportPartsTo3mfBlob(parts: ExportPartItem[]): Blob {
  const meshes = parts.map((part) => ({
    mesh: new THREE.Mesh(
      part.geometry,
      new THREE.MeshStandardMaterial({ color: part.color, flatShading: true })
    ),
    name: part.name,
  }))
  const blob = export3mf(meshes)
  for (const { mesh } of meshes) {
    mesh.geometry.dispose()
    if (Array.isArray(mesh.material)) {
      mesh.material.forEach((m) => m.dispose())
    } else {
      mesh.material.dispose()
    }
  }
  return blob
}
