import type { SceneObject } from "../types/editor"

export const SHARED_INSTANCE_KEYS = [
  "geometry",
  "scale",
  "color",
  "opacity",
  "materialType",
  "isHole",
  "partCount",
  "baseDim",
  "primitiveKind",
  "pipeDimensions",
  "torusDimensions",
  "prismWalls",
  "primitiveParams",
  "primitiveAppliedParams",
  "vectorData",
  "textData",
  "boxEdgeTreatment",
  "boxEdgeSizeMm",
  "cylinderEdgeTreatment",
  "cylinderEdgeSizeMm",
  "edgeTreatment",
  "edgeSizeMm",
  "inflateMm",
  "inflateBaseGeometry",
  "deform",
  "deformBaseGeometry",
  "hollowMm",
  "hollowOpenTop",
  "hollowOpenBottom",
  "hollowOpenTopMm",
  "hollowOpenBottomMm",
  "hollowBaseGeometry",
  "bevelModifiers",
  "bevelBaseGeometry",
] as const

function cloneBevelModifiers(
  mods: SceneObject["bevelModifiers"]
): SceneObject["bevelModifiers"] {
  if (!mods) return undefined
  return mods.map((m) => ({
    ...m,
    edges: m.edges.map((e) => ({
      ...e,
      mid: [...e.mid] as [number, number, number],
      start: [...e.start] as [number, number, number],
      end: [...e.end] as [number, number, number],
      normalA: [...e.normalA] as [number, number, number],
      normalB: [...e.normalB] as [number, number, number],
    })),
  }))
}

export function copySharedInstanceFields(
  target: SceneObject,
  source: SceneObject
): SceneObject {
  return {
    ...target,
    geometry: source.geometry,
    scale: { ...source.scale },
    color: source.color,
    opacity: source.opacity,
    materialType: source.materialType,
    isHole: source.isHole,
    partCount: source.partCount,
    baseDim: { ...source.baseDim },
    primitiveKind: source.primitiveKind,
    pipeDimensions: source.pipeDimensions,
    torusDimensions: source.torusDimensions,
    prismWalls: source.prismWalls,
    primitiveParams: source.primitiveParams ? { ...source.primitiveParams } : undefined,
    primitiveAppliedParams: source.primitiveAppliedParams
      ? { ...source.primitiveAppliedParams }
      : undefined,
    vectorData: source.vectorData,
    textData: source.textData,
    boxEdgeTreatment: source.boxEdgeTreatment,
    boxEdgeSizeMm: source.boxEdgeSizeMm,
    cylinderEdgeTreatment: source.cylinderEdgeTreatment,
    cylinderEdgeSizeMm: source.cylinderEdgeSizeMm,
    edgeTreatment: source.edgeTreatment,
    edgeSizeMm: source.edgeSizeMm,
    inflateMm: source.inflateMm,
    inflateBaseGeometry: source.inflateBaseGeometry,
    deform: source.deform ? { ...source.deform } : undefined,
    deformBaseGeometry: source.deformBaseGeometry,
    hollowMm: source.hollowMm,
    hollowOpenTop: source.hollowOpenTop,
    hollowOpenBottom: source.hollowOpenBottom,
    hollowOpenTopMm: source.hollowOpenTopMm,
    hollowOpenBottomMm: source.hollowOpenBottomMm,
    hollowBaseGeometry: source.hollowBaseGeometry,
    bevelModifiers: cloneBevelModifiers(source.bevelModifiers),
    bevelBaseGeometry: source.bevelBaseGeometry,
  }
}

/** Collect all descendants of `rootId` in depth-first pre-order. */
export function collectSubtreeDfs(
  objects: SceneObject[],
  rootId: string
): SceneObject[] {
  const byParent = new Map<string, SceneObject[]>()
  for (const obj of objects) {
    if (!obj.parentId) continue
    const list = byParent.get(obj.parentId)
    if (list) list.push(obj)
    else byParent.set(obj.parentId, [obj])
  }
  const result: SceneObject[] = []
  const visited = new Set<string>([rootId])
  const visit = (parentId: string) => {
    const children = byParent.get(parentId)
    if (!children) return
    for (const child of children) {
      if (visited.has(child.id)) continue
      visited.add(child.id)
      result.push(child)
      if (child.isAssembly) visit(child.id)
    }
  }
  visit(rootId)
  return result
}

function didSharedFieldsChange(a: SceneObject, b: SceneObject): boolean {
  if (
    a.scale.sx !== b.scale.sx ||
    a.scale.sy !== b.scale.sy ||
    a.scale.sz !== b.scale.sz
  ) {
    return true
  }
  return SHARED_INSTANCE_KEYS.some((key) => a[key] !== b[key])
}

function didAssemblySubtreeChange(
  prev: SceneObject[],
  next: SceneObject[],
  rootId: string
): boolean {
  const prevDesc = collectSubtreeDfs(prev, rootId)
  const nextDesc = collectSubtreeDfs(next, rootId)
  if (prevDesc.length !== nextDesc.length) return true
  for (let i = 0; i < nextDesc.length; i++) {
    const p = prevDesc[i]
    const n = nextDesc[i]
    if (
      p.id !== n.id ||
      p.parentId !== n.parentId ||
      p.isAssembly !== n.isAssembly ||
      p.visible !== n.visible ||
      p.name !== n.name ||
      p.pos.x !== n.pos.x ||
      p.pos.y !== n.pos.y ||
      p.pos.z !== n.pos.z ||
      p.rot.x !== n.rot.x ||
      p.rot.y !== n.rot.y ||
      p.rot.z !== n.rot.z ||
      didSharedFieldsChange(p, n)
    ) {
      return true
    }
  }
  return false
}

/**
 * Rebuilds the descendant subtrees of `targetAssemblyIds` to match `masterAssemblyId`,
 * reusing existing descendant IDs where the tree structure aligns.
 */
export function syncAssemblySubtreesFromMaster(
  objects: SceneObject[],
  masterAssemblyId: string,
  targetAssemblyIds: string[],
  makeId: (prefix: string) => string
): SceneObject[] {
  const master = objects.find((o) => o.id === masterAssemblyId)
  if (!master || !master.isAssembly) return objects
  const targetSet = new Set(targetAssemblyIds.filter((id) => id !== masterAssemblyId))
  if (targetSet.size === 0) return objects

  const masterDesc = collectSubtreeDfs(objects, masterAssemblyId)
  const removedIds = new Set<string>()
  const replacementsByTargetId = new Map<string, SceneObject[]>()

  for (const targetId of targetSet) {
    const targetAsm = objects.find((o) => o.id === targetId && o.isAssembly)
    if (!targetAsm) continue
    const targetDesc = collectSubtreeDfs(objects, targetId)
    for (const d of targetDesc) removedIds.add(d.id)

    const idMap = new Map<string, string>([[masterAssemblyId, targetId]])
    for (let i = 0; i < masterDesc.length; i++) {
      const src = masterDesc[i]
      const existing = targetDesc[i]
      const reuse = existing && existing.isAssembly === src.isAssembly
      idMap.set(src.id, reuse ? existing.id : makeId("inst"))
    }

    const clonedDesc: SceneObject[] = masterDesc.map((src) => ({
      ...src,
      id: idMap.get(src.id)!,
      parentId: (src.parentId ? idMap.get(src.parentId) : undefined) ?? targetId,
      isGhostContext: Boolean(targetAsm.isGhostContext),
      pos: { ...src.pos },
      rot: { ...src.rot },
      scale: { ...src.scale },
      baseDim: { ...src.baseDim },
      deform: src.deform ? { ...src.deform } : undefined,
      bevelModifiers: cloneBevelModifiers(src.bevelModifiers),
    }))
    replacementsByTargetId.set(targetId, clonedDesc)
  }

  if (replacementsByTargetId.size === 0) return objects

  const result: SceneObject[] = []
  for (const obj of objects) {
    if (removedIds.has(obj.id)) continue
    result.push(obj)
    const cloned = replacementsByTargetId.get(obj.id)
    if (cloned?.length) {
      result.push(...cloned)
    }
  }
  return result
}

/**
 * Synchronizes linked instances (`instanceGroupId`) after an update from `prev` to `next`:
 * 1. Syncs shared geometry/appearance/scale properties for any modified instance.
 * 2. Syncs full descendant subtrees (including child `pos`, `rot`, `scale`, additions, deletions)
 *    across linked assembly (`isAssembly`) instances.
 */
export function syncInstancesInObjects(
  prev: SceneObject[],
  next: SceneObject[],
  makeId: (prefix: string) => string
): SceneObject[] {
  const previousById = new Map(prev.map((o) => [o.id, o]))
  const syncedSources = new Map<string, SceneObject>()

  for (const obj of next) {
    const groupId = obj.instanceGroupId
    if (!groupId) continue
    const previous = previousById.get(obj.id)
    if (!previous || previous.instanceGroupId !== groupId) continue
    if (didSharedFieldsChange(obj, previous) && !syncedSources.has(groupId)) {
      syncedSources.set(groupId, obj)
    }
  }

  let result = next
  if (syncedSources.size > 0) {
    result = result.map((o) => {
      const src = o.instanceGroupId
        ? syncedSources.get(o.instanceGroupId)
        : undefined
      if (!src || src.id === o.id) return o
      const prevSrc = previousById.get(src.id)
      const scaleChanged =
        prevSrc &&
        (src.scale.sx !== prevSrc.scale.sx ||
          src.scale.sy !== prevSrc.scale.sy ||
          src.scale.sz !== prevSrc.scale.sz)
      const nextPos =
        scaleChanged && prevSrc
          ? {
              x: o.pos.x + (src.pos.x - prevSrc.pos.x),
              y: o.pos.y + (src.pos.y - prevSrc.pos.y),
              z: o.pos.z + (src.pos.z - prevSrc.pos.z),
            }
          : o.pos
      return {
        ...copySharedInstanceFields(o, src),
        pos: nextPos,
      }
    })
  }

  // Sync assembly subtrees for any instanced assembly whose own shared props or descendants changed
  const syncedAssemblyMasters = new Map<string, string>()
  for (const obj of result) {
    if (!obj.isAssembly || !obj.instanceGroupId) continue
    const previous = previousById.get(obj.id)
    if (!previous || previous.instanceGroupId !== obj.instanceGroupId) continue
    if (syncedAssemblyMasters.has(obj.instanceGroupId)) continue
    if (
      didSharedFieldsChange(obj, previous) ||
      didAssemblySubtreeChange(prev, result, obj.id)
    ) {
      syncedAssemblyMasters.set(obj.instanceGroupId, obj.id)
    }
  }

  for (const [groupId, masterId] of syncedAssemblyMasters) {
    const targetIds = result
      .filter(
        (o) =>
          o.isAssembly &&
          o.instanceGroupId === groupId &&
          o.id !== masterId
      )
      .map((o) => o.id)
    if (targetIds.length > 0) {
      result = syncAssemblySubtreesFromMaster(result, masterId, targetIds, makeId)
    }
  }

  return result
}
