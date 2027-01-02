import * as React from "react"
import * as THREE from "three"
import {
  EditingGroupState,
  EditorSnapshot,
  SceneControllerHandle,
  SceneObject,
} from "../types/editor"
import { uid } from "../utils/format"
import { makeSnapshot } from "../utils/appHelpers"
import { cloneSceneObject } from "../utils/geometryLifecycle"
import { isGroupColorTransparent } from "../constants/editorConfig"
import { connectedComponentCount } from "../three/geometryOps"
import {
  createGroupCsgExportTask,
  createGroupCsgTask,
  packGeometry,
} from "../three/groupCsgWorker"
import type { TranslationKey } from "../i18n/translations"

export function useGroupIsolation(params: {
  objects: SceneObject[]
  objectsRef: React.MutableRefObject<SceneObject[]>
  selectedIds: string[]
  selectedIdsRef: React.MutableRefObject<string[]>
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  editingGroupState: EditingGroupState | null
  editingGroupStateRef: React.MutableRefObject<EditingGroupState | null>
  setEditingGroupState: React.Dispatch<
    React.SetStateAction<EditingGroupState | null>
  >
  currentFolderIdRef: React.MutableRefObject<string | null>
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  setObjects: React.Dispatch<React.SetStateAction<SceneObject[]>>
  setSceneStructureRevision: React.Dispatch<React.SetStateAction<number>>
  commitObjects: (
    updater: (prev: SceneObject[]) => SceneObject[],
    recordHistory?: boolean
  ) => void
  pushPast: (snap: EditorSnapshot) => void
  activeCsgTaskRef: React.MutableRefObject<
    | ReturnType<typeof createGroupCsgTask>
    | ReturnType<typeof createGroupCsgExportTask>
    | null
  >
  runCsgTask: (
    payload: Parameters<typeof createGroupCsgTask>[0]
  ) => Promise<{ geometry: THREE.BufferGeometry; partCount: number }>
  setLoadingText: React.Dispatch<React.SetStateAction<string>>
  onError?: (message: string) => void
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
}) {
  const {
    objects,
    objectsRef,
    selectedIds,
    selectedIdsRef,
    setSelectedIds,
    editingGroupState,
    editingGroupStateRef,
    setEditingGroupState,
    currentFolderIdRef,
    sceneRef,
    setObjects,
    setSceneStructureRevision,
    commitObjects,
    pushPast,
    activeCsgTaskRef,
    runCsgTask,
    setLoadingText,
    t,
  } = params

  const enterGroupIsolation = React.useCallback(
    (groupId: string, initialChildIndex?: number) => {
      if (editingGroupState) return
      const grp = objects.find((o) => o.id === groupId)
      const mesh = sceneRef.current?.meshMap.get(groupId)
      if (!grp?.groupChildren?.length || !mesh) return

      mesh.updateMatrixWorld(true)
      const { cx, cy, minZ } = grp.groupOriginWorld || { cx: 0, cy: 0, minZ: 0 }
      const toGroupLocal = new THREE.Matrix4().makeTranslation(-cx, -cy, -minZ)
      const fullDelta = mesh.matrixWorld.clone().multiply(toGroupLocal)

      const editableChildren: SceneObject[] = grp.groupChildren.map((c, idx) => {
        const g = c.geometry.clone()
        g.applyMatrix4(fullDelta)
        g.computeBoundingBox()
        const bb = g.boundingBox!
        const pcx = (bb.min.x + bb.max.x) / 2
        const pcy = (bb.min.y + bb.max.y) / 2
        const pminZ = bb.min.z
        g.translate(-pcx, -pcy, -pminZ)
        g.computeBoundingBox()
        const b2 = g.boundingBox!
        return {
          id: uid(`gchild_${idx}`),
          name: c.name,
          color: c.color,
          opacity: c.opacity ?? 1,
          isHole: Boolean(c.isHole),
          partCount: connectedComponentCount(g),
          visible: c.visible !== false,
          isGroupMember: true,
          geometry: g,
          baseDim: {
            x: Math.max(0.01, (b2.max.x - b2.min.x) / 10),
            y: Math.max(0.01, (b2.max.y - b2.min.y) / 10),
            z: Math.max(0.01, (b2.max.z - b2.min.z) / 10),
          },
          scale: { sx: 1, sy: 1, sz: 1 },
          pos: {
            x: Number((pcx / 10).toFixed(2)),
            y: Number((pcy / 10).toFixed(2)),
            z: Number((pminZ / 10).toFixed(2)),
          },
          rot: { x: 0, y: 0, z: 0 },
        }
      })

      const others = objects.filter((o) => o.id !== groupId)
      pushPast(makeSnapshot(objects, editingGroupState, selectedIds))
      setEditingGroupState({
        groupId: grp.id,
        groupName: grp.name,
        groupIndex: objects.findIndex((o) => o.id === grp.id),
        isHole: Boolean(grp.isHole),
        originalGroup: cloneSceneObject(grp),
        children: editableChildren,
        otherObjects: others,
      })

      setObjects([
        ...editableChildren,
        ...others.map((o) => ({ ...o, isGhostContext: true })),
      ])
      setSceneStructureRevision((revision) => revision + 1)
      const targetChild =
        editableChildren[initialChildIndex ?? 0] || editableChildren[0]
      setSelectedIds(targetChild ? [targetChild.id] : [])
    },
    [editingGroupState, objects, selectedIds, pushPast]
  )

  const cancelGroupIsolation = React.useCallback(() => {
    const state = editingGroupStateRef.current
    if (!state) return
    activeCsgTaskRef.current?.cancel()
    const restored = [...state.otherObjects]
    restored.splice(
      Math.max(0, Math.min(state.groupIndex, restored.length)),
      0,
      state.originalGroup
    )
    pushPast(
      makeSnapshot(
        objectsRef.current,
        state,
        selectedIdsRef.current,
        currentFolderIdRef.current
      )
    )
    editingGroupStateRef.current = null
    setEditingGroupState(null)
    commitObjects(() => restored, false)
    setSelectedIds([state.originalGroup.id])
    setLoadingText("")
  }, [commitObjects, pushPast])

  const exitGroupIsolation = React.useCallback(
    async (nextSelectedIdsAfterExit?: string[]) => {
      if (!editingGroupState || !sceneRef.current) return
      const { groupId, groupName, groupIndex, otherObjects } = editingGroupState
      const currentMembers = objects.filter((o) => o.isGroupMember)
      const activeMembers = currentMembers.filter((o) => o.visible)
      const solids = activeMembers.filter((t) => !t.isHole)

      const getBakedWorldGeom = (o: SceneObject) => {
        const mesh = sceneRef.current?.meshMap.get(o.id)
        if (mesh) {
          mesh.updateMatrixWorld(true)
          const g = o.geometry.clone()
          g.applyMatrix4(mesh.matrixWorld)
          return g
        }
        const g = o.geometry.clone()
        g.scale(o.scale.sx, o.scale.sy, o.scale.sz)
        g.applyQuaternion(
          new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              THREE.MathUtils.degToRad(o.rot.x),
              THREE.MathUtils.degToRad(o.rot.y),
              THREE.MathUtils.degToRad(o.rot.z),
              "ZYX"
            )
          )
        )
        g.translate(o.pos.x * 10, o.pos.y * 10, o.pos.z * 10)
        return g
      }

      const allBakedChildren = currentMembers.map((m) => ({
        name: m.name,
        color: m.color,
        opacity: m.opacity ?? 1,
        isHole: Boolean(m.isHole),
        visible: m.visible,
        geometry: getBakedWorldGeom(m),
      }))

      if (!solids.length) {
        pushPast(
          makeSnapshot(
            objectsRef.current,
            editingGroupStateRef.current,
            selectedIdsRef.current
          )
        )
        editingGroupStateRef.current = null
        setEditingGroupState(null)
        commitObjects(() => otherObjects, false)
        setSelectedIds(
          nextSelectedIdsAfterExit ||
            (otherObjects[0] ? [otherObjects[0].id] : [])
        )
        return
      }

      setLoadingText("Updating group...")
      await new Promise((r) => setTimeout(r, 20))
      try {
        const bakedSolids = allBakedChildren.filter((c) => c.visible && !c.isHole)
        const bakedHoles = allBakedChildren.filter((c) => c.visible && c.isHole)
        const { geometry: resultGeom, partCount } = await runCsgTask({
          type: "update",
          solids: bakedSolids.map((child) => ({
            geometry: packGeometry(child.geometry),
            color: child.color,
          })),
          holes: bakedHoles.map((child) => ({
            geometry: packGeometry(child.geometry),
          })),
        })
        if (!isGroupColorTransparent(bakedSolids[0].color)) {
          resultGeom.deleteAttribute("color")
        }
        resultGeom.computeBoundingBox()
        const bb = resultGeom.boundingBox!
        if (!isFinite(bb.min.x)) throw new Error("Empty boolean result")

        const cx = (bb.min.x + bb.max.x) / 2
        const cy = (bb.min.y + bb.max.y) / 2
        const minZ = bb.min.z
        resultGeom.translate(-cx, -cy, -minZ)
        if (!isGroupColorTransparent(bakedSolids[0].color)) {
          resultGeom.deleteAttribute("color")
        }
        resultGeom.computeBoundingBox()
        const b2 = resultGeom.boundingBox!

        const updatedGroup: SceneObject = {
          id: groupId,
          name: groupName,
          color: bakedSolids[0].color,
          opacity: bakedSolids[0].opacity ?? 1,
          isHole: editingGroupState.isHole,
          partCount,
          groupChildren: allBakedChildren,
          groupOriginWorld: { cx, cy, minZ },
          visible: true,
          geometry: resultGeom,
          baseDim: {
            x: Math.max(0.01, (b2.max.x - b2.min.x) / 10),
            y: Math.max(0.01, (b2.max.y - b2.min.y) / 10),
            z: Math.max(0.01, (b2.max.z - b2.min.z) / 10),
          },
          scale: { sx: 1, sy: 1, sz: 1 },
          pos: {
            x: Number((cx / 10).toFixed(2)),
            y: Number((cy / 10).toFixed(2)),
            z: Number((minZ / 10).toFixed(2)),
          },
          rot: { x: 0, y: 0, z: 0 },
        }

        pushPast(
          makeSnapshot(
            objectsRef.current,
            editingGroupStateRef.current,
            selectedIdsRef.current
          )
        )
        editingGroupStateRef.current = null
        setEditingGroupState(null)
        commitObjects(() => {
          const next = [...otherObjects]
          next.splice(
            Math.max(0, Math.min(groupIndex, next.length)),
            0,
            updatedGroup
          )
          return next
        }, false)
        setSelectedIds(nextSelectedIdsAfterExit || [groupId])
      } catch (err) {
        if (!(err instanceof Error && err.name === "AbortError")) {
          console.error(err)
          params.onError?.(t("app.err.booleanFailed"))
        }
      } finally {
        setLoadingText("")
      }
    },
    [editingGroupState, objects, commitObjects, pushPast]
  )

  return {
    enterGroupIsolation,
    cancelGroupIsolation,
    exitGroupIsolation,
  }
}
