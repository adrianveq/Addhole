import * as React from "react"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import {
  MeasureSubMode,
  SavedMeasurement,
  SceneControllerHandle,
  SceneObject,
  ToolMode,
} from "../../types/editor"
import {
  applyMeasureAxisLock,
  applySubtleMeasureAngleSnap,
  computeMeasureMeshBox,
  createMeasureRig,
  type MeasurePoint,
  type MeasureRig,
  snapMeasureHit,
  snapMeasureObjectKeyPoints,
} from "../../three/measureTool"
import {
  computeTouchAutoOffset,
  type MeasureFeaturePick,
  pickMeasureFeature,
} from "../../three/measureGeometry"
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
  measureSubMode?: MeasureSubMode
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
  measureSubMode = "points",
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
  const measureSubModeRef = React.useRef<MeasureSubMode>(measureSubMode)
  measureSubModeRef.current = measureSubMode
  const measureStateRef = React.useRef<{
    hover: MeasurePoint | null
    hoverFeature: MeasureFeaturePick | null
    activeFeatureKind: "edge" | "circle" | "arc" | null
    touchAiming: boolean
    pointA: MeasurePoint | null
    pointB: MeasurePoint | null
    offset: THREE.Vector3
    axis: "x" | "y" | "z" | null
    confirmed: boolean
    rig: MeasureRig | null
  }>({
    hover: null,
    hoverFeature: null,
    activeFeatureKind: null,
    touchAiming: false,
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
      let worldChain: THREE.Vector3[] | null = null
      const meshA = m.objectIdA
        ? st.objectMap?.get(m.objectIdA) || st.meshMap?.get(m.objectIdA)
        : undefined
      if (meshA && m.localPointA) {
        meshA.updateMatrixWorld(true)
        a = new THREE.Vector3(
          m.localPointA[0],
          m.localPointA[1],
          m.localPointA[2]
        ).applyMatrix4(meshA.matrixWorld)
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
      if (meshA && m.localChainPoints && m.localChainPoints.length >= 2) {
        worldChain = m.localChainPoints.map((lp) =>
          new THREE.Vector3(lp[0], lp[1], lp[2]).applyMatrix4(meshA.matrixWorld)
        )
      }
      let dist = a.distanceTo(b)
      if (m.kind === "edge" && worldChain && worldChain.length > 2) {
        dist = 0
        for (let i = 0; i < worldChain.length - 1; i++) {
          dist += worldChain[i].distanceTo(worldChain[i + 1])
        }
      }
      return { a, b, dist, worldChain }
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
      const { a, b, dist: rawDist, worldChain } = resolveSavedEndpoints(m)
      const off = new THREE.Vector3(m.offset[0], m.offset[1], m.offset[2])
      const { dimA: da, dimB: db, dist: axisDist } = computeDimEndpoints(
        a,
        b,
        off,
        m.axis
      )
      const dist = !m.axis && m.kind === "edge" && worldChain && worldChain.length > 2 ? rawDist : axisDist
      const isCurvedEdge = m.kind === "edge" && !!worldChain && worldChain.length > 2
      let anchorMid = new THREE.Vector3().addVectors(da, db).multiplyScalar(0.5)
      let curveAnchorPt: THREE.Vector3 | null = null
      if (isCurvedEdge && worldChain) {
        let total = 0
        for (let i = 0; i < worldChain.length - 1; i++) {
          total += worldChain[i].distanceTo(worldChain[i + 1])
        }
        const half = total * 0.5
        let acc = 0
        curveAnchorPt = worldChain[0].clone()
        for (let i = 0; i < worldChain.length - 1; i++) {
          const seg = worldChain[i].distanceTo(worldChain[i + 1])
          if (acc + seg >= half) {
            const t = seg > 1e-8 ? (half - acc) / seg : 0
            curveAnchorPt.lerpVectors(worldChain[i], worldChain[i + 1], t)
            break
          }
          acc += seg
        }
        anchorMid = curveAnchorPt.clone().add(off)
      }
      const pA = projectPt(curveAnchorPt ?? a)
      const pB = projectPt(curveAnchorPt ?? b)
      const dA = projectPt(curveAnchorPt ? anchorMid : da)
      const dB = projectPt(curveAnchorPt ? anchorMid : db)
      const lbl = projectPt(anchorMid)
      if (!pA || !pB || !dA || !dB || !lbl) continue
      let chainScreen: Array<{ x: number; y: number }> | undefined
      if (worldChain && worldChain.length >= 2) {
        const pts: Array<{ x: number; y: number }> = []
        for (const wp of worldChain) {
          const pp = projectPt(wp)
          if (pp) pts.push(pp)
        }
        if (pts.length >= 2) chainScreen = pts
      }
      savedItems.push({
        id: m.id,
        pointAScreen: pA,
        pointBScreen: pB,
        dimAScreen: dA,
        dimBScreen: dB,
        labelScreen: lbl,
        distanceCm: dist / 10,
        label: m.label,
        kind: m.kind,
        isCurvedEdge,
        chainScreen,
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
    const activeCurved =
      ms.activeFeatureKind === "edge" &&
      !!ms.hoverFeature?.isCurvedEdge &&
      ms.hoverFeature.chainPoints.length > 2
    let activeDistanceCm = activeDim
      ? activeDim.dist / 10
      : ms.pointA && endPt
        ? ms.pointA.point.distanceTo(endPt) / 10
        : 0
    if (activeCurved && ms.hoverFeature) {
      activeDistanceCm = ms.hoverFeature.valueMm / 10
    }
    let curveMidWorld: THREE.Vector3 | null = null
    if (activeCurved && ms.hoverFeature) {
      const pts = ms.hoverFeature.chainPoints
      let total = 0
      for (let i = 0; i < pts.length - 1; i++) total += pts[i].distanceTo(pts[i + 1])
      const half = total * 0.5
      let acc = 0
      curveMidWorld = pts[0].clone()
      for (let i = 0; i < pts.length - 1; i++) {
        const seg = pts[i].distanceTo(pts[i + 1])
        if (acc + seg >= half) {
          const t = seg > 1e-8 ? (half - acc) / seg : 0
          curveMidWorld.lerpVectors(pts[i], pts[i + 1], t)
          break
        }
        acc += seg
      }
    }
    const distanceCm = activeDistanceCm
    const dimA = activeCurved && curveMidWorld ? curveMidWorld.clone().add(ms.offset) : activeDim ? activeDim.dimA : null
    const dimB = activeCurved && curveMidWorld ? curveMidWorld.clone().add(ms.offset) : activeDim ? activeDim.dimB : null
    const mid =
      activeCurved && curveMidWorld
        ? curveMidWorld.clone().add(ms.offset)
        : dimA && dimB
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
    const hf = ms.hoverFeature
    let hoverChainScreen: Array<{ x: number; y: number }> | null = null
    let hoverFeatureCenterScreen: { x: number; y: number } | null = null
    if (hf && hf.chainPoints.length >= 2) {
      const pts: Array<{ x: number; y: number }> = []
      for (const cp of hf.chainPoints) {
        const pp = projectPt(cp)
        if (pp) pts.push(pp)
      }
      if (pts.length >= 2) hoverChainScreen = pts
      if (hf.kind === "circle" || hf.kind === "arc") {
        const centerWorld =
          hf.kind === "arc"
            ? hf.pointA
            : new THREE.Vector3().addVectors(hf.pointA, hf.pointB).multiplyScalar(0.5)
        hoverFeatureCenterScreen = projectPt(centerWorld)
      }
    }
    const hoverEdgeMid = hf
      ? new THREE.Vector3()
          .addVectors(hf.pointA, hf.pointB)
          .multiplyScalar(0.5)
          .add(hf.autoOffset)
      : !ms.pointA && ms.hover?.edgePoints
        ? new THREE.Vector3()
            .addVectors(ms.hover.edgePoints[0], ms.hover.edgePoints[1])
            .multiplyScalar(0.5)
        : null
    const hoverEdgeDistanceCm = hf
      ? hf.valueMm / 10
      : !ms.pointA && ms.hover?.edgePoints
        ? ms.hover.edgePoints[0].distanceTo(ms.hover.edgePoints[1]) / 10
        : 0
    const objectCentersScreen: Array<{
      x: number
      y: number
      isMain?: boolean
    }> = []
    if (measureSubModeRef.current === "points") {
      const box = new THREE.Box3()
      const center = new THREE.Vector3()
      const fp = new THREE.Vector3()
      for (const target of collectMeasureKeyPointTargets(st)) {
        computeMeasureMeshBox(target, box)
        if (box.isEmpty()) continue
        box.getCenter(center)
        const pc = projectPt(center)
        if (pc) objectCentersScreen.push({ ...pc, isMain: true })
        fp.set(center.x, center.y, box.max.z)
        let pf = projectPt(fp); if (pf) objectCentersScreen.push({ ...pf, isMain: false })
        fp.set(center.x, center.y, box.min.z)
        pf = projectPt(fp); if (pf) objectCentersScreen.push({ ...pf, isMain: false })
        fp.set(box.min.x, center.y, center.z)
        pf = projectPt(fp); if (pf) objectCentersScreen.push({ ...pf, isMain: false })
        fp.set(box.max.x, center.y, center.z)
        pf = projectPt(fp); if (pf) objectCentersScreen.push({ ...pf, isMain: false })
        fp.set(center.x, box.min.y, center.z)
        pf = projectPt(fp); if (pf) objectCentersScreen.push({ ...pf, isMain: false })
        fp.set(center.x, box.max.y, center.z)
        pf = projectPt(fp); if (pf) objectCentersScreen.push({ ...pf, isMain: false })
      }
    }
    measureOverlayUpdaterRef.current?.({
      active: true,
      hoverScreen: projectPt(ms.hover?.point),
      objectCentersScreen,
      hoverEdgeScreen: e0 && e1 ? [e0, e1] : null,
      hoverChainScreen,
      hoverFeatureKind: hf?.kind ?? ms.activeFeatureKind ?? null,
      hoverFeatureIsCurved: Boolean(hf?.isCurvedEdge),
      hoverFeatureCenterScreen,
      hoverEdgeLabelScreen: projectPt(hoverEdgeMid),
      hoverEdgeDistanceCm,
      activeKind: ms.activeFeatureKind ?? "distance",
      activeIsCurved: activeCurved,
      touchAiming: ms.touchAiming,
      pointAScreen: projectPt(curveMidWorld ?? ms.pointA?.point),
      pointBScreen: projectPt(curveMidWorld ?? ms.pointB?.point),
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

  // Clear transient preview/selection whenever the measure sub-mode changes
  React.useEffect(() => {
    const ms = measureStateRef.current
    activeSavedMeasureIdRef.current = null
    ms.hover = null
    ms.hoverFeature = null
    ms.activeFeatureKind = null
    ms.touchAiming = false
    ms.pointA = null
    ms.pointB = null
    ms.offset.set(0, 0, 0)
    ms.axis = null
    ms.confirmed = false
    updateMeasureOverlayAndRig()
  }, [measureSubMode, updateMeasureOverlayAndRig])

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
      measureStateRef.current.hoverFeature = null
      measureStateRef.current.touchAiming = false
      mc.controls.enabled = true
      updateMeasureOverlayAndRig()
      return
    }

    const dom = st.renderer.domElement
    const raycaster = new THREE.Raycaster()
    raycaster.firstHitOnly = true
    const TOUCH_AIM_DELAY_MS = 220
    const TOUCH_AIM_OFFSET_Y = -44
    const TOUCH_MOVE_TOL_PX = 8
    let downPos: {
      pointerId: number
      x: number
      y: number
      isTouch: boolean
      aiming: boolean
    } | null = null
    let aimTimer: number | null = null
    const cancelAimTimer = () => {
      if (aimTimer !== null) {
        window.clearTimeout(aimTimer)
        aimTimer = null
      }
    }

    const collectMeshes = (): THREE.Object3D[] => {
      const meshes: THREE.Object3D[] = []
      if (st.meshMap) {
        for (const m of st.meshMap.values()) {
          if (m.visible) meshes.push(m)
        }
      }
      if (st.csgPreviewMap) {
        for (const entry of st.csgPreviewMap.values()) {
          if (entry.mesh.visible) meshes.push(entry.mesh)
        }
      }
      return meshes
    }

    const toLocalTuple = (
      objectId: string | null,
      worldPt: THREE.Vector3
    ): [number, number, number] | undefined => {
      if (!objectId) return undefined
      const mesh = st.objectMap?.get(objectId) || st.meshMap?.get(objectId)
      if (!mesh) return undefined
      mesh.updateMatrixWorld(true)
      const lp = mesh.worldToLocal(worldPt.clone())
      return [lp.x, lp.y, lp.z]
    }

    const pickSnapPoint = (
      clientX: number,
      clientY: number,
      shiftKey: boolean,
      isTouch = false
    ): MeasurePoint | null => {
      const cam = mc.getCamera()
      if (!cam || !st.meshMap) return null
      const rect = dom.getBoundingClientRect()
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      )
      raycaster.setFromCamera(ndc, cam)
      const meshes = collectMeshes()
      const keyPointTargets = collectMeasureKeyPointTargets(st)
      const hits = raycaster
        .intersectObjects(meshes, true)
        .filter((h) => h.object instanceof THREE.Mesh)
      const snapPx = isTouch ? 30 : 12
      let snapped: MeasurePoint | null = snapMeasureObjectKeyPoints(
        keyPointTargets,
        ndc,
        cam,
        rect.width,
        rect.height,
        snapPx
      )
      if (!snapped && hits.length > 0) {
        snapped = snapMeasureHit(hits[0], cam, rect.height, snapPx)
      }
      if (
        snapped &&
        measureStateRef.current.pointA &&
        !measureStateRef.current.pointB
      ) {
        if (shiftKey) {
          snapped = {
            ...snapped,
            point: applyMeasureAxisLock(
              measureStateRef.current.pointA.point,
              snapped.point
            ),
          }
        } else {
          snapped = applySubtleMeasureAngleSnap(
            measureStateRef.current.pointA,
            snapped
          )
        }
      }
      return snapped
    }

    const pickFeatureAt = (
      clientX: number,
      clientY: number,
      mode: "edge" | "circle",
      isTouch = false
    ): MeasureFeaturePick | null => {
      const cam = mc.getCamera()
      if (!cam || !st.meshMap) return null
      const rect = dom.getBoundingClientRect()
      const cx = clientX - rect.left
      const cy = clientY - rect.top
      const ndc = new THREE.Vector2(
        (cx / rect.width) * 2 - 1,
        -(cy / rect.height) * 2 + 1
      )
      raycaster.setFromCamera(ndc, cam)
      const meshes = collectMeshes()
      const hits = raycaster
        .intersectObjects(meshes, true)
        .filter((h) => h.object instanceof THREE.Mesh)
      const rayHit = hits.length > 0 ? hits[0] : null
      const rayHitDist = rayHit ? rayHit.distance : null
      const thresholdPx =
        mode === "circle"
          ? isTouch ? 38 : 18
          : isTouch ? 36 : 16
      return pickMeasureFeature({
        meshes,
        mode,
        cursorX: cx,
        cursorY: cy,
        rectWidth: rect.width,
        rectHeight: rect.height,
        camera: cam,
        thresholdPx,
        rayHitDist,
        rayHit,
      })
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

    const commitFeatureMeasurement = (feature: MeasureFeaturePick, isTouch: boolean) => {
      const ms = measureStateRef.current
      const id = `meas-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const localA = toLocalTuple(feature.objectId, feature.pointA)
      const localB = toLocalTuple(feature.objectId, feature.pointB)
      const localChainPoints: Array<[number, number, number]> | undefined =
        feature.chainPoints.length >= 2 &&
        (feature.kind === "circle" || feature.kind === "arc" || feature.isCurvedEdge)
          ? feature.chainPoints
              .map((p) => toLocalTuple(feature.objectId, p))
              .filter((p): p is [number, number, number] => Boolean(p))
          : undefined
      onSaveMeasurement?.({
        id,
        pointA: [feature.pointA.x, feature.pointA.y, feature.pointA.z],
        pointB: [feature.pointB.x, feature.pointB.y, feature.pointB.z],
        objectIdA: feature.objectId,
        localPointA: localA,
        objectIdB: feature.objectId,
        localPointB: localB,
        offset: [feature.autoOffset.x, feature.autoOffset.y, feature.autoOffset.z],
        axis: null,
        distanceCm: feature.valueMm,
        visible: true,
        kind: feature.kind,
        localChainPoints: localChainPoints && localChainPoints.length >= 2 ? localChainPoints : undefined,
      })
      if (isTouch) {
        // On touch, place immediately with a clear offset; user can drag the pill freely afterwards.
        activeSavedMeasureIdRef.current = null
        ms.activeFeatureKind = null
        ms.hoverFeature = null
        ms.hover = null
        ms.pointA = null
        ms.pointB = null
        ms.offset.set(0, 0, 0)
        ms.confirmed = false
      } else {
        // On desktop, let the user pull the dimension line freely before clicking to place it.
        activeSavedMeasureIdRef.current = id
        ms.activeFeatureKind = feature.kind
        ms.hoverFeature = feature
        ms.hover = null
        ms.pointA = {
          point: feature.pointA.clone(),
          objectId: feature.objectId,
          snapKind: feature.kind === "edge" ? "edge" : "center",
        }
        ms.pointB = {
          point: feature.pointB.clone(),
          objectId: feature.objectId,
          snapKind: feature.kind === "edge" ? "edge" : "surface",
        }
        ms.offset.copy(feature.autoOffset)
        ms.axis = null
        ms.confirmed = false
      }
      updateMeasureOverlayAndRig()
    }

    const computeAxisAlignedFeatureOffset = (clientX: number, clientY: number) => {
      const ms = measureStateRef.current
      const cam = mc.getCamera()
      if (!cam || !ms.pointA || !ms.pointB) return
      const a = ms.pointA.point
      const b = ms.pointB.point
      const dir = new THREE.Vector3().subVectors(b, a)
      if (dir.lengthSq() < 1e-8) {
        ms.offset.set(0, 0, 0)
        ms.axis = null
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

      const worldAxes = [
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(0, 0, 1),
      ]
      let bestOffsetDir: THREE.Vector3 | null = null
      let bestAlign = -1
      for (const ax of worldAxes) {
        if (Math.abs(ax.dot(dir)) >= 0.92) continue
        const perp = ax.clone().addScaledVector(dir, -ax.dot(dir))
        if (perp.lengthSq() < 1e-6) continue
        perp.normalize()
        if (cursorLen <= 1e-3) {
          bestOffsetDir = perp
          break
        }
        const tipNdc = mid.clone().add(perp).project(cam)
        const sx = (tipNdc.x + 1) * 0.5 * rect.width - midScreenX
        const sy = (-tipNdc.y + 1) * 0.5 * rect.height - midScreenY
        const sLen = Math.hypot(sx, sy)
        const align =
          sLen > 1e-3
            ? Math.abs((cursorVecX * sx + cursorVecY * sy) / (cursorLen * sLen))
            : 0
        if (align > bestAlign) {
          bestAlign = align
          bestOffsetDir = perp
        }
      }

      if (!bestOffsetDir) {
        ms.offset.set(0, 0, 0)
        ms.axis = null
        return
      }

      const planeNorm = new THREE.Vector3()
        .crossVectors(bestOffsetDir, camDir)
        .cross(bestOffsetDir)
        .normalize()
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
        ms.offset.copy(bestOffsetDir).multiplyScalar(delta.dot(bestOffsetDir))
      }
      // Keep axis null so circle diameter / edge length stays exact true length
      ms.axis = null
    }

    let hoverMoveRaf: number | null = null
    let pendingHoverEvt: { clientX: number; clientY: number; shiftKey: boolean } | null = null
    const flushDesktopHover = () => {
      hoverMoveRaf = null
      const ev = pendingHoverEvt
      pendingHoverEvt = null
      if (!ev) return
      const ms = measureStateRef.current
      const mode = measureSubModeRef.current
      if (ms.pointA && ms.pointB && !ms.confirmed) {
        if (ms.activeFeatureKind) {
          computeAxisAlignedFeatureOffset(ev.clientX, ev.clientY)
        } else {
          computeOffsetFromCursor(ev.clientX, ev.clientY, ev.shiftKey)
        }
        ms.hover = null
      } else if (mode !== "points") {
        ms.hover = null
        ms.hoverFeature = pickFeatureAt(ev.clientX, ev.clientY, mode, false)
      } else {
        ms.hoverFeature = null
        ms.hover = pickSnapPoint(ev.clientX, ev.clientY, ev.shiftKey, false)
      }
      updateMeasureOverlayAndRig()
    }

    const onPointerMove = (e: PointerEvent) => {
      const ms = measureStateRef.current
      const mode = measureSubModeRef.current
      if (e.pointerType === "touch") {
        if (downPos && downPos.pointerId === e.pointerId) {
          const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y)
          if (!downPos.aiming && moved >= TOUCH_MOVE_TOL_PX) {
            // Fast swipe: let OrbitControls rotate camera normally
            cancelAimTimer()
            downPos = null
            return
          }
          if (downPos.aiming) {
            e.preventDefault()
            const aimY = e.clientY + TOUCH_AIM_OFFSET_Y
            if (mode === "points") {
              ms.hoverFeature = null
              ms.hover = pickSnapPoint(e.clientX, aimY, false, true)
            } else {
              ms.hover = null
              ms.hoverFeature = pickFeatureAt(e.clientX, aimY, mode, true)
            }
            updateMeasureOverlayAndRig()
            return
          }
        }
        return
      }
      pendingHoverEvt = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey }
      if (hoverMoveRaf === null) {
        hoverMoveRaf = window.requestAnimationFrame(flushDesktopHover)
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.button === 0) {
        if (downPos && downPos.pointerId !== e.pointerId) {
          // Multi-touch (pinch-zoom/pan): cancel tap/aim placement
          cancelAimTimer()
          if (downPos.aiming) {
            mc.controls.enabled = true
            measureStateRef.current.touchAiming = false
            measureStateRef.current.hover = null
            measureStateRef.current.hoverFeature = null
            updateMeasureOverlayAndRig()
          }
          downPos = null
        } else {
          const isTouch = e.pointerType === "touch"
          downPos = {
            pointerId: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            isTouch,
            aiming: false,
          }
          cancelAimTimer()
          if (isTouch) {
            const pId = e.pointerId
            const sx = e.clientX
            const sy = e.clientY
            aimTimer = window.setTimeout(() => {
              aimTimer = null
              if (!downPos || downPos.pointerId !== pId) return
              downPos.aiming = true
              mc.controls.enabled = false
              const ms = measureStateRef.current
              ms.touchAiming = true
              const mode = measureSubModeRef.current
              const aimY = sy + TOUCH_AIM_OFFSET_Y
              if (mode === "points") {
                ms.hoverFeature = null
                ms.hover = pickSnapPoint(sx, aimY, false, true)
              } else {
                ms.hover = null
                ms.hoverFeature = pickFeatureAt(sx, aimY, mode, true)
              }
              navigator.vibrate?.(10)
              updateMeasureOverlayAndRig()
            }, TOUCH_AIM_DELAY_MS)
          }
        }
      }
    }

    const onPointerCancel = (e: PointerEvent) => {
      if (downPos && downPos.pointerId === e.pointerId) {
        cancelAimTimer()
        if (downPos.aiming) {
          mc.controls.enabled = true
          measureStateRef.current.touchAiming = false
          measureStateRef.current.hover = null
          measureStateRef.current.hoverFeature = null
          updateMeasureOverlayAndRig()
        }
        downPos = null
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0 || !downPos || downPos.pointerId !== e.pointerId) return
      cancelAimTimer()
      const wasAiming = downPos.aiming
      const isTouch = downPos.isTouch
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y)
      downPos = null
      if (wasAiming) {
        mc.controls.enabled = true
        measureStateRef.current.touchAiming = false
      } else if (moved >= (isTouch ? TOUCH_MOVE_TOL_PX : 5)) {
        return
      }
      const targetY = wasAiming ? e.clientY + TOUCH_AIM_OFFSET_Y : e.clientY
      const ms = measureStateRef.current
      const mode = measureSubModeRef.current

      if (ms.pointA && ms.pointB && !ms.confirmed) {
        if (ms.activeFeatureKind) {
          computeAxisAlignedFeatureOffset(e.clientX, targetY)
        } else {
          computeOffsetFromCursor(e.clientX, targetY, e.shiftKey)
        }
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
        ms.activeFeatureKind = null
        ms.hoverFeature = null
        ms.pointA = null
        ms.pointB = null
        ms.offset.set(0, 0, 0)
        ms.axis = null
        ms.confirmed = false
        updateMeasureOverlayAndRig()
        return
      }

      if (mode === "edge" || mode === "circle") {
        const feature =
          wasAiming && ms.hoverFeature
            ? ms.hoverFeature
            : pickFeatureAt(e.clientX, targetY, mode, isTouch)
        if (feature) {
          commitFeatureMeasurement(feature, isTouch)
        } else {
          ms.hoverFeature = null
          updateMeasureOverlayAndRig()
        }
        return
      }
      const snapped =
        wasAiming && ms.hover
          ? ms.hover
          : pickSnapPoint(e.clientX, targetY, e.shiftKey, isTouch)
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
        ms.hover = null
      } else {
        ms.pointB = snapped
        ms.activeFeatureKind = null
        const id = `meas-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
        const cam = mc.getCamera()
        if (isTouch) {
          // On touch there is no cursor hover after lifting finger: auto-confirm with outward offset
          const autoOff = cam
            ? computeTouchAutoOffset(
                ms.pointA.point,
                ms.pointB.point,
                ms.pointA.normal,
                ms.pointB.normal,
                cam
              )
            : new THREE.Vector3(0, 0, 4)
          const dist = ms.pointA.point.distanceTo(ms.pointB.point)
          onSaveMeasurement?.({
            id,
            pointA: [ms.pointA.point.x, ms.pointA.point.y, ms.pointA.point.z],
            pointB: [ms.pointB.point.x, ms.pointB.point.y, ms.pointB.point.z],
            objectIdA: ms.pointA.objectId ?? undefined,
            localPointA: toLocalTuple(ms.pointA.objectId, ms.pointA.point),
            objectIdB: ms.pointB.objectId ?? undefined,
            localPointB: toLocalTuple(ms.pointB.objectId, ms.pointB.point),
            offset: [autoOff.x, autoOff.y, autoOff.z],
            axis: null,
            distanceCm: dist,
            visible: true,
            kind: "distance",
          })
          activeSavedMeasureIdRef.current = null
          ms.pointA = null
          ms.pointB = null
          ms.offset.set(0, 0, 0)
          ms.axis = null
          ms.hover = null
          ms.confirmed = false
        } else {
          ms.offset.set(0, 0, 0)
          ms.axis = null
          ms.confirmed = false
          activeSavedMeasureIdRef.current = id
          const dist = ms.pointA.point.distanceTo(ms.pointB.point)
          onSaveMeasurement?.({
            id,
            pointA: [ms.pointA.point.x, ms.pointA.point.y, ms.pointA.point.z],
            pointB: [ms.pointB.point.x, ms.pointB.point.y, ms.pointB.point.z],
            objectIdA: ms.pointA.objectId ?? undefined,
            localPointA: toLocalTuple(ms.pointA.objectId, ms.pointA.point),
            objectIdB: ms.pointB.objectId ?? undefined,
            localPointB: toLocalTuple(ms.pointB.objectId, ms.pointB.point),
            offset: [0, 0, 0],
            axis: null,
            distanceCm: dist,
            visible: true,
            kind: "distance",
          })
        }
      }
      updateMeasureOverlayAndRig()
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        cancelAimTimer()
        mc.controls.enabled = true
        measureStateRef.current.touchAiming = false
        measureStateRef.current.activeFeatureKind = null
        measureStateRef.current.pointA = null
        measureStateRef.current.pointB = null
        measureStateRef.current.hoverFeature = null
        measureStateRef.current.offset.set(0, 0, 0)
        measureStateRef.current.confirmed = false
        updateMeasureOverlayAndRig()
      }
    }

    dom.addEventListener("pointermove", onPointerMove)
    dom.addEventListener("pointerdown", onPointerDown, true)
    dom.addEventListener("pointerup", onPointerUp, true)
    dom.addEventListener("pointercancel", onPointerCancel, true)
    window.addEventListener("keydown", onKeyDown)
    updateMeasureOverlayAndRig()

    return () => {
      if (hoverMoveRaf !== null) {
        window.cancelAnimationFrame(hoverMoveRaf)
        hoverMoveRaf = null
      }
      cancelAimTimer()
      mc.controls.enabled = true
      dom.removeEventListener("pointermove", onPointerMove)
      dom.removeEventListener("pointerdown", onPointerDown, true)
      dom.removeEventListener("pointerup", onPointerUp, true)
      dom.removeEventListener("pointercancel", onPointerCancel, true)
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
          let d =
            m.axis === "x"
              ? Math.abs(b.x - a.x)
              : m.axis === "y"
                ? Math.abs(b.y - a.y)
                : m.axis === "z"
                  ? Math.abs(b.z - a.z)
                  : a.distanceTo(b)
          if (
            !m.axis &&
            m.kind === "edge" &&
            m.objectIdA &&
            m.localChainPoints &&
            m.localChainPoints.length > 2
          ) {
            const meshA =
              st.objectMap?.get(m.objectIdA) || st.meshMap?.get(m.objectIdA)
            if (meshA) {
              meshA.updateMatrixWorld(true)
              let sum = 0
              const prev = new THREE.Vector3(
                m.localChainPoints[0][0],
                m.localChainPoints[0][1],
                m.localChainPoints[0][2]
              ).applyMatrix4(meshA.matrixWorld)
              const cur = new THREE.Vector3()
              for (let i = 1; i < m.localChainPoints.length; i++) {
                cur
                  .set(
                    m.localChainPoints[i][0],
                    m.localChainPoints[i][1],
                    m.localChainPoints[i][2]
                  )
                  .applyMatrix4(meshA.matrixWorld)
                sum += prev.distanceTo(cur)
                prev.copy(cur)
              }
              d = sum
            }
          }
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
