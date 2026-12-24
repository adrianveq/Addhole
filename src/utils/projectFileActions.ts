import * as THREE from "three"
import {
  PlateAxisVisibility,
  SavedMeasurement,
  SceneObject,
} from "../types/editor"
import { mergeBakedGeometries } from "../three/geometryOps"
import { copyDataViewBuffer } from "./appHelpers"
import { downloadBlob } from "./format"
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
  if (!hasSelection) return `addhole_plate_all.${ext}`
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
    `addhole_project_${new Date().toISOString().slice(0, 10)}.aho`
  )
}

export async function exportPartsToStlBlob(parts: ExportPartItem[]): Promise<Blob> {
  const { STLExporter } = await import("three/examples/jsm/exporters/STLExporter.js")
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

export async function exportPartsTo3mfBlob(parts: ExportPartItem[]): Promise<Blob> {
  const { export3mf } = await import("./fileLoaders")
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
