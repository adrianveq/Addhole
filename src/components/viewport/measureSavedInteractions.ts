import * as THREE from "three"
import {
  SavedMeasurement,
  SceneControllerHandle,
  SceneObject,
} from "../../types/editor"
import { findScopedRootAssembly } from "../../three/measureTool"

export function startDragSavedMeasurementOffset(params: {
  id: string
  measurements: SavedMeasurement[]
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  camera: THREE.Camera | null | undefined
  controls: { enabled: boolean } | null | undefined
  onUpdateMeasurementOffset?: (
    id: string,
    offset: [number, number, number],
    axis: "x" | "y" | "z" | null,
    distanceCm: number
  ) => void
}) {
  const { id, measurements, sceneRef, camera, controls, onUpdateMeasurementOffset } =
    params
  const item = measurements.find((m) => m.id === id)
  const mc = sceneRef.current
  const dom = mc?.renderer?.domElement
  if (!item || !camera || !dom) return

  let a = new THREE.Vector3(...item.pointA)
  let b = new THREE.Vector3(...item.pointB)
  if (item.objectIdA && item.localPointA) {
    const meshA =
      mc?.objectMap?.get(item.objectIdA) || mc?.meshMap?.get(item.objectIdA)
    if (meshA) {
      meshA.updateMatrixWorld(true)
      a = new THREE.Vector3(...item.localPointA).applyMatrix4(meshA.matrixWorld)
    }
  }
  if (item.objectIdB && item.localPointB) {
    const meshB =
      mc?.objectMap?.get(item.objectIdB) || mc?.meshMap?.get(item.objectIdB)
    if (meshB) {
      meshB.updateMatrixWorld(true)
      b = new THREE.Vector3(...item.localPointB).applyMatrix4(meshB.matrixWorld)
    }
  }
  const dir = new THREE.Vector3().subVectors(b, a)
  if (dir.lengthSq() < 1e-8) return
  dir.normalize()
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
  const startOffset = new THREE.Vector3(...item.offset)
  const rect = dom.getBoundingClientRect()
  if (controls) controls.enabled = false

  const axisVec: Record<"x" | "y" | "z", THREE.Vector3> = {
    x: new THREE.Vector3(1, 0, 0),
    y: new THREE.Vector3(0, 1, 0),
    z: new THREE.Vector3(0, 0, 1),
  }
  const camDir = new THREE.Vector3()
  camera.getWorldDirection(camDir)
  const midNdc = mid.clone().project(camera)
  const midScreenX = (midNdc.x + 1) * 0.5 * rect.width
  const midScreenY = (-midNdc.y + 1) * 0.5 * rect.height
  const fixedAxis: "x" | "y" | "z" | null = item.axis ?? null

  const projectOntoAxis = (
    cx: number,
    cy: number,
    axisDir: THREE.Vector3
  ): number | null => {
    const planeNorm = new THREE.Vector3()
      .crossVectors(axisDir, camDir)
      .cross(axisDir)
      .normalize()
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
      planeNorm.lengthSq() > 1e-6 ? planeNorm : camDir,
      mid
    )
    const rc = new THREE.Raycaster()
    const ndc = new THREE.Vector2(
      ((cx - rect.left) / rect.width) * 2 - 1,
      -((cy - rect.top) / rect.height) * 2 + 1
    )
    rc.setFromCamera(ndc, camera)
    const hit = new THREE.Vector3()
    if (!rc.ray.intersectPlane(plane, hit)) return null
    return hit.sub(mid).dot(axisDir)
  }

  const pickBestPerpAxis = (cx: number, cy: number): THREE.Vector3 | null => {
    const vx = cx - rect.left - midScreenX
    const vy = cy - rect.top - midScreenY
    const vLen = Math.hypot(vx, vy)
    let best: THREE.Vector3 | null = null
    let bestAlign = -1
    for (const k of ["x", "y", "z"] as const) {
      if (fixedAxis && k === fixedAxis) continue
      const ax = axisVec[k]
      if (!fixedAxis && Math.abs(ax.dot(dir)) >= 0.92) continue
      const perp = fixedAxis
        ? ax.clone()
        : ax.clone().addScaledVector(dir, -ax.dot(dir))
      if (perp.lengthSq() < 1e-6) continue
      perp.normalize()
      if (vLen <= 1e-3) {
        best = perp
        break
      }
      const tipNdc = mid.clone().add(perp).project(camera)
      const sx = (tipNdc.x + 1) * 0.5 * rect.width - midScreenX
      const sy = (-tipNdc.y + 1) * 0.5 * rect.height - midScreenY
      const sLen = Math.hypot(sx, sy)
      const align =
        sLen > 1e-3 ? Math.abs((vx * sx + vy * sy) / (vLen * sLen)) : 0
      if (align > bestAlign) {
        bestAlign = align
        best = perp
      }
    }
    return best
  }

  const lockedAxisDir =
    fixedAxis && startOffset.lengthSq() > 1e-6
      ? startOffset.clone().normalize()
      : null

  const onMove = (ev: PointerEvent) => {
    const axisDir = lockedAxisDir ?? pickBestPerpAxis(ev.clientX, ev.clientY)
    if (!axisDir) return
    const distAlong = projectOntoAxis(ev.clientX, ev.clientY, axisDir)
    if (distAlong === null) return
    const offset = axisDir.clone().multiplyScalar(distAlong)
    onUpdateMeasurementOffset?.(
      id,
      [offset.x, offset.y, offset.z],
      fixedAxis,
      item.distanceCm
    )
  }
  const onUp = () => {
    if (controls) controls.enabled = true
    window.removeEventListener("pointermove", onMove, true)
    window.removeEventListener("pointerup", onUp, true)
    window.removeEventListener("pointercancel", onUp, true)
  }
  window.addEventListener("pointermove", onMove, true)
  window.addEventListener("pointerup", onUp, true)
  window.addEventListener("pointercancel", onUp, true)
}

export function applyMeasureScaleByFactor(params: {
  factor: number
  pointA: { objectId?: string | null; point: THREE.Vector3 } | null
  pointB: { objectId?: string | null; point: THREE.Vector3 } | null
  selectedIds: string[]
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  currentFolderId: string | null
  commitObjects: (
    updater: (prev: SceneObject[]) => SceneObject[],
    recordHistory?: boolean
  ) => void
}) {
  const {
    factor,
    pointA,
    pointB,
    selectedIds,
    sceneRef,
    currentFolderId,
    commitObjects,
  } = params

  if (pointA?.objectId && pointB?.objectId && pointA.objectId !== pointB.objectId) {
    const moveWorld = pointB.point
      .clone()
      .sub(pointA.point)
      .multiplyScalar(factor - 1)
    const idA = pointA.objectId
    const idB = pointB.objectId
    commitObjects((prev) => {
      const byId = new Map(prev.map((o) => [o.id, o]))
      const folderId =
        sceneRef.current?.currentFolderId ?? currentFolderId ?? null
      const rootA = findScopedRootAssembly(idA, folderId, byId)
      const rootB = findScopedRootAssembly(idB, folderId, byId)
      if (rootA && rootA === rootB) {
        return prev.map((obj) =>
          obj.id === rootA
            ? {
                ...obj,
                scale: {
                  sx: obj.scale.sx * factor,
                  sy: obj.scale.sy * factor,
                  sz: obj.scale.sz * factor,
                },
              }
            : obj
        )
      }
      const sel = new Set(selectedIds)
      const aSelected = sel.has(idA) || (rootA ? sel.has(rootA) : false)
      const bSelected = sel.has(idB) || (rootB ? sel.has(rootB) : false)
      const moveA = aSelected && !bSelected
      const targetId = moveA ? (rootA ?? idA) : (rootB ?? idB)
      const signedMove = moveA ? moveWorld.clone().negate() : moveWorld
      return prev.map((obj) => {
        if (obj.id !== targetId) return obj
        let moveLocal = signedMove
        if (obj.parentId) {
          const parentNode =
            sceneRef.current?.objectMap?.get(obj.parentId) ||
            sceneRef.current?.meshMap?.get(obj.parentId)
          if (parentNode) {
            const inv = new THREE.Matrix4().copy(parentNode.matrixWorld).invert()
            const origin = new THREE.Vector3(0, 0, 0).applyMatrix4(inv)
            moveLocal = signedMove.clone().applyMatrix4(inv).sub(origin)
          }
        }
        return {
          ...obj,
          pos: {
            x: obj.pos.x + moveLocal.x / 10,
            y: obj.pos.y + moveLocal.y / 10,
            z: obj.pos.z + moveLocal.z / 10,
          },
        }
      })
    }, true)
    return
  }

  const targetIds =
    pointA?.objectId && pointB?.objectId && pointA.objectId === pointB.objectId
      ? [pointA.objectId]
      : selectedIds
  if (targetIds.length === 0) return
  const targetSet = new Set(targetIds)
  commitObjects(
    (prev) =>
      prev.map((obj) =>
        targetSet.has(obj.id)
          ? {
              ...obj,
              scale: {
                sx: obj.scale.sx * factor,
                sy: obj.scale.sy * factor,
                sz: obj.scale.sz * factor,
              },
            }
          : obj
      ),
    true
  )
}
