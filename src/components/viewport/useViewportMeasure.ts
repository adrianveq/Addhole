import * as React from "react"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import {
  SavedMeasurement,
  SceneControllerHandle,
  SceneObject,
  ToolMode,
} from "../../types/editor"
import {
  applyMeasureAxisLock,
  computeMeasureMeshBox,
  createMeasureRig,
  type MeasurePoint,
  type MeasureRig,
  snapMeasureHit,
  snapMeasureObjectKeyPoints,
} from "../../three/measureTool"
import {
  type MeasureOverlayState,
  type SavedMeasurementScreenItem,
} from "../MeasureOverlay"
import { collectMeasureKeyPointTargets } from "./viewportSceneHelpers"

type MeasureSceneRef = {
  scene?: THREE.Scene
  renderer?: THREE.WebGLRenderer
  meshMap?: Map<string, THREE.Object3D>
  objectMap?: Map<string, THREE.Object3D>
  csgPreviewMap?: Map<string, { sig: string; mesh: THREE.Mesh }>
  latestObjects?: SceneObject[]
  currentFolderId?: string | null
} | null

export interface UseViewportMeasureOptions {
  toolMode: ToolMode
  selectedIds: string[]
  objects: SceneObject[]
  measurements: SavedMeasurement[]
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  requestViewportRender: () => void
  onSaveMeasurement?: (measurement: SavedMeasurement) => void
  onUpdateMeasurementOffset?: (
    id: string,
    offset: [number, number, number],
    axis: "x" | "y" | "z" | null,
    distanceCm: number
  ) => void
  onSyncMeasurementDistances?: (
    updates: Array<{ id: string; distanceCm: number }>
  ) => void
}

export function useViewportMeasure({
  toolMode,
  selectedIds,
  objects,
  measurements,
  sceneRef,
  requestViewportRender,
  onSaveMeasurement,
  onUpdateMeasurementOffset,
  onSyncMeasurementDistances,
}: UseViewportMeasureOptions) {
  const measureOverlayUpdaterRef = React.useRef<
    ((next: MeasureOverlayState) => void) | null
  >(null)
  const measureOverlayHasContentRef = React.useRef(false)
  const publishMeasureOverlayRef = React.useRef<(() => void) | null>(null)
  const activeSavedMeasureIdRef = React.useRef<string | null>(null)
  const measurementsRef = React.useRef(measurements)
  measurementsRef.current = measurements
  const measureCameraRef = React.useRef<{
    getCamera: () => THREE.Camera
    controls: OrbitControls
  } | null>(null)
  const measureStateRef = React.useRef<{
    hover: MeasurePoint | null
    pointA: MeasurePoint | null
    pointB: MeasurePoint | null
    offset: THREE.Vector3
    axis: "x" | "y" | "z" | null
    confirmed: boolean
    rig: MeasureRig | null
  }>({
    hover: null,
    pointA: null,
    pointB: null,
    offset: new THREE.Vector3(),
    axis: null,
    confirmed: false,
    rig: null,
  })

  const publishMeasureOverlay = React.useCallback(() => {
    const st = sceneRef.current as MeasureSceneRef
    const cam = measureCameraRef.current?.getCamera()
    const ms = measureStateRef.current
    if (!cam || !st?.renderer) return
    const active = toolMode === "measure"
    if (!active && measurementsRef.current.length === 0) {
      if (measureOverlayHasContentRef.current) {
        measureOverlayHasContentRef.current = false
        measureOverlayUpdaterRef.current?.({
          active: false,
          hoverScreen: null,
          hoverEdgeScreen: null,
          pointAScreen: null,
          pointBScreen: null,
          dimAScreen: null,
          dimBScreen: null,
          labelScreen: null,
          distanceCm: 0,
          confirmed: false,
          canScale: false,
          savedItems: [],
        })
      }
      return
    }
    measureOverlayHasContentRef.current = true
    const endPt =
      ms.pointB?.point ?? (ms.pointA && ms.hover ? ms.hover.point : null)
    const rect = st.renderer.domElement.getBoundingClientRect()
    cam.updateMatrixWorld()
    const projectPt = (pt: THREE.Vector3 | null | undefined) => {
      if (!pt) return null
      const p = pt.clone().project(cam)
      if (p.z > 1) return null
      return {
        x: (p.x + 1) * 0.5 * rect.width,
        y: (-p.y + 1) * 0.5 * rect.height,
      }
    }
    const resolveSavedEndpoints = (m: SavedMeasurement) => {
      let a = new THREE.Vector3(m.pointA[0], m.pointA[1], m.pointA[2])
      let b = new THREE.Vector3(m.pointB[0], m.pointB[1], m.pointB[2])
      if (m.objectIdA && m.localPointA) {
        const meshA =
          st.objectMap?.get(m.objectIdA) || st.meshMap?.get(m.objectIdA)
        if (meshA) {
          meshA.updateMatrixWorld(true)
          a = new THREE.Vector3(
            m.localPointA[0],
            m.localPointA[1],
            m.localPointA[2]
          ).applyMatrix4(meshA.matrixWorld)
        }
      }
      if (m.objectIdB && m.localPointB) {
        const meshB =
          st.objectMap?.get(m.objectIdB) || st.meshMap?.get(m.objectIdB)
        if (meshB) {
          meshB.updateMatrixWorld(true)
          b = new THREE.Vector3(
            m.localPointB[0],
            m.localPointB[1],
            m.localPointB[2]
          ).applyMatrix4(meshB.matrixWorld)
        }
      }
      return { a, b, dist: a.distanceTo(b) }
    }
    const computeDimEndpoints = (
      a: THREE.Vector3,
      b: THREE.Vector3,
      offset: THREE.Vector3,
      axis?: "x" | "y" | "z" | null
    ) => {
      if (!axis) {
        return {
          dimA: a.clone().add(offset),
          dimB: b.clone().add(offset),
          dist: a.distanceTo(b),
        }
      }
      const midPt = new THREE.Vector3()
        .addVectors(a, b)
        .multiplyScalar(0.5)
        .add(offset)
      if (axis === "x") {
        return {
          dimA: new THREE.Vector3(a.x, midPt.y, midPt.z),
          dimB: new THREE.Vector3(b.x, midPt.y, midPt.z),
          dist: Math.abs(b.x - a.x),
        }
      }
      if (axis === "y") {
        return {
          dimA: new THREE.Vector3(midPt.x, a.y, midPt.z),
          dimB: new THREE.Vector3(midPt.x, b.y, midPt.z),
          dist: Math.abs(b.y - a.y),
        }
      }
      return {
        dimA: new THREE.Vector3(midPt.x, midPt.y, a.z),
        dimB: new THREE.Vector3(midPt.x, midPt.y, b.z),
        dist: Math.abs(b.z - a.z),
      }
    }
    const savedItems: SavedMeasurementScreenItem[] = []
    for (const m of measurementsRef.current) {
      if (!m.visible || m.id === activeSavedMeasureIdRef.current) continue
      const { a, b } = resolveSavedEndpoints(m)
      const off = new THREE.Vector3(m.offset[0], m.offset[1], m.offset[2])
      const { dimA: da, dimB: db, dist } = computeDimEndpoints(
        a,
        b,
        off,
        m.axis
      )
      const midPt = new THREE.Vector3().addVectors(da, db).multiplyScalar(0.5)
      const pA = projectPt(a)
      const pB = projectPt(b)
      const dA = projectPt(da)
      const dB = projectPt(db)
      const lbl = projectPt(midPt)
      if (!pA || !pB || !dA || !dB || !lbl) continue
      savedItems.push({
        id: m.id,
        pointAScreen: pA,
        pointBScreen: pB,
        dimAScreen: dA,
        dimBScreen: dB,
        labelScreen: lbl,
        distanceCm: dist / 10,
        label: m.label,
      })
    }
    if (!active) {
      measureOverlayUpdaterRef.current?.({
        active: false,
        hoverScreen: null,
        hoverEdgeScreen: null,
        pointAScreen: null,
        pointBScreen: null,
        dimAScreen: null,
        dimBScreen: null,
        labelScreen: null,
        distanceCm: 0,
        confirmed: false,
        canScale: false,
        savedItems,
      })
      return
    }
    const activeDim =
      ms.pointA && ms.pointB
        ? computeDimEndpoints(
            ms.pointA.point,
            ms.pointB.point,
            ms.offset,
            ms.axis
          )
        : null
    const distanceCm = activeDim
      ? activeDim.dist / 10
      : ms.pointA && endPt
        ? ms.pointA.point.distanceTo(endPt) / 10
        : 0
    const dimA = activeDim ? activeDim.dimA : null
    const dimB = activeDim ? activeDim.dimB : null
    const mid =
      dimA && dimB
        ? new THREE.Vector3().addVectors(dimA, dimB).multiplyScalar(0.5)
        : ms.pointA && endPt
          ? new THREE.Vector3()
              .addVectors(ms.pointA.point, endPt)
              .multiplyScalar(0.5)
          : null
    const sameObj =
      !!ms.pointA?.objectId &&
      !!ms.pointB?.objectId &&
      ms.pointA.objectId === ms.pointB.objectId
    const canScale =
      !!ms.pointB && ms.confirmed && (sameObj || selectedIds.length > 0)
    const e0 = ms.hover?.edgePoints ? projectPt(ms.hover.edgePoints[0]) : null
    const e1 = ms.hover?.edgePoints ? projectPt(ms.hover.edgePoints[1]) : null
    const hoverEdgeMid =
      !ms.pointA && ms.hover?.edgePoints
        ? new THREE.Vector3()
            .addVectors(ms.hover.edgePoints[0], ms.hover.edgePoints[1])
            .multiplyScalar(0.5)
        : null
    const hoverEdgeDistanceCm =
      !ms.pointA && ms.hover?.edgePoints
        ? ms.hover.edgePoints[0].distanceTo(ms.hover.edgePoints[1]) / 10
        : 0
    const objectCentersScreen: Array<{
      x: number
      y: number
      isMain?: boolean
    }> = []
    {
      const box = new THREE.Box3()
      const center = new THREE.Vector3()
      for (const target of collectMeasureKeyPointTargets(st)) {
        computeMeasureMeshBox(target, box)
        if (box.isEmpty()) continue
        box.getCenter(center)
        const pc = projectPt(center)
        if (pc) objectCentersScreen.push({ ...pc, isMain: true })
        const facePts = [
          new THREE.Vector3(center.x, center.y, box.max.z),
          new THREE.Vector3(center.x, center.y, box.min.z),
          new THREE.Vector3(box.min.x, center.y, center.z),
          new THREE.Vector3(box.max.x, center.y, center.z),
          new THREE.Vector3(center.x, box.min.y, center.z),
          new THREE.Vector3(center.x, box.max.y, center.z),
        ]
        for (const fp of facePts) {
          const pf = projectPt(fp)
          if (pf) objectCentersScreen.push({ ...pf, isMain: false })
        }
      }
    }
    measureOverlayUpdaterRef.current?.({
      active: true,
      hoverScreen: projectPt(ms.hover?.point),
      objectCentersScreen,
      hoverEdgeScreen: e0 && e1 ? [e0, e1] : null,
      hoverEdgeLabelScreen: projectPt(hoverEdgeMid),
      hoverEdgeDistanceCm,
      pointAScreen: projectPt(ms.pointA?.point),
      pointBScreen: projectPt(ms.pointB?.point),
      dimAScreen: projectPt(dimA),
      dimBScreen: projectPt(dimB),
      labelScreen: projectPt(mid),
      distanceCm,
      confirmed: ms.confirmed,
      canScale,
      savedItems,
    })
  }, [toolMode, selectedIds, sceneRef])

  publishMeasureOverlayRef.current = publishMeasureOverlay

  const updateMeasureOverlayAndRig = React.useCallback(() => {
    const cam = measureCameraRef.current?.getCamera()
    const ms = measureStateRef.current
    if (cam && ms.rig) {
      ms.rig.update({
        active: toolMode === "measure",
        hover: ms.hover,
        pointA: ms.pointA,
        pointB: ms.pointB,
        camera: cam,
      })
      requestViewportRender()
    }
    publishMeasureOverlay()
  }, [toolMode, requestViewportRender, publishMeasureOverlay])

  React.useEffect(() => {
    const st = sceneRef.current as MeasureSceneRef
    const mc = measureCameraRef.current
    if (!st?.scene || !st?.renderer || !mc) return

    if (!measureStateRef.current.rig) {
      measureStateRef.current.rig = createMeasureRig(st.scene)
    }

    if (toolMode !== "measure") {
      activeSavedMeasureIdRef.current = null
      measureStateRef.current.hover = null
      updateMeasureOverlayAndRig()
      return
    }

    const dom = st.renderer.domElement
    const raycaster = new THREE.Raycaster()
    raycaster.firstHitOnly = true
    let downPos: { pointerId: number; x: number; y: number } | null = null

    const pickSnapPoint = (
      clientX: number,
      clientY: number,
      shiftKey: boolean
    ): MeasurePoint | null => {
      const cam = mc.getCamera()
      if (!cam || !st.meshMap) return null
      const rect = dom.getBoundingClientRect()
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      )
      raycaster.setFromCamera(ndc, cam)
      const meshes: THREE.Object3D[] = []
      for (const m of st.meshMap.values()) {
        if (m.visible) meshes.push(m)
      }
      if (st.csgPreviewMap) {
        for (const entry of st.csgPreviewMap.values()) {
          if (entry.mesh.visible) meshes.push(entry.mesh)
        }
      }
      const keyPointTargets = collectMeasureKeyPointTargets(st)
      const hits = raycaster
        .intersectObjects(meshes, true)
        .filter((h) => h.object instanceof THREE.Mesh)
      let snapped: MeasurePoint | null = snapMeasureObjectKeyPoints(
        keyPointTargets,
        ndc,
        cam,
        rect.width,
        rect.height,
        12
      )
      if (!snapped && hits.length > 0) {
        snapped = snapMeasureHit(hits[0], cam, rect.height)
      }
      if (
        snapped &&
        shiftKey &&
        measureStateRef.current.pointA &&
        !measureStateRef.current.pointB
      ) {
        snapped = {
          ...snapped,
          point: applyMeasureAxisLock(
            measureStateRef.current.pointA.point,
            snapped.point
          ),
        }
      }
      return snapped
    }

    const computeOffsetFromCursor = (
      clientX: number,
      clientY: number,
      shiftKey: boolean
    ) => {
      const ms = measureStateRef.current
      const cam = mc.getCamera()
      if (!cam || !ms.pointA || !ms.pointB) return
      const a = ms.pointA.point
      const b = ms.pointB.point
      const dir = new THREE.Vector3().subVectors(b, a)
      if (dir.lengthSq() < 1e-8) {
        ms.offset.set(0, 0, 0)
        return
      }
      dir.normalize()
      const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5)
      const camDir = new THREE.Vector3()
      cam.getWorldDirection(camDir)
      const rect = dom.getBoundingClientRect()
      const midNdc = mid.clone().project(cam)
      const midScreenX = (midNdc.x + 1) * 0.5 * rect.width
      const midScreenY = (-midNdc.y + 1) * 0.5 * rect.height
      const cursorVecX = clientX - rect.left - midScreenX
      const cursorVecY = clientY - rect.top - midScreenY
      const cursorLen = Math.hypot(cursorVecX, cursorVecY)

      const axisVec: Record<"x" | "y" | "z", THREE.Vector3> = {
        x: new THREE.Vector3(1, 0, 0),
        y: new THREE.Vector3(0, 1, 0),
        z: new THREE.Vector3(0, 0, 1),
      }
      const screenAlignFor = (v: THREE.Vector3) => {
        if (cursorLen <= 1e-3) return 0
        const tipNdc = mid.clone().add(v).project(cam)
        const sx = (tipNdc.x + 1) * 0.5 * rect.width - midScreenX
        const sy = (-tipNdc.y + 1) * 0.5 * rect.height - midScreenY
        const sLen = Math.hypot(sx, sy)
        return sLen > 1e-3
          ? Math.abs((cursorVecX * sx + cursorVecY * sy) / (cursorLen * sLen))
          : 0
      }

      const deltas = {
        x: Math.abs(b.x - a.x),
        y: Math.abs(b.y - a.y),
        z: Math.abs(b.z - a.z),
      }
      const activeAxes = (["x", "y", "z"] as const).filter(
        (k) => deltas[k] > 0.05
      )

      let bestOffsetDir: THREE.Vector3 | null = null
      if (shiftKey || activeAxes.length === 0) {
        ms.axis = null
        let bestAlign = -1
        for (const k of ["x", "y", "z"] as const) {
          const ax = axisVec[k]
          if (Math.abs(ax.dot(dir)) >= 0.92) continue
          const perpAx = ax.clone().addScaledVector(dir, -ax.dot(dir))
          if (perpAx.lengthSq() < 1e-6) continue
          perpAx.normalize()
          const align = screenAlignFor(perpAx)
          if (align > bestAlign) {
            bestAlign = align
            bestOffsetDir = perpAx
          }
        }
      } else if (activeAxes.length === 1) {
        ms.axis = activeAxes[0]
        let bestAlign = -1
        for (const k of ["x", "y", "z"] as const) {
          if (k === ms.axis) continue
          const align = screenAlignFor(axisVec[k])
          if (align > bestAlign) {
            bestAlign = align
            bestOffsetDir = axisVec[k]
          }
        }
      } else {
        let bestOffKey: "x" | "y" | "z" = "z"
        let bestOffAlign = -1
        for (const k of ["x", "y", "z"] as const) {
          const align = screenAlignFor(axisVec[k])
          if (align > bestOffAlign) {
            bestOffAlign = align
            bestOffKey = k
          }
        }
        bestOffsetDir = axisVec[bestOffKey]
        const remaining = activeAxes.filter((k) => k !== bestOffKey)
        let bestMeasureKey = remaining[0] ?? activeAxes[0]
        let minMeasureAlign = Infinity
        for (const k of remaining) {
          const align = screenAlignFor(axisVec[k])
          if (align < minMeasureAlign) {
            minMeasureAlign = align
            bestMeasureKey = k
          }
        }
        ms.axis = bestMeasureKey
      }

      const planeNorm = bestOffsetDir
        ? new THREE.Vector3()
            .crossVectors(bestOffsetDir, camDir)
            .cross(bestOffsetDir)
            .normalize()
        : camDir
      const offsetPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        planeNorm.lengthSq() > 1e-6 ? planeNorm : camDir,
        mid
      )
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      )
      raycaster.setFromCamera(ndc, cam)
      const hit = new THREE.Vector3()
      if (raycaster.ray.intersectPlane(offsetPlane, hit)) {
        const delta = hit.sub(mid)
        if (!ms.axis) delta.addScaledVector(dir, -delta.dot(dir))
        if (bestOffsetDir) {
          ms.offset.copy(bestOffsetDir).multiplyScalar(delta.dot(bestOffsetDir))
        } else {
          ms.offset.copy(delta)
        }
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      const ms = measureStateRef.current
      if (ms.pointA && ms.pointB && !ms.confirmed) {
        computeOffsetFromCursor(e.clientX, e.clientY, e.shiftKey)
        ms.hover = null
      } else {
        ms.hover = pickSnapPoint(e.clientX, e.clientY, e.shiftKey)
      }
      updateMeasureOverlayAndRig()
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        if (downPos && downPos.pointerId !== e.pointerId) {
          // Multi-touch (pinch-zoom/pan): cancel tap placement
          downPos = null
        } else {
          downPos = { pointerId: e.pointerId, x: e.clientX, y: e.clientY }
        }
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0 || !downPos || downPos.pointerId !== e.pointerId) return
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y)
      downPos = null
      if (moved >= 5) return
      const ms = measureStateRef.current
      if (ms.pointA && ms.pointB && !ms.confirmed) {
        computeOffsetFromCursor(e.clientX, e.clientY, e.shiftKey)
        if (activeSavedMeasureIdRef.current) {
          const dist = ms.axis
            ? Math.abs(ms.pointB.point[ms.axis] - ms.pointA.point[ms.axis])
            : ms.pointA.point.distanceTo(ms.pointB.point)
          onUpdateMeasurementOffset?.(
            activeSavedMeasureIdRef.current,
            [ms.offset.x, ms.offset.y, ms.offset.z],
            ms.axis,
            dist
          )
          activeSavedMeasureIdRef.current = null
        }
        ms.pointA = null
        ms.pointB = null
        ms.offset.set(0, 0, 0)
        ms.axis = null
        ms.confirmed = false
        updateMeasureOverlayAndRig()
        return
      }
      const snapped = pickSnapPoint(e.clientX, e.clientY, e.shiftKey)
      if (!snapped || snapped.objectId === null) {
        activeSavedMeasureIdRef.current = null
        ms.pointA = null
        ms.pointB = null
        ms.offset.set(0, 0, 0)
        ms.confirmed = false
        updateMeasureOverlayAndRig()
        return
      }
      if (!ms.pointA || ms.pointB) {
        activeSavedMeasureIdRef.current = null
        ms.pointA = snapped
        ms.pointB = null
        ms.offset.set(0, 0, 0)
        ms.confirmed = false
      } else {
        ms.pointB = snapped
        ms.offset.set(0, 0, 0)
        ms.confirmed = false
        const id = `meas-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        activeSavedMeasureIdRef.current = id
        const toLocalTuple = (
          objectId: string | null,
          worldPt: THREE.Vector3
        ): [number, number, number] | undefined => {
          if (!objectId) return undefined
          const mesh =
            st.objectMap?.get(objectId) || st.meshMap?.get(objectId)
          if (!mesh) return undefined
          mesh.updateMatrixWorld(true)
          const lp = mesh.worldToLocal(worldPt.clone())
          return [lp.x, lp.y, lp.z]
        }
        onSaveMeasurement?.({
          id,
          pointA: [
            ms.pointA.point.x,
            ms.pointA.point.y,
            ms.pointA.point.z,
          ],
          pointB: [
            ms.pointB.point.x,
            ms.pointB.point.y,
            ms.pointB.point.z,
          ],
          objectIdA: ms.pointA.objectId ?? undefined,
          localPointA: toLocalTuple(ms.pointA.objectId, ms.pointA.point),
          objectIdB: ms.pointB.objectId ?? undefined,
          localPointB: toLocalTuple(ms.pointB.objectId, ms.pointB.point),
          offset: [0, 0, 0],
          distanceCm: ms.pointA.point.distanceTo(ms.pointB.point),
          visible: true,
        })
      }
      updateMeasureOverlayAndRig()
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        measureStateRef.current.pointA = null
        measureStateRef.current.pointB = null
        measureStateRef.current.offset.set(0, 0, 0)
        measureStateRef.current.confirmed = false
        updateMeasureOverlayAndRig()
      }
    }

    dom.addEventListener("pointermove", onPointerMove)
    dom.addEventListener("pointerdown", onPointerDown, true)
    dom.addEventListener("pointerup", onPointerUp, true)
    window.addEventListener("keydown", onKeyDown)
    updateMeasureOverlayAndRig()

    return () => {
      dom.removeEventListener("pointermove", onPointerMove)
      dom.removeEventListener("pointerdown", onPointerDown, true)
      dom.removeEventListener("pointerup", onPointerUp, true)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [
    toolMode,
    sceneRef,
    updateMeasureOverlayAndRig,
    onSaveMeasurement,
    onUpdateMeasurementOffset,
  ])

  React.useEffect(() => {
    const ms = measureStateRef.current
    if (
      objects.length === 0 ||
      (activeSavedMeasureIdRef.current &&
        !measurements.some((m) => m.id === activeSavedMeasureIdRef.current))
    ) {
      activeSavedMeasureIdRef.current = null
      ms.pointA = null
      ms.pointB = null
      ms.offset.set(0, 0, 0)
      ms.confirmed = false
    }
    const raf = requestAnimationFrame(() => {
      updateMeasureOverlayAndRig()
      const st = sceneRef.current as MeasureSceneRef
      if (
        (st?.meshMap || st?.objectMap) &&
        onSyncMeasurementDistances &&
        measurementsRef.current.length > 0
      ) {
        const updates: Array<{ id: string; distanceCm: number }> = []
        for (const m of measurementsRef.current) {
          if (!m.objectIdA && !m.objectIdB) continue
          let a = new THREE.Vector3(m.pointA[0], m.pointA[1], m.pointA[2])
          let b = new THREE.Vector3(m.pointB[0], m.pointB[1], m.pointB[2])
          if (m.objectIdA && m.localPointA) {
            const meshA =
              st.objectMap?.get(m.objectIdA) || st.meshMap?.get(m.objectIdA)
            if (meshA) {
              meshA.updateMatrixWorld(true)
              a = new THREE.Vector3(
                m.localPointA[0],
                m.localPointA[1],
                m.localPointA[2]
              ).applyMatrix4(meshA.matrixWorld)
            }
          }
          if (m.objectIdB && m.localPointB) {
            const meshB =
              st.objectMap?.get(m.objectIdB) || st.meshMap?.get(m.objectIdB)
            if (meshB) {
              meshB.updateMatrixWorld(true)
              b = new THREE.Vector3(
                m.localPointB[0],
                m.localPointB[1],
                m.localPointB[2]
              ).applyMatrix4(meshB.matrixWorld)
            }
          }
          const d =
            m.axis === "x"
              ? Math.abs(b.x - a.x)
              : m.axis === "y"
                ? Math.abs(b.y - a.y)
                : m.axis === "z"
                  ? Math.abs(b.z - a.z)
                  : a.distanceTo(b)
          if (Math.abs(d - m.distanceCm) > 1e-3) {
            updates.push({ id: m.id, distanceCm: d })
          }
        }
        if (updates.length > 0) onSyncMeasurementDistances(updates)
      }
    })
    return () => cancelAnimationFrame(raf)
  }, [
    measurements,
    objects,
    toolMode,
    sceneRef,
    updateMeasureOverlayAndRig,
    onSyncMeasurementDistances,
  ])

  React.useEffect(() => {
    return () => {
      measureStateRef.current.rig?.dispose()
      measureStateRef.current.rig = null
    }
  }, [])

  return {
    measureOverlayUpdaterRef,
    publishMeasureOverlayRef,
    measureCameraRef,
    measureStateRef,
    updateMeasureOverlayAndRig,
  }
}
