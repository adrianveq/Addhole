import * as THREE from "three"
import { SceneObject } from "../types/editor"

const GROUP_NUMBERED = /^Group (\d+)$/
const GROUP_PLAIN = /^Group$/

export function isMultiPartGroup(o: SceneObject): boolean {
  return (o.groupChildren?.length || 0) > 1
}

export function nextGroupName(objects: SceneObject[]): string {
  const used = new Set<number>()
  const visit = (name: string | undefined) => {
    const trimmed = (name || "").trim()
    if (GROUP_PLAIN.test(trimmed)) {
      used.add(1)
      return
    }
    const match = GROUP_NUMBERED.exec(trimmed)
    if (match) used.add(Number(match[1]))
  }
  const walk = (list: SceneObject[]) => {
    for (const o of list) {
      visit(o.name)
      if (o.groupedSources?.length) walk(o.groupedSources)
    }
  }
  walk(objects)
  let n = 1
  while (used.has(n)) n += 1
  return n === 1 ? "Group" : `Group ${n}`
}

export function childrenOf(objects: SceneObject[], parentId: string): SceneObject[] {
  return objects.filter((o) => o.parentId === parentId && !o.isGhostContext)
}

export function descendantsOf(objects: SceneObject[], rootId: string): SceneObject[] {
  const out: SceneObject[] = []
  const walk = (id: string) => {
    for (const child of childrenOf(objects, id)) {
      out.push(child)
      walk(child.id)
    }
  }
  walk(rootId)
  return out
}

export function descendantMeshIds(objects: SceneObject[], rootId: string): string[] {
  return descendantsOf(objects, rootId)
    .filter((o) => !o.isAssembly)
    .map((o) => o.id)
}

/** Ids that Transform / Move / Rotate / Scale / Delete should operate on. */
export function selectionIdsForObject(objects: SceneObject[], o: SceneObject): string[] {
  if (o.isAssembly) {
    const ids = descendantMeshIds(objects, o.id)
    return ids.length ? ids : [o.id]
  }
  if (isMultiPartGroup(o)) return [o.id]
  if (o.parentId) {
    const parent = objects.find((p) => p.id === o.parentId)
    if (parent?.isAssembly) {
      const ids = descendantMeshIds(objects, parent.id)
      return ids.length ? ids : [o.id]
    }
  }
  return [o.id]
}

export function expandSelectionIds(objects: SceneObject[], ids: string[]): string[] {
  const out = new Set<string>()
  for (const id of ids) {
    const o = objects.find((item) => item.id === id)
    if (!o || o.isGhostContext) continue
    for (const next of selectionIdsForObject(objects, o)) out.add(next)
  }
  return [...out]
}

export function rowIsSelected(
  objects: SceneObject[],
  selectedIds: string[],
  o: SceneObject
): boolean {
  const ids = selectionIdsForObject(objects, o)
  return ids.length > 0 && ids.every((id) => selectedIds.includes(id))
}

/**
 * Collapse a mesh selection back to the assemblies or objects the user
 * actually picked. A fully selected assembly is one root, not each member.
 */
export function selectionRoots(objects: SceneObject[], selectedIds: string[]): SceneObject[] {
  const sel = new Set(selectedIds)
  const depthOf = (id: string): number => {
    let depth = 0
    let cur = objects.find((o) => o.id === id)
    const guard = new Set<string>()
    while (cur?.parentId && !guard.has(cur.id)) {
      guard.add(cur.id)
      depth += 1
      cur = objects.find((o) => o.id === cur!.parentId)
    }
    return depth
  }

  const assemblies = objects
    .filter((o) => o.isAssembly && !o.isGhostContext)
    .sort((a, b) => depthOf(b.id) - depthOf(a.id))

  const covered = new Set<string>()
  const chosen: SceneObject[] = []
  for (const assembly of assemblies) {
    const meshes = descendantMeshIds(objects, assembly.id)
    if (!meshes.length || !meshes.every((id) => sel.has(id))) continue
    if (meshes.every((id) => covered.has(id))) continue
    meshes.forEach((id) => covered.add(id))
    chosen.push(assembly)
  }

  const chosenIds = new Set(chosen.map((a) => a.id))
  const roots = chosen.filter((a) => !a.parentId || !chosenIds.has(a.parentId))
  const rootIds = new Set(roots.map((a) => a.id))

  for (const id of selectedIds) {
    if (covered.has(id)) continue
    const o = objects.find((item) => item.id === id)
    if (!o || o.isGhostContext || o.isAssembly) continue
    if (o.parentId && rootIds.has(o.parentId)) continue
    roots.push(o)
    covered.add(id)
  }
  return roots
}

export function idsForDelete(objects: SceneObject[], ids: string[]): string[] {
  const roots = selectionRoots(objects, ids)
  const source = roots.length
    ? roots
    : objects.filter((o) => ids.includes(o.id) && !o.isGhostContext)
  const out = new Set<string>()
  for (const root of source) {
    out.add(root.id)
    for (const desc of descendantsOf(objects, root.id)) out.add(desc.id)
  }
  return [...out]
}

export function objectWorldMatrix(o: SceneObject): THREE.Matrix4 {
  const quat = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(o.rot.x),
      THREE.MathUtils.degToRad(o.rot.y),
      THREE.MathUtils.degToRad(o.rot.z),
      "ZYX"
    )
  )
  return new THREE.Matrix4().compose(
    new THREE.Vector3(o.pos.x * 10, o.pos.y * 10, o.pos.z * 10),
    quat,
    new THREE.Vector3(o.scale.sx, o.scale.sy, o.scale.sz)
  )
}

/** Keep local geometry and write the world delta into pos / rot / scale. */
export function applyWorldDelta(o: SceneObject, delta: THREE.Matrix4): SceneObject {
  const next = new THREE.Matrix4().multiplyMatrices(delta, objectWorldMatrix(o))
  const pos = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  next.decompose(pos, quat, scale)
  const euler = new THREE.Euler().setFromQuaternion(quat, "ZYX")
  return {
    ...o,
    pos: { x: pos.x / 10, y: pos.y / 10, z: pos.z / 10 },
    rot: {
      x: THREE.MathUtils.radToDeg(euler.x),
      y: THREE.MathUtils.radToDeg(euler.y),
      z: THREE.MathUtils.radToDeg(euler.z),
    },
    scale: { sx: scale.x, sy: scale.y, sz: scale.z },
  }
}
