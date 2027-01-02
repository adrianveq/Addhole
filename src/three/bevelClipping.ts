import * as THREE from "three"
import type { BevelProfile } from "../types/editor"
import type { DeletableManifold, ManifoldApi, ManifoldInstance } from "./manifoldTypes"
import { dedupeClipPlanes, type BevelClipPlane, type BevelEdgeChain, type BevelEndWallProfile } from "./bevelTopology"

const MITER_LIMIT = 2.2

function clampNum(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

export interface ResolvedSweepChain {
  entryId: string
  profile: BevelProfile
  sizeMm: number
  chain: BevelEdgeChain
}

export function cloneWallProfile(p?: BevelEndWallProfile): BevelEndWallProfile | undefined {
  if (!p) return undefined
  return {
    origin: p.origin.clone(),
    outDir: p.outDir.clone(),
    downDir: p.downDir.clone(),
    extrudeDir: p.extrudeDir.clone(),
    points2D: p.points2D.map(([x, y]) => [x, y]),
  }
}

/**
 * Builds an extruded watertight guard solid behind a curved/sloped end wall
 * so `Manifold.difference(cutter, guard)` trims the bevel cutter flush against
 * the exact wall profile while keeping a clean full-depth corner on the continuing face.
 */
export function buildEndWallGuardManifold(
  manifoldApi: ManifoldApi,
  profile: BevelEndWallProfile,
  sizeMm: number
): ManifoldInstance | null {
  const { Manifold, Mesh } = manifoldApi
  const maxY = sizeMm + 2.0
  const kept: Array<[number, number]> = []
  for (const pt of profile.points2D) {
    kept.push(pt)
    if (pt[1] >= maxY && kept.length >= 2) break
  }
  if (kept.length < 2) return null

  const yTop = -4.0
  const lastPt = kept[kept.length - 1]
  const yBot = Math.max(sizeMm + 6.0, lastPt[1] + 4.0)
  let maxX2 = 0
  for (const [x2] of kept) {
    if (x2 > maxX2) maxX2 = x2
  }
  const xBack = maxX2 + sizeMm + 8.0

  const rawPts: Array<[number, number]> = [
    [0, yTop],
    ...kept,
    [lastPt[0], yBot],
    [xBack, yBot],
    [xBack, yTop],
  ]
  const pts2D: Array<[number, number]> = []
  for (const p of rawPts) {
    const prev = pts2D[pts2D.length - 1]
    if (!prev || Math.hypot(p[0] - prev[0], p[1] - prev[1]) > 1e-4) {
      pts2D.push(p)
    }
  }
  if (
    pts2D.length >= 2 &&
    Math.hypot(
      pts2D[0][0] - pts2D[pts2D.length - 1][0],
      pts2D[0][1] - pts2D[pts2D.length - 1][1]
    ) <= 1e-4
  ) {
    pts2D.pop()
  }
  const n = pts2D.length
  if (n < 3) return null

  const contour = pts2D.map(([x, y]) => new THREE.Vector2(x, y))
  const capTris = THREE.ShapeUtils.triangulateShape(contour, [])
  if (capTris.length === 0) return null

  const zLo = -(sizeMm * 2 + 8.0)
  const zHi = sizeMm * 2 + 8.0
  const { origin, outDir, downDir, extrudeDir } = profile
  const vertProperties = new Float32Array(n * 2 * 3)
  for (let i = 0; i < n; i++) {
    const [x2, y2] = pts2D[i]
    const bx = origin.x + outDir.x * x2 + downDir.x * y2
    const by = origin.y + outDir.y * x2 + downDir.y * y2
    const bz = origin.z + outDir.z * x2 + downDir.z * y2
    const loOff = i * 3
    vertProperties[loOff] = bx + extrudeDir.x * zLo
    vertProperties[loOff + 1] = by + extrudeDir.y * zLo
    vertProperties[loOff + 2] = bz + extrudeDir.z * zLo
    const hiOff = (i + n) * 3
    vertProperties[hiOff] = bx + extrudeDir.x * zHi
    vertProperties[hiOff + 1] = by + extrudeDir.y * zHi
    vertProperties[hiOff + 2] = bz + extrudeDir.z * zHi
  }

  const tris: number[] = []
  for (const [a, b, c] of capTris) {
    tris.push(a, b, c)
    tris.push(a + n, c + n, b + n)
  }
  for (let i = 0; i < n; i++) {
    const next = (i + 1) % n
    tris.push(i, next, next + n)
    tris.push(i, next + n, i + n)
  }

  let signedSixVol = 0
  for (let i = 0; i < tris.length; i += 3) {
    const ia = tris[i] * 3
    const ib = tris[i + 1] * 3
    const ic = tris[i + 2] * 3
    const ax = vertProperties[ia], ay = vertProperties[ia + 1], az = vertProperties[ia + 2]
    const bx = vertProperties[ib], by = vertProperties[ib + 1], bz = vertProperties[ib + 2]
    const cx = vertProperties[ic], cy = vertProperties[ic + 1], cz = vertProperties[ic + 2]
    signedSixVol +=
      ax * (by * cz - bz * cy) +
      ay * (bz * cx - bx * cz) +
      az * (bx * cy - by * cx)
  }
  if (Math.abs(signedSixVol) < 1e-6) return null
  const triVerts = Uint32Array.from(tris)
  if (signedSixVol < 0) {
    for (let i = 0; i < triVerts.length; i += 3) {
      const tmp = triVerts[i + 1]
      triVerts[i + 1] = triVerts[i + 2]
      triVerts[i + 2] = tmp
    }
  }

  try {
    const mesh = new Mesh({ numProp: 3, vertProperties, triVerts })
    const m = new Manifold(mesh)
    if (m.status() === "NoError" && m.volume() > 1e-6) return m
    m.delete()
    mesh.merge()
    const m2 = new Manifold(mesh)
    if (m2.status() === "NoError" && m2.volume() > 1e-6) return m2
    m2.delete()
  } catch {
    return null
  }
  return null
}

export function computeEndpointOverhang(
  chain: BevelEdgeChain,
  sizeMm: number,
  end: "start" | "end",
  includeEndOverhang: boolean,
  hasPartnerAtEnd = false
): number {
  if (!includeEndOverhang) return 0
  if (chain.sign !== "convex") {
    const endType = end === "start" ? chain.startEndType : chain.endEndType
    const slopeRatio =
      end === "start" ? (chain.startSlopeRatio ?? 0) : (chain.endSlopeRatio ?? 0)
    if (endType === "free") {
      const clipPlanes =
        end === "start" ? chain.startClipPlanes : chain.endClipPlanes
      if (slopeRatio > 0 && clipPlanes && clipPlanes.length > 0) {
        return Math.min(sizeMm * slopeRatio + 0.15, sizeMm * 3.0 + 0.15)
      }
      return 0
    }
    const base = clampNum(sizeMm * 0.02, 0.02, 0.06)
    if (slopeRatio <= 0) return base
    return Math.max(
      base,
      Math.min(sizeMm * slopeRatio + 0.15, Math.max(base, sizeMm * 3.0 + 0.15))
    )
  }
  const endType = end === "start" ? chain.startEndType : chain.endEndType
  if (endType !== "free") {
    if (!hasPartnerAtEnd) {
      const wallProfile = end === "start" ? chain.startWallProfile : chain.endWallProfile
      if (wallProfile) {
        let maxRecede = 0
        for (const [x2, y2] of wallProfile.points2D) {
          if (y2 <= sizeMm + 1.5 && x2 > maxRecede) maxRecede = x2
        }
        return maxRecede + 0.25
      }
    }
    return 0
  }
  const slopeRatio =
    end === "start" ? (chain.startSlopeRatio ?? 0) : (chain.endSlopeRatio ?? 0)
  if (slopeRatio > 0) {
    return Math.min(sizeMm * slopeRatio + 0.25, sizeMm * 3.0 + 0.25)
  }
  if (hasPartnerAtEnd) {
    return clampNum(sizeMm * 0.55, 0.12, 8.0)
  }
  // Lone perpendicular free endpoint: minimal coplanar clearance only (zero overshoot).
  return clampNum(sizeMm * 0.03, 0.04, 0.12)
}

export function clipPolylineToHalfSpace(
  pts: THREE.Vector3[],
  normal: THREE.Vector3,
  originOffset: number
): THREE.Vector3[] {
  if (pts.length < 2) return pts
  const dists = pts.map((p) => p.dot(normal) - originOffset)
  let anyOut = false
  let anyIn = false
  for (const d of dists) {
    if (d > 1e-5) anyOut = true
    else anyIn = true
  }
  if (!anyOut) return pts
  if (!anyIn) return []
  const out: THREE.Vector3[] = []
  for (let i = 0; i < pts.length; i++) {
    const dCur = dists[i]
    const pCur = pts[i]
    if (dCur <= 1e-5) {
      out.push(pCur)
    }
    if (i + 1 < pts.length) {
      const dNext = dists[i + 1]
      const pNext = pts[i + 1]
      const curIn = dCur <= 1e-5
      const nextIn = dNext <= 1e-5
      if (curIn !== nextIn) {
        const denom = dCur - dNext
        const t = Math.abs(denom) > 1e-12 ? clampNum(dCur / denom, 0, 1) : 0.5
        out.push(pCur.clone().lerp(pNext, t))
      }
    }
  }
  return out
}

export function clipRibbonRingsToPlanes(
  ribbonRings: THREE.Vector3[][],
  planes?: Array<{ normal: THREE.Vector3; originOffset: number }>
): THREE.Vector3[][] {
  if (!planes || planes.length === 0 || ribbonRings.length === 0) return ribbonRings
  const clipped: THREE.Vector3[][] = []
  // Check if any ring actually exceeds a plane
  let needsClip = false
  for (const ring of ribbonRings) {
    for (const p of ring) {
      for (const pl of planes) {
        if (p.dot(pl.normal) > pl.originOffset + 1e-4) {
          needsClip = true
          break
        }
      }
      if (needsClip) break
    }
    if (needsClip) break
  }
  if (!needsClip) return ribbonRings

  for (const ring of ribbonRings) {
    let cur = ring
    for (const pl of planes) {
      cur = clipPolylineToHalfSpace(cur, pl.normal, pl.originOffset)
      if (cur.length < 2) break
    }
    clipped.push(cur)
  }
  // Resample all rings to a uniform vertex count so quad bridging stays valid
  const targetLen = ribbonRings[0].length
  if (targetLen < 2) return ribbonRings
  return clipped.map((ring) => {
    if (ring.length === targetLen) return ring
    if (ring.length < 2) return []
    const resampled: THREE.Vector3[] = []
    const cum: number[] = [0]
    for (let i = 1; i < ring.length; i++) {
      cum.push(cum[i - 1] + ring[i].distanceTo(ring[i - 1]))
    }
    const total = cum[cum.length - 1]
    if (total <= 1e-8) return []
    for (let j = 0; j < targetLen; j++) {
      const targetD = (j / (targetLen - 1)) * total
      let idx = 0
      while (idx + 1 < cum.length - 1 && cum[idx + 1] < targetD) idx++
      const segLen = Math.max(1e-10, cum[idx + 1] - cum[idx])
      const t = clampNum((targetD - cum[idx]) / segLen, 0, 1)
      resampled.push(ring[idx].clone().lerp(ring[idx + 1], t))
    }
    return resampled
  })
}

export function getValidRibbonBounds(ribbonRings: THREE.Vector3[][]): {
  ribLen: number
  firstValid: number
  lastValid: number
} {
  let ribLen = 0
  let firstValid = -1
  let lastValid = -1
  for (let i = 0; i < ribbonRings.length; i++) {
    const r = ribbonRings[i]
    if (r && r.length >= 2) {
      if (firstValid === -1) {
        firstValid = i
        ribLen = r.length
      }
      lastValid = i
    }
  }
  return { ribLen, firstValid, lastValid }
}

export function cloneClipPlanes(planes?: BevelClipPlane[]): BevelClipPlane[] | undefined {
  if (!planes || planes.length === 0) return undefined
  return planes.map((pl) => ({
    normal: pl.normal.clone(),
    originOffset: pl.originOffset,
  }))
}

export function mergeLateralClipPlanes(
  planesA: BevelClipPlane[] | undefined,
  ptsA: THREE.Vector3[],
  planesB: BevelClipPlane[] | undefined,
  ptsB: THREE.Vector3[]
): BevelClipPlane[] | undefined {
  const kept: BevelClipPlane[] = []
  const doesntSlice = (pl: BevelClipPlane, pts: THREE.Vector3[]) => {
    for (const p of pts) {
      if (p.dot(pl.normal) > pl.originOffset + 1e-2) return false
    }
    return true
  }
  if (planesA) {
    for (const pa of planesA) {
      if (doesntSlice(pa, ptsB)) kept.push(pa)
    }
  }
  if (planesB) {
    for (const pb of planesB) {
      if (doesntSlice(pb, ptsA)) kept.push(pb)
    }
  }
  const deduped = dedupeClipPlanes(kept)
  return deduped.length > 0 ? deduped : undefined
}

export function syncConcaveClipPlanesField(chain: BevelEdgeChain): void {
  if (chain.sign !== "concave") {
    chain.concaveClipPlanes = undefined
    return
  }
  const all = dedupeClipPlanes([
    ...(chain.lateralClipPlanes ?? []),
    ...(chain.closed ? [] : chain.startClipPlanes ?? []),
    ...(chain.closed ? [] : chain.endClipPlanes ?? []),
  ])
  chain.concaveClipPlanes = all.length > 0 ? all : undefined
}

export function buildOpenEndpointMap(
  items: ResolvedSweepChain[]
): Map<number, ResolvedSweepChain[]> {
  const map = new Map<number, ResolvedSweepChain[]>()
  for (const item of items) {
    if (item.chain.closed || item.chain.vertexIds.length < 2) continue
    const vStart = item.chain.vertexIds[0]
    const vEnd = item.chain.vertexIds[item.chain.vertexIds.length - 1]
    const a = map.get(vStart)
    if (a) a.push(item)
    else map.set(vStart, [item])
    if (vEnd !== vStart) {
      const b = map.get(vEnd)
      if (b) b.push(item)
      else map.set(vEnd, [item])
    }
  }
  return map
}

export function hasPartnerChainAtVertex(
  item: ResolvedSweepChain,
  vertId: number,
  vertActiveChains: Map<number, ResolvedSweepChain[]>
): boolean {
  const list = vertActiveChains.get(vertId)
  if (!list || list.length < 2) return false
  return list.some((other) => other !== item)
}

export function collectActiveClipPlanesForChain(
  item: ResolvedSweepChain
): BevelClipPlane[] {
  const ch = item.chain
  if (ch.sign === "concave") {
    return dedupeClipPlanes([
      ...(ch.lateralClipPlanes ?? []),
      ...(ch.closed ? [] : ch.startClipPlanes ?? []),
      ...(ch.closed ? [] : ch.endClipPlanes ?? []),
    ])
  }
  return dedupeClipPlanes(ch.lateralClipPlanes ?? [])
}
