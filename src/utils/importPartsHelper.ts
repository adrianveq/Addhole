import * as THREE from "three"
import { GROUP_COLOR_TRANSPARENT } from "../constants/editorConfig"
import { connectedComponentCount, normalizeBottomCenter } from "../three/geometryOps"
import { SceneObject } from "../types/editor"
import {
  createAssemblySceneObject,
  MAX_ASSEMBLY_DEPTH,
} from "./objectGroups"
import type { ImportedMeshPart } from "./threemfFormat"

function baseDimCm(geom: THREE.BufferGeometry): { x: number; y: number; z: number } {
  geom.computeBoundingBox()
  const bb = geom.boundingBox
  return {
    x: bb ? Math.max(0.01, (bb.max.x - bb.min.x) / 10) : 0.1,
    y: bb ? Math.max(0.01, (bb.max.y - bb.min.y) / 10) : 0.1,
    z: bb ? Math.max(0.01, (bb.max.z - bb.min.z) / 10) : 1,
  }
}

export function buildSceneObjectsFromImportedParts(params: {
  parts: ImportedMeshPart[]
  fileName: string
  rootName?: string
  defaultColor: string
  placementPos: { x: number; y: number; z: number }
  parentId: string | null
  isEditingGroup: boolean
  currentDepth: number
  uid: (prefix?: string) => string
}): { objectsToAdd: SceneObject[]; selectIds: string[] } {
  const {
    parts,
    fileName,
    rootName,
    defaultColor,
    placementPos,
    parentId,
    isEditingGroup,
    currentDepth,
    uid,
  } = params

  const cleanTitle = (rootName || fileName.replace(/\.[^/.]+$/, "")).trim() || "Imported Model"

  if (parts.length === 1) {
    const part = parts[0]
    if ((part.geometry.getAttribute("position")?.count ?? 0) > 0) {
      normalizeBottomCenter(part.geometry)
    }
    const item: SceneObject = {
      id: uid(),
      name: part.name || cleanTitle,
      color: part.color || defaultColor,
      opacity: 1,
      isHole: Boolean(part.isHole),
      parentId: isEditingGroup ? undefined : parentId,
      isGroupMember: isEditingGroup,
      partCount: connectedComponentCount(part.geometry),
      visible: true,
      geometry: part.geometry,
      baseDim: baseDimCm(part.geometry),
      scale: { sx: 1, sy: 1, sz: 1 },
      pos: { ...placementPos },
      rot: { x: 0, y: 0, z: 0 },
    }
    return { objectsToAdd: [item], selectIds: [item.id] }
  }

  // Multi-part import: preserve exact relative 3D positions
  const unionBox = new THREE.Box3()
  const partCenters: Array<{ cx: number; cy: number; minZ: number }> = []
  for (const part of parts) {
    part.geometry.computeBoundingBox()
    const bb = part.geometry.boundingBox
    if (bb && !bb.isEmpty()) {
      unionBox.union(bb)
      partCenters.push({
        cx: (bb.min.x + bb.max.x) / 2,
        cy: (bb.min.y + bb.max.y) / 2,
        minZ: bb.min.z,
      })
    } else {
      partCenters.push({ cx: 0, cy: 0, minZ: 0 })
    }
  }

  const unionCx = unionBox.isEmpty() ? 0 : (unionBox.min.x + unionBox.max.x) / 2
  const unionCy = unionBox.isEmpty() ? 0 : (unionBox.min.y + unionBox.max.y) / 2
  const unionMinZ = unionBox.isEmpty() ? 0 : unionBox.min.z

  const wrapInAssembly = !isEditingGroup && currentDepth < MAX_ASSEMBLY_DEPTH
  const groupId = wrapInAssembly ? uid("grp") : null
  const childObjs: SceneObject[] = parts.map((part, idx) => {
    const pc = partCenters[idx]
    if ((part.geometry.getAttribute("position")?.count ?? 0) > 0) {
      normalizeBottomCenter(part.geometry)
    }
    const relX = (pc.cx - unionCx) / 10
    const relY = (pc.cy - unionCy) / 10
    const relZ = (pc.minZ - unionMinZ) / 10
    return {
      id: uid(),
      name: part.name || `${cleanTitle} ${idx + 1}`,
      color: part.color || defaultColor,
      opacity: 1,
      isHole: Boolean(part.isHole),
      parentId: wrapInAssembly ? groupId : isEditingGroup ? undefined : parentId,
      isGroupMember: isEditingGroup,
      partCount: connectedComponentCount(part.geometry),
      visible: true,
      geometry: part.geometry,
      baseDim: baseDimCm(part.geometry),
      scale: { sx: 1, sy: 1, sz: 1 },
      pos: wrapInAssembly
        ? { x: relX, y: relY, z: relZ }
        : {
            x: placementPos.x + relX,
            y: placementPos.y + relY,
            z: placementPos.z + relZ,
          },
      rot: { x: 0, y: 0, z: 0 },
    }
  })

  if (wrapInAssembly && groupId) {
    const groupObj = createAssemblySceneObject({
      id: groupId,
      name: cleanTitle,
      parentId,
      color: GROUP_COLOR_TRANSPARENT,
      pos: { ...placementPos },
    })
    return {
      objectsToAdd: [groupObj, ...childObjs],
      selectIds: [groupId],
    }
  }

  return {
    objectsToAdd: childObjs,
    selectIds: childObjs.map((c) => c.id),
  }
}
