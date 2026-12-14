import * as THREE from "three"
import {
  MATERIAL_PRESETS,
  type MaterialType,
  normalizeMaterialType,
} from "./materialTypes"
import { setSurfaceShaderMode } from "./woodShader"

export function applyMaterialType(
  material: THREE.MeshStandardMaterial,
  materialType?: MaterialType
): void {
  const resolved = normalizeMaterialType(materialType)
  const preset = MATERIAL_PRESETS[resolved]

  material.roughness = preset.roughness
  material.metalness = preset.metalness
  material.envMapIntensity = preset.envMapIntensity
  if (!material.flatShading) {
    material.flatShading = true
    material.needsUpdate = true
  }

  setSurfaceShaderMode(material, resolved === "plastic" ? "none" : resolved)
}
