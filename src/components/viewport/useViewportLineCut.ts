import * as React from "react"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import type {
  CutConnectorConfig,
  CutToolMode,
  LineCutPoint,
  LineCutState,
  SceneControllerHandle,
  ToolMode,
} from "../../types/editor"
import { applyLiveClipPreview } from "../../three/clippingPreview"
import {
  addConnectorPreviewToGroup,
  addSplitPreviewPartsToGroup,
} from "./cutPreviewHelpers"
import { createGroupCsgSplitTask, packGeometry } from "../../three/groupCsgWorker"
import {
  buildLineCutterGeometry,
  buildLinePreviewQuadGeometry,
  classifyLineCutPieces,
  computeCameraBladeEndpoints,
  getLineControlPairs,
  hasLineBlade,
  refitLineBladeDepth,
  sampleLineBladeStrip,
} from "../../three/lineCutOps"
import { sampleOpenMixedCurve } from "../../three/curveSampling"
import {
  disposePreviewGeometries,
  FAST_CUT_PREVIEW_MIN_TRIS,
  previewSplitDenseMeshBySurface,
} from "../../three/fastCutPreview"
import { computeLineAutoMarginMm } from "../../three/cutAutoMargin"
import {
  buildLineCutConnectorPreview,
  subscribeConnectorLivePreview,
} from "../../three/cutConnectors"
import { createTouchTwoFingerHandoff } from "./touchTwoFingerHandoff"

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
const HANDLE_PICK_RADIUS_PX = 12
const HANDLE_PICK_RADIUS_TOUCH_PX = 24
const SEGMENT_PICK_RADIUS_PX = 9
const SEGMENT_PICK_RADIUS_TOUCH_PX = 18

function projectToScreen(
  worldPt: THREE.Vector3,
  cam: THREE.Camera,
  rect: DOMRect
): { x: number; y: number } | null {
  const p = worldPt.clone().project(cam)
  if (p.z < -1 || p.z > 1) return null
  return {
    x: (p.x + 1) * 0.5 * rect.width,
    y: (-p.y + 1) * 0.5 * rect.height,
  }
}

function closestPointOnSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { dist: number; t: number } {
  const abx = bx - ax
  const aby = by - ay
  const lenSq = abx * abx + aby * aby
  if (lenSq < 1e-6) {
    return { dist: Math.hypot(px - ax, py - ay), t: 0 }
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq))
  return { dist: Math.hypot(px - (ax + t * abx), py - (ay + t * aby)), t }
}

function computePixelWorldRadius(
  worldPt: THREE.Vector3,
  cam: THREE.Camera | null,
  viewportHeightPx: number,
  targetPx: number
): number {
  const h = Math.max(200, viewportHeightPx)
  if (!cam) return 0.35
  if (cam instanceof THREE.PerspectiveCamera) {
    const dist = cam.position.distanceTo(worldPt)
    const worldPerPx =
      (2 * dist * Math.tan(THREE.MathUtils.degToRad(cam.fov) * 0.5)) / h
    return Math.max(0.05, worldPerPx * targetPx)
  }
  if (cam instanceof THREE.OrthographicCamera) {
    const worldPerPx = (cam.top - cam.bottom) / (cam.zoom * h)
    return Math.max(0.05, worldPerPx * targetPx)
  }
  return 0.35
}

function syncLineStateFromPairs(
  prev: LineCutState,
  pairs: LineCutPoint[]
): LineCutState {
  if (pairs.length < 2) return prev
  const first = pairs[0]
  const last = pairs[pairs.length - 1]
  return {
    ...prev,
    frontA: first.front,
    backA: first.back,
    frontB: last.front,
    backB: last.back,
    points: pairs,
  }
}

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
  const pairsSig = getLineControlPairs(state)
    .map((p) => `${f(p.front)}/${f(p.back)}/${p.sharp ? 1 : 0}`)
    .join(";")
  return `${meshUuid}|${state.marginMm.toFixed(2)}|${state.kerfMm.toFixed(3)}|${pairsSig}`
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
  const connectorGroupRef = React.useRef<THREE.Group | null>(null)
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
  const draggingPointRef = React.useRef<{
    pointerId: number
    pointIdx: number
    wasControlsEnabled: boolean
    dragPlane: THREE.Plane
    startHitWorld: THREE.Vector3
    startFrontWorld: THREE.Vector3
    startBackWorld: THREE.Vector3
    startX: number
    startY: number
    isTouch: boolean
    hasDragged: boolean
  } | null>(null)
  const hoveredHandleIdxRef = React.useRef<number | null>(null)
  const ghostInsertWorldRef = React.useRef<THREE.Vector3 | null>(null)
  const [previewNonce, setPreviewNonce] = React.useState(0)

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

  const rebuildConnectorPreview = React.useCallback(
    (overrideConnector?: CutConnectorConfig, showTolerance = false) => {
    const st = sceneRef.current
    if (!st?.scene) return

    let cGroup = connectorGroupRef.current
    if (!cGroup) {
      cGroup = new THREE.Group()
      cGroup.name = "__lineCutConnectorOverlay"
      cGroup.renderOrder = 55
      st.scene.add(cGroup)
      connectorGroupRef.current = cGroup
    } else if (cGroup.parent !== st.scene) {
      st.scene.add(cGroup)
    }

    disposeGroupChildren(cGroup)

    const cur = stateRef.current
    const cfg = overrideConnector ?? cur.connector
    const mesh = active ? getTargetMesh() : null
    if (
      !active ||
      !mesh ||
      !hasLineBlade(cur) ||
      !cfg ||
      cfg.type === "none"
    ) {
      cGroup.visible = false
      requestViewportRender()
      return
    }

    const preview = buildLineCutConnectorPreview(cur, cfg, showTolerance, mesh.matrixWorld)
    if (!preview) {
      cGroup.visible = false
      requestViewportRender()
      return
    }

    addConnectorPreviewToGroup(cGroup, preview, mesh.matrixWorld)

    cGroup.visible = true
    requestViewportRender()
  }, [active, getTargetMesh, requestViewportRender, sceneRef])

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
      !draggingPointRef.current &&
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
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        })
        const quadMesh = new THREE.Mesh(quad, quadMat)
        quadMesh.renderOrder = 52
        quadMesh.raycast = () => {}
        group.add(quadMesh)

        const qPos = quad.getAttribute("position")
        const stripN = Math.max(2, (quad.userData.stripCount as number) || Math.floor(qPos.count / 2))
        const edgeColor = isDeleteHover ? 0xfca5a5 : 0x38bdf8
        const cam = cameraRef.current?.getCamera() ?? null
        const vh = st.renderer?.domElement?.clientHeight || 800
        const upAxis = new THREE.Vector3(0, 1, 0)
        const addEdgeBar = (a: THREE.Vector3, b: THREE.Vector3, r: number, color: number) => {
          const dir = b.clone().sub(a)
          const len = dir.length()
          if (len < 1e-4) return
          const cylGeo = new THREE.CylinderGeometry(r, r, len, 6)
          const cylMat = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.9,
            depthTest: false,
          })
          const cyl = new THREE.Mesh(cylGeo, cylMat)
          cyl.position.copy(a).addScaledVector(dir, 0.5)
          cyl.quaternion.setFromUnitVectors(upAxis, dir.normalize())
          cyl.renderOrder = 58
          cyl.raycast = () => {}
          group!.add(cyl)
        }

        const fStart = new THREE.Vector3().fromBufferAttribute(qPos, 0)
        const bStart = new THREE.Vector3().fromBufferAttribute(qPos, 1)
        const fEnd = new THREE.Vector3().fromBufferAttribute(qPos, (stripN - 1) * 2)
        const bEnd = new THREE.Vector3().fromBufferAttribute(qPos, (stripN - 1) * 2 + 1)
        const midCenter = fStart.clone().add(bStart).add(fEnd).add(bEnd).multiplyScalar(0.25)
        const edgeRadius = computePixelWorldRadius(midCenter, cam, vh, 1.15)

        // Start & end caps
        addEdgeBar(fStart, bStart, edgeRadius, edgeColor)
        addEdgeBar(fEnd, bEnd, edgeRadius, edgeColor)
        // Front & back curves
        for (let i = 0; i < stripN - 1; i++) {
          const f0 = new THREE.Vector3().fromBufferAttribute(qPos, i * 2)
          const b0 = new THREE.Vector3().fromBufferAttribute(qPos, i * 2 + 1)
          const f1 = new THREE.Vector3().fromBufferAttribute(qPos, (i + 1) * 2)
          const b1 = new THREE.Vector3().fromBufferAttribute(qPos, (i + 1) * 2 + 1)
          addEdgeBar(f0, f1, edgeRadius, edgeColor)
          addEdgeBar(b0, b1, edgeRadius, edgeColor)
        }

        // Crisp draggable control handles along the center of the blade.
        // Endpoints sit exactly on the visible start/end border edges (including marginMm).
        const pairs = getLineControlPairs(cur)
        const centerPts: THREE.Vector3[] = []
        for (let i = 0; i < pairs.length; i++) {
          if (i === 0) {
            centerPts.push(fStart.clone().add(bStart).multiplyScalar(0.5))
          } else if (i === pairs.length - 1) {
            centerPts.push(fEnd.clone().add(bEnd).multiplyScalar(0.5))
          } else {
            const pf = new THREE.Vector3(pairs[i].front.x, pairs[i].front.y, pairs[i].front.z).applyMatrix4(matW)
            const pb = new THREE.Vector3(pairs[i].back.x, pairs[i].back.y, pairs[i].back.z).applyMatrix4(matW)
            centerPts.push(pf.add(pb).multiplyScalar(0.5))
          }
        }
        if (centerPts.length >= 2) {
          const linePts =
            centerPts.length >= 3
              ? sampleOpenMixedCurve(
                  centerPts,
                  pairs.map((p) => Boolean(p.sharp)),
                  Math.min(72, Math.max(12, (centerPts.length - 1) * 12))
                )
              : centerPts
          const cGeo = new THREE.BufferGeometry().setFromPoints(linePts)
          const cMat = new THREE.LineBasicMaterial({
            color: isDeleteHover ? 0xfca5a5 : 0x7dd3fc,
            depthTest: false,
            transparent: true,
            opacity: 0.9,
          })
          const cLine = new THREE.Line(cGeo, cMat)
          cLine.renderOrder = 60
          cLine.raycast = () => {}
          group.add(cLine)
        }
        for (let i = 0; i < centerPts.length; i++) {
          const isEndpoint = i === 0 || i === centerPts.length - 1
          const isSharp = !isEndpoint && Boolean(pairs[i]?.sharp)
          const isHovered = hoveredHandleIdxRef.current === i
          const hColor = isDeleteHover
            ? 0xf87171
            : isHovered
              ? 0xfacc15
              : isSharp
                ? 0xf59e0b
                : isEndpoint
                  ? 0x38bdf8
                  : 0x22d3ee
          const hPx = isHovered ? 7 : isEndpoint ? 6 : isSharp ? 5.5 : 5
          const hr = computePixelWorldRadius(centerPts[i], cam, vh, hPx)
          const hGeo = isSharp
            ? new THREE.OctahedronGeometry(hr * 1.25, 0)
            : new THREE.SphereGeometry(hr, 12, 10)
          const hMat = new THREE.MeshBasicMaterial({
            color: hColor,
            depthTest: false,
            transparent: true,
            opacity: 0.95,
          })
          const hMesh = new THREE.Mesh(hGeo, hMat)
          hMesh.position.copy(centerPts[i])
          hMesh.renderOrder = 62
          hMesh.raycast = () => {}
          group.add(hMesh)
        }

        // Ghost preview sphere where clicking on a line segment will insert a new point
        if (ghostInsertWorldRef.current && !drawingRef.current && !draggingPointRef.current) {
          const gPos = ghostInsertWorldRef.current
          const gr = computePixelWorldRadius(gPos, cam, vh, 5.5)
          const gGeo = new THREE.SphereGeometry(gr, 12, 10)
          const gMat = new THREE.MeshBasicMaterial({
            color: 0xfacc15,
            depthTest: false,
            transparent: true,
            opacity: 0.65,
          })
          const gMesh = new THREE.Mesh(gGeo, gMat)
          gMesh.position.copy(gPos)
          gMesh.renderOrder = 64
          gMesh.raycast = () => {}
          group.add(gMesh)

          const ringGeo = new THREE.RingGeometry(gr * 1.15, gr * 1.45, 20)
          const ringMat = new THREE.MeshBasicMaterial({
            color: 0xffffff,
            depthTest: false,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.7,
          })
          const ringMesh = new THREE.Mesh(ringGeo, ringMat)
          ringMesh.position.copy(gPos)
          if (cam) ringMesh.quaternion.copy(cam.quaternion)
          ringMesh.renderOrder = 65
          ringMesh.raycast = () => {}
          group.add(ringMesh)
        }
      }
    }

    rebuildConnectorPreview()
    requestViewportRender()
  }, [active, cameraRef, getTargetMesh, rebuildConnectorPreview, requestViewportRender, restoreHiddenMesh, sceneRef])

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
      if (drawingRef.current || draggingPointRef.current) return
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
      if (drawingRef.current || draggingPointRef.current) return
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
  }, [active, currentSig, getTargetMesh, previewNonce, rebuildVisuals, restoreHiddenMesh])

  React.useEffect(() => {
    rebuildVisuals()
  }, [
    rebuildVisuals,
    lineCutState.frontA,
    lineCutState.frontB,
    lineCutState.backA,
    lineCutState.backB,
    lineCutState.points,
    lineCutState.marginMm,
    lineCutState.kerfMm,
    lineCutState.invertDeleteSide,
    cutDeleteHover,
    accent,
  ])

  React.useEffect(() => {
    rebuildConnectorPreview()
  }, [
    rebuildConnectorPreview,
    active,
    lineCutState.frontA,
    lineCutState.frontB,
    lineCutState.backA,
    lineCutState.backB,
    lineCutState.points,
    lineCutState.connector,
  ])

  React.useEffect(() => {
    if (!active) return
    return subscribeConnectorLivePreview((cfg, showTolerance) =>
      rebuildConnectorPreview(cfg, showTolerance)
    )
  }, [active, rebuildConnectorPreview])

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

    const raycaster = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    const suppressContextMenuRef = { current: false }
    let zoomRaf: number | null = null

    const getHandleWorldPoints = (mesh: THREE.Mesh, state: LineCutState): THREE.Vector3[] => {
      const pairs = getLineControlPairs(state)
      if (pairs.length < 2) return []
      const strip = sampleLineBladeStrip(state, avgWorldScale(mesh.matrixWorld))
      const pts: THREE.Vector3[] = []
      for (let i = 0; i < pairs.length; i++) {
        if (strip && i === 0) {
          const f = strip.fronts[0].clone().applyMatrix4(mesh.matrixWorld)
          const b = strip.backs[0].clone().applyMatrix4(mesh.matrixWorld)
          pts.push(f.add(b).multiplyScalar(0.5))
        } else if (strip && i === pairs.length - 1) {
          const last = strip.fronts.length - 1
          const f = strip.fronts[last].clone().applyMatrix4(mesh.matrixWorld)
          const b = strip.backs[last].clone().applyMatrix4(mesh.matrixWorld)
          pts.push(f.add(b).multiplyScalar(0.5))
        } else {
          const f = new THREE.Vector3(pairs[i].front.x, pairs[i].front.y, pairs[i].front.z).applyMatrix4(mesh.matrixWorld)
          const b = new THREE.Vector3(pairs[i].back.x, pairs[i].back.y, pairs[i].back.z).applyMatrix4(mesh.matrixWorld)
          pts.push(f.add(b).multiplyScalar(0.5))
        }
      }
      return pts
    }

    const findNearestHandleIdx = (
      clientX: number,
      clientY: number,
      isTouch: boolean
    ): number | null => {
      const mesh = getTargetMesh()
      const cam = cameraRef.current?.getCamera()
      if (!mesh || !cam) return null
      const pts = getHandleWorldPoints(mesh, stateRef.current)
      if (pts.length < 2) return null
      const rect = dom.getBoundingClientRect()
      const sx = clientX - rect.left
      const sy = clientY - rect.top
      let bestIdx: number | null = null
      let bestDist = isTouch ? HANDLE_PICK_RADIUS_TOUCH_PX : HANDLE_PICK_RADIUS_PX
      for (let i = 0; i < pts.length; i++) {
        const sp = projectToScreen(pts[i], cam, rect)
        if (!sp) continue
        const d = Math.hypot(sx - sp.x, sy - sp.y)
        if (d < bestDist) {
          bestDist = d
          bestIdx = i
        }
      }
      return bestIdx
    }

    const findNearestSegmentInsert = (
      clientX: number,
      clientY: number,
      isTouch: boolean
    ): { insertIdx: number; pair: LineCutPoint; worldMid: THREE.Vector3 } | null => {
      const mesh = getTargetMesh()
      const cam = cameraRef.current?.getCamera()
      if (!mesh || !cam) return null
      const pairs = getLineControlPairs(stateRef.current)
      const handlePts = getHandleWorldPoints(mesh, stateRef.current)
      if (pairs.length < 2 || handlePts.length < 2) return null
      const rect = dom.getBoundingClientRect()
      const sx = clientX - rect.left
      const sy = clientY - rect.top
      let bestDist = isTouch ? SEGMENT_PICK_RADIUS_TOUCH_PX : SEGMENT_PICK_RADIUS_PX
      let best: { insertIdx: number; pair: LineCutPoint; worldMid: THREE.Vector3 } | null = null
      for (let i = 0; i < pairs.length - 1; i++) {
        const wa = handlePts[i]
        const wb = handlePts[i + 1]
        const sa = projectToScreen(wa, cam, rect)
        const sb = projectToScreen(wb, cam, rect)
        if (!sa || !sb) continue
        const { dist, t } = closestPointOnSegment2D(sx, sy, sa.x, sa.y, sb.x, sb.y)
        if (dist < bestDist && t > 0.05 && t < 0.95) {
          bestDist = dist
          const a = pairs[i]
          const b = pairs[i + 1]
          best = {
            insertIdx: i + 1,
            worldMid: wa.clone().lerp(wb, t),
            pair: {
              front: {
                x: a.front.x + (b.front.x - a.front.x) * t,
                y: a.front.y + (b.front.y - a.front.y) * t,
                z: a.front.z + (b.front.z - a.front.z) * t,
              },
              back: {
                x: a.back.x + (b.back.x - a.back.x) * t,
                y: a.back.y + (b.back.y - a.back.y) * t,
                z: a.back.z + (b.back.z - a.back.z) * t,
              },
            },
          }
        }
      }
      return best
    }

    const intersectViewPlane = (
      clientX: number,
      clientY: number,
      plane: THREE.Plane
    ): THREE.Vector3 | null => {
      const cam = cameraRef.current?.getCamera()
      if (!cam) return null
      const rect = dom.getBoundingClientRect()
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(ndc, cam)
      const out = new THREE.Vector3()
      return raycaster.ray.intersectPlane(plane, out)
    }

    const beginPointDrag = (
      e: PointerEvent,
      mesh: THREE.Mesh,
      pointIdx: number,
      pair: LineCutPoint
    ) => {
      const cam = cameraRef.current?.getCamera()
      const controls = cameraRef.current?.controls
      if (!cam) return false
      const viewDir = new THREE.Vector3()
      cam.getWorldDirection(viewDir).normalize()
      const startFrontWorld = new THREE.Vector3(pair.front.x, pair.front.y, pair.front.z).applyMatrix4(mesh.matrixWorld)
      const startBackWorld = new THREE.Vector3(pair.back.x, pair.back.y, pair.back.z).applyMatrix4(mesh.matrixWorld)
      const midWorld = startFrontWorld.clone().add(startBackWorld).multiplyScalar(0.5)
      const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(viewDir, midWorld)
      const startHitWorld = intersectViewPlane(e.clientX, e.clientY, dragPlane) ?? midWorld
      draggingPointRef.current = {
        pointerId: e.pointerId,
        pointIdx,
        wasControlsEnabled: controls ? controls.enabled : true,
        dragPlane,
        startHitWorld,
        startFrontWorld,
        startBackWorld,
        startX: e.clientX,
        startY: e.clientY,
        isTouch: e.pointerType === "touch",
        hasDragged: false,
      }
      if (controls) controls.enabled = false
      ghostInsertWorldRef.current = null
      dom.style.cursor = "move"
      if (e.pointerType === "touch") {
        touchHandoff.markFirstPointerBlocked()
      }
      e.stopPropagation()
      return true
    }

    const releaseControls = () => {
      const controls = cameraRef.current?.controls
      if (drawingRef.current) {
        if (controls) controls.enabled = drawingRef.current.wasControlsEnabled
        drawingRef.current = null
      }
      if (draggingPointRef.current) {
        if (controls) controls.enabled = draggingPointRef.current.wasControlsEnabled
        draggingPointRef.current = null
      }
      hideDragOverlay()
      dom.style.cursor = "crosshair"
    }

    const touchHandoff = createTouchTwoFingerHandoff(dom, () => ({
      camera: cameraRef.current?.getCamera(),
      controls: cameraRef.current?.controls,
    }))

    const onPointerDown = (e: PointerEvent) => {
      const isTouch = e.pointerType === "touch"
      if (touchHandoff.onPointerDown(e)) {
        // Allow two-finger pinch/zoom/pan without losing the first finger
        releaseControls()
        if (touchHandoff.startTwoFinger()) {
          e.stopPropagation()
        }
        return
      }
      if (isTouch && touchHandoff.isTwoFingerActive()) {
        if (touchHandoff.isManualTwoFinger()) e.stopPropagation()
        return
      }
      if (
        (drawingRef.current && drawingRef.current.pointerId !== e.pointerId) ||
        (draggingPointRef.current && draggingPointRef.current.pointerId !== e.pointerId)
      ) {
        return
      }
      if (!isTouch && e.button === 2) {
        const hitIdx = findNearestHandleIdx(e.clientX, e.clientY, false)
        const pairs = getLineControlPairs(stateRef.current)
        if (hitIdx !== null && hitIdx > 0 && hitIdx < pairs.length - 1) {
          suppressContextMenuRef.current = true
          dom.dataset.suppressContextMenu = "1"
          onChangeRef.current?.((prev) => {
            const nextPairs = getLineControlPairs(prev).filter((_, i) => i !== hitIdx)
            return syncLineStateFromPairs(prev, nextPairs)
          })
          setPreviewNonce((n) => n + 1)
          e.preventDefault()
          e.stopPropagation()
        }
        return
      }
      if (!isTouch && e.button !== 0) return
      if (e.altKey) return

      const mesh = getTargetMesh()
      if (mesh && hasLineBlade(stateRef.current)) {
        // 1) Grab existing start/end or mid handle
        const handleIdx = findNearestHandleIdx(e.clientX, e.clientY, isTouch)
        if (handleIdx !== null) {
          const pairs = getLineControlPairs(stateRef.current)
          if (beginPointDrag(e, mesh, handleIdx, pairs[handleIdx])) {
            rebuildVisuals()
            return
          }
        }
        // 2) Tap/click on the line segment to insert a new point and immediately drag it
        const segHit = findNearestSegmentInsert(e.clientX, e.clientY, isTouch)
        if (segHit) {
          onChangeRef.current?.((prev) => {
            const nextPairs = getLineControlPairs(prev).slice()
            nextPairs.splice(segHit.insertIdx, 0, segHit.pair)
            return syncLineStateFromPairs(prev, nextPairs)
          })
          if (beginPointDrag(e, mesh, segHit.insertIdx, segHit.pair)) {
            rebuildVisuals()
            return
          }
        }
      }

      // 3) Draw a new line from scratch
      const controls = cameraRef.current?.controls
      drawingRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        isTouch,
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
      ghostInsertWorldRef.current = null
      if (isTouch) {
        touchHandoff.markFirstPointerBlocked()
      }
      e.stopPropagation()
    }

    const onPointerMove = (e: PointerEvent) => {
      const isTouch = e.pointerType === "touch"
      touchHandoff.onPointerMove(e)
      if (isTouch && touchHandoff.isTwoFingerActive()) {
        return
      }
      if (draggingPointRef.current && e.pointerId === draggingPointRef.current.pointerId) {
        if (!isTouch && e.buttons === 0) {
          releaseControls()
          setPreviewNonce((n) => n + 1)
          return
        }
        const drag = draggingPointRef.current
        const dragTol = drag.isTouch ? 8 : 4
        if (!drag.hasDragged && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > dragTol) {
          drag.hasDragged = true
        }
        const mesh = getTargetMesh()
        if (!mesh) return
        const hitWorld = intersectViewPlane(e.clientX, e.clientY, drag.dragPlane)
        if (!hitWorld) return
        const deltaWorld = hitWorld.sub(drag.startHitWorld)
        const invWorld = mesh.matrixWorld.clone().invert()
        const nf = drag.startFrontWorld.clone().add(deltaWorld).applyMatrix4(invWorld)
        const nb = drag.startBackWorld.clone().add(deltaWorld).applyMatrix4(invWorld)
        onChangeRef.current?.((prev) => {
          const pairs = getLineControlPairs(prev).slice()
          if (drag.pointIdx < 0 || drag.pointIdx >= pairs.length) return prev
          pairs[drag.pointIdx] = {
            ...pairs[drag.pointIdx],
            front: { x: nf.x, y: nf.y, z: nf.z },
            back: { x: nb.x, y: nb.y, z: nb.z },
          }
          return syncLineStateFromPairs(prev, pairs)
        })
        e.stopPropagation()
        return
      }
      if (!drawingRef.current || e.pointerId !== drawingRef.current.pointerId) {
        if (!isTouch && !drawingRef.current && !draggingPointRef.current && hasLineBlade(stateRef.current)) {
          const hIdx = findNearestHandleIdx(e.clientX, e.clientY, false)
          const segHit = hIdx === null ? findNearestSegmentInsert(e.clientX, e.clientY, false) : null
          const desired = hIdx !== null ? "move" : segHit ? "pointer" : "crosshair"
          if (dom.style.cursor !== desired) dom.style.cursor = desired
          const prevGhost = ghostInsertWorldRef.current
          const nextGhost = segHit ? segHit.worldMid : null
          const ghostChanged =
            Boolean(prevGhost) !== Boolean(nextGhost) ||
            Boolean(prevGhost && nextGhost && prevGhost.distanceToSquared(nextGhost) > 1e-4)
          if (hoveredHandleIdxRef.current !== hIdx || ghostChanged) {
            hoveredHandleIdxRef.current = hIdx
            ghostInsertWorldRef.current = nextGhost
            rebuildVisuals()
          }
        }
        return
      }
      // Mobile browsers often report e.buttons === 0 during touch pointermove
      if (!isTouch && e.buttons === 0) {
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
      if (touchHandoff.onPointerEnd(e)) {
        releaseControls()
        return
      }
      if (draggingPointRef.current && e.pointerId === draggingPointRef.current.pointerId) {
        const drag = draggingPointRef.current
        const moved = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY)
        const clickTol = drag.isTouch ? 12 : 5
        const pairs = getLineControlPairs(stateRef.current)
        const isInteriorClick =
          !drag.hasDragged &&
          moved <= clickTol &&
          drag.pointIdx > 0 &&
          drag.pointIdx < pairs.length - 1
        releaseControls()
        if (isInteriorClick) {
          // Click on interior control point toggles between smooth curve and sharp corner
          onChangeRef.current?.((prev) => {
            const pts = getLineControlPairs(prev).map((p, idx) =>
              idx === drag.pointIdx ? { ...p, sharp: !p.sharp } : p
            )
            return { ...prev, points: pts }
          })
        } else {
          const mesh = getTargetMesh()
          if (mesh) {
            onChangeRef.current?.((prev) => refitLineBladeDepth(prev, mesh))
          }
        }
        setPreviewNonce((n) => n + 1)
        rebuildVisuals()
        e.stopPropagation()
        return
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
            points: [
              { front: blade.frontA, back: blade.backA },
              { front: blade.frontB, back: blade.backB },
            ],
            marginMm: autoMargin,
          }))
        }
      } else if (cam && dist < minDragPx) {
        // Simple click/tap (not a drag): allow switching selection to another object
        const st = sceneRef.current
        if (st && onSelectObjectRef.current) {
          const rect = dom.getBoundingClientRect()
          ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
          ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
          raycaster.setFromCamera(ndc, cam)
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
          const hits = raycaster.intersectObjects(candidates, false)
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

    const onContextMenu = (e: MouseEvent) => {
      if (suppressContextMenuRef.current) {
        suppressContextMenuRef.current = false
        e.preventDefault()
        e.stopPropagation()
      }
    }

    const onWheel = () => {
      if (hasLineBlade(stateRef.current) && zoomRaf === null) {
        zoomRaf = requestAnimationFrame(() => {
          zoomRaf = null
          rebuildVisuals()
        })
      }
    }

    const onPointerCancel = (e: PointerEvent) => {
      if (touchHandoff.onPointerEnd(e)) {
        releaseControls()
        return
      }
      if (
        !drawingRef.current ||
        e.pointerId === drawingRef.current.pointerId ||
        e.pointerId === draggingPointRef.current?.pointerId
      ) {
        releaseControls()
      }
    }

    const onBlur = () => {
      touchHandoff.reset()
      releaseControls()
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
          points: undefined,
        }))
      }
    }

    dom.style.cursor = "crosshair"
    dom.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerCancel)
    window.addEventListener("blur", onBlur)
    dom.addEventListener("contextmenu", onContextMenu, true)
    dom.addEventListener("wheel", onWheel, { passive: true })
    window.addEventListener("keydown", onKeyDown, true)

    return () => {
      touchHandoff.reset()
      if (zoomRaf !== null) {
        cancelAnimationFrame(zoomRaf)
        zoomRaf = null
      }
      hoveredHandleIdxRef.current = null
      ghostInsertWorldRef.current = null
      releaseControls()
      dom.style.cursor = ""
      dom.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerCancel)
      window.removeEventListener("blur", onBlur)
      dom.removeEventListener("contextmenu", onContextMenu, true)
      dom.removeEventListener("wheel", onWheel)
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
      if (connectorGroupRef.current) {
        disposeGroupChildren(connectorGroupRef.current)
        st?.scene?.remove(connectorGroupRef.current)
        connectorGroupRef.current = null
      }
      if (groupRef.current) {
        disposeGroupChildren(groupRef.current)
        st?.scene?.remove(groupRef.current)
        groupRef.current = null
      }
    }
  }, [restoreHiddenMesh, sceneRef])
}
