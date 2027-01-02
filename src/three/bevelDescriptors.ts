import * as THREE from "three"
import type { BevelChainKind, BevelEdgeDescriptor, BevelEdgeSign, Scale3 } from "../types/editor"
import type { BevelClipPlane, BevelEdgeChain, BevelEndpointType, BevelEndWallProfile, BevelSharpSegment, BevelTopology } from "./bevelTopology"
export function classifyChainGeometry(
  points: THREE.Vector3[],
  ordered: Array<{ dir: THREE.Vector3; lengthMm: number }>,
  closed: boolean
): { kind: BevelChainKind; minCurvatureRadiusMm: number } {
  if (!closed && ordered.length === 1) {
    return { kind: "line", minCurvatureRadiusMm: Infinity }
  }

  // Estimate minimum discrete local curvature radius along consecutive segment pairs
  let minRadius = Infinity
  const segCount = ordered.length
  const pairCount = closed ? segCount : segCount - 1
  for (let i = 0; i < pairCount; i++) {
    const a = ordered[i]
    const b = ordered[(i + 1) % segCount]
    const cosTurn = Math.max(-1, Math.min(1, a.dir.dot(b.dir)))
    const turn = Math.acos(cosTurn)
    if (turn > 1e-3) {
      const avgLen = 0.5 * (a.lengthMm + b.lengthMm)
      const r = avgLen / (2 * Math.sin(turn * 0.5))
      if (r < minRadius) minRadius = r
    }
  }

  // Check if planar & circular
  if (points.length >= 4) {
    const centroid = new THREE.Vector3()
    for (const p of points) centroid.add(p)
    centroid.multiplyScalar(1 / points.length)

    // Estimate plane normal from first non-collinear triplet
    const planeNormal = new THREE.Vector3()
    for (let i = 0; i < segCount - 1; i++) {
      const c = new THREE.Vector3().crossVectors(ordered[i].dir, ordered[i + 1].dir)
      if (c.lengthSq() > 1e-6) {
        planeNormal.copy(c).normalize()
        break
      }
    }

    if (planeNormal.lengthSq() > 0.5) {
      let maxPlaneDev = 0
      for (const p of points) {
        const dev = Math.abs(p.clone().sub(centroid).dot(planeNormal))
        if (dev > maxPlaneDev) maxPlaneDev = dev
      }

      if (maxPlaneDev <= 0.08) {
        if (closed && points.length >= 8) {
          let sumR = 0
          for (const p of points) sumR += p.distanceTo(centroid)
          const meanR = sumR / points.length
          let maxRDev = 0
          for (const p of points) {
            const dev = Math.abs(p.distanceTo(centroid) - meanR)
            if (dev > maxRDev) maxRDev = dev
          }
          if (meanR > 0.1 && maxRDev <= Math.max(0.06, meanR * 0.02)) {
            return { kind: "circle", minCurvatureRadiusMm: meanR }
          }
        } else if (!closed && points.length >= 4) {
          // 3-point circle fit on start, mid, end
          const p0 = points[0]
          const pm = points[Math.floor(points.length / 2)]
          const p1 = points[points.length - 1]
          const u = p1.clone().sub(p0)
          const uLen = u.length()
          if (uLen > 0.1) {
            const center = circumcenter3D(p0, pm, p1)
            if (center) {
              const fitR = center.distanceTo(p0)
              let maxRDev = 0
              for (const p of points) {
                const dev = Math.abs(p.distanceTo(center) - fitR)
                if (dev > maxRDev) maxRDev = dev
              }
              if (fitR > 0.1 && maxRDev <= Math.max(0.06, fitR * 0.025)) {
                return { kind: "arc", minCurvatureRadiusMm: fitR }
              }
            }
          }
        }
      }
    }
  }

  return { kind: "curve", minCurvatureRadiusMm: minRadius }
}

function circumcenter3D(
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3
): THREE.Vector3 | null {
  const ab = b.clone().sub(a)
  const ac = c.clone().sub(a)
  const abXac = new THREE.Vector3().crossVectors(ab, ac)
  const denom = 2 * abXac.lengthSq()
  if (denom < 1e-8) return null
  const term1 = new THREE.Vector3().crossVectors(abXac, ab).multiplyScalar(ac.lengthSq())
  const term2 = new THREE.Vector3().crossVectors(ac, abXac).multiplyScalar(ab.lengthSq())
  return a.clone().add(term1.add(term2).divideScalar(denom))
}

function unscalePoint(p: THREE.Vector3, scale: Scale3): [number, number, number] {
  return [
    Math.round((p.x / scale.sx) * 1e4) / 1e4,
    Math.round((p.y / scale.sy) * 1e4) / 1e4,
    Math.round((p.z / scale.sz) * 1e4) / 1e4,
  ]
}

function unscaleNormal(n: THREE.Vector3, scale: Scale3): [number, number, number] {
  const v = new THREE.Vector3(n.x * scale.sx, n.y * scale.sy, n.z * scale.sz)
  if (v.lengthSq() > 1e-12) v.normalize()
  return [
    Math.round(v.x * 1e4) / 1e4,
    Math.round(v.y * 1e4) / 1e4,
    Math.round(v.z * 1e4) / 1e4,
  ]
}

/**
 * Converts a resolved chain in `BevelTopology` into a persistent local-space
 * `BevelEdgeDescriptor` that survives scale changes, Undo/Redo, and reload.
 */
export function chainToDescriptor(
  chain: BevelEdgeChain,
  scale: Scale3
): BevelEdgeDescriptor {
  const mid = new THREE.Vector3()
  if (chain.closed) {
    for (const p of chain.points) mid.add(p)
    mid.multiplyScalar(1 / Math.max(1, chain.points.length))
  } else {
    const midIdx = Math.floor(chain.points.length / 2)
    if (chain.points.length === 2) {
      mid.addVectors(chain.points[0], chain.points[1]).multiplyScalar(0.5)
    } else {
      mid.copy(chain.points[midIdx])
    }
  }
  const avgNL = new THREE.Vector3()
  const avgNR = new THREE.Vector3()
  for (let i = 0; i < chain.segNormalsL.length; i++) {
    avgNL.add(chain.segNormalsL[i])
    avgNR.add(chain.segNormalsR[i])
  }
  if (avgNL.lengthSq() > 1e-8) avgNL.normalize()
  else avgNL.copy(chain.segNormalsL[0] ?? new THREE.Vector3(0, 0, 1))
  if (avgNR.lengthSq() > 1e-8) avgNR.normalize()
  else avgNR.copy(chain.segNormalsR[0] ?? new THREE.Vector3(1, 0, 0))

  return {
    mid: unscalePoint(mid, scale),
    start: unscalePoint(chain.points[0], scale),
    end: unscalePoint(chain.points[chain.points.length - 1], scale),
    normalA: unscaleNormal(avgNL, scale),
    normalB: unscaleNormal(avgNR, scale),
    closed: chain.closed,
    sign: chain.sign,
    kind: chain.kind,
  }
}

/**
 * Converts a single merged segment into a persistent local-space descriptor.
 */
export function segmentToDescriptor(
  seg: BevelSharpSegment,
  scale: Scale3
): BevelEdgeDescriptor {
  const mid = new THREE.Vector3().addVectors(seg.start, seg.end).multiplyScalar(0.5)
  return {
    mid: unscalePoint(mid, scale),
    start: unscalePoint(seg.start, scale),
    end: unscalePoint(seg.end, scale),
    normalA: unscaleNormal(seg.normalL, scale),
    normalB: unscaleNormal(seg.normalR, scale),
    closed: false,
    sign: seg.sign,
    kind: "line",
  }
}

/**
 * Checks whether a pair of face normals `(nL, nR)` in scaled local mm space
 * matches the saved unscaled descriptor normals `(normalA, normalB)` (in either order).
 */
export function normalsMatchDescriptor(
  nL: THREE.Vector3,
  nR: THREE.Vector3,
  desc: BevelEdgeDescriptor,
  scale: Scale3,
  minDot = 0.7
): boolean {
  if (!desc.normalA || !desc.normalB) return true
  const sA = new THREE.Vector3(
    desc.normalA[0] / scale.sx,
    desc.normalA[1] / scale.sy,
    desc.normalA[2] / scale.sz
  )
  const sB = new THREE.Vector3(
    desc.normalB[0] / scale.sx,
    desc.normalB[1] / scale.sy,
    desc.normalB[2] / scale.sz
  )
  if (sA.lengthSq() <= 1e-12 || sB.lengthSq() <= 1e-12) return true
  sA.normalize()
  sB.normalize()
  const direct = nL.dot(sA) >= minDot && nR.dot(sB) >= minDot
  const swapped = nL.dot(sB) >= minDot && nR.dot(sA) >= minDot
  return direct || swapped
}

/**
 * Looser face-normal check for stage-2+ subsegment matching where one adjacent
 * face may already have been beveled while the other stays intact.
 */
export function normalsMatchSubsegment(
  nL: THREE.Vector3,
  nR: THREE.Vector3,
  desc: BevelEdgeDescriptor,
  scale: Scale3
): boolean {
  if (!desc.normalA || !desc.normalB) return true
  if (normalsMatchDescriptor(nL, nR, desc, scale, 0.65)) return true
  const sA = new THREE.Vector3(
    desc.normalA[0] / scale.sx,
    desc.normalA[1] / scale.sy,
    desc.normalA[2] / scale.sz
  )
  const sB = new THREE.Vector3(
    desc.normalB[0] / scale.sx,
    desc.normalB[1] / scale.sy,
    desc.normalB[2] / scale.sz
  )
  if (sA.lengthSq() <= 1e-12 || sB.lengthSq() <= 1e-12) return true
  sA.normalize()
  sB.normalize()
  const dLA = nL.dot(sA), dRB = nR.dot(sB)
  const dLB = nL.dot(sB), dRA = nR.dot(sA)
  const bestPair =
    Math.min(dLA, dRB) >= Math.min(dLB, dRA) ? [dLA, dRB] : [dLB, dRA]
  return Math.max(bestPair[0], bestPair[1]) >= 0.85 && Math.min(bestPair[0], bestPair[1]) >= 0.3
}

function chainAverageNormals(ch: BevelEdgeChain): { avgL: THREE.Vector3; avgR: THREE.Vector3 } {
  const avgL = new THREE.Vector3()
  const avgR = new THREE.Vector3()
  for (let i = 0; i < ch.segNormalsL.length; i++) {
    avgL.add(ch.segNormalsL[i])
    avgR.add(ch.segNormalsR[i])
  }
  if (avgL.lengthSq() > 1e-8) avgL.normalize()
  else avgL.copy(ch.segNormalsL[0] ?? new THREE.Vector3(0, 0, 1))
  if (avgR.lengthSq() > 1e-8) avgR.normalize()
  else avgR.copy(ch.segNormalsR[0] ?? new THREE.Vector3(1, 0, 0))
  return { avgL, avgR }
}

/**
 * Checks whether two open segments are collinear and overlap along their shared
 * infinite line (handles shortened sub-segments, extended super-segments, and
 * partial overlaps). Returns squared perpendicular distance at the overlap
 * midpoint, or `null` if they do not match within `maxPerpDistMm`.
 */
export function matchCollinearSegmentDistSq(
  segStart: THREE.Vector3,
  segEnd: THREE.Vector3,
  targetStart: THREE.Vector3,
  targetEnd: THREE.Vector3,
  maxPerpDistMm = 0.15
): number | null {
  const dx = targetEnd.x - targetStart.x
  const dy = targetEnd.y - targetStart.y
  const dz = targetEnd.z - targetStart.z
  const descLenSq = dx * dx + dy * dy + dz * dz
  if (descLenSq <= 1e-8) return null
  const descLen = Math.sqrt(descLenSq)
  const ux = dx / descLen
  const uy = dy / descLen
  const uz = dz / descLen

  const sx = segEnd.x - segStart.x
  const sy = segEnd.y - segStart.y
  const sz = segEnd.z - segStart.z
  const segLenSq = sx * sx + sy * sy + sz * sz
  if (segLenSq <= 1e-12) return null
  const segLen = Math.sqrt(segLenSq)

  if (Math.abs((sx * ux + sy * uy + sz * uz) / segLen) < 0.95) return null

  const p0 =
    (segStart.x - targetStart.x) * ux +
    (segStart.y - targetStart.y) * uy +
    (segStart.z - targetStart.z) * uz
  const p1 =
    (segEnd.x - targetStart.x) * ux +
    (segEnd.y - targetStart.y) * uy +
    (segEnd.z - targetStart.z) * uz

  const ovStart = Math.max(0, Math.min(p0, p1))
  const ovEnd = Math.min(descLen, Math.max(p0, p1))
  const overlap = ovEnd - ovStart
  const minOverlap = Math.min(0.1, descLen * 0.25, segLen * 0.25)
  if (overlap <= minOverlap) return null

  const ovMid = 0.5 * (ovStart + ovEnd)
  const span = p1 - p0
  const tSeg =
    Math.abs(span) > 1e-8
      ? Math.max(0, Math.min(1, (ovMid - p0) / span))
      : 0.5

  const rx = segStart.x + tSeg * sx - (targetStart.x + ovMid * ux)
  const ry = segStart.y + tSeg * sy - (targetStart.y + ovMid * uy)
  const rz = segStart.z + tSeg * sz - (targetStart.z + ovMid * uz)
  const distSq = rx * rx + ry * ry + rz * rz
  return distSq < maxPerpDistMm * maxPerpDistMm ? distSq : null
}

function minDistSqPointToClosedPolyline(
  pt: THREE.Vector3,
  pts: THREE.Vector3[]
): number {
  const n = pts.length
  if (n === 0) return Infinity
  if (n === 1) return pt.distanceToSquared(pts[0])
  let best = Infinity
  for (let i = 0; i < n; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % n]
    const abx = b.x - a.x
    const aby = b.y - a.y
    const abz = b.z - a.z
    const abLenSq = abx * abx + aby * aby + abz * abz
    let t = 0
    if (abLenSq > 1e-12) {
      t =
        ((pt.x - a.x) * abx + (pt.y - a.y) * aby + (pt.z - a.z) * abz) /
        abLenSq
      if (t < 0) t = 0
      else if (t > 1) t = 1
    }
    const dx = pt.x - (a.x + abx * t)
    const dy = pt.y - (a.y + aby * t)
    const dz = pt.z - (a.z + abz * t)
    const dSq = dx * dx + dy * dy + dz * dz
    if (dSq < best) best = dSq
  }
  return best
}

/**
 * Matches a saved `BevelEdgeDescriptor` back to either a chain or a single segment
 * in `topology`. Returns `{ kind: "chain", chain }` or `{ kind: "segment", segment }`.
 */
export function resolveEdgeDescriptor(
  topology: BevelTopology,
  desc: BevelEdgeDescriptor,
  allowSubsegmentMatch = false
):
  | { target: "chain"; chain: BevelEdgeChain }
  | { target: "segment"; segment: BevelSharpSegment }
  | null {
  const { sx, sy, sz } = topology.scale
  const targetMid = new THREE.Vector3(desc.mid[0] * sx, desc.mid[1] * sy, desc.mid[2] * sz)
  const targetStart = new THREE.Vector3(desc.start[0] * sx, desc.start[1] * sy, desc.start[2] * sz)
  const targetEnd = new THREE.Vector3(desc.end[0] * sx, desc.end[1] * sy, desc.end[2] * sz)
  const hasDistinctStart = targetStart.distanceToSquared(targetMid) > 1e-6

  const tolSq = 0.25 * 0.25 // 0.25 mm tolerance in scaled space

  // 1. Try matching a full chain first (preferring face-normal agreement)
  let bestChain: BevelEdgeChain | null = null
  let bestChainDistSq = tolSq
  let bestChainFallback: BevelEdgeChain | null = null
  let bestChainFallbackDistSq = tolSq
  for (const ch of topology.chains) {
    if (ch.closed !== desc.closed) continue
    if (ch.sign !== desc.sign) continue
    let dMatch: number
    if (ch.closed) {
      const mid = new THREE.Vector3()
      for (const p of ch.points) mid.add(p)
      mid.multiplyScalar(1 / Math.max(1, ch.points.length))
      const dMid = mid.distanceToSquared(targetMid)
      const dLoop = hasDistinctStart
        ? minDistSqPointToClosedPolyline(targetStart, ch.points)
        : 0
      dMatch = Math.max(dMid, dLoop)
    } else {
      const p0 = ch.points[0]
      const p1 = ch.points[ch.points.length - 1]
      const dFwd = Math.max(p0.distanceToSquared(targetStart), p1.distanceToSquared(targetEnd))
      const dRev = Math.max(p0.distanceToSquared(targetEnd), p1.distanceToSquared(targetStart))
      const dEnd = Math.min(dFwd, dRev)
      // Include midpoint distance so open chains sharing endpoints (e.g. inner vs outer arcs)
      // are disambiguated properly.
      const mid =
        ch.points.length === 2
          ? new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5)
          : ch.points[Math.floor(ch.points.length / 2)]
      const dMid = mid.distanceToSquared(targetMid)
      dMatch = Math.max(dEnd, dMid)
    }
    if (dMatch >= Math.max(bestChainDistSq, bestChainFallbackDistSq)) continue
    const { avgL, avgR } = chainAverageNormals(ch)
    if (normalsMatchDescriptor(avgL, avgR, desc, topology.scale, 0.7)) {
      if (dMatch < bestChainDistSq) {
        bestChainDistSq = dMatch
        bestChain = ch
      }
    } else if (normalsMatchDescriptor(avgL, avgR, desc, topology.scale, 0.5)) {
      if (dMatch < bestChainFallbackDistSq) {
        bestChainFallbackDistSq = dMatch
        bestChainFallback = ch
      }
    }
  }
  if (bestChain) return { target: "chain", chain: bestChain }
  if (bestChainFallback) return { target: "chain", chain: bestChainFallback }

  // 2. Fallback: match a single segment (when user selected with "edge" scope)
  if (!desc.closed) {
    let bestSeg: BevelSharpSegment | null = null
    let bestSegDistSq = tolSq
    let bestSegFallback: BevelSharpSegment | null = null
    let bestSegFallbackDistSq = tolSq
    for (const seg of topology.segments) {
      if (seg.sign !== desc.sign) continue
      const dFwd = Math.max(
        seg.start.distanceToSquared(targetStart),
        seg.end.distanceToSquared(targetEnd)
      )
      const dRev = Math.max(
        seg.start.distanceToSquared(targetEnd),
        seg.end.distanceToSquared(targetStart)
      )
      const dEnd = Math.min(dFwd, dRev)
      if (dEnd >= Math.max(bestSegDistSq, bestSegFallbackDistSq)) continue
      if (normalsMatchDescriptor(seg.normalL, seg.normalR, desc, topology.scale, 0.7)) {
        if (dEnd < bestSegDistSq) {
          bestSegDistSq = dEnd
          bestSeg = seg
        }
      } else if (normalsMatchDescriptor(seg.normalL, seg.normalR, desc, topology.scale, 0.5)) {
        if (dEnd < bestSegFallbackDistSq) {
          bestSegFallbackDistSq = dEnd
          bestSegFallback = seg
        }
      }
    }
    if (bestSeg) return { target: "segment", segment: bestSeg }
    if (bestSegFallback) return { target: "segment", segment: bestSegFallback }
  }

  // 3. Sequential-stage fallback: match a shortened/extended/merged edge on a derived mesh
  if (allowSubsegmentMatch && !desc.closed) {
    let bestSeg: BevelSharpSegment | null = null
    let bestDistSq = 0.15 * 0.15

    for (const seg of topology.segments) {
      if (seg.sign !== desc.sign || seg.lengthMm <= 0.05) continue
      if (!normalsMatchSubsegment(seg.normalL, seg.normalR, desc, topology.scale)) {
        continue
      }
      const dSq = matchCollinearSegmentDistSq(
        seg.start,
        seg.end,
        targetStart,
        targetEnd
      )
      if (dSq !== null && dSq < bestDistSq) {
        bestDistSq = dSq
        bestSeg = seg
      }
    }
    if (bestSeg) {
      const parent = topology.chainMap.get(bestSeg.chainId)
      if (parent) return { target: "chain", chain: parent }
      return { target: "segment", segment: bestSeg }
    }
  }

  // 4. Sequential-stage fallback for closed loops whose centroid slightly shifted after stage 1
  if (allowSubsegmentMatch && desc.closed) {
    const maxShift = 2.0
    const maxShiftSq = maxShift * maxShift
    let bestClosed: BevelEdgeChain | null = null
    let bestClosedScore = maxShiftSq
    for (const ch of topology.chains) {
      if (!ch.closed || ch.sign !== desc.sign) continue
      const { avgL, avgR } = chainAverageNormals(ch)
      if (!normalsMatchDescriptor(avgL, avgR, desc, topology.scale, 0.7)) continue
      const mid = new THREE.Vector3()
      for (const p of ch.points) mid.add(p)
      mid.multiplyScalar(1 / Math.max(1, ch.points.length))
      const dMid = mid.distanceToSquared(targetMid)
      const dLoop = hasDistinctStart
        ? minDistSqPointToClosedPolyline(targetStart, ch.points)
        : 0
      const dSq = Math.max(dMid, dLoop)
      if (dSq < bestClosedScore) {
        bestClosedScore = dSq
        bestClosed = ch
      }
    }
    if (bestClosed) return { target: "chain", chain: bestClosed }
  }

  return null
}

/**
 * Wraps a single `BevelSharpSegment` as a 1-segment `BevelEdgeChain` so both
 * chains and single segments run through the exact same preview & CSG pipeline.
 */
export function segmentAsChain(
  seg: BevelSharpSegment,
  topology: BevelTopology
): BevelEdgeChain {
  const parent = topology.chainMap.get(seg.chainId)
  const pFirst = parent && !parent.closed ? parent.vertexIds[0] : -1
  const pLast =
    parent && !parent.closed ? parent.vertexIds[parent.vertexIds.length - 1] : -1

  let startEndType: BevelEndpointType = "wall"
  let endEndType: BevelEndpointType = "wall"
  let startSlopeRatio = 0
  let endSlopeRatio = 0
  let startWallProfile: BevelEndWallProfile | undefined
  let endWallProfile: BevelEndWallProfile | undefined
  let startClipPlanes: BevelClipPlane[] | undefined
  let endClipPlanes: BevelClipPlane[] | undefined

  if (parent) {
    if (seg.vStart === pFirst) {
      startEndType = parent.startEndType
      startSlopeRatio = parent.startSlopeRatio ?? 0
      startWallProfile = parent.startWallProfile
      startClipPlanes = parent.startClipPlanes
    } else if (seg.vStart === pLast) {
      startEndType = parent.endEndType
      startSlopeRatio = parent.endSlopeRatio ?? 0
      startWallProfile = parent.endWallProfile
      startClipPlanes = parent.endClipPlanes
    }
    if (seg.vEnd === pLast) {
      endEndType = parent.endEndType
      endSlopeRatio = parent.endSlopeRatio ?? 0
      endWallProfile = parent.endWallProfile
      endClipPlanes = parent.endClipPlanes
    } else if (seg.vEnd === pFirst) {
      endEndType = parent.startEndType
      endSlopeRatio = parent.startSlopeRatio ?? 0
      endWallProfile = parent.startWallProfile
      endClipPlanes = parent.startClipPlanes
    }
  } else {
    startEndType = "free"
    endEndType = "free"
  }

  return {
    id: seg.id,
    kind: "line",
    sign: seg.sign,
    closed: false,
    vertexIds: [seg.vStart, seg.vEnd],
    points: [seg.start.clone(), seg.end.clone()],
    segNormalsL: [seg.normalL.clone()],
    segNormalsR: [seg.normalR.clone()],
    segTriL: [seg.triL],
    segTriR: [seg.triR],
    segmentIds: [seg.id],
    totalLengthMm: seg.lengthMm,
    minCurvatureRadiusMm: Infinity,
    maxSafeSizeMm: Infinity,
    startEndType,
    endEndType,
    startSlopeRatio,
    endSlopeRatio,
    startWallProfile,
    endWallProfile,
    startClipPlanes,
    endClipPlanes,
    lateralClipPlanes: parent?.lateralClipPlanes,
    concaveClipPlanes: parent?.concaveClipPlanes,
  }
}
