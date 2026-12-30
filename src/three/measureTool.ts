import * as THREE from "three"
import { snapCm } from "../utils/transformSnap"

export const MEASURE_COLOR_HEX = 0xa855f7
export const MEASURE_COLOR_CSS = "#A855F7"

export function formatMeasurePrefix(
  kind?: "distance" | "edge" | "circle" | "arc"
): string {
  if (kind === "circle") return "Ø "
  if (kind === "arc") return "R "
  return ""
}

/**
 * Finds the outermost assembly containing `objId` strictly inside `folderId`.
 * When `folderId` is null (root view), returns the top-level assembly.
 * When editing inside a group (`folderId !== null`), stops at `folderId` so
 * direct children of the open group are treated as individual objects rather
 * than collapsing to the enclosing group.
 */
export function findScopedRootAssembly(
  objId: string,
  folderId: string | null,
  byId: Map<string, { id: string; parentId?: string | null; isAssembly?: boolean }>
): string | null {
  let cur = byId.get(objId)
  if (!cur) return null
  if (folderId && cur.id === folderId) return cur.isAssembly ? cur.id : null
  let topAsm: string | null = cur.isAssembly ? cur.id : null
  while (cur.parentId && cur.parentId !== folderId) {
    const p = byId.get(cur.parentId)
    if (!p) break
    if (p.isAssembly) topAsm = p.id
    cur = p
  }
  return topAsm
}

export type MeasureSnapKind = "vertex" | "midpoint" | "edge" | "surface" | "grid" | "center"

export interface MeasurePoint {
  point: THREE.Vector3
  objectId: string | null
  snapKind: MeasureSnapKind
  edgePoints?: [THREE.Vector3, THREE.Vector3]
  normal?: THREE.Vector3
}

const _vA = new THREE.Vector3()
const _vB = new THREE.Vector3()
const _vC = new THREE.Vector3()
const _mid = new THREE.Vector3()
const _edgePt = new THREE.Vector3()
const _line3 = new THREE.Line3()

function worldSnapThreshold(
  hitPoint: THREE.Vector3,
  camera: THREE.Camera,
  viewportHeightPx: number,
  snapPx = 12
): number {
  const dist = camera.position.distanceTo(hitPoint)
  const h = Math.max(200, viewportHeightPx)
  if ((camera as THREE.PerspectiveCamera).isPerspectiveCamera) {
    const fovRad = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov)
    const worldHeight = 2 * Math.tan(fovRad / 2) * dist
    return (worldHeight / h) * snapPx
  }
  const ortho = camera as THREE.OrthographicCamera
  const worldHeight = Math.abs(ortho.top - ortho.bottom) / Math.max(0.01, ortho.zoom)
  return (worldHeight / h) * snapPx
}

/**
 * Snaps a raycast mesh intersection to the nearest vertex, edge midpoint, or edge
 * of the hit triangle in O(1) time.
 */
export function snapMeasureHit(
  hit: THREE.Intersection,
  camera: THREE.Camera,
  viewportHeightPx: number,
  snapPx = 12
): MeasurePoint {
  let objectId: string | null = null
  let cur: THREE.Object3D | null = hit.object
  while (cur) {
    const id = cur.userData?.objId ?? cur.userData?.objectId
    if (typeof id === "string" && id.length > 0) {
      objectId = id
      break
    }
    cur = cur.parent
  }
  const mesh = hit.object as THREE.Mesh
  const posAttr = mesh?.geometry?.getAttribute?.("position")
  const face = hit.face

  if (!posAttr || !face) {
    return { point: hit.point.clone(), objectId, snapKind: "surface" }
  }

  const worldNormal = face.normal
    .clone()
    .transformDirection(mesh.matrixWorld)
    .normalize()

  _vA.fromBufferAttribute(posAttr, face.a).applyMatrix4(mesh.matrixWorld)
  _vB.fromBufferAttribute(posAttr, face.b).applyMatrix4(mesh.matrixWorld)
  _vC.fromBufferAttribute(posAttr, face.c).applyMatrix4(mesh.matrixWorld)

  const threshold = worldSnapThreshold(hit.point, camera, viewportHeightPx, snapPx)

  // 1. Vertex snap
  let bestVertDist = threshold
  let bestVert: THREE.Vector3 | null = null
  for (const v of [_vA, _vB, _vC]) {
    const d = v.distanceTo(hit.point)
    if (d < bestVertDist) {
      bestVertDist = d
      bestVert = v
    }
  }
  if (bestVert) {
    return { point: bestVert.clone(), objectId, snapKind: "vertex", normal: worldNormal }
  }

  // 2. Edge midpoint snap
  const edges: [THREE.Vector3, THREE.Vector3][] = [
    [_vA, _vB],
    [_vB, _vC],
    [_vC, _vA],
  ]
  let bestMidDist = threshold * 0.85
  let bestMid: THREE.Vector3 | null = null
  let bestMidEdge: [THREE.Vector3, THREE.Vector3] | undefined
  for (const [p1, p2] of edges) {
    _mid.addVectors(p1, p2).multiplyScalar(0.5)
    const d = _mid.distanceTo(hit.point)
    if (d < bestMidDist) {
      bestMidDist = d
      bestMid = _mid.clone()
      bestMidEdge = [p1.clone(), p2.clone()]
    }
  }
  if (bestMid) {
    return { point: bestMid, objectId, snapKind: "midpoint", edgePoints: bestMidEdge, normal: worldNormal }
  }

  // 3. Edge snap
  let bestEdgeDist = threshold * 0.65
  let bestEdge: THREE.Vector3 | null = null
  let bestEdgeSeg: [THREE.Vector3, THREE.Vector3] | undefined
  for (const [p1, p2] of edges) {
    _line3.set(p1, p2)
    _line3.closestPointToPoint(hit.point, true, _edgePt)
    const d = _edgePt.distanceTo(hit.point)
    if (d < bestEdgeDist) {
      bestEdgeDist = d
      bestEdge = _edgePt.clone()
      bestEdgeSeg = [p1.clone(), p2.clone()]
    }
  }
  if (bestEdge) {
    return { point: bestEdge, objectId, snapKind: "edge", edgePoints: bestEdgeSeg, normal: worldNormal }
  }

  return { point: hit.point.clone(), objectId, snapKind: "surface", normal: worldNormal }
}

const _keyBox = new THREE.Box3()
const _keyCenter = new THREE.Vector3()
const _keyProj = new THREE.Vector3()
const _meshBox = new THREE.Box3()
const _vtx = new THREE.Vector3()

/**
 * Computes the exact world-space bounding box of an object using only its
 * Mesh geometries (ignoring helper/outline children like bed_contact).
 */
export function computeMeasureMeshBox(obj: THREE.Object3D, out: THREE.Box3): THREE.Box3 {
  out.makeEmpty()
  const addMesh = (mesh: THREE.Mesh) => {
    const geom = mesh.geometry
    if (!geom) return
    mesh.updateMatrixWorld(true)
    const e = mesh.matrixWorld.elements
    // If the mesh has any X/Y tilt (non-zero elements in Z-row/col beyond pure Z-rotation),
    // transforming the local AABB inflates the bounds; scan vertices for exact world bounds.
    const hasTilt = Math.abs(e[2]) > 1e-5 || Math.abs(e[6]) > 1e-5 || Math.abs(e[8]) > 1e-5 || Math.abs(e[9]) > 1e-5
    if (hasTilt) {
      const pos = geom.getAttribute("position")
      if (pos) {
        for (let i = 0; i < pos.count; i++) {
          _vtx.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
          out.expandByPoint(_vtx)
        }
        return
      }
    }
    if (!geom.boundingBox) geom.computeBoundingBox()
    if (geom.boundingBox) {
      _meshBox.copy(geom.boundingBox).applyMatrix4(mesh.matrixWorld)
      out.union(_meshBox)
    }
  }

  if ((obj as THREE.Mesh).isMesh) {
    addMesh(obj as THREE.Mesh)
  } else {
    obj.traverse((child) => {
      if (
        (child as THREE.Mesh).isMesh &&
        child.visible &&
        child.name !== "bed_contact" &&
        child.name !== "sel_brackets" &&
        child.name !== "wireframe_overlay"
      ) {
        addMesh(child as THREE.Mesh)
      }
    })
  }
  return out
}

/**
 * Snaps to virtual object-level key points in screen space:
 * - Object bounding-box center (works even for hollow objects like a torus)
 * - 6 bounding-box face centers (top, bottom, left, right, front, back)
 */
export function snapMeasureObjectKeyPoints(
  meshes: THREE.Object3D[],
  ndc: THREE.Vector2,
  camera: THREE.Camera,
  viewportWidthPx: number,
  viewportHeightPx: number,
  thresholdPx = 14
): MeasurePoint | null {
  let bestDistPx = thresholdPx
  let bestPoint: THREE.Vector3 | null = null
  let bestObjectId: string | null = null

  for (const obj of meshes) {
    if (!obj.visible) continue
    computeMeasureMeshBox(obj, _keyBox)
    if (_keyBox.isEmpty()) continue
    _keyBox.getCenter(_keyCenter)

    const idRaw = obj.userData?.objId ?? obj.userData?.objectId
    const objectId = typeof idRaw === "string" && idRaw.length > 0 ? idRaw : null

    const candidates: THREE.Vector3[] = [
      _keyCenter.clone(),
      new THREE.Vector3(_keyCenter.x, _keyCenter.y, _keyBox.max.z),
      new THREE.Vector3(_keyCenter.x, _keyCenter.y, _keyBox.min.z),
      new THREE.Vector3(_keyBox.min.x, _keyCenter.y, _keyCenter.z),
      new THREE.Vector3(_keyBox.max.x, _keyCenter.y, _keyCenter.z),
      new THREE.Vector3(_keyCenter.x, _keyBox.min.y, _keyCenter.z),
      new THREE.Vector3(_keyCenter.x, _keyBox.max.y, _keyCenter.z),
    ]

    for (const pt of candidates) {
      _keyProj.copy(pt).project(camera)
      if (_keyProj.z < -1 || _keyProj.z > 1) continue
      const dx = (_keyProj.x - ndc.x) * 0.5 * viewportWidthPx
      const dy = (_keyProj.y - ndc.y) * 0.5 * viewportHeightPx
      const distPx = Math.hypot(dx, dy)
      if (distPx <= bestDistPx) {
        bestDistPx = distPx
        bestPoint = pt
        bestObjectId = objectId
      }
    }
  }

  if (!bestPoint) return null
  return { point: bestPoint, objectId: bestObjectId, snapKind: "center" }
}

export function snapMeasurePlatePoint(
  rawPoint: THREE.Vector3,
  snapEnabled: boolean
): MeasurePoint {
  const p = rawPoint.clone()
  if (snapEnabled) {
    p.x = snapCm(p.x)
    p.y = snapCm(p.y)
    p.z = 0
  }
  return {
    point: p,
    objectId: null,
    snapKind: snapEnabled ? "grid" : "surface",
  }
}

export function applyMeasureAxisLock(
  anchor: THREE.Vector3,
  target: THREE.Vector3
): THREE.Vector3 {
  const dx = Math.abs(target.x - anchor.x)
  const dy = Math.abs(target.y - anchor.y)
  const dz = Math.abs(target.z - anchor.z)
  const out = anchor.clone()
  if (dx >= dy && dx >= dz) {
    out.x = target.x
  } else if (dy >= dx && dy >= dz) {
    out.y = target.y
  } else {
    out.z = target.z
  }
  return out
}

const INV_SQRT2 = Math.SQRT1_2
const SUBTLE_SNAP_AXES: Array<{ dir: THREE.Vector3; minCos: number }> = [
  // Cardinal axes (0° / 90°): subtle 8° capture cone
  { dir: new THREE.Vector3(1, 0, 0), minCos: Math.cos(THREE.MathUtils.degToRad(8)) },
  { dir: new THREE.Vector3(0, 1, 0), minCos: Math.cos(THREE.MathUtils.degToRad(8)) },
  { dir: new THREE.Vector3(0, 0, 1), minCos: Math.cos(THREE.MathUtils.degToRad(8)) },
  // 45° diagonals in XY / XZ / YZ planes: tighter 5° capture cone
  { dir: new THREE.Vector3(INV_SQRT2, INV_SQRT2, 0), minCos: Math.cos(THREE.MathUtils.degToRad(5)) },
  { dir: new THREE.Vector3(INV_SQRT2, -INV_SQRT2, 0), minCos: Math.cos(THREE.MathUtils.degToRad(5)) },
  { dir: new THREE.Vector3(INV_SQRT2, 0, INV_SQRT2), minCos: Math.cos(THREE.MathUtils.degToRad(5)) },
  { dir: new THREE.Vector3(INV_SQRT2, 0, -INV_SQRT2), minCos: Math.cos(THREE.MathUtils.degToRad(5)) },
  { dir: new THREE.Vector3(0, INV_SQRT2, INV_SQRT2), minCos: Math.cos(THREE.MathUtils.degToRad(5)) },
  { dir: new THREE.Vector3(0, INV_SQRT2, -INV_SQRT2), minCos: Math.cos(THREE.MathUtils.degToRad(5)) },
]

/**
 * Subtly snaps a surface/edge/midpoint target onto the exact 90° (X/Y/Z) or 45°
 * ray from `anchor` ONLY when the aligned point stays physically on the real hit
 * edge segment or face plane, preventing slightly slanted readings between parallel faces/edges.
 * Leaves exact vertex/center snaps untouched so true geometry distances are never falsified.
 */
export function applySubtleMeasureAngleSnap(
  anchor: MeasurePoint,
  target: MeasurePoint
): MeasurePoint {
  if (target.snapKind === "vertex" || target.snapKind === "center") {
    return target
  }
  const v = new THREE.Vector3().subVectors(target.point, anchor.point)
  const len = v.length()
  if (len < 0.05) return target
  const vDir = v.clone().divideScalar(len)

  let bestDir: THREE.Vector3 | null = null
  let bestAbsCos = -1
  for (const cand of SUBTLE_SNAP_AXES) {
    const c = vDir.dot(cand.dir)
    const absC = Math.abs(c)
    if (absC >= cand.minCos && absC > bestAbsCos) {
      bestAbsCos = absC
      bestDir = c >= 0 ? cand.dir : cand.dir.clone().negate()
    }
  }
  if (!bestDir) return target

  const maxShift = Math.max(0.5, len * 0.22)

  // 1. For edge/midpoint snaps, prefer exact coplanar intersection on the edge segment [e0, e1]
  if (
    (target.snapKind === "edge" || target.snapKind === "midpoint") &&
    target.edgePoints
  ) {
    const [e0, e1] = target.edgePoints
    const eVec = new THREE.Vector3().subVectors(e1, e0)
    const eLenSq = eVec.lengthSq()
    if (eLenSq > 1e-8) {
      const r = new THREE.Vector3().subVectors(e0, anchor.point)
      const b = bestDir.dot(eVec)
      const denom = eLenSq - b * b
      if (Math.abs(denom) > 1e-6) {
        const c = bestDir.dot(r)
        const f = eVec.dot(r)
        const t = (b * c - f) / denom
        const s = (c + b * t)
        if (t >= -1e-4 && t <= 1 + 1e-4 && s > 0.05) {
          const edgePt = e0.clone().addScaledVector(eVec, Math.max(0, Math.min(1, t)))
          const rayPt = anchor.point.clone().addScaledVector(bestDir, s)
          if (
            edgePt.distanceTo(rayPt) <= 0.05 &&
            edgePt.distanceTo(target.point) <= maxShift
          ) {
            return { ...target, point: edgePt }
          }
        }
      }
    }
  }

  // 2. Otherwise project onto the hit triangle's actual face plane so the point stays on the geometry
  if (target.normal && target.normal.lengthSq() > 0.25) {
    const n = target.normal.clone().normalize()
    const denom = bestDir.dot(n)
    if (Math.abs(denom) >= 0.2) {
      const s = new THREE.Vector3().subVectors(target.point, anchor.point).dot(n) / denom
      if (s > 0.05) {
        const planePt = anchor.point.clone().addScaledVector(bestDir, s)
        if (planePt.distanceTo(target.point) <= maxShift) {
          return { ...target, point: planePt }
        }
      }
    }
  }

  return target
}

export interface MeasureRig {
  group: THREE.Group
  update: (params: {
    active: boolean
    hover: MeasurePoint | null
    pointA: MeasurePoint | null
    pointB: MeasurePoint | null
    camera: THREE.Camera
  }) => void
  dispose: () => void
}

export function createMeasureRig(scene: THREE.Scene): MeasureRig {
  const group = new THREE.Group()
  group.name = "__measureRig"
  group.renderOrder = 999
  scene.add(group)

  const sphereGeo = new THREE.SphereGeometry(1, 14, 10)
  const dotMat = new THREE.MeshBasicMaterial({
    color: MEASURE_COLOR_HEX,
    depthTest: false,
    transparent: true,
    opacity: 0.95,
  })
  const hoverMat = new THREE.MeshBasicMaterial({
    color: 0xd8b4fe,
    depthTest: false,
    transparent: true,
    opacity: 0.85,
  })

  const pointADot = new THREE.Mesh(sphereGeo, dotMat)
  const pointBDot = new THREE.Mesh(sphereGeo, dotMat)
  const hoverDot = new THREE.Mesh(sphereGeo, hoverMat)
  pointADot.renderOrder = 1000
  pointBDot.renderOrder = 1000
  hoverDot.renderOrder = 1000
  group.add(pointADot, pointBDot, hoverDot)

  const lineGeo = new THREE.BufferGeometry()
  lineGeo.setAttribute(
    "position",
    new THREE.BufferAttribute(new Float32Array(6), 3)
  )
  const lineMat = new THREE.LineBasicMaterial({
    color: MEASURE_COLOR_HEX,
    depthTest: false,
    transparent: true,
    opacity: 0.95,
  })
  const line = new THREE.Line(lineGeo, lineMat)
  line.renderOrder = 999
  line.frustumCulled = false
  group.add(line)

  const scaleDotForCamera = (dot: THREE.Mesh, pos: THREE.Vector3, camera: THREE.Camera) => {
    const dist = camera.position.distanceTo(pos)
    const r = Math.max(0.06, dist * 0.008)
    dot.scale.setScalar(r)
  }

  return {
    group,
    update({ active, hover, pointA, pointB, camera }) {
      group.visible = active
      if (!active) return

      if (hover && !pointB) {
        hoverDot.visible = true
        hoverDot.position.copy(hover.point)
        scaleDotForCamera(hoverDot, hover.point, camera)
      } else {
        hoverDot.visible = false
      }

      if (pointA) {
        pointADot.visible = true
        pointADot.position.copy(pointA.point)
        scaleDotForCamera(pointADot, pointA.point, camera)
      } else {
        pointADot.visible = false
      }

      const endPt = pointB?.point ?? (pointA && hover ? hover.point : null)
      if (pointB) {
        pointBDot.visible = true
        pointBDot.position.copy(pointB.point)
        scaleDotForCamera(pointBDot, pointB.point, camera)
      } else {
        pointBDot.visible = false
      }

      if (pointA && endPt) {
        line.visible = true
        const pos = lineGeo.getAttribute("position") as THREE.BufferAttribute
        pos.setXYZ(0, pointA.point.x, pointA.point.y, pointA.point.z)
        pos.setXYZ(1, endPt.x, endPt.y, endPt.z)
        pos.needsUpdate = true
        lineGeo.computeBoundingSphere()
      } else {
        line.visible = false
      }
    },
    dispose() {
      scene.remove(group)
      sphereGeo.dispose()
      dotMat.dispose()
      hoverMat.dispose()
      lineGeo.dispose()
      lineMat.dispose()
    },
  }
}
