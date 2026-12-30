import * as React from "react"
import * as THREE from "three"
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js"
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js"
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js"
import {
  resolveBevelEntryColor,
  type BevelEdgeDescriptor,
  type BevelEdgeSign,
  type BevelModifierEntry,
  type BevelProfile,
  type BevelSelectionScope,
  type LengthUnit,
  type SceneControllerHandle,
  type SceneObject,
  type ToolMode,
} from "../../types/editor"
import {
  BevelTopology,
  chainToDescriptor,
  extractBevelTopology,
  resolveEdgeDescriptor,
  segmentToDescriptor,
} from "../../three/bevelTopology"
import {
  BevelClampingWarning,
  buildBevelPreviewByEntry,
} from "../../three/bevelGeometry"
import { getStageInputGeometry } from "../../three/modifierStack"
import { ensureMeshBvh, withFirstHitOnly } from "../../three/meshBvh"
import { projectHandleCalloutLabel } from "./viewportSceneHelpers"
import { fmt } from "../../utils/format"
import { lengthToDisplay } from "../../utils/dimUnits"

type BevelSceneRef = {
  scene?: THREE.Scene
  renderer?: THREE.WebGLRenderer
  meshMap?: Map<string, THREE.Object3D>
  objectMap?: Map<string, THREE.Object3D>
  toolMode?: ToolMode
} | null

export interface BevelTopologyStatus {
  tooDense: boolean
  denseReason?: "triangles" | "segments"
  triCount: number
  sharpSegmentCount: number
}

export interface BevelDragOverlayState {
  visible: boolean
  x: number
  y: number
  tipX?: number
  tipY?: number
  label: string
  profile?: BevelProfile
}

export interface BevelHandleLabelState {
  visible: boolean
  x: number
  y: number
  tipX?: number
  tipY?: number
  entryId: string
  sizeMm: number
  profile: BevelProfile
  color: string
}

export interface UseViewportBevelOptions {
  toolMode: ToolMode
  selectedIds: string[]
  objects: SceneObject[]
  accentHex: string
  lengthUnit: LengthUnit
  bevelEntries: BevelModifierEntry[]
  activeBevelEntryId: string | null
  selectionScope: BevelSelectionScope
  showLiveRibbon: boolean
  previewOnlyEdges?: BevelEdgeDescriptor[] | null
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  getCamera: () => THREE.Camera | null
  requestViewportRender: () => void
  onBevelToggleEdges?: (descriptors: BevelEdgeDescriptor[], shiftKey?: boolean) => void
  onBevelSelectEdgesForDrag?: (
    descriptors: BevelEdgeDescriptor[]
  ) => { entryId: string; sizeMm: number } | null
  onBevelDragSizeLive?: (
    entryId: string,
    sizeMm: number,
    profile?: BevelProfile
  ) => void
  onBevelDragSizeCommit?: () => void
  onBevelStatusChange?: (status: BevelTopologyStatus | null) => void
  onBevelWarningsChange?: (warnings: BevelClampingWarning[]) => void
  onBevelDragOverlayChange?: (state: BevelDragOverlayState) => void
  onBevelHandleLabelChange?: (state: BevelHandleLabelState) => void
}

interface BevelEntryVisualSlot {
  line: LineSegments2
  lineMat: LineMaterial
  ribbon: THREE.Mesh
  ribbonMat: THREE.MeshBasicMaterial
  outline: LineSegments2
  outlineMat: LineMaterial
  removedWedge: THREE.Mesh
  removedWedgeMat: THREE.MeshBasicMaterial
  removedWedgeMask: THREE.Mesh
  removedWedgeMaskMat: THREE.MeshBasicMaterial
  hasLine: boolean
  hasOutline: boolean
  hasRemovedWedge: boolean
  lastTopo: BevelTopology | null
  lineSig: string
  previewSig: string
}

interface BevelOverlayRig {
  root: THREE.Group
  guideLines: LineSegments2
  guideMat: LineMaterial
  hoverLines: LineSegments2
  hoverMat: LineMaterial
  entryGroup: THREE.Group
  entrySlots: BevelEntryVisualSlot[]
  // World-space constant-size drag handle
  handleRoot: THREE.Group
  handleStem: LineSegments2
  handleStemMat: LineMaterial
  handleKnob: THREE.Mesh
  handleKnobMat: THREE.MeshBasicMaterial
}

function placeBevelLabel(
  tipWorld: THREE.Vector3,
  tailWorld: THREE.Vector3,
  camera: THREE.Camera,
  width: number,
  height: number
): { labelX: number; labelY: number; tipX: number; tipY: number } | null {
  if (width <= 0 || height <= 0) return null
  const dirWorld = tipWorld.clone().sub(tailWorld)
  const placed = projectHandleCalloutLabel(tipWorld, dirWorld, camera, width, height, {
    tailWorld,
    alongPx: 1,
    perpPx: 0,
  })
  if (!placed) return null

  let ux = placed.labelX - placed.tipX
  let uy = placed.labelY - placed.tipY
  const len = Math.hypot(ux, uy)
  if (len > 1e-4) {
    ux /= len
    uy /= len
  } else {
    ux = 1
    uy = 0
  }

  const halfW = 56
  const halfH = 14
  const gapPx = 42
  const distToEdge = Math.min(
    Math.abs(ux) > 1e-4 ? halfW / Math.abs(ux) : Infinity,
    Math.abs(uy) > 1e-4 ? halfH / Math.abs(uy) : Infinity
  )
  const offset = distToEdge + gapPx

  let labelX = placed.tipX + ux * offset
  let labelY = placed.tipY + uy * offset - (uy < 0.2 ? 14 : 0)

  const padX = 12
  const padTop = 64
  const padBottom = 16
  const minLx = padX + halfW
  const maxLx = width - padX - halfW
  const minLy = padTop + halfH
  const maxLy = height - padBottom - halfH
  if (minLx <= maxLx) labelX = Math.max(minLx, Math.min(maxLx, labelX))
  if (minLy <= maxLy) labelY = Math.max(minLy, Math.min(maxLy, labelY))

  return { labelX, labelY, tipX: placed.tipX, tipY: placed.tipY }
}

function makeEmptyLine2Geometry(): LineSegmentsGeometry {
  const g = new LineSegmentsGeometry()
  g.setPositions([0, 0, 0, 0, 0, 0])
  return g
}

function setLine2Positions(line: LineSegments2, coords: Float32Array | number[]): void {
  const prev = line.geometry
  if (coords.length < 6) {
    line.geometry = makeEmptyLine2Geometry()
    line.visible = false
    prev.dispose()
    return
  }
  const g = new LineSegmentsGeometry()
  g.setPositions(coords)
  line.geometry = g
  line.visible = true
  prev.dispose()
}

function createBevelOverlayRig(accentHex: string): BevelOverlayRig {
  const root = new THREE.Group()
  root.name = "bevel_overlay_rig"
  root.matrixAutoUpdate = false
  root.visible = false

  const noRaycast = () => {}
  const accentColor = new THREE.Color(accentHex || "#22D3EE")

  const guideColor = new THREE.Color(0xe2e8f0).lerp(accentColor, 0.35)
  const guideMat = new LineMaterial({
    color: guideColor.getHex(),
    linewidth: 1.75,
    transparent: true,
    opacity: 0.52,
    depthTest: true,
    depthWrite: false,
    resolution: new THREE.Vector2(window.innerWidth || 1280, window.innerHeight || 720),
  })
  const guideLines = new LineSegments2(makeEmptyLine2Geometry(), guideMat)
  guideLines.visible = false
  guideLines.renderOrder = 8
  guideLines.raycast = noRaycast

  const hoverMat = new LineMaterial({
    color: accentColor.getHex(),
    linewidth: 6,
    transparent: true,
    opacity: 1,
    depthTest: false,
    depthWrite: false,
    resolution: new THREE.Vector2(window.innerWidth || 1280, window.innerHeight || 720),
  })
  const hoverLines = new LineSegments2(makeEmptyLine2Geometry(), hoverMat)
  hoverLines.visible = false
  hoverLines.renderOrder = 16
  hoverLines.raycast = noRaycast

  const entryGroup = new THREE.Group()
  entryGroup.name = "bevel_entry_group"

  root.add(guideLines, entryGroup, hoverLines)

  // World-space 3D drag handle for adjusting bevel size directly on the viewport
  const handleRoot = new THREE.Group()
  handleRoot.name = "bevel_drag_handle"
  handleRoot.visible = false
  handleRoot.renderOrder = 50

  const stemGeom = makeEmptyLine2Geometry()
  const handleStemMat = new LineMaterial({
    color: accentColor.getHex(),
    linewidth: 2.5,
    transparent: true,
    opacity: 1,
    depthTest: false,
    depthWrite: false,
    resolution: new THREE.Vector2(
      window.innerWidth || 1280,
      window.innerHeight || 720
    ),
  })
  const handleStem = new LineSegments2(stemGeom, handleStemMat)
  handleStem.renderOrder = 50
  handleStem.frustumCulled = false
  handleStem.raycast = noRaycast

  const knobGeom = new THREE.SphereGeometry(1, 20, 14)
  const handleKnobMat = new THREE.MeshBasicMaterial({
    color: accentColor.getHex(),
    transparent: true,
    opacity: 1,
    depthTest: false,
    depthWrite: false,
  })
  const handleKnob = new THREE.Mesh(knobGeom, handleKnobMat)
  handleKnob.renderOrder = 51
  handleKnob.raycast = noRaycast

  handleRoot.add(handleStem, handleKnob)

  return {
    root,
    guideLines,
    guideMat,
    hoverLines,
    hoverMat,
    entryGroup,
    entrySlots: [],
    handleRoot,
    handleStem,
    handleStemMat,
    handleKnob,
    handleKnobMat,
  }
}

function disposeEntrySlot(slot: BevelEntryVisualSlot): void {
  const disposeObj = (obj: THREE.Mesh | THREE.LineSegments | THREE.Line) => {
    obj.geometry.dispose()
    if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
    else obj.material.dispose()
  }
  disposeObj(slot.line)
  disposeObj(slot.ribbon)
  disposeObj(slot.outline)
  disposeObj(slot.removedWedge)
  slot.removedWedgeMaskMat.dispose()
  slot.line.removeFromParent()
  slot.ribbon.removeFromParent()
  slot.outline.removeFromParent()
  slot.removedWedge.removeFromParent()
  slot.removedWedgeMask.removeFromParent()
}

function disposeBevelOverlayRig(rig: BevelOverlayRig): void {
  const disposeObj = (obj: THREE.Mesh | THREE.LineSegments | THREE.Line) => {
    obj.geometry.dispose()
    if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose())
    else obj.material.dispose()
  }
  disposeObj(rig.guideLines)
  disposeObj(rig.hoverLines)
  for (const slot of rig.entrySlots) {
    disposeEntrySlot(slot)
  }
  rig.entrySlots = []
  disposeObj(rig.handleStem)
  disposeObj(rig.handleKnob)
  rig.root.removeFromParent()
  rig.handleRoot.removeFromParent()
}

function buildUnscaledGuideCoords(topo: BevelTopology): Float32Array {
  const { sx, sy, sz } = topo.scale
  const invSx = 1 / sx
  const invSy = 1 / sy
  const invSz = 1 / sz
  const src = topo.pickPositions
  const out = new Float32Array(src.length)
  for (let i = 0; i < src.length; i += 3) {
    out[i] = src[i] * invSx
    out[i + 1] = src[i + 1] * invSy
    out[i + 2] = src[i + 2] * invSz
  }
  return out
}

function buildUnscaledSegmentCoords(
  topo: BevelTopology,
  segmentIds: string[]
): Float32Array {
  const { sx, sy, sz } = topo.scale
  const invSx = 1 / sx
  const invSy = 1 / sy
  const invSz = 1 / sz
  const coords = new Float32Array(segmentIds.length * 6)
  let off = 0
  for (const id of segmentIds) {
    const seg = topo.segmentMap.get(id)
    if (!seg) continue
    coords[off++] = seg.start.x * invSx
    coords[off++] = seg.start.y * invSy
    coords[off++] = seg.start.z * invSz
    coords[off++] = seg.end.x * invSx
    coords[off++] = seg.end.y * invSy
    coords[off++] = seg.end.z * invSz
  }
  return off === coords.length ? coords : coords.subarray(0, off)
}

function distSqPointToSeg2D(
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
  if (lenSq < 1e-6) {
    const dx = px - ax
    const dy = py - ay
    return dx * dx + dy * dy
  }
  let t = ((px - ax) * abx + (py - ay) * aby) / lenSq
  if (t < 0) t = 0
  else if (t > 1) t = 1
  const cx = ax + t * abx
  const cy = ay + t * aby
  const dx = px - cx
  const dy = py - cy
  return dx * dx + dy * dy
}

export function projectClippedSegmentToScreen(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  m: ArrayLike<number>,
  halfW: number,
  halfH: number
): { sax: number; say: number; sbx: number; sby: number } | null {
  const NEAR_W = 1e-4
  let axc = m[0] * ax + m[4] * ay + m[8] * az + m[12]
  let ayc = m[1] * ax + m[5] * ay + m[9] * az + m[13]
  let aw = m[3] * ax + m[7] * ay + m[11] * az + m[15]
  let bxc = m[0] * bx + m[4] * by + m[8] * bz + m[12]
  let byc = m[1] * bx + m[5] * by + m[9] * bz + m[13]
  let bw = m[3] * bx + m[7] * by + m[11] * bz + m[15]

  if (aw <= NEAR_W && bw <= NEAR_W) return null
  if (aw <= NEAR_W) {
    const t = (NEAR_W - aw) / (bw - aw)
    axc = axc + (bxc - axc) * t
    ayc = ayc + (byc - ayc) * t
    aw = NEAR_W
  } else if (bw <= NEAR_W) {
    const t = (NEAR_W - bw) / (aw - bw)
    bxc = bxc + (axc - bxc) * t
    byc = byc + (ayc - byc) * t
    bw = NEAR_W
  }

  const invAw = 1 / aw
  const invBw = 1 / bw
  return {
    sax: (axc * invAw + 1) * halfW,
    say: (1 - ayc * invAw) * halfH,
    sbx: (bxc * invBw + 1) * halfW,
    sby: (1 - byc * invBw) * halfH,
  }
}

function worldUnitsPerPixelAt(
  worldPos: THREE.Vector3,
  camera: THREE.Camera,
  viewportHeightPx: number
): number {
  const h = Math.max(200, viewportHeightPx)
  if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
    const dist = Math.max(1, camera.position.distanceTo(worldPos))
    const fovRad = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov)
    return (2 * Math.tan(fovRad / 2) * dist) / h
  }
  const ortho = camera as THREE.OrthographicCamera
  return Math.abs(ortho.top - ortho.bottom) / Math.max(0.01, ortho.zoom) / h
}

export function useViewportBevel({
  toolMode,
  selectedIds,
  objects,
  accentHex,
  lengthUnit,
  bevelEntries,
  activeBevelEntryId,
  selectionScope,
  showLiveRibbon,
  previewOnlyEdges = null,
  sceneRef,
  getCamera,
  requestViewportRender,
  onBevelToggleEdges,
  onBevelSelectEdgesForDrag,
  onBevelDragSizeLive,
  onBevelDragSizeCommit,
  onBevelStatusChange,
  onBevelWarningsChange,
  onBevelDragOverlayChange,
  onBevelHandleLabelChange,
}: UseViewportBevelOptions) {
  const rigRef = React.useRef<BevelOverlayRig | null>(null)
  const topoRef = React.useRef<BevelTopology | null>(null)
  const targetObjIdRef = React.useRef<string | null>(null)
  const baseRaycastMeshRef = React.useRef<THREE.Mesh | null>(null)
  const hoverSegIdxRef = React.useRef<number>(-1)
  const hoverForceLoopRef = React.useRef<boolean>(false)
  const hoverShiftKeyRef = React.useRef<boolean>(false)
  const hoverSideKeyRef = React.useRef<string>("")
  const lastHoverClientPosRef = React.useRef<{ x: number; y: number } | null>(null)
  const hoverRafRef = React.useRef<number | null>(null)
  const pendingHoverRef = React.useRef<{
    x: number
    y: number
    altKey: boolean
    shiftKey: boolean
  } | null>(null)

  // Handle anchor in local unscaled space + bisector normal in scaled space
  const handleAnchorRef = React.useRef<{
    entryId: string
    sizeMm: number
    profile: BevelProfile
    color: string
    localPoint: THREE.Vector3
    localDir: THREE.Vector3
    sign: BevelEdgeSign
    knobWorldPos: THREE.Vector3
  } | null>(null)
  const lastHandleLabelRef = React.useRef<BevelHandleLabelState>({
    visible: false,
    x: 0,
    y: 0,
    entryId: "",
    sizeMm: 0,
    profile: "chamfer",
    color: "#22D3EE",
  })

  const activeHandleDragRef = React.useRef<{
    entryId: string
    startX: number
    startY: number
    overlayX: number
    overlayY: number
    tipX?: number
    tipY?: number
    startSignedMm: number
    lastProfile: BevelProfile
    axisScreenX: number
    axisScreenY: number
    worldPerPx: number
  } | null>(null)

  const accentHexRef = React.useRef(accentHex)
  accentHexRef.current = accentHex
  const activeBevelColor = React.useMemo(() => {
    if (!bevelEntries.length) return resolveBevelEntryColor(null, 0, accentHex)
    const idx = bevelEntries.findIndex((e) => e.id === activeBevelEntryId)
    const safeIdx = idx >= 0 ? idx : 0
    return resolveBevelEntryColor(bevelEntries[safeIdx], safeIdx, accentHex)
  }, [bevelEntries, activeBevelEntryId, accentHex])
  const activeBevelColorRef = React.useRef(activeBevelColor)
  activeBevelColorRef.current = activeBevelColor
  const bevelEntriesRef = React.useRef(bevelEntries)
  bevelEntriesRef.current = bevelEntries
  const lengthUnitRef = React.useRef(lengthUnit)
  lengthUnitRef.current = lengthUnit
  const selectionScopeRef = React.useRef(selectionScope)
  selectionScopeRef.current = selectionScope
  const showLiveRibbonRef = React.useRef(showLiveRibbon)
  showLiveRibbonRef.current = showLiveRibbon
  const onBevelToggleEdgesRef = React.useRef(onBevelToggleEdges)
  onBevelToggleEdgesRef.current = onBevelToggleEdges
  const onBevelSelectEdgesForDragRef = React.useRef(onBevelSelectEdgesForDrag)
  onBevelSelectEdgesForDragRef.current = onBevelSelectEdgesForDrag
  const onBevelDragSizeLiveRef = React.useRef(onBevelDragSizeLive)
  onBevelDragSizeLiveRef.current = onBevelDragSizeLive
  const onBevelDragSizeCommitRef = React.useRef(onBevelDragSizeCommit)
  onBevelDragSizeCommitRef.current = onBevelDragSizeCommit
  const onBevelStatusChangeRef = React.useRef(onBevelStatusChange)
  onBevelStatusChangeRef.current = onBevelStatusChange
  const onBevelWarningsChangeRef = React.useRef(onBevelWarningsChange)
  onBevelWarningsChangeRef.current = onBevelWarningsChange
  const onBevelDragOverlayChangeRef = React.useRef(onBevelDragOverlayChange)
  onBevelDragOverlayChangeRef.current = onBevelDragOverlayChange
  const onBevelHandleLabelChangeRef = React.useRef(onBevelHandleLabelChange)
  onBevelHandleLabelChangeRef.current = onBevelHandleLabelChange

  const emitHandleLabel = React.useCallback(
    (next: BevelHandleLabelState) => {
      const prev = lastHandleLabelRef.current
      if (
        prev.visible === next.visible &&
        prev.x === next.x &&
        prev.y === next.y &&
        prev.tipX === next.tipX &&
        prev.tipY === next.tipY &&
        prev.entryId === next.entryId &&
        prev.sizeMm === next.sizeMm &&
        prev.profile === next.profile &&
        prev.color === next.color
      ) {
        return
      }
      lastHandleLabelRef.current = next
      onBevelHandleLabelChangeRef.current?.(next)
    },
    []
  )

  const hideHandleLabel = React.useCallback(() => {
    const prev = lastHandleLabelRef.current
    if (!prev.visible) return
    emitHandleLabel({ ...prev, visible: false })
  }, [emitHandleLabel])

  const targetObj = React.useMemo(() => {
    if (toolMode !== "bevel" || selectedIds.length !== 1) return null
    const obj = objects.find((o) => o.id === selectedIds[0])
    if (!obj || obj.isAssembly || !obj.visible || obj.isGhostContext) return null
    return obj
  }, [toolMode, selectedIds, objects])

  const baseGeom = targetObj ? getStageInputGeometry(targetObj, "bevel") : null
  const scaleKey = targetObj
    ? `${targetObj.scale.sx}:${targetObj.scale.sy}:${targetObj.scale.sz}`
    : ""

  const topology = React.useMemo(() => {
    if (!targetObj || !baseGeom) return null
    return extractBevelTopology(baseGeom, targetObj.scale)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetObj?.id, baseGeom?.uuid, scaleKey])

  topoRef.current = topology
  targetObjIdRef.current = targetObj?.id ?? null
  const maxAllowedMmRef = React.useRef(50)
  if (targetObj?.baseDim) {
    const maxDimMm =
      Math.max(
        targetObj.baseDim.x * Math.abs(targetObj.scale.sx),
        targetObj.baseDim.y * Math.abs(targetObj.scale.sy),
        targetObj.baseDim.z * Math.abs(targetObj.scale.sz)
      ) * 10
    maxAllowedMmRef.current = Math.min(
      500,
      Math.max(50, Math.ceil(maxDimMm / 10) * 10)
    )
  } else {
    maxAllowedMmRef.current = 50
  }

  React.useEffect(() => {
    if (!baseGeom || !targetObj) {
      baseRaycastMeshRef.current = null
      return
    }
    ensureMeshBvh(baseGeom)
    baseRaycastMeshRef.current = new THREE.Mesh(baseGeom)
    return () => {
      baseRaycastMeshRef.current = null
    }
  }, [baseGeom, targetObj?.id])

  React.useEffect(() => {
    if (!topology) {
      onBevelStatusChangeRef.current?.(null)
      return
    }
    onBevelStatusChangeRef.current?.({
      tooDense: topology.tooDense,
      denseReason: topology.denseReason,
      triCount: topology.triCount,
      sharpSegmentCount: topology.sharpSegmentCount,
    })
  }, [topology])

  // Sync accent color into first bevel entry and active hover color when theme or active set changes
  React.useEffect(() => {
    const rig = rigRef.current
    if (!rig) return
    for (let i = 0; i < rig.entrySlots.length; i++) {
      if (i < bevelEntriesRef.current.length) {
        const col = resolveBevelEntryColor(
          bevelEntriesRef.current[i],
          i,
          accentHex
        )
        rig.entrySlots[i].lineMat.color.set(col)
        rig.entrySlots[i].ribbonMat.color.set(col)
        rig.entrySlots[i].outlineMat.color.set(col)
        rig.entrySlots[i].removedWedgeMat.color.set(col)
      }
    }
    const guideColor = new THREE.Color(0xe2e8f0).lerp(new THREE.Color(activeBevelColor), 0.35)
    rig.guideMat.color.copy(guideColor)
    rig.hoverMat.color.set(activeBevelColor)
    requestViewportRender()
  }, [accentHex, activeBevelColor, requestViewportRender])

  const syncBevelOverlayMatrix = React.useCallback(() => {
    const rig = rigRef.current
    const st = sceneRef.current as BevelSceneRef
    const objId = targetObjIdRef.current
    const cam = getCamera()
    if (!rig || !st?.scene || !objId) {
      if (rig) {
        rig.root.visible = false
        rig.handleRoot.visible = false
      }
      hideHandleLabel()
      return
    }
    if (!rig.root.parent) st.scene.add(rig.root)
    if (!rig.handleRoot.parent) st.scene.add(rig.handleRoot)

    // Keep LineMaterial screen resolutions exact
    if (st.renderer) {
      const rect = st.renderer.domElement.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        rig.guideMat.resolution.set(rect.width, rect.height)
        rig.hoverMat.resolution.set(rect.width, rect.height)
        rig.handleStemMat.resolution.set(rect.width, rect.height)
        for (const slot of rig.entrySlots) {
          slot.lineMat.resolution.set(rect.width, rect.height)
          slot.outlineMat.resolution.set(rect.width, rect.height)
        }
      }
    }

    const targetNode = st.meshMap?.get(objId) || st.objectMap?.get(objId)
    if (!targetNode) {
      rig.root.visible = false
      rig.handleRoot.visible = false
      hideHandleLabel()
      return
    }
    targetNode.updateWorldMatrix(true, false)
    rig.root.matrix.copy(targetNode.matrixWorld)
    rig.root.matrixWorldNeedsUpdate = true
    rig.root.updateMatrixWorld(true)
    rig.root.visible = true

    // Position 3D drag handle in world space with constant screen size
    const anchor = handleAnchorRef.current
    if (anchor && cam && st.renderer) {
      const rect = st.renderer.domElement.getBoundingClientRect()
      const baseWorld = anchor.localPoint.clone().applyMatrix4(targetNode.matrixWorld)
      const tipLocal = anchor.localPoint.clone().add(anchor.localDir)
      const dirWorld = tipLocal
        .applyMatrix4(targetNode.matrixWorld)
        .sub(baseWorld)
      if (dirWorld.lengthSq() > 1e-8) dirWorld.normalize()
      else dirWorld.set(0, 0, 1)

      const wpp = worldUnitsPerPixelAt(baseWorld, cam, rect.height)
      const stemLen = Math.max(3, wpp * 30)
      const knobRadius = Math.max(0.75, wpp * 5.2)
      const knobWorld = baseWorld.clone().addScaledVector(dirWorld, stemLen)
      anchor.knobWorldPos.copy(knobWorld)

      setLine2Positions(rig.handleStem, [
        baseWorld.x,
        baseWorld.y,
        baseWorld.z,
        knobWorld.x,
        knobWorld.y,
        knobWorld.z,
      ])

      rig.handleKnob.position.copy(knobWorld)
      rig.handleKnob.scale.setScalar(knobRadius)
      rig.handleRoot.visible = true

      if (!activeHandleDragRef.current && rect.width > 0 && rect.height > 0) {
        const placed = placeBevelLabel(
          knobWorld,
          baseWorld,
          cam,
          rect.width,
          rect.height
        )
        if (placed) {
          emitHandleLabel({
            visible: true,
            x: Math.round(placed.labelX),
            y: Math.round(placed.labelY),
            tipX: Math.round(placed.tipX),
            tipY: Math.round(placed.tipY),
            entryId: anchor.entryId,
            sizeMm: anchor.sizeMm,
            profile: anchor.profile,
            color: anchor.color,
          })
        } else {
          hideHandleLabel()
        }
      } else {
        hideHandleLabel()
      }
    } else {
      rig.handleRoot.visible = false
      hideHandleLabel()
    }
  }, [sceneRef, getCamera, emitHandleLabel, hideHandleLabel])

  // Update guide lines when topology changes
  React.useEffect(() => {
    const st = sceneRef.current as BevelSceneRef
    if (!topology || topology.tooDense || !st?.scene) {
      if (rigRef.current) {
        rigRef.current.root.visible = false
        rigRef.current.handleRoot.visible = false
        requestViewportRender()
      }
      hideHandleLabel()
      return
    }
    if (!rigRef.current) {
      rigRef.current = createBevelOverlayRig(accentHexRef.current)
      st.scene.add(rigRef.current.root)
      st.scene.add(rigRef.current.handleRoot)
    }
    const rig = rigRef.current
    setLine2Positions(rig.guideLines, buildUnscaledGuideCoords(topology))
    rig.guideMat.opacity = topology.segments.length > 1500 ? 0.34 : 0.52
    hoverSegIdxRef.current = -1
    rig.hoverLines.visible = false
    syncBevelOverlayMatrix()
    requestViewportRender()
  }, [topology, sceneRef, syncBevelOverlayMatrix, requestViewportRender])

  // Update active edge highlight, drag handle anchor, and live ribbon (visible while dragging/busy)
  React.useEffect(() => {
    const rig = rigRef.current
    if (!rig || !topology || topology.tooDense) {
      handleAnchorRef.current = null
      hideHandleLabel()
      onBevelWarningsChangeRef.current?.([])
      return
    }

    const activeEntry =
      bevelEntries.find((e) => e.id === activeBevelEntryId) ?? bevelEntries[0] ?? null
    const activeIdx = activeEntry
      ? bevelEntries.findIndex((e) => e.id === activeEntry.id)
      : 0

    const previewOnlySig =
      previewOnlyEdges === null ? "all" : JSON.stringify(previewOnlyEdges)
    const matchesPreviewOnly = (d: BevelEdgeDescriptor): boolean =>
      previewOnlyEdges !== null &&
      previewOnlyEdges.some(
        (p) =>
          p.closed === d.closed &&
          p.sign === d.sign &&
          Math.hypot(p.mid[0] - d.mid[0], p.mid[1] - d.mid[1], p.mid[2] - d.mid[2]) < 0.12
      )
    const activePreviewList: BevelModifierEntry[] =
      activeEntry && activeEntry.enabled && activeEntry.edges.length > 0
        ? [
            previewOnlyEdges !== null
              ? {
                  ...activeEntry,
                  edges: activeEntry.edges.filter(matchesPreviewOnly),
                }
              : activeEntry,
          ]
        : []
    const preview = buildBevelPreviewByEntry(topology, activePreviewList)

    const resVec = new THREE.Vector2(
      window.innerWidth || 1280,
      window.innerHeight || 720
    )
    const noRaycast = () => {}
    while (rig.entrySlots.length < bevelEntries.length) {
      const lineMat = new LineMaterial({
        color: 0x22d3ee,
        linewidth: 3,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
        depthWrite: false,
        resolution: resVec.clone(),
      })
      const line = new LineSegments2(makeEmptyLine2Geometry(), lineMat)
      line.visible = false
      line.renderOrder = 13
      line.raycast = noRaycast

      const ribbonMat = new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.15,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
        stencilWrite: false,
        stencilRef: 1,
        stencilFunc: THREE.EqualStencilFunc,
      })
      const ribbon = new THREE.Mesh(new THREE.BufferGeometry(), ribbonMat)
      ribbon.visible = false
      ribbon.renderOrder = 10
      ribbon.raycast = noRaycast

      const outlineMat = new LineMaterial({
        color: 0x22d3ee,
        linewidth: 2.5,
        transparent: true,
        opacity: 1,
        depthTest: false,
        depthWrite: false,
        stencilWrite: false,
        stencilRef: 1,
        stencilFunc: THREE.EqualStencilFunc,
        resolution: resVec.clone(),
      })
      const outline = new LineSegments2(makeEmptyLine2Geometry(), outlineMat)
      outline.visible = false
      outline.renderOrder = 11
      outline.raycast = noRaycast

      const removedWedgeMaskMat = new THREE.MeshBasicMaterial({
        colorWrite: false,
        depthWrite: false,
        depthTest: true,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        stencilWrite: true,
        stencilRef: 1,
        stencilFunc: THREE.AlwaysStencilFunc,
        stencilZPass: THREE.ReplaceStencilOp,
      })
      const removedWedgeMask = new THREE.Mesh(
        new THREE.BufferGeometry(),
        removedWedgeMaskMat
      )
      removedWedgeMask.visible = false
      removedWedgeMask.renderOrder = 9
      removedWedgeMask.raycast = noRaycast

      const removedWedgeMat = new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: true,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
      const removedWedge = new THREE.Mesh(
        removedWedgeMask.geometry,
        removedWedgeMat
      )
      removedWedge.visible = false
      removedWedge.renderOrder = 12
      removedWedge.raycast = noRaycast

      rig.entryGroup.add(removedWedgeMask, ribbon, outline, removedWedge, line)
      rig.entrySlots.push({
        line,
        lineMat,
        ribbon,
        ribbonMat,
        outline,
        outlineMat,
        removedWedge,
        removedWedgeMat,
        removedWedgeMask,
        removedWedgeMaskMat,
        hasLine: false,
        hasOutline: false,
        hasRemovedWedge: false,
        lastTopo: null,
        lineSig: "",
        previewSig: "",
      })
    }

    while (rig.entrySlots.length > bevelEntries.length) {
      const extra = rig.entrySlots.pop()
      if (extra) disposeEntrySlot(extra)
    }

    for (let i = 0; i < bevelEntries.length; i++) {
      const slot = rig.entrySlots[i]
      const entry = bevelEntries[i]
      const entryColor = resolveBevelEntryColor(entry, i, accentHexRef.current)
      const isAct = entry.id === activeEntry?.id

      // Selected edge lines (only rebuild geometry when topology or entry edges change)
      const entryLineSig = JSON.stringify(entry.edges)
      if (slot.lastTopo !== topology || slot.lineSig !== entryLineSig) {
        const segIds: string[] = []
        for (const desc of entry.edges) {
          const match = resolveEdgeDescriptor(topology, desc)
          if (!match) continue
          if (match.target === "chain") segIds.push(...match.chain.segmentIds)
          else segIds.push(match.segment.id)
        }
        const coords = buildUnscaledSegmentCoords(topology, segIds)
        slot.hasLine = coords.length >= 6
        setLine2Positions(slot.line, coords)
        slot.lineSig = entryLineSig
        if (!isAct) slot.previewSig = ""
      }
      if (!entry.enabled) {
        slot.line.visible = false
        slot.ribbon.visible = false
        slot.outline.visible = false
        slot.removedWedge.visible = false
        slot.removedWedgeMask.visible = false
        if (slot.lastTopo !== topology) slot.previewSig = ""
        slot.lastTopo = topology
        continue
      }
      slot.lineMat.color.set(entryColor)
      slot.lineMat.linewidth = isAct ? 3.5 : 1.75
      slot.lineMat.opacity = isAct ? 1.0 : 0.65
      slot.line.visible = slot.hasLine
      slot.line.renderOrder = isAct ? 14 : 13

      // Live bevel ribbon & outline in the exact same color as this entry (active entry only)
      slot.ribbonMat.color.set(entryColor)
      slot.outlineMat.color.set(entryColor)
      slot.removedWedgeMat.color.set(entryColor)

      if (isAct) {
        const previewItem = preview.items[0]
        const entryPreviewSig = `${entry.enabled ? 1 : 0}:${entry.profile}:${entry.sizeMm}:${entryLineSig}:${previewOnlySig}`
        if (slot.lastTopo !== topology || slot.previewSig !== entryPreviewSig) {
          slot.ribbon.geometry.dispose()
          slot.removedWedge.geometry.dispose()
          if (previewItem) {
            slot.ribbon.geometry = previewItem.ribbon
            const outPos = previewItem.outline.getAttribute("position")
            const coords = outPos ? (outPos.array as Float32Array) : []
            slot.hasOutline = coords.length >= 6
            setLine2Positions(slot.outline, coords)
            previewItem.outline.dispose()
            slot.removedWedge.geometry = previewItem.removedWedge
            slot.removedWedgeMask.geometry = previewItem.removedWedge
            const wedgePos = previewItem.removedWedge.getAttribute("position")
            slot.hasRemovedWedge = Boolean(wedgePos && wedgePos.count >= 3)
          } else {
            const emptyWedge = new THREE.BufferGeometry()
            slot.ribbon.geometry = new THREE.BufferGeometry()
            slot.hasOutline = false
            slot.outline.visible = false
            slot.removedWedge.geometry = emptyWedge
            slot.removedWedgeMask.geometry = emptyWedge
            slot.hasRemovedWedge = false
            slot.removedWedge.visible = false
            slot.removedWedgeMask.visible = false
          }
          slot.previewSig = entryPreviewSig
        } else if (previewItem) {
          previewItem.ribbon.dispose()
          previewItem.outline.dispose()
          previewItem.removedWedge.dispose()
        }

        slot.ribbonMat.stencilFunc = slot.hasRemovedWedge
          ? THREE.EqualStencilFunc
          : THREE.AlwaysStencilFunc
        slot.ribbonMat.depthTest = false
        slot.outlineMat.stencilFunc = slot.hasRemovedWedge
          ? THREE.EqualStencilFunc
          : THREE.AlwaysStencilFunc
        slot.outlineMat.depthTest = false
      } else if (slot.lastTopo !== topology) {
        slot.previewSig = ""
      }
      slot.lastTopo = topology

      const showEntryRibbon = showLiveRibbonRef.current && isAct && entry.enabled
      slot.ribbon.visible = showEntryRibbon
      slot.outline.visible = showEntryRibbon && slot.hasOutline
      slot.removedWedge.visible = showEntryRibbon && slot.hasRemovedWedge
      slot.removedWedgeMask.visible = showEntryRibbon && slot.hasRemovedWedge
    }

    // Place 3D drag handle on the last edge of the active entry (even at size 0 so user can drag up)
    let nextAnchor: typeof handleAnchorRef.current = null
    if (activeEntry && activeEntry.enabled && activeEntry.edges.length > 0) {
      const activeColor = resolveBevelEntryColor(
        activeEntry,
        Math.max(0, activeIdx),
        accentHexRef.current
      )
      rig.handleKnobMat.color.set(activeColor)
      rig.handleStemMat.color.set(activeColor)

      const { sx, sy, sz } = topology.scale
      const lastDesc = activeEntry.edges[activeEntry.edges.length - 1]
      const lastMatch = resolveEdgeDescriptor(topology, lastDesc)
      if (lastMatch) {
        let midScaled: THREE.Vector3
        let bisector: THREE.Vector3
        if (lastMatch.target === "chain") {
          const ch = lastMatch.chain
          const idx = Math.floor(ch.segNormalsL.length / 2)
          const p0 = ch.points[idx]
          const p1 = ch.points[(idx + 1) % ch.points.length]
          midScaled = p0.clone().add(p1).multiplyScalar(0.5)
          bisector = ch.segNormalsL[idx].clone().add(ch.segNormalsR[idx])
        } else {
          const s = lastMatch.segment
          midScaled = s.start.clone().add(s.end).multiplyScalar(0.5)
          bisector = s.normalL.clone().add(s.normalR)
        }
        if (bisector.lengthSq() > 1e-8) bisector.normalize()
        else bisector.set(0, 0, 1)
        nextAnchor = {
          entryId: activeEntry.id,
          sizeMm: activeEntry.sizeMm,
          profile: activeEntry.profile,
          color: activeColor,
          localPoint: new THREE.Vector3(
            midScaled.x / sx,
            midScaled.y / sy,
            midScaled.z / sz
          ),
          localDir: new THREE.Vector3(
            bisector.x / sx,
            bisector.y / sy,
            bisector.z / sz
          ),
          sign: lastDesc.sign,
          knobWorldPos: new THREE.Vector3(),
        }
      }
    }

    handleAnchorRef.current = nextAnchor

    onBevelWarningsChangeRef.current?.(preview.warnings)
    syncBevelOverlayMatrix()
    requestViewportRender()
  }, [
    topology,
    bevelEntries,
    activeBevelEntryId,
    previewOnlyEdges,
    syncBevelOverlayMatrix,
    requestViewportRender,
  ])

  // Toggle live ribbon/outline visibility only for the active set without rebuilding geometries
  React.useEffect(() => {
    const rig = rigRef.current
    if (!rig) return
    const activeEntry =
      bevelEntries.find((e) => e.id === activeBevelEntryId) ?? bevelEntries[0] ?? null
    for (let i = 0; i < rig.entrySlots.length; i++) {
      const slot = rig.entrySlots[i]
      if (i >= bevelEntries.length) {
        slot.ribbon.visible = false
        slot.outline.visible = false
        slot.removedWedge.visible = false
        slot.removedWedgeMask.visible = false
        continue
      }
      const entry = bevelEntries[i]
      const isAct = entry.id === activeEntry?.id
      const showEntryRibbon = showLiveRibbon && isAct && entry.enabled
      slot.ribbon.visible = showEntryRibbon
      slot.outline.visible = showEntryRibbon && slot.hasOutline
      slot.removedWedge.visible = showEntryRibbon && slot.hasRemovedWedge
      slot.removedWedgeMask.visible = showEntryRibbon && slot.hasRemovedWedge
    }
    requestViewportRender()
  }, [showLiveRibbon, activeBevelEntryId, bevelEntries, requestViewportRender])

  React.useEffect(() => {
    return () => {
      if (hoverRafRef.current !== null) {
        window.cancelAnimationFrame(hoverRafRef.current)
        hoverRafRef.current = null
      }
      if (rigRef.current) {
        disposeBevelOverlayRig(rigRef.current)
        rigRef.current = null
      }
      hideHandleLabel()
    }
  }, [hideHandleLabel])

  const pickTemps = React.useMemo(
    () => ({
      invScaleMat: new THREE.Matrix4(),
      scaledToWorld: new THREE.Matrix4(),
      worldToScaled: new THREE.Matrix4(),
      mvp: new THREE.Matrix4(),
      camInScaled: new THREE.Vector3(),
      midScaled: new THREE.Vector3(),
      midWorld: new THREE.Vector3(),
      aWorld: new THREE.Vector3(),
      bWorld: new THREE.Vector3(),
      tmpOnRay: new THREE.Vector3(),
      tmpOnSeg: new THREE.Vector3(),
      tmpOnSegScaled: new THREE.Vector3(),
      tmpDelta: new THREE.Vector3(),
      raycaster: new THREE.Raycaster(),
      pointerNdc: new THREE.Vector2(),
    }),
    []
  )

  const isHoveringBevelHandle = React.useCallback(
    (clientX: number, clientY: number, isTouch: boolean): boolean => {
      const anchor = handleAnchorRef.current
      const st = sceneRef.current as BevelSceneRef
      const cam = getCamera()
      if (!anchor || !st?.renderer || !cam || !rigRef.current?.handleRoot.visible) {
        return false
      }
      const rect = st.renderer.domElement.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return false
      const p = anchor.knobWorldPos.clone().project(cam)
      if (p.z > 1) return false
      const sx = rect.left + (p.x + 1) * 0.5 * rect.width
      const sy = rect.top + (1 - p.y) * 0.5 * rect.height
      const hitRadius = isTouch ? 28 : 18
      return Math.hypot(clientX - sx, clientY - sy) <= hitRadius
    },
    [sceneRef, getCamera]
  )

  const beginBevelDragFromAnchor = React.useCallback(
    (
      entryId: string,
      sizeMm: number,
      baseWorld: THREE.Vector3,
      tipWorld: THREE.Vector3,
      clientX: number,
      clientY: number
    ): boolean => {
      const st = sceneRef.current as BevelSceneRef
      const cam = getCamera()
      if (!st?.renderer || !cam) return false
      const rect = st.renderer.domElement.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return false

      const baseProj = baseWorld.clone().project(cam)
      const tipProj = tipWorld.clone().project(cam)

      let ax = (tipProj.x - baseProj.x) * rect.width * 0.5
      let ay = -(tipProj.y - baseProj.y) * rect.height * 0.5
      const aLen = Math.hypot(ax, ay)
      if (aLen > 4) {
        ax /= aLen
        ay /= aLen
      } else {
        ax = 1
        ay = 0
      }

      const entryProfile: BevelProfile =
        bevelEntriesRef.current.find((e) => e.id === entryId)?.profile ?? "chamfer"
      const startSignedMm = entryProfile === "fillet" ? -sizeMm : sizeMm
      const worldPerPx = worldUnitsPerPixelAt(baseWorld, cam, rect.height)
      const placed = placeBevelLabel(
        tipWorld,
        baseWorld,
        cam,
        rect.width,
        rect.height
      )
      const overlayX = placed
        ? Math.round(placed.labelX)
        : Math.round((tipProj.x + 1) * 0.5 * rect.width)
      const overlayY = placed
        ? Math.round(placed.labelY)
        : Math.round((1 - tipProj.y) * 0.5 * rect.height) - 14
      const tipX = placed ? Math.round(placed.tipX) : undefined
      const tipY = placed ? Math.round(placed.tipY) : undefined
      activeHandleDragRef.current = {
        entryId,
        startX: clientX,
        startY: clientY,
        overlayX,
        overlayY,
        tipX,
        tipY,
        startSignedMm,
        lastProfile: entryProfile,
        axisScreenX: ax,
        axisScreenY: ay,
        worldPerPx,
      }
      hideHandleLabel()
      onBevelDragOverlayChangeRef.current?.({
        visible: true,
        x: overlayX,
        y: overlayY,
        tipX,
        tipY,
        label: `${fmt(lengthToDisplay(sizeMm / 10, lengthUnitRef.current))} ${lengthUnitRef.current}`,
        profile: entryProfile,
      })
      return true
    },
    [sceneRef, getCamera, hideHandleLabel]
  )

  const tryStartBevelHandleDrag = React.useCallback(
    (clientX: number, clientY: number, isTouch: boolean): boolean => {
      if (!isHoveringBevelHandle(clientX, clientY, isTouch)) return false
      const anchor = handleAnchorRef.current
      const st = sceneRef.current as BevelSceneRef
      const objId = targetObjIdRef.current
      if (!anchor || !st || !objId) return false
      const targetNode = st.meshMap?.get(objId) || st.objectMap?.get(objId)
      if (!targetNode) return false

      targetNode.updateWorldMatrix(true, false)
      const baseWorld = anchor.localPoint.clone().applyMatrix4(targetNode.matrixWorld)
      return beginBevelDragFromAnchor(
        anchor.entryId,
        anchor.sizeMm,
        baseWorld,
        anchor.knobWorldPos,
        clientX,
        clientY
      )
    },
    [isHoveringBevelHandle, sceneRef, beginBevelDragFromAnchor]
  )

  const updateBevelHandleDrag = React.useCallback(
    (clientX: number, clientY: number): boolean => {
      const drag = activeHandleDragRef.current
      if (!drag) return false
      const st = sceneRef.current as BevelSceneRef
      const deltaPx =
        (clientX - drag.startX) * drag.axisScreenX +
        (clientY - drag.startY) * drag.axisScreenY
      // Dragging inward (towards model) -> Chamfer (+); outward past 0 (with ~7px 0-snap) -> Fillet (-)
      const mmPerPx = Math.max(0.025, drag.worldPerPx * 0.85)
      const deltaMm = -deltaPx * mmPerPx
      const rawSigned = drag.startSignedMm + deltaMm
      const snapHalfMm = Math.max(0.35, Math.min(2.0, 7 * mmPerPx))
      const maxDragMm = maxAllowedMmRef.current
      const snappedSigned =
        Math.abs(rawSigned) <= snapHalfMm
          ? 0
          : Math.max(-maxDragMm, Math.min(maxDragMm, Math.round(rawSigned * 20) / 20))
      const nextMm = Math.abs(snappedSigned)
      const nextProfile: BevelProfile =
        snappedSigned < 0
          ? "fillet"
          : snappedSigned > 0
            ? "chamfer"
            : drag.lastProfile
      drag.lastProfile = nextProfile
      onBevelDragSizeLiveRef.current?.(drag.entryId, nextMm, nextProfile)
      if (st?.renderer) {
        onBevelDragOverlayChangeRef.current?.({
          visible: true,
          x: drag.overlayX,
          y: drag.overlayY,
          tipX: drag.tipX,
          tipY: drag.tipY,
          label: `${fmt(lengthToDisplay(nextMm / 10, lengthUnitRef.current))} ${lengthUnitRef.current}`,
          profile: nextProfile,
        })
      }
      return true
    },
    [sceneRef]
  )

  const endBevelHandleDrag = React.useCallback((): boolean => {
    if (!activeHandleDragRef.current) return false
    activeHandleDragRef.current = null
    onBevelDragOverlayChangeRef.current?.({ visible: false, x: 0, y: 0, label: "" })
    onBevelDragSizeCommitRef.current?.()
    syncBevelOverlayMatrix()
    return true
  }, [syncBevelOverlayMatrix])

  const pickSegmentAt = React.useCallback(
    (
      clientX: number,
      clientY: number,
      isTouch: boolean
    ): {
      segIdx: number
      preferredNormal?: THREE.Vector3
      sideKey: string
    } => {
      const topo = topoRef.current
      const st = sceneRef.current as BevelSceneRef
      const cam = getCamera()
      const objId = targetObjIdRef.current
      if (
        !topo ||
        topo.tooDense ||
        topo.pickSegmentCount === 0 ||
        !st?.renderer ||
        !cam ||
        !objId
      ) {
        return { segIdx: -1, sideKey: "" }
      }
      const targetNode = st.meshMap?.get(objId) || st.objectMap?.get(objId)
      if (!targetNode) return { segIdx: -1, sideKey: "" }

      const rect = st.renderer.domElement.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return { segIdx: -1, sideKey: "" }
      const localX = clientX - rect.left
      const localY = clientY - rect.top
      const thresholdPx = isTouch ? 24 : 12
      const thresholdSq = thresholdPx * thresholdPx

      targetNode.updateWorldMatrix(true, false)
      cam.updateMatrixWorld()

      const {
        invScaleMat,
        scaledToWorld,
        worldToScaled,
        mvp,
        camInScaled,
        aWorld,
        bWorld,
        tmpOnRay,
        tmpOnSeg,
        tmpOnSegScaled,
        tmpDelta,
        raycaster,
        pointerNdc,
      } = pickTemps

      const isOrthoCam = cam instanceof THREE.OrthographicCamera
      invScaleMat.makeScale(1 / topo.scale.sx, 1 / topo.scale.sy, 1 / topo.scale.sz)
      scaledToWorld.multiplyMatrices(targetNode.matrixWorld, invScaleMat)
      worldToScaled.copy(scaledToWorld).invert()
      mvp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(scaledToWorld)
      camInScaled.copy(cam.position).applyMatrix4(worldToScaled)
      pointerNdc.set((localX / rect.width) * 2 - 1, -(localY / rect.height) * 2 + 1)
      raycaster.setFromCamera(pointerNdc, cam)
      const orthoViewScaled = isOrthoCam
        ? raycaster.ray.direction.clone().negate().transformDirection(worldToScaled)
        : null

      let occDist = Infinity
      let hitFaceNormalScaled: THREE.Vector3 | null = null
      const rayMesh = baseRaycastMeshRef.current
      if (rayMesh) {
        rayMesh.matrixWorld.copy(targetNode.matrixWorld)
        const hits = withFirstHitOnly(raycaster, () =>
          raycaster.intersectObject(rayMesh, false)
        )
        if (hits.length > 0) {
          occDist = hits[0].distance
          if (hits[0].face) {
            const n = hits[0].face.normal
            const scaledN = new THREE.Vector3(
              n.x / topo.scale.sx,
              n.y / topo.scale.sy,
              n.z / topo.scale.sz
            )
            if (topo.flipped) scaledN.negate()
            if (scaledN.lengthSq() > 1e-10) {
              hitFaceNormalScaled = scaledN.normalize()
            }
          }
        }
      }

      const m = mvp.elements
      const pos = topo.pickPositions
      const nA = topo.pickNormalsA
      const nB = topo.pickNormalsB
      const count = topo.pickSegmentCount
      const halfW = rect.width * 0.5
      const halfH = rect.height * 0.5

      let bestIdx = -1
      let bestScore = Infinity

      for (let i = 0; i < count; i++) {
        const p6 = i * 6
        const ax = pos[p6], ay = pos[p6 + 1], az = pos[p6 + 2]
        const bx = pos[p6 + 3], by = pos[p6 + 4], bz = pos[p6 + 5]

        const proj = projectClippedSegmentToScreen(
          ax,
          ay,
          az,
          bx,
          by,
          bz,
          m,
          halfW,
          halfH
        )
        if (!proj) continue
        const { sax, say, sbx, sby } = proj

        if (
          localX < Math.min(sax, sbx) - thresholdPx ||
          localX > Math.max(sax, sbx) + thresholdPx ||
          localY < Math.min(say, sby) - thresholdPx ||
          localY > Math.max(say, sby) + thresholdPx
        ) {
          continue
        }

        const dSq = distSqPointToSeg2D(localX, localY, sax, say, sbx, sby)
        if (dSq > thresholdSq) continue

        aWorld.set(ax, ay, az).applyMatrix4(scaledToWorld)
        bWorld.set(bx, by, bz).applyMatrix4(scaledToWorld)
        raycaster.ray.distanceSqToSegment(aWorld, bWorld, tmpOnRay, tmpOnSeg)
        tmpOnSegScaled.copy(tmpOnSeg).applyMatrix4(worldToScaled)

        const vx = orthoViewScaled ? orthoViewScaled.x : camInScaled.x - tmpOnSegScaled.x
        const vy = orthoViewScaled ? orthoViewScaled.y : camInScaled.y - tmpOnSegScaled.y
        const vz = orthoViewScaled ? orthoViewScaled.z : camInScaled.z - tmpOnSegScaled.z
        const n3 = i * 3
        const dA = vx * nA[n3] + vy * nA[n3 + 1] + vz * nA[n3 + 2]
        const dB = vx * nB[n3] + vy * nB[n3 + 1] + vz * nB[n3 + 2]
        if (dA < -0.15 && dB < -0.15) continue

        const camDist = isOrthoCam
          ? tmpDelta.subVectors(tmpOnSeg, raycaster.ray.origin).dot(raycaster.ray.direction)
          : cam.position.distanceTo(tmpOnSeg)
        const wpp = worldUnitsPerPixelAt(tmpOnSeg, cam, rect.height)
        const occTol = Math.min(8.0, Math.max(1.2, wpp * thresholdPx * 0.75))
        if (occDist < Infinity && camDist > occDist + occTol) continue

        const score = dSq + camDist * 1e-4
        if (score < bestScore) {
          bestScore = score
          bestIdx = i
        }
      }

      if (bestIdx === -1) return { segIdx: -1, sideKey: "" }

      // Determine which adjacent face (L or R) the cursor is hovering toward
      const seg = topo.segments[bestIdx]
      let preferredNormal: THREE.Vector3 | undefined
      let sideKey = ""

      if (hitFaceNormalScaled) {
        const dotL = hitFaceNormalScaled.dot(seg.normalL)
        const dotR = hitFaceNormalScaled.dot(seg.normalR)
        if (Math.abs(dotL - dotR) > 0.15) {
          if (dotL >= dotR) {
            preferredNormal = seg.normalL
            sideKey = "L"
          } else {
            preferredNormal = seg.normalR
            sideKey = "R"
          }
        }
      }

      if (!preferredNormal) {
        // Screen-space side-of-edge fallback: project face-inward tangents uL and uR
        const segMid = seg.start.clone().add(seg.end).multiplyScalar(0.5)
        const projectScreen = (pt: THREE.Vector3) => {
          const w = m[3] * pt.x + m[7] * pt.y + m[11] * pt.z + m[15]
          if (Math.abs(w) < 1e-5) return null
          const iw = 1 / w
          return {
            x: ((m[0] * pt.x + m[4] * pt.y + m[8] * pt.z + m[12]) * iw + 1) * halfW,
            y: (1 - (m[1] * pt.x + m[5] * pt.y + m[9] * pt.z + m[13]) * iw) * halfH,
          }
        }
        const sm = projectScreen(segMid)
        if (sm) {
          const uL = new THREE.Vector3().crossVectors(seg.normalL, seg.dir).normalize()
          const uR = new THREE.Vector3().crossVectors(seg.dir, seg.normalR).normalize()
          const pL = projectScreen(segMid.clone().add(uL))
          const pR = projectScreen(segMid.clone().add(uR))
          if (pL && pR) {
            const cx = localX - sm.x
            const cy = localY - sm.y
            const ldx = pL.x - sm.x
            const ldy = pL.y - sm.y
            const rdx = pR.x - sm.x
            const rdy = pR.y - sm.y
            const lLen = Math.hypot(ldx, ldy) || 1
            const rLen = Math.hypot(rdx, rdy) || 1
            const scoreL = (cx * ldx + cy * ldy) / lLen
            const scoreR = (cx * rdx + cy * rdy) / rLen
            if (scoreL >= scoreR) {
              preferredNormal = seg.normalL
              sideKey = "L"
            } else {
              preferredNormal = seg.normalR
              sideKey = "R"
            }
          }
        }
      }

      return { segIdx: bestIdx, preferredNormal, sideKey }
    },
    [sceneRef, getCamera, pickTemps]
  )

  const resolvePickTargets = React.useCallback(
    (segIdx: number, forceLoop: boolean, preferredNormal?: THREE.Vector3) => {
      const topo = topoRef.current
      if (!topo || segIdx < 0 || segIdx >= topo.segments.length) return null
      const seg = topo.segments[segIdx]
      const chainIdx = topo.pickChainIndex[segIdx]
      const chain = chainIdx >= 0 ? topo.chains[chainIdx] : undefined
      const scope: BevelSelectionScope = forceLoop ? "loop" : selectionScopeRef.current

      if (scope === "edge" || !chain) {
        return {
          sign: seg.sign,
          segmentIds: [seg.id],
          descriptors: [segmentToDescriptor(seg, topo.scale)],
        }
      }
      if (scope === "loop") {
        const loopIds = topo.getFaceLoopChainIds(chain.id, preferredNormal)
        const segIds: string[] = []
        const descs: BevelEdgeDescriptor[] = []
        for (const cid of loopIds) {
          const ch = topo.chainMap.get(cid)
          if (!ch) continue
          segIds.push(...ch.segmentIds)
          descs.push(chainToDescriptor(ch, topo.scale))
        }
        return {
          sign: chain.sign,
          segmentIds: segIds,
          descriptors: descs,
        }
      }
      return {
        sign: chain.sign,
        segmentIds: chain.segmentIds,
        descriptors: [chainToDescriptor(chain, topo.scale)],
      }
    },
    []
  )

  const clearHover = React.useCallback(() => {
    if (hoverRafRef.current !== null) {
      window.cancelAnimationFrame(hoverRafRef.current)
      hoverRafRef.current = null
    }
    pendingHoverRef.current = null
    lastHoverClientPosRef.current = null
    hoverForceLoopRef.current = false
    hoverSideKeyRef.current = ""
    if (hoverSegIdxRef.current === -1) return
    hoverSegIdxRef.current = -1
    const rig = rigRef.current
    if (rig) {
      rig.hoverLines.visible = false
      requestViewportRender()
    }
  }, [requestViewportRender])

  const updateHoverPreview = React.useCallback(
    (clientX: number, clientY: number, altKey: boolean, shiftKey = false) => {
      const topo = topoRef.current
      const rig = rigRef.current
      if (!topo || topo.tooDense || !rig) return

      const { segIdx, preferredNormal, sideKey } = pickSegmentAt(
        clientX,
        clientY,
        false
      )
      if (
        segIdx === hoverSegIdxRef.current &&
        altKey === hoverForceLoopRef.current &&
        shiftKey === hoverShiftKeyRef.current &&
        sideKey === hoverSideKeyRef.current
      ) {
        return
      }
      hoverSegIdxRef.current = segIdx
      hoverForceLoopRef.current = altKey
      hoverShiftKeyRef.current = shiftKey
      hoverSideKeyRef.current = sideKey
      if (segIdx === -1) {
        rig.hoverLines.visible = false
      } else {
        const targets = resolvePickTargets(segIdx, altKey, preferredNormal)
        if (targets) {
          let hoverColor = activeBevelColorRef.current
          if (shiftKey) {
            const ownerIdx = bevelEntriesRef.current.findIndex((entry) =>
              targets.descriptors.some((d) =>
                entry.edges.some(
                  (e) =>
                    e.closed === d.closed &&
                    e.sign === d.sign &&
                    Math.hypot(
                      e.mid[0] - d.mid[0],
                      e.mid[1] - d.mid[1],
                      e.mid[2] - d.mid[2]
                    ) < 0.12
                )
              )
            )
            if (ownerIdx >= 0) {
              hoverColor = resolveBevelEntryColor(
                bevelEntriesRef.current[ownerIdx],
                ownerIdx,
                accentHexRef.current
              )
            }
          }
          rig.hoverMat.color.set(hoverColor)
          setLine2Positions(
            rig.hoverLines,
            buildUnscaledSegmentCoords(topo, targets.segmentIds)
          )
        } else {
          rig.hoverLines.visible = false
        }
      }
      syncBevelOverlayMatrix()
      requestViewportRender()
    },
    [pickSegmentAt, resolvePickTargets, syncBevelOverlayMatrix, requestViewportRender]
  )

  React.useEffect(() => {
    if (toolMode !== "bevel") return
    const handleModifierChange = (altKey: boolean, shiftKey: boolean) => {
      if (
        altKey === hoverForceLoopRef.current &&
        shiftKey === hoverShiftKeyRef.current
      ) {
        return
      }
      const pos = lastHoverClientPosRef.current
      if (!pos || hoverSegIdxRef.current === -1) {
        hoverForceLoopRef.current = altKey
        hoverShiftKeyRef.current = shiftKey
        return
      }
      updateHoverPreview(pos.x, pos.y, altKey, shiftKey)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Alt" || e.key === "Shift") {
        handleModifierChange(e.altKey, e.shiftKey)
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Alt" || e.key === "Shift") {
        handleModifierChange(e.altKey, e.shiftKey)
      }
    }
    const onBlur = () => handleModifierChange(false, false)
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("keyup", onKeyUp)
    window.addEventListener("blur", onBlur)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("keyup", onKeyUp)
      window.removeEventListener("blur", onBlur)
    }
  }, [toolMode, updateHoverPreview])

  const handleBevelPointerMove = React.useCallback(
    (
      clientX: number,
      clientY: number,
      altKey: boolean,
      shiftKey = false
    ): "handle" | "edge" | "none" => {
      if (isHoveringBevelHandle(clientX, clientY, false)) {
        clearHover()
        return "handle"
      }
      lastHoverClientPosRef.current = { x: clientX, y: clientY }
      pendingHoverRef.current = { x: clientX, y: clientY, altKey, shiftKey }
      if (hoverRafRef.current === null) {
        hoverRafRef.current = window.requestAnimationFrame(() => {
          hoverRafRef.current = null
          const p = pendingHoverRef.current
          pendingHoverRef.current = null
          if (!p) return
          updateHoverPreview(p.x, p.y, p.altKey, p.shiftKey)
          const st = sceneRef.current as BevelSceneRef
          if (
            st?.renderer &&
            st.toolMode === "bevel" &&
            !activeHandleDragRef.current
          ) {
            st.renderer.domElement.style.cursor =
              hoverSegIdxRef.current !== -1 ? "crosshair" : "default"
          }
        })
      }
      return hoverSegIdxRef.current !== -1 ? "edge" : "none"
    },
    [isHoveringBevelHandle, clearHover, updateHoverPreview]
  )

  const handleBevelTap = React.useCallback(
    (
      clientX: number,
      clientY: number,
      isTouch: boolean,
      forceLoop: boolean,
      shiftKey = false
    ): boolean => {
      const { segIdx, preferredNormal } = pickSegmentAt(clientX, clientY, isTouch)
      if (segIdx === -1) return false
      const targets = resolvePickTargets(segIdx, forceLoop, preferredNormal)
      if (!targets || targets.descriptors.length === 0) return false
      onBevelToggleEdgesRef.current?.(targets.descriptors, shiftKey)
      return true
    },
    [pickSegmentAt, resolvePickTargets]
  )

  const hasBevelEdgeAt = React.useCallback(
    (clientX: number, clientY: number, isTouch: boolean): boolean => {
      return pickSegmentAt(clientX, clientY, isTouch).segIdx !== -1
    },
    [pickSegmentAt]
  )

  const tryStartBevelEdgeDrag = React.useCallback(
    (
      clientX: number,
      clientY: number,
      isTouch: boolean,
      forceLoop: boolean
    ): boolean => {
      const topo = topoRef.current
      const st = sceneRef.current as BevelSceneRef
      const cam = getCamera()
      const objId = targetObjIdRef.current
      if (!topo || !st?.renderer || !cam || !objId) return false
      const targetNode = st.meshMap?.get(objId) || st.objectMap?.get(objId)
      if (!targetNode) return false

      const { segIdx, preferredNormal } = pickSegmentAt(clientX, clientY, isTouch)
      if (segIdx === -1) return false
      const targets = resolvePickTargets(segIdx, forceLoop, preferredNormal)
      if (!targets || targets.descriptors.length === 0) return false

      const started = onBevelSelectEdgesForDragRef.current?.(targets.descriptors)
      if (!started) return false

      const seg = topo.segments[segIdx]
      const { sx, sy, sz } = topo.scale
      const midScaled = seg.start.clone().add(seg.end).multiplyScalar(0.5)
      const bisector = seg.normalL.clone().add(seg.normalR)
      if (bisector.lengthSq() > 1e-8) bisector.normalize()
      else bisector.set(0, 0, 1)

      const localPoint = new THREE.Vector3(
        midScaled.x / sx,
        midScaled.y / sy,
        midScaled.z / sz
      )
      const localDir = new THREE.Vector3(
        bisector.x / sx,
        bisector.y / sy,
        bisector.z / sz
      )

      targetNode.updateWorldMatrix(true, false)
      const baseWorld = localPoint.clone().applyMatrix4(targetNode.matrixWorld)
      const dirWorld = localPoint
        .clone()
        .add(localDir)
        .applyMatrix4(targetNode.matrixWorld)
        .sub(baseWorld)
      if (dirWorld.lengthSq() > 1e-8) dirWorld.normalize()
      else dirWorld.set(0, 0, 1)

      const rect = st.renderer.domElement.getBoundingClientRect()
      const wpp = worldUnitsPerPixelAt(baseWorld, cam, rect.height)
      const stemLen = Math.max(3, wpp * 30)
      const tipWorld = baseWorld.clone().addScaledVector(dirWorld, stemLen)

      clearHover()
      return beginBevelDragFromAnchor(
        started.entryId,
        started.sizeMm,
        baseWorld,
        tipWorld,
        clientX,
        clientY
      )
    },
    [
      sceneRef,
      getCamera,
      pickSegmentAt,
      resolvePickTargets,
      clearHover,
      beginBevelDragFromAnchor,
    ]
  )

  return {
    syncBevelOverlayMatrix,
    handleBevelPointerMove,
    handleBevelTap,
    clearBevelHover: clearHover,
    hasBevelEdgeAt,
    tryStartBevelEdgeDrag,
    tryStartBevelHandleDrag,
    updateBevelHandleDrag,
    endBevelHandleDrag,
  }
}
