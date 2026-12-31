import * as THREE from "three"
import type { OrganicCutPoint, Vec3 } from "../types/editor"
import { withFirstHitOnly } from "./meshBvh"

const MIN_MARGIN_MM = 0.5
const MAX_LINE_MARGIN_MM = 5.0
const MAX_CURVE_MARGIN_MM = 6.0
const SELF_HIT_EPS = 0.15

function roundToTenth(val: number, min: number, max: number): number {
  return Math.round(THREE.MathUtils.clamp(val, min, max) * 10) / 10
}

function clampAgainstMesh(
  mesh: THREE.Mesh,
  rays: Array<{ origin: THREE.Vector3; dir: THREE.Vector3 }>,
  maxWorldDist: number
): number {
  if (!rays.length || maxWorldDist <= MIN_MARGIN_MM) return maxWorldDist
  const rc = new THREE.Raycaster()
  rc.far = maxWorldDist
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld)
  const worldNormal = new THREE.Vector3()
  const dirNorm = new THREE.Vector3()
  const wasVis = mesh.visible
  mesh.visible = true
  let best = maxWorldDist
  for (let i = 0; i < rays.length; i++) {
    const r = rays[i]
    if (r.dir.lengthSq() < 1e-8) continue
    dirNorm.copy(r.dir).normalize()
    rc.set(r.origin, dirNorm)
    const hits = withFirstHitOnly(rc, () => rc.intersectObject(mesh, false))
    if (hits.length === 0) continue
    const hit = hits[0]
    if (hit.distance <= SELF_HIT_EPS) continue
    // Ignore back-facing exit hits (ray leaving the SAME part it started slightly inside).
    // Only clamp against front-facing entry hits (another wall/limb like the torso).
    if (hit.face?.normal) {
      worldNormal.copy(hit.face.normal).applyMatrix3(normalMatrix).normalize()
      if (worldNormal.dot(dirNorm) >= 0) continue
    }
    best = Math.min(best, hit.distance * 0.45)
  }
  mesh.visible = wasVis
  return Math.max(MIN_MARGIN_MM, best)
}

/**
 * Computes a tight adaptive margin (mm) for Line Cut from the local cut span
 * (never the whole object's bbox) and clamps it only against front-facing
 * neighboring geometry (e.g. torso next to an arm).
 */
export function computeLineAutoMarginMm(
  mesh: THREE.Mesh,
  blade: { frontA: Vec3; frontB: Vec3; backA: Vec3; backB: Vec3 }
): number {
  mesh.updateMatrixWorld(true)
  const toW = (v: Vec3) =>
    new THREE.Vector3(v.x, v.y, v.z).applyMatrix4(mesh.matrixWorld)
  const fA = toW(blade.frontA)
  const fB = toW(blade.frontB)
  const bA = toW(blade.backA)
  const bB = toW(blade.backB)

  const width = fA.distanceTo(fB)
  const depth = fA.distanceTo(bA)
  const localSpan = Math.max(width, depth)
  const base = THREE.MathUtils.clamp(localSpan * 0.08, MIN_MARGIN_MM, MAX_LINE_MARGIN_MM)

  const midA = fA.clone().add(bA).multiplyScalar(0.5)
  const midB = fB.clone().add(bB).multiplyScalar(0.5)
  const dirAB = midB.clone().sub(midA)
  const rays = [
    { origin: midA, dir: dirAB.clone().negate() },
    { origin: midB, dir: dirAB.clone() },
  ]
  const clamped = clampAgainstMesh(mesh, rays, base)
  return roundToTenth(clamped, MIN_MARGIN_MM, MAX_LINE_MARGIN_MM)
}

/**
 * Computes a tight adaptive margin (mm) for Curve Cut from the local loop
 * diameter and clamps it only against front-facing neighboring geometry
 * (ignoring back-facing exit hits from the loop's own surface).
 */
export function computeCurveAutoMarginMm(
  mesh: THREE.Mesh,
  points: OrganicCutPoint[]
): number {
  if (points.length < 3) return MIN_MARGIN_MM
  mesh.updateMatrixWorld(true)
  const worldCtrl = points.map((p) =>
    new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z).applyMatrix4(mesh.matrixWorld)
  )
  const bb = new THREE.Box3().setFromPoints(worldCtrl)
  const loopDiag = bb.getSize(new THREE.Vector3()).length()
  const factor = points.length < 12 ? 0.14 : 0.1
  const base = THREE.MathUtils.clamp(loopDiag * factor, MIN_MARGIN_MM, MAX_CURVE_MARGIN_MM)

  const curve = new THREE.CatmullRomCurve3(worldCtrl, true, "centripetal", 0.5)
  const samples = Math.max(16, Math.min(32, points.length * 2))
  const center = bb.getCenter(new THREE.Vector3())
  const rays: Array<{ origin: THREE.Vector3; dir: THREE.Vector3 }> = []
  for (let i = 0; i < samples; i++) {
    const p = curve.getPoint(i / samples)
    rays.push({ origin: p, dir: p.clone().sub(center) })
  }
  const clamped = clampAgainstMesh(mesh, rays, base)
  return roundToTenth(clamped, MIN_MARGIN_MM, MAX_CURVE_MARGIN_MM)
}
