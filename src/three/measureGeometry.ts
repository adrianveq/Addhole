import * as THREE from "three"
import { BevelEdgeChain, BevelTopology, extractBevelTopology } from "./bevelTopology"

const topologyCache = new WeakMap<THREE.BufferGeometry, BevelTopology | null>()

function getCachedTopology(geometry: THREE.BufferGeometry): BevelTopology | null {
  if (topologyCache.has(geometry)) {
    return topologyCache.get(geometry) ?? null
  }
  const topo = extractBevelTopology(geometry, { sx: 1, sy: 1, sz: 1 })
  const usable = topo.tooDense || topo.pickSegmentCount === 0 ? null : topo
  topologyCache.set(geometry, usable)
  return usable
}

export function resolveMeshObjectId(obj: THREE.Object3D): string | null {
  let cur: THREE.Object3D | null = obj
  while (cur) {
    const id = cur.userData?.objId ?? cur.userData?.objectId
    if (typeof id === "string" && id.length > 0) return id
    cur = cur.parent
  }
  return null
}

function circumcenter3D(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3
): THREE.Vector3 | null {
  const ab = new THREE.Vector3().subVectors(b, a)
  const ac = new THREE.Vector3().subVectors(c, a)
  const abXac = new THREE.Vector3().crossVectors(ab, ac)
  const denom = 2 * abXac.lengthSq()
  if (denom < 1e-8) return null
  const term1 = new THREE.Vector3().crossVectors(abXac, ab).multiplyScalar(ac.lengthSq())
  const term2 = new THREE.Vector3().crossVectors(ac, abXac).multiplyScalar(ab.lengthSq())
  return new THREE.Vector3().addVectors(term1, term2).divideScalar(denom).add(a)
}

export interface FittedCircle3D {
  center: THREE.Vector3
  normal: THREE.Vector3
  radius: number
  isClosedCircle: boolean
}

/**
 * Checks whether a world-space polyline forms a planar circle (closed) or arc (open).
 * Evaluating in world space prevents non-uniformly scaled cylinders (ellipses) from
 * being falsely reported as circular diameters.
 */
export function fitCircle3D(
  worldPoints: THREE.Vector3[],
  closed: boolean
): FittedCircle3D | null {
  const n = worldPoints.length
  if (closed ? n < 10 : n < 4) return null

  const centroid = new THREE.Vector3()
  for (const p of worldPoints) centroid.add(p)
  centroid.divideScalar(n)

  // Estimate plane normal using Newell's method (robust for closed loops and smooth arcs)
  const normal = new THREE.Vector3()
  if (closed) {
    for (let i = 0; i < n; i++) {
      const p0 = worldPoints[i]
      const p1 = worldPoints[(i + 1) % n]
      normal.x += (p0.y - p1.y) * (p0.z + p1.z)
      normal.y += (p0.z - p1.z) * (p0.x + p1.x)
      normal.z += (p0.x - p1.x) * (p0.y + p1.y)
    }
  } else {
    const a = worldPoints[0]
    const b = worldPoints[Math.floor(n / 2)]
    const c = worldPoints[n - 1]
    normal.crossVectors(
      new THREE.Vector3().subVectors(b, a),
      new THREE.Vector3().subVectors(c, a)
    )
  }
  if (normal.lengthSq() < 1e-8) return null
  normal.normalize()

  let maxPlaneDev = 0
  const originPt = worldPoints[0]
  for (const p of worldPoints) {
    const dev = Math.abs(
      (p.x - originPt.x) * normal.x +
        (p.y - originPt.y) * normal.y +
        (p.z - originPt.z) * normal.z
    )
    if (dev > maxPlaneDev) maxPlaneDev = dev
  }
  if (maxPlaneDev > 0.12) return null

  if (closed) {
    let sumR = 0
    for (const p of worldPoints) sumR += p.distanceTo(centroid)
    const meanR = sumR / n
    if (meanR < 0.1) return null
    let maxRDev = 0
    for (const p of worldPoints) {
      const dev = Math.abs(p.distanceTo(centroid) - meanR)
      if (dev > maxRDev) maxRDev = dev
    }
    const tol = Math.max(0.08, meanR * 0.03)
    if (maxRDev > tol) return null
    return { center: centroid, normal, radius: meanR, isClosedCircle: true }
  }

  // Open arc: 3-point circumcenter + radial fit validation
  const p0 = worldPoints[0]
  const pm = worldPoints[Math.floor(n / 2)]
  const p1 = worldPoints[n - 1]
  const center = circumcenter3D(p0, pm, p1)
  if (!center) return null
  const fitR = center.distanceTo(p0)
  if (fitR < 0.15 || fitR > 1e5) return null
  const chord = p0.distanceTo(p1)
  if (chord < 0.05) return null
  const tol = Math.max(0.08, fitR * 0.03)
  for (const p of worldPoints) {
    if (Math.abs(p.distanceTo(center) - fitR) > tol) return null
  }
  // Reject nearly straight lines with huge radius
  let arcLen = 0
  for (let i = 0; i < n - 1; i++) arcLen += worldPoints[i].distanceTo(worldPoints[i + 1])
  if (arcLen / fitR < 0.25) return null
  return { center, normal, radius: fitR, isClosedCircle: false }
}

export interface MeasureFeaturePick {
  kind: "edge" | "circle" | "arc"
  /** True when an edge pick is a curve, arc, or closed loop (rendered with a leader + `L` prefix, no fake chord arrows). */
  isCurvedEdge?: boolean
  objectId: string
  mesh: THREE.Mesh
  /** World-space measurement endpoints (diameter for circle, center→arc for arc, start→end for straight edge). */
  pointA: THREE.Vector3
  pointB: THREE.Vector3
  /** Total measured value in world mm (diameter for circle, radius for arc, total arc length for edge). */
  valueMm: number
  /** World-space polyline vertices for highlighting the hovered edge/circle/arc. */
  chainPoints: THREE.Vector3[]
  /** Outward offset vector in world mm for instant placement (no 3rd tap needed). */
  autoOffset: THREE.Vector3
  /** Closest screen distance in px from cursor/tap to the feature. */
  distPx: number
}

function pointToSegmentDist2D(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): { dist: number; t: number } {
  const dx = bx - ax
  const dy = by - ay
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-6) {
    return { dist: Math.hypot(px - ax, py - ay), t: 0 }
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq))
  return {
    dist: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)),
    t,
  }
}

function computeChainBisectorWorld(
  chain: BevelEdgeChain,
  normalMat: THREE.Matrix3
): THREE.Vector3 {
  const acc = new THREE.Vector3()
  const count = chain.segNormalsL.length
  const tmp = new THREE.Vector3()
  for (let i = 0; i < count; i++) {
    tmp.addVectors(chain.segNormalsL[i], chain.segNormalsR[i])
    if (tmp.lengthSq() > 1e-8) acc.add(tmp.normalize())
  }
  if (acc.lengthSq() < 1e-8) return new THREE.Vector3(0, 0, 1)
  return acc.applyMatrix3(normalMat).normalize()
}

function computePolylineLength(points: THREE.Vector3[], closed: boolean): number {
  let total = 0
  const n = points.length
  if (n < 2) return 0
  const count = closed ? n : n - 1
  for (let i = 0; i < count; i++) {
    total += points[i].distanceTo(points[(i + 1) % n])
  }
  return total
}

function computePolylineMidpoint(points: THREE.Vector3[]): THREE.Vector3 {
  if (points.length === 0) return new THREE.Vector3()
  if (points.length === 1) return points[0].clone()
  let total = 0
  for (let i = 0; i < points.length - 1; i++) total += points[i].distanceTo(points[i + 1])
  if (total < 1e-6) return points[0].clone()
  const half = total * 0.5
  let acc = 0
  for (let i = 0; i < points.length - 1; i++) {
    const seg = points[i].distanceTo(points[i + 1])
    if (acc + seg >= half) {
      const t = seg > 1e-8 ? (half - acc) / seg : 0
      return new THREE.Vector3().lerpVectors(points[i], points[i + 1], t)
    }
    acc += seg
  }
  return points[Math.floor(points.length / 2)].clone()
}

function computeAutoOffsetForEdge(
  pA: THREE.Vector3,
  pB: THREE.Vector3,
  bisectorWorld: THREE.Vector3,
  lengthMm: number,
  camera: THREE.Camera
): THREE.Vector3 {
  const edgeDir = new THREE.Vector3().subVectors(pB, pA)
  const mid = new THREE.Vector3().addVectors(pA, pB).multiplyScalar(0.5)
  const camDist = camera.position.distanceTo(mid)
  const mag = Math.max(2.5, Math.min(18, Math.max(lengthMm * 0.16, camDist * 0.04)))
  if (edgeDir.lengthSq() > 1e-6) {
    edgeDir.normalize()
    const perp = bisectorWorld.clone().addScaledVector(edgeDir, -bisectorWorld.dot(edgeDir))
    if (perp.lengthSq() > 1e-4) {
      return perp.normalize().multiplyScalar(mag)
    }
    const toCam = new THREE.Vector3().subVectors(camera.position, mid)
    const camPerp = toCam.cross(edgeDir)
    if (camPerp.lengthSq() > 1e-4) return camPerp.normalize().multiplyScalar(mag)
  }
  return bisectorWorld.clone().multiplyScalar(mag)
}

/**
 * Picks the closest CAD edge chain (`mode === "edge"`) or circle/arc (`mode === "circle"`)
 * in screen space from cached `BevelTopology` across visible scene meshes.
 */
export function pickMeasureFeature(params: {
  meshes: THREE.Object3D[]
  mode: "edge" | "circle"
  cursorX: number
  cursorY: number
  rectWidth: number
  rectHeight: number
  camera: THREE.Camera
  thresholdPx: number
  rayHitDist?: number | null
  rayHit?: THREE.Intersection | null
}): MeasureFeaturePick | null {
  const {
    meshes,
    mode,
    cursorX,
    cursorY,
    rectWidth,
    rectHeight,
    camera,
    thresholdPx,
    rayHitDist = null,
    rayHit = null,
  } = params

  if (rectWidth <= 0 || rectHeight <= 0) return null

  const meshList: THREE.Mesh[] = []
  const seen = new Set<THREE.Object3D>()
  const collect = (obj: THREE.Object3D) => {
    if (!obj.visible || seen.has(obj)) return
    seen.add(obj)
    if (
      (obj as THREE.Mesh).isMesh &&
      obj.name !== "bed_contact" &&
      obj.name !== "sel_brackets" &&
      obj.name !== "wireframe_overlay"
    ) {
      meshList.push(obj as THREE.Mesh)
    }
    for (const child of obj.children) collect(child)
  }
  for (const m of meshes) collect(m)

  const _a = new THREE.Vector3()
  const _b = new THREE.Vector3()
  const _pa = new THREE.Vector3()
  const _pb = new THREE.Vector3()
  const _nA = new THREE.Vector3()
  const _nB = new THREE.Vector3()
  const _mid = new THREE.Vector3()
  const _toCam = new THREE.Vector3()
  const _normalMat = new THREE.Matrix3()
  const _sphere = new THREE.Sphere()
  const _sphereEdge = new THREE.Vector3()
  const _camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion)

  let bestScore = Infinity
  let bestHit: {
    mesh: THREE.Mesh
    topo: BevelTopology
    chainIdx: number
    distPx: number
    camDist: number
  } | null = null

  // Track best candidate per (mesh, chainIdx) so circles don't re-validate on every segment
  const circleValidCache = new WeakMap<THREE.Mesh, Map<number, FittedCircle3D | null>>()

  const getChainCircle = (
    mesh: THREE.Mesh,
    chainIdx: number,
    chain: BevelEdgeChain
  ): FittedCircle3D | null => {
    let byChain = circleValidCache.get(mesh)
    if (!byChain) {
      byChain = new Map()
      circleValidCache.set(mesh, byChain)
    }
    if (byChain.has(chainIdx)) return byChain.get(chainIdx) ?? null
    const worldPts = chain.points.map((p) => p.clone().applyMatrix4(mesh.matrixWorld))
    const fitted = fitCircle3D(worldPts, chain.closed)
    byChain.set(chainIdx, fitted)
    return fitted
  }

  for (const mesh of meshList) {
    const geom = mesh.geometry
    if (!geom) continue
    mesh.updateMatrixWorld(true)
    const mat = mesh.matrixWorld

    // Fast O(1) screen-space bounding-sphere cull so distant meshes don't scan thousands of segments
    if (!geom.boundingSphere) geom.computeBoundingSphere()
    if (geom.boundingSphere) {
      _sphere.copy(geom.boundingSphere).applyMatrix4(mat)
      const camDistCenter = camera.position.distanceTo(_sphere.center)
      if (camDistCenter > _sphere.radius * 1.15) {
        _pa.copy(_sphere.center).project(camera)
        if (_pa.z >= -1 && _pa.z <= 1) {
          _sphereEdge.copy(_sphere.center).addScaledVector(_camRight, _sphere.radius)
          _pb.copy(_sphereEdge).project(camera)
          const cx = (_pa.x + 1) * 0.5 * rectWidth
          const cy = (-_pa.y + 1) * 0.5 * rectHeight
          const ex = (_pb.x + 1) * 0.5 * rectWidth
          const ey = (-_pb.y + 1) * 0.5 * rectHeight
          const rPx = Math.hypot(ex - cx, ey - cy) * 1.25 + thresholdPx
          if (Math.hypot(cursorX - cx, cursorY - cy) > rPx) {
            continue
          }
        }
      }
    }

    const topo = getCachedTopology(geom)
    if (!topo || topo.pickSegmentCount === 0) continue

    _normalMat.getNormalMatrix(mat)

    const { pickPositions, pickNormalsA, pickNormalsB, pickChainIndex, pickSegmentCount } = topo

    for (let s = 0; s < pickSegmentCount; s++) {
      const chainIdx = pickChainIndex[s]
      const chain = topo.chains[chainIdx]
      if (!chain) continue

      if (mode === "circle") {
        // Fast pre-filter: straight single lines can't be circles/arcs
        if (!chain.closed && chain.points.length < 4) continue
        if (chain.closed && chain.points.length < 10) continue
      }

      const o = s * 6
      _a.set(pickPositions[o], pickPositions[o + 1], pickPositions[o + 2]).applyMatrix4(mat)
      _b.set(pickPositions[o + 3], pickPositions[o + 4], pickPositions[o + 5]).applyMatrix4(mat)

      _pa.copy(_a).project(camera)
      _pb.copy(_b).project(camera)
      if (_pa.z < -1 || _pa.z > 1 || _pb.z < -1 || _pb.z > 1) continue

      const ax = (_pa.x + 1) * 0.5 * rectWidth
      const ay = (-_pa.y + 1) * 0.5 * rectHeight
      const bx = (_pb.x + 1) * 0.5 * rectWidth
      const by = (-_pb.y + 1) * 0.5 * rectHeight

      const { dist: distPx, t } = pointToSegmentDist2D(cursorX, cursorY, ax, ay, bx, by)
      if (distPx > thresholdPx) continue

      _mid.lerpVectors(_a, _b, t)
      const camDist = camera.position.distanceTo(_mid)

      // Skip hidden back-facing edges unless cursor is very close to the raycast hit depth
      _toCam.subVectors(camera.position, _mid).normalize()
      const no = s * 3
      _nA.set(pickNormalsA[no], pickNormalsA[no + 1], pickNormalsA[no + 2])
        .applyMatrix3(_normalMat)
        .normalize()
      _nB.set(pickNormalsB[no], pickNormalsB[no + 1], pickNormalsB[no + 2])
        .applyMatrix3(_normalMat)
        .normalize()
      const facing = _nA.dot(_toCam) > -0.12 || _nB.dot(_toCam) > -0.12
      if (!facing && (rayHitDist === null || camDist > rayHitDist + 2)) {
        continue
      }

      // Strongly prefer front edges closer to the ray hit when overlapping in screen space
      const depthBias =
        rayHitDist !== null && camDist > rayHitDist + 1.5
          ? Math.min(20, (camDist - rayHitDist) * 0.35)
          : 0
      const score = distPx + depthBias
      if (score >= bestScore) continue

      if (mode === "circle") {
        const fitted = getChainCircle(mesh, chainIdx, chain)
        if (!fitted) continue
      }

      bestScore = score
      bestHit = { mesh, topo, chainIdx, distPx, camDist }
    }
  }

  if (!bestHit) {
    if (mode === "edge" && rayHit && (rayHit.object as THREE.Mesh).isMesh) {
      return pickFallbackFacetEdge(
        rayHit,
        camera,
        cursorX,
        cursorY,
        rectWidth,
        rectHeight,
        thresholdPx
      )
    }
    return null
  }

  const { mesh, topo, chainIdx, distPx } = bestHit
  const chain = topo.chains[chainIdx]
  const objectId = resolveMeshObjectId(mesh)
  if (!objectId || !chain) return null

  const normalMat = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)
  const worldPts = chain.points.map((p) => p.clone().applyMatrix4(mesh.matrixWorld))
  const chainPoints = chain.closed && worldPts.length > 0 ? [...worldPts, worldPts[0].clone()] : worldPts

  if (mode === "circle") {
    const fitted = fitCircle3D(worldPts, chain.closed)
    if (!fitted) return null
    const { center, normal, radius, isClosedCircle } = fitted

    // Orient diameter along the nearest world cardinal axis lying in the circle plane
    // (so circle/hole dimensions align cleanly with X/Y/Z instead of tilting diagonally with the camera).
    const worldAxes = [
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(0, 0, 1),
    ]
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
    let u = new THREE.Vector3()
    let bestAxisScore = -Infinity
    for (const ax of worldAxes) {
      // Must lie mostly in the circle plane (nearly perpendicular to normal)
      const inPlane = 1 - Math.abs(ax.dot(normal))
      if (inPlane < 0.25) continue
      const proj = ax.clone().addScaledVector(normal, -ax.dot(normal))
      if (proj.lengthSq() < 1e-4) continue
      proj.normalize()
      // Prefer whichever in-plane world axis reads most horizontally on screen
      const score = inPlane * 2 + Math.abs(proj.dot(camRight))
      if (score > bestAxisScore) {
        bestAxisScore = score
        u = proj
      }
    }
    if (u.lengthSq() < 1e-4) {
      u = new THREE.Vector3().subVectors(worldPts[0], center)
      u.addScaledVector(normal, -u.dot(normal))
    }
    u.normalize()

    if (isClosedCircle) {
      const pointA = center.clone().addScaledVector(u, -radius)
      const pointB = center.clone().addScaledVector(u, radius)
      const toCam = new THREE.Vector3().subVectors(camera.position, center)
      const nOut = normal.dot(toCam) >= 0 ? normal.clone() : normal.clone().negate()
      // Snap default offset strictly to the best perpendicular world axis (e.g. +Z for horizontal rings)
      let bestOffsetAxis = nOut.clone()
      let bestOffScore = -Infinity
      for (const ax of worldAxes) {
        if (Math.abs(ax.dot(u)) > 0.85) continue
        const align = Math.abs(ax.dot(nOut))
        if (align > bestOffScore) {
          bestOffScore = align
          bestOffsetAxis = ax.dot(nOut) >= 0 ? ax.clone() : ax.clone().negate()
        }
      }
      const camDist = camera.position.distanceTo(center)
      const mag = Math.max(4, Math.min(20, Math.max(radius * 1.1, camDist * 0.055)))
      return {
        kind: "circle",
        objectId,
        mesh,
        pointA,
        pointB,
        valueMm: radius * 2,
        chainPoints,
        autoOffset: bestOffsetAxis.multiplyScalar(mag),
        distPx,
      }
    }

    // Open arc: measure radius from center to arc midpoint
    const midArcPt = worldPts[Math.floor(worldPts.length / 2)].clone()
    return {
      kind: "arc",
      objectId,
      mesh,
      pointA: center.clone(),
      pointB: midArcPt,
      valueMm: radius,
      chainPoints,
      autoOffset: new THREE.Vector3(0, 0, 0),
      distPx,
    }
  }

  // mode === "edge"
  const bisector = computeChainBisectorWorld(chain, normalMat)
  if (!chain.closed && chain.kind === "line" && worldPts.length >= 2) {
    const pointA = worldPts[0].clone()
    const pointB = worldPts[worldPts.length - 1].clone()
    const lengthMm = pointA.distanceTo(pointB)
    return {
      kind: "edge",
      isCurvedEdge: false,
      objectId,
      mesh,
      pointA,
      pointB,
      valueMm: lengthMm,
      chainPoints: [pointA.clone(), pointB.clone()],
      autoOffset: computeAutoOffsetForEdge(pointA, pointB, bisector, lengthMm, camera),
      distPx,
    }
  }

  // Curved, arc, or closed CAD edge chain: report exact polyline length with midpoint anchor
  // (no misleading straight chord arrows across a curve or circle)
  const totalLen = computePolylineLength(worldPts, chain.closed)
  const anchor = computePolylineMidpoint(chainPoints)
  const camDist = camera.position.distanceTo(anchor)
  const mag = Math.max(3, Math.min(18, Math.max(totalLen * 0.12, camDist * 0.05)))
  const worldAxes = [
    new THREE.Vector3(1, 0, 0),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(0, 0, 1),
  ]
  let offAxis = bisector.clone()
  let bestOffAlign = -Infinity
  for (const ax of worldAxes) {
    const align = Math.abs(ax.dot(bisector))
    if (align > bestOffAlign) {
      bestOffAlign = align
      offAxis = ax.dot(bisector) >= 0 ? ax.clone() : ax.clone().negate()
    }
  }
  const pA = worldPts[0].clone()
  const pB = chain.closed
    ? worldPts[Math.floor(worldPts.length / 2)].clone()
    : worldPts[worldPts.length - 1].clone()
  return {
    kind: "edge",
    isCurvedEdge: true,
    objectId,
    mesh,
    pointA: pA,
    pointB: pB,
    valueMm: totalLen,
    chainPoints,
    autoOffset: offAxis.multiplyScalar(mag),
    distPx,
  }
}

const MIN_FACET_EDGE_DIHEDRAL_RAD = THREE.MathUtils.degToRad(1.5)
const MAX_FACET_SCAN_TRIANGLES = 25_000

function facetVertKey(x: number, y: number, z: number): string {
  return `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)}`
}

function facetEdgeKey(k1: string, k2: string): string {
  return k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`
}

/**
 * Fallback for `mode === "edge"` when the cursor isn't near a sharp CAD edge (>= 20°).
 * Picks vertical/smooth facet edges (e.g. cylinder/pipe seams at ~10° dihedral or gentle chamfers)
 * while ignoring pure 0° flat triangulation diagonals across coplanar faces.
 */
function pickFallbackFacetEdge(
  hit: THREE.Intersection,
  camera: THREE.Camera,
  cursorX: number,
  cursorY: number,
  rectWidth: number,
  rectHeight: number,
  thresholdPx: number
): MeasureFeaturePick | null {
  const mesh = hit.object as THREE.Mesh
  const geom = mesh.geometry
  const pos = geom?.getAttribute("position")
  const face = hit.face
  const objectId = resolveMeshObjectId(mesh)
  if (!pos || !face || !objectId) return null

  const idx = geom.index
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3)
  if (triCount < 1 || triCount > MAX_FACET_SCAN_TRIANGLES) return null

  mesh.updateMatrixWorld(true)
  const mat = mesh.matrixWorld

  const readLocal = (i: number) => new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i))
  const v0L = readLocal(face.a)
  const v1L = readLocal(face.b)
  const v2L = readLocal(face.c)
  const triEdges: Array<[THREE.Vector3, THREE.Vector3]> = [
    [v0L, v1L],
    [v1L, v2L],
    [v2L, v0L],
  ]

  const candidates: Array<{
    aL: THREE.Vector3
    bL: THREE.Vector3
    aW: THREE.Vector3
    bW: THREE.Vector3
    key: string
    distPx: number
  }> = []

  const pa = new THREE.Vector3()
  const pb = new THREE.Vector3()
  for (const [aL, bL] of triEdges) {
    const aW = aL.clone().applyMatrix4(mat)
    const bW = bL.clone().applyMatrix4(mat)
    pa.copy(aW).project(camera)
    pb.copy(bW).project(camera)
    if (pa.z < -1 || pa.z > 1 || pb.z < -1 || pb.z > 1) continue
    const ax = (pa.x + 1) * 0.5 * rectWidth
    const ay = (-pa.y + 1) * 0.5 * rectHeight
    const bx = (pb.x + 1) * 0.5 * rectWidth
    const by = (-pb.y + 1) * 0.5 * rectHeight
    const { dist } = pointToSegmentDist2D(cursorX, cursorY, ax, ay, bx, by)
    if (dist <= thresholdPx) {
      const kA = facetVertKey(aL.x, aL.y, aL.z)
      const kB = facetVertKey(bL.x, bL.y, bL.z)
      candidates.push({ aL, bL, aW, bW, key: facetEdgeKey(kA, kB), distPx: dist })
    }
  }
  if (candidates.length === 0) return null
  candidates.sort((a, b) => a.distPx - b.distPx)

  // Check real dihedral angles for only the candidate edge keys (1 fast pass)
  const targetKeys = new Set(candidates.map((c) => c.key))
  const edgeNormals = new Map<string, THREE.Vector3[]>()
  const p0 = new THREE.Vector3()
  const p1 = new THREE.Vector3()
  const p2 = new THREE.Vector3()
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
    p0.fromBufferAttribute(pos, i0)
    p1.fromBufferAttribute(pos, i1)
    p2.fromBufferAttribute(pos, i2)
    const k0 = facetVertKey(p0.x, p0.y, p0.z)
    const k1 = facetVertKey(p1.x, p1.y, p1.z)
    const k2 = facetVertKey(p2.x, p2.y, p2.z)
    const ek0 = facetEdgeKey(k0, k1)
    const ek1 = facetEdgeKey(k1, k2)
    const ek2 = facetEdgeKey(k2, k0)
    const m0 = targetKeys.has(ek0)
    const m1 = targetKeys.has(ek1)
    const m2 = targetKeys.has(ek2)
    if (!m0 && !m1 && !m2) continue

    e1.subVectors(p1, p0)
    e2.subVectors(p2, p0)
    const n = new THREE.Vector3().crossVectors(e1, e2)
    if (n.lengthSq() < 1e-12) continue
    n.normalize()
    for (const [hitEdge, key] of [
      [m0, ek0],
      [m1, ek1],
      [m2, ek2],
    ] as const) {
      if (!hitEdge) continue
      let list = edgeNormals.get(key)
      if (!list) {
        list = []
        edgeNormals.set(key, list)
      }
      if (list.length < 2) list.push(n.clone())
    }
  }

  for (const cand of candidates) {
    const normals = edgeNormals.get(cand.key)
    if (!normals || normals.length < 2) continue
    const dot = Math.max(-1, Math.min(1, normals[0].dot(normals[1])))
    const dihedral = Math.acos(dot)
    if (dihedral < MIN_FACET_EDGE_DIHEDRAL_RAD) continue

    const normalMat = new THREE.Matrix3().getNormalMatrix(mat)
    const bisector = normals[0].clone().add(normals[1]).applyMatrix3(normalMat)
    if (bisector.lengthSq() > 1e-8) bisector.normalize()
    else bisector.set(0, 0, 1)

    const lengthMm = cand.aW.distanceTo(cand.bW)
    return {
      kind: "edge",
      isCurvedEdge: false,
      objectId,
      mesh,
      pointA: cand.aW,
      pointB: cand.bW,
      valueMm: lengthMm,
      chainPoints: [cand.aW.clone(), cand.bW.clone()],
      autoOffset: computeAutoOffsetForEdge(cand.aW, cand.bW, bisector, lengthMm, camera),
      distPx: cand.distPx,
    }
  }
  return null
}

/**
 * Computes a clean outward offset vector when touch auto-confirms a point-to-point
 * measurement so the dimension pill sits neatly outside the mesh instead of on top of it.
 */
export function computeTouchAutoOffset(
  pointA: THREE.Vector3,
  pointB: THREE.Vector3,
  normalA: THREE.Vector3 | undefined,
  normalB: THREE.Vector3 | undefined,
  camera: THREE.Camera
): THREE.Vector3 {
  const dir = new THREE.Vector3().subVectors(pointB, pointA)
  const len = dir.length()
  if (len < 1e-5) return new THREE.Vector3(0, 0, 0)
  dir.divideScalar(len)

  const mid = new THREE.Vector3().addVectors(pointA, pointB).multiplyScalar(0.5)
  const camDist = camera.position.distanceTo(mid)
  const mag = Math.max(2.5, Math.min(18, Math.max(len * 0.16, camDist * 0.045)))

  const avgN = new THREE.Vector3()
  if (normalA) avgN.add(normalA)
  if (normalB) avgN.add(normalB)
  if (avgN.lengthSq() > 1e-4) {
    avgN.normalize()
    const perp = avgN.addScaledVector(dir, -avgN.dot(dir))
    if (perp.lengthSq() > 1e-4) return perp.normalize().multiplyScalar(mag)
  }

  // Fallback: perpendicular toward camera-up
  const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion)
  const perp = camUp.addScaledVector(dir, -camUp.dot(dir))
  if (perp.lengthSq() > 1e-4) return perp.normalize().multiplyScalar(mag)
  return new THREE.Vector3(0, 0, mag)
}
