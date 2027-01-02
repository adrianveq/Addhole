import * as React from "react"
import * as THREE from "three"
import {
  CutPlaneState,
  CutToolMode,
  PlaneCutConnectorState,
  SceneControllerHandle,
  SceneObject,
  ToolMode,
} from "../../types/editor"
import { resolveSoloVisibility, type SoloMode } from "../../hooks/useSoloMode"
import {
  applyLiveClipPreview,
  CUT_ACCENT_COLOR,
  CUT_DELETE_EMISSIVE_HEX,
  CUT_DELETE_HOVER_HEX,
  CUT_DISCARD_PREVIEW_OPACITY,
} from "../../three/clippingPreview"
import { cutPlaneFromState, cutPlaneQuaternion } from "../../three/cutPlaneOps"
import { syncSceneMeshesAppearance } from "./viewportAppearance"
import { reconcileNestedAssemblyPreviews } from "./viewportSceneHelpers"

export interface CutPlaneSceneHandle extends SceneControllerHandle {
  gizmoCtrl: { root: THREE.Object3D }
  csgPreviewMap: Map<string, { sig: string; mesh: THREE.Mesh }>
}

export function useViewportCutPlanePreview(params: {
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  wasPlaneCutPreviewActiveRef: React.MutableRefObject<boolean>
  toolMode: ToolMode
  cutToolMode: CutToolMode
  cutPlaneState?: CutPlaneState
  cutDeleteHover: boolean
  planeCutConnectorState?: PlaneCutConnectorState
  selectedIds: string[]
  objects: SceneObject[]
  soloIds?: string[] | null
  soloMode?: SoloMode
  currentFolderId: string | null
  editingVectorId?: string | null
  requestViewportRender: () => void
}) {
  const {
    sceneRef,
    wasPlaneCutPreviewActiveRef,
    toolMode,
    cutToolMode,
    cutPlaneState,
    cutDeleteHover,
    planeCutConnectorState,
    selectedIds,
    objects,
    soloIds,
    soloMode,
    currentFolderId,
    editingVectorId,
    requestViewportRender,
  } = params

  React.useEffect(() => {
    const st = sceneRef.current as CutPlaneSceneHandle | null
    if (!st) return

    const existingGroup = st.scene.getObjectByName("cut_plane_preview_group")
    if (existingGroup) {
      st.scene.remove(existingGroup)
      existingGroup.traverse((child) => {
        if (child instanceof THREE.Mesh || child instanceof THREE.LineLoop) {
          child.geometry.dispose()
          const mats = Array.isArray(child.material)
            ? child.material
            : [child.material]
          for (const m of mats) m?.dispose()
        }
      })
    }

    const existingSideB = st.scene.getObjectByName("cut_preview_side_b")
    if (existingSideB) {
      if (existingSideB instanceof THREE.Mesh) {
        applyLiveClipPreview(existingSideB, null)
        const mats = Array.isArray(existingSideB.material)
          ? existingSideB.material
          : [existingSideB.material]
        for (const m of mats) m?.dispose()
      }
      st.scene.remove(existingSideB)
    }

    if (
      toolMode !== "cut" ||
      cutToolMode === "section" ||
      cutToolMode === "curve" ||
      cutToolMode === "line" ||
      !cutPlaneState ||
      selectedIds.length !== 1
    ) {
      const isOtherCutMode = toolMode === "cut" && cutToolMode !== "section"
      if (wasPlaneCutPreviewActiveRef.current || isOtherCutMode) {
        wasPlaneCutPreviewActiveRef.current = false
        syncSceneMeshesAppearance({
          objects,
          selectedIds,
          toolMode,
          isOtherCutMode,
          soloIds: soloIds ?? null,
          soloMode: soloMode ?? "off",
          currentFolderId,
          editingVectorId: editingVectorId ?? null,
          meshMap: st.meshMap,
        })
        reconcileNestedAssemblyPreviews(objects, st.meshMap, st.csgPreviewMap)
        requestViewportRender()
      }
      if (
        toolMode === "cut" &&
        (cutToolMode === "section" ||
          cutToolMode === "curve" ||
          cutToolMode === "line")
      ) {
        st.gizmoCtrl.root.visible = false
      }
      return
    }
    wasPlaneCutPreviewActiveRef.current = true

    const targetId = selectedIds[0]
    const targetObj = objects.find((o) => o.id === targetId)
    const mesh = st.meshMap.get(targetId)
    if (!mesh) {
      requestViewportRender()
      return
    }

    const ancestorIds = new Set<string>()
    let pid = targetObj?.parentId ?? null
    while (pid && !ancestorIds.has(pid)) {
      ancestorIds.add(pid)
      pid = objects.find((o) => o.id === pid)?.parentId ?? null
    }
    if (ancestorIds.size > 0) {
      for (const aid of ancestorIds) {
        const entry = st.csgPreviewMap.get(aid)
        if (entry) entry.mesh.visible = false
      }
      for (const o of objects) {
        if (o.isAssembly || o.id === targetId || !o.visible || o.isGhostContext)
          continue
        let curPid = o.parentId ?? null
        let underAncestor = false
        while (curPid) {
          if (ancestorIds.has(curPid)) {
            underAncestor = true
            break
          }
          curPid = objects.find((p) => p.id === curPid)?.parentId ?? null
        }
        if (!underAncestor) continue
        const siblingMesh = st.meshMap.get(o.id)
        if (siblingMesh) {
          const siblingHidden = Boolean(
            resolveSoloVisibility(objects, soloIds, soloMode).hiddenIds?.has(
              o.id
            )
          )
          siblingMesh.visible = !siblingHidden
        }
      }
    }

    mesh.updateMatrixWorld(true)
    mesh.geometry.computeBoundingBox()
    const meshBox = mesh.geometry.boundingBox
      ? mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)
      : new THREE.Box3().setFromObject(mesh)
    const planeQuat = cutPlaneQuaternion(cutPlaneState.rot)
    const planeOrigin = new THREE.Vector3(
      cutPlaneState.pos.x * 10,
      cutPlaneState.pos.y * 10,
      cutPlaneState.pos.z * 10
    )

    const isConnectorEditActive = Boolean(
      planeCutConnectorState && planeCutConnectorState.config.type !== "none"
    )

    st.gizmoCtrl.root.position.copy(planeOrigin)
    st.gizmoCtrl.root.quaternion.copy(planeQuat)
    st.gizmoCtrl.root.visible = !isConnectorEditActive

    const planeA = cutPlaneFromState(cutPlaneState)
    const planeB = planeA.clone().negate()
    const planeAClip = planeA.clone()
    planeAClip.constant -= 0.03
    const planeBClip = planeB.clone()
    planeBClip.constant += 0.03

    const pxAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(planeQuat)
    const pyAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(planeQuat)
    const bMin = meshBox.min
    const bMax = meshBox.max
    const boxCorners = [
      new THREE.Vector3(bMin.x, bMin.y, bMin.z),
      new THREE.Vector3(bMax.x, bMin.y, bMin.z),
      new THREE.Vector3(bMax.x, bMax.y, bMin.z),
      new THREE.Vector3(bMin.x, bMax.y, bMin.z),
      new THREE.Vector3(bMin.x, bMin.y, bMax.z),
      new THREE.Vector3(bMax.x, bMin.y, bMax.z),
      new THREE.Vector3(bMax.x, bMax.y, bMax.z),
      new THREE.Vector3(bMin.x, bMax.y, bMax.z),
    ]
    const boxEdges: Array<[number, number]> = [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [4, 5],
      [5, 6],
      [6, 7],
      [7, 4],
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
    ]
    let minPx = Infinity
    let maxPx = -Infinity
    let minPy = Infinity
    let maxPy = -Infinity
    const tmpLine = new THREE.Line3()
    const hitPt = new THREE.Vector3()
    let hasIntersect = false
    for (const [i, j] of boxEdges) {
      const da = planeA.distanceToPoint(boxCorners[i])
      const db = planeA.distanceToPoint(boxCorners[j])
      if ((da >= 0 && db <= 0) || (da <= 0 && db >= 0)) {
        tmpLine.set(boxCorners[i], boxCorners[j])
        if (planeA.intersectLine(tmpLine, hitPt)) {
          hasIntersect = true
          hitPt.sub(planeOrigin)
          const u = hitPt.dot(pxAxis)
          const v = hitPt.dot(pyAxis)
          if (u < minPx) minPx = u
          if (u > maxPx) maxPx = u
          if (v < minPy) minPy = v
          if (v > maxPy) maxPy = v
        }
      }
    }
    const margin = 10
    const planeW = hasIntersect ? Math.max(16, maxPx - minPx + margin) : 40
    const planeH = hasIntersect ? Math.max(16, maxPy - minPy + margin) : 40
    const offsetU = hasIntersect ? (minPx + maxPx) / 2 : 0
    const offsetV = hasIntersect ? (minPy + maxPy) / 2 : 0

    let maxDistAbove = -Infinity
    for (const c of boxCorners) {
      const d = planeA.distanceToPoint(c)
      if (d > maxDistAbove) maxDistAbove = d
    }
    const hasPartA = maxDistAbove > 0.05

    const matA = mesh.material as THREE.MeshStandardMaterial
    const obj = objects.find((o) => o.id === targetId)
    const cavityOverlay = mesh.getObjectByName("cavity_edges_overlay")
    if (cavityOverlay) cavityOverlay.visible = false
    const baseOpacity = obj?.opacity ?? 1
    if (hasPartA && (!isConnectorEditActive || cutDeleteHover)) {
      mesh.visible = obj ? obj.visible : true
      applyLiveClipPreview(mesh, [planeAClip])
      if (cutDeleteHover) {
        matA.color.set(CUT_DELETE_HOVER_HEX)
        matA.transparent = true
        matA.opacity = 0.44
        matA.depthWrite = false
        matA.emissive.set(CUT_DELETE_EMISSIVE_HEX)
        matA.emissiveIntensity = 0.12
      } else {
        if (obj?.color) matA.color.set(obj.color)
        matA.transparent = true
        matA.opacity = Math.min(baseOpacity, CUT_DISCARD_PREVIEW_OPACITY)
        matA.depthWrite = false
        matA.emissive.set("#000000")
        matA.emissiveIntensity = 0
      }
      matA.needsUpdate = true
    } else {
      applyLiveClipPreview(mesh, null)
      mesh.visible = false
    }

    let maxDistBelow = -Infinity
    for (const c of boxCorners) {
      const d = planeB.distanceToPoint(c)
      if (d > maxDistBelow) maxDistBelow = d
    }
    const hasPartB = maxDistBelow > 0.05

    if (hasPartB) {
      const sideBMat = matA.clone()
      sideBMat.clippingPlanes = [planeBClip.clone()]
      sideBMat.side = THREE.DoubleSide
      sideBMat.color.setHex(CUT_ACCENT_COLOR)
      sideBMat.transparent = baseOpacity < 1
      sideBMat.opacity = baseOpacity
      sideBMat.depthWrite = baseOpacity >= 1
      sideBMat.emissive.set("#000000")
      sideBMat.emissiveIntensity = 0
      sideBMat.polygonOffset = true
      sideBMat.polygonOffsetFactor = 2
      sideBMat.polygonOffsetUnits = 2
      sideBMat.needsUpdate = true
      const sideBMesh = new THREE.Mesh(mesh.geometry, sideBMat)
      sideBMesh.name = "cut_preview_side_b"
      sideBMesh.renderOrder = 0
      sideBMesh.matrixAutoUpdate = false
      sideBMesh.matrix.copy(mesh.matrixWorld)
      sideBMesh.updateMatrixWorld(true)
      sideBMesh.raycast = () => {}
      if (isConnectorEditActive && !cutDeleteHover) {
        applyLiveClipPreview(sideBMesh, [planeBClip], false)
      }
      st.scene.add(sideBMesh)
    }

    if (!isConnectorEditActive) {
      const planeGroup = new THREE.Group()
      planeGroup.name = "cut_plane_preview_group"
      planeGroup.position.copy(planeOrigin)
      planeGroup.quaternion.copy(planeQuat)

      const quadGeo = new THREE.PlaneGeometry(planeW, planeH)
      quadGeo.translate(offsetU, offsetV, 0.03)
      const quadMat = new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
      const quad = new THREE.Mesh(quadGeo, quadMat)
      quad.renderOrder = 25
      quad.userData = { cutPlaneDrag: true }
      planeGroup.add(quad)

      const hw = planeW / 2
      const hh = planeH / 2
      const borderGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(offsetU - hw, offsetV - hh, 0),
        new THREE.Vector3(offsetU + hw, offsetV - hh, 0),
        new THREE.Vector3(offsetU + hw, offsetV + hh, 0),
        new THREE.Vector3(offsetU - hw, offsetV + hh, 0),
      ])
      const borderMat = new THREE.LineBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
      })
      const border = new THREE.LineLoop(borderGeo, borderMat)
      border.raycast = () => {}
      planeGroup.add(border)

      st.scene.add(planeGroup)
    }
    requestViewportRender()
  }, [
    toolMode,
    cutToolMode,
    cutPlaneState,
    cutDeleteHover,
    planeCutConnectorState?.config.type,
    selectedIds,
    objects,
    soloIds,
    soloMode,
    sceneRef,
    requestViewportRender,
  ])
}
