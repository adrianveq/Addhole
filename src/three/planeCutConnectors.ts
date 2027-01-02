import * as THREE from "three"
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import type {
  CutConnectorConfig,
  CutConnectorPlacement,
  CutPlaneState,
} from "../types/editor"
import type { LocalCutPiece } from "./cutPlaneOps"
import { cutPlaneQuaternion } from "./cutPlaneOps"
import {
  DEFAULT_MAGNET_DEPTH_MM,
  buildChamferedDowelGeometry,
  buildConnector,
  type CutConnectorPreview,
} from "./cutConnectors"
import { signedMeshVolume, type CutFrame } from "./organicCutOps"
import {
  validatePlaneCutPlacement,
  type PlaneSection2D,
} from "./planeCutSection2d"

/** Builds the exact Plane Cut frame in world mm WITHOUT canonicalizing the normal,
 *  so +normal always matches the gray/discarded half (planeA) and -normal matches
 *  the blue/kept half (planeB), including after Invert Cut rotates the plane 180°.
 */
export function computePlaneCutFrameWorld(
  planeOrigin: THREE.Vector3,
  planeQuat: THREE.Quaternion,
  uMm = 0,
  vMm = 0
): CutFrame {
  const u = new THREE.Vector3(1, 0, 0).applyQuaternion(planeQuat).normalize()
  const v = new THREE.Vector3(0, 1, 0).applyQuaternion(planeQuat).normalize()
  const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(planeQuat).normalize()
  const origin = planeOrigin
    .clone()
    .addScaledVector(u, uMm)
    .addScaledVector(v, vMm)
  return { origin, u, v, normal }
}

function normalizeForMerge(geom: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = geom.index ? geom.toNonIndexed() : geom.clone()
  out.deleteAttribute("normal")
  out.deleteAttribute("uv")
  return out
}

function mergeWorldGeomsToLocal(
  geoms: THREE.BufferGeometry[],
  objWorldMatrixInv: THREE.Matrix4
): THREE.BufferGeometry | null {
  if (geoms.length === 0) return null
  const normalized = geoms.map((g) => {
    const n = normalizeForMerge(g)
    n.applyMatrix4(objWorldMatrixInv)
    return n
  })
  const merged =
    normalized.length === 1
      ? normalized[0]
      : mergeGeometries(normalized, false)
  if (!merged) {
    for (const n of normalized) n.dispose()
    return null
  }
  if (normalized.length > 1) {
    for (const n of normalized) n.dispose()
  }
  merged.computeVertexNormals()
  merged.computeBoundingBox()
  merged.computeBoundingSphere()
  return merged
}

export interface PlaneCutConnectorPreviewItem {
  id: string
  preview: CutConnectorPreview
  valid: boolean
  reason?: "outside" | "overlap"
}

export function buildPlaneCutConnectorPreviews(
  planeOrigin: THREE.Vector3,
  planeQuat: THREE.Quaternion,
  config: CutConnectorConfig,
  placements: CutConnectorPlacement[],
  autoSizeMm: number,
  autoHeightMm: number,
  section: PlaneSection2D | null,
  showTolerance = false
): PlaneCutConnectorPreviewItem[] {
  if (config.type === "none" || placements.length === 0) return []
  const effectiveSizeMm = config.sizeMm > 0 ? config.sizeMm : autoSizeMm
  const effHeight =
    config.heightMm > 0
      ? config.heightMm
      : config.type === "magnet"
        ? DEFAULT_MAGNET_DEPTH_MM
        : autoHeightMm

  return placements.map((p) => {
    const frame = computePlaneCutFrameWorld(planeOrigin, planeQuat, p.u, p.v)
    const preview = buildConnector(
      frame,
      config,
      effectiveSizeMm,
      effHeight,
      null
    ).makePreview(showTolerance)
    const validation = section
      ? validatePlaneCutPlacement(section, p, placements, effectiveSizeMm)
      : { valid: true as const }
    return { id: p.id, preview, valid: validation.valid, reason: validation.reason }
  })
}

function recenterPiece(piece: LocalCutPiece, updated: THREE.BufferGeometry): void {
  updated.computeBoundingBox()
  const bb = updated.boundingBox
  if (bb && !bb.isEmpty()) {
    const cx = (bb.min.x + bb.max.x) / 2
    const cy = (bb.min.y + bb.max.y) / 2
    const minZ = bb.min.z
    updated.translate(-cx, -cy, -minZ)
    updated.computeVertexNormals()
    updated.computeBoundingBox()
    updated.computeBoundingSphere()
    piece.localOffsetMm.x += cx
    piece.localOffsetMm.y += cy
    piece.localOffsetMm.z += minZ
    piece.geometry.dispose()
    piece.geometry = updated
  } else {
    updated.dispose()
  }
}

/**
 * Applies N Plane Cut connectors to the split pieces using batched CSG:
 * at most 1 intersect + 1 union + 1 subtract across all placements combined,
 * keeping worker round-trips minimal even on dense STL meshes.
 */
export async function applyPlaneCutConnectorsToPieces(
  pieces: LocalCutPiece[],
  pieceIsPositive: boolean[],
  planeState: CutPlaneState,
  config: CutConnectorConfig,
  placements: CutConnectorPlacement[],
  autoSizeMm: number,
  autoHeightMm: number,
  objWorldMatrixInv: THREE.Matrix4,
  originalSolid: THREE.BufferGeometry,
  subtractFn: (solid: THREE.BufferGeometry, hole: THREE.BufferGeometry) => Promise<THREE.BufferGeometry>,
  unionFn: (solidA: THREE.BufferGeometry, solidB: THREE.BufferGeometry) => Promise<THREE.BufferGeometry>,
  intersectFn?: (solid: THREE.BufferGeometry, mask: THREE.BufferGeometry) => Promise<THREE.BufferGeometry>
): Promise<void> {
  if (config.type === "none" || placements.length === 0 || pieces.length === 0) return

  const planeOrigin = new THREE.Vector3(
    planeState.pos.x * 10,
    planeState.pos.y * 10,
    planeState.pos.z * 10
  )
  const planeQuat = cutPlaneQuaternion(planeState.rot)
  const effectiveSizeMm = config.sizeMm > 0 ? config.sizeMm : autoSizeMm
  const effectiveHeightMm =
    config.heightMm > 0
      ? config.heightMm
      : config.type === "magnet"
        ? DEFAULT_MAGNET_DEPTH_MM
        : autoHeightMm
  const pegDir: 1 | -1 = config.flipSide ? -1 : 1

  const addWorld: THREE.BufferGeometry[] = []
  const cutPegWorld: THREE.BufferGeometry[] = []
  const cutSockWorld: THREE.BufferGeometry[] = []

  try {
    for (const p of placements) {
      const frame = computePlaneCutFrameWorld(planeOrigin, planeQuat, p.u, p.v)
      const csg = buildConnector(
        frame,
        config,
        effectiveSizeMm,
        effectiveHeightMm,
        null
      ).makeCsg()
      if (csg.addToPegSide) addWorld.push(csg.addToPegSide)
      if (csg.cutFromPegSide) cutPegWorld.push(csg.cutFromPegSide)
      if (csg.cutFromSocketSide) cutSockWorld.push(csg.cutFromSocketSide)
      csg.separatePart?.dispose()
      csg.previewGeometry.dispose()
    }

    const mergedPegAdd = mergeWorldGeomsToLocal(addWorld, objWorldMatrixInv)
    const mergedPegCut = mergeWorldGeomsToLocal(cutPegWorld, objWorldMatrixInv)
    const mergedSockCut = mergeWorldGeomsToLocal(cutSockWorld, objWorldMatrixInv)

    // Clip key pegs against pre-cut solid so near-edge pins never poke outside the shell.
    let clippedPegAdd: THREE.BufferGeometry | null = null
    if (mergedPegAdd && intersectFn) {
      try {
        const inter = await intersectFn(mergedPegAdd, originalSolid)
        const count = inter.index
          ? inter.index.count
          : inter.getAttribute("position")?.count ?? 0
        if (count >= 12 && Math.abs(signedMeshVolume(inter)) > 1e-4) {
          clippedPegAdd = inter
        } else {
          inter.dispose()
        }
      } catch {
        clippedPegAdd = null
      }
    }
    const effectivePegAdd = clippedPegAdd ?? mergedPegAdd

    let maxX = -Infinity
    let midY = 0
    let minZ = Infinity

    try {
      for (let i = 0; i < pieces.length; i++) {
        const piece = pieces[i]
        piece.geometry.computeBoundingBox()
        if (piece.geometry.boundingBox && !piece.geometry.boundingBox.isEmpty()) {
          const bb = piece.geometry.boundingBox
          const pMaxX = bb.max.x + piece.localOffsetMm.x
          if (pMaxX > maxX) {
            maxX = pMaxX
            midY = (bb.min.y + bb.max.y) * 0.5 + piece.localOffsetMm.y
          }
          const pMinZ = bb.min.z + piece.localOffsetMm.z
          if (pMinZ < minZ) minZ = pMinZ
        }
        const sideSign = pieceIsPositive[i] ? 1 : -1
        const isPegSide = sideSign === -pegDir
        const target = isPegSide
          ? effectivePegAdd ?? mergedPegCut
          : mergedSockCut
        if (!target) continue

        const local = target.clone()
        local.translate(-piece.localOffsetMm.x, -piece.localOffsetMm.y, -piece.localOffsetMm.z)
        try {
          const updated =
            isPegSide && effectivePegAdd
              ? await unionFn(piece.geometry, local)
              : await subtractFn(piece.geometry, local)
          recenterPiece(piece, updated)
        } finally {
          local.dispose()
        }
      }
    } finally {
      clippedPegAdd?.dispose()
      mergedPegAdd?.dispose()
      mergedPegCut?.dispose()
      mergedSockCut?.dispose()
    }

    if (config.type === "dowel" && pieces.length >= 2) {
      const radius = Math.max(1, effectiveSizeMm * 0.5)
      const totalHeight = Math.max(1, effectiveHeightMm * 2)
      const spacing = radius * 2 + 3
      const dowelGeoms: THREE.BufferGeometry[] = []
      const count = placements.length
      for (let i = 0; i < count; i++) {
        const dowel = buildChamferedDowelGeometry(radius, totalHeight)
        dowel.translate(0, (i - (count - 1) * 0.5) * spacing, 0)
        dowelGeoms.push(dowel.index ? dowel.toNonIndexed() : dowel)
      }
      const combined =
        dowelGeoms.length === 1
          ? dowelGeoms[0]
          : mergeGeometries(dowelGeoms, false)
      if (dowelGeoms.length > 1) {
        for (const g of dowelGeoms) g.dispose()
      }
      if (combined) {
        combined.computeBoundingBox()
        combined.computeBoundingSphere()
        pieces.push({
          geometry: combined,
          localOffsetMm: new THREE.Vector3(
            Number.isFinite(maxX) ? maxX + radius + 8 : 0,
            midY,
            Number.isFinite(minZ) ? minZ : 0
          ),
          suffix: count > 1 ? " Dowels" : " Dowel",
          unscaledPart: true,
        })
      }
    }
  } finally {
    for (const g of addWorld) g.dispose()
    for (const g of cutPegWorld) g.dispose()
    for (const g of cutSockWorld) g.dispose()
  }
}
