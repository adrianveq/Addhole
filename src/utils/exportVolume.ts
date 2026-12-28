import * as THREE from "three"
import { SceneObject } from "../types/editor"
import { signedVolumeAndCentroid } from "../three/meshModifiers"
import { checkMeshWatertight } from "../three/meshWatertight"
import { childrenOf, worldMatrixOf } from "./objectGroups"

export type ExportFormat = "stl" | "3mf" | "zip" | "obj" | "glb"

export type ExportMaterialId =
  | "none"
  | "plastic"
  | "resin"
  | "wood"
  | "aluminum"
  | "steel"

import type { TranslationKey } from "../i18n/translations"

export interface ExportMaterialOption {
  id: ExportMaterialId
  densityGPerCm3: number
  labelKey: TranslationKey
  showMl?: boolean
}

export const EXPORT_MATERIALS: ExportMaterialOption[] = [
  { id: "none", densityGPerCm3: 0, labelKey: "modal.export.mat.none" },
  { id: "plastic", densityGPerCm3: 1.24, labelKey: "modal.export.mat.plastic" },
  { id: "resin", densityGPerCm3: 1.18, labelKey: "modal.export.mat.resin", showMl: true },
  { id: "wood", densityGPerCm3: 0.65, labelKey: "modal.export.mat.wood" },
  { id: "aluminum", densityGPerCm3: 2.7, labelKey: "modal.export.mat.aluminum" },
  { id: "steel", densityGPerCm3: 7.85, labelKey: "modal.export.mat.steel" },
]

export interface ExportVolumeStats {
  volumeCm3: number
  triangleCount: number
  partCount: number
  hasNonWatertight: boolean
}

function geometryTriangleCount(geometry: THREE.BufferGeometry): number {
  if (geometry.index) return Math.floor(geometry.index.count / 3)
  const pos = geometry.getAttribute("position")
  return pos ? Math.floor(pos.count / 3) : 0
}

function geometryVolumeCm3(
  geometry: THREE.BufferGeometry,
  worldMatrix: THREE.Matrix4
): number {
  const pos = geometry.getAttribute("position")
  if (!(pos instanceof THREE.BufferAttribute) || pos.count < 3) return 0
  const det = Math.abs(worldMatrix.determinant())
  if (!Number.isFinite(det) || det <= 0) return 0
  const volMm3 = Math.abs(signedVolumeAndCentroid(pos, geometry.getIndex()).volume)
  return (volMm3 * det) / 1000
}

const WATERTIGHT_CHECK_TRI_LIMIT = 200_000

export function computeExportVolumeStats(
  objects: SceneObject[],
  roots: SceneObject[],
  assemblyCsgCache?: Map<
    string,
    { sig: string; geometry: THREE.BufferGeometry; partCount: number }
  >
): ExportVolumeStats {
  let volumeCm3 = 0
  let triangleCount = 0
  let partCount = 0
  let hasNonWatertight = false

  const visitLeaf = (obj: SceneObject, sign: 1 | -1) => {
    const geom = obj.geometry
    if (!geom) return
    const tris = geometryTriangleCount(geom)
    if (tris <= 0) return
    const mat = worldMatrixOf(objects, obj)
    const v = geometryVolumeCm3(geom, mat)
    volumeCm3 += sign * v
    if (sign > 0) {
      triangleCount += tris
      partCount += 1
      if (!hasNonWatertight && tris <= WATERTIGHT_CHECK_TRI_LIMIT) {
        if (!checkMeshWatertight(geom).isWatertight) {
          hasNonWatertight = true
        }
      }
    }
  }

  const visitNode = (node: SceneObject, inheritedHole: boolean) => {
    if (!node.visible || node.isGhostContext) return
    const nodeHole = inheritedHole || Boolean(node.isHole)
    if (node.isAssembly) {
      const cached = assemblyCsgCache?.get(node.id)
      if (!nodeHole && cached && geometryTriangleCount(cached.geometry) > 0) {
        const tris = geometryTriangleCount(cached.geometry)
        const mat = worldMatrixOf(objects, node)
        volumeCm3 += geometryVolumeCm3(cached.geometry, mat)
        triangleCount += tris
        partCount += Math.max(1, cached.partCount || 1)
        if (!hasNonWatertight && tris <= WATERTIGHT_CHECK_TRI_LIMIT) {
          if (!checkMeshWatertight(cached.geometry).isWatertight) {
            hasNonWatertight = true
          }
        }
        return
      }
      const children = childrenOf(objects, node.id)
      for (const child of children) {
        visitNode(child, nodeHole)
      }
      return
    }
    visitLeaf(node, nodeHole ? -1 : 1)
  }

  for (const root of roots) {
    visitNode(root, false)
  }

  return {
    volumeCm3: Math.max(0, volumeCm3),
    triangleCount,
    partCount,
    hasNonWatertight,
  }
}
