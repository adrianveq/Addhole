export interface BoundaryEdge {
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
  n1x: number
  n1y: number
  n1z: number
  /** Precomputed min/max bounds for fast overlap rejection */
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
}

const SEAM_TOL = 0.05
const SEAM_TOL_SQ = SEAM_TOL * SEAM_TOL

function pointToSegmentDistSq(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number
): number {
  const dx = bx - ax
  const dy = by - ay
  const dz = bz - az
  const lenSq = dx * dx + dy * dy + dz * dz
  if (lenSq < 1e-12) {
    const ex = px - ax
    const ey = py - ay
    const ez = pz - az
    return ex * ex + ey * ey + ez * ez
  }
  let t = ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / lenSq
  if (t < 0) t = 0
  else if (t > 1) t = 1
  const cx = ax + dx * t - px
  const cy = ay + dy * t - py
  const cz = az + dz * t - pz
  return cx * cx + cy * cy + cz * cz
}

/**
 * Checks whether two collinear/overlapping boundary edges share a seam (twins
 * or T-junctions) regardless of the angle between their face normals.
 */
function areEdgesCollinearSeam(a: BoundaryEdge, b: BoundaryEdge): boolean {
  // Fast AABB rejection
  if (
    a.maxX + SEAM_TOL < b.minX ||
    b.maxX + SEAM_TOL < a.minX ||
    a.maxY + SEAM_TOL < b.minY ||
    b.maxY + SEAM_TOL < a.minY ||
    a.maxZ + SEAM_TOL < b.minZ ||
    b.maxZ + SEAM_TOL < a.minZ
  ) {
    return false
  }

  // Check if the shorter edge lies along the longer edge (handles twins & T-junctions)
  const lenASq = (a.bx - a.ax) ** 2 + (a.by - a.ay) ** 2 + (a.bz - a.az) ** 2
  const lenBSq = (b.bx - b.ax) ** 2 + (b.by - b.ay) ** 2 + (b.bz - b.az) ** 2
  const shortE = lenASq <= lenBSq ? a : b
  const longE = lenASq <= lenBSq ? b : a

  const d1 = pointToSegmentDistSq(
    shortE.ax,
    shortE.ay,
    shortE.az,
    longE.ax,
    longE.ay,
    longE.az,
    longE.bx,
    longE.by,
    longE.bz
  )
  if (d1 > SEAM_TOL_SQ) return false

  const d2 = pointToSegmentDistSq(
    shortE.bx,
    shortE.by,
    shortE.bz,
    longE.ax,
    longE.ay,
    longE.az,
    longE.bx,
    longE.by,
    longE.bz
  )
  return d2 <= SEAM_TOL_SQ
}

function areEdgesSmoothSeam(a: BoundaryEdge, b: BoundaryEdge, cosThreshold: number): boolean {
  if (!areEdgesCollinearSeam(a, b)) return false
  // Must be smoothly continuous across the seam (normals within threshold angle)
  const dot = a.n1x * b.n1x + a.n1y * b.n1y + a.n1z * b.n1z
  return dot >= cosThreshold
}

/**
 * Classifies `count === 1` boundary edges from CSG/quantization seams:
 * - If a boundary edge overlaps another collinear boundary edge (twin or T-junction)
 *   whose face normal is within `cosThreshold`, it is a smooth seam (suppressed from hard lines).
 * - Otherwise it stays a hard boundary edge.
 */
export function filterSmoothBoundarySeams(
  boundaries: BoundaryEdge[],
  cosThreshold: number
): { hard: BoundaryEdge[]; smoothPairs: Array<[BoundaryEdge, BoundaryEdge]> } {
  const n = boundaries.length
  if (n === 0) return { hard: [], smoothPairs: [] }
  if (n > 2000) return { hard: boundaries, smoothPairs: [] }

  const suppressed = new Uint8Array(n)
  const smoothPairs: Array<[BoundaryEdge, BoundaryEdge]> = []

  for (let i = 0; i < n; i++) {
    const a = boundaries[i]
    for (let j = i + 1; j < n; j++) {
      const b = boundaries[j]
      if (areEdgesSmoothSeam(a, b, cosThreshold)) {
        suppressed[i] = 1
        suppressed[j] = 1
        smoothPairs.push([a, b])
      }
    }
  }

  const hard: BoundaryEdge[] = []
  for (let i = 0; i < n; i++) {
    if (!suppressed[i]) hard.push(boundaries[i])
  }
  return { hard, smoothPairs }
}

/**
 * Technical-drawing boundary classifier:
 * - Smooth collinear pairs (twins / T-junctions) go to `smoothPairs` (silhouette-only).
 * - Sharp collinear pairs (unwelded real creases) stay in `hard`.
 * - Isolated unpaired boundary edges (coplanar T-junctions or leftover sliver edges)
 *   are dropped; outer silhouettes and depth jumps are handled by the silhouette pass.
 */
export function filterDrawingBoundaryEdges(
  boundaries: BoundaryEdge[],
  cosThreshold: number
): { hard: BoundaryEdge[]; smoothPairs: Array<[BoundaryEdge, BoundaryEdge]> } {
  const n = boundaries.length
  if (n === 0 || n > 2000) return { hard: [], smoothPairs: [] }

  const isSharp = new Uint8Array(n)
  const isSmooth = new Uint8Array(n)
  const smoothPairs: Array<[BoundaryEdge, BoundaryEdge]> = []

  for (let i = 0; i < n; i++) {
    const a = boundaries[i]
    for (let j = i + 1; j < n; j++) {
      const b = boundaries[j]
      if (!areEdgesCollinearSeam(a, b)) continue
      const dot = a.n1x * b.n1x + a.n1y * b.n1y + a.n1z * b.n1z
      if (dot >= cosThreshold) {
        isSmooth[i] = 1
        isSmooth[j] = 1
        smoothPairs.push([a, b])
      } else {
        isSharp[i] = 1
        isSharp[j] = 1
      }
    }
  }

  const hard: BoundaryEdge[] = []
  for (let i = 0; i < n; i++) {
    if (isSharp[i] && !isSmooth[i]) hard.push(boundaries[i])
  }
  return { hard, smoothPairs }
}
