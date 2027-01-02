import * as React from "react"
import * as THREE from "three"
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import type {
  CutConnectorConfig,
  CutConnectorPlacement,
  CutPlaneState,
  CutToolMode,
  PlaneCutConnectorState,
  SceneControllerHandle,
  ToolMode,
} from "../../types/editor"
import { cutPlaneQuaternion } from "../../three/cutPlaneOps"
import {
  DEFAULT_MAGNET_DEPTH_MM,
  DEFAULT_MAGNET_SIZE_MM,
  subscribeConnectorLivePreview,
} from "../../three/cutConnectors"
import {
  computeAutoPlaneConnectorHeightMm,
  extractPlaneSection2D,
  snapPlaneCutUV,
  validatePlaneCutPlacement,
  type PlaneSection2D,
} from "../../three/planeCutSection2d"
import { buildPlaneCutConnectorPreviews } from "../../three/planeCutConnectors"
import { addConnectorPreviewToGroup } from "./cutPreviewHelpers"
import { uid } from "../../utils/format"

export interface UseViewportPlaneCutConnectorsOptions {
  toolMode: ToolMode
  cutToolMode: CutToolMode
  selectedIds: string[]
  cutPlaneState?: CutPlaneState
  connectorState?: PlaneCutConnectorState
  onConnectorStateChange?: React.Dispatch<React.SetStateAction<PlaneCutConnectorState>>
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  cameraRef: React.MutableRefObject<{
    getCamera: () => THREE.Camera
    controls: OrbitControls
  } | null>
  requestViewportRender: () => void
}

const OVERLAY_NAME = "__planeCutConnectorsOverlay"
const IDENTITY = new THREE.Matrix4()

function disposeGroup(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children.pop()!
    child.traverse((n) => {
      if (n instanceof THREE.Mesh || n instanceof THREE.Line) {
        if (!n.userData?.sharedGeometry) n.geometry.dispose()
        const mats = Array.isArray(n.material) ? n.material : [n.material]
        for (const m of mats) m?.dispose()
      }
    })
  }
}

/** Renders using the exact same `addConnectorPreviewToGroup` look as Line/Curve Cut,
 *  with optional tinting (yellow = selected, red = invalid/remove-hover) and raycast hit tagging. */
function addStyledConnectorPreview(
  parent: THREE.Group,
  preview: ReturnType<typeof buildPlaneCutConnectorPreviews>[number]["preview"],
  colorHex: number | null,
  opacityScale = 1,
  pinId?: string
): void {
  const sub = new THREE.Group()
  addConnectorPreviewToGroup(sub, preview, IDENTITY)
  const scaled = new Set<THREE.Material>()
  for (const child of sub.children) {
    if (child instanceof THREE.Mesh) {
      const m = child.material as THREE.MeshBasicMaterial
      if (colorHex !== null) m.color.setHex(colorHex)
      if (opacityScale !== 1 && !scaled.has(m)) {
        m.opacity = Math.min(1, m.opacity * opacityScale)
        scaled.add(m)
      }
      if (pinId) {
        child.userData = { ...child.userData, planeConnectorPinId: pinId }
        child.raycast = THREE.Mesh.prototype.raycast
      }
    } else if (child instanceof THREE.LineSegments) {
      const m = child.material as THREE.LineBasicMaterial
      // Keep tolerance clearance lines (0xf87171) untouched; only tint connector edges.
      if (colorHex !== null && m.color.getHex() !== 0xf87171) {
        m.color.setHex(colorHex)
      }
      if (opacityScale !== 1 && !scaled.has(m)) {
        m.opacity = Math.min(1, m.opacity * opacityScale)
        scaled.add(m)
      }
    }
  }
  parent.add(sub)
}

function planeBasisOf(state: CutPlaneState) {
  const origin = new THREE.Vector3(state.pos.x * 10, state.pos.y * 10, state.pos.z * 10)
  const quat = cutPlaneQuaternion(state.rot)
  const uAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(quat).normalize()
  const vAxis = new THREE.Vector3(0, 1, 0).applyQuaternion(quat).normalize()
  const nAxis = new THREE.Vector3(0, 0, 1).applyQuaternion(quat).normalize()
  return { origin, quat, uAxis, vAxis, nAxis }
}

function roundMm(val: number): number {
  return Math.round(val * 100) / 100
}

function isEditableFocused(): boolean {
  const el = document.activeElement
  if (!el) return false
  const tag = el.tagName
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    (el as HTMLElement).isContentEditable
  )
}

export function useViewportPlaneCutConnectors({
  toolMode,
  cutToolMode,
  selectedIds,
  cutPlaneState,
  connectorState,
  onConnectorStateChange,
  sceneRef,
  cameraRef,
  requestViewportRender,
}: UseViewportPlaneCutConnectorsOptions): void {
  const selectedId = selectedIds.length === 1 ? selectedIds[0] : null
  const enabled =
    toolMode === "cut" &&
    cutToolMode === "plane" &&
    Boolean(selectedId) &&
    Boolean(cutPlaneState) &&
    Boolean(connectorState && connectorState.config.type !== "none")

  const planeRef = React.useRef(cutPlaneState)
  planeRef.current = cutPlaneState
  const connRef = React.useRef(connectorState)
  connRef.current = connectorState
  const onChangeRef = React.useRef(onConnectorStateChange)
  onChangeRef.current = onConnectorStateChange
  const selectedObjIdRef = React.useRef(selectedId)
  selectedObjIdRef.current = selectedId
  const enabledRef = React.useRef(enabled)
  enabledRef.current = enabled

  const groupRef = React.useRef<THREE.Group | null>(null)
  const outlineGroupRef = React.useRef<THREE.Group | null>(null)
  const outlineKeyRef = React.useRef<string>("")
  const staticGroupRef = React.useRef<THREE.Group | null>(null)
  const dynamicGroupRef = React.useRef<THREE.Group | null>(null)
  const sectionCacheRef = React.useRef<{ key: string; section: PlaneSection2D } | null>(null)
  const hoveredPinRef = React.useRef<string | null>(null)
  const ghostUVRef = React.useRef<{
    u: number
    v: number
    snapU: number | null
    snapV: number | null
  } | null>(null)
  const dragRef = React.useRef<{
    pointerId: number
    pinId: string
    grabOffsetU: number
    grabOffsetV: number
    wasControlsEnabled: boolean
    livePlacements: CutConnectorPlacement[]
    snapU: number | null
    snapV: number | null
  } | null>(null)
  const rightClickRef = React.useRef<{
    pointerId: number
    pinId: string
    startX: number
    startY: number
  } | null>(null)
  const liveCfgRef = React.useRef<{
    config: CutConnectorConfig
    showTolerance: boolean
  } | null>(null)

  const getTargetMesh = React.useCallback((): THREE.Mesh | null => {
    const id = selectedObjIdRef.current
    if (!id) return null
    return sceneRef.current?.meshMap.get(id) ?? null
  }, [sceneRef])

  const getSection = React.useCallback((): PlaneSection2D | null => {
    const mesh = getTargetMesh()
    const plane = planeRef.current
    if (!mesh || !plane) return null
    mesh.updateMatrixWorld(true)
    const me = mesh.matrixWorld.elements
    const key = [
      mesh.geometry.uuid,
      plane.pos.x.toFixed(2),
      plane.pos.y.toFixed(2),
      plane.pos.z.toFixed(2),
      plane.rot.x.toFixed(1),
      plane.rot.y.toFixed(1),
      plane.rot.z.toFixed(1),
      me[0].toFixed(3),
      me[1].toFixed(3),
      me[2].toFixed(3),
      me[4].toFixed(3),
      me[5].toFixed(3),
      me[6].toFixed(3),
      me[8].toFixed(3),
      me[9].toFixed(3),
      me[10].toFixed(3),
      me[12].toFixed(2),
      me[13].toFixed(2),
      me[14].toFixed(2),
    ].join("|")
    const cached = sectionCacheRef.current
    if (cached && cached.key === key) return cached.section
    const { origin, quat } = planeBasisOf(plane)
    const section = extractPlaneSection2D(mesh.geometry, mesh.matrixWorld, origin, quat)
    sectionCacheRef.current = { key, section }
    return section
  }, [getTargetMesh])

  const ensureGroups = React.useCallback(() => {
    const st = sceneRef.current
    if (!st?.scene) return null
    let root = groupRef.current
    if (!root) {
      root = new THREE.Group()
      root.name = OVERLAY_NAME
      root.renderOrder = 55
      st.scene.add(root)
      groupRef.current = root
    } else if (root.parent !== st.scene) {
      st.scene.add(root)
    }
    let outlineGroup = outlineGroupRef.current
    if (!outlineGroup) {
      outlineGroup = new THREE.Group()
      outlineGroup.name = `${OVERLAY_NAME}_outline`
      root.add(outlineGroup)
      outlineGroupRef.current = outlineGroup
    }
    let staticGroup = staticGroupRef.current
    if (!staticGroup) {
      staticGroup = new THREE.Group()
      staticGroup.name = `${OVERLAY_NAME}_static`
      root.add(staticGroup)
      staticGroupRef.current = staticGroup
    }
    let dynamicGroup = dynamicGroupRef.current
    if (!dynamicGroup) {
      dynamicGroup = new THREE.Group()
      dynamicGroup.name = `${OVERLAY_NAME}_dynamic`
      root.add(dynamicGroup)
      dynamicGroupRef.current = dynamicGroup
    }
    return { root, outlineGroup, staticGroup, dynamicGroup }
  }, [sceneRef])

  const rebuildDynamic = React.useCallback(
    (overridePlacements?: CutConnectorPlacement[]) => {
      const groups = ensureGroups()
      if (!groups) return
      const { root, dynamicGroup } = groups
      disposeGroup(dynamicGroup)

      const plane = planeRef.current
      const state = connRef.current
      if (!enabledRef.current || !plane || !state || state.config.type === "none") {
        root.visible = false
        requestViewportRender()
        return
      }

      const activeCfg = liveCfgRef.current?.config ?? state.config
      const placements = overridePlacements ?? state.placements
      const section = getSection()
      const autoSizeMm = section?.autoSizeMm ?? state.autoSizeMm ?? 6
      const autoHeightMm =
        activeCfg.type === "magnet"
          ? DEFAULT_MAGNET_DEPTH_MM
          : computeAutoPlaneConnectorHeightMm(autoSizeMm, activeCfg.type)
      const effectiveSizeMm =
        activeCfg.sizeMm > 0
          ? activeCfg.sizeMm
          : activeCfg.type === "magnet"
            ? DEFAULT_MAGNET_SIZE_MM
            : autoSizeMm
      const { origin, quat, uAxis, vAxis, nAxis } = planeBasisOf(plane)

      // Subtle white ghost connector under cursor while placing on the cut face
      const ghostUV = ghostUVRef.current
      if (!dragRef.current && ghostUV && !hoveredPinRef.current) {
        const ghostPin: CutConnectorPlacement = { id: "__ghost", u: ghostUV.u, v: ghostUV.v }
        const ghostItem = buildPlaneCutConnectorPreviews(
          origin,
          quat,
          activeCfg,
          [ghostPin],
          autoSizeMm,
          autoHeightMm,
          null,
          false
        )[0]
        if (ghostItem) {
          const valid = section
            ? validatePlaneCutPlacement(section, ghostPin, placements, effectiveSizeMm).valid
            : true
          addStyledConnectorPreview(
            dynamicGroup,
            ghostItem.preview,
            valid ? 0xffffff : 0xef4444,
            0.55
          )
        }
      }

      // Subtle guide lines only while actually snapped to an axis/symmetry target
      const activeSnapU = dragRef.current?.snapU ?? ghostUV?.snapU ?? null
      const activeSnapV = dragRef.current?.snapV ?? ghostUV?.snapV ?? null
      if (section && section.segments.length > 0 && (activeSnapU !== null || activeSnapV !== null)) {
        const b = section.bounds
        const lift = 0.09
        const guideMat = new THREE.LineBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.28,
          depthTest: false,
        })
        if (activeSnapU !== null) {
          const geo = new THREE.BufferGeometry().setFromPoints([
            origin.clone().addScaledVector(uAxis, activeSnapU).addScaledVector(vAxis, b.minV).addScaledVector(nAxis, lift),
            origin.clone().addScaledVector(uAxis, activeSnapU).addScaledVector(vAxis, b.maxV).addScaledVector(nAxis, lift),
          ])
          const line = new THREE.Line(geo, guideMat)
          line.renderOrder = 60
          line.raycast = () => {}
          dynamicGroup.add(line)
        }
        if (activeSnapV !== null) {
          const geo = new THREE.BufferGeometry().setFromPoints([
            origin.clone().addScaledVector(uAxis, b.minU).addScaledVector(vAxis, activeSnapV).addScaledVector(nAxis, lift),
            origin.clone().addScaledVector(uAxis, b.maxU).addScaledVector(vAxis, activeSnapV).addScaledVector(nAxis, lift),
          ])
          const line = new THREE.Line(geo, guideMat)
          line.renderOrder = 60
          line.raycast = () => {}
          dynamicGroup.add(line)
        }
      }

      root.visible = true
      requestViewportRender()
    },
    [ensureGroups, getSection, requestViewportRender]
  )

  const rebuildStatic = React.useCallback(
    (overridePlacements?: CutConnectorPlacement[]) => {
      const groups = ensureGroups()
      if (!groups) return
      const { root, outlineGroup, staticGroup } = groups
      disposeGroup(staticGroup)

      const plane = planeRef.current
      const state = connRef.current
      if (!enabledRef.current || !plane || !state || state.config.type === "none") {
        disposeGroup(outlineGroup)
        outlineKeyRef.current = ""
        root.visible = false
        requestViewportRender()
        return
      }

      const activeCfg = liveCfgRef.current?.config ?? state.config
      const showTol = liveCfgRef.current?.showTolerance ?? false
      const placements = overridePlacements ?? state.placements
      const section = getSection()
      const autoSizeMm = section?.autoSizeMm ?? state.autoSizeMm ?? 6
      const autoHeightMm =
        activeCfg.type === "magnet"
          ? DEFAULT_MAGNET_DEPTH_MM
          : computeAutoPlaneConnectorHeightMm(autoSizeMm, activeCfg.type)
      const { origin, quat, uAxis, vAxis, nAxis } = planeBasisOf(plane)

      // Crisp white cut-face contour outline while connectors are active (cached
      // separately so dragging a pin never rebuilds the entire section geometry).
      const outlineKey =
        section && section.segments.length > 0
          ? `${sectionCacheRef.current?.key ?? ""}|${origin.x.toFixed(2)},${origin.y.toFixed(2)},${origin.z.toFixed(2)}`
          : ""
      if (outlineKey !== outlineKeyRef.current) {
        disposeGroup(outlineGroup)
        outlineKeyRef.current = outlineKey
        if (section && section.segments.length > 0) {
          const pts = new Float32Array(section.segments.length * 6)
          const lift = 0.08
          const tmp = new THREE.Vector3()
          for (let i = 0; i < section.segments.length; i++) {
            const s = section.segments[i]
            tmp
              .copy(origin)
              .addScaledVector(uAxis, s.ax)
              .addScaledVector(vAxis, s.ay)
              .addScaledVector(nAxis, lift)
            pts[i * 6] = tmp.x
            pts[i * 6 + 1] = tmp.y
            pts[i * 6 + 2] = tmp.z
            tmp
              .copy(origin)
              .addScaledVector(uAxis, s.bx)
              .addScaledVector(vAxis, s.by)
              .addScaledVector(nAxis, lift)
            pts[i * 6 + 3] = tmp.x
            pts[i * 6 + 4] = tmp.y
            pts[i * 6 + 5] = tmp.z
          }
          const outlineGeo = new THREE.BufferGeometry()
          outlineGeo.setAttribute("position", new THREE.BufferAttribute(pts, 3))
          const outlineMat = new THREE.LineBasicMaterial({
            color: 0xffffff,
            depthTest: false,
            transparent: true,
            opacity: 0.95,
          })
          const outline = new THREE.LineSegments(outlineGeo, outlineMat)
          outline.renderOrder = 54
          outline.raycast = () => {}
          outlineGroup.add(outline)
        }
      }

      const items = buildPlaneCutConnectorPreviews(
        origin,
        quat,
        activeCfg,
        placements,
        autoSizeMm,
        autoHeightMm,
        section,
        showTol
      )

      for (let i = 0; i < items.length; i++) {
        const item = items[i]
        const isSelected = item.id === state.selectedId

        const colorHex = !item.valid
          ? 0xef4444
          : isSelected
            ? 0xfacc15
            : 0xffffff

        if (!showTol || !item.valid) {
          for (const tg of item.preview.toleranceGeometries) tg.dispose()
          item.preview.toleranceGeometries = []
        }

        addStyledConnectorPreview(staticGroup, item.preview, colorHex, isSelected ? 1.25 : 1.05, item.id)
      }

      root.visible = true
      requestViewportRender()

      if (!dragRef.current && !overridePlacements && onChangeRef.current) {
        const curAutoH = computeAutoPlaneConnectorHeightMm(autoSizeMm, state.config.type)
        if (state.autoSizeMm !== autoSizeMm || state.autoHeightMm !== curAutoH) {
          onChangeRef.current((prev) =>
            prev.autoSizeMm === autoSizeMm && prev.autoHeightMm === curAutoH
              ? prev
              : { ...prev, autoSizeMm, autoHeightMm: curAutoH }
          )
        }
      }
    },
    [ensureGroups, getSection, requestViewportRender]
  )

  const rebuildOverlay = React.useCallback(
    (overridePlacements?: CutConnectorPlacement[]) => {
      rebuildStatic(overridePlacements)
      rebuildDynamic(overridePlacements)
    },
    [rebuildStatic, rebuildDynamic]
  )

  React.useEffect(() => {
    liveCfgRef.current = null
    rebuildOverlay()
  }, [
    enabled,
    selectedId,
    cutPlaneState,
    connectorState?.config,
    connectorState?.placements,
    connectorState?.selectedId,
    rebuildOverlay,
  ])

  React.useEffect(() => {
    if (!enabled) return
    return subscribeConnectorLivePreview((config, showTolerance) => {
      liveCfgRef.current = { config, showTolerance }
      rebuildOverlay()
    })
  }, [enabled, rebuildOverlay])

  React.useEffect(() => {
    return () => {
      if (staticGroupRef.current) {
        disposeGroup(staticGroupRef.current)
        staticGroupRef.current = null
      }
      if (dynamicGroupRef.current) {
        disposeGroup(dynamicGroupRef.current)
        dynamicGroupRef.current = null
      }
      const group = groupRef.current
      if (group) {
        disposeGroup(group)
        group.parent?.remove(group)
        groupRef.current = null
      }
    }
  }, [])

  React.useEffect(() => {
    if (!enabled) return
    const st = sceneRef.current
    const dom = st?.renderer.domElement
    if (!st || !dom) return

    const raycaster = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    const planeMath = new THREE.Plane()
    const hitWorld = new THREE.Vector3()

    const setNdc = (clientX: number, clientY: number) => {
      const rect = dom.getBoundingClientRect()
      ndc.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1
      ndc.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
    }

    const pickPinId = (clientX: number, clientY: number): string | null => {
      const cam = cameraRef.current?.getCamera()
      const root = groupRef.current
      const staticGroup = staticGroupRef.current
      if (!cam || !root || !root.visible || !staticGroup) return null
      setNdc(clientX, clientY)
      raycaster.setFromCamera(ndc, cam)
      const hits = raycaster.intersectObjects(staticGroup.children, true)
      for (const h of hits) {
        const id = h.object.userData?.planeConnectorPinId as string | undefined
        if (id) return id
      }
      return null
    }

    const raycastSectionUV = (
      clientX: number,
      clientY: number
    ): { u: number; v: number; inside: boolean } | null => {
      const cam = cameraRef.current?.getCamera()
      const plane = planeRef.current
      if (!cam || !plane) return null
      setNdc(clientX, clientY)
      raycaster.setFromCamera(ndc, cam)
      const { origin, uAxis, vAxis, nAxis } = planeBasisOf(plane)
      planeMath.setFromNormalAndCoplanarPoint(nAxis, origin)
      if (!raycaster.ray.intersectPlane(planeMath, hitWorld)) return null
      const rel = hitWorld.clone().sub(origin)
      const u = rel.dot(uAxis)
      const v = rel.dot(vAxis)
      const section = getSection()
      const inside = section ? section.isInside(u, v) : false
      return { u, v, inside }
    }

    const removePin = (pinId: string) => {
      onChangeRef.current?.((prev) => ({
        ...prev,
        placements: prev.placements.filter((p) => p.id !== pinId),
        selectedId: prev.selectedId === pinId ? null : prev.selectedId,
      }))
    }

    const onPointerDown = (e: PointerEvent) => {
      if (!enabledRef.current) return
      const state = connRef.current
      if (!state) return
      const pinId = pickPinId(e.clientX, e.clientY)

      // Right-click on a connector deletes it on release (right-drag still orbits).
      if (e.button === 2 && pinId) {
        rightClickRef.current = {
          pointerId: e.pointerId,
          pinId,
          startX: e.clientX,
          startY: e.clientY,
        }
        dom.dataset.suppressContextMenu = "1"
        return
      }
      if (e.button !== 0) return

      if (pinId) {
        e.stopPropagation()
        e.preventDefault()
        if (e.altKey) {
          removePin(pinId)
          return
        }
        const uvHit = raycastSectionUV(e.clientX, e.clientY)
        const target = state.placements.find((p) => p.id === pinId)
        if (!uvHit || !target) return

        const controls = cameraRef.current?.controls
        const wasControlsEnabled = controls ? controls.enabled : true
        if (controls) controls.enabled = false

        dragRef.current = {
          pointerId: e.pointerId,
          pinId,
          grabOffsetU: target.u - uvHit.u,
          grabOffsetV: target.v - uvHit.v,
          wasControlsEnabled,
          livePlacements: state.placements.map((p) => ({ ...p })),
          snapU: null,
          snapV: null,
        }
        ghostUVRef.current = null
        if (state.selectedId !== pinId) {
          onChangeRef.current?.((prev) => ({ ...prev, selectedId: pinId }))
        }
        dom.style.cursor = "grabbing"
        rebuildOverlay(dragRef.current.livePlacements)
        return
      }

      const uvHit = raycastSectionUV(e.clientX, e.clientY)
      if (uvHit?.inside) {
        e.stopPropagation()
        e.preventDefault()
        const snapped = e.shiftKey
          ? { u: uvHit.u, v: uvHit.v }
          : snapPlaneCutUV(uvHit.u, uvHit.v, getSection(), state.placements, null)
        const newPin: CutConnectorPlacement = {
          id: uid("pin"),
          u: roundMm(snapped.u),
          v: roundMm(snapped.v),
        }
        onChangeRef.current?.((prev) => ({
          ...prev,
          placements: [...prev.placements, newPin],
          selectedId: newPin.id,
        }))
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current
      if (drag && e.pointerId === drag.pointerId) {
        const uvHit = raycastSectionUV(e.clientX, e.clientY)
        if (!uvHit) return
        const rawU = uvHit.u + drag.grabOffsetU
        const rawV = uvHit.v + drag.grabOffsetV
        const snapped = e.shiftKey
          ? { u: rawU, v: rawV, snapU: null, snapV: null }
          : snapPlaneCutUV(rawU, rawV, getSection(), drag.livePlacements, drag.pinId)
        drag.snapU = snapped.snapU
        drag.snapV = snapped.snapV
        const pin = drag.livePlacements.find((p) => p.id === drag.pinId)
        if (pin) {
          pin.u = roundMm(snapped.u)
          pin.v = roundMm(snapped.v)
        }
        rebuildOverlay(drag.livePlacements)
        return
      }

      const hoverId = pickPinId(e.clientX, e.clientY)
      let needsDynamic = hoverId !== hoveredPinRef.current
      hoveredPinRef.current = hoverId

      if (!hoverId) {
        const uvHit = raycastSectionUV(e.clientX, e.clientY)
        if (uvHit?.inside) {
          const snapped = e.shiftKey
            ? { u: uvHit.u, v: uvHit.v, snapU: null, snapV: null }
            : snapPlaneCutUV(
                uvHit.u,
                uvHit.v,
                getSection(),
                connRef.current?.placements ?? [],
                null
              )
          ghostUVRef.current = {
            u: roundMm(snapped.u),
            v: roundMm(snapped.v),
            snapU: snapped.snapU,
            snapV: snapped.snapV,
          }
          dom.style.cursor = "crosshair"
          needsDynamic = true
        } else {
          if (ghostUVRef.current) {
            ghostUVRef.current = null
            needsDynamic = true
          }
          dom.style.cursor = ""
        }
      } else {
        if (ghostUVRef.current) {
          ghostUVRef.current = null
          needsDynamic = true
        }
        dom.style.cursor = "grab"
      }

      if (needsDynamic) rebuildDynamic()
    }

    const onPointerUp = (e: PointerEvent) => {
      const rClick = rightClickRef.current
      if (rClick && e.pointerId === rClick.pointerId) {
        rightClickRef.current = null
        if (Math.hypot(e.clientX - rClick.startX, e.clientY - rClick.startY) < 5) {
          removePin(rClick.pinId)
        }
        return
      }
      const drag = dragRef.current
      if (!drag || e.pointerId !== drag.pointerId) return
      const controls = cameraRef.current?.controls
      if (controls) controls.enabled = drag.wasControlsEnabled
      const committed = drag.livePlacements
      dragRef.current = null
      dom.style.cursor = hoveredPinRef.current ? "grab" : ""
      onChangeRef.current?.((prev) => ({ ...prev, placements: committed }))
    }

    const onContextMenu = (e: MouseEvent) => {
      const pinId = pickPinId(e.clientX, e.clientY)
      if (!pinId) return
      e.preventDefault()
      e.stopPropagation()
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableFocused()) return
      if (e.key !== "Delete" && e.key !== "Backspace") return
      const selId = connRef.current?.selectedId
      if (!selId) return
      e.preventDefault()
      e.stopPropagation()
      removePin(selId)
    }

    dom.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerUp)
    dom.addEventListener("contextmenu", onContextMenu, true)
    window.addEventListener("keydown", onKeyDown, true)
    return () => {
      dom.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerUp)
      dom.removeEventListener("contextmenu", onContextMenu, true)
      window.removeEventListener("keydown", onKeyDown, true)
      if (dragRef.current) {
        const controls = cameraRef.current?.controls
        if (controls) controls.enabled = dragRef.current.wasControlsEnabled
        dragRef.current = null
      }
      dom.style.cursor = ""
    }
  }, [enabled, cameraRef, getSection, rebuildDynamic, rebuildOverlay, sceneRef])
}
