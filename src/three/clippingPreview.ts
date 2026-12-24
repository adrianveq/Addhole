import * as THREE from "three"
import type { ClippingPreviewState } from "../types/editor"
import { buildCavityEdgesGeometry } from "./cavityMaterial"

/** Clip planes: discard fragments with negative distance (Three.js shader).
 *  0% keeps the whole axis. 50% keeps half. 100% clips the axis away.
 *  Z keeps the bottom, so the cut starts at the top and moves down.
 */
const AXIS_CLIP_NORMALS = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, -1),
} as const

const coplanarPoint = new THREE.Vector3()
const negNormal = new THREE.Vector3()

export type ActiveClipPlane = {
  plane: THREE.Plane
  axis: "x" | "y" | "z"
  cut: number
}

/** Positive % trims X/Y from the min side and Z from the top; negative % trims the opposite side. */
function trimsLowSide(axis: "x" | "y" | "z", pct: number): boolean {
  return axis === "z" ? pct < 0 : pct > 0
}

function cutPosition(
  axis: "x" | "y" | "z",
  min: number,
  max: number,
  pct: number
): number {
  const span = max - min
  const amount = (Math.abs(pct) / 100) * span
  return trimsLowSide(axis, pct) ? min + amount : max - amount
}

export function hasActiveClipSection(
  clip?: { x: number; y: number; z: number } | null
): boolean {
  if (!clip) return false
  return Math.abs(clip.x) > 0.01 || Math.abs(clip.y) > 0.01 || Math.abs(clip.z) > 0.01
}

export function activeClipPlanesForBox(
  box: THREE.Box3,
  state: ClippingPreviewState,
  out: ActiveClipPlane[]
): ActiveClipPlane[] {
  out.length = 0
  if (!state.enabled || box.isEmpty()) return out

  const axes = ["x", "y", "z"] as const
  for (const axis of axes) {
    const pct = state[axis]
    if (Math.abs(pct) <= 0.01) continue
    const min = box.min[axis]
    const max = box.max[axis]
    if (Math.abs(max - min) < 1e-6) continue
    const cut = cutPosition(axis, min, max, pct)
    coplanarPoint.set(
      axis === "x" ? cut : 0,
      axis === "y" ? cut : 0,
      axis === "z" ? cut : 0
    )
    const plane = new THREE.Plane()
    negNormal.copy(AXIS_CLIP_NORMALS[axis])
    if (!trimsLowSide(axis, pct)) {
      if (axis === "z") negNormal.set(0, 0, -1)
      else negNormal.negate()
    } else if (axis === "z") {
      negNormal.set(0, 0, 1)
    }
    plane.setFromNormalAndCoplanarPoint(negNormal, coplanarPoint)
    out.push({ plane, axis, cut })
  }
  return out
}

export function clipPlanesForBox(
  box: THREE.Box3,
  state: ClippingPreviewState,
  planes: THREE.Plane[]
): THREE.Plane[] {
  const active: ActiveClipPlane[] = []
  activeClipPlanesForBox(box, state, active)
  planes.length = 0
  for (const entry of active) planes.push(entry.plane)
  return planes
}

const CLIP_SECTION_NAME = "clip_solid_section"

/** Shared visual constants so all cut modes (section, plane, curve, line) match. */
export const CUT_ACCENT_COLOR = 0x38bdf8
export const CUT_ACCENT_HEX = "#38BDF8"
export const CUT_DELETE_HOVER_HEX = "#F87171"
export const CUT_DELETE_EMISSIVE_HEX = "#7F1D1D"
export const CUT_DISCARD_PREVIEW_OPACITY = 0.78

/** Builds the same subtle white edge highlight used by `ViewportCanvas` (`cavity_edges_overlay`). */
export function buildCutPartCavityOverlay(
  geometry: THREE.BufferGeometry,
  parentMat: THREE.MeshStandardMaterial,
  renderOrder: number
): THREE.LineSegments {
  const edgesGeo = buildCavityEdgesGeometry(geometry, 20, false)
  const edgesMat = new THREE.LineBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: parentMat.transparent
      ? Math.min(0.15, parentMat.opacity * 0.25)
      : 0.15,
    depthWrite: false,
  })
  const overlay = new THREE.LineSegments(edgesGeo, edgesMat)
  overlay.name = "cavity_edges_overlay"
  overlay.renderOrder = renderOrder
  overlay.raycast = () => {}
  return overlay
}

type ClipRestore = {
  clippingPlanes: THREE.Plane[] | null
  side: THREE.Side
  materialVisible: boolean
  wireVisible: boolean | null
  wireClipping: THREE.Plane[] | null
}

const clipRestoreByMesh = new WeakMap<THREE.Mesh, ClipRestore>()

function disposeClipSection(mesh: THREE.Mesh) {
  const contour = mesh.getObjectByName("clip_contour_lines")
  if (contour) {
    mesh.remove(contour)
    if (contour instanceof THREE.LineSegments) {
      contour.geometry.dispose()
      ;(contour.material as THREE.Material).dispose()
    }
  }
  const section = mesh.getObjectByName(CLIP_SECTION_NAME)
  if (!section) return
  mesh.remove(section)
  section.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return
    const materials = Array.isArray(child.material) ? child.material : [child.material]
    for (const material of materials) material?.dispose()
    if (child.userData.ownsGeometry) child.geometry.dispose()
  })
}

function makeStencilMaterial(
  side: THREE.Side,
  plane: THREE.Plane,
  transparent: boolean
) {
  const increment = side === THREE.BackSide
  return new THREE.MeshBasicMaterial({
    color: 0x000000,
    side,
    clippingPlanes: [plane],
    transparent,
    colorWrite: false,
    depthWrite: false,
    depthTest: false,
    stencilWrite: true,
    stencilFunc: THREE.AlwaysStencilFunc,
    stencilFail: increment ? THREE.IncrementWrapStencilOp : THREE.DecrementWrapStencilOp,
    stencilZFail: increment ? THREE.IncrementWrapStencilOp : THREE.DecrementWrapStencilOp,
    stencilZPass: increment ? THREE.IncrementWrapStencilOp : THREE.DecrementWrapStencilOp,
  })
}

function attachSolidSection(
  mesh: THREE.Mesh,
  planes: THREE.Plane[],
  color: THREE.Color,
  solidMode: boolean,
  solidColor?: THREE.Color
) {
  if (!planes.length) {
    disposeClipSection(mesh)
    return
  }

  mesh.updateMatrixWorld(true)
  const inverseWorld = mesh.matrixWorld.clone().invert()
  const geometry = mesh.geometry

  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const bounds = geometry.boundingBox
  const size = new THREE.Vector3()
  bounds?.getSize(size)
  const capSize = Math.max(size.x, size.y, size.z, 1) * 1.5
  const localCenter = bounds ? bounds.getCenter(new THREE.Vector3()) : new THREE.Vector3()
  const localPoint = new THREE.Vector3()
  const localNormal = new THREE.Vector3()
  const zAxis = new THREE.Vector3(0, 0, 1)

  const existing = mesh.getObjectByName(CLIP_SECTION_NAME)
  const existingMeshMat = mesh.material instanceof THREE.MeshStandardMaterial ? mesh.material : null
  const capTransparent = solidMode ? Boolean(existingMeshMat?.transparent) : false
  if (
    existing &&
    existing.userData.planeCount === planes.length &&
    existing.userData.solidMode === solidMode &&
    existing.userData.capTransparent === capTransparent &&
    existing.userData.geometryUuid === geometry.uuid &&
    existing.children.length === planes.length * 3
  ) {
    planes.forEach((plane, index) => {
      const base = index * 3
      const back = existing.children[base] as THREE.Mesh
      const front = existing.children[base + 1] as THREE.Mesh
      const cap = existing.children[base + 2] as THREE.Mesh
      const backMat = back.material as THREE.MeshBasicMaterial
      const frontMat = front.material as THREE.MeshBasicMaterial
      const capMat = cap.material as THREE.Material & {
        color?: THREE.Color
        clippingPlanes: THREE.Plane[] | null
      }
      if (backMat.clippingPlanes?.[0]) backMat.clippingPlanes[0].copy(plane)
      if (frontMat.clippingPlanes?.[0]) frontMat.clippingPlanes[0].copy(plane)
      if (capMat.clippingPlanes) {
        let otherIdx = 0
        for (let j = 0; j < planes.length; j++) {
          if (j === index) continue
          if (capMat.clippingPlanes[otherIdx]) {
            capMat.clippingPlanes[otherIdx].copy(planes[j])
          }
          otherIdx++
        }
      }
      if (solidMode && capMat.color) {
        capMat.color.copy(
          solidColor
            ? solidColor
            : existingMeshMat
              ? existingMeshMat.color
              : color
        )
      }
      const worldCenter = mesh.localToWorld(localCenter.clone())
      const distance = plane.distanceToPoint(worldCenter)
      worldCenter.addScaledVector(plane.normal, -distance)
      localPoint.copy(mesh.worldToLocal(worldCenter))
      localNormal.copy(plane.normal).transformDirection(inverseWorld).normalize()
      if (localNormal.lengthSq() >= 1e-8) {
        cap.position.copy(localPoint)
        cap.quaternion.setFromUnitVectors(zAxis, localNormal)
        cap.scale.set(capSize, capSize, 1)
        cap.visible = true
      } else {
        cap.visible = false
      }
    })
    return
  }

  disposeClipSection(mesh)
  const section = new THREE.Group()
  section.name = CLIP_SECTION_NAME
  section.userData.planeCount = planes.length
  section.userData.solidMode = solidMode
  section.userData.capTransparent = capTransparent
  section.userData.geometryUuid = geometry.uuid

  planes.forEach((plane, index) => {
    const meshMat = mesh.material instanceof THREE.MeshStandardMaterial ? mesh.material : null
    // Keep stencil passes and the section cap in the same render queue (opaque for preview caps)
    // so back -> front -> cap always executes in order, even when the discarded half is translucent.
    const capTransparent = solidMode ? Boolean(meshMat?.transparent) : false
    const back = new THREE.Mesh(geometry, makeStencilMaterial(THREE.BackSide, plane, capTransparent))
    const front = new THREE.Mesh(geometry, makeStencilMaterial(THREE.FrontSide, plane, capTransparent))
    back.frustumCulled = false
    front.frustumCulled = false
    back.raycast = () => {}
    front.raycast = () => {}
    const stencilOrder = 20 + index * 3
    back.renderOrder = stencilOrder
    front.renderOrder = stencilOrder + 1
    back.onBeforeRender = (renderer) => {
      renderer.clearStencil()
    }
    section.add(back, front)

    const worldCenter = mesh.localToWorld(localCenter.clone())
    const distance = plane.distanceToPoint(worldCenter)
    worldCenter.addScaledVector(plane.normal, -distance)
    localPoint.copy(mesh.worldToLocal(worldCenter))
    localNormal.copy(plane.normal).transformDirection(inverseWorld).normalize()
    if (localNormal.lengthSq() < 1e-8) return

    const capMaterial = solidMode
      ? new THREE.MeshStandardMaterial({
          color: solidColor
            ? solidColor.clone()
            : meshMat
              ? meshMat.color.clone()
              : color,
          roughness: meshMat ? meshMat.roughness : 0.55,
          metalness: meshMat ? meshMat.metalness : 0.05,
          envMapIntensity: meshMat ? meshMat.envMapIntensity : 1,
          emissive: meshMat ? meshMat.emissive.clone() : new THREE.Color(0x000000),
          emissiveIntensity: meshMat ? meshMat.emissiveIntensity : 0,
          side: THREE.DoubleSide,
          transparent: meshMat ? meshMat.transparent : false,
          opacity: meshMat ? meshMat.opacity : 1,
          depthTest: true,
          depthWrite: true,
          clippingPlanes: planes.filter((other) => other !== plane),
          clipIntersection: false,
          stencilWrite: true,
          stencilRef: 0,
          stencilFunc: THREE.NotEqualStencilFunc,
          stencilFail: THREE.ReplaceStencilOp,
          stencilZFail: THREE.ReplaceStencilOp,
          stencilZPass: THREE.ReplaceStencilOp,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        })
      : new THREE.MeshLambertMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.45,
          side: THREE.DoubleSide,
          flatShading: true,
          transparent: false,
          opacity: 1,
          depthTest: true,
          depthWrite: true,
          clippingPlanes: planes.filter((other) => other !== plane),
          clipIntersection: false,
          stencilWrite: true,
          stencilRef: 0,
          stencilFunc: THREE.NotEqualStencilFunc,
          stencilFail: THREE.ReplaceStencilOp,
          stencilZFail: THREE.ReplaceStencilOp,
          stencilZPass: THREE.ReplaceStencilOp,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        })
    const cap = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      capMaterial
    )
    cap.userData.ownsGeometry = true
    cap.raycast = () => {}
    cap.position.copy(localPoint)
    cap.quaternion.setFromUnitVectors(zAxis, localNormal)
    cap.scale.set(capSize, capSize, 1)
    cap.renderOrder = stencilOrder + 2
    cap.onAfterRender = (renderer) => {
      renderer.clearStencil()
    }
    section.add(cap)
  })

  mesh.add(section)
}

export function applyLiveClipPreview(
  mesh: THREE.Mesh,
  planes: THREE.Plane[] | null,
  solidMode = false,
  solidColor?: THREE.Color
) {
  const overlay = mesh.getObjectByName("hollow_cavity_overlay")
  if (overlay instanceof THREE.Mesh) {
    const overlayMat = overlay.material as THREE.Material
    const prevOverlayCount = overlayMat.clippingPlanes?.length ?? 0
    if (planes?.length) {
      if (
        overlayMat.clippingPlanes &&
        overlayMat.clippingPlanes.length === planes.length
      ) {
        for (let i = 0; i < planes.length; i++) {
          overlayMat.clippingPlanes[i].copy(planes[i])
        }
      } else {
        overlayMat.clippingPlanes = planes.map((plane) => plane.clone())
      }
    } else {
      overlayMat.clippingPlanes = null
    }
    if ((planes?.length ?? 0) !== prevOverlayCount) {
      overlayMat.needsUpdate = true
    }
  }
  const active = Boolean(planes?.length)
  let restore = clipRestoreByMesh.get(mesh)
  const mat = mesh.material as THREE.MeshStandardMaterial
  const wire = mesh.getObjectByName("wireframe_overlay")

  if (!active) {
    disposeClipSection(mesh)
    if (restore) {
      mat.clippingPlanes = restore.clippingPlanes
      mat.side = restore.side
      mat.visible = true
      mat.clipIntersection = false
      mat.needsUpdate = true
      if (wire) {
        wire.visible = restore.wireVisible ?? true
        if (wire instanceof THREE.LineSegments) {
          const wireMat = wire.material as THREE.Material
          wireMat.clippingPlanes = restore.wireClipping
          wireMat.needsUpdate = true
        }
      }
      clipRestoreByMesh.delete(mesh)
    }
    return
  }

  if (!restore) {
    restore = {
      clippingPlanes: mat.clippingPlanes,
      side: mat.side,
      materialVisible: true,
      wireVisible: wire ? wire.visible : null,
      wireClipping:
        wire instanceof THREE.LineSegments
          ? (wire.material as THREE.Material).clippingPlanes
          : null,
    }
    clipRestoreByMesh.set(mesh, restore)
  }

  const ownedPlanes = planes!.map((plane) => plane.clone())
  const prevClipCount = mat.clippingPlanes?.length ?? 0
  const prevSide = mat.side
  mat.visible = true
  if (mat.clippingPlanes && mat.clippingPlanes.length === ownedPlanes.length) {
    for (let i = 0; i < ownedPlanes.length; i++) {
      mat.clippingPlanes[i].copy(ownedPlanes[i])
    }
  } else {
    mat.clippingPlanes = ownedPlanes
  }
  mat.side = THREE.DoubleSide
  mat.clipIntersection = false
  if (prevClipCount !== ownedPlanes.length || prevSide !== THREE.DoubleSide) {
    mat.needsUpdate = true
  }
  if (wire instanceof THREE.LineSegments) {
    wire.visible = restore.wireVisible ?? true
    const wireMat = wire.material as THREE.Material
    const prevWireCount = wireMat.clippingPlanes?.length ?? 0
    if (
      wireMat.clippingPlanes &&
      wireMat.clippingPlanes.length === ownedPlanes.length
    ) {
      for (let i = 0; i < ownedPlanes.length; i++) {
        wireMat.clippingPlanes[i].copy(ownedPlanes[i])
      }
    } else {
      wireMat.clippingPlanes = ownedPlanes
    }
    if (prevWireCount !== ownedPlanes.length) {
      wireMat.needsUpdate = true
    }
  }

  attachSolidSection(
    mesh,
    ownedPlanes,
    new THREE.Color(CUT_ACCENT_HEX),
    solidMode,
    solidColor
  )
}

function updateClipContourLines(mesh: THREE.Mesh, worldPlanes: THREE.Plane[]) {
  const existing = mesh.getObjectByName("clip_contour_lines")
  if (existing) {
    mesh.remove(existing)
    if (existing instanceof THREE.LineSegments) {
      existing.geometry.dispose()
      ;(existing.material as THREE.Material).dispose()
    }
  }
  const pos = mesh.geometry?.getAttribute("position")
  if (!pos || pos.count < 3) return

  mesh.updateMatrixWorld(true)
  const invWorld = new THREE.Matrix4().copy(mesh.matrixWorld).invert()
  const idx = mesh.geometry.getIndex()
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3)
  const pts: number[] = []

  const vA = new THREE.Vector3()
  const vB = new THREE.Vector3()
  const vC = new THREE.Vector3()
  const hit = new THREE.Vector3()

  for (const wp of worldPlanes) {
    const lp = wp.clone().applyMatrix4(invWorld)
    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
      vA.fromBufferAttribute(pos, i0)
      vB.fromBufferAttribute(pos, i1)
      vC.fromBufferAttribute(pos, i2)

      const dA = lp.distanceToPoint(vA)
      const dB = lp.distanceToPoint(vB)
      const dC = lp.distanceToPoint(vC)

      const sA = dA >= 0
      const sB = dB >= 0
      const sC = dC >= 0
      if (sA === sB && sB === sC) continue

      let count = 0
      const addEdge = (p1: THREE.Vector3, d1: number, p2: THREE.Vector3, d2: number) => {
        if ((d1 >= 0) === (d2 >= 0)) return
        const denom = d1 - d2
        const alpha = Math.abs(denom) < 1e-8 ? 0.5 : d1 / denom
        hit.copy(p1).lerp(p2, alpha)
        pts.push(hit.x, hit.y, hit.z)
        count++
      }
      addEdge(vA, dA, vB, dB)
      addEdge(vB, dB, vC, dC)
      addEdge(vC, dC, vA, dA)
      if (count === 3) {
        pts.pop()
        pts.pop()
        pts.pop()
      }
    }
  }

  if (pts.length < 6) return
  const lineGeo = new THREE.BufferGeometry()
  lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3))
  const lineMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.9,
  })
  const lines = new THREE.LineSegments(lineGeo, lineMat)
  lines.name = "clip_contour_lines"
  lines.renderOrder = 10
  lines.raycast = () => {}
  mesh.add(lines)
}

export function clearClippingOnMeshes(meshMap: Map<string, THREE.Mesh>) {
  for (const mesh of meshMap.values()) {
    applyLiveClipPreview(mesh, null)
  }
}