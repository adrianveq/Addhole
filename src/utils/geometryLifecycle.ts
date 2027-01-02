import * as THREE from "three"
import type { EditingGroupState, EditorSnapshot, GroupChild, SceneObject } from "../types/editor"
import { connectedComponentCount } from "../three/geometryOps"

const refCounts = new Map<THREE.BufferGeometry, number>()

/** Mark a geometry as held by undo history or another owner. */
export function retainGeometry(geom: THREE.BufferGeometry): void {
  refCounts.set(geom, (refCounts.get(geom) ?? 0) + 1)
}

/** Drop one hold; dispose when nothing references the geometry. */
export function releaseGeometry(geom: THREE.BufferGeometry | undefined | null): void {
  if (!geom) return
  const count = refCounts.get(geom)
  if (count === undefined) {
    geom.dispose()
    return
  }
  if (count <= 1) {
    refCounts.delete(geom)
    geom.dispose()
  } else {
    refCounts.set(geom, count - 1)
  }
}

function cloneGeometryDeduped(
  geomMap: Map<THREE.BufferGeometry, THREE.BufferGeometry>,
  source: THREE.BufferGeometry,
  retain: boolean
): THREE.BufferGeometry {
  let cloned = geomMap.get(source)
  if (!cloned) {
    cloned = source.clone()
    geomMap.set(source, cloned)
    if (retain) retainGeometry(cloned)
  }
  return cloned
}

function cloneGroupChild(
  child: GroupChild,
  geomMap: Map<THREE.BufferGeometry, THREE.BufferGeometry>,
  retain: boolean
): GroupChild {
  return {
    ...child,
    geometry: cloneGeometryDeduped(geomMap, child.geometry, retain),
  }
}

/**
 * Deep-clone a scene object for undo snapshots or duplication.
 * When `retain` is true, cloned buffers are refcounted for history disposal.
 */
export function cloneSceneObject(o: SceneObject, retain = false): SceneObject {
  const geomMap = new Map<THREE.BufferGeometry, THREE.BufferGeometry>()
  const cloneGeom = (g: THREE.BufferGeometry) =>
    cloneGeometryDeduped(geomMap, g, retain)

  return {
    ...o,
    scale: { ...o.scale },
    pos: { ...o.pos },
    rot: { ...o.rot },
    baseDim: { ...o.baseDim },
    pipeDimensions: o.pipeDimensions ? { ...o.pipeDimensions } : undefined,
    torusDimensions: o.torusDimensions ? { ...o.torusDimensions } : undefined,
    transformHome: o.transformHome
      ? {
          scale: { ...o.transformHome.scale },
          pos: { ...o.transformHome.pos },
          rot: { ...o.transformHome.rot },
        }
      : undefined,
    geometry: cloneGeom(o.geometry),
    inflateMm: o.inflateMm,
    inflateBaseGeometry: o.inflateBaseGeometry
      ? cloneGeom(o.inflateBaseGeometry)
      : undefined,
    deform: o.deform ? { ...o.deform } : undefined,
    deformBaseGeometry: o.deformBaseGeometry
      ? cloneGeom(o.deformBaseGeometry)
      : undefined,
    hollowMm: o.hollowMm,
    hollowOpenTop: o.hollowOpenTop,
    hollowOpenBottom: o.hollowOpenBottom,
    hollowOpenTopMm: o.hollowOpenTopMm,
    hollowOpenBottomMm: o.hollowOpenBottomMm,
    hollowBaseGeometry: o.hollowBaseGeometry
      ? cloneGeom(o.hollowBaseGeometry)
      : undefined,
    bevelModifiers: o.bevelModifiers
      ? o.bevelModifiers.map((m) => ({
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
      : undefined,
    bevelBaseGeometry: o.bevelBaseGeometry
      ? cloneGeom(o.bevelBaseGeometry)
      : undefined,
    groupChildren: o.groupChildren?.map((c) => cloneGroupChild(c, geomMap, retain)),
    groupOriginWorld: o.groupOriginWorld
      ? { ...o.groupOriginWorld }
      : undefined,
    prismWalls: o.prismWalls,
    primitiveParams: o.primitiveParams ? { ...o.primitiveParams } : undefined,
    primitiveAppliedParams: o.primitiveAppliedParams
      ? { ...o.primitiveAppliedParams }
      : undefined,
    vectorData: o.vectorData
      ? {
          ...o.vectorData,
          points: o.vectorData.points.map((point) => ({ ...point })),
        }
      : undefined,
    textData: o.textData ? { ...o.textData } : undefined,
  }
}

/**
 * Shallow-clone a scene object while sharing immutable BufferGeometry instances
 * for an undo/redo snapshot. Each unique geometry in `retained` is retained once,
 * matching `disposeEditorSnapshot`'s per-snapshot deduplicated release.
 */
function snapshotSceneObject(
  o: SceneObject,
  retained: Set<THREE.BufferGeometry>
): SceneObject {
  const holdGeom = (g: THREE.BufferGeometry) => {
    if (!retained.has(g)) {
      retained.add(g)
      retainGeometry(g)
    }
    return g
  }

  return {
    ...o,
    scale: { ...o.scale },
    pos: { ...o.pos },
    rot: { ...o.rot },
    baseDim: { ...o.baseDim },
    pipeDimensions: o.pipeDimensions ? { ...o.pipeDimensions } : undefined,
    torusDimensions: o.torusDimensions ? { ...o.torusDimensions } : undefined,
    transformHome: o.transformHome
      ? {
          scale: { ...o.transformHome.scale },
          pos: { ...o.transformHome.pos },
          rot: { ...o.transformHome.rot },
        }
      : undefined,
    geometry: holdGeom(o.geometry),
    inflateMm: o.inflateMm,
    inflateBaseGeometry: o.inflateBaseGeometry
      ? holdGeom(o.inflateBaseGeometry)
      : undefined,
    deform: o.deform ? { ...o.deform } : undefined,
    deformBaseGeometry: o.deformBaseGeometry
      ? holdGeom(o.deformBaseGeometry)
      : undefined,
    hollowMm: o.hollowMm,
    hollowOpenTop: o.hollowOpenTop,
    hollowOpenBottom: o.hollowOpenBottom,
    hollowOpenTopMm: o.hollowOpenTopMm,
    hollowOpenBottomMm: o.hollowOpenBottomMm,
    hollowBaseGeometry: o.hollowBaseGeometry
      ? holdGeom(o.hollowBaseGeometry)
      : undefined,
    bevelModifiers: o.bevelModifiers
      ? o.bevelModifiers.map((m) => ({
          ...m,
          edges: m.edges.map((e) => ({ ...e })),
        }))
      : undefined,
    bevelBaseGeometry: o.bevelBaseGeometry
      ? holdGeom(o.bevelBaseGeometry)
      : undefined,
    groupChildren: o.groupChildren?.map((c) => ({
      ...c,
      geometry: holdGeom(c.geometry),
    })),
    groupOriginWorld: o.groupOriginWorld
      ? { ...o.groupOriginWorld }
      : undefined,
    prismWalls: o.prismWalls,
    primitiveParams: o.primitiveParams ? { ...o.primitiveParams } : undefined,
    primitiveAppliedParams: o.primitiveAppliedParams
      ? { ...o.primitiveAppliedParams }
      : undefined,
    vectorData: o.vectorData
      ? {
          ...o.vectorData,
          points: o.vectorData.points.map((point) => ({ ...point })),
        }
      : undefined,
    textData: o.textData ? { ...o.textData } : undefined,
  }
}

export function createEditorSnapshot(
  objects: SceneObject[],
  editingGroup: EditingGroupState | null,
  selectedIds: string[],
  currentFolderId: string | null = null
): EditorSnapshot {
  const retained = new Set<THREE.BufferGeometry>()
  return {
    objects: objects.map((o) => snapshotSceneObject(o, retained)),
    editingGroup: editingGroup
      ? {
          groupId: editingGroup.groupId,
          groupName: editingGroup.groupName,
          groupIndex: editingGroup.groupIndex,
          isHole: editingGroup.isHole,
          originalGroup: snapshotSceneObject(editingGroup.originalGroup, retained),
          children: editingGroup.children.map((o) =>
            snapshotSceneObject(o, retained)
          ),
          otherObjects: editingGroup.otherObjects.map((o) =>
            snapshotSceneObject(o, retained)
          ),
        }
      : null,
    currentFolderId,
    selectedIds: [...selectedIds],
  }
}

export function collectLiveGeometries(
  objects: SceneObject[],
  editingGroup: EditingGroupState | null
): Set<THREE.BufferGeometry> {
  const into = new Set<THREE.BufferGeometry>()
  for (const object of objects) {
    collectSceneObjectGeometries(object, into)
  }
  if (editingGroup) {
    collectSceneObjectGeometries(editingGroup.originalGroup, into)
    for (const child of editingGroup.children) {
      collectSceneObjectGeometries(child, into)
    }
    for (const other of editingGroup.otherObjects) {
      collectSceneObjectGeometries(other, into)
    }
  }
  return into
}

/**
 * Updates the active scene's reference-count holds so shared geometries stay alive
 * while in `objects` or `editingGroup`, and dispose cleanly once dropped from both
 * live state and undo/redo history.
 */
export function reconcileLiveGeometries(
  prevHeld: Set<THREE.BufferGeometry>,
  objects: SceneObject[],
  editingGroup: EditingGroupState | null
): Set<THREE.BufferGeometry> {
  const nextHeld = collectLiveGeometries(objects, editingGroup)
  for (const geom of nextHeld) {
    if (!prevHeld.has(geom)) {
      retainGeometry(geom)
    }
  }
  for (const geom of prevHeld) {
    if (!nextHeld.has(geom)) {
      releaseGeometry(geom)
    }
  }
  return nextHeld
}

export function collectSceneObjectGeometries(
  o: SceneObject,
  into: Set<THREE.BufferGeometry>
): void {
  const add = (g?: THREE.BufferGeometry) => {
    if (g) into.add(g)
  }
  add(o.geometry)
  add(o.inflateBaseGeometry)
  add(o.deformBaseGeometry)
  add(o.hollowBaseGeometry)
  add(o.bevelBaseGeometry)
  o.groupChildren?.forEach((c) => add(c.geometry))
}

export function releaseSceneObjectGeometries(
  o: SceneObject,
  seen = new Set<THREE.BufferGeometry>()
): void {
  const release = (g?: THREE.BufferGeometry) => {
    if (!g || seen.has(g)) return
    seen.add(g)
    releaseGeometry(g)
  }
  release(o.geometry)
  release(o.inflateBaseGeometry)
  release(o.deformBaseGeometry)
  release(o.hollowBaseGeometry)
  release(o.bevelBaseGeometry)
  o.groupChildren?.forEach((c) => release(c.geometry))
}

function releaseEditingGroupGeometries(
  state: EditingGroupState,
  seen: Set<THREE.BufferGeometry>
): void {
  releaseSceneObjectGeometries(state.originalGroup, seen)
  for (const child of state.children) releaseSceneObjectGeometries(child, seen)
  for (const other of state.otherObjects) releaseSceneObjectGeometries(other, seen)
}

/** Release all geometry buffers owned by an undo snapshot entry. */
export function disposeEditorSnapshot(snapshot: EditorSnapshot): void {
  const seen = new Set<THREE.BufferGeometry>()
  for (const object of snapshot.objects) {
    releaseSceneObjectGeometries(object, seen)
  }
  if (snapshot.editingGroup) {
    releaseEditingGroupGeometries(snapshot.editingGroup, seen)
  }
}

export function collectEditorSnapshotGeometries(
  snapshot: EditorSnapshot
): Set<THREE.BufferGeometry> {
  const into = new Set<THREE.BufferGeometry>()
  for (const object of snapshot.objects) {
    collectSceneObjectGeometries(object, into)
  }
  if (snapshot.editingGroup) {
    collectSceneObjectGeometries(snapshot.editingGroup.originalGroup, into)
    for (const child of snapshot.editingGroup.children) {
      collectSceneObjectGeometries(child, into)
    }
    for (const other of snapshot.editingGroup.otherObjects) {
      collectSceneObjectGeometries(other, into)
    }
  }
  return into
}

/** Release mesh geometry slots before replacing them on a live object. */
export function releaseSceneObjectGeometrySlots(o: SceneObject): void {
  releaseSceneObjectGeometries(o)
}

/** Replace live geometry and refresh cached disconnected-part count. */
export function assignSceneObjectGeometry(
  object: SceneObject,
  geometry: THREE.BufferGeometry,
  patch: Omit<Partial<SceneObject>, "geometry" | "partCount"> = {}
): SceneObject {
  return {
    ...object,
    ...patch,
    geometry,
    partCount: Math.max(1, connectedComponentCount(geometry)),
  }
}

export function evictPastOverCap(past: EditorSnapshot[], cap: number): void {
  while (past.length > cap) {
    const dropped = past.shift()
    if (dropped) disposeEditorSnapshot(dropped)
  }
}

export function disposeFutureStack(future: EditorSnapshot[]): void {
  for (const entry of future) disposeEditorSnapshot(entry)
}