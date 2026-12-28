import * as React from "react"
import * as THREE from "three"
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import type {
  ArrayAxis,
  ArrayParams,
  ArraySpacingMode,
  LengthUnit,
  SceneControllerHandle,
  SceneObject,
  ToolMode,
} from "../../types/editor"
import {
  computeArrayTransforms,
  computeSelectionBoundsMm,
  radialPlaneBasis,
  type SelectionBoundsMm,
} from "../../three/arrayOps"
import { selectionRoots } from "../../utils/objectGroups"
import { lengthToDisplay } from "../../utils/dimUnits"
import { fmt } from "../../utils/format"
import { TRANSFORM_AXIS_CSS } from "../../three/transformBoxRig"
import {
  positionDragSnap,
  rotationDragSnap,
  snapToStep,
} from "../../utils/transformSnap"

export interface ArrayDragOverlayState {
  visible: boolean
  x: number
  y: number
  label: React.ReactNode
  color?: string
}

export interface ArrayHandlePill {
  id: string
  kind: "radial" | "linear" | "grid"
  axis?: ArrayAxis
  count: number
  min: number
  max: number
  color: string
  x: number
  y: number
}

export interface UseViewportArrayPreviewOptions {
  toolMode: ToolMode
  arrayParams?: ArrayParams
  selectedIds: string[]
  objects: SceneObject[]
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  cameraRef?: React.MutableRefObject<{
    getCamera: () => THREE.Camera
    controls: OrbitControls
  } | null>
  onArrayParamsChange?: React.Dispatch<React.SetStateAction<ArrayParams>>
  lengthUnit?: LengthUnit
  snapEnabled?: boolean
  snapStepMm?: number
  requestViewportRender: () => void
  accent: string
}

function disposeGroupResources(group: THREE.Group): void {
  const disposedMaterials = new Set<THREE.Material>()
  while (group.children.length > 0) {
    const child = group.children.pop()!
    child.traverse((node) => {
      if (
        node instanceof THREE.Mesh ||
        node instanceof THREE.Line ||
        node instanceof THREE.LineLoop
      ) {
        if (!node.userData?.sharedGeometry) {
          node.geometry?.dispose()
        }
        const mat = node.material
        if (Array.isArray(mat)) {
          for (const m of mat) {
            if (!disposedMaterials.has(m)) {
              disposedMaterials.add(m)
              m.dispose()
            }
          }
        } else if (mat && !disposedMaterials.has(mat)) {
          disposedMaterials.add(mat)
          mat.dispose()
        }
      }
    })
  }
}

interface SourceMeshEntry {
  geometry: THREE.BufferGeometry
  matrixWorld: THREE.Matrix4
  color: string
  isHole: boolean
}

function collectSourceMeshes(
  rootObj3d: THREE.Object3D,
  fallbackColor: string,
  fallbackIsHole: boolean
): SourceMeshEntry[] {
  rootObj3d.updateMatrixWorld(true)
  const entries: SourceMeshEntry[] = []
  rootObj3d.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    if (!node.visible || !node.geometry) return
    if (
      node.userData?.isHelper ||
      node.userData?.isGizmo ||
      node.userData?.isOverlay ||
      node.userData?.isPlate
    ) {
      return
    }
    const name = node.name || ""
    if (name.startsWith("__")) return

    let color = fallbackColor
    let isHole = fallbackIsHole
    if (node.userData?.isHole === true) {
      isHole = true
    } else if (node.userData?.isHole === false) {
      isHole = false
    }
    const mat = node.material
    if (mat instanceof THREE.MeshStandardMaterial && mat.color && !isHole) {
      color = `#${mat.color.getHexString()}`
    }
    entries.push({
      geometry: node.geometry,
      matrixWorld: node.matrixWorld.clone(),
      color,
      isHole,
    })
  })
  return entries
}

function computeBoundsFromSourceMeshes(
  sourceMeshes: SourceMeshEntry[],
  roots: SceneObject[],
  objects: SceneObject[]
): SelectionBoundsMm | null {
  if (!sourceMeshes.length) {
    return computeSelectionBoundsMm(
      objects,
      roots.map((r) => r.id)
    )
  }

  const worldBox = new THREE.Box3()
  const corner = new THREE.Vector3()
  let hasBounds = false

  for (const src of sourceMeshes) {
    const geom = src.geometry
    if (!geom.boundingBox) geom.computeBoundingBox()
    const bb = geom.boundingBox
    if (!bb || bb.isEmpty()) continue
    for (let ix = 0; ix < 2; ix++) {
      for (let iy = 0; iy < 2; iy++) {
        for (let iz = 0; iz < 2; iz++) {
          corner.set(
            ix ? bb.max.x : bb.min.x,
            iy ? bb.max.y : bb.min.y,
            iz ? bb.max.z : bb.min.z
          )
          corner.applyMatrix4(src.matrixWorld)
          worldBox.expandByPoint(corner)
        }
      }
    }
    hasBounds = true
  }

  if (!hasBounds || worldBox.isEmpty()) {
    return computeSelectionBoundsMm(
      objects,
      roots.map((r) => r.id)
    )
  }

  const centerMm = new THREE.Vector3()
  const sizeMm = new THREE.Vector3()
  worldBox.getCenter(centerMm)
  worldBox.getSize(sizeMm)

  let localSizeMm: THREE.Vector3 | undefined
  let singleWorldQuat: THREE.Quaternion | undefined

  if (roots.length === 1 && sourceMeshes.length === 1 && !roots[0].isAssembly) {
    const src = sourceMeshes[0]
    const pos = new THREE.Vector3()
    const quat = new THREE.Quaternion()
    const scl = new THREE.Vector3()
    src.matrixWorld.decompose(pos, quat, scl)
    singleWorldQuat = quat
    const bb = src.geometry.boundingBox
    if (bb && !bb.isEmpty()) {
      localSizeMm = new THREE.Vector3(
        (bb.max.x - bb.min.x) * Math.abs(scl.x),
        (bb.max.y - bb.min.y) * Math.abs(scl.y),
        (bb.max.z - bb.min.z) * Math.abs(scl.z)
      )
    }
  } else {
    localSizeMm = sizeMm.clone()
  }

  return {
    centerMm,
    sizeMm,
    localSizeMm,
    singleWorldQuat,
  }
}

function buildCircleLoopGeometry(
  center: THREE.Vector3,
  axisDir: THREE.Vector3,
  radius: number,
  segments = 64
): THREE.BufferGeometry {
  const n = axisDir.clone().normalize()
  const ref = Math.abs(n.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)
  const u = new THREE.Vector3().crossVectors(n, ref).normalize()
  const v = new THREE.Vector3().crossVectors(n, u).normalize()
  const pts: THREE.Vector3[] = []
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2
    pts.push(
      center
        .clone()
        .addScaledVector(u, Math.cos(t) * radius)
        .addScaledVector(v, Math.sin(t) * radius)
    )
  }
  return new THREE.BufferGeometry().setFromPoints(pts)
}

function projectRayOntoAxis(
  ray: THREE.Ray,
  origin: THREE.Vector3,
  axisDir: THREE.Vector3
): number | null {
  const d = axisDir
  const r = ray.direction
  const w = origin.clone().sub(ray.origin)
  const b = d.dot(r)
  const denom = 1 - b * b
  if (denom < 1e-4) return null
  return (b * r.dot(w) - d.dot(w)) / denom
}

function pillsMetaEqual(a: ArrayHandlePill[], b: ArrayHandlePill[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].id !== b[i].id ||
      a[i].count !== b[i].count ||
      a[i].color !== b[i].color
    ) {
      return false
    }
  }
  return true
}

const AXIS_HEX: Record<ArrayAxis, string> = TRANSFORM_AXIS_CSS

interface RadialGeomState {
  centerMm: THREE.Vector3
  pivotMm: THREE.Vector3
  axisDir: THREE.Vector3
  radiusMm: number
  basisU: THREE.Vector3
  basisV: THREE.Vector3
  pivotMesh: THREE.Mesh
  pivotHitMesh: THREE.Mesh
  pivotHaloMesh: THREE.LineLoop
  dirDeg: number
  count: number
}

interface LinearLineState {
  originMm: THREE.Vector3
  endMm: THREE.Vector3
  count: number
  spacingMode: "total" | "step"
  endMesh: THREE.Mesh
  endHaloMesh: THREE.LineLoop
  endHitMesh: THREE.Mesh
  zMesh: THREE.Mesh
  zStemLine: THREE.Line
  zHitMesh: THREE.Mesh
}

interface GridHandleEntry {
  axis: ArrayAxis
  dir: THREE.Vector3
  originMm: THREE.Vector3
  count: number
  sizeMm: number
  endT: number
  spacingMode: ArraySpacingMode
  handleMesh: THREE.Mesh
  haloMesh: THREE.LineLoop
  hitMesh: THREE.Mesh
}

const PLATE_SNAP_MM = 4
const ZERO_RADIUS_SNAP_MM = 2
const AXIS_ALIGN_SNAP_MM = 5
const AXIS_ALIGN_SNAP_DEG = 5
const PLATE_AXIS_SNAP_MM = 4

function detectAlignedAxis(v: THREE.Vector3): ArrayAxis | null {
  const ax = Math.abs(v.x)
  const ay = Math.abs(v.y)
  const az = Math.abs(v.z)
  if (ax > 0.05 && ay < 0.05 && az < 0.05) return "x"
  if (ay > 0.05 && ax < 0.05 && az < 0.05) return "y"
  if (az > 0.05 && ax < 0.05 && ay < 0.05) return "z"
  return null
}

function vectorAxisLabel(axisVec: THREE.Vector3): ArrayAxis {
  if (Math.abs(axisVec.x) > 0.5) return "x"
  if (Math.abs(axisVec.y) > 0.5) return "y"
  return "z"
}

export function useViewportArrayPreview({
  toolMode,
  arrayParams,
  selectedIds,
  objects,
  sceneRef,
  cameraRef,
  onArrayParamsChange,
  lengthUnit = "mm",
  snapEnabled = true,
  snapStepMm = 0.5,
  requestViewportRender,
  accent,
}: UseViewportArrayPreviewOptions): {
  arrayDragOverlay: ArrayDragOverlayState
  arrayHandlePills: ArrayHandlePill[]
  arrayPillRefs: React.MutableRefObject<Record<string, HTMLDivElement | null>>
  syncArrayPreview: () => void
} {
  const groupRef = React.useRef<THREE.Group | null>(null)
  const arrayPillRefs = React.useRef<Record<string, HTMLDivElement | null>>({})
  const radialGeomRef = React.useRef<RadialGeomState | null>(null)
  const linearLineRef = React.useRef<LinearLineState | null>(null)
  const gridHandlesRef = React.useRef<GridHandleEntry[]>([])
  const isDraggingRef = React.useRef(false)
  const onChangeRef = React.useRef(onArrayParamsChange)
  onChangeRef.current = onArrayParamsChange
  const lengthUnitRef = React.useRef(lengthUnit)
  lengthUnitRef.current = lengthUnit
  const snapEnabledRef = React.useRef(snapEnabled)
  snapEnabledRef.current = snapEnabled
  const snapStepMmRef = React.useRef(snapStepMm)
  snapStepMmRef.current = snapStepMm
  const arrayParamsRef = React.useRef(arrayParams)
  arrayParamsRef.current = arrayParams
  const arrayModeRef = React.useRef<ArrayParams["mode"]>(arrayParams?.mode ?? "off")
  arrayModeRef.current = arrayParams?.mode ?? "off"
  const selectedIdsRef = React.useRef(selectedIds)
  selectedIdsRef.current = selectedIds
  const objectsRef = React.useRef(objects)
  objectsRef.current = objects
  const accentRef = React.useRef(accent)
  accentRef.current = accent

  const [arrayDragOverlay, setArrayDragOverlay] =
    React.useState<ArrayDragOverlayState>({
      visible: false,
      x: 0,
      y: 0,
      label: "",
    })
  const [arrayHandlePills, setArrayHandlePills] = React.useState<ArrayHandlePill[]>([])

  const active =
    toolMode === "move" &&
    Boolean(arrayParams && arrayParams.mode !== "off") &&
    selectedIds.length > 0

  const activeRef = React.useRef(active)
  activeRef.current = active

  const interactive = active && Boolean(onArrayParamsChange)
  const interactiveRef = React.useRef(interactive)
  interactiveRef.current = interactive

  const syncHandlePills = React.useCallback(() => {
    if (!interactiveRef.current || isDraggingRef.current) {
      setArrayHandlePills((prev) => (prev.length === 0 ? prev : []))
      return
    }
    const st = sceneRef.current
    const dom = st?.renderer?.domElement
    const cam = cameraRef?.current?.getCamera()
    if (!dom || !cam) {
      setArrayHandlePills((prev) => (prev.length === 0 ? prev : []))
      return
    }
    const rect = dom.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return

    const project = (worldPos: THREE.Vector3): { x: number; y: number } | null => {
      const p = worldPos.clone().project(cam)
      if (p.z < -1 || p.z > 1) return null
      const sx = (p.x * 0.5 + 0.5) * rect.width
      const sy = (-p.y * 0.5 + 0.5) * rect.height
      if (sx < 20 || sx > rect.width - 20 || sy < 48 || sy > rect.height - 48) {
        return null
      }
      return { x: sx, y: sy + 18 }
    }

    const next: ArrayHandlePill[] = []
    if (arrayModeRef.current === "radial" && radialGeomRef.current) {
      const g = radialGeomRef.current
      const pt = project(g.pivotMm)
      if (pt) {
        next.push({
          id: "radial",
          kind: "radial",
          count: g.count,
          min: 2,
          max: 64,
          color: accentRef.current || "#22D3EE",
          x: pt.x,
          y: pt.y,
        })
      }
    } else if (arrayModeRef.current === "linear" && linearLineRef.current) {
      const l = linearLineRef.current
      const pt = project(l.endMm)
      if (pt) {
        next.push({
          id: "linear",
          kind: "linear",
          count: l.count,
          min: 2,
          max: 64,
          color: accentRef.current || "#22D3EE",
          x: pt.x,
          y: pt.y,
        })
      }
    } else if (arrayModeRef.current === "grid" && gridHandlesRef.current.length > 0) {
      for (const h of gridHandlesRef.current) {
        const pt = project(h.handleMesh.position)
        if (!pt) continue
        next.push({
          id: `grid-${h.axis}`,
          kind: "grid",
          axis: h.axis,
          count: h.count,
          min: 1,
          max: h.axis === "z" ? 20 : 50,
          color: AXIS_HEX[h.axis],
          x: pt.x,
          y: pt.y,
        })
      }
    }

    // Update live DOM positions directly for zero-lag orbit/pan tracking
    for (const pill of next) {
      const el = arrayPillRefs.current[pill.id]
      if (el) {
        el.style.left = `${pill.x}px`
        el.style.top = `${pill.y}px`
      }
    }

    setArrayHandlePills((prev) => (pillsMetaEqual(prev, next) ? prev : next))
  }, [sceneRef, cameraRef])

  const rebuildPreview = React.useCallback(() => {
    const st = sceneRef.current
    if (!st?.scene) return

    let group = groupRef.current
    if (!group) {
      group = new THREE.Group()
      group.name = "__arrayPreviewOverlay"
      group.renderOrder = 25
      st.scene.add(group)
      groupRef.current = group
    } else if (group.parent !== st.scene) {
      st.scene.add(group)
    }

    disposeGroupResources(group)
    radialGeomRef.current = null
    linearLineRef.current = null
    gridHandlesRef.current = []

    const curParams = arrayParamsRef.current
    const curObjects = st.latestObjects?.length ? st.latestObjects : objectsRef.current
    const curSelectedIds = st.selectedIds?.length ? st.selectedIds : selectedIdsRef.current

    if (!activeRef.current || !curParams || curParams.mode === "off") {
      group.visible = false
      syncHandlePills()
      requestViewportRender()
      return
    }

    const roots = selectionRoots(curObjects, curSelectedIds).filter(
      (r) => !r.isGhostContext
    )
    if (!roots.length) {
      group.visible = false
      syncHandlePills()
      requestViewportRender()
      return
    }

    const sourceMeshes: SourceMeshEntry[] = []
    for (const root of roots) {
      const obj3d = st.objectMap.get(root.id) || st.meshMap.get(root.id)
      if (!obj3d) continue
      const collected = collectSourceMeshes(obj3d, root.color, Boolean(root.isHole))
      sourceMeshes.push(...collected)
    }

    const bounds = computeBoundsFromSourceMeshes(sourceMeshes, roots, curObjects)
    if (!bounds) {
      group.visible = false
      syncHandlePills()
      requestViewportRender()
      return
    }

    const result = computeArrayTransforms({
      boundsCenterWorldMm: bounds.centerMm,
      boundsSizeWorldMm: bounds.sizeMm,
      localSizeMm: bounds.localSizeMm,
      sourceWorldQuaternion: bounds.singleWorldQuat,
      params: curParams,
    })

    if (!result.copies.length) {
      group.visible = false
      syncHandlePills()
      requestViewportRender()
      return
    }

    const materialCache = new Map<string, THREE.MeshStandardMaterial>()
    const getMaterial = (color: string, isHole: boolean) => {
      const key = isHole ? "__hole__" : color.toLowerCase()
      const cached = materialCache.get(key)
      if (cached) return cached
      const mat = new THREE.MeshStandardMaterial({
        color: isHole ? "#F87171" : color,
        transparent: true,
        opacity: isHole ? 0.36 : 0.42,
        depthWrite: false,
        roughness: 0.55,
        metalness: 0.08,
      })
      materialCache.set(key, mat)
      return mat
    }

    for (const copy of result.copies) {
      for (const src of sourceMeshes) {
        const mesh = new THREE.Mesh(src.geometry, getMaterial(src.color, src.isHole))
        mesh.userData = { sharedGeometry: true }
        mesh.matrixAutoUpdate = false
        mesh.matrix.multiplyMatrices(copy.deltaMatrix, src.matrixWorld)
        mesh.matrixWorldNeedsUpdate = true
        mesh.castShadow = false
        mesh.receiveShadow = false
        mesh.renderOrder = 25
        group.add(mesh)
      }
    }

    if (curParams.mode === "linear" && result.linearEndWorldMm) {
      const accentHex = accentRef.current || "#22D3EE"
      const originMm = bounds.centerMm.clone()
      const endMm = result.linearEndWorldMm.clone()
      const deltaVec = endMm.clone().sub(originMm)
      const alignedAxis = detectAlignedAxis(deltaVec)
      const lineHex = alignedAxis ? AXIS_HEX[alignedAxis] : accentHex
      const spanLen = originMm.distanceTo(endMm)
      const sphereR = Math.max(2, Math.min(4.2, spanLen > 0 ? spanLen * 0.04 : 2.8))
      const hitR = Math.max(6, Math.min(14, sphereR * 3.5))
      const zLift = Math.max(16, bounds.sizeMm.z * 0.55 + 8, sphereR * 5.5)
      const zHandlePos = new THREE.Vector3(endMm.x, endMm.y, endMm.z + zLift)

      if (alignedAxis) {
        const axisDir = new THREE.Vector3(
          alignedAxis === "x" ? 1 : 0,
          alignedAxis === "y" ? 1 : 0,
          alignedAxis === "z" ? 1 : 0
        )
        const dirSign = deltaVec[alignedAxis] >= 0 ? 1 : -1
        const extStart = originMm.clone().addScaledVector(axisDir, -28 * dirSign)
        const extEnd = endMm.clone().addScaledVector(axisDir, 28 * dirSign)
        const extGeom = new THREE.BufferGeometry().setFromPoints([extStart, extEnd])
        const extLine = new THREE.Line(
          extGeom,
          new THREE.LineBasicMaterial({
            color: AXIS_HEX[alignedAxis],
            transparent: true,
            opacity: 0.32,
            depthTest: false,
          })
        )
        extLine.renderOrder = 59
        group.add(extLine)
      }

      const lineGeom = new THREE.BufferGeometry().setFromPoints([originMm, endMm])
      const lineObj = new THREE.Line(
        lineGeom,
        new THREE.LineBasicMaterial({
          color: lineHex,
          transparent: true,
          opacity: 1,
          depthWrite: false,
          depthTest: false,
        })
      )
      lineObj.renderOrder = 60
      group.add(lineObj)

      const endMesh = new THREE.Mesh(
        new THREE.SphereGeometry(sphereR, 16, 16),
        new THREE.MeshBasicMaterial({
          color: lineHex,
          transparent: true,
          opacity: 1,
          depthWrite: false,
          depthTest: false,
        })
      )
      endMesh.position.copy(endMm)
      endMesh.renderOrder = 62
      group.add(endMesh)

      const endHaloGeom = buildCircleLoopGeometry(
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, 1),
        sphereR * 1.9,
        32
      )
      const endHaloMesh = new THREE.LineLoop(
        endHaloGeom,
        new THREE.LineBasicMaterial({
          color: lineHex,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          depthTest: false,
        })
      )
      endHaloMesh.position.copy(endMm)
      endHaloMesh.renderOrder = 61
      group.add(endHaloMesh)

      const endHitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(hitR, 10, 10),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
          depthTest: false,
        })
      )
      endHitMesh.position.copy(endMm)
      endHitMesh.renderOrder = 63
      group.add(endHitMesh)

      // Upward cone Z handle (far above XY handle to prevent accidental drags)
      const zStemGeom = new THREE.BufferGeometry().setFromPoints([endMm, zHandlePos])
      const zStemLine = new THREE.Line(
        zStemGeom,
        new THREE.LineBasicMaterial({
          color: AXIS_HEX.z,
          transparent: true,
          opacity: 0.85,
          depthTest: false,
        })
      )
      zStemLine.renderOrder = 60
      group.add(zStemLine)

      const zTipR = Math.max(1.2, sphereR * 0.45)
      const zTipH = zTipR * 2.4
      const zConeGeom = new THREE.ConeGeometry(zTipR, zTipH, 12)
      zConeGeom.rotateX(Math.PI / 2)
      const zMesh = new THREE.Mesh(
        zConeGeom,
        new THREE.MeshBasicMaterial({
          color: AXIS_HEX.z,
          transparent: true,
          opacity: 1,
          depthWrite: false,
          depthTest: false,
        })
      )
      zMesh.position.copy(zHandlePos)
      zMesh.renderOrder = 62
      group.add(zMesh)

      const zHitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(3.0, sphereR * 1.25), 10, 10),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
          depthTest: false,
        })
      )
      zHitMesh.position.copy(zHandlePos)
      zHitMesh.renderOrder = 63
      group.add(zHitMesh)

      linearLineRef.current = {
        originMm,
        endMm,
        count: Math.max(2, Math.min(64, Math.round(curParams.linearCount))),
        spacingMode: curParams.linearSpacingMode,
        endMesh,
        endHaloMesh,
        endHitMesh,
        zMesh,
        zStemLine,
        zHitMesh,
      }
    }

    if (curParams.mode === "grid") {
      const maxDim = Math.max(bounds.sizeMm.x, bounds.sizeMm.y, bounds.sizeMm.z, 10)
      const sphereR = Math.max(2, Math.min(4.2, maxDim * 0.1))
      const hitR = Math.max(6, Math.min(14, sphereR * 3.5))
      const useLocal = curParams.space === "local" && Boolean(bounds.singleWorldQuat)
      const sizeVec =
        useLocal && bounds.localSizeMm ? bounds.localSizeMm : bounds.sizeMm

      const entries: GridHandleEntry[] = []
      const axes: Array<{ ax: ArrayAxis; count: number; baseDir: THREE.Vector3 }> = [
        { ax: "x", count: Math.round(curParams.countX), baseDir: new THREE.Vector3(1, 0, 0) },
        { ax: "y", count: Math.round(curParams.countY), baseDir: new THREE.Vector3(0, 1, 0) },
        { ax: "z", count: Math.round(curParams.countZ), baseDir: new THREE.Vector3(0, 0, 1) },
      ]

      for (const { ax, count, baseDir } of axes) {
        if (count <= 1) continue
        const dir = useLocal && bounds.singleWorldQuat
          ? baseDir.clone().applyQuaternion(bounds.singleWorldQuat).normalize()
          : baseDir
        const sizeOnAxis = sizeVec[ax]
        const offset = curParams.offsetMm[ax]
        const step =
          curParams.spacingMode === "step"
            ? offset
            : curParams.spacingMode === "total"
              ? offset / (count - 1)
              : offset < 0
                ? -(sizeOnAxis + Math.abs(offset))
                : sizeOnAxis + offset
        const endT = (count - 1) * step
        const handlePos = bounds.centerMm.clone().addScaledVector(dir, endT)
        const hex = AXIS_HEX[ax]

        const guideGeom = new THREE.BufferGeometry().setFromPoints([
          bounds.centerMm.clone(),
          handlePos.clone(),
        ])
        const guideLine = new THREE.Line(
          guideGeom,
          new THREE.LineBasicMaterial({
            color: hex,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            depthTest: false,
          })
        )
        guideLine.renderOrder = 60
        group.add(guideLine)

        const handleMesh = new THREE.Mesh(
          new THREE.SphereGeometry(sphereR, 16, 16),
          new THREE.MeshBasicMaterial({
            color: hex,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            depthTest: false,
          })
        )
        handleMesh.position.copy(handlePos)
        handleMesh.renderOrder = 62
        group.add(handleMesh)

        const haloGeom = buildCircleLoopGeometry(
          new THREE.Vector3(0, 0, 0),
          dir,
          sphereR * 1.9,
          32
        )
        const haloMesh = new THREE.LineLoop(
          haloGeom,
          new THREE.LineBasicMaterial({
            color: hex,
            transparent: true,
            opacity: 0.9,
            depthWrite: false,
            depthTest: false,
          })
        )
        haloMesh.position.copy(handlePos)
        haloMesh.renderOrder = 61
        group.add(haloMesh)

        const hitMesh = new THREE.Mesh(
          new THREE.SphereGeometry(hitR, 10, 10),
          new THREE.MeshBasicMaterial({
            transparent: true,
            opacity: 0,
            depthWrite: false,
            depthTest: false,
          })
        )
        hitMesh.position.copy(handlePos)
        hitMesh.renderOrder = 63
        group.add(hitMesh)

        entries.push({
          axis: ax,
          dir,
          originMm: bounds.centerMm.clone(),
          count,
          sizeMm: sizeOnAxis,
          endT,
          spacingMode: curParams.spacingMode,
          handleMesh,
          haloMesh,
          hitMesh,
        })
      }

      gridHandlesRef.current = entries
    }

    if (
      curParams.mode === "radial" &&
      result.pivotWorldMm &&
      result.axisDirWorld
    ) {
      const pivot = result.pivotWorldMm.clone()
      const axisDir = result.axisDirWorld.clone().normalize()
      const radiusMm = result.radiusMm ?? 0
      const accentHex = accentRef.current || "#22D3EE"
      const { u: basisU, v: basisV } = radialPlaneBasis(curParams.radialAxis)

      const sphereRadius = Math.max(1.6, Math.min(4.2, radiusMm > 0 ? radiusMm * 0.07 : 2.5))
      const pivotMesh = new THREE.Mesh(
        new THREE.SphereGeometry(sphereRadius, 16, 16),
        new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 1,
          depthWrite: false,
          depthTest: false,
        })
      )
      pivotMesh.position.copy(pivot)
      pivotMesh.renderOrder = 62
      group.add(pivotMesh)

      const haloGeom = buildCircleLoopGeometry(
        new THREE.Vector3(0, 0, 0),
        axisDir,
        sphereRadius * 1.9,
        32
      )
      const pivotHaloMesh = new THREE.LineLoop(
        haloGeom,
        new THREE.LineBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.9,
          depthWrite: false,
          depthTest: false,
        })
      )
      pivotHaloMesh.position.copy(pivot)
      pivotHaloMesh.renderOrder = 61
      group.add(pivotHaloMesh)

      const hitRadius = Math.max(6, Math.min(16, radiusMm > 0 ? radiusMm * 0.22 : 9))
      const pivotHitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(hitRadius, 10, 10),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
          depthTest: false,
        })
      )
      pivotHitMesh.position.copy(pivot)
      pivotHitMesh.renderOrder = 63
      group.add(pivotHitMesh)

      const maxDim = Math.max(bounds.sizeMm.x, bounds.sizeMm.y, bounds.sizeMm.z)
      const halfAxisLen = Math.max(20, maxDim * 0.75)
      const axisGeom = new THREE.BufferGeometry().setFromPoints([
        pivot.clone().addScaledVector(axisDir, -halfAxisLen),
        pivot.clone().addScaledVector(axisDir, halfAxisLen),
      ])
      const axisLine = new THREE.Line(
        axisGeom,
        new THREE.LineBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.85,
          depthTest: false,
        })
      )
      axisLine.renderOrder = 60
      group.add(axisLine)

      if (radiusMm > 0.5) {
        const spokeAlignedAxis = detectAlignedAxis(pivot.clone().sub(bounds.centerMm))
        const spokeGeom = new THREE.BufferGeometry().setFromPoints([
          bounds.centerMm.clone(),
          pivot.clone(),
        ])
        const spokeLine = new THREE.Line(
          spokeGeom,
          new THREE.LineBasicMaterial({
            color: spokeAlignedAxis ? AXIS_HEX[spokeAlignedAxis] : accentHex,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            depthTest: false,
          })
        )
        spokeLine.renderOrder = 60
        group.add(spokeLine)

        const loopGeom = buildCircleLoopGeometry(pivot, axisDir, radiusMm, 72)
        const loopLine = new THREE.LineLoop(
          loopGeom,
          new THREE.LineBasicMaterial({
            color: accentHex,
            transparent: true,
            opacity: 1,
            depthWrite: false,
            depthTest: false,
          })
        )
        loopLine.renderOrder = 60
        group.add(loopLine)
      }

      radialGeomRef.current = {
        centerMm: bounds.centerMm.clone(),
        pivotMm: pivot,
        axisDir,
        radiusMm,
        basisU,
        basisV,
        pivotMesh,
        pivotHitMesh,
        pivotHaloMesh,
        dirDeg: curParams.radialDirDeg ?? 0,
        count: curParams.radialCount,
      }
    }

    group.visible = true
    syncHandlePills()
    requestViewportRender()
  }, [sceneRef, requestViewportRender, syncHandlePills])

  React.useEffect(() => {
    rebuildPreview()
  }, [active, arrayParams, objects, selectedIds, accent, rebuildPreview])

  React.useEffect(() => {
    if (!interactive) {
      isDraggingRef.current = false
      setArrayDragOverlay((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      setArrayHandlePills((prev) => (prev.length === 0 ? prev : []))
      return
    }
    const st = sceneRef.current
    const dom = st?.renderer?.domElement
    if (!dom) return

    const raycaster = new THREE.Raycaster()
    const ndc = new THREE.Vector2()
    const hitPoint = new THREE.Vector3()
    const dragPlane = new THREE.Plane()

    let hoveredKey: string | null = null
    let rafId: number | null = null
    let flashTimer: number | null = null

    let pendingRadial: {
      radiusMm: number
      dirDeg?: number
      snappedPlate: boolean
      snappedAxis?: string
      x: number
      y: number
    } | null = null

    let pendingLinearLine: {
      kind: "xy" | "z"
      dx?: number
      dy?: number
      dz?: number
      snappedTag?: string
      spacingMode: "total" | "step"
      count: number
      x: number
      y: number
    } | null = null

    let pendingGrid: {
      axis: ArrayAxis
      valueMm: number
      spacingMode: ArraySpacingMode
      x: number
      y: number
    } | null = null

    type DragState =
      | {
          kind: "radial"
          pointerId: number
          mode: "pivot" | "ring"
          wasControlsEnabled: boolean
          centerMm: THREE.Vector3
          pivotMm: THREE.Vector3
          axisDir: THREE.Vector3
          basisU: THREE.Vector3
          basisV: THREE.Vector3
          dirDeg: number
        }
      | {
          kind: "linear-xy"
          pointerId: number
          wasControlsEnabled: boolean
          originMm: THREE.Vector3
          planeZ: number
          count: number
          spacingMode: "total" | "step"
        }
      | {
          kind: "linear-z"
          pointerId: number
          wasControlsEnabled: boolean
          axisOrigin: THREE.Vector3
          originZ: number
          count: number
          spacingMode: "total" | "step"
          grabOffsetT: number
          startClientX: number
          startClientY: number
          activated: boolean
        }
      | {
          kind: "grid"
          pointerId: number
          wasControlsEnabled: boolean
          axis: ArrayAxis
          dir: THREE.Vector3
          originMm: THREE.Vector3
          count: number
          sizeMm: number
          grabOffsetT: number
          spacingMode: ArraySpacingMode
        }

    let dragState: DragState | null = null

    const getCamera = () => cameraRef?.current?.getCamera() ?? null

    const setRayFromEvent = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect()
      if (rect.width <= 0 || rect.height <= 0) return false
      ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
      ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
      const cam = getCamera()
      if (!cam) return false
      raycaster.setFromCamera(ndc, cam)
      return true
    }

    const hitTestRadial = (e: PointerEvent): "pivot" | "ring" | null => {
      const g = radialGeomRef.current
      if (!g) return null
      if (!setRayFromEvent(e)) return null

      const pivotHits = raycaster.intersectObject(g.pivotHitMesh, false)
      if (pivotHits.length > 0) return "pivot"

      if (g.radiusMm > 3) {
        dragPlane.setFromNormalAndCoplanarPoint(g.axisDir, g.centerMm)
        if (raycaster.ray.intersectPlane(dragPlane, hitPoint)) {
          const dist = hitPoint.distanceTo(g.pivotMm)
          const tol = Math.max(2.5, g.radiusMm * 0.08)
          if (Math.abs(dist - g.radiusMm) <= tol) {
            return "ring"
          }
        }
      }
      return null
    }

    const hitTestLinearLine = (e: PointerEvent): "xy" | "z" | null => {
      const l = linearLineRef.current
      if (!l) return null
      if (!setRayFromEvent(e)) return null
      if (raycaster.intersectObject(l.endHitMesh, false).length > 0) return "xy"
      if (
        Math.abs(raycaster.ray.direction.z) <= 0.88 &&
        raycaster.intersectObject(l.zHitMesh, false).length > 0
      ) {
        return "z"
      }
      return null
    }

    const hitTestGrid = (e: PointerEvent): GridHandleEntry | null => {
      const handles = gridHandlesRef.current
      if (!handles.length) return null
      if (!setRayFromEvent(e)) return null
      const hits = raycaster.intersectObjects(
        handles.map((h) => h.hitMesh),
        false
      )
      if (!hits.length) return null
      const hitObj = hits[0].object
      return handles.find((h) => h.hitMesh === hitObj) ?? null
    }

    const flushPending = () => {
      rafId = null
      const unit = lengthUnitRef.current

      if (pendingRadial) {
        const pending = pendingRadial
        pendingRadial = null
        const disp = lengthToDisplay(pending.radiusMm / 10, unit)
        const degText =
          pending.dirDeg !== undefined ? ` · ${Math.round(pending.dirDeg)}°` : ""
        const label = pending.snappedPlate
          ? `R ${fmt(disp)} · (0,0)`
          : pending.snappedAxis
            ? `R ${fmt(disp)} · ${pending.snappedAxis}${degText}`
            : `R ${fmt(disp)}${degText}`

        const rect = dom.getBoundingClientRect()
        setArrayDragOverlay({
          visible: true,
          x: pending.x - rect.left,
          y: pending.y - rect.top,
          label,
          color: accentRef.current || "#22D3EE",
        })

        onChangeRef.current?.((prev) => {
          if (prev.mode !== "radial") return prev
          if (pending.snappedPlate) {
            if (prev.radialPivot === "plateCenter") return prev
            return { ...prev, radialPivot: "plateCenter" }
          }
          return {
            ...prev,
            radialPivot: "radius",
            radialRadiusMm: pending.radiusMm,
            ...(pending.dirDeg !== undefined ? { radialDirDeg: pending.dirDeg } : {}),
          }
        })
      } else if (pendingLinearLine) {
        const pending = pendingLinearLine
        pendingLinearLine = null
        const segs = Math.max(1, pending.count - 1)
        const div = pending.spacingMode === "step" ? segs : 1

        if (pending.kind === "z" && pending.dz !== undefined) {
          const rect = dom.getBoundingClientRect()
          const dispZ = lengthToDisplay(pending.dz / 10, unit)
          const label = pending.snappedTag
            ? `${fmt(dispZ)} · ${pending.snappedTag}`
            : `${fmt(dispZ)}`
          setArrayDragOverlay({
            visible: true,
            x: pending.x - rect.left,
            y: pending.y - rect.top,
            label,
            color: AXIS_HEX.z,
          })
          onChangeRef.current?.((prev) => {
            if (prev.mode !== "linear") return prev
            return {
              ...prev,
              linearOffsetMm: {
                ...prev.linearOffsetMm,
                z: Number((pending.dz! / div).toFixed(2)),
              },
            }
          })
        } else if (
          pending.kind === "xy" &&
          pending.dx !== undefined &&
          pending.dy !== undefined
        ) {
          const dx = pending.dx
          const dy = pending.dy
          const dispX = lengthToDisplay(dx / 10, unit)
          const dispY = lengthToDisplay(dy / 10, unit)
          const alignedX = Math.abs(dy) < 0.05
          const alignedY = !alignedX && Math.abs(dx) < 0.05
          const angleDeg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(dy, dx)))
          const label: React.ReactNode = alignedX
            ? pending.snappedTag
              ? `${fmt(dispX)} · ${pending.snappedTag}`
              : `${fmt(dispX)}`
            : alignedY
              ? pending.snappedTag
                ? `${fmt(dispY)} · ${pending.snappedTag}`
                : `${fmt(dispY)}`
              : React.createElement(
                  React.Fragment,
                  null,
                  React.createElement("span", { style: { color: AXIS_HEX.x } }, "X"),
                  ` ${fmt(dispX)} · `,
                  React.createElement("span", { style: { color: AXIS_HEX.y } }, "Y"),
                  ` ${fmt(dispY)} · ${angleDeg}°`,
                  pending.snappedTag ? ` · ${pending.snappedTag}` : null
                )
          const color = alignedX
            ? AXIS_HEX.x
            : alignedY
              ? AXIS_HEX.y
              : accentRef.current || "#22D3EE"

          const rect = dom.getBoundingClientRect()
          setArrayDragOverlay({
            visible: true,
            x: pending.x - rect.left,
            y: pending.y - rect.top,
            label,
            color,
          })
          onChangeRef.current?.((prev) => {
            if (prev.mode !== "linear") return prev
            return {
              ...prev,
              linearOffsetMm: {
                ...prev.linearOffsetMm,
                x: Number((dx / div).toFixed(2)),
                y: Number((dy / div).toFixed(2)),
              },
            }
          })
        }
      } else if (pendingGrid) {
        const pending = pendingGrid
        pendingGrid = null
        const disp = lengthToDisplay(pending.valueMm / 10, unit)
        const rect = dom.getBoundingClientRect()
        setArrayDragOverlay({
          visible: true,
          x: pending.x - rect.left,
          y: pending.y - rect.top,
          label: `${fmt(disp)}`,
          color: AXIS_HEX[pending.axis],
        })

        onChangeRef.current?.((prev) => {
          if (prev.mode !== "grid") return prev
          return {
            ...prev,
            spacingMode: pending.spacingMode,
            offsetMm: {
              ...prev.offsetMm,
              [pending.axis]: pending.valueMm,
            },
          }
        })
      }
    }

    const releaseDrag = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
      pendingRadial = null
      pendingLinearLine = null
      pendingGrid = null
      isDraggingRef.current = false
      if (dragState) {
        const controls = cameraRef?.current?.controls
        if (controls) controls.enabled = dragState.wasControlsEnabled
        dragState = null
      }
      dom.style.cursor = hoveredKey ? "grab" : ""
      setArrayDragOverlay((prev) => (prev.visible ? { ...prev, visible: false } : prev))
      syncHandlePills()
    }

    const flashCountOverlay = (x: number, y: number, label: string, color?: string) => {
      if (flashTimer !== null) window.clearTimeout(flashTimer)
      const rect = dom.getBoundingClientRect()
      setArrayDragOverlay({
        visible: true,
        x: x - rect.left,
        y: y - rect.top,
        label,
        color,
      })
      if (!dragState) {
        flashTimer = window.setTimeout(() => {
          flashTimer = null
          if (!isDraggingRef.current) {
            setArrayDragOverlay((prev) => (prev.visible ? { ...prev, visible: false } : prev))
          }
        }, 700)
      }
    }

    const onWheel = (e: WheelEvent) => {
      if (dragState === null && hoveredKey === null) return
      e.preventDefault()
      e.stopPropagation()

      const delta = e.deltaY < 0 ? 1 : -1
      const curParams = arrayParamsRef.current
      if (!curParams) return

      if (arrayModeRef.current === "radial") {
        const nextVal = Math.max(2, Math.min(64, curParams.radialCount + delta))
        arrayParamsRef.current = { ...curParams, radialCount: nextVal }
        onChangeRef.current?.((prev) =>
          prev.mode === "radial" ? { ...prev, radialCount: nextVal } : prev
        )
        if (dragState) flashCountOverlay(e.clientX, e.clientY, `${nextVal}`)
        return
      }

      if (arrayModeRef.current === "linear") {
        const nextVal = Math.max(2, Math.min(64, curParams.linearCount + delta))
        arrayParamsRef.current = { ...curParams, linearCount: nextVal }
        onChangeRef.current?.((prev) =>
          prev.mode === "linear" ? { ...prev, linearCount: nextVal } : prev
        )
        if (dragState?.kind === "linear-xy" || dragState?.kind === "linear-z") {
          dragState.count = nextVal
        }
        if (dragState) flashCountOverlay(e.clientX, e.clientY, `${nextVal}`)
        return
      }

      if (arrayModeRef.current === "grid") {
        const axis: ArrayAxis | null =
          dragState?.kind === "grid"
            ? dragState.axis
            : hoveredKey?.startsWith("grid:")
              ? (hoveredKey.slice("grid:".length) as ArrayAxis)
              : null
        if (!axis) return
        const minCount = dragState ? 2 : 1
        const maxCount = axis === "z" ? 20 : 50
        const cur =
          axis === "x"
            ? curParams.countX
            : axis === "y"
              ? curParams.countY
              : curParams.countZ
        const nextVal = Math.max(minCount, Math.min(maxCount, cur + delta))
        if (axis === "x") {
          arrayParamsRef.current = { ...curParams, countX: nextVal }
          onChangeRef.current?.((prev) =>
            prev.mode === "grid" ? { ...prev, countX: nextVal } : prev
          )
        } else if (axis === "y") {
          arrayParamsRef.current = { ...curParams, countY: nextVal }
          onChangeRef.current?.((prev) =>
            prev.mode === "grid" ? { ...prev, countY: nextVal } : prev
          )
        } else {
          arrayParamsRef.current = { ...curParams, countZ: nextVal }
          onChangeRef.current?.((prev) =>
            prev.mode === "grid" ? { ...prev, countZ: nextVal } : prev
          )
        }
        if (dragState?.kind === "grid") {
          dragState.count = nextVal
        }
        if (dragState) flashCountOverlay(e.clientX, e.clientY, `${nextVal}`, AXIS_HEX[axis])
      }
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== "touch" && e.button !== 0) return

      if (arrayModeRef.current === "linear") {
        const hit = hitTestLinearLine(e)
        if (!hit) return
        const l = linearLineRef.current
        if (!l) return

        const controls = cameraRef?.current?.controls
        const wasControlsEnabled = controls ? controls.enabled : true

        if (hit === "z") {
          const zOrigin = new THREE.Vector3(l.endMm.x, l.endMm.y, l.originMm.z)
          const t0 = projectRayOntoAxis(raycaster.ray, zOrigin, new THREE.Vector3(0, 0, 1))
          if (t0 === null) return
          e.stopPropagation()
          e.preventDefault()
          if (controls) controls.enabled = false
          isDraggingRef.current = true
          setArrayHandlePills((prev) => (prev.length === 0 ? prev : []))
          dragState = {
            kind: "linear-z",
            pointerId: e.pointerId,
            wasControlsEnabled,
            axisOrigin: zOrigin,
            originZ: l.originMm.z,
            count: l.count,
            spacingMode: l.spacingMode,
            grabOffsetT: l.endMm.z - l.originMm.z - t0,
            startClientX: e.clientX,
            startClientY: e.clientY,
            activated: false,
          }
          dom.style.cursor = "grabbing"
          return
        }

        e.stopPropagation()
        e.preventDefault()
        if (controls) controls.enabled = false
        isDraggingRef.current = true
        setArrayHandlePills((prev) => (prev.length === 0 ? prev : []))
        dragState = {
          kind: "linear-xy",
          pointerId: e.pointerId,
          wasControlsEnabled,
          originMm: l.originMm.clone(),
          planeZ: l.endMm.z,
          count: l.count,
          spacingMode: l.spacingMode,
        }
        dom.style.cursor = "grabbing"
        return
      }

      if (arrayModeRef.current === "grid") {
        const h = hitTestGrid(e)
        if (!h) return
        const t0 = projectRayOntoAxis(raycaster.ray, h.originMm, h.dir)
        if (t0 === null) return

        e.stopPropagation()
        e.preventDefault()

        const controls = cameraRef?.current?.controls
        const wasControlsEnabled = controls ? controls.enabled : true
        if (controls) controls.enabled = false

        isDraggingRef.current = true
        setArrayHandlePills((prev) => (prev.length === 0 ? prev : []))

        dragState = {
          kind: "grid",
          pointerId: e.pointerId,
          wasControlsEnabled,
          axis: h.axis,
          dir: h.dir.clone(),
          originMm: h.originMm.clone(),
          count: h.count,
          sizeMm: h.sizeMm,
          grabOffsetT: h.endT - t0,
          spacingMode: h.spacingMode,
        }
        dom.style.cursor = "grabbing"
        return
      }

      if (arrayModeRef.current === "radial") {
        const hit = hitTestRadial(e)
        if (!hit) return
        const g = radialGeomRef.current
        if (!g) return

        e.stopPropagation()
        e.preventDefault()

        const controls = cameraRef?.current?.controls
        const wasControlsEnabled = controls ? controls.enabled : true
        if (controls) controls.enabled = false

        isDraggingRef.current = true
        setArrayHandlePills((prev) => (prev.length === 0 ? prev : []))

        dragState = {
          kind: "radial",
          pointerId: e.pointerId,
          mode: hit,
          wasControlsEnabled,
          centerMm: g.centerMm.clone(),
          pivotMm: g.pivotMm.clone(),
          axisDir: g.axisDir.clone(),
          basisU: g.basisU.clone(),
          basisV: g.basisV.clone(),
          dirDeg: g.dirDeg,
        }
        dom.style.cursor = "grabbing"
      }
    }

    const onPointerMove = (e: PointerEvent) => {
      if (dragState) {
        if (e.pointerId !== dragState.pointerId) return
        if (!setRayFromEvent(e)) return

        const snapStep = snapStepMmRef.current
        const posSnap = positionDragSnap(e, snapEnabledRef.current, snapStep / 10)
        const axisSnapActive = !(e.ctrlKey || e.altKey || e.metaKey)

        if (dragState.kind === "linear-xy") {
          if (Math.abs(raycaster.ray.direction.z) < 0.05) return
          dragPlane.setFromNormalAndCoplanarPoint(
            new THREE.Vector3(0, 0, 1),
            new THREE.Vector3(0, 0, dragState.planeZ)
          )
          if (!raycaster.ray.intersectPlane(dragPlane, hitPoint)) return
          let dx = hitPoint.x - dragState.originMm.x
          let dy = hitPoint.y - dragState.originMm.y
          let snappedTag = ""

          if (axisSnapActive && e.shiftKey) {
            const rawLen = Math.hypot(dx, dy)
            const len = posSnap.enabled
              ? snapToStep(rawLen, snapStep)
              : Math.round(rawLen * 10) / 10
            const rawAngle = Math.atan2(dy, dx)
            const snappedAngle = Math.round(rawAngle / (Math.PI / 4)) * (Math.PI / 4)
            dx = len * Math.cos(snappedAngle)
            dy = len * Math.sin(snappedAngle)
            if (Math.abs(dx) < 1e-4) dx = 0
            if (Math.abs(dy) < 1e-4) dy = 0
          } else if (axisSnapActive) {
            const len = Math.hypot(dx, dy)
            const angleTol = THREE.MathUtils.degToRad(AXIS_ALIGN_SNAP_DEG)
            if (
              Math.abs(dy) <= AXIS_ALIGN_SNAP_MM ||
              (len > 0.1 && Math.atan2(Math.abs(dy), Math.abs(dx)) <= angleTol)
            ) {
              dy = 0
              if (Math.abs(dragState.originMm.x + dx) <= PLATE_AXIS_SNAP_MM) {
                dx = Number((-dragState.originMm.x).toFixed(2))
                snappedTag = "X=0"
              } else {
                dx = posSnap.enabled ? snapToStep(dx, snapStep) : Math.round(dx * 10) / 10
              }
            } else if (
              Math.abs(dx) <= AXIS_ALIGN_SNAP_MM ||
              (len > 0.1 && Math.atan2(Math.abs(dx), Math.abs(dy)) <= angleTol)
            ) {
              dx = 0
              if (Math.abs(dragState.originMm.y + dy) <= PLATE_AXIS_SNAP_MM) {
                dy = Number((-dragState.originMm.y).toFixed(2))
                snappedTag = "Y=0"
              } else {
                dy = posSnap.enabled ? snapToStep(dy, snapStep) : Math.round(dy * 10) / 10
              }
            } else {
              const tags: string[] = []
              if (Math.abs(dragState.originMm.x + dx) <= PLATE_AXIS_SNAP_MM) {
                dx = Number((-dragState.originMm.x).toFixed(2))
                tags.push("X=0")
              } else {
                dx = posSnap.enabled ? snapToStep(dx, snapStep) : Math.round(dx * 10) / 10
              }
              if (Math.abs(dragState.originMm.y + dy) <= PLATE_AXIS_SNAP_MM) {
                dy = Number((-dragState.originMm.y).toFixed(2))
                tags.push("Y=0")
              } else {
                dy = posSnap.enabled ? snapToStep(dy, snapStep) : Math.round(dy * 10) / 10
              }
              if (tags.length) snappedTag = tags.join(" ")
            }
          } else {
            dx = Math.round(dx * 10) / 10
            dy = Math.round(dy * 10) / 10
          }

          pendingLinearLine = {
            kind: "xy",
            dx,
            dy,
            snappedTag: snappedTag || undefined,
            spacingMode: dragState.spacingMode,
            count: dragState.count,
            x: e.clientX,
            y: e.clientY,
          }
          if (rafId === null) rafId = window.requestAnimationFrame(flushPending)
          return
        }

        if (dragState.kind === "linear-z") {
          if (!dragState.activated) {
            if (
              Math.hypot(
                e.clientX - dragState.startClientX,
                e.clientY - dragState.startClientY
              ) < 6
            ) {
              return
            }
            dragState.activated = true
          }
          const t = projectRayOntoAxis(
            raycaster.ray,
            dragState.axisOrigin,
            new THREE.Vector3(0, 0, 1)
          )
          if (t === null) return
          const rawDz = t + dragState.grabOffsetT
          let dz: number
          let snappedTag = ""
          if (axisSnapActive && Math.abs(rawDz) <= AXIS_ALIGN_SNAP_MM) {
            dz = 0
          } else if (
            axisSnapActive &&
            Math.abs(dragState.originZ + rawDz) <= PLATE_AXIS_SNAP_MM
          ) {
            dz = Number((-dragState.originZ).toFixed(2))
            snappedTag = "Z=0"
          } else {
            dz = posSnap.enabled
              ? snapToStep(rawDz, snapStep)
              : Math.round(rawDz * 10) / 10
          }
          pendingLinearLine = {
            kind: "z",
            dz,
            snappedTag: snappedTag || undefined,
            spacingMode: dragState.spacingMode,
            count: dragState.count,
            x: e.clientX,
            y: e.clientY,
          }
          if (rafId === null) rafId = window.requestAnimationFrame(flushPending)
          return
        }

        if (dragState.kind === "grid") {
          const t = projectRayOntoAxis(raycaster.ray, dragState.originMm, dragState.dir)
          if (t === null) return
          const newEndT = t + dragState.grabOffsetT

          if (dragState.spacingMode === "total") {
            const snappedSpan = posSnap.enabled
              ? snapToStep(newEndT, snapStep)
              : Math.round(newEndT * 10) / 10
            pendingGrid = {
              axis: dragState.axis,
              valueMm: snappedSpan,
              spacingMode: "total",
              x: e.clientX,
              y: e.clientY,
            }
          } else {
            const step = newEndT / Math.max(1, dragState.count - 1)
            let gapMm = 0
            if (step >= 0) {
              const raw = Math.max(0, step - dragState.sizeMm)
              gapMm = posSnap.enabled
                ? Math.max(0, snapToStep(raw, snapStep))
                : Math.round(raw * 10) / 10
            } else if (step <= -dragState.sizeMm) {
              const raw = Math.abs(step) - dragState.sizeMm
              const snapped = posSnap.enabled
                ? Math.max(snapStep, snapToStep(raw, snapStep))
                : Math.max(0.1, Math.round(raw * 10) / 10)
              gapMm = -snapped
            } else {
              gapMm = 0
            }
            pendingGrid = {
              axis: dragState.axis,
              valueMm: gapMm,
              spacingMode: "gap",
              x: e.clientX,
              y: e.clientY,
            }
          }

          if (rafId === null) rafId = window.requestAnimationFrame(flushPending)
          return
        }

        // Radial drag
        dragPlane.setFromNormalAndCoplanarPoint(dragState.axisDir, dragState.centerMm)
        if (!raycaster.ray.intersectPlane(dragPlane, hitPoint)) return

        if (dragState.mode === "ring") {
          const rawR = hitPoint.distanceTo(dragState.pivotMm)
          const snappedR = posSnap.enabled
            ? snapToStep(rawR, snapStep)
            : Math.round(rawR * 10) / 10
          const clampedR = Math.max(0, Math.min(1000, snappedR))
          pendingRadial = {
            radiusMm: clampedR,
            snappedPlate: false,
            x: e.clientX,
            y: e.clientY,
          }
        } else {
          const offset = hitPoint.clone().sub(dragState.centerMm)
          const rawR = offset.length()

          const plateOnPlane = new THREE.Vector3(
            Math.abs(dragState.axisDir.x) > 0.5 ? dragState.centerMm.x : 0,
            Math.abs(dragState.axisDir.y) > 0.5 ? dragState.centerMm.y : 0,
            Math.abs(dragState.axisDir.z) > 0.5 ? dragState.centerMm.z : 0
          )

          if (axisSnapActive && hitPoint.distanceTo(plateOnPlane) <= PLATE_SNAP_MM) {
            const snapR = Math.round(plateOnPlane.distanceTo(dragState.centerMm) * 10) / 10
            pendingRadial = {
              radiusMm: snapR,
              snappedPlate: true,
              x: e.clientX,
              y: e.clientY,
            }
          } else if (axisSnapActive && rawR <= ZERO_RADIUS_SNAP_MM) {
            pendingRadial = {
              radiusMm: 0,
              dirDeg: dragState.dirDeg,
              snappedPlate: false,
              x: e.clientX,
              y: e.clientY,
            }
          } else if (axisSnapActive) {
            const compU = offset.dot(dragState.basisU)
            const compV = offset.dot(dragState.basisV)
            const angleTol = THREE.MathUtils.degToRad(AXIS_ALIGN_SNAP_DEG)
            const labelU = vectorAxisLabel(dragState.basisU).toUpperCase()
            const labelV = vectorAxisLabel(dragState.basisV).toUpperCase()

            if (
              Math.abs(compV) <= AXIS_ALIGN_SNAP_MM ||
              (rawR > 0.1 && Math.atan2(Math.abs(compV), Math.abs(compU)) <= angleTol)
            ) {
              const dirDeg = compU >= 0 ? 0 : 180
              const centerU = dragState.centerMm.dot(dragState.basisU)
              let rad = Math.abs(compU)
              let snappedAxis = labelU
              if (Math.abs(centerU + compU) <= PLATE_AXIS_SNAP_MM) {
                rad = Math.abs(centerU)
                snappedAxis = `${labelU}=0`
              } else {
                rad = posSnap.enabled ? snapToStep(rad, snapStep) : Math.round(rad * 10) / 10
              }
              pendingRadial = {
                radiusMm: Math.max(0, Math.min(1000, rad)),
                dirDeg,
                snappedPlate: false,
                snappedAxis,
                x: e.clientX,
                y: e.clientY,
              }
            } else if (
              Math.abs(compU) <= AXIS_ALIGN_SNAP_MM ||
              (rawR > 0.1 && Math.atan2(Math.abs(compU), Math.abs(compV)) <= angleTol)
            ) {
              const dirDeg = compV >= 0 ? 90 : -90
              const centerV = dragState.centerMm.dot(dragState.basisV)
              let rad = Math.abs(compV)
              let snappedAxis = labelV
              if (Math.abs(centerV + compV) <= PLATE_AXIS_SNAP_MM) {
                rad = Math.abs(centerV)
                snappedAxis = `${labelV}=0`
              } else {
                rad = posSnap.enabled ? snapToStep(rad, snapStep) : Math.round(rad * 10) / 10
              }
              pendingRadial = {
                radiusMm: Math.max(0, Math.min(1000, rad)),
                dirDeg,
                snappedPlate: false,
                snappedAxis,
                x: e.clientX,
                y: e.clientY,
              }
            } else {
              const hitU = hitPoint.dot(dragState.basisU)
              const hitV = hitPoint.dot(dragState.basisV)
              let adjOffset = offset
              let snappedAxis: string | undefined
              if (Math.abs(hitU) <= PLATE_AXIS_SNAP_MM) {
                const projHit = hitPoint.clone().addScaledVector(dragState.basisU, -hitU)
                adjOffset = projHit.sub(dragState.centerMm)
                snappedAxis = `${labelU}=0`
              } else if (Math.abs(hitV) <= PLATE_AXIS_SNAP_MM) {
                const projHit = hitPoint.clone().addScaledVector(dragState.basisV, -hitV)
                adjOffset = projHit.sub(dragState.centerMm)
                snappedAxis = `${labelV}=0`
              }

              const adjU = adjOffset.dot(dragState.basisU)
              const adjV = adjOffset.dot(dragState.basisV)
              const adjR = adjOffset.length()
              const rawDirDeg = THREE.MathUtils.radToDeg(Math.atan2(adjV, adjU))
              const rotSnap = rotationDragSnap(e)
              const nearest45 = Math.round(rawDirDeg / 45) * 45
              const dirDeg = snappedAxis
                ? Number(rawDirDeg.toFixed(1))
                : Math.abs(rawDirDeg - nearest45) <= 6
                  ? nearest45
                  : rotSnap.enabled && snapEnabledRef.current
                    ? snapToStep(rawDirDeg, rotSnap.stepDeg)
                    : Math.round(rawDirDeg)
              const snappedR = snappedAxis
                ? Math.round(adjR * 10) / 10
                : posSnap.enabled
                  ? snapToStep(adjR, snapStep)
                  : Math.round(adjR * 10) / 10
              pendingRadial = {
                radiusMm: Math.max(0, Math.min(1000, snappedR)),
                dirDeg,
                snappedPlate: false,
                snappedAxis,
                x: e.clientX,
                y: e.clientY,
              }
            }
          } else {
            const compU = offset.dot(dragState.basisU)
            const compV = offset.dot(dragState.basisV)
            const rawDirDeg = THREE.MathUtils.radToDeg(Math.atan2(compV, compU))
            const dirDeg = Math.round(rawDirDeg)
            const clampedR = Math.max(0, Math.min(1000, Math.round(rawR * 10) / 10))
            pendingRadial = {
              radiusMm: clampedR,
              dirDeg,
              snappedPlate: false,
              x: e.clientX,
              y: e.clientY,
            }
          }
        }

        if (rafId === null) {
          rafId = window.requestAnimationFrame(flushPending)
        }
        return
      }

      if (arrayModeRef.current === "linear") {
        const l = linearLineRef.current
        if (!l) return
        const hit = hitTestLinearLine(e)
        const nextKey = hit ? `linear:${hit}` : null
        if (nextKey !== hoveredKey) {
          hoveredKey = nextKey
          dom.style.cursor = nextKey ? "grab" : ""
          l.endMesh.scale.setScalar(nextKey === "linear:xy" ? 1.25 : 1)
          l.endHaloMesh.scale.setScalar(nextKey === "linear:xy" ? 1.18 : 1)
          const zOver = nextKey === "linear:z"
          l.zMesh.scale.setScalar(zOver ? 1.3 : 1)
          const stemMat = l.zStemLine.material as THREE.LineBasicMaterial
          stemMat.opacity = zOver ? 1 : 0.85
          requestViewportRender()
        }
        return
      }

      if (arrayModeRef.current === "grid") {
        const h = hitTestGrid(e)
        const nextKey = h ? `grid:${h.axis}` : null
        if (nextKey !== hoveredKey) {
          hoveredKey = nextKey
          dom.style.cursor = nextKey ? "grab" : ""
          for (const entry of gridHandlesRef.current) {
            const isOver = nextKey === `grid:${entry.axis}`
            entry.handleMesh.scale.setScalar(isOver ? 1.25 : 1)
            entry.haloMesh.scale.setScalar(isOver ? 1.18 : 1)
          }
          requestViewportRender()
        }
        return
      }

      if (arrayModeRef.current === "radial") {
        const g = radialGeomRef.current
        if (!g) return
        const hit = hitTestRadial(e)
        const nextKey = hit ? `radial:${hit}` : null
        if (nextKey !== hoveredKey) {
          hoveredKey = nextKey
          dom.style.cursor = nextKey ? "grab" : ""
          g.pivotMesh.scale.setScalar(nextKey ? 1.25 : 1)
          g.pivotHaloMesh.scale.setScalar(nextKey ? 1.18 : 1)
          requestViewportRender()
        }
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      if (dragState && e.pointerId === dragState.pointerId) {
        flushPending()
        releaseDrag()
      }
    }

    const controls = cameraRef?.current?.controls
    controls?.addEventListener("change", syncHandlePills)
    window.addEventListener("resize", syncHandlePills)
    dom.addEventListener("pointerdown", onPointerDown, true)
    dom.addEventListener("wheel", onWheel, { capture: true, passive: false })
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerUp)
    window.addEventListener("blur", releaseDrag)
    syncHandlePills()

    return () => {
      if (flashTimer !== null) window.clearTimeout(flashTimer)
      releaseDrag()
      dom.style.cursor = ""
      controls?.removeEventListener("change", syncHandlePills)
      window.removeEventListener("resize", syncHandlePills)
      dom.removeEventListener("pointerdown", onPointerDown, true)
      dom.removeEventListener("wheel", onWheel, true)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerUp)
      window.removeEventListener("blur", releaseDrag)
    }
  }, [interactive, sceneRef, cameraRef, requestViewportRender, syncHandlePills])

  React.useEffect(() => {
    return () => {
      const group = groupRef.current
      if (!group) return
      disposeGroupResources(group)
      if (group.parent) {
        group.parent.remove(group)
      }
      groupRef.current = null
      radialGeomRef.current = null
      linearLineRef.current = null
      gridHandlesRef.current = []
    }
  }, [])

  return { arrayDragOverlay, arrayHandlePills, arrayPillRefs, syncArrayPreview: rebuildPreview }
}
