import * as THREE from "three"
import type { CutConnectorPreview } from "../../three/cutConnectors"
import {
  buildCutPartCavityOverlay,
  CUT_ACCENT_HEX,
  CUT_DELETE_EMISSIVE_HEX,
  CUT_DELETE_HOVER_HEX,
  CUT_DISCARD_PREVIEW_OPACITY,
} from "../../three/clippingPreview"

/**
 * Renders exact/fast split preview parts into `group`, matching the shared
 * color convention (kept = sky blue, discarded = semi-transparent original /
 * red on Delete Cut hover). Parts share geometry buffers with the cache so
 * they are flagged `userData.sharedGeometry = true`.
 */
export function addSplitPreviewPartsToGroup(
  group: THREE.Group,
  parts: THREE.BufferGeometry[],
  discardMask: boolean[],
  sourceMat: THREE.MeshStandardMaterial,
  matWorld: THREE.Matrix4,
  isDeleteHover: boolean
): void {
  for (let i = 0; i < parts.length; i++) {
    const isDiscardSide = Boolean(discardMask[i])
    const partMat = sourceMat.clone()
    partMat.clippingPlanes = null
    // FrontSide culls the discarded half's back-facing inner cap so it never
    // z-fights with the kept half's cut surface across Line/Curve Cut previews.
    partMat.side = THREE.FrontSide
    partMat.vertexColors = false
    if (isDiscardSide) {
      if (isDeleteHover) {
        partMat.color.set(CUT_DELETE_HOVER_HEX)
        partMat.transparent = true
        partMat.opacity = 0.44
        partMat.depthWrite = false
        partMat.emissive.set(CUT_DELETE_EMISSIVE_HEX)
        partMat.emissiveIntensity = 0.12
      } else {
        partMat.transparent = true
        partMat.opacity = Math.min(sourceMat.opacity, CUT_DISCARD_PREVIEW_OPACITY)
        partMat.depthWrite = false
      }
    } else {
      partMat.color.set(CUT_ACCENT_HEX)
      partMat.transparent = sourceMat.opacity < 1
      partMat.opacity = sourceMat.opacity
      partMat.depthWrite = sourceMat.opacity >= 1
      partMat.emissive.set("#000000")
      partMat.emissiveIntensity = 0
    }
    partMat.needsUpdate = true

    const partMesh = new THREE.Mesh(parts[i], partMat)
    partMesh.userData = { sharedGeometry: true }
    partMesh.matrixAutoUpdate = false
    partMesh.matrix.copy(matWorld)
    partMesh.updateMatrixWorld(true)
    partMesh.renderOrder = isDiscardSide ? 1 : 0
    partMesh.raycast = () => {}
    group.add(partMesh)

    const partGeom = parts[i]
    const partTriCount = partGeom.index
      ? Math.floor(partGeom.index.count / 3)
      : Math.floor((partGeom.getAttribute("position")?.count ?? 0) / 3)
    if (!isDiscardSide && partTriCount <= 50_000) {
      const cavityOverlay = buildCutPartCavityOverlay(
        partGeom,
        partMat,
        partMesh.renderOrder + 1
      )
      cavityOverlay.matrixAutoUpdate = false
      cavityOverlay.matrix.copy(matWorld)
      cavityOverlay.updateMatrixWorld(true)
      group.add(cavityOverlay)
    }
  }
}

/**
 * Filters out edge segments lying on the cut plane (z = 0 in frame space) so
 * the connector preview has no cluttered bottom border.
 */
function buildEdgesWithoutBaseSeam(
  localGeom: THREE.BufferGeometry,
  originLocal: THREE.Vector3,
  normalLocal: THREE.Vector3,
  matWorld: THREE.Matrix4,
  thresholdDeg: number
): THREE.BufferGeometry {
  const edges = new THREE.EdgesGeometry(localGeom, thresholdDeg)
  const pos = edges.getAttribute("position")
  const kept: number[] = []
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  for (let i = 0; i < pos.count; i += 2) {
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, i + 1)
    const da = Math.abs(a.clone().sub(originLocal).dot(normalLocal))
    const db = Math.abs(b.clone().sub(originLocal).dot(normalLocal))
    if (da < 0.08 && db < 0.08) continue
    a.applyMatrix4(matWorld)
    b.applyMatrix4(matWorld)
    kept.push(a.x, a.y, a.z, b.x, b.y, b.z)
  }
  edges.dispose()
  const out = new THREE.BufferGeometry()
  out.setAttribute("position", new THREE.Float32BufferAttribute(kept, 3))
  return out
}

/**
 * Renders a zero-latency blue connector preview (without bottom seam edges) plus
 * red wireframe clearance outline(s) when tolerance preview is active.
 */
export function addConnectorPreviewToGroup(
  group: THREE.Group,
  preview: CutConnectorPreview,
  matWorld: THREE.Matrix4
): void {
  const originLocal = preview.frame.origin
  const normalLocal = preview.frame.normal
  // One-sided key with default pegDir (+1) protrudes into the semi-transparent
  // gray half, so depthTest clips its embedded base cleanly along the curved blue
  // seam. Two-sided connectors (magnet pockets, dowel) and flipped keys (-1)
  // extend into the opaque blue half, so disable depthTest to keep them visible.
  const useDepthTest = !preview.twoSided && preview.pegDir === 1

  const solidMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: useDepthTest ? 0.42 : 0.34,
    depthTest: useDepthTest,
    depthWrite: false,
  })
  const edgesMat = new THREE.LineBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.95,
    depthTest: useDepthTest,
  })

  for (const geom of preview.previewGeometries) {
    // Filter bottom seam edges in local space before applying matWorld
    const edgesGeo = buildEdgesWithoutBaseSeam(
      geom,
      originLocal,
      normalLocal,
      matWorld,
      25
    )
    geom.applyMatrix4(matWorld)

    const solidMesh = new THREE.Mesh(geom, solidMat)
    solidMesh.renderOrder = 55
    solidMesh.raycast = () => {}
    group.add(solidMesh)

    const edgesLines = new THREE.LineSegments(edgesGeo, edgesMat)
    edgesLines.renderOrder = 62
    edgesLines.raycast = () => {}
    group.add(edgesLines)
  }

  for (const geom of preview.toleranceGeometries) {
    const tEdgesGeo = buildEdgesWithoutBaseSeam(
      geom,
      originLocal,
      normalLocal,
      matWorld,
      28
    )
    const tMat = new THREE.LineBasicMaterial({
      color: 0xf87171,
      transparent: true,
      opacity: 0.6,
      depthTest: false,
    })
    const tLines = new THREE.LineSegments(tEdgesGeo, tMat)
    tLines.renderOrder = 61
    tLines.raycast = () => {}
    group.add(tLines)
    geom.dispose()
  }
}
