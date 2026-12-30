export type MaterialType = "plastic" | "wood" | "metal"

export const MATERIAL_TYPES: readonly MaterialType[] = ["plastic", "wood", "metal"]

export const DEFAULT_MATERIAL_TYPE: MaterialType = "plastic"

export function materialTypeToIndex(value: unknown): number {
  const idx = MATERIAL_TYPES.indexOf(value as MaterialType)
  return idx >= 0 ? idx : 0
}

export function indexToMaterialType(index: number): MaterialType {
  return MATERIAL_TYPES[index] ?? DEFAULT_MATERIAL_TYPE
}

export interface MaterialPreset {
  label: string
  roughness: number
  metalness: number
  envMapIntensity: number
}

export const MATERIAL_PRESETS: Record<MaterialType, MaterialPreset> = {
  plastic: {
    label: "Plastic",
    roughness: 0.68,
    metalness: 0.02,
    envMapIntensity: 0.06,
  },
  wood: {
    label: "Wood",
    roughness: 0.82,
    metalness: 0.0,
    envMapIntensity: 0.12,
  },
  metal: {
    label: "Metal",
    roughness: 0.44,
    metalness: 0.42,
    envMapIntensity: 0.25,
  },
}

export function normalizeMaterialType(value: unknown): MaterialType {
  if (value === "wood" || value === "metal" || value === "plastic") {
    return value
  }
  return DEFAULT_MATERIAL_TYPE
}
