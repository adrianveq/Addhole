import * as THREE from "three"
import {
  GROUP_COLOR_TRANSPARENT,
  isGroupColorTransparent,
} from "../constants/editorConfig"
import {
  computeMinWorldZForGeometry,
  ensureBoundingBox,
} from "../three/meshBvh"
import { mirrorBufferGeometry } from "../three/geometryUtils"
import { preserveWatertight } from "../three/meshWatertight"
import { symmetrizeBufferGeometry } from "../three/geometryOps"
import { cloneSceneObject } from "./geometryLifecycle"
import { SceneObject, ToolMode } from "../types/editor"

const GROUP_NUMBERED = /^Group (\d+)$/
const GROUP_PLAIN = /^Group$/
export const MAX_ASSEMBLY_DEPTH = 2

export function isMultiPartGroup(o: SceneObject): boolean {
  return (o.groupChildren?.length || 0) > 1
}

export function nextCopyName(name: string, objects: SceneObject[]): string {
  const trimmed = (name || "").trim() || "Object"
  const withoutCopy = trimmed.replace(/ \(Copy\)$/i, "").trim() || "Object"
  const baseMatch = /^(.*?)(?:\s+(\d+))$/.exec(withoutCopy)
  const base = baseMatch && baseMatch[1] ? baseMatch[1].trim() : withoutCopy
  const used = new Set<number>()
  for (const o of objects) {
    const oName = (o.name || "").trim()
    if (oName === base) {
      used.add(1)
    } else if (oName.startsWith(`${base} `)) {
      const suffix = oName.slice(base.length + 1)
      if (/^\d+$/.test(suffix)) {
        const num = Number(suffix)
        if (Number.isInteger(num) && num >= 1) used.add(num)
      }
    }
  }
  let n = 1
  while (used.has(n)) n += 1
  return n === 1 ? base : `${base} ${n}`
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

export function isVisibleWithinAssembly(
  objects: SceneObject[],
  object: SceneObject,
  assemblyId: string
): boolean {
  let ancestor: SceneObject | undefined = object
  const visited = new Set<string>()
  while (
    ancestor &&
    ancestor.id !== assemblyId &&
    !visited.has(ancestor.id)
  ) {
    visited.add(ancestor.id)
    if (!ancestor.visible) return false
    const parentId: string | null | undefined = ancestor.parentId
    ancestor = parentId
      ? objects.find((item) => item.id === parentId)
      : undefined
  }
  return ancestor?.id === assemblyId
}

export function assemblyShowsUnifiedPreview(
  objects: SceneObject[],
  assembly: SceneObject
): boolean {
  // Holes require boolean CSG; transparent groups otherwise show each child separately.
  if (assemblyHasVisibleHole(objects, assembly.id)) return true
  if (isGroupColorTransparent(assembly.color)) return false
  return objects.some(
    (child) =>
      child.parentId === assembly.id &&
      !child.isGhostContext &&
      child.visible
  )
}

export function assemblyHasVisibleHole(
  objects: SceneObject[],
  assemblyId: string
): boolean {
  const assembly = objects.find((o) => o.id === assemblyId)
  if (!assembly || !assembly.visible) return false
  for (const child of descendantsOf(objects, assemblyId)) {
    if (child.isAssembly || child.isGhostContext) continue
    if (!isVisibleWithinAssembly(objects, child, assemblyId)) continue
    if (isHoleWithinAssembly(objects, child, assemblyId)) return true
  }
  return false
}

export function assemblyCsgSignature(
  objects: SceneObject[],
  assembly: SceneObject
): string {
  const parts: string[] = []
  const walk = (node: SceneObject, includeTransform: boolean) => {
    const fields = [
      node.id,
      node.geometry.uuid,
      node.isAssembly ? 1 : 0,
      node.isHole ? 1 : 0,
      node.visible ? 1 : 0,
      node.color ?? "",
      node.materialType ?? "",
    ]
    if (includeTransform) {
      fields.push(
        node.pos.x,
        node.pos.y,
        node.pos.z,
        node.rot.x,
        node.rot.y,
        node.rot.z,
        node.scale.sx,
        node.scale.sy,
        node.scale.sz
      )
    }
    parts.push(fields.join(":"))
    if (!node.isAssembly) return
    for (const child of objects) {
      if (child.parentId === node.id && !child.isGhostContext) {
        walk(child, true)
      }
    }
  }
  walk(assembly, false)
  parts.push("asmcsg:7")
  return parts.join("|")
}

/** Appearance and topology; excludes pos / rot / scale. */
export function sceneObjectStructuralKey(object: SceneObject): string {
  return [
    object.id,
    object.geometry.uuid,
    object.name,
    object.color,
    object.opacity ?? 1,
    object.isHole ? 1 : 0,
    object.visible ? 1 : 0,
    object.parentId ?? "",
    object.isAssembly ? 1 : 0,
    object.isGhostContext ? 1 : 0,
    object.partCount,
    object.primitiveKind ?? "",
    object.inflateMm ?? "",
    object.deform
      ? `${object.deform.axis}:${object.deform.taper}:${object.deform.twistDeg}:${object.deform.bendDeg ?? 0}:${object.deform.bendDir ?? 0}:${object.deform.rangeMin}:${object.deform.rangeMax}`
      : "",
    object.hollowMm ?? "",
    object.bevelModifiers
      ? object.bevelModifiers
          .map((m) => `${m.id}:${m.enabled ? 1 : 0}:${m.profile}:${m.sizeMm}:${m.edges.length}`)
          .join(";")
      : "",
    object.edgeTreatment ?? object.boxEdgeTreatment ?? object.cylinderEdgeTreatment ?? "",
    object.edgeSizeMm ?? object.boxEdgeSizeMm ?? object.cylinderEdgeSizeMm ?? "",
    object.boxEdgeTreatment ?? "",
    object.boxEdgeSizeMm ?? "",
    object.cylinderEdgeTreatment ?? "",
    object.cylinderEdgeSizeMm ?? "",
    object.baseDim.x,
    object.baseDim.y,
    object.baseDim.z,
  ].join("|")
}

export function isSceneObjectsTransformOnlyChange(
  prev: SceneObject[],
  next: SceneObject[]
): boolean {
  if (prev === next || prev.length !== next.length) return false
  const prevById = new Map(prev.map((object) => [object.id, object]))
  for (const candidate of next) {
    const previous = prevById.get(candidate.id)
    if (!previous) return false
    if (sceneObjectStructuralKey(previous) !== sceneObjectStructuralKey(candidate)) {
      return false
    }
  }
  return true
}

/** Prefer the live scene copy when React props lag behind interactive transforms. */
export function pickObjectsForSceneSync(
  propsObjects: SceneObject[],
  liveObjects: SceneObject[] | undefined | null
): SceneObject[] {
  if (!liveObjects?.length || liveObjects === propsObjects) return propsObjects
  return isSceneObjectsTransformOnlyChange(propsObjects, liveObjects)
    ? liveObjects
    : propsObjects
}

export function isHoleWithinAssembly(
  objects: SceneObject[],
  object: SceneObject,
  assemblyId: string
): boolean {
  let isHole = Boolean(object.isHole)
  let parentId = object.parentId ?? null
  const visited = new Set<string>()
  while (parentId && parentId !== assemblyId && !visited.has(parentId)) {
    visited.add(parentId)
    const parent = objects.find((item) => item.id === parentId)
    if (!parent) break
    if (parent.isAssembly && parent.isHole) isHole = !isHole
    parentId = parent.parentId ?? null
  }
  return isHole
}

export function descendantMeshIds(objects: SceneObject[], rootId: string): string[] {
  return descendantsOf(objects, rootId)
    .filter((o) => !o.isAssembly)
    .map((o) => o.id)
}

const ASSEMBLY_INHERITED_FALLBACK_COLOR = "#E2E8F0"

type DisplayColorPart = {
  color: string
  geometry: THREE.BufferGeometry
  isHole?: boolean
}

/** What the viewport shows for a part — vertex colors override stale obj.color. */
export function effectivePartDisplayColor(
  part: DisplayColorPart
): string | undefined {
  if (part.isHole) return undefined
  const colorAttr = part.geometry?.attributes?.color
  if (colorAttr && colorAttr.count > 0) {
    const sampled = new THREE.Color(
      colorAttr.getX(0),
      colorAttr.getY(0),
      colorAttr.getZ(0)
    )
    return `#${sampled.getHexString()}`
  }
  const stored = part.color?.trim()
  if (!stored || isGroupColorTransparent(stored)) return undefined
  return stored
}

/**
 * Resolve effective materialType for a mesh or assembly.
 * Ancestor assembly with an explicit materialType overrides descendants;
 * otherwise returns the object's own materialType (or undefined).
 */
export function resolveEffectiveMaterialType(
  objects: SceneObject[],
  obj: SceneObject
): SceneObject["materialType"] {
  let override: SceneObject["materialType"] = undefined
  let pid = obj.parentId
  const visited = new Set<string>()
  while (pid && !visited.has(pid)) {
    visited.add(pid)
    const parent = objects.find((candidate) => candidate.id === pid)
    if (!parent) break
    if (parent.isAssembly && parent.materialType) {
      override = parent.materialType
    }
    pid = parent.parentId
  }
  return override ?? obj.materialType
}

/** Resolved viewport color when a group is set to transparent (inherit child solids). */
export function assemblySolidDisplayColor(
  objects: SceneObject[],
  assembly: SceneObject
): string {
  if (!isGroupColorTransparent(assembly.color)) return assembly.color
  // A colored nested group (e.g. Group 2 purple) overrides default-grey part meshes.
  for (const child of descendantsOf(objects, assembly.id)) {
    if (!child.isAssembly || child.isGhostContext || !child.visible) continue
    if (!isGroupColorTransparent(child.color)) return child.color
  }
  for (const meshId of descendantMeshIds(objects, assembly.id)) {
    const mesh = objects.find((object) => object.id === meshId)
    if (!mesh || mesh.isGhostContext || !mesh.visible || mesh.isHole) continue
    const color = effectivePartDisplayColor(mesh)
    if (color) return color
    if (mesh.groupChildren?.length) {
      for (const child of mesh.groupChildren) {
        if (child.isHole || child.visible === false) continue
        const childColor = effectivePartDisplayColor({
          color: child.color,
          geometry: child.geometry,
          isHole: child.isHole,
        })
        if (childColor) return childColor
      }
    }
  }
  return ASSEMBLY_INHERITED_FALLBACK_COLOR
}

type ColorableMeshPart = {
  color: string
  geometry: THREE.BufferGeometry
  isHole?: boolean
}

/** Object color after unify — matches group swatch / viewport before unify. */
export function unifiedGroupDisplayColor(
  objects: SceneObject[],
  group: SceneObject,
  solids: ColorableMeshPart[]
): string {
  if (!isGroupColorTransparent(group.color)) return group.color
  if (group.isAssembly) return assemblySolidDisplayColor(objects, group)
  for (const solid of solids) {
    if (solid.isHole) continue
    const color = effectivePartDisplayColor(solid)
    if (color) return color
  }
  return ASSEMBLY_INHERITED_FALLBACK_COLOR
}

/** Color for object-list group miniature dots; undefined = show transparent checker. */
export function assemblyChildSwatchColor(
  objects: SceneObject[],
  group: SceneObject,
  child: SceneObject | null | undefined
): string | undefined {
  if (!child) {
    if (isGroupColorTransparent(group.color)) return undefined
    return group.color
  }
  if (child.isHole) return "#F87171"
  if (child.isAssembly) {
    if (!isGroupColorTransparent(child.color)) return child.color
    const meshIds = descendantMeshIds(objects, child.id)
    const firstMesh = meshIds[0]
      ? objects.find((object) => object.id === meshIds[0])
      : undefined
    return firstMesh?.color
  }
  return child.color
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
    const directlySelected = sel.has(assembly.id)
    const allMeshesSelected =
      meshes.length > 0 && meshes.every((id) => sel.has(id))
    if (!directlySelected && !allMeshesSelected) continue
    if (!directlySelected && meshes.every((id) => covered.has(id))) continue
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

export function lowestSolidWorldZ(
  node: THREE.Object3D,
  objects: SceneObject[]
): number {
  const solidIds = new Set(objects.filter((o) => !o.isHole).map((o) => o.id))
  let minZ = Infinity

  node.updateMatrixWorld(true)
  node.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (
      !mesh.isMesh ||
      (!mesh.userData.isCsgPreview &&
        (!mesh.userData.objId || !solidIds.has(mesh.userData.objId)))
    ) {
      return
    }

    let ancestor: THREE.Object3D | null = mesh
    while (ancestor) {
      if (!ancestor.visible) return
      if (ancestor === node) break
      ancestor = ancestor.parent
    }
    if (ancestor !== node) return

    const meshMinZ = computeMinWorldZForGeometry(mesh.geometry, mesh.matrixWorld)
    if (meshMinZ < minZ) minZ = meshMinZ
  })

  return minZ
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

export function objectLocalMatrix(o: SceneObject): THREE.Matrix4 {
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

export function worldMatrixOf(objects: SceneObject[], o: SceneObject): THREE.Matrix4 {
  const chain: SceneObject[] = [o]
  let pid = o.parentId ?? null
  const guard = new Set<string>()
  while (pid && !guard.has(pid)) {
    guard.add(pid)
    const p = objects.find((item) => item.id === pid)
    if (!p) break
    chain.unshift(p)
    pid = p.parentId ?? null
  }
  const world = new THREE.Matrix4().identity()
  for (const node of chain) world.multiply(objectLocalMatrix(node))
  return world
}

export function parentWorldMatrix(
  objects: SceneObject[],
  parentId: string | null
): THREE.Matrix4 {
  if (!parentId) return new THREE.Matrix4().identity()
  const p = objects.find((o) => o.id === parentId)
  return p ? worldMatrixOf(objects, p) : new THREE.Matrix4().identity()
}

export function matrixToTransform(m: THREE.Matrix4): Pick<SceneObject, "pos" | "rot" | "scale"> {
  const pos = new THREE.Vector3()
  const quat = new THREE.Quaternion()
  const scale = new THREE.Vector3()
  m.decompose(pos, quat, scale)
  const euler = new THREE.Euler().setFromQuaternion(quat, "ZYX")
  return {
    pos: { x: pos.x / 10, y: pos.y / 10, z: pos.z / 10 },
    rot: {
      x: THREE.MathUtils.radToDeg(euler.x),
      y: THREE.MathUtils.radToDeg(euler.y),
      z: THREE.MathUtils.radToDeg(euler.z),
    },
    scale: { sx: scale.x, sy: scale.y, sz: scale.z },
  }
}

export function applyLocalMatrix(o: SceneObject, local: THREE.Matrix4): SceneObject {
  const t = matrixToTransform(local)
  return { ...o, pos: t.pos, rot: t.rot, scale: t.scale }
}

export function applyWorldMatrixToObject(
  objects: SceneObject[],
  o: SceneObject,
  world: THREE.Matrix4
): SceneObject {
  const local = parentWorldMatrix(objects, o.parentId ?? null)
    .invert()
    .multiply(world)
  return applyLocalMatrix(o, local)
}

export function reparentKeepingWorld(
  objects: SceneObject[],
  o: SceneObject,
  newParentId: string | null,
  world: THREE.Matrix4
): SceneObject {
  const inv = parentWorldMatrix(objects, newParentId).clone().invert()
  const local = new THREE.Matrix4().multiplyMatrices(inv, world)
  return applyLocalMatrix({ ...o, parentId: newParentId }, local)
}

export function assemblyPlaceholderGeometry(): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(0.01, 0.01, 0.01)
  g.computeBoundingBox()
  return g
}

export function createAssemblySceneObject(opts: {
  id: string
  name: string
  parentId: string | null
  color: string
  pos: { x: number; y: number; z: number }
}): SceneObject {
  return {
    id: opts.id,
    name: opts.name,
    color: opts.color,
    opacity: 1,
    isHole: false,
    isAssembly: true,
    type: "group",
    parentId: opts.parentId,
    partCount: 0,
    visible: true,
    geometry: assemblyPlaceholderGeometry(),
    baseDim: { x: 0.01, y: 0.01, z: 0.01 },
    scale: { sx: 1, sy: 1, sz: 1 },
    pos: opts.pos,
    rot: { x: 0, y: 0, z: 0 },
  }
}

export function selectionBBoxCenterInParent(
  objects: SceneObject[],
  ids: string[],
  parentId: string | null
): THREE.Vector3 {
  const invParent = parentWorldMatrix(objects, parentId).clone().invert()
  const box = new THREE.Box3()
  let any = false
  const expandedIds: string[] = []
  for (const id of ids) {
    const o = objects.find((item) => item.id === id)
    if (!o) continue
    if (o.isAssembly) expandedIds.push(...descendantMeshIds(objects, o.id))
    else expandedIds.push(o.id)
  }
  for (const id of expandedIds) {
    const o = objects.find((item) => item.id === id)
    if (!o || o.isAssembly) continue
    const bb = ensureBoundingBox(o.geometry)
    if (!bb) continue
    const w = worldMatrixOf(objects, o)
    const b = bb.clone().applyMatrix4(w)
    box.union(b)
    any = true
  }
  if (!any) return new THREE.Vector3()
  const c = new THREE.Vector3()
  box.getCenter(c)
  c.applyMatrix4(invParent)
  return c
}

export function measureAssemblyDimensions(
  objects: SceneObject[],
  groupId: string
): SceneObject["baseDim"] | null {
  const group = objects.find((o) => o.id === groupId && o.isAssembly)
  if (!group) return null

  const groupWorldInverse = worldMatrixOf(objects, group).invert()
  const solidBounds = new THREE.Box3()
  const allBounds = new THREE.Box3()
  const descendants = descendantsOf(objects, groupId)

  for (const child of descendants) {
    if (child.isAssembly) continue

    let ancestor: SceneObject | undefined = child
    let visible = true
    while (ancestor && ancestor.id !== groupId) {
      if (!ancestor.visible) {
        visible = false
        break
      }
      const parentId: string | null | undefined = ancestor.parentId
      ancestor = parentId
        ? objects.find((o) => o.id === parentId)
        : undefined
    }
    if (!visible || !ancestor) continue

    const childBox = ensureBoundingBox(child.geometry)
    if (!childBox) continue
    const childToGroup = groupWorldInverse
      .clone()
      .multiply(worldMatrixOf(objects, child))
    const transformedBox = childBox.clone().applyMatrix4(childToGroup)
    allBounds.union(transformedBox)
    if (!isHoleWithinAssembly(objects, child, groupId)) {
      solidBounds.union(transformedBox)
    }
  }
  const bounds = !solidBounds.isEmpty() ? solidBounds : allBounds
  if (bounds.isEmpty()) return null

  const size = bounds.getSize(new THREE.Vector3())
  return {
    x: Math.max(0.01, size.x / 10),
    y: Math.max(0.01, size.y / 10),
    z: Math.max(0.01, size.z / 10),
  }
}

export function groupSelectionAtCenter(
  objects: SceneObject[],
  childIds: string[],
  parentId: string | null,
  groupId: string,
  groupName: string,
  centerMm: THREE.Vector3
): SceneObject[] {
  const color = GROUP_COLOR_TRANSPARENT
  const pos = {
    x: Number((centerMm.x / 10).toFixed(4)),
    y: Number((centerMm.y / 10).toFixed(4)),
    z: Number((centerMm.z / 10).toFixed(4)),
  }
  const childSet = new Set(childIds)
  const newGroup: SceneObject = createAssemblySceneObject({
    id: groupId,
    name: groupName,
    parentId,
    color,
    pos,
  })
  const firstChildIndex = objects.findIndex((o) => childSet.has(o.id))
  const insertionIndex =
    firstChildIndex < 0 ? objects.length : firstChildIndex
  const withGroup = [
    ...objects.slice(0, insertionIndex),
    newGroup,
    ...objects.slice(insertionIndex),
  ]
  const groupWorld = worldMatrixOf(withGroup, newGroup)
  const invGroup = groupWorld.clone().invert()

  const grouped = withGroup.map((o) => {
    if (o.id === groupId) return o
    if (!childSet.has(o.id)) return o
    const world = worldMatrixOf(objects, o)
    const local = new THREE.Matrix4().multiplyMatrices(invGroup, world)
    return applyLocalMatrix({ ...o, parentId: groupId }, local)
  })
  const group = grouped.find((o) => o.id === groupId)
  if (!group) return grouped
  const baseDim = measureAssemblyDimensions(grouped, groupId)
  if (!baseDim) return grouped
  return grouped.map((o) =>
    o.id === groupId
      ? { ...o, baseDim }
      : o
  )
}

export function ungroupAssembly(objects: SceneObject[], groupId: string): SceneObject[] {
  const group = objects.find((o) => o.id === groupId)
  if (!group?.isAssembly) return objects
  const groupWorld = worldMatrixOf(objects, group)
  const newParent = group.parentId ?? null
  const kids = new Set(childrenOf(objects, groupId).map((c) => c.id))
  const without = objects.filter((o) => o.id !== groupId)
  return without.map((o) => {
    if (!kids.has(o.id)) return o
    const world = new THREE.Matrix4().multiplyMatrices(groupWorld, objectLocalMatrix(o))
    return reparentKeepingWorld(without, o, newParent, world)
  })
}

export function selectTargetInFolder(
  objects: SceneObject[],
  objectId: string,
  folderId: string | null
): string {
  let cur = objects.find((o) => o.id === objectId)
  if (!cur) return objectId
  const guard = new Set<string>()
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id)
    if ((cur.parentId ?? null) === folderId) return cur.id
    if (!cur.parentId) break
    cur = objects.find((o) => o.id === cur!.parentId)
  }
  return objectId
}

export function isDescendantOfFolder(
  objects: SceneObject[],
  objectId: string,
  folderId: string
): boolean {
  let cur = objects.find((o) => o.id === objectId)
  const guard = new Set<string>()
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id)
    if (cur.id === folderId) return true
    if (!cur.parentId) return false
    cur = objects.find((o) => o.id === cur!.parentId)
  }
  return false
}

export function folderBreadcrumbs(
  objects: SceneObject[],
  folderId: string | null
): { id: string | null; name: string }[] {
  const crumbs: { id: string | null; name: string }[] = [{ id: null, name: "Objects" }]
  if (!folderId) return crumbs
  const chain: SceneObject[] = []
  let cur = objects.find((o) => o.id === folderId)
  const guard = new Set<string>()
  while (cur && !guard.has(cur.id)) {
    guard.add(cur.id)
    chain.unshift(cur)
    cur = cur.parentId ? objects.find((o) => o.id === cur!.parentId) : undefined
  }
  for (const g of chain) crumbs.push({ id: g.id, name: g.name })
  return crumbs
}

export function groupDepth(
  objects: SceneObject[],
  folderId: string | null
): number {
  let depth = 0
  let curId = folderId
  const guard = new Set<string>()
  while (curId && !guard.has(curId)) {
    guard.add(curId)
    depth += 1
    const node = objects.find((o) => o.id === curId)
    curId = node?.parentId ?? null
  }
  return depth
}

export function maxSubtreeDepth(
  objects: SceneObject[],
  rootId: string,
  guard = new Set<string>()
): number {
  if (guard.has(rootId)) return 0
  guard.add(rootId)
  const o = objects.find((item) => item.id === rootId)
  if (!o?.isAssembly) return 0
  let maxChild = 0
  for (const c of childrenOf(objects, rootId)) {
    maxChild = Math.max(maxChild, maxSubtreeDepth(objects, c.id, guard))
  }
  return 1 + maxChild
}

export function canCreateNestedGroup(
  objects: SceneObject[],
  folderId: string | null
): boolean {
  return groupDepth(objects, folderId) < MAX_ASSEMBLY_DEPTH
}

export function canPlaceAtParent(
  objects: SceneObject[],
  parentId: string | null,
  rootId: string
): boolean {
  return canFitAssemblyDepth(
    groupDepth(objects, parentId),
    maxSubtreeDepth(objects, rootId)
  )
}

export function canFitAssemblyDepth(
  parentDepth: number,
  subtreeDepth: number
): boolean {
  return parentDepth + subtreeDepth <= MAX_ASSEMBLY_DEPTH
}

export function canGroupSelection(
  objects: SceneObject[],
  selectedIds: string[],
  folderId: string | null
): boolean {
  if (!canCreateNestedGroup(objects, folderId)) return false
  const folderDepth = groupDepth(objects, folderId)
  const roots = selectionRoots(objects, selectedIds).filter(
    (r) => (r.parentId ?? null) === folderId && !r.isGhostContext
  )
  if (roots.length < 2) return false
  return roots.every(
    (r) => canFitAssemblyDepth(folderDepth + 1, maxSubtreeDepth(objects, r.id))
  )
}

export function duplicateSelectionTree(
  objects: SceneObject[],
  selectedIds: string[],
  targetParentId: string | null,
  makeId: (prefix: string) => string,
  offsetCm = { x: 0, y: 0 },
  existingObjects?: SceneObject[]
): {
  clones: SceneObject[]
  rootCloneIds: string[]
  sourceIdByCloneId: Map<string, string>
} {
  const roots = selectionRoots(objects, selectedIds).filter(
    (r) => !r.isGhostContext
  )
  const clones: SceneObject[] = []
  const rootCloneIds: string[] = []
  const sourceIdByCloneId = new Map<string, string>()
  const namePool: SceneObject[] = [...(existingObjects ?? objects)]
  let seq = 0

  const cloneNode = (
    src: SceneObject,
    nextParentId: string | null,
    isRoot: boolean
  ) => {
    const nextId = makeId(`dup_${seq++}`)
    if (isRoot) rootCloneIds.push(nextId)
    sourceIdByCloneId.set(nextId, src.id)
    const nextName = isRoot
      ? src.isAssembly
        ? nextGroupName(namePool)
        : nextCopyName(src.name, namePool)
      : src.name
    const baseClone = cloneSceneObject(src, false)
    const cloned: SceneObject = {
      ...baseClone,
      id: nextId,
      name: nextName,
      parentId: nextParentId,
      isGhostContext: false,
      clipSection: undefined,
      pos: isRoot
        ? {
            ...baseClone.pos,
            x: Number((src.pos.x + offsetCm.x).toFixed(2)),
            y: Number((src.pos.y + offsetCm.y).toFixed(2)),
          }
        : baseClone.pos,
    }
    clones.push(cloned)
    namePool.push(cloned)
    if (src.isAssembly) {
      for (const child of childrenOf(objects, src.id)) {
        cloneNode(child, nextId, false)
      }
    }
  }

  for (const r of roots) {
    cloneNode(r, targetParentId, true)
  }
  return { clones, rootCloneIds, sourceIdByCloneId }
}

export function objectsWithFolderGhost(
  objects: SceneObject[],
  folderId: string | null
): SceneObject[] {
  if (folderId === null) {
    return objects.map((o) => ({ ...o, isGhostContext: false }))
  }
  return objects.map((o) => ({
    ...o,
    isGhostContext: !isDescendantOfFolder(objects, o.id, folderId) && o.id !== folderId,
  }))
}

export function computeViewportGhostIds(
  objects: SceneObject[],
  currentFolderId: string | null,
  editingVectorId?: string | null
): Set<string> {
  const ghostIds = new Set<string>()
  for (const o of objects) {
    if (o.isGhostContext) ghostIds.add(o.id)
  }
  if (editingVectorId) {
    for (const o of objects) {
      if (o.id !== editingVectorId) ghostIds.add(o.id)
    }
    return ghostIds
  }
  if (currentFolderId !== null) {
    for (const o of objects) {
      if (o.id !== currentFolderId && !isDescendantOfFolder(objects, o.id, currentFolderId)) {
        ghostIds.add(o.id)
      }
    }
  }
  return ghostIds
}

export function computeToolFocusDimmedIds(
  objects: SceneObject[],
  selectedIds: string[],
  toolMode: ToolMode,
  ghostIds?: ReadonlySet<string>
): Set<string> {
  const dimmed = new Set<string>()
  if ((toolMode !== "cut" && toolMode !== "bevel") || selectedIds.length !== 1) {
    return dimmed
  }
  const sel = objects.find((o) => o.id === selectedIds[0])
  if (!sel || sel.isAssembly || sel.isGhostContext || ghostIds?.has(sel.id)) {
    return dimmed
  }
  for (const o of objects) {
    if (o.id !== sel.id) dimmed.add(o.id)
  }
  return dimmed
}

export function resolveEnterGroupForSingleMesh(
  objects: SceneObject[],
  groupId: string
): { folderId: string; selectedId: string | null } | null {
  const root = objects.find((o) => o.id === groupId)
  if (!root?.isAssembly) return null

  const visited = new Set<string>()
  const walk = (folderId: string): { folderId: string; selectedId: string } | null => {
    if (visited.has(folderId)) return null
    visited.add(folderId)
    const direct = childrenOf(objects, folderId)
    const bestLeaf =
      direct.find((c) => !c.isAssembly && c.visible && !c.isHole) ??
      direct.find((c) => !c.isAssembly && c.visible) ??
      direct.find((c) => !c.isAssembly)
    if (bestLeaf) {
      return { folderId, selectedId: bestLeaf.id }
    }
    const childAssemblies = direct.filter((c) => c.isAssembly)
    const orderedAssemblies = [
      ...childAssemblies.filter((c) => c.visible),
      ...childAssemblies.filter((c) => !c.visible),
    ]
    for (const childAsm of orderedAssemblies) {
      const resolved = walk(childAsm.id)
      if (resolved) return resolved
    }
    return null
  }

  const found = walk(groupId)
  if (found) return found
  const direct = childrenOf(objects, groupId)
  return { folderId: groupId, selectedId: direct[0]?.id ?? null }
}

export function resolveOutsideGroupClickTarget(
  objects: SceneObject[],
  currentFolderId: string,
  clickedObjectId: string
): { folderId: string | null; selectedId: string | null } {
  const ancestors = new Set<string | null>()
  let curId: string | null = currentFolderId
  const upGuard = new Set<string>()
  while (curId && !upGuard.has(curId)) {
    upGuard.add(curId)
    ancestors.add(curId)
    const node = objects.find((o) => o.id === curId)
    curId = node?.parentId ?? null
  }
  ancestors.add(null)

  const clicked = objects.find((o) => o.id === clickedObjectId)
  if (!clicked) {
    return { folderId: null, selectedId: null }
  }

  let candidateFolderId: string | null = clicked.parentId ?? null
  const clickGuard = new Set<string>()
  while (candidateFolderId !== null && !ancestors.has(candidateFolderId)) {
    if (clickGuard.has(candidateFolderId)) {
      candidateFolderId = null
      break
    }
    clickGuard.add(candidateFolderId)
    const node = objects.find((o) => o.id === candidateFolderId)
    candidateFolderId = node?.parentId ?? null
  }

  const selectedId = selectTargetInFolder(objects, clickedObjectId, candidateFolderId)
  return { folderId: candidateFolderId, selectedId }
}

export function directChildrenInFolder(
  objects: SceneObject[],
  folderId: string | null
): SceneObject[] {
  return objects.filter(
    (o) => (o.parentId ?? null) === folderId && !o.isGhostContext
  )
}

function mirrorLeafObject(
  o: SceneObject,
  axis: "x" | "y" | "z",
  recenter: boolean,
  extraPatch: Partial<SceneObject> = {},
  precomputed?: Map<THREE.BufferGeometry, THREE.BufferGeometry>
): SceneObject {
  const doMirror = (geom: THREE.BufferGeometry, ax: "x" | "y" | "z", rec: boolean) =>
    precomputed?.get(geom) ?? preserveWatertight(geom, mirrorBufferGeometry(geom, ax, rec))
  ensureBoundingBox(o.geometry)
  const bb = o.geometry.boundingBox
  const heightMm = bb && !bb.isEmpty() ? bb.max.z - bb.min.z : 0
  const mirroredGeometry = doMirror(o.geometry, axis, recenter)
  const patch: Omit<Partial<SceneObject>, "geometry" | "partCount"> = {
    ...extraPatch,
  }
  if (o.inflateBaseGeometry) {
    patch.inflateBaseGeometry = doMirror(o.inflateBaseGeometry, axis, recenter)
  }
  if (o.deformBaseGeometry) {
    patch.deformBaseGeometry = doMirror(o.deformBaseGeometry, axis, recenter)
  }
  if (o.hollowBaseGeometry) {
    patch.hollowBaseGeometry = doMirror(o.hollowBaseGeometry, axis, recenter)
  }
  if (o.groupChildren?.length) {
    const origin = o.groupOriginWorld ?? { cx: 0, cy: 0, minZ: 0 }
    patch.groupChildren = o.groupChildren.map((child) => {
      const shifted = child.geometry.clone()
      shifted.translate(-origin.cx, -origin.cy, -origin.minZ)
      const mirroredChild = mirrorBufferGeometry(shifted, axis, false)
      shifted.dispose()
      mirroredChild.translate(
        origin.cx,
        origin.cy,
        origin.minZ + (axis === "z" && recenter ? heightMm : 0)
      )
      return { ...child, geometry: mirroredChild }
    })
  }
  return {
    ...o,
    ...patch,
    geometry: mirroredGeometry,
  }
}

function assemblyLocalCenterCm(
  objectsById: Map<string, SceneObject>,
  descendants: SceneObject[],
  assemblyId: string
): { x: number; y: number; z: number } | null {
  const box = new THREE.Box3()
  const corner = new THREE.Vector3()
  for (const d of descendants) {
    if (d.isAssembly) continue
    ensureBoundingBox(d.geometry)
    const bb = d.geometry.boundingBox
    if (!bb || bb.isEmpty()) continue
    const chain: SceneObject[] = [d]
    let pid = d.parentId ?? null
    const guard = new Set<string>()
    while (pid && pid !== assemblyId && !guard.has(pid)) {
      guard.add(pid)
      const p = objectsById.get(pid)
      if (!p) break
      chain.unshift(p)
      pid = p.parentId ?? null
    }
    const localMat = new THREE.Matrix4().identity()
    for (const node of chain) localMat.multiply(objectLocalMatrix(node))
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          corner
            .set(
              ix ? bb.max.x : bb.min.x,
              iy ? bb.max.y : bb.min.y,
              iz ? bb.max.z : bb.min.z
            )
            .applyMatrix4(localMat)
          box.expandByPoint(corner)
        }
      }
    }
  }
  if (box.isEmpty()) return null
  return {
    x: (box.min.x + box.max.x) / 20,
    y: (box.min.y + box.max.y) / 20,
    z: (box.min.z + box.max.z) / 20,
  }
}

function mirrorAssemblySubtree(
  objectsById: Map<string, SceneObject>,
  childrenByParent: Map<string, SceneObject[]>,
  parentId: string,
  axis: "x" | "y" | "z",
  centerCm: { x: number; y: number; z: number },
  precomputed?: Map<THREE.BufferGeometry, THREE.BufferGeometry>
): void {
  const fParent = new THREE.Matrix4().makeScale(
    axis === "x" ? -1 : 1,
    axis === "y" ? -1 : 1,
    axis === "z" ? -1 : 1
  )
  const fChild = new THREE.Matrix4().makeScale(-1, 1, 1)
  const children = childrenByParent.get(parentId) ?? []
  for (const child of children) {
    const nextPos = {
      ...child.pos,
      [axis]: 2 * centerCm[axis] - child.pos[axis],
    }
    const rotMat = new THREE.Matrix4().makeRotationFromEuler(
      new THREE.Euler(
        THREE.MathUtils.degToRad(child.rot.x),
        THREE.MathUtils.degToRad(child.rot.y),
        THREE.MathUtils.degToRad(child.rot.z),
        "ZYX"
      )
    )
    const nextRotMat = fParent.clone().multiply(rotMat).multiply(fChild)
    const nextEuler = new THREE.Euler().setFromRotationMatrix(nextRotMat, "ZYX")
    const nextRot = {
      x: THREE.MathUtils.radToDeg(nextEuler.x),
      y: THREE.MathUtils.radToDeg(nextEuler.y),
      z: THREE.MathUtils.radToDeg(nextEuler.z),
    }
    if (child.isAssembly) {
      objectsById.set(child.id, { ...child, pos: nextPos, rot: nextRot })
      mirrorAssemblySubtree(objectsById, childrenByParent, child.id, "x", {
        x: 0,
        y: 0,
        z: 0,
      }, precomputed)
    } else {
      objectsById.set(
        child.id,
        mirrorLeafObject(child, "x", false, { pos: nextPos, rot: nextRot }, precomputed)
      )
    }
  }
}

/**
 * Mirror each selected root object locally along its own `x`, `y`, or `z`
 * axis (flipping assemblies in-place around their local bounding-box center).
 */
export function mirrorSceneObjectsLocally(
  objects: SceneObject[],
  selectedIds: string[],
  axis: "x" | "y" | "z",
  precomputed?: Map<THREE.BufferGeometry, THREE.BufferGeometry>
): SceneObject[] {
  const roots = selectionRoots(objects, selectedIds)
  if (!roots.length) return objects

  const objectsById = new Map<string, SceneObject>()
  const childrenByParent = new Map<string, SceneObject[]>()
  for (const o of objects) {
    objectsById.set(o.id, o)
    const pid = o.parentId ?? null
    if (pid) {
      const list = childrenByParent.get(pid) ?? []
      list.push(o)
      childrenByParent.set(pid, list)
    }
  }

  for (const root of roots) {
    if (root.isAssembly) {
      const descendants = descendantsOf(objects, root.id)
      const center = assemblyLocalCenterCm(objectsById, descendants, root.id)
      if (center) {
        mirrorAssemblySubtree(objectsById, childrenByParent, root.id, axis, center, precomputed)
      }
    } else {
      objectsById.set(root.id, mirrorLeafObject(root, axis, true, {}, precomputed))
    }
  }

  return objects.map((o) => objectsById.get(o.id) ?? o)
}

export async function mirrorSceneObjectsAsync(
  objects: SceneObject[],
  selectedIds: string[],
  axis: "x" | "y" | "z",
  mirrorGeom: (
    geometry: THREE.BufferGeometry,
    axis: "x" | "y" | "z",
    recenter: boolean
  ) => Promise<THREE.BufferGeometry>
): Promise<SceneObject[]> {
  const roots = selectionRoots(objects, selectedIds)
  if (!roots.length) return objects
  const precomputed = new Map<THREE.BufferGeometry, THREE.BufferGeometry>()
  try {
    for (const root of roots) {
      if (root.isAssembly) {
        for (const d of descendantsOf(objects, root.id)) {
          if (d.isAssembly) continue
          precomputed.set(d.geometry, await mirrorGeom(d.geometry, "x", false))
          if (d.inflateBaseGeometry) precomputed.set(d.inflateBaseGeometry, await mirrorGeom(d.inflateBaseGeometry, "x", false))
          if (d.deformBaseGeometry) precomputed.set(d.deformBaseGeometry, await mirrorGeom(d.deformBaseGeometry, "x", false))
          if (d.hollowBaseGeometry) precomputed.set(d.hollowBaseGeometry, await mirrorGeom(d.hollowBaseGeometry, "x", false))
        }
      } else {
        precomputed.set(root.geometry, await mirrorGeom(root.geometry, axis, true))
        if (root.inflateBaseGeometry) precomputed.set(root.inflateBaseGeometry, await mirrorGeom(root.inflateBaseGeometry, axis, true))
        if (root.deformBaseGeometry) precomputed.set(root.deformBaseGeometry, await mirrorGeom(root.deformBaseGeometry, axis, true))
        if (root.hollowBaseGeometry) precomputed.set(root.hollowBaseGeometry, await mirrorGeom(root.hollowBaseGeometry, axis, true))
      }
    }
    return mirrorSceneObjectsLocally(objects, selectedIds, axis, precomputed)
  } catch (err) {
    for (const g of precomputed.values()) g.dispose()
    throw err
  }
}

export async function symmetrizeSceneObjectsAsync(
  objects: SceneObject[],
  selectedIds: string[],
  axis: "x" | "y" | "z",
  symmetrizeGeom: (
    geometry: THREE.BufferGeometry,
    axis: "x" | "y" | "z"
  ) => Promise<THREE.BufferGeometry>
): Promise<SceneObject[]> {
  const roots = selectionRoots(objects, selectedIds)
  if (!roots.length) return objects
  const targetIds = new Set<string>()
  for (const root of roots) {
    if (root.isAssembly) {
      for (const d of descendantsOf(objects, root.id)) {
        if (!d.isAssembly) targetIds.add(d.id)
      }
    } else {
      targetIds.add(root.id)
    }
  }
  const results = new Map<string, THREE.BufferGeometry>()
  try {
    for (const o of objects) {
      if (!targetIds.has(o.id)) continue
      results.set(o.id, await symmetrizeGeom(o.geometry, axis))
    }
    return objects.map((o) => {
      const geom = results.get(o.id)
      return geom ? { ...o, geometry: geom } : o
    })
  } catch (err) {
    for (const g of results.values()) g.dispose()
    throw err
  }
}

/**
 * Symmetrize each selected root object locally along its own `x`, `y`, or `z`
 * axis by cutting at the center and mirroring the positive half.
 */
export function symmetrizeSceneObjectsLocally(
  objects: SceneObject[],
  selectedIds: string[],
  axis: "x" | "y" | "z"
): SceneObject[] {
  const roots = selectionRoots(objects, selectedIds)
  if (!roots.length) return objects

  const targetIds = new Set<string>()
  for (const root of roots) {
    if (root.isAssembly) {
      for (const d of descendantsOf(objects, root.id)) {
        if (!d.isAssembly) targetIds.add(d.id)
      }
    } else {
      targetIds.add(root.id)
    }
  }

  return objects.map((o) => {
    if (!targetIds.has(o.id)) return o
    return {
      ...o,
      geometry: symmetrizeBufferGeometry(o.geometry, axis),
    }
  })
}

