import type { Vec3 } from "../types/editor"

export interface TransformSnapshot {
  pos: Vec3
  rot: Vec3
  scale: { sx: number; sy: number; sz: number }
}

export interface TransformDelta {
  dPos: Vec3
  dRot: Vec3
  scaleRatio: { sx: number; sy: number; sz: number }
}

export interface PowerDuplicateSession {
  cloneIds: string[]
  anchorId: string
  base: TransformSnapshot
  stepDelta?: TransformDelta
}

const EPS = 1e-5

function round4(n: number): number {
  return Math.round(n * 10000) / 10000
}

function safeScaleRatio(next: number, prev: number): number {
  if (!Number.isFinite(next) || !Number.isFinite(prev) || Math.abs(prev) < 1e-6) {
    return 1
  }
  const ratio = next / prev
  return Number.isFinite(ratio) && ratio > 0 ? ratio : 1
}

/**
 * Computes the relative transform delta between a baseline snapshot and the
 * current transform. Returns `null` if the change is effectively zero.
 */
export function computeTransformDelta(
  base: TransformSnapshot,
  current: TransformSnapshot
): TransformDelta | null {
  const dPos: Vec3 = {
    x: current.pos.x - base.pos.x,
    y: current.pos.y - base.pos.y,
    z: current.pos.z - base.pos.z,
  }
  const dRot: Vec3 = {
    x: current.rot.x - base.rot.x,
    y: current.rot.y - base.rot.y,
    z: current.rot.z - base.rot.z,
  }
  const scaleRatio = {
    sx: safeScaleRatio(current.scale.sx, base.scale.sx),
    sy: safeScaleRatio(current.scale.sy, base.scale.sy),
    sz: safeScaleRatio(current.scale.sz, base.scale.sz),
  }

  const hasPos =
    Math.abs(dPos.x) > EPS || Math.abs(dPos.y) > EPS || Math.abs(dPos.z) > EPS
  const hasRot =
    Math.abs(dRot.x) > EPS || Math.abs(dRot.y) > EPS || Math.abs(dRot.z) > EPS
  const hasScale =
    Math.abs(scaleRatio.sx - 1) > EPS ||
    Math.abs(scaleRatio.sy - 1) > EPS ||
    Math.abs(scaleRatio.sz - 1) > EPS

  if (!hasPos && !hasRot && !hasScale) return null
  return { dPos, dRot, scaleRatio }
}

/**
 * Applies a transform delta to a target snapshot with clean rounding and a safe
 * positive lower bound on scale.
 */
export function applyTransformDelta(
  target: TransformSnapshot,
  delta: TransformDelta
): TransformSnapshot {
  return {
    pos: {
      x: round4(target.pos.x + delta.dPos.x),
      y: round4(target.pos.y + delta.dPos.y),
      z: round4(target.pos.z + delta.dPos.z),
    },
    rot: {
      x: round4(target.rot.x + delta.dRot.x),
      y: round4(target.rot.y + delta.dRot.y),
      z: round4(target.rot.z + delta.dRot.z),
    },
    scale: {
      sx: Math.max(0.001, round4(target.scale.sx * delta.scaleRatio.sx)),
      sy: Math.max(0.001, round4(target.scale.sy * delta.scaleRatio.sy)),
      sz: Math.max(0.001, round4(target.scale.sz * delta.scaleRatio.sz)),
    },
  }
}

export function selectionMatchesIds(selectedIds: string[], targetIds: string[]): boolean {
  if (selectedIds.length !== targetIds.length || selectedIds.length === 0) return false
  const set = new Set(targetIds)
  return selectedIds.every((id) => set.has(id))
}
