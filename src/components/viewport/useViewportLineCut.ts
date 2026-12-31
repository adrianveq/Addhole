import * as React from "react"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import type {
  CutToolMode,
  LineCutState,
  SceneControllerHandle,
  ToolMode,
} from "../../types/editor"
import { applyLiveClipPreview } from "../../three/clippingPreview"
import { addSplitPreviewPartsToGroup } from "./cutPreviewHelpers"
import { createGroupCsgSplitTask, packGeometry } from "../../three/groupCsgWorker"
import {
  buildLineCutterGeometry,
  buildLinePreviewQuadGeometry,
  classifyLineCutPieces,
  computeCameraBladeEndpoints,
  hasLineBlade,
} from "../../three/lineCutOps"
import {
  disposePreviewGeometries,
  FAST_CUT_PREVIEW_MIN_TRIS,
  previewSplitDenseMeshBySurface,
} from "../../three/fastCutPreview"
import { computeLineAutoMarginMm } from "../../three/cutAutoMargin"

export interface UseViewportLineCutOptions {
  toolMode: ToolMode
  cutToolMode: CutToolMode
  selectedIds: string[]
  lineCutState: LineCutState
  cutDeleteHover?: boolean
  onLineCutChange?: (
    updater: LineCutState | ((prev: LineCutState) => LineCutState)
  ) => void
  onSelectObject?: (id: string | null) => void
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  cameraRef: React.MutableRefObject<{
    getCamera: () => THREE.Camera
    controls: OrbitControls
  } | null>
  requestViewportRender: () => void
  accent: string
}

function snapLineEnd(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  snap: boolean
): { x: number; y: number } {
  if (!snap) return { x: endX, y: endY }
  const dx = endX - startX
  const dy = endY - startY
  const len = Math.hypot(dx, dy)
  if (len < 1e-3) return { x: endX, y: endY }
  const step = (15 * Math.PI) / 180
  const angle = Math.round(Math.atan2(dy, dx) / step) * step
  return {
    x: startX + Math.cos(angle) * len,
    y: startY + Math.sin(angle) * len,
  }
}

const PREVIEW_DEBOUNCE_MS = 50

function disposeGroupChildren(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children.pop()!
    if (child instanceof THREE.Mesh || child instanceof THREE.Line) {
      if (!child.userData?.sharedGeometry) {
        child.geometry.dispose()
      }
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose())
      } else {
        child.material.dispose()
      }
    }
  }
}

function disposeGeometries(geoms: THREE.BufferGeometry[]): void {
  disposePreviewGeometries(geoms)
}

function bboxVolume(geom: THREE.BufferGeometry): number {
  geom.computeBoundingBox()
  const bb = geom.boundingBox
  if (!bb || bb.isEmpty()) return 0
  const s = new THREE.Vector3()
  bb.getSize(s)
  return s.x * s.y * s.z
}

function avgWorldScale(matrixWorld: THREE.Matrix4): number {
  const s = new THREE.Vector3()
  matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s)
  return Math.max(1e-4, (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3)
}

function bladeSignature(state: LineCutState, meshUuid: string | null): string {
  if (!meshUuid || !hasLineBlade(state)) return ""
  const f = (v: { x: number; y: number; z: number }) =>
    `${v.x.toFixed(2)},${v.y.toFixed(2)},${v.z.toFixed(2)}`
  return `${meshUuid}|${state.marginMm.toFixed(2)}|${state.kerfMm.toFixed(3)}|${f(state.frontA!)}|${f(state.frontB!)}|${f(state.backA!)}|${f(state.backB!)}`
}

export function useViewportLineCut({
  toolMode,
  cutToolMode,
  selectedIds,
  lineCutState,
  cutDeleteHover = false,
  onLineCutChange,
  onSelectObject,
  sceneRef,
  cameraRef,
  requestViewportRender,
  accent,
}: UseViewportLineCutOptions) {
  const active =
    toolMode === "cut" && cutToolMode === "line" && selectedIds.length === 1
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null

  const stateRef = React.useRef(lineCutState)
  stateRef.current = lineCutState
  const deleteHoverRef = React.useRef(cutDeleteHover)
  deleteHoverRef.current = cutDeleteHover
  const onChangeRef = React.useRef(onLineCutChange)
  onChangeRef.current = onLineCutChange
  const onSelectObjectRef = React.useRef(onSelectObject)
  onSelectObjectRef.current = onSelectObject
  const accentRef = React.useRef(accent)
  accentRef.current = accent

  const groupRef = React.useRef<THREE.Group | null>(null)
  const hiddenMeshRef = React.useRef<THREE.Mesh | null>(null)
  const dragLineElRef = React.useRef<SVGLineElement | null>(null)
  const dragDotARef = React.useRef<SVGCircleElement | null>(null)
  const dragDotBRef = React.useRef<SVGCircleElement | null>(null)
  const dragSvgRef = React.useRef<SVGSVGElement | null>(null)
  const exactPreviewRef = React.useRef<{
    sig: string
    parts: THREE.BufferGeometry[]
  } | null>(null)
  const previewTaskRef = React.useRef<{ cancel: () => void } | null>(null)
  const previewTimerRef = React.useRef<number | null>(null)
  const latestSigRef = React.useRef("")
  const pendingPreviewSigRef = React.useRef<string | null>(null)
  const drawingRef = React.useRef<{
    pointerId: number
    startX: number
    startY: number
    isTouch: boolean
    wasControlsEnabled: boolean
  } | null>(null)
  const activeTouchPointersRef = React.useRef<Set<number>>(new Set())

  const getTargetMesh = React.useCallback((): THREE.Mesh | null => {
    if (!selectedId) return null
    const st = sceneRef.current
    if (!st) return null
    const mesh = st.meshMap.get(selectedId)
    if (!mesh || !(mesh instanceof THREE.Mesh) || !mesh.geometry) return null
    mesh.updateMatrixWorld(true)
    return mesh
  }, [sceneRef, selectedId])

  const restoreHiddenMesh = React.useCallback(() => {
    if (hiddenMeshRef.current) {
      hiddenMeshRef.current.userData.__hiddenByOrganicCut = false
      applyLiveClipPreview(hiddenMeshRef.current, null)
      hiddenMeshRef.current.visible = true
      hiddenMeshRef.current = null
    }
  }, [])

  const rebuildVisuals = React.useCallback(() => {
    const st = sceneRef.current
    if (!st?.scene) return

    let group = groupRef.current
    if (!group) {
      group = new THREE.Group()
      group.name = "__lineCutOverlay"
      group.renderOrder = 50
      st.scene.add(group)
      groupRef.current = group
    } else if (group.parent !== st.scene) {
      st.scene.add(group)
    }

    disposeGroupChildren(group)

    if (!active) {
      restoreHiddenMesh()
      group.visible = false
      requestViewportRender()
      return
    }

    const mesh = getTargetMesh()
    if (!mesh) {
      restoreHiddenMesh()
      group.visible = false
      requestViewportRender()
      return
    }

    group.visible = true
    const matW = mesh.matrixWorld
    const cur = stateRef.current
    const hasBlade = hasLineBlade(cur)
    const isDeleteHover = deleteHoverRef.current && hasBlade

    const curSig = bladeSignature(cur, mesh.geometry.uuid)
    const exact =
      !drawingRef.current &&
      curSig !== "" &&
      exactPreviewRef.current?.sig === curSig &&
      exactPreviewRef.current.parts.length >= 2
        ? exactPreviewRef.current
        : null

    if (exact) {
      if (hiddenMeshRef.current && hiddenMeshRef.current !== mesh) {
        hiddenMeshRef.current.userData.__hiddenByOrganicCut = false
        hiddenMeshRef.current.visible = true
      }
      applyLiveClipPreview(mesh, null)
      mesh.userData.__hiddenByOrganicCut = true
      mesh.visible = false
      hiddenMeshRef.current = mesh

      const matA = mesh.material as THREE.MeshStandardMaterial
      const discardMask = classifyLineCutPieces(exact.parts, cur)
      addSplitPreviewPartsToGroup(group, exact.parts, discardMask, matA, matW, isDeleteHover)
    } else {
      restoreHiddenMesh()
    }

    if (hasBlade) {
      const quad = buildLinePreviewQuadGeometry(cur, avgWorldScale(matW))
      if (quad) {
        quad.applyMatrix4(matW)
        const quadMat = new THREE.MeshBasicMaterial({
          color: isDeleteHover ? 0xef4444 : 0x38bdf8,
          transparent: true,
          opacity: exact ? 0.14 : 0.18,
          side: THREE.DoubleSide,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        })
        const quadMesh = new THREE.Mesh(quad, quadMat)
        quadMesh.renderOrder = 52
        quadMesh.raycast = () => {}
        group.add(quadMesh)

        const qPos = quad.getAttribute("position")
        const corners = [
          new THREE.Vector3().fromBufferAttribute(qPos, 0),
          new THREE.Vector3().fromBufferAttribute(qPos, 1),
          new THREE.Vector3().fromBufferAttribute(qPos, 2),
          new THREE.Vector3().fromBufferAttribute(qPos, 3),
        ]
        const edgeColor = isDeleteHover ? 0xfca5a5 : 0x38bdf8
        // Crisp thick blue border bars (WebGL LineBasicMaterial ignores linewidth > 1 on Windows/ANGLE)
        const cam = cameraRef.current?.getCamera() ?? null
        const vh = st.renderer?.domElement?.clientHeight || 800
        const mid = corners[0]
          .clone()
          .add(corners[1])
          .add(corners[2])
          .add(corners[3])
          .multiplyScalar(0.25)
        let edgeRadius = 0.28
        if (cam instanceof THREE.PerspectiveCamera) {
          const dist = cam.position.distanceTo(mid)
          const worldPerPx = (2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov) * 0.5)) / Math.max(200, vh)
          edgeRadius = Math.max(0.08, worldPerPx * 1.15)
        } else if (cam instanceof THREE.OrthographicCamera) {
          const worldPerPx = (cam.top - cam.bottom) / (cam.zoom * Math.max(200, vh))
          edgeRadius = Math.max(0.08, worldPerPx * 1.15)
        }
        const borderMat = new THREE.MeshBasicMaterial({
          color: edgeColor,
          transparent: true,
          opacity: 0.9,
          depthTest: false,
        })
        const upAxis = new THREE.Vector3(0, 1, 0)
        for (let i = 0; i < 4; i++) {
          const a = corners[i]
          const b = corners[(i + 1) % 4]
          const dir = b.clone().sub(a)
          const len = dir.length()
          if (len < 1e-4) continue
          const cylGeo = new THREE.CylinderGeometry(edgeRadius, edgeRadius, len, 6)
          const cyl = new THREE.Mesh(cylGeo, borderMat)
          cyl.position.copy(a).addScaledVector(dir, 0.5)
          cyl.quaternion.setFromUnitVectors(upAxis, dir.normalize())
          cyl.renderOrder = 58
          cyl.raycast = () => {}
          group.add(cyl)
        }
      }
    }

    requestViewportRender()
  }, [active, cameraRef, getTargetMesh, requestViewportRender, restoreHiddenMesh, sceneRef])

  const currentMeshUuid = active ? getTargetMesh()?.geometry.uuid ?? null : null
  const currentSig = active ? bladeSignature(lineCutState, currentMeshUuid) : ""

  React.useEffect(() => {
    latestSigRef.current = currentSig
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current)
      previewTimerRef.current = null
    }

    if (!active || !currentSig) {
      pendingPreviewSigRef.current = null
      if (previewTaskRef.current) {
        previewTaskRef.current.cancel()
        previewTaskRef.current = null
      }
      if (exactPreviewRef.current) {
        disposeGeometries(exactPreviewRef.current.parts)
        exactPreviewRef.current = null
      }
      restoreHiddenMesh()
      rebuildVisuals()
      return
    }

    if (exactPreviewRef.current?.sig === currentSig) {
      pendingPreviewSigRef.current = null
      rebuildVisuals()
      return
    }

    rebuildVisuals()

    const meshForDebounce = getTargetMesh()
    const posAttr = meshForDebounce?.geometry.getAttribute("position")
    const meshTriCount = meshForDebounce?.geometry.index
      ? Math.floor(meshForDebounce.geometry.index.count / 3)
      : posAttr
        ? Math.floor(posAttr.count / 3)
        : 0
    const useFastPreview = meshTriCount >= FAST_CUT_PREVIEW_MIN_TRIS
    const debounceMs = useFastPreview ? 40 : PREVIEW_DEBOUNCE_MS

    const runWorkerPreview = (targetSig: string) => {
      if (drawingRef.current) return
      const mesh = getTargetMesh()
      const cur = stateRef.current
      if (!mesh || !hasLineBlade(cur)) return
      if (bladeSignature(cur, mesh.geometry.uuid) !== targetSig) return

      const blade = buildLineCutterGeometry(cur, avgWorldScale(mesh.matrixWorld))
      if (!blade) return

      const task = createGroupCsgSplitTask({
        type: "subtractSplit",
        solid: packGeometry(mesh.geometry),
        hole: packGeometry(blade),
      })
      blade.dispose()
      previewTaskRef.current = task

      const finish = () => {
        if (previewTaskRef.current === task) {
          previewTaskRef.current = null
        }
        const nextSig = pendingPreviewSigRef.current
        pendingPreviewSigRef.current = null
        if (nextSig && nextSig === latestSigRef.current && nextSig !== exactPreviewRef.current?.sig) {
          runWorkerPreview(nextSig)
        }
      }

      task.promise
        .then((parts) => {
          const isStale = previewTaskRef.current !== task || targetSig !== latestSigRef.current
          if (isStale) {
            disposeGeometries(parts)
            finish()
            return
          }
          parts.sort((a, b) => bboxVolume(b) - bboxVolume(a))
          if (exactPreviewRef.current) {
            disposeGeometries(exactPreviewRef.current.parts)
          }
          exactPreviewRef.current = { sig: targetSig, parts }
          rebuildVisuals()
          finish()
        })
        .catch((err) => {
          if (!(err instanceof Error && (err.name === "AbortError" || /cancel/i.test(err.message)))) {
            console.warn("[Addhole Line Cut preview]", err)
          }
          finish()
        })
    }

    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = null
      if (drawingRef.current) return
      const mesh = getTargetMesh()
      const cur = stateRef.current
      if (!mesh || !hasLineBlade(cur)) return
      if (bladeSignature(cur, mesh.geometry.uuid) !== currentSig) return

      if (useFastPreview) {
        const quad = buildLinePreviewQuadGeometry(cur, avgWorldScale(mesh.matrixWorld))
        if (!quad) return
        const fastParts = previewSplitDenseMeshBySurface(mesh.geometry, quad)
        quad.dispose()
        if (currentSig !== latestSigRef.current) {
          disposeGeometries(fastParts)
          return
        }
        if (exactPreviewRef.current) {
          disposeGeometries(exactPreviewRef.current.parts)
        }
        exactPreviewRef.current = { sig: currentSig, parts: fastParts }
        rebuildVisuals()
        return
      }

      if (previewTaskRef.current) {
        // Keep Manifold WASM warm: queue latest signature instead of killing worker
        pendingPreviewSigRef.current = currentSig
        return
      }
      runWorkerPreview(currentSig)
    }, debounceMs)

    return () => {
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current)
        previewTimerRef.current = null
      }
    }
  }, [active, currentSig, getTargetMesh, rebuildVisuals, restoreHiddenMesh])

  React.useEffect(() => {
    rebuildVisuals()
  }, [rebuildVisuals, lineCutState, cutDeleteHover, accent])

  React.useEffect(() => {
    if (!active) return
    const st = sceneRef.current
    const dom = st?.renderer?.domElement
    if (!dom) return

    const toOverlayCoords = (clientX: number, clientY: number) => {
      const rect = dom.getBoundingClientRect()
      return { x: clientX - rect.left, y: clientY - rect.top }
    }

    const ensureDragOverlay = () => {
      if (!dragSvgRef.current) {
        const container = dom.parentElement
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
        svg.style.position = container ? "absolute" : "fixed"
        svg.style.top = "0"
        svg.style.left = "0"
        svg.style.width = "100%"
        svg.style.height = "100%"
        svg.style.overflow = "hidden"
        svg.style.pointerEvents = "none"
        svg.style.zIndex = "6"

        const line = document.createElementNS("http://www.w3.org/2000/svg", "line")
        line.setAttribute("stroke", "#38BDF8")
        line.setAttribute("stroke-width", "2.5")
        line.setAttribute("stroke-linecap", "round")
        line.setAttribute("stroke-dasharray", "7 5")

        const dotA = document.createElementNS("http://www.w3.org/2000/svg", "circle")
        dotA.setAttribute("r", "4.5")
        dotA.setAttribute("fill", "#38BDF8")
        dotA.setAttribute("stroke", "#0F172A")
        dotA.setAttribute("stroke-width", "1.5")

        const dotB = document.createElementNS("http://www.w3.org/2000/svg", "circle")
        dotB.setAttribute("r", "4.5")
        dotB.setAttribute("fill", "#38BDF8")
        dotB.setAttribute("stroke", "#0F172A")
        dotB.setAttribute("stroke-width", "1.5")

        svg.appendChild(line)
        svg.appendChild(dotA)
        svg.appendChild(dotB)
        ;(container ?? document.body).appendChild(svg)
        dragSvgRef.current = svg
        dragLineElRef.current = line
        dragDotARef.current = dotA
        dragDotBRef.current = dotB
      }
    }

    const hideDragOverlay = () => {
      if (dragSvgRef.current) {
        dragSvgRef.current.remove()
        dragSvgRef.current = null
        dragLineElRef.current = null
        dragDotARef.current = null
        dragDotBRef.current = null
      }
    }

    const releaseControls = () => {
      const controls = cameraRef.current?.controls
      if (drawingRef.current) {
        if (controls) controls.enabled = drawingRef.current.wasControlsEnabled
        drawingRef.current = null
      }
      hideDragOverlay()
      dom.style.cursor = "crosshair"
    }

    const activeTouchPointers = activeTouchPointersRef.current
    activeTouchPointers.clear()

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        activeTouchPointers.add(e.pointerId)
        if (activeTouchPointers.size >= 2) {
          // Allow two-finger pinch/zoom/pan to pass through to OrbitControls
          releaseControls()
          return
        }
      }
      if (drawingRef.current && drawingRef.current.pointerId !== e.pointerId) {
        return
      }
      if (e.pointerType !== "touch" && e.button !== 0) return
      if (e.altKey) return
      const controls = cameraRef.current?.controls
      drawingRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        isTouch: e.pointerType === "touch",
        wasControlsEnabled: controls ? controls.enabled : true,
      }
      ensureDragOverlay()
      const p0 = toOverlayCoords(e.clientX, e.clientY)
      if (dragLineElRef.current) {
        dragLineElRef.current.setAttribute("x1", String(p0.x))
        dragLineElRef.current.setAttribute("y1", String(p0.y))
        dragLineElRef.current.setAttribute("x2", String(p0.x))
        dragLineElRef.current.setAttribute("y2", String(p0.y))
      }
      if (dragDotARef.current) {
        dragDotARef.current.setAttribute("cx", String(p0.x))
        dragDotARef.current.setAttribute("cy", String(p0.y))
      }
      if (dragDotBRef.current) {
        dragDotBRef.current.setAttribute("cx", String(p0.x))
        dragDotBRef.current.setAttribute("cy", String(p0.y))
      }
      if (controls) controls.enabled = false
      e.stopPropagation()
    }

    const onPointerMove = (e: PointerEvent) => {
      if (!drawingRef.current || e.pointerId !== drawingRef.current.pointerId) return
      if (e.pointerType === "touch" && activeTouchPointers.size >= 2) {
        releaseControls()
        return
      }
      // Mobile browsers often report e.buttons === 0 during touch pointermove
      if (e.pointerType !== "touch" && e.buttons === 0) {
        releaseControls()
        return
      }
      // Show the full arbitrarily long drawn line freely on screen (Shift snaps to 15°)
      const snapped = snapLineEnd(
        drawingRef.current.startX,
        drawingRef.current.startY,
        e.clientX,
        e.clientY,
        e.shiftKey
      )
      const p1 = toOverlayCoords(snapped.x, snapped.y)
      if (dragLineElRef.current) {
        dragLineElRef.current.setAttribute("x2", String(p1.x))
        dragLineElRef.current.setAttribute("y2", String(p1.y))
      }
      if (dragDotBRef.current) {
        dragDotBRef.current.setAttribute("cx", String(p1.x))
        dragDotBRef.current.setAttribute("cy", String(p1.y))
      }
      e.stopPropagation()
    }

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        activeTouchPointers.delete(e.pointerId)
      }
      if (!drawingRef.current || e.pointerId !== drawingRef.current.pointerId) return
      const start = { x: drawingRef.current.startX, y: drawingRef.current.startY }
      const isTouch = drawingRef.current.isTouch
      const end = snapLineEnd(start.x, start.y, e.clientX, e.clientY, e.shiftKey)
      const dist = Math.hypot(end.x - start.x, end.y - start.y)
      const minDragPx = isTouch ? 10 : 3
      releaseControls()
      const mesh = getTargetMesh()
      const cam = cameraRef.current?.getCamera()
      if (mesh && cam && dist >= minDragPx) {
        const rect = dom.getBoundingClientRect()
        const blade = computeCameraBladeEndpoints(
          start,
          end,
          rect,
          cam,
          mesh
        )
        if (blade) {
          const autoMargin = computeLineAutoMarginMm(mesh, blade)
          onChangeRef.current?.((prev) => ({
            ...prev,
            ...blade,
            marginMm: autoMargin,
          }))
        }
      } else if (cam && dist < minDragPx) {
        // Simple click/tap (not a drag): allow switching selection to another object
        const st = sceneRef.current
        if (st && onSelectObjectRef.current) {
          const rect = dom.getBoundingClientRect()
          const ndc = new THREE.Vector2(
            ((e.clientX - rect.left) / rect.width) * 2 - 1,
            -((e.clientY - rect.top) / rect.height) * 2 + 1
          )
          const rc = new THREE.Raycaster()
          rc.setFromCamera(ndc, cam)
          const candidates: THREE.Object3D[] = []
          const meshToId = new Map<THREE.Object3D, string>()
          const targetMesh = selectedId ? st.meshMap.get(selectedId) : undefined
          const targetWasVis = targetMesh ? targetMesh.visible : false
          if (targetMesh) targetMesh.visible = true
          for (const [id, m] of st.meshMap) {
            if (m.visible) {
              candidates.push(m)
              meshToId.set(m, id)
            }
          }
          const hits = rc.intersectObjects(candidates, false)
          if (targetMesh) targetMesh.visible = targetWasVis
          const hitId = hits[0] ? meshToId.get(hits[0].object) : undefined
          if (hitId && hitId !== selectedId) {
            onSelectObjectRef.current(hitId)
          } else if (!hitId) {
            onSelectObjectRef.current(null)
          }
        }
      }
      rebuildVisuals()
      e.stopPropagation()
    }

    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        activeTouchPointers.delete(e.pointerId)
      }
      if (!drawingRef.current || e.pointerId === drawingRef.current.pointerId) {
        releaseControls()
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        releaseControls()
        onChangeRef.current?.((prev) => ({
          ...prev,
          frontA: null,
          frontB: null,
          backA: null,
          backB: null,
        }))
      }
    }

    dom.style.cursor = "crosshair"
    dom.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerCancel)
    window.addEventListener("blur", releaseControls)
    window.addEventListener("keydown", onKeyDown, true)

    return () => {
      activeTouchPointers.clear()
      releaseControls()
      dom.style.cursor = ""
      dom.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerCancel)
      window.removeEventListener("blur", releaseControls)
      window.removeEventListener("keydown", onKeyDown, true)
    }
  }, [active, cameraRef, getTargetMesh, rebuildVisuals, sceneRef, selectedId])

  React.useEffect(() => {
    return () => {
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current)
        previewTimerRef.current = null
      }
      if (previewTaskRef.current) {
        previewTaskRef.current.cancel()
        previewTaskRef.current = null
      }
      if (exactPreviewRef.current) {
        disposeGeometries(exactPreviewRef.current.parts)
        exactPreviewRef.current = null
      }
      restoreHiddenMesh()
      const st = sceneRef.current
      if (groupRef.current) {
        disposeGroupChildren(groupRef.current)
        st?.scene?.remove(groupRef.current)
        groupRef.current = null
      }
    }
  }, [restoreHiddenMesh, sceneRef])
}
