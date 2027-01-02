import * as React from "react"
import * as THREE from "three"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type { SceneObject } from "../types/editor"
import { packGeometry, type createGroupCsgTask } from "../three/groupCsgWorker"
import { mirrorSceneObjectsAsync, symmetrizeSceneObjectsAsync } from "../utils/objectGroups"
import { applyBakedMeshResult } from "./useMeshOps"

export interface UseMirrorAndSymmetrizeOptions {
  objectsRef: React.MutableRefObject<SceneObject[]>
  selectedIds: string[]
  confirmBakeModifiersIfNeeded: (targets: SceneObject[]) => Promise<boolean>
  runCsgTask: (request: Parameters<typeof createGroupCsgTask>[0]) => ReturnType<typeof createGroupCsgTask>["promise"]
  commitObjects: (updater: (prev: SceneObject[]) => SceneObject[], recordHistory?: boolean) => void
  setLoadingText: React.Dispatch<React.SetStateAction<string>>
  showErrorDialog: (message: string) => void
}

export function useMirrorAndSymmetrize({
  objectsRef,
  selectedIds,
  confirmBakeModifiersIfNeeded,
  runCsgTask,
  commitObjects,
  setLoadingText,
  showErrorDialog,
}: UseMirrorAndSymmetrizeOptions) {
  const handleMirrorAxis = async (
    axis: "x" | "y" | "z",
    space: "local" | "global" = "local"
  ) => {
    if (!selectedIds.length) return
    const snapshot = objectsRef.current
    const targetIds = [...selectedIds]
    const targets = snapshot.filter((o) => targetIds.includes(o.id))
    if (!(await confirmBakeModifiersIfNeeded(targets))) return
    setLoadingText("Mirroring...")
    await new Promise((r) => setTimeout(r, 20))
    try {
      if (space === "global") {
        const axisIdx = axis === "x" ? 0 : axis === "y" ? 1 : 2
        const nextObjects = snapshot.map((orig) => {
          if (!targetIds.includes(orig.id) || orig.isAssembly || !orig.geometry?.attributes.position?.count) return orig
          const g = orig.geometry.clone()
          const rotQuat = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              THREE.MathUtils.degToRad(orig.rot.x),
              THREE.MathUtils.degToRad(orig.rot.y),
              THREE.MathUtils.degToRad(orig.rot.z),
              "ZYX"
            )
          )
          const mat = new THREE.Matrix4().compose(
            new THREE.Vector3(
              axis === "x" ? orig.pos.x * 10 : 0,
              axis === "y" ? orig.pos.y * 10 : 0,
              axis === "z" ? orig.pos.z * 10 : 0
            ),
            rotQuat,
            new THREE.Vector3(orig.scale.sx, orig.scale.sy, orig.scale.sz)
          )
          g.applyMatrix4(mat)
          const gNonIdx = g.index ? g.toNonIndexed() : g.clone()
          g.dispose()
          if (!gNonIdx.getAttribute("normal")) gNonIdx.computeVertexNormals()
          const posAttr = gNonIdx.getAttribute("position") as THREE.BufferAttribute
          const normAttr = gNonIdx.getAttribute("normal") as THREE.BufferAttribute
          for (let i = 0; i < posAttr.count; i++) {
            posAttr.setComponent(i, axisIdx, -posAttr.getComponent(i, axisIdx))
            normAttr.setComponent(i, axisIdx, -normAttr.getComponent(i, axisIdx))
          }
          for (let i = 0; i + 2 < posAttr.count; i += 3) {
            const x1 = posAttr.getX(i + 1), y1 = posAttr.getY(i + 1), z1 = posAttr.getZ(i + 1)
            const x2 = posAttr.getX(i + 2), y2 = posAttr.getY(i + 2), z2 = posAttr.getZ(i + 2)
            posAttr.setXYZ(i + 1, x2, y2, z2)
            posAttr.setXYZ(i + 2, x1, y1, z1)
            const nx1 = normAttr.getX(i + 1), ny1 = normAttr.getY(i + 1), nz1 = normAttr.getZ(i + 1)
            const nx2 = normAttr.getX(i + 2), ny2 = normAttr.getY(i + 2), nz2 = normAttr.getZ(i + 2)
            normAttr.setXYZ(i + 1, nx2, ny2, nz2)
            normAttr.setXYZ(i + 2, nx1, ny1, nz1)
          }
          posAttr.needsUpdate = true
          normAttr.needsUpdate = true
          gNonIdx.computeBoundingBox()
          const bb = gNonIdx.boundingBox
          const center = new THREE.Vector3()
          const size = new THREE.Vector3()
          if (bb && !bb.isEmpty()) {
            bb.getCenter(center)
            bb.getSize(size)
            // Recenter geometry on the flipped axis so pos[axis] reflects cleanly
            gNonIdx.translate(
              axis === "x" ? -center.x : 0,
              axis === "y" ? -center.y : 0,
              axis === "z" ? -center.z : 0
            )
          }
          return {
            ...applyBakedMeshResult(orig, gNonIdx, orig.partCount ?? 1),
            pos: { ...orig.pos, [axis]: center[axis] / 10 },
            rot: { x: 0, y: 0, z: 0 },
            scale: { sx: 1, sy: 1, sz: 1 },
          }
        })
        commitObjects(() => nextObjects)
        return
      }
      const mirrored = await mirrorSceneObjectsAsync(
        snapshot,
        targetIds,
        axis,
        async (geometry, ax, recenter) => {
          const res = await runCsgTask({
            type: "mirror",
            geometry: packGeometry(geometry),
            axis: ax,
            recenter,
          })
          return res.geometry
        }
      )
      commitObjects(() => mirrored)
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        showErrorDialog(err instanceof Error ? err.message : "Mirror failed.")
      }
    } finally {
      setLoadingText("")
    }
  }

  const handleSymmetrizeAxis = async (
    axis: "x" | "y" | "z",
    space: "local" | "global" = "local"
  ) => {
    if (!selectedIds.length) return
    const snapshot = objectsRef.current
    const targetIds = [...selectedIds]
    const targets = snapshot.filter((o) => targetIds.includes(o.id))
    if (!(await confirmBakeModifiersIfNeeded(targets))) return
    setLoadingText("Symmetrizing...")
    await new Promise((r) => setTimeout(r, 20))
    try {
      if (space === "global") {
        let changed = false
        const nextObjects: SceneObject[] = []
        for (const orig of snapshot) {
          if (!targetIds.includes(orig.id) || orig.isAssembly || !orig.geometry?.attributes.position?.count) {
            nextObjects.push(orig)
            continue
          }
          const a = orig.geometry.clone()
          const rotQuat = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              THREE.MathUtils.degToRad(orig.rot.x),
              THREE.MathUtils.degToRad(orig.rot.y),
              THREE.MathUtils.degToRad(orig.rot.z),
              "ZYX"
            )
          )
          const mat = new THREE.Matrix4().compose(
            new THREE.Vector3(
              axis === "x" ? orig.pos.x * 10 : 0,
              axis === "y" ? orig.pos.y * 10 : 0,
              axis === "z" ? orig.pos.z * 10 : 0
            ),
            rotQuat,
            new THREE.Vector3(orig.scale.sx, orig.scale.sy, orig.scale.sz)
          )
          a.applyMatrix4(mat)
          const aNonIdx = a.index ? a.toNonIndexed() : a.clone()
          a.dispose()
          if (!aNonIdx.getAttribute("normal")) aNonIdx.computeVertexNormals()

          let aHalf = aNonIdx
          aHalf.computeBoundingBox()
          const bb = aHalf.boundingBox
          if (bb && !bb.isEmpty() && bb.min[axis] < -1e-4 && bb.max[axis] > 1e-4) {
            const size = new THREE.Vector3()
            bb.getSize(size)
            const center = new THREE.Vector3()
            bb.getCenter(center)
            const margin = Math.max(size.x, size.y, size.z, 1) * 0.5 + 10
            const keepNegative = false
            const span = (keepNegative ? bb.max[axis] : -bb.min[axis]) + margin
            const boxW = axis === "x" ? span : size.x + margin * 2
            const boxH = axis === "y" ? span : size.y + margin * 2
            const boxD = axis === "z" ? span : size.z + margin * 2
            const cutBox = new THREE.BoxGeometry(boxW, boxH, boxD)
            cutBox.translate(
              axis === "x" ? (keepNegative ? span / 2 : -span / 2) : center.x,
              axis === "y" ? (keepNegative ? span / 2 : -span / 2) : center.y,
              axis === "z" ? (keepNegative ? span / 2 : -span / 2) : center.z
            )
            try {
              const cutRes = await runCsgTask({
                type: "update",
                solids: [{ geometry: packGeometry(aHalf), color: orig.color }],
                holes: [{ geometry: packGeometry(cutBox) }],
              })
              const nextHalf = cutRes.geometry.index
                ? cutRes.geometry.toNonIndexed()
                : cutRes.geometry
              if (cutRes.geometry.index) cutRes.geometry.dispose()
              if (!nextHalf.getAttribute("normal")) nextHalf.computeVertexNormals()
              aHalf.dispose()
              aHalf = nextHalf
            } finally {
              cutBox.dispose()
            }
          }

          const bNonIdx = aHalf.clone()
          const posAttr = bNonIdx.getAttribute("position") as THREE.BufferAttribute
          const normAttr = bNonIdx.getAttribute("normal") as THREE.BufferAttribute
          const axisIdx = axis === "x" ? 0 : axis === "y" ? 1 : 2
          for (let i = 0; i < posAttr.count; i++) {
            posAttr.setComponent(i, axisIdx, -posAttr.getComponent(i, axisIdx))
            normAttr.setComponent(i, axisIdx, -normAttr.getComponent(i, axisIdx))
          }
          // Reverse triangle winding so mirrored faces point outward
          for (let i = 0; i + 2 < posAttr.count; i += 3) {
            const x1 = posAttr.getX(i + 1), y1 = posAttr.getY(i + 1), z1 = posAttr.getZ(i + 1)
            const x2 = posAttr.getX(i + 2), y2 = posAttr.getY(i + 2), z2 = posAttr.getZ(i + 2)
            posAttr.setXYZ(i + 1, x2, y2, z2)
            posAttr.setXYZ(i + 2, x1, y1, z1)
            const nx1 = normAttr.getX(i + 1), ny1 = normAttr.getY(i + 1), nz1 = normAttr.getZ(i + 1)
            const nx2 = normAttr.getX(i + 2), ny2 = normAttr.getY(i + 2), nz2 = normAttr.getZ(i + 2)
            normAttr.setXYZ(i + 1, nx2, ny2, nz2)
            normAttr.setXYZ(i + 2, nx1, ny1, nz1)
          }
          posAttr.needsUpdate = true
          normAttr.needsUpdate = true

          let unified: THREE.BufferGeometry | null = null
          try {
            const res = await runCsgTask({
              type: "update",
              solids: [
                { geometry: packGeometry(aHalf), color: orig.color },
                { geometry: packGeometry(bNonIdx), color: orig.color },
              ],
              holes: [],
            })
            unified = res.geometry
          } catch {
            unified = mergeGeometries([aHalf, bNonIdx], false)
          }
          aHalf.dispose()
          bNonIdx.dispose()
          if (!unified) {
            nextObjects.push(orig)
            continue
          }
          unified.computeBoundingBox()
          const mergedSize = new THREE.Vector3()
          unified.boundingBox?.getSize(mergedSize)
          changed = true
          nextObjects.push({
            ...applyBakedMeshResult(orig, unified, orig.partCount ?? 1),
            pos: { ...orig.pos, [axis]: 0 },
            rot: { x: 0, y: 0, z: 0 },
            scale: { sx: 1, sy: 1, sz: 1 },
          })
        }
        if (changed) {
          commitObjects(() => nextObjects)
        }
        return
      }
      const nextObjects = await symmetrizeSceneObjectsAsync(
        snapshot,
        targetIds,
        axis,
        async (geometry, ax) => {
          const res = await runCsgTask({
            type: "symmetrize",
            geometry: packGeometry(geometry),
            axis: ax,
          })
          return res.geometry
        }
      )
      commitObjects(() => nextObjects)
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        showErrorDialog(err instanceof Error ? err.message : "Symmetrize failed.")
      }
    } finally {
      setLoadingText("")
    }
  }

  return { handleMirrorAxis, handleSymmetrizeAxis }
}
