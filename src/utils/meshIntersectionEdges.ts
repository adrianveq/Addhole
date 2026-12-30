import * as THREE from "three"
import { ensureBoundingBox, ensureMeshBvh } from "../three/meshBvh"

const PLANE_EPS = 1e-5
const MIN_SEG_LEN_SQ = 1e-6
const MAX_INTERSECTION_TRIANGLES_TOTAL = 180_000

function collectPlaneCrossings(
  v0: THREE.Vector3,
  v1: THREE.Vector3,
  v2: THREE.Vector3,
  d0: number,
  d1: number,
  d2: number,
  dir: THREE.Vector3,
  origin: THREE.Vector3,
  outPoints: THREE.Vector3[]
): [number, number] | null {
  const verts = [v0, v1, v2]
  const dists = [d0, d1, d2]
  let count = 0

  const pushPoint = (x: number, y: number, z: number) => {
    if (count < 2) {
      outPoints[count].set(x, y, z)
      count++
    }
  }

  // Exact vertices on plane
  for (let i = 0; i < 3; i++) {
    if (Math.abs(dists[i]) <= PLANE_EPS) {
      const v = verts[i]
      // Avoid duplicating identical vertex
      if (
        count === 0 ||
        outPoints[0].distanceToSquared(v) > MIN_SEG_LEN_SQ
      ) {
        pushPoint(v.x, v.y, v.z)
      }
    }
  }

  // Strict edge crossings
  const edges: ReadonlyArray<[number, number]> = [
    [0, 1],
    [1, 2],
    [2, 0],
  ]
  for (const [i, j] of edges) {
    if (count >= 2) break
    const di = dists[i]
    const dj = dists[j]
    if ((di > PLANE_EPS && dj < -PLANE_EPS) || (di < -PLANE_EPS && dj > PLANE_EPS)) {
      const t = di / (di - dj)
      const vi = verts[i]
      const vj = verts[j]
      const px = vi.x + (vj.x - vi.x) * t
      const py = vi.y + (vj.y - vi.y) * t
      const pz = vi.z + (vj.z - vi.z) * t
      if (
        count === 0 ||
        (outPoints[0].x - px) ** 2 +
          (outPoints[0].y - py) ** 2 +
          (outPoints[0].z - pz) ** 2 >
          MIN_SEG_LEN_SQ
      ) {
        pushPoint(px, py, pz)
      }
    }
  }

  if (count < 2) return null

  const t0 = outPoints[0].clone().sub(origin).dot(dir)
  const t1 = outPoints[1].clone().sub(origin).dot(dir)
  return t0 <= t1 ? [t0, t1] : [t1, t0]
}

const _ab = new THREE.Vector3()
const _ac = new THREE.Vector3()
const _n1 = new THREE.Vector3()
const _n2 = new THREE.Vector3()
const _dir = new THREE.Vector3()
const _tmpA = [new THREE.Vector3(), new THREE.Vector3()]
const _tmpB = [new THREE.Vector3(), new THREE.Vector3()]

function intersectTrianglePair(
  a0: THREE.Vector3,
  a1: THREE.Vector3,
  a2: THREE.Vector3,
  b0: THREE.Vector3,
  b1: THREE.Vector3,
  b2: THREE.Vector3,
  outSegments: number[]
): void {
  // Normal of triangle A
  _ab.subVectors(a1, a0)
  _ac.subVectors(a2, a0)
  _n1.crossVectors(_ab, _ac)
  const len1Sq = _n1.lengthSq()
  if (len1Sq < 1e-12) return

  // Signed distances of B vertices to plane A
  const db0 = _n1.dot(b0) - _n1.dot(a0)
  const db1 = _n1.dot(b1) - _n1.dot(a0)
  const db2 = _n1.dot(b2) - _n1.dot(a0)
  const invLen1 = 1 / Math.sqrt(len1Sq)
  const ndb0 = db0 * invLen1
  const ndb1 = db1 * invLen1
  const ndb2 = db2 * invLen1

  if (
    (ndb0 > PLANE_EPS && ndb1 > PLANE_EPS && ndb2 > PLANE_EPS) ||
    (ndb0 < -PLANE_EPS && ndb1 < -PLANE_EPS && ndb2 < -PLANE_EPS)
  ) {
    return
  }
  // Skip coplanar triangles
  if (
    Math.abs(ndb0) <= PLANE_EPS &&
    Math.abs(ndb1) <= PLANE_EPS &&
    Math.abs(ndb2) <= PLANE_EPS
  ) {
    return
  }

  // Normal of triangle B
  _ab.subVectors(b1, b0)
  _ac.subVectors(b2, b0)
  _n2.crossVectors(_ab, _ac)
  const len2Sq = _n2.lengthSq()
  if (len2Sq < 1e-12) return

  const invLen2 = 1 / Math.sqrt(len2Sq)
  const dB = _n2.dot(b0)
  const nda0 = (_n2.dot(a0) - dB) * invLen2
  const nda1 = (_n2.dot(a1) - dB) * invLen2
  const nda2 = (_n2.dot(a2) - dB) * invLen2

  if (
    (nda0 > PLANE_EPS && nda1 > PLANE_EPS && nda2 > PLANE_EPS) ||
    (nda0 < -PLANE_EPS && nda1 < -PLANE_EPS && nda2 < -PLANE_EPS)
  ) {
    return
  }

  _dir.crossVectors(_n1, _n2)
  const dirLenSq = _dir.lengthSq()
  if (dirLenSq < 1e-12) return
  _dir.divideScalar(Math.sqrt(dirLenSq))

  // Project relative to a common point near the intersection for numerical stability
  const rangeA = collectPlaneCrossings(
    a0,
    a1,
    a2,
    nda0,
    nda1,
    nda2,
    _dir,
    a0,
    _tmpA
  )
  if (!rangeA) return

  const rangeB = collectPlaneCrossings(
    b0,
    b1,
    b2,
    ndb0,
    ndb1,
    ndb2,
    _dir,
    a0,
    _tmpB
  )
  if (!rangeB) return

  const tStart = Math.max(rangeA[0], rangeB[0])
  const tEnd = Math.min(rangeA[1], rangeB[1])
  if (tEnd - tStart <= 1e-3) return

  // Reconstruct exact endpoints along the intersection line anchored at _tmpA[0]
  const anchorT = _ab.subVectors(_tmpA[0], a0).dot(_dir)
  const p0x = _tmpA[0].x + _dir.x * (tStart - anchorT)
  const p0y = _tmpA[0].y + _dir.y * (tStart - anchorT)
  const p0z = _tmpA[0].z + _dir.z * (tStart - anchorT)
  const p1x = _tmpA[0].x + _dir.x * (tEnd - anchorT)
  const p1y = _tmpA[0].y + _dir.y * (tEnd - anchorT)
  const p1z = _tmpA[0].z + _dir.z * (tEnd - anchorT)

  outSegments.push(p0x, p0y, p0z, p1x, p1y, p1z)
}

/**
 * Computes world-space 3D crease segments where distinct part geometries
 * physically intersect each other (e.g. text sunk into a keychain plate).
 */
export function extractPartIntersectionSegments(
  geometries: THREE.BufferGeometry[]
): Float32Array {
  if (geometries.length < 2) return new Float32Array(0)

  let totalTris = 0
  const boxes: Array<THREE.Box3 | null> = []
  for (const g of geometries) {
    const pos = g.getAttribute("position")
    if (!pos || pos.count < 3) {
      boxes.push(null)
      continue
    }
    totalTris += g.index
      ? Math.floor(g.index.count / 3)
      : Math.floor(pos.count / 3)
    boxes.push(ensureBoundingBox(g))
  }
  if (totalTris > MAX_INTERSECTION_TRIANGLES_TOTAL) {
    return new Float32Array(0)
  }

  const out: number[] = []
  const overlapBox = new THREE.Box3()
  const triBoxA = new THREE.Box3()

  for (let i = 0; i < geometries.length; i++) {
    const boxA = boxes[i]
    if (!boxA) continue
    const bvhA = ensureMeshBvh(geometries[i], 1)
    if (!bvhA) continue

    for (let j = i + 1; j < geometries.length; j++) {
      const boxB = boxes[j]
      if (!boxB || !boxA.intersectsBox(boxB)) continue
      const bvhB = ensureMeshBvh(geometries[j], 1)
      if (!bvhB) continue

      overlapBox.copy(boxA).intersect(boxB).expandByScalar(1e-3)

      bvhA.shapecast({
        intersectsBounds: (box) => box.intersectsBox(overlapBox),
        intersectsTriangle: (triA) => {
          triBoxA.makeEmpty()
          triBoxA.expandByPoint(triA.a)
          triBoxA.expandByPoint(triA.b)
          triBoxA.expandByPoint(triA.c)
          triBoxA.expandByScalar(1e-3)
          if (!triBoxA.intersectsBox(overlapBox)) return false

          bvhB.shapecast({
            intersectsBounds: (box) => box.intersectsBox(triBoxA),
            intersectsTriangle: (triB) => {
              intersectTrianglePair(
                triA.a,
                triA.b,
                triA.c,
                triB.a,
                triB.b,
                triB.c,
                out
              )
              return false
            },
          })
          return false
        },
      })
    }
  }

  return new Float32Array(out)
}
