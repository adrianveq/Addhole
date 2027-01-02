import * as React from "react"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import type {
  CutConnectorConfig,
  CutToolMode,
  OrganicCutPoint,
  OrganicCutState,
  SceneControllerHandle,
  ToolMode,
} from "../../types/editor"
import { withFirstHitOnly } from "../../three/meshBvh"
import { applyLiveClipPreview } from "../../three/clippingPreview"
import {
  addConnectorPreviewToGroup,
  addSplitPreviewPartsToGroup,
} from "./cutPreviewHelpers"
import { createGroupCsgSplitTask, packGeometry } from "../../three/groupCsgWorker"
import {
  buildOrganicCutterGeometry,
  buildOrganicPreviewPatchGeometry,
  classifyOrganicCutPieces,
  computeBestFitFrame,
  hasSelfIntersection2D,
  resampleClosedLoop3D,
} from "../../three/organicCutOps"
import {
  disposePreviewGeometries,
  FAST_CUT_PREVIEW_MIN_TRIS,
  previewSplitDenseMeshBySurface,
} from "../../three/fastCutPreview"
import { computeCurveAutoMarginMm } from "../../three/cutAutoMargin"
import {
  buildCutConnectorPreview,
  subscribeConnectorLivePreview,
} from "../../three/cutConnectors"
import {
  detectAutoLoopOnMesh,
  sliceMeshLoopClosestToPoint,
  type AutoLoopResult,
} from "../../three/autoLoopCut"
import { snapPointToHardEdge, traceSharpEdgeLoopNearPoint } from "../../three/hardEdgeSnap"
import {
  computeClosedPerimeter,
  resampleAndSnapClosedLoop,
  resampleSlicePolyline,
} from "../../three/curveSurfaceSnap"
import { createTouchTwoFingerHandoff } from "./touchTwoFingerHandoff"

export interface UseViewportOrganicCutOptions {
  toolMode: ToolMode
  cutToolMode: CutToolMode
  selectedIds: string[]
  organicCutState: OrganicCutState
  cutDeleteHover?: boolean
  onOrganicCutChange?: (
    updater: OrganicCutState | ((prev: OrganicCutState) => OrganicCutState)
  ) => void
  onSelfIntersectionChange?: (hasSelf: boolean) => void
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  cameraRef: React.MutableRefObject<{
    getCamera: () => THREE.Camera
    controls: OrbitControls
  } | null>
  requestViewportRender: () => void
  accent: string
  hitTestRef?: React.MutableRefObject<
    ((clientX: number, clientY: number, isTouch: boolean) => boolean) | null
  >
}

const CLICK_MOVE_TOL_PX = 5
const CLICK_MOVE_TOL_TOUCH_PX = 12
const HANDLE_PICK_RADIUS_PX = 11
const HANDLE_PICK_RADIUS_TOUCH_PX = 22
const SEGMENT_PICK_RADIUS_PX = 7
const SEGMENT_PICK_RADIUS_TOUCH_PX = 16
const TILT_STEP_RAD = (5 * Math.PI) / 180
const PREVIEW_DEBOUNCE_MS = 60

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

function loopSignature(state: OrganicCutState, meshUuid: string | null): string {
  if (!meshUuid || !state.closed || state.points.length < 3) return ""
  const ptsSig = state.points
    .map(
      (p) =>
        `${p.pos.x.toFixed(2)},${p.pos.y.toFixed(2)},${p.pos.z.toFixed(2)},${p.sharp ? 1 : 0}`
    )
    .join(";")
  return `${meshUuid}|${state.marginMm.toFixed(2)}|${state.flatnessPct.toFixed(1)}|${(state.edgeBendMm ?? 0).toFixed(2)}|${state.kerfMm.toFixed(3)}|${ptsSig}`
}

function isControlLoopSelfIntersecting(points: OrganicCutPoint[]): boolean {
  if (points.length < 4) return false
  const frame = computeBestFitFrame(points)
  const rel = new THREE.Vector3()
  const poly = points.map((p) => {
    rel.set(p.pos.x, p.pos.y, p.pos.z).sub(frame.origin)
    return new THREE.Vector2(rel.dot(frame.u), rel.dot(frame.v))
  })
  return hasSelfIntersection2D(poly)
}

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

function distToSegment2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax
  const aby = by - ay
  const lenSq = abx * abx + aby * aby
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay)
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq))
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby))
}

function computePixelWorldRadius(
  worldPt: THREE.Vector3,
  cam: THREE.Camera | null,
  viewportHeightPx: number,
  targetPx: number
): number {
  const h = Math.max(200, viewportHeightPx)
  if (!cam) return 0.5
  if (cam instanceof THREE.PerspectiveCamera) {
    const dist = cam.position.distanceTo(worldPt)
    const vFov = THREE.MathUtils.degToRad(cam.fov)
    const worldPerPx = (2 * dist * Math.tan(vFov * 0.5)) / h
    return Math.max(0.02, worldPerPx * targetPx)
  }
  if (cam instanceof THREE.OrthographicCamera) {
    const worldPerPx = (cam.top - cam.bottom) / (cam.zoom * h)
    return Math.max(0.02, worldPerPx * targetPx)
  }
  return 0.5
}

export function useViewportOrganicCut({
  toolMode,
  cutToolMode,
  selectedIds,
  organicCutState,
  cutDeleteHover = false,
  onOrganicCutChange,
  onSelfIntersectionChange,
  sceneRef,
  cameraRef,
  requestViewportRender,
  accent,
  hitTestRef,
}: UseViewportOrganicCutOptions) {
  const active =
    toolMode === "cut" && cutToolMode === "curve" && selectedIds.length === 1
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null

  const stateRef = React.useRef(organicCutState)
  stateRef.current = organicCutState
  const deleteHoverRef = React.useRef(cutDeleteHover)
  deleteHoverRef.current = cutDeleteHover
  const onChangeRef = React.useRef(onOrganicCutChange)
  onChangeRef.current = onOrganicCutChange
  const onSelfRef = React.useRef(onSelfIntersectionChange)
  onSelfRef.current = onSelfIntersectionChange
  const accentRef = React.useRef(accent)
  accentRef.current = accent

  const groupRef = React.useRef<THREE.Group | null>(null)
  const connectorGroupRef = React.useRef<THREE.Group | null>(null)
  const snapDotRef = React.useRef<THREE.Mesh | null>(null)
  const patchMeshRef = React.useRef<THREE.Mesh | null>(null)
  const hiddenMeshRef = React.useRef<THREE.Mesh | null>(null)

  // Cached exact Manifold split preview (sorted largest -> smallest)
  const exactPreviewRef = React.useRef<{
    sig: string
    parts: THREE.BufferGeometry[]
  } | null>(null)
  const previewTaskRef = React.useRef<{ cancel: () => void } | null>(null)
  const previewTimerRef = React.useRef<number | null>(null)
  const latestSigRef = React.useRef("")
  const pendingPreviewSigRef = React.useRef<string | null>(null)
  const lastPreviewDurationMsRef = React.useRef(80)
  const [previewNonce, setPreviewNonce] = React.useState(0)

  const autoLoopPreviewRef = React.useRef<AutoLoopResult | null>(null)
  const autoLoopCacheRef = React.useRef<{
    key: string
    result: AutoLoopResult | null
  } | null>(null)
  const tiltAngleRef = React.useRef(0)
  const hoveredPointIdxRef = React.useRef<number | null>(null)
  const snapHoverRef = React.useRef<{
    pos: THREE.Vector3
    isVertex: boolean
    snapped: boolean
  } | null>(null)
  const pointHistoryRef = React.useRef<
    Array<{ points: OrganicCutPoint[]; closed: boolean }>
  >([])
  const lastHoverMoveRef = React.useRef(0)
  const lastPointerClientRef = React.useRef<{ x: number; y: number } | null>(null)
  const lastSnapMoveRef = React.useRef(0)
  const slideRafRef = React.useRef<number | null>(null)
  const pendingSlidePtRef = React.useRef<{ x: number; y: number } | null>(null)
  const zoomRafRef = React.useRef<number | null>(null)
  const suppressContextMenuRef = React.useRef(false)
  const draggingRef = React.useRef<{
    pointerId: number
    pointIdx: number
    wasControlsEnabled: boolean
    startX: number
    startY: number
    isTouch: boolean
    hasDragged: boolean
    lastLocalPos: THREE.Vector3
  } | null>(null)
  const loopMovingRef = React.useRef<{
    pointerId: number
    wasControlsEnabled: boolean
    targetPointCount: number
    planeNormal: THREE.Vector3
    initialPerimeter: number
  } | null>(null)
  const pointerDownRef = React.useRef<{
    pointerId: number
    x: number
    y: number
    button: number
    altKey: boolean
    isTouch: boolean
  } | null>(null)

  const getTargetMesh = React.useCallback((): THREE.Mesh | null => {
    if (!selectedId) return null
    const st = sceneRef.current
    if (!st) return null
    const mesh = st.meshMap.get(selectedId)
    if (!mesh || !(mesh instanceof THREE.Mesh) || !mesh.geometry) return null
    mesh.updateMatrixWorld(true)
    return mesh
  }, [sceneRef, selectedId])

  const updateSnapDot = React.useCallback(() => {
    const st = sceneRef.current
    if (!st?.scene) return
    let dot = snapDotRef.current
    if (!dot) {
      const geo = new THREE.SphereGeometry(1, 10, 8)
      const mat = new THREE.MeshBasicMaterial({
        color: "#FBBF24",
        depthTest: false,
        transparent: true,
        opacity: 0.95,
      })
      dot = new THREE.Mesh(geo, mat)
      dot.name = "__organicCutSnapDot"
      dot.renderOrder = 69
      dot.visible = false
      st.scene.add(dot)
      snapDotRef.current = dot
    } else if (dot.parent !== st.scene) {
      st.scene.add(dot)
    }

    const snapHover = snapHoverRef.current
    const mesh = active ? getTargetMesh() : null
    if (!active || !mesh || !snapHover || autoLoopPreviewRef.current) {
      if (dot.visible) {
        dot.visible = false
        requestViewportRender()
      }
      return
    }
    const cam = cameraRef.current?.getCamera() ?? null
    const vh = st.renderer?.domElement?.clientHeight || 800
    const wp = snapHover.pos.clone().applyMatrix4(mesh.matrixWorld)
    const r = computePixelWorldRadius(
      wp,
      cam,
      vh,
      snapHover.snapped ? (snapHover.isVertex ? 3.8 : 3.0) : 3.8
    )
    dot.position.copy(wp)
    dot.scale.setScalar(r)
    const mat = dot.material as THREE.MeshBasicMaterial
    if (snapHover.snapped) {
      mat.color.set(snapHover.isVertex ? "#FBBF24" : "#FDE68A")
      mat.opacity = 0.95
    } else {
      mat.color.set("#22D3EE")
      mat.opacity = 0.55
    }
    dot.visible = true
    requestViewportRender()
  }, [active, cameraRef, getTargetMesh, requestViewportRender, sceneRef])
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
      cGroup.name = "__organicCutConnectorOverlay"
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
    const hideForAutoLoop = Boolean(
      autoLoopPreviewRef.current && autoLoopPreviewRef.current.rawLoop.length >= 3
    )
    if (
      !active ||
      !mesh ||
      !cur.closed ||
      cur.points.length < 3 ||
      !cfg ||
      cfg.type === "none" ||
      hideForAutoLoop
    ) {
      cGroup.visible = false
      requestViewportRender()
      return
    }

    const preview = buildCutConnectorPreview(
      cur.points,
      cfg,
      showTolerance,
      cur.flatnessPct,
      mesh.matrixWorld
    )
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
      group.name = "__organicCutOverlay"
      group.renderOrder = 50
      st.scene.add(group)
      groupRef.current = group
    } else if (group.parent !== st.scene) {
      st.scene.add(group)
    }

    disposeGroupChildren(group)
    patchMeshRef.current = null

    if (!active) {
      restoreHiddenMesh()
      group.visible = false
      onSelfRef.current?.(false)
      requestViewportRender()
      return
    }

    const mesh = getTargetMesh()
    if (!mesh) {
      restoreHiddenMesh()
      group.visible = false
      onSelfRef.current?.(false)
      requestViewportRender()
      return
    }

    group.visible = true
    const matW = mesh.matrixWorld
    const cam = cameraRef.current?.getCamera() ?? null
    const vh = st.renderer?.domElement?.clientHeight || 800
    const cur = stateRef.current
    const pts = cur.points
    const isDeleteHover = deleteHoverRef.current && pts.length >= 3

    const toWorld = (v: { x: number; y: number; z: number }) =>
      new THREE.Vector3(v.x, v.y, v.z).applyMatrix4(matW)

    const autoPreview = autoLoopPreviewRef.current
    const hideExistingForAutoLoop = Boolean(
      autoPreview && autoPreview.rawLoop.length >= 3
    )

    // Determine whether we have an up-to-date EXACT Manifold split for this loop
    const curSig = loopSignature(cur, mesh.geometry.uuid)
    const exact =
      !hideExistingForAutoLoop &&
      !draggingRef.current &&
      !loopMovingRef.current &&
      curSig !== "" &&
      exactPreviewRef.current?.sig === curSig &&
      exactPreviewRef.current.parts.length >= 2
        ? exactPreviewRef.current
        : null

    if (exact) {
      // Hide original uncut mesh and display the 100% REAL Manifold split pieces!
      if (hiddenMeshRef.current && hiddenMeshRef.current !== mesh) {
        hiddenMeshRef.current.userData.__hiddenByOrganicCut = false
        hiddenMeshRef.current.visible = true
      }
      applyLiveClipPreview(mesh, null)
      mesh.userData.__hiddenByOrganicCut = true
      mesh.visible = false
      hiddenMeshRef.current = mesh

      const matA = mesh.material as THREE.MeshStandardMaterial
      const discardMask = classifyOrganicCutPieces(
        exact.parts,
        pts,
        Boolean(cur.invertDeleteSide)
      )
      addSplitPreviewPartsToGroup(group, exact.parts, discardMask, matA, matW, isDeleteHover)
    } else {
      restoreHiddenMesh()
    }

    if (!hideExistingForAutoLoop) {
      // Crisp high-contrast control points with front/back depth distinction
      for (let i = 0; i < pts.length; i++) {
        const worldPos = toWorld(pts[i].pos)
        const isFirstCloseable = i === 0 && !cur.closed && pts.length >= 3
        const isSharp = Boolean(pts[i].sharp)
        const isHovered = hoveredPointIdxRef.current === i
        const color = isDeleteHover
          ? "#F87171"
          : isFirstCloseable
            ? "#4ADE80"
            : isHovered
              ? "#FACC15"
              : isSharp
                ? "#F59E0B"
                : "#22D3EE"
        const px = isHovered ? 6 : isFirstCloseable ? 5.5 : isSharp ? 5 : 4.5
        const r = computePixelWorldRadius(worldPos, cam, vh, px)

        const frontGeo = isSharp
          ? new THREE.OctahedronGeometry(r * 1.25, 0)
          : new THREE.SphereGeometry(r, 12, 10)
        const frontMat = new THREE.MeshBasicMaterial({
          color,
          depthTest: true,
        })
        const front = new THREE.Mesh(frontGeo, frontMat)
        front.position.copy(worldPos)
        front.renderOrder = 60
        group.add(front)

        const backGeo = isSharp
          ? new THREE.OctahedronGeometry(r * 1.05, 0)
          : new THREE.SphereGeometry(r * 0.85, 8, 6)
        const backMat = new THREE.MeshBasicMaterial({
          color,
          depthTest: false,
          transparent: true,
          opacity: 0.35,
        })
        const back = new THREE.Mesh(backGeo, backMat)
        back.position.copy(worldPos)
        back.renderOrder = 51
        group.add(back)
      }

      // Connecting curve line (front bright + occluded dimmed)
      if (pts.length >= 2) {
        const localCurvePts =
          cur.closed && pts.length >= 3
            ? (() => {
                const s = resampleClosedLoop3D(pts, 128)
                return [...s, s[0].clone()]
              })()
            : pts.map((p) => new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z))
        const worldCurvePts = localCurvePts.map((v) => v.applyMatrix4(matW))

        const lineColor = isDeleteHover ? "#F87171" : cur.closed ? "#38BDF8" : "#F8FAFC"

        const lineFrontGeo = new THREE.BufferGeometry().setFromPoints(worldCurvePts)
        const lineFrontMat = new THREE.LineBasicMaterial({
          color: lineColor,
          depthTest: true,
        })
        const lineFront = new THREE.Line(lineFrontGeo, lineFrontMat)
        lineFront.renderOrder = 56
        group.add(lineFront)

        const lineBackGeo = new THREE.BufferGeometry().setFromPoints(worldCurvePts)
        const lineBackMat = new THREE.LineBasicMaterial({
          color: lineColor,
          depthTest: false,
          transparent: true,
          opacity: 0.55,
        })
        const lineBack = new THREE.Line(lineBackGeo, lineBackMat)
        lineBack.renderOrder = 50
        group.add(lineBack)
      }

      // Translucent cutting collar disc (also acts as the drag handle for sliding!)
      let hasSelf = false
      if (pts.length >= 3) {
        const preview = buildOrganicPreviewPatchGeometry(pts, {
          marginMm: cur.marginMm,
          flatnessPct: cur.flatnessPct,
          kerfMm: cur.kerfMm,
          edgeBendMm: cur.edgeBendMm ?? 0,
        })
        if (preview) {
          hasSelf = preview.hasSelfIntersection
          preview.geometry.applyMatrix4(matW)
          const patchMat = new THREE.MeshBasicMaterial({
            color: isDeleteHover || hasSelf ? "#EF4444" : "#38BDF8",
            transparent: true,
            opacity: exact ? 0.14 : cur.closed ? (hasSelf ? 0.42 : 0.30) : 0.16,
            side: THREE.DoubleSide,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4,
          })
          const patchMesh = new THREE.Mesh(preview.geometry, patchMat)
          patchMesh.userData = { organicPatchDrag: true }
          patchMesh.renderOrder = 52
          group.add(patchMesh)
          patchMeshRef.current = patchMesh

          if (cur.closed && !hasSelf) {
            const patchXrayMat = new THREE.MeshBasicMaterial({
              color: isDeleteHover ? "#EF4444" : "#38BDF8",
              transparent: true,
              opacity: 0.14,
              side: THREE.DoubleSide,
              depthTest: false,
              depthWrite: false,
            })
            const patchXrayMesh = new THREE.Mesh(preview.geometry, patchXrayMat)
            patchXrayMesh.userData = { sharedGeometry: true }
            patchXrayMesh.renderOrder = 51
            patchXrayMesh.raycast = () => {}
            group.add(patchXrayMesh)
          }

          if (cur.closed || isDeleteHover) {
            const rimPts = [
              ...preview.outerLoop3D,
              preview.outerLoop3D[0].clone(),
            ].map((v) => v.applyMatrix4(matW))
            const rimGeo = new THREE.BufferGeometry().setFromPoints(rimPts)
            const rimMat = new THREE.LineBasicMaterial({
              color:
                isDeleteHover || hasSelf
                  ? "#FCA5A5"
                  : accentRef.current || "#38BDF8",
              transparent: true,
              opacity: 0.85,
              depthTest: true,
            })
            const rimLine = new THREE.Line(rimGeo, rimMat)
            rimLine.renderOrder = 57
            group.add(rimLine)
          }
        }
      }
      onSelfRef.current?.(hasSelf)
    }

    // Live Alt+Hover / Loop-mode auto-loop preview
    if (autoPreview && autoPreview.rawLoop.length >= 3) {
      const loopPts = [...autoPreview.rawLoop, autoPreview.rawLoop[0].clone()].map((v) =>
        v.clone().applyMatrix4(matW)
      )
      const geoF = new THREE.BufferGeometry().setFromPoints(loopPts)
      const matF = new THREE.LineBasicMaterial({
        color: "#22D3EE",
        depthTest: true,
      })
      const lineF = new THREE.Line(geoF, matF)
      lineF.renderOrder = 70
      group.add(lineF)

      const geoB = new THREE.BufferGeometry().setFromPoints(loopPts)
      const matB = new THREE.LineBasicMaterial({
        color: "#22D3EE",
        depthTest: false,
        transparent: true,
        opacity: 0.35,
      })
      const lineB = new THREE.Line(geoB, matB)
      lineB.renderOrder = 68
      group.add(lineB)

      for (const ap of autoPreview.points) {
        const wp = toWorld(ap.pos)
        const dr = computePixelWorldRadius(wp, cam, vh, 2.5)
        const sg = new THREE.SphereGeometry(dr, 8, 6)
        const sm = new THREE.MeshBasicMaterial({
          color: "#67E8F9",
          depthTest: true,
        })
        const dot = new THREE.Mesh(sg, sm)
        dot.position.copy(wp)
        dot.renderOrder = 71
        group.add(dot)
      }
    }

    updateSnapDot()
    rebuildConnectorPreview()
    requestViewportRender()
  }, [active, cameraRef, getTargetMesh, rebuildConnectorPreview, requestViewportRender, restoreHiddenMesh, sceneRef, updateSnapDot])

  // Debounced background Manifold CSG preview whenever loop shape/margin/edgeBend changes
  const currentMeshUuid = active ? getTargetMesh()?.geometry.uuid ?? null : null
  const currentSig = active ? loopSignature(organicCutState, currentMeshUuid) : ""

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

    // Immediately show live disc/curve while waiting for worker result
    rebuildVisuals()

    const meshForDebounce = getTargetMesh()
    const posAttr = meshForDebounce?.geometry.getAttribute("position")
    const meshTriCount = meshForDebounce?.geometry.index
      ? Math.floor(meshForDebounce.geometry.index.count / 3)
      : posAttr
        ? Math.floor(posAttr.count / 3)
        : 0
    const useFastPreview = meshTriCount >= FAST_CUT_PREVIEW_MIN_TRIS
    const debounceMs = useFastPreview
      ? 40
      : lastPreviewDurationMsRef.current > 400
        ? Math.min(260, Math.round(lastPreviewDurationMsRef.current * 0.4))
        : PREVIEW_DEBOUNCE_MS

    const runWorkerPreview = (targetSig: string) => {
      if (draggingRef.current || loopMovingRef.current) return
      const mesh = getTargetMesh()
      const cur = stateRef.current
      if (!mesh || !cur.closed || cur.points.length < 3) return
      if (loopSignature(cur, mesh.geometry.uuid) !== targetSig) return

      const built = buildOrganicCutterGeometry(cur.points, {
        marginMm: cur.marginMm,
        flatnessPct: cur.flatnessPct,
        kerfMm: cur.kerfMm,
        edgeBendMm: cur.edgeBendMm ?? 0,
        curveSamples: 40,
        subdivisions: 1,
      })
      if (!built) return

      const startedAt = performance.now()
      const task = createGroupCsgSplitTask({
        type: "subtractSplit",
        solid: packGeometry(mesh.geometry),
        hole: packGeometry(built.geometry),
      })
      built.geometry.dispose()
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
          lastPreviewDurationMsRef.current = performance.now() - startedAt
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
            console.warn("[Addhole Curve Cut preview]", err)
          }
          finish()
        })
    }

    previewTimerRef.current = window.setTimeout(() => {
      previewTimerRef.current = null
      if (draggingRef.current || loopMovingRef.current) return
      const mesh = getTargetMesh()
      const cur = stateRef.current
      if (!mesh || !cur.closed || cur.points.length < 3) return
      if (loopSignature(cur, mesh.geometry.uuid) !== currentSig) return

      if (useFastPreview) {
        const patch = buildOrganicPreviewPatchGeometry(cur.points, {
          marginMm: cur.marginMm,
          flatnessPct: cur.flatnessPct,
          kerfMm: cur.kerfMm,
          edgeBendMm: cur.edgeBendMm ?? 0,
          curveSamples: 40,
          subdivisions: 1,
        })
        if (!patch) return
        const fastParts = previewSplitDenseMeshBySurface(
          mesh.geometry,
          patch.geometry
        )
        patch.geometry.dispose()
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
  }, [active, currentSig, previewNonce, getTargetMesh, rebuildVisuals, restoreHiddenMesh])

  React.useEffect(() => {
    if (organicCutState.points.length === 0) {
      pointHistoryRef.current = []
    }
    rebuildVisuals()
  }, [
    rebuildVisuals,
    organicCutState.points,
    organicCutState.closed,
    organicCutState.marginMm,
    organicCutState.flatnessPct,
    organicCutState.kerfMm,
    organicCutState.edgeBendMm,
    organicCutState.invertDeleteSide,
    cutDeleteHover,
    accent,
  ])

  React.useEffect(() => {
    rebuildConnectorPreview()
  }, [
    rebuildConnectorPreview,
    active,
    organicCutState.points,
    organicCutState.closed,
    organicCutState.flatnessPct,
    organicCutState.connector,
  ])

  React.useEffect(() => {
    if (!active) return
    return subscribeConnectorLivePreview((cfg, showTolerance) =>
      rebuildConnectorPreview(cfg, showTolerance)
    )
  }, [active, rebuildConnectorPreview])

  React.useEffect(() => {
    if (!active) {
      autoLoopPreviewRef.current = null
      autoLoopCacheRef.current = null
      tiltAngleRef.current = 0
      hoveredPointIdxRef.current = null
      snapHoverRef.current = null
      pointHistoryRef.current = []
      return
    }
    const st = sceneRef.current
    const dom = st?.renderer?.domElement
    if (!dom) return

    const raycaster = new THREE.Raycaster()
    const ndc = new THREE.Vector2()

    const raycastTarget = (
      clientX: number,
      clientY: number,
      enableEdgeSnap = true,
      referenceLocalPos?: THREE.Vector3
    ) => {
      const mesh = getTargetMesh()
      const cam = cameraRef.current?.getCamera()
      if (!mesh || !cam) return null
      const rect = dom.getBoundingClientRect()
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(ndc, cam)
      const invWorld = mesh.matrixWorld.clone().invert()
      const wasVis = mesh.visible
      mesh.visible = true
      let hit: THREE.Intersection | null = null
      if (referenceLocalPos) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        const prevSides = mats.map((m) => m.side)
        for (const m of mats) m.side = THREE.DoubleSide
        let hits: THREE.Intersection[] = []
        try {
          hits = raycaster.intersectObject(mesh, false)
        } finally {
          for (let i = 0; i < mats.length; i++) mats[i].side = prevSides[i]
          mesh.visible = wasVis
        }
        let bestDistSq = Infinity
        const tmpLocal = new THREE.Vector3()
        for (let i = 0; i < hits.length; i++) {
          tmpLocal.copy(hits[i].point).applyMatrix4(invWorld)
          const dSq = tmpLocal.distanceToSquared(referenceLocalPos)
          if (dSq < bestDistSq) {
            bestDistSq = dSq
            hit = hits[i]
          }
        }
      } else {
        const hits = withFirstHitOnly(raycaster, () =>
          raycaster.intersectObject(mesh, false)
        )
        mesh.visible = wasVis
        hit = hits[0] ?? null
      }
      if (!hit) return null
      let localPos = hit.point.clone().applyMatrix4(invWorld)
      const normalMat = new THREE.Matrix3().getNormalMatrix(invWorld)
      const localNormal = (hit.face?.normal ?? new THREE.Vector3(0, 0, 1))
        .clone()
        .applyNormalMatrix(normalMat)
        .normalize()
      let snapped = false
      let isVertex = false
      if (enableEdgeSnap) {
        const snapWorld = computePixelWorldRadius(
          hit.point,
          cam,
          rect.height || 800,
          4
        )
        const s = new THREE.Vector3()
        mesh.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s)
        const avgScale = Math.max(
          1e-4,
          (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3
        )
        const snapRes = snapPointToHardEdge(
          mesh.geometry,
          localPos,
          snapWorld / avgScale
        )
        if (snapRes.snapped) {
          localPos = snapRes.localPos
          snapped = true
          isVertex = snapRes.isVertex
        }
      }
      return {
        mesh,
        localPos,
        localNormal,
        faceIndex: hit.faceIndex ?? -1,
        snapped,
        isVertex,
      }
    }

    const sampledLoopCache = new WeakMap<OrganicCutPoint[], THREE.Vector3[]>()
    const getSampledLoop = (pts: OrganicCutPoint[]): THREE.Vector3[] => {
      let cached = sampledLoopCache.get(pts)
      if (!cached) {
        cached = resampleClosedLoop3D(pts, 36)
        sampledLoopCache.set(pts, cached)
      }
      return cached
    }

    const findNearestPointIdx = (
      clientX: number,
      clientY: number,
      isTouch = false,
      cachedRect?: DOMRect
    ): number | null => {
      const mesh = getTargetMesh()
      const cam = cameraRef.current?.getCamera()
      if (!mesh || !cam) return null
      const rect = cachedRect ?? dom.getBoundingClientRect()
      const sx = clientX - rect.left
      const sy = clientY - rect.top
      const worldV = new THREE.Vector3()
      let bestIdx: number | null = null
      let bestDist = isTouch ? HANDLE_PICK_RADIUS_TOUCH_PX : HANDLE_PICK_RADIUS_PX
      const pts = stateRef.current.points
      for (let i = 0; i < pts.length; i++) {
        worldV
          .set(pts[i].pos.x, pts[i].pos.y, pts[i].pos.z)
          .applyMatrix4(mesh.matrixWorld)
        const sc = projectToScreen(worldV, cam, rect)
        if (!sc) continue
        const d = Math.hypot(sx - sc.x, sy - sc.y)
        if (d < bestDist) {
          bestDist = d
          bestIdx = i
        }
      }
      return bestIdx
    }

    const isOverCuttingPatch = (
      clientX: number,
      clientY: number,
      cachedRect?: DOMRect
    ): boolean => {
      const patch = patchMeshRef.current
      const cam = cameraRef.current?.getCamera()
      if (!patch || !cam || !stateRef.current.closed) return false
      const rect = cachedRect ?? dom.getBoundingClientRect()
      ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1
      ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1
      raycaster.setFromCamera(ndc, cam)
      const hits = raycaster.intersectObject(patch, false)
      return hits.length > 0
    }

    const isNearSmoothedLoop = (
      clientX: number,
      clientY: number,
      isTouch = false,
      cachedRect?: DOMRect
    ): boolean => {
      const mesh = getTargetMesh()
      const cam = cameraRef.current?.getCamera()
      const cur = stateRef.current
      if (!mesh || !cam || !cur.closed || cur.points.length < 3) return false
      const rect = cachedRect ?? dom.getBoundingClientRect()
      const sx = clientX - rect.left
      const sy = clientY - rect.top
      const hitRadius = isTouch ? 24 : 14
      const sampled = getSampledLoop(cur.points)
      for (let i = 0; i < sampled.length; i++) {
        const a = sampled[i].clone().applyMatrix4(mesh.matrixWorld)
        const b = sampled[(i + 1) % sampled.length]
          .clone()
          .applyMatrix4(mesh.matrixWorld)
        const sa = projectToScreen(a, cam, rect)
        const sb = projectToScreen(b, cam, rect)
        if (!sa || !sb) continue
        if (distToSegment2D(sx, sy, sa.x, sa.y, sb.x, sb.y) < hitRadius) return true
      }
      return false
    }

    if (hitTestRef) {
      hitTestRef.current = (clientX: number, clientY: number, isTouch: boolean) => {
        const rect = dom.getBoundingClientRect()
        if (findNearestPointIdx(clientX, clientY, isTouch, rect) !== null) return true
        return isNearSmoothedLoop(clientX, clientY, isTouch, rect)
      }
    }

    const findNearestSegmentInsertIdx = (
      clientX: number,
      clientY: number,
      isTouch = false
    ): number | null => {
      const mesh = getTargetMesh()
      const cam = cameraRef.current?.getCamera()
      const cur = stateRef.current
      if (!mesh || !cam || cur.points.length < 2) return null
      const rect = dom.getBoundingClientRect()
      const sx = clientX - rect.left
      const sy = clientY - rect.top
      const a = new THREE.Vector3()
      const b = new THREE.Vector3()
      const segCount = cur.closed ? cur.points.length : cur.points.length - 1
      let bestInsert: number | null = null
      let bestDist = isTouch ? SEGMENT_PICK_RADIUS_TOUCH_PX : SEGMENT_PICK_RADIUS_PX
      for (let i = 0; i < segCount; i++) {
        const j = (i + 1) % cur.points.length
        a.set(
          cur.points[i].pos.x,
          cur.points[i].pos.y,
          cur.points[i].pos.z
        ).applyMatrix4(mesh.matrixWorld)
        b.set(
          cur.points[j].pos.x,
          cur.points[j].pos.y,
          cur.points[j].pos.z
        ).applyMatrix4(mesh.matrixWorld)
        const sa = projectToScreen(a, cam, rect)
        const sb = projectToScreen(b, cam, rect)
        if (!sa || !sb) continue
        const d = distToSegment2D(sx, sy, sa.x, sa.y, sb.x, sb.y)
        if (d < bestDist) {
          bestDist = d
          bestInsert = i + 1
        }
      }
      return bestInsert
    }

    const updateAutoLoopHover = (
      clientX: number,
      clientY: number,
      force = false,
      lockHorizontal = false
    ) => {
      const targetMesh = getTargetMesh()
      const triCount = targetMesh?.geometry.index
        ? Math.floor(targetMesh.geometry.index.count / 3)
        : Math.floor((targetMesh?.geometry.getAttribute("position")?.count ?? 0) / 3)
      const minIntervalMs =
        triCount > 100_000 ? 140 : triCount > 40_000 ? 80 : 30
      const now = performance.now()
      if (!force && now - lastHoverMoveRef.current < minIntervalMs) return
      lastHoverMoveRef.current = now

      const hit = raycastTarget(clientX, clientY, false)
      if (!hit) {
        if (autoLoopPreviewRef.current) {
          autoLoopPreviewRef.current = null
          rebuildVisuals()
        }
        return
      }

      const tiltKey = Math.round(tiltAngleRef.current / TILT_STEP_RAD)
      const ptCount = stateRef.current.autoLoopPoints
      // Quantize hit position (0.5 mm) so moving along large low-poly triangles updates the loop smoothly
      const qx = Math.round(hit.localPos.x * 2)
      const qy = Math.round(hit.localPos.y * 2)
      const qz = Math.round(hit.localPos.z * 2)
      const lockKey = lockHorizontal ? "H" : "A"
      const cacheKey = `${hit.mesh.uuid}:${hit.faceIndex}:${qx},${qy},${qz}:${tiltKey}:${ptCount}:${lockKey}`
      if (!force && autoLoopCacheRef.current?.key === cacheKey) {
        if (autoLoopPreviewRef.current !== autoLoopCacheRef.current.result) {
          autoLoopPreviewRef.current = autoLoopCacheRef.current.result
          rebuildVisuals()
        }
        return
      }

      // Compute world-Z horizontal axis in mesh local space when Shift is held
      let forcedNormalLocal: THREE.Vector3 | undefined
      if (lockHorizontal) {
        const invRot = new THREE.Quaternion()
        hit.mesh.matrixWorld.decompose(new THREE.Vector3(), invRot, new THREE.Vector3())
        invRot.invert()
        forcedNormalLocal = new THREE.Vector3(0, 0, 1).applyQuaternion(invRot).normalize()
      }

      // 1. If hovering right near a sharp crease (like a neck/collar seam) and not manually tilted/locked,
      //    trace the exact dihedral-aware sharp-edge loop in 1 click!
      //    Use a tight 4 px radius so low-poly flat faces prefer cross-section auto-loop over side creases.
      let detected: AutoLoopResult | null = null
      if (tiltKey === 0 && !lockHorizontal) {
        const cam = cameraRef.current?.getCamera() ?? null
        const vh = dom.getBoundingClientRect().height || 800
        const worldHit = hit.localPos.clone().applyMatrix4(hit.mesh.matrixWorld)
        const snapWorld = computePixelWorldRadius(worldHit, cam, vh, 4)
        const s = new THREE.Vector3()
        hit.mesh.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s)
        const avgScale = Math.max(
          1e-4,
          (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3
        )
        const crease = traceSharpEdgeLoopNearPoint(
          hit.mesh.geometry,
          hit.localPos,
          snapWorld / avgScale
        )
        if (crease && crease.loopPoints.length >= 4) {
          const poly = crease.loopPoints
          const cumLen: number[] = [0]
          let total = 0
          for (let i = 0; i < poly.length; i++) {
            total += poly[i].distanceTo(poly[(i + 1) % poly.length])
            cumLen.push(total)
          }
          if (total > 1e-4) {
            const pts: OrganicCutPoint[] = []
            let segIdx = 0
            for (let k = 0; k < ptCount; k++) {
              const targetDist = (k / ptCount) * total
              while (segIdx < poly.length - 1 && cumLen[segIdx + 1] < targetDist) {
                segIdx++
              }
              const segStart = cumLen[segIdx]
              const segLen = Math.max(1e-8, cumLen[segIdx + 1] - segStart)
              const t = Math.max(0, Math.min(1, (targetDist - segStart) / segLen))
              const p = poly[segIdx].clone().lerp(poly[(segIdx + 1) % poly.length], t)
              pts.push({
                pos: { x: p.x, y: p.y, z: p.z },
                normal: {
                  x: crease.normal.x,
                  y: crease.normal.y,
                  z: crease.normal.z,
                },
              })
            }
            detected = {
              points: pts,
              rawLoop: poly,
              perimeterMm: total,
              bestAngleRad: 0,
              planeNormal: crease.normal,
              isClosed: true,
            }
          }
        }
      }

      // 2. Clean stateless cross-section auto-loop (same rock-solid logic before & after placing!)
      if (!detected) {
        detected = detectAutoLoopOnMesh(
          hit.mesh.geometry,
          hit.localPos,
          hit.localNormal,
          {
            targetPoints: ptCount,
            tiltAngleRad: tiltAngleRef.current,
            forcedNormalLocal,
          }
        )
      }
      autoLoopCacheRef.current = { key: cacheKey, result: detected }
      autoLoopPreviewRef.current = detected
      rebuildVisuals()
    }

    const releaseControls = () => {
      const controls = cameraRef.current?.controls
      if (draggingRef.current) {
        if (controls) controls.enabled = draggingRef.current.wasControlsEnabled
        draggingRef.current = null
      }
      if (loopMovingRef.current) {
        if (controls) controls.enabled = loopMovingRef.current.wasControlsEnabled
        loopMovingRef.current = null
      }
      dom.style.cursor = "crosshair"
    }

    const pushHistory = (prev: OrganicCutState) => {
      pointHistoryRef.current.push({
        points: prev.points.map((p) => ({
          ...p,
          pos: { ...p.pos },
          normal: { ...p.normal },
        })),
        closed: prev.closed,
      })
      if (pointHistoryRef.current.length > 50) {
        pointHistoryRef.current.shift()
      }
    }

    const undoCurvePoint = (): boolean => {
      if (stateRef.current.points.length === 0) {
        pointHistoryRef.current = []
        return false
      }
      if (pointHistoryRef.current.length > 0) {
        const snap = pointHistoryRef.current.pop()!
        onChangeRef.current?.((prev) => ({
          ...prev,
          points: snap.points,
          closed: snap.closed,
        }))
        return true
      }
      onChangeRef.current?.((prev) => {
        const nextPts = prev.points.slice(0, -1)
        return {
          ...prev,
          points: nextPts,
          closed: prev.closed && nextPts.length >= 3,
        }
      })
      return true
    }

    const touchHandoff = createTouchTwoFingerHandoff(dom, () => ({
      camera: cameraRef.current?.getCamera(),
      controls: cameraRef.current?.controls,
    }))

    const onPointerDown = (e: PointerEvent) => {
      const isTouch = e.pointerType === "touch"
      if (touchHandoff.onPointerDown(e)) {
        // Two-finger pinch/zoom/pan: release cut interaction and keep pan/zoom smooth
        pointerDownRef.current = null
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

      const isPrimaryBtn = isTouch || e.button === 0
      pointerDownRef.current = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        button: e.button,
        altKey: e.altKey,
        isTouch,
      }

      const isLoopMode = stateRef.current.selectionMode === "loop"

      // Drag existing control point in either mode
      if (isPrimaryBtn && !e.altKey) {
        const hitIdx = findNearestPointIdx(e.clientX, e.clientY, isTouch)
        if (hitIdx !== null) {
          const controls = cameraRef.current?.controls
          const startPt = stateRef.current.points[hitIdx]
          draggingRef.current = {
            pointerId: e.pointerId,
            pointIdx: hitIdx,
            wasControlsEnabled: controls ? controls.enabled : true,
            startX: e.clientX,
            startY: e.clientY,
            isTouch,
            hasDragged: false,
            lastLocalPos: new THREE.Vector3(startPt.pos.x, startPt.pos.y, startPt.pos.z),
          }
          pushHistory(stateRef.current)
          if (controls) controls.enabled = false
          if (isTouch) touchHandoff.markFirstPointerBlocked()
          e.stopPropagation()
          return
        }
      }

      // Dragging the placed loop uses the exact same clean stateless detectAutoLoopOnMesh
      // as hovering before placing — never drifts, never self-intersects, follows bends!
      if (
        isPrimaryBtn &&
        !e.altKey &&
        stateRef.current.closed &&
        stateRef.current.points.length >= 3
      ) {
        const hitLoop =
          isOverCuttingPatch(e.clientX, e.clientY) ||
          isNearSmoothedLoop(e.clientX, e.clientY, isTouch)
        const mesh = getTargetMesh()
        if (hitLoop && mesh) {
          const controls = cameraRef.current?.controls
          const curPts = stateRef.current.points
          const frame = computeBestFitFrame(curPts)
          pushHistory(stateRef.current)
          loopMovingRef.current = {
            pointerId: e.pointerId,
            wasControlsEnabled: controls ? controls.enabled : true,
            targetPointCount: Math.max(4, curPts.length),
            planeNormal: frame.normal.clone().normalize(),
            initialPerimeter: computeClosedPerimeter(curPts),
          }
          if (controls) controls.enabled = false
          if (isTouch) touchHandoff.markFirstPointerBlocked()
          dom.style.cursor = "move"
          e.stopPropagation()
          return
        }
      }

      if (isPrimaryBtn && (e.altKey || isLoopMode)) {
        const hit = raycastTarget(e.clientX, e.clientY, false)
        if (hit) {
          updateAutoLoopHover(e.clientX, e.clientY, true, e.shiftKey)
          const loop = autoLoopPreviewRef.current
          if (loop && loop.points.length >= 3) {
            const mesh = getTargetMesh()
            const autoMargin = mesh ? computeCurveAutoMarginMm(mesh, loop.points) : null
            onChangeRef.current?.((prev) => {
              pushHistory(prev)
              return {
                ...prev,
                points: loop.points,
                closed: true,
                ...(autoMargin !== null ? { marginMm: autoMargin } : {}),
              }
            })
            autoLoopPreviewRef.current = null
            pointerDownRef.current = null
            setPreviewNonce((n) => n + 1)
            rebuildVisuals()
          }
          if (isTouch) touchHandoff.markFirstPointerBlocked()
          e.stopPropagation()
        }
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      const isTouch = e.pointerType === "touch"
      touchHandoff.onPointerMove(e)
      if (isTouch && touchHandoff.isTwoFingerActive()) {
        return
      }
      if (
        !isTouch &&
        (draggingRef.current || loopMovingRef.current) &&
        e.buttons === 0
      ) {
        releaseControls()
      }

      if (loopMovingRef.current) {
        if (e.pointerId !== loopMovingRef.current.pointerId) return
        pendingSlidePtRef.current = { x: e.clientX, y: e.clientY }
        if (slideRafRef.current === null) {
          slideRafRef.current = requestAnimationFrame(() => {
            slideRafRef.current = null
            const pt = pendingSlidePtRef.current
            pendingSlidePtRef.current = null
            const activeMove = loopMovingRef.current
            const curMesh = getTargetMesh()
            if (!activeMove || !curMesh || !pt) return
            const hit = raycastTarget(pt.x, pt.y, false)
            if (!hit) return
            // Prefer stateless auto-loop so sliding follows bends (e.g. elbow/arm/neck).
            let nextPoints: OrganicCutPoint[] | null = null
            const autoLoop = detectAutoLoopOnMesh(
              curMesh.geometry,
              hit.localPos,
              hit.localNormal,
              { targetPoints: activeMove.targetPointCount }
            )
            const autoValid =
              autoLoop &&
              autoLoop.points.length >= 3 &&
              !isControlLoopSelfIntersecting(autoLoop.points) &&
              Math.abs(autoLoop.planeNormal.dot(activeMove.planeNormal)) >= 0.78 &&
              (activeMove.initialPerimeter <= 1e-4 ||
                (autoLoop.perimeterMm >= activeMove.initialPerimeter * 0.45 &&
                  autoLoop.perimeterMm <= activeMove.initialPerimeter * 2.2))

            if (autoValid && autoLoop) {
              nextPoints = autoLoop.points
              activeMove.planeNormal.copy(autoLoop.planeNormal).normalize()
            } else {
              // Fallback near edges/bevels: slice parallel to the current loop plane
              // instead of collapsing into a tiny corner sliver.
              const slice = sliceMeshLoopClosestToPoint(
                curMesh.geometry,
                hit.localPos,
                activeMove.planeNormal
              )
              if (
                slice &&
                slice.isClosed &&
                slice.points.length >= 3 &&
                (activeMove.initialPerimeter <= 1e-4 ||
                  (slice.perimeter >= activeMove.initialPerimeter * 0.25 &&
                    slice.perimeter <= activeMove.initialPerimeter * 1.8))
              ) {
                const candidate = resampleSlicePolyline(
                  slice.points,
                  activeMove.targetPointCount,
                  activeMove.planeNormal
                )
                if (
                  candidate.length >= 3 &&
                  !isControlLoopSelfIntersecting(candidate)
                ) {
                  nextPoints = candidate
                }
              }
            }
            if (!nextPoints) return
            onChangeRef.current?.((prev) => ({
              ...prev,
              points: nextPoints!,
              closed: true,
            }))
          })
        }
        e.stopPropagation()
        return
      }

      if (draggingRef.current) {
        if (e.pointerId !== draggingRef.current.pointerId) return
        const drag = draggingRef.current
        const dragTol = drag.isTouch ? 8 : 4
        if (!drag.hasDragged && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > dragTol) {
          drag.hasDragged = true
        }
        const hit = raycastTarget(e.clientX, e.clientY, true, drag.lastLocalPos)
        if (hit) {
          drag.lastLocalPos.copy(hit.localPos)
          const idx = drag.pointIdx
          onChangeRef.current?.((prev) => {
            if (idx < 0 || idx >= prev.points.length) return prev
            const nextPts = prev.points.slice()
            nextPts[idx] = {
              ...nextPts[idx],
              pos: { x: hit.localPos.x, y: hit.localPos.y, z: hit.localPos.z },
              normal: {
                x: hit.localNormal.x,
                y: hit.localNormal.y,
                z: hit.localNormal.z,
              },
            }
            return { ...prev, points: nextPts }
          })
        }
        e.stopPropagation()
        return
      }

      if (isTouch) return
      lastPointerClientRef.current = { x: e.clientX, y: e.clientY }

      const moveRect = dom.getBoundingClientRect()
      const hIdx = findNearestPointIdx(e.clientX, e.clientY, false, moveRect)
      const hasPlacedLoop =
        stateRef.current.closed && stateRef.current.points.length >= 3
      if (
        e.altKey ||
        (stateRef.current.selectionMode === "loop" &&
          !hasPlacedLoop &&
          hIdx === null)
      ) {
        if (snapHoverRef.current) snapHoverRef.current = null
        updateAutoLoopHover(e.clientX, e.clientY, false, e.shiftKey)
        return
      }

      if (autoLoopPreviewRef.current) {
        autoLoopPreviewRef.current = null
        rebuildVisuals()
      }

      const overLoop =
        hIdx === null &&
        stateRef.current.closed &&
        stateRef.current.points.length >= 3 &&
        (isOverCuttingPatch(e.clientX, e.clientY, moveRect) ||
          isNearSmoothedLoop(e.clientX, e.clientY, false, moveRect))
      let needsRebuild = false
      const isFirstCloseable =
        hIdx === 0 &&
        !stateRef.current.closed &&
        stateRef.current.points.length >= 3
      const desiredCursor =
        hIdx !== null
          ? isFirstCloseable
            ? "pointer"
            : "move"
          : overLoop
            ? "move"
            : "crosshair"
      if (dom.style.cursor !== desiredCursor) {
        dom.style.cursor = desiredCursor
      }
      if (hIdx !== hoveredPointIdxRef.current) {
        hoveredPointIdxRef.current = hIdx
        needsRebuild = true
      }

      if (hIdx === null && !overLoop && e.buttons === 0) {
        const now = performance.now()
        if (now - lastSnapMoveRef.current >= 30) {
          lastSnapMoveRef.current = now
          const hit = raycastTarget(e.clientX, e.clientY, true)
          const nextSnap = hit
            ? { pos: hit.localPos, isVertex: hit.isVertex, snapped: hit.snapped }
            : null
          const prevSnap = snapHoverRef.current
          if (
            Boolean(nextSnap) !== Boolean(prevSnap) ||
            (nextSnap &&
              prevSnap &&
              (nextSnap.snapped !== prevSnap.snapped ||
                nextSnap.isVertex !== prevSnap.isVertex ||
                nextSnap.pos.distanceToSquared(prevSnap.pos) > 1e-4))
          ) {
            snapHoverRef.current = nextSnap
            updateSnapDot()
          }
        }
      } else if (snapHoverRef.current) {
        snapHoverRef.current = null
        updateSnapDot()
      }

      if (needsRebuild) rebuildVisuals()
    }

    const onPointerUp = (e: PointerEvent) => {
      const isTouch = e.pointerType === "touch"
      if (touchHandoff.onPointerEnd(e)) {
        pointerDownRef.current = null
        releaseControls()
        return
      }
      const down = pointerDownRef.current
      if (down && down.pointerId === e.pointerId) {
        pointerDownRef.current = null
      }

      const moved = down && down.pointerId === e.pointerId
        ? Math.hypot(e.clientX - down.x, e.clientY - down.y)
        : Infinity
      const clickTol = isTouch ? CLICK_MOVE_TOL_TOUCH_PX : CLICK_MOVE_TOL_PX
      const wasClick = down !== null && down.pointerId === e.pointerId && moved <= clickTol

      if (loopMovingRef.current) {
        if (e.pointerId !== loopMovingRef.current.pointerId) return
        releaseControls()
        setPreviewNonce((n) => n + 1)
        rebuildVisuals()
        e.stopPropagation()
        return
      }

      if (draggingRef.current) {
        if (e.pointerId !== draggingRef.current.pointerId) return
        const draggedIdx = draggingRef.current.pointIdx
        const hasDragged = draggingRef.current.hasDragged
        releaseControls()
        if (
          wasClick &&
          !hasDragged &&
          draggedIdx === 0 &&
          !stateRef.current.closed &&
          stateRef.current.points.length >= 3
        ) {
          const mesh = getTargetMesh()
          const autoMargin = mesh
            ? computeCurveAutoMarginMm(mesh, stateRef.current.points)
            : null
          onChangeRef.current?.((prev) => ({
            ...prev,
            closed: true,
            ...(autoMargin !== null ? { marginMm: autoMargin } : {}),
          }))
        } else if (wasClick && !hasDragged && stateRef.current.points.length >= 3) {
          // Click on a control point toggles between smooth curve and sharp corner
          onChangeRef.current?.((prev) => {
            pushHistory(prev)
            const nextPts = prev.points.map((p, idx) =>
              idx === draggedIdx ? { ...p, sharp: !p.sharp } : p
            )
            return { ...prev, points: nextPts }
          })
        }
        setPreviewNonce((n) => n + 1)
        rebuildVisuals()
        e.stopPropagation()
        return
      }

      if (!wasClick) return

      if (e.button === 2) {
        const hitIdx = findNearestPointIdx(e.clientX, e.clientY, isTouch)
        if (hitIdx !== null) {
          suppressContextMenuRef.current = true
          dom.dataset.suppressContextMenu = "1"
          onChangeRef.current?.((prev) => {
            pushHistory(prev)
            const nextPts = prev.points.filter((_, i) => i !== hitIdx)
            return {
              ...prev,
              points: nextPts,
              closed: prev.closed && nextPts.length >= 3,
            }
          })
          e.preventDefault()
          e.stopPropagation()
        }
        return
      }

      if (!isTouch && e.button !== 0) return

      const hit = raycastTarget(e.clientX, e.clientY)
      if (!hit) return

      const newPt: OrganicCutPoint = {
        pos: { x: hit.localPos.x, y: hit.localPos.y, z: hit.localPos.z },
        normal: {
          x: hit.localNormal.x,
          y: hit.localNormal.y,
          z: hit.localNormal.z,
        },
      }
      const insertIdx = findNearestSegmentInsertIdx(e.clientX, e.clientY, isTouch)
      onChangeRef.current?.((prev) => {
        pushHistory(prev)
        if (insertIdx !== null && prev.points.length >= 2) {
          const nextPts = prev.points.slice()
          nextPts.splice(insertIdx, 0, newPt)
          return { ...prev, points: nextPts }
        }
        if (prev.closed) {
          return { ...prev, points: [newPt], closed: false }
        }
        return { ...prev, points: [...prev.points, newPt] }
      })
    }

    const onContextMenu = (e: MouseEvent) => {
      if (suppressContextMenuRef.current) {
        suppressContextMenuRef.current = false
        e.preventDefault()
        e.stopPropagation()
      }
    }

    const onWheel = (e: WheelEvent) => {
      if (e.altKey && autoLoopPreviewRef.current) {
        e.preventDefault()
        e.stopPropagation()
        tiltAngleRef.current += e.deltaY > 0 ? TILT_STEP_RAD : -TILT_STEP_RAD
        updateAutoLoopHover(e.clientX, e.clientY, true)
        return
      }
      // Scroll while hovering the closed cutting plane adjusts point count (±2, range 4..24)
      if (
        !e.altKey &&
        stateRef.current.closed &&
        stateRef.current.points.length >= 3 &&
        (isOverCuttingPatch(e.clientX, e.clientY) ||
          isNearSmoothedLoop(e.clientX, e.clientY))
      ) {
        e.preventDefault()
        e.stopPropagation()
        const delta = e.deltaY < 0 ? 2 : -2
        const meshForSnap = getTargetMesh()
        onChangeRef.current?.((prev) => {
          const nextCount = Math.max(4, Math.min(32, prev.points.length + delta))
          if (nextCount === prev.points.length) return prev
          const snappedPoints = resampleAndSnapClosedLoop(
            prev.points,
            nextCount,
            meshForSnap?.geometry
          )
          return {
            ...prev,
            autoLoopPoints: nextCount,
            points: snappedPoints,
          }
        })
        setPreviewNonce((n) => n + 1)
        return
      }
      if (stateRef.current.points.length > 0 && zoomRafRef.current === null) {
        zoomRafRef.current = requestAnimationFrame(() => {
          zoomRafRef.current = null
          rebuildVisuals()
        })
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        if (undoCurvePoint()) {
          e.preventDefault()
          e.stopPropagation()
        }
        return
      }
      if (e.key === "Backspace") {
        if (undoCurvePoint()) {
          e.preventDefault()
          e.stopPropagation()
        }
      } else if (e.key === "Enter") {
        if (!stateRef.current.closed && stateRef.current.points.length >= 3) {
          e.preventDefault()
          const mesh = getTargetMesh()
          const autoMargin = mesh
            ? computeCurveAutoMarginMm(mesh, stateRef.current.points)
            : null
          onChangeRef.current?.((prev) => ({
            ...prev,
            closed: true,
            ...(autoMargin !== null ? { marginMm: autoMargin } : {}),
          }))
        }
      } else if (e.key === "Shift" && lastPointerClientRef.current) {
        const hasPlacedLoop =
          stateRef.current.closed && stateRef.current.points.length >= 3
        if (stateRef.current.selectionMode === "loop" && !hasPlacedLoop) {
          updateAutoLoopHover(
            lastPointerClientRef.current.x,
            lastPointerClientRef.current.y,
            true,
            true
          )
        }
      } else if (e.key === "Escape") {
        releaseControls()
        if (autoLoopPreviewRef.current) {
          autoLoopPreviewRef.current = null
          rebuildVisuals()
        }
      }
    }

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift" && lastPointerClientRef.current) {
        const hasPlacedLoop =
          stateRef.current.closed && stateRef.current.points.length >= 3
        if (stateRef.current.selectionMode === "loop" && !hasPlacedLoop) {
          updateAutoLoopHover(
            lastPointerClientRef.current.x,
            lastPointerClientRef.current.y,
            true,
            false
          )
        }
        return
      }
      if (e.key === "Alt" && autoLoopPreviewRef.current) {
        autoLoopPreviewRef.current = null
        rebuildVisuals()
      }
    }

    const onPointerCancel = (e: PointerEvent) => {
      if (touchHandoff.onPointerEnd(e)) {
        pointerDownRef.current = null
        releaseControls()
        return
      }
      if (pointerDownRef.current?.pointerId === e.pointerId) {
        pointerDownRef.current = null
      }
      releaseControls()
    }

    const onBlur = () => {
      touchHandoff.reset()
      pointerDownRef.current = null
      releaseControls()
    }

    dom.style.cursor = "crosshair"
    dom.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerCancel)
    window.addEventListener("blur", onBlur)
    dom.addEventListener("contextmenu", onContextMenu, true)
    dom.addEventListener("wheel", onWheel, { capture: true, passive: false })
    window.addEventListener("keydown", onKeyDown, true)
    window.addEventListener("keyup", onKeyUp)

    return () => {
      touchHandoff.reset()
      releaseControls()
      if (zoomRafRef.current !== null) {
        cancelAnimationFrame(zoomRafRef.current)
        zoomRafRef.current = null
      }
      if (slideRafRef.current !== null) {
        cancelAnimationFrame(slideRafRef.current)
        slideRafRef.current = null
      }
      pendingSlidePtRef.current = null
      dom.style.cursor = ""
      dom.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerCancel)
      window.removeEventListener("blur", onBlur)
      dom.removeEventListener("contextmenu", onContextMenu, true)
      dom.removeEventListener("wheel", onWheel, true)
      window.removeEventListener("keydown", onKeyDown, true)
      window.removeEventListener("keyup", onKeyUp)
    }
  }, [active, cameraRef, getTargetMesh, rebuildVisuals, sceneRef, updateSnapDot])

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
      if (snapDotRef.current) {
        snapDotRef.current.geometry.dispose()
        ;(snapDotRef.current.material as THREE.Material).dispose()
        st?.scene?.remove(snapDotRef.current)
        snapDotRef.current = null
      }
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

  return { rebuildCurveCutOverlay: rebuildVisuals }
}
