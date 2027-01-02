import * as THREE from "three"

/**
 * Canonicalizes a cut normal with a tight tiebreak band (~3 deg from vertical)
 * so Line Cut, Curve Cut, and Cut Connectors always agree on which side is
 * +normal (gray/discarded by default) vs -normal (blue/kept by default).
 */
export function canonicalizeCutNormal(normal: THREE.Vector3): THREE.Vector3 {
  const n = normal.clone()
  if (n.lengthSq() < 1e-10) return new THREE.Vector3(0, 0, 1)
  n.normalize()
  if (Math.abs(n.z) > 0.05) {
    if (n.z < 0) n.negate()
  } else if (Math.abs(n.y) > 0.05) {
    if (n.y < 0) n.negate()
  } else if (n.x < 0) {
    n.negate()
  }
  return n
}

/**
 * Computes the area-weighted surface centroid of a geometry's actual triangles.
 * Unlike bounding-box center, this never jumps to the wrong side on concave
 * U/V-shaped pieces produced by bent cuts.
 */
export function computeGeometryCentroid(geom: THREE.BufferGeometry): THREE.Vector3 {
  const pos = geom.getAttribute("position")
  const out = new THREE.Vector3()
  if (!pos || pos.count < 3) {
    geom.computeBoundingBox()
    if (geom.boundingBox && !geom.boundingBox.isEmpty()) {
      geom.boundingBox.getCenter(out)
    }
    return out
  }

  const idx = geom.index
  const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3)
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const cross = new THREE.Vector3()
  let totalArea = 0

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
    a.fromBufferAttribute(pos, i0)
    b.fromBufferAttribute(pos, i1)
    c.fromBufferAttribute(pos, i2)
    ab.subVectors(b, a)
    ac.subVectors(c, a)
    const area2 = cross.crossVectors(ab, ac).length()
    if (area2 <= 1e-12) continue
    totalArea += area2
    out.x += (a.x + b.x + c.x) * (area2 / 3)
    out.y += (a.y + b.y + c.y) * (area2 / 3)
    out.z += (a.z + b.z + c.z) * (area2 / 3)
  }

  if (totalArea <= 1e-10) {
    geom.computeBoundingBox()
    if (geom.boundingBox && !geom.boundingBox.isEmpty()) {
      geom.boundingBox.getCenter(out)
    } else {
      out.set(0, 0, 0)
    }
    return out
  }
  return out.divideScalar(totalArea)
}

/**
 * Classifies cut pieces along a canonical cut normal using each piece's actual
 * area-weighted centroid.
 * - For 1 piece (e.g. Delete Cut survivor): compares directly against 0.
 * - For 2 pieces: splits around their midpoint projection so one is always
 *   positive (+normal / gray) and one is always negative (-normal / blue) —
 *   impossible for bent cuts to flip colors via a smallest-volume fallback.
 * - For 3+ pieces: classifies against 0 (preserving multi-limb grouping like
 *   torso vs 2 legs); if all land on one side, splits around (min + max) / 2.
 */
export function classifyCutPiecesByNormal(
  parts: THREE.BufferGeometry[],
  origin: THREE.Vector3,
  canonicalNormal: THREE.Vector3,
  invertDeleteSide: boolean,
  offsets?: THREE.Vector3[]
): { isPositive: boolean[]; discardMask: boolean[] } {
  const count = parts.length
  if (count === 0) return { isPositive: [], discardMask: [] }

  const projs = new Array<number>(count)
  for (let i = 0; i < count; i++) {
    const centroid = computeGeometryCentroid(parts[i])
    if (offsets && offsets[i]) centroid.add(offsets[i])
    projs[i] = centroid.sub(origin).dot(canonicalNormal)
  }

  let isPositive: boolean[]
  if (count === 1) {
    isPositive = [projs[0] >= 0]
  } else if (count === 2) {
    const mid = (projs[0] + projs[1]) * 0.5
    isPositive = [projs[0] >= mid, projs[1] >= mid]
    if (isPositive[0] === isPositive[1]) {
      isPositive = [projs[0] >= projs[1], projs[1] > projs[0]]
    }
  } else {
    isPositive = projs.map((p) => p >= 0)
    const hasPos = isPositive.some(Boolean)
    const hasNeg = isPositive.some((v) => !v)
    if (!hasPos || !hasNeg) {
      let minP = Infinity
      let maxP = -Infinity
      for (const p of projs) {
        if (p < minP) minP = p
        if (p > maxP) maxP = p
      }
      const mid = (minP + maxP) * 0.5
      isPositive = projs.map((p) => p >= mid)
    }
  }

  const discardMask = isPositive.map((p) => (invertDeleteSide ? !p : p))
  return { isPositive, discardMask }
}
