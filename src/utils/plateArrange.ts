import * as THREE from "three"
import { SceneObject } from "../types/editor"
import { ensureBoundingBox } from "../three/meshBvh"
import { objectLocalMatrix } from "./objectGroups"

export interface PlateArrangeItem {
  id: string
  minX: number
  maxX: number
  minY: number
  maxY: number
  width: number
  depth: number
  /** Root object's world XY origin (pivot used when rotating around world Z). */
  pivotX: number
  pivotY: number
  /** Lazily computed rotated XY footprint & center at +45° around world Z. */
  bounds45?: {
    width: number
    depth: number
    centerX: number
    centerY: number
  }
}

export interface PlateArrangeDelta {
  dxMm: number
  dyMm: number
  /** When set, rotate the root object by this angle (degrees) around world Z before translating. */
  rotateZDeg?: number
}

export function computeDefaultArrangeGapMm(
  gridSizeCm: number,
  gridDepthCm: number = gridSizeCm
): number {
  const minDimCm = Math.max(1, Math.min(gridSizeCm, gridDepthCm))
  if (minDimCm <= 40) return 5
  return Math.max(5, Math.round(minDimCm * 0.2))
}

export function computeOverflowFrontGapMm(
  gridSizeCm: number,
  gridDepthCm: number = gridSizeCm,
  itemGapMm: number = computeDefaultArrangeGapMm(gridSizeCm, gridDepthCm)
): number {
  const minDimCm = Math.max(1, Math.min(gridSizeCm, gridDepthCm))
  return Math.max(itemGapMm * 4, Math.round(minDimCm * 1.2))
}

interface SceneIndex {
  byId: Map<string, SceneObject>
  childrenByParent: Map<string, SceneObject[]>
  worldMatrixCache: Map<string, THREE.Matrix4>
}

function buildSceneIndex(allObjects: SceneObject[]): SceneIndex {
  const byId = new Map<string, SceneObject>()
  const childrenByParent = new Map<string, SceneObject[]>()
  for (const obj of allObjects) {
    byId.set(obj.id, obj)
    const pid = obj.parentId ?? null
    if (pid) {
      let list = childrenByParent.get(pid)
      if (!list) {
        list = []
        childrenByParent.set(pid, list)
      }
      list.push(obj)
    }
  }
  return { byId, childrenByParent, worldMatrixCache: new Map() }
}

function getWorldMatrixCached(index: SceneIndex, obj: SceneObject): THREE.Matrix4 {
  const cached = index.worldMatrixCache.get(obj.id)
  if (cached) return cached

  const local = objectLocalMatrix(obj)
  const pid = obj.parentId ?? null
  if (!pid) {
    index.worldMatrixCache.set(obj.id, local)
    return local
  }
  const parent = index.byId.get(pid)
  if (!parent) {
    index.worldMatrixCache.set(obj.id, local)
    return local
  }
  const world = new THREE.Matrix4().multiplyMatrices(
    getWorldMatrixCached(index, parent),
    local
  )
  index.worldMatrixCache.set(obj.id, world)
  return world
}

function collectDescendantMeshes(index: SceneIndex, root: SceneObject): SceneObject[] {
  if (!root.isAssembly) return [root]
  const result: SceneObject[] = []
  const stack: SceneObject[] = [root]
  const visited = new Set<string>()
  while (stack.length > 0) {
    const cur = stack.pop()!
    if (visited.has(cur.id)) continue
    visited.add(cur.id)
    if (!cur.isAssembly) {
      result.push(cur)
      continue
    }
    const children = index.childrenByParent.get(cur.id)
    if (children) {
      for (const child of children) stack.push(child)
    }
  }
  return result
}

function computeRootWorldBoundsXY(
  index: SceneIndex,
  root: SceneObject
): PlateArrangeItem | null {
  const meshes = collectDescendantMeshes(index, root)
  const box = new THREE.Box3()
  const tmpBox = new THREE.Box3()
  let hasBounds = false

  for (const item of meshes) {
    const localBox = ensureBoundingBox(item.geometry)
    if (!localBox) continue
    tmpBox.copy(localBox).applyMatrix4(getWorldMatrixCached(index, item))
    box.union(tmpBox)
    hasBounds = true
  }

  if (!hasBounds || box.isEmpty()) return null
  const width = box.max.x - box.min.x
  const depth = box.max.y - box.min.y
  if (!(Number.isFinite(width) && Number.isFinite(depth))) return null

  const rootWorld = getWorldMatrixCached(index, root).elements

  return {
    id: root.id,
    minX: box.min.x,
    maxX: box.max.x,
    minY: box.min.y,
    maxY: box.max.y,
    width: Math.max(0, width),
    depth: Math.max(0, depth),
    pivotX: rootWorld[12],
    pivotY: rootWorld[13],
  }
}

function ensureBounds45(
  index: SceneIndex,
  item: PlateArrangeItem
): NonNullable<PlateArrangeItem["bounds45"]> {
  if (item.bounds45) return item.bounds45
  const root = index.byId.get(item.id)
  if (!root) {
    item.bounds45 = {
      width: item.width,
      depth: item.depth,
      centerX: (item.minX + item.maxX) / 2,
      centerY: (item.minY + item.maxY) / 2,
    }
    return item.bounds45
  }

  const meshes = collectDescendantMeshes(index, root)
  const cos45 = Math.SQRT1_2
  const sin45 = Math.SQRT1_2
  const { pivotX, pivotY } = item
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity

  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute("position")
    if (!pos) continue
    const m = getWorldMatrixCached(index, mesh).elements
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i)
      const vy = pos.getY(i)
      const vz = pos.getZ(i)
      const wx = m[0] * vx + m[4] * vy + m[8] * vz + m[12]
      const wy = m[1] * vx + m[5] * vy + m[9] * vz + m[13]
      const dx = wx - pivotX
      const dy = wy - pivotY
      const rx = pivotX + dx * cos45 - dy * sin45
      const ry = pivotY + dx * sin45 + dy * cos45
      if (rx < minX) minX = rx
      if (rx > maxX) maxX = rx
      if (ry < minY) minY = ry
      if (ry > maxY) maxY = ry
    }
  }

  if (
    Number.isFinite(minX) &&
    Number.isFinite(maxX) &&
    Number.isFinite(minY) &&
    Number.isFinite(maxY)
  ) {
    item.bounds45 = {
      width: Math.max(0, maxX - minX),
      depth: Math.max(0, maxY - minY),
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
    }
  } else {
    item.bounds45 = {
      width: item.width,
      depth: item.depth,
      centerX: (item.minX + item.maxX) / 2,
      centerY: (item.minY + item.maxY) / 2,
    }
  }
  return item.bounds45
}

function getRotatedCenter(
  index: SceneIndex,
  item: PlateArrangeItem,
  rotateZDeg: number
): { x: number; y: number } {
  const cx = (item.minX + item.maxX) / 2
  const cy = (item.minY + item.maxY) / 2
  if (rotateZDeg === 90) {
    return {
      x: item.pivotX - (cy - item.pivotY),
      y: item.pivotY + (cx - item.pivotX),
    }
  }
  if (rotateZDeg === 45) {
    const b45 = ensureBounds45(index, item)
    return { x: b45.centerX, y: b45.centerY }
  }
  return { x: cx, y: cy }
}

interface PlacedItem {
  item: PlateArrangeItem
  x: number
  y: number
  w: number
  d: number
  rotateZDeg: number
}

interface PackResult {
  onPlate: PlacedItem[]
  overflow: PlateArrangeItem[]
  onPlateWidth: number
  onPlateDepth: number
}

function packRows(
  items: PlateArrangeItem[],
  rowLimit: number,
  gap: number
): { placed: PlacedItem[]; totalWidth: number; totalDepth: number } {
  const placed: PlacedItem[] = []
  let cursorX = 0
  let cursorY = 0
  let rowDepth = 0
  let usedInRow = 0
  let totalWidth = 0

  for (const item of items) {
    if (usedInRow > 0 && cursorX + item.width > rowLimit) {
      totalWidth = Math.max(totalWidth, cursorX - gap)
      cursorX = 0
      cursorY += rowDepth + gap
      rowDepth = 0
      usedInRow = 0
    }
    placed.push({ item, x: cursorX, y: cursorY, w: item.width, d: item.depth, rotateZDeg: 0 })
    cursorX += item.width + gap
    rowDepth = Math.max(rowDepth, item.depth)
    usedInRow++
  }

  if (usedInRow > 0) {
    totalWidth = Math.max(totalWidth, cursorX - gap)
  }
  return { placed, totalWidth, totalDepth: cursorY + rowDepth }
}

function packOntoPlate(
  index: SceneIndex,
  sourceItems: PlateArrangeItem[],
  plateWidthMm: number,
  plateDepthMm: number,
  gap: number,
  mode: "none-compact" | "none-full" | "rot90" | "rot45"
): PackResult {
  const allowRotate90 = mode === "rot90"
  const allowRotate45 = mode === "rot45"
  const items = [...sourceItems]
  if (allowRotate90) {
    items.sort((a, b) => {
      const aMin = Math.min(a.width, a.depth)
      const bMin = Math.min(b.width, b.depth)
      const aMax = Math.max(a.width, a.depth)
      const bMax = Math.max(b.width, b.depth)
      return bMin - aMin || bMax - aMax
    })
  } else {
    items.sort((a, b) => b.depth - a.depth || b.width - a.width)
  }

  let maxItemW = 0
  let totalArea = 0
  for (const item of items) {
    const w = allowRotate90 ? Math.min(item.width, item.depth) : item.width
    const d = allowRotate90 ? Math.max(item.width, item.depth) : item.depth
    if (w > maxItemW) maxItemW = w
    totalArea += (w + gap) * (d + gap)
  }

  const idealSquare = Math.sqrt(totalArea) * 1.15
  const rowLimit =
    mode === "none-compact"
      ? Math.max(Math.min(maxItemW, plateWidthMm), Math.min(plateWidthMm, idealSquare))
      : plateWidthMm

  const onPlate: PlacedItem[] = []
  const overflow: PlateArrangeItem[] = []
  let cursorX = 0
  let cursorY = 0
  let rowDepth = 0
  let usedInRow = 0
  let onPlateWidth = 0

  for (const item of items) {
    let w = item.width
    let d = item.depth
    let rotateZDeg = 0

    if (allowRotate45) {
      const b45 = ensureBounds45(index, item)
      const baseOver =
        Math.max(0, item.width - plateWidthMm) +
        Math.max(0, item.depth - plateDepthMm)
      const rot90Over =
        Math.max(0, item.depth - plateWidthMm) +
        Math.max(0, item.width - plateDepthMm)
      const rot45Over =
        Math.max(0, b45.width - plateWidthMm) +
        Math.max(0, b45.depth - plateDepthMm)

      if (rot45Over < Math.min(baseOver, rot90Over) - 1e-3) {
        w = b45.width
        d = b45.depth
        rotateZDeg = 45
      } else if (rot90Over < baseOver - 1e-3) {
        w = item.depth
        d = item.width
        rotateZDeg = 90
      }
    } else if (allowRotate90 && Math.abs(item.width - item.depth) > 1e-3) {
      const remaining = usedInRow > 0 ? plateWidthMm - cursorX : plateWidthMm
      const normalFits = item.width <= remaining
      const rotatedFits = item.depth <= remaining

      if (usedInRow === 0) {
        if (rotatedFits && (!normalFits || item.width < item.depth)) {
          rotateZDeg = 90
        }
      } else if (rotatedFits && !normalFits) {
        rotateZDeg = 90
      } else if (normalFits && rotatedFits) {
        if (item.width <= rowDepth && item.width < item.depth) {
          rotateZDeg = 90
        }
      } else if (!normalFits && !rotatedFits) {
        if (item.depth <= plateWidthMm && (item.width > plateWidthMm || item.width < item.depth)) {
          rotateZDeg = 90
        }
      }

      if (rotateZDeg === 90) {
        w = item.depth
        d = item.width
      }
    }

    if (w > plateWidthMm + 1e-3) {
      overflow.push(item)
      continue
    }

    let placeX = cursorX
    let placeY = cursorY
    let nextRowDepth = rowDepth
    let nextUsedInRow = usedInRow
    let wraps = false

    if (usedInRow > 0 && cursorX + w > rowLimit + 1e-3) {
      wraps = true
      placeX = 0
      placeY = cursorY + rowDepth + gap
      nextRowDepth = d
      nextUsedInRow = 1
    } else {
      nextRowDepth = Math.max(rowDepth, d)
      nextUsedInRow = usedInRow + 1
    }

    if (placeY + d > plateDepthMm + 1e-3) {
      overflow.push(item)
      continue
    }

    if (wraps) {
      onPlateWidth = Math.max(onPlateWidth, cursorX - gap)
    }
    onPlate.push({ item, x: placeX, y: placeY, w, d, rotateZDeg })
    cursorX = placeX + w + gap
    cursorY = placeY
    rowDepth = nextRowDepth
    usedInRow = nextUsedInRow
  }

  if (usedInRow > 0) {
    onPlateWidth = Math.max(onPlateWidth, cursorX - gap)
  }
  const onPlateDepth = onPlate.length > 0 ? cursorY + rowDepth : 0

  return { onPlate, overflow, onPlateWidth, onPlateDepth }
}

/**
 * Computes XY translation deltas (in mm) to pack the given root objects cleanly
 * inside the build plate centered on (0, 0).
 * Keeps original orientations when everything fits; tries full plate width,
 * then 90° Z rotations, and finally 45° Z rotations (computed lazily) when
 * the plate is too tight.
 * Any items that still cannot fit completely inside the plate are placed in
 * neat rows in front of the plate (-Y) with a clearly visible gap.
 */
export function computePlateArrangement(
  allObjects: SceneObject[],
  roots: SceneObject[],
  gridSizeCm: number,
  gridDepthCm: number = gridSizeCm,
  gapMm?: number
): Map<string, PlateArrangeDelta> {
  const deltas = new Map<string, PlateArrangeDelta>()
  if (roots.length === 0) return deltas

  const index = buildSceneIndex(allObjects)
  const items: PlateArrangeItem[] = []
  for (const root of roots) {
    const bounds = computeRootWorldBoundsXY(index, root)
    if (bounds) items.push(bounds)
  }

  if (items.length === 0) return deltas

  const gap =
    typeof gapMm === "number" && Number.isFinite(gapMm) && gapMm >= 0
      ? gapMm
      : computeDefaultArrangeGapMm(gridSizeCm, gridDepthCm)

  const halfY = (gridDepthCm * 10) / 2
  const plateWidthMm = Math.max(10, gridSizeCm * 10 - gap * 2)
  const plateDepthMm = Math.max(10, gridDepthCm * 10 - gap * 2)

  if (items.length === 1) {
    const only = items[0]
    const baseOver =
      Math.max(0, only.width - plateWidthMm) +
      Math.max(0, only.depth - plateDepthMm)
    let bestDeg = 0
    let bestOver = baseOver
    if (baseOver > 1e-3) {
      const rot90Over =
        Math.max(0, only.depth - plateWidthMm) +
        Math.max(0, only.width - plateDepthMm)
      if (rot90Over < bestOver - 1e-3) {
        bestOver = rot90Over
        bestDeg = 90
      }
      if (bestOver > 1e-3) {
        const b45 = ensureBounds45(index, only)
        const rot45Over =
          Math.max(0, b45.width - plateWidthMm) +
          Math.max(0, b45.depth - plateDepthMm)
        if (rot45Over < bestOver - 1e-3) {
          bestDeg = 45
        }
      }
    }
    const center = getRotatedCenter(index, only, bestDeg)
    deltas.set(only.id, {
      dxMm: -center.x,
      dyMm: -center.y,
      ...(bestDeg ? { rotateZDeg: bestDeg } : {}),
    })
    return deltas
  }

  let chosen = packOntoPlate(index, items, plateWidthMm, plateDepthMm, gap, "none-compact")

  if (chosen.overflow.length > 0) {
    const fullWidth = packOntoPlate(index, items, plateWidthMm, plateDepthMm, gap, "none-full")
    if (fullWidth.overflow.length < chosen.overflow.length) {
      chosen = fullWidth
    }
  }

  if (chosen.overflow.length > 0) {
    const rotated90 = packOntoPlate(index, items, plateWidthMm, plateDepthMm, gap, "rot90")
    if (rotated90.overflow.length < chosen.overflow.length) {
      chosen = rotated90
    }
  }

  if (chosen.overflow.length > 0) {
    const rotated45 = packOntoPlate(index, items, plateWidthMm, plateDepthMm, gap, "rot45")
    if (rotated45.overflow.length < chosen.overflow.length) {
      chosen = rotated45
    }
  }

  const offsetX = -chosen.onPlateWidth / 2
  const offsetY = chosen.onPlateDepth / 2

  for (const entry of chosen.onPlate) {
    const targetMinX = offsetX + entry.x
    const targetMaxY = offsetY - entry.y
    const targetCenterX = targetMinX + entry.w / 2
    const targetCenterY = targetMaxY - entry.d / 2
    const currentCenter = getRotatedCenter(index, entry.item, entry.rotateZDeg)
    deltas.set(entry.item.id, {
      dxMm: targetCenterX - currentCenter.x,
      dyMm: targetCenterY - currentCenter.y,
      ...(entry.rotateZDeg ? { rotateZDeg: entry.rotateZDeg } : {}),
    })
  }

  if (chosen.overflow.length > 0) {
    const frontGap = computeOverflowFrontGapMm(gridSizeCm, gridDepthCm, gap)
    const overflowRowLimit = Math.max(
      plateWidthMm,
      ...chosen.overflow.map((i) => i.width)
    )
    const packedOverflow = packRows(chosen.overflow, overflowRowLimit, gap)
    const ovOffsetX = -packedOverflow.totalWidth / 2
    const ovTopY = -halfY - frontGap

    for (const entry of packedOverflow.placed) {
      const targetMinX = ovOffsetX + entry.x
      const targetMaxY = ovTopY - entry.y
      const targetCenterX = targetMinX + entry.w / 2
      const targetCenterY = targetMaxY - entry.d / 2
      const currentCenterX = (entry.item.minX + entry.item.maxX) / 2
      const currentCenterY = (entry.item.minY + entry.item.maxY) / 2
      deltas.set(entry.item.id, {
        dxMm: targetCenterX - currentCenterX,
        dyMm: targetCenterY - currentCenterY,
      })
    }
  }

  return deltas
}
