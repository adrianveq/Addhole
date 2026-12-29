import * as THREE from "three"
import {
  PlateAxisVisibility,
  SavedMeasurement,
  SceneObject,
} from "../types/editor"
import { mergeBakedGeometries } from "../three/geometryOps"
import type { MaterialType } from "../three/materialTypes"
import { copyDataViewBuffer } from "./appHelpers"
import { downloadBlob } from "./format"
import { serializeProjectPayload } from "./projectStorage"

export interface ExportPartItem {
  geometry: THREE.BufferGeometry
  color: string
  name: string
  materialType?: MaterialType
}

export function buildExportFilename(
  roots: SceneObject[],
  hasSelection: boolean,
  ext: "stl" | "3mf" | "zip" | "obj" | "glb"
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

function sanitizeZipEntryName(rawName: string): string {
  const stripped = (rawName || "part").replace(/\.[^/.]+$/, "").trim()
  const cleaned = stripped.replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_").replace(/\s+/g, "_")
  return cleaned || "part"
}

export async function exportPartsToStlZipBlob(parts: ExportPartItem[]): Promise<Blob> {
  const [{ STLExporter }, { zipSync }] = await Promise.all([
    import("three/examples/jsm/exporters/STLExporter.js"),
    import("fflate"),
  ])
  const exporter = new STLExporter()
  const files: Record<string, Uint8Array> = {}
  const usedNames = new Map<string, number>()

  try {
    for (const part of parts) {
      const base = sanitizeZipEntryName(part.name)
      const count = usedNames.get(base) ?? 0
      usedNames.set(base, count + 1)
      const fileName = count === 0 ? `${base}.stl` : `${base}_${count + 1}.stl`
      const stl = exporter.parse(new THREE.Mesh(part.geometry), { binary: true })
      files[fileName] = new Uint8Array(copyDataViewBuffer(stl))
    }
  } finally {
    for (const part of parts) part.geometry.dispose()
  }

  const zipped = zipSync(files, { level: 1 })
  return new Blob([Uint8Array.from(zipped)], { type: "application/zip" })
}

export async function exportPartsToObjBlob(parts: ExportPartItem[]): Promise<Blob> {
  const { OBJExporter } = await import("three/examples/jsm/exporters/OBJExporter.js")
  const group = new THREE.Group()
  try {
    for (const part of parts) {
      const mesh = new THREE.Mesh(part.geometry)
      mesh.name = sanitizeZipEntryName(part.name)
      group.add(mesh)
    }
    const objText = new OBJExporter().parse(group)
    return new Blob([objText], { type: "text/plain;charset=utf-8" })
  } finally {
    for (const part of parts) part.geometry.dispose()
  }
}

export async function exportPartsToGlbBlob(parts: ExportPartItem[]): Promise<Blob> {
  const { GLTFExporter } = await import("three/examples/jsm/exporters/GLTFExporter.js")
  const group = new THREE.Group()
  const materials: THREE.MeshStandardMaterial[] = []
  try {
    for (const part of parts) {
      const mat = new THREE.MeshStandardMaterial({
        color: part.color,
        roughness: 0.6,
        metalness: 0.05,
      })
      materials.push(mat)
      const mesh = new THREE.Mesh(part.geometry, mat)
      mesh.name = sanitizeZipEntryName(part.name)
      group.add(mesh)
    }
    const glb = await new GLTFExporter().parseAsync(group, { binary: true })
    if (glb instanceof ArrayBuffer) {
      return new Blob([glb], { type: "model/gltf-binary" })
    }
    return new Blob([JSON.stringify(glb)], { type: "model/gltf+json" })
  } finally {
    for (const mat of materials) mat.dispose()
    for (const part of parts) part.geometry.dispose()
  }
}
