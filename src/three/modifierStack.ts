import type * as THREE from "three"
import type { BevelModifierEntry, DeformParams, SceneObject } from "../types/editor"
import { DEFAULT_DEFORM_PARAMS } from "../types/editor"
import { baseDimCmFromGeometry } from "./geometryUtils"
import {
  deformGeometry,
  hasActiveDeform,
  sanitizeDeformParams,
} from "./deformOps"
import { applyHollowModifier } from "./hollowOps"

export type ModifierStage = "bevel" | "deform" | "hollow"

/**
 * Canonical non-destructive evaluation order.
 * Bevel -> Deform -> Hollow.
 * Inflate and Remesh are excluded from the stack and prompt to bake instead.
 */
export const MODIFIER_STACK_ORDER: readonly ModifierStage[] = [
  "bevel",
  "deform",
  "hollow",
]

export const COMPLEX_STACK_TRI_THRESHOLD = 8000

export function hasActiveDeformModifier(obj: SceneObject): boolean {
  return hasActiveDeform(obj.deform)
}

export function hasActiveHollow(obj: SceneObject): boolean {
  return Math.abs(obj.hollowMm ?? 0) >= 0.05
}

export function getGeometryTriangleCount(geometry: THREE.BufferGeometry): number {
  const index = geometry.getIndex()
  if (index) return Math.floor(index.count / 3)
  const pos = geometry.getAttribute("position")
  return pos ? Math.floor(pos.count / 3) : 0
}

/**
 * Returns the input geometry for the given stage.
 * Invariant:
 *   bevelBaseGeometry  = input to Bevel (original mesh)
 *   deformBaseGeometry = input to Deform (output of Bevel, or original)
 *   hollowBaseGeometry = input to Hollow (output of Deform, or earlier)
 */
export function getStageInputGeometry(
  obj: SceneObject,
  stage: ModifierStage
): THREE.BufferGeometry {
  if (stage === "bevel") {
    return (
      obj.bevelBaseGeometry ??
      obj.deformBaseGeometry ??
      obj.hollowBaseGeometry ??
      obj.geometry
    )
  }
  if (stage === "deform") {
    return obj.deformBaseGeometry ?? obj.hollowBaseGeometry ?? obj.geometry
  }
  return obj.hollowBaseGeometry ?? obj.geometry
}

function runDeformOnGeometry(
  base: THREE.BufferGeometry,
  scale: SceneObject["scale"],
  params: DeformParams,
  preview = false
): THREE.BufferGeometry {
  const { sx, sy, sz } = scale
  const hasScale =
    Math.abs(sx - 1) > 1e-6 ||
    Math.abs(sy - 1) > 1e-6 ||
    Math.abs(sz - 1) > 1e-6
  if (
    hasScale &&
    Math.abs(sx) > 1e-6 &&
    Math.abs(sy) > 1e-6 &&
    Math.abs(sz) > 1e-6
  ) {
    return deformGeometry(
      base,
      params,
      { x: 1 / sx, y: 1 / sy, z: 1 / sz },
      { preScale: { x: sx, y: sy, z: sz }, preview }
    )
  }
  return deformGeometry(base, params, undefined, { preview })
}

export interface DownstreamStackOptions {
  /** If true, skips executing Hollow synchronously (caller will run it in a worker). */
  skipHollow?: boolean
  /** When true, uses fast preview normals during live slider dragging. */
  preview?: boolean
}

export interface StackApplyResult {
  object: SceneObject
  hollowError?: string
  pendingHollowBase?: THREE.BufferGeometry
  /** True when the stacked mesh is dense enough that baking earlier stages is recommended. */
  recommendBake?: boolean
}

function evaluateDownstreamFromStage(
  obj: SceneObject,
  startStage: ModifierStage,
  stageOutput: THREE.BufferGeometry,
  options?: DownstreamStackOptions
): StackApplyResult {
  const startIdx = MODIFIER_STACK_ORDER.indexOf(startStage)
  let next: SceneObject = obj
  let currentGeo = stageOutput

  // Stage: deform
  if (startIdx < MODIFIER_STACK_ORDER.indexOf("deform")) {
    if (hasActiveDeformModifier(next) && next.deform) {
      const params = sanitizeDeformParams(next.deform)
      const deformed = runDeformOnGeometry(currentGeo, next.scale, params)
      next = {
        ...next,
        deformBaseGeometry: currentGeo,
        deform: params,
      }
      currentGeo = deformed
    } else {
      next = {
        ...next,
        deformBaseGeometry: undefined,
      }
    }
  }

  // Stage: hollow
  const recommendBake =
    hasActiveHollow(next) &&
    getGeometryTriangleCount(currentGeo) >= COMPLEX_STACK_TRI_THRESHOLD

  if (!hasActiveHollow(next)) {
    return {
      object: {
        ...next,
        geometry: currentGeo,
        hollowBaseGeometry: undefined,
        baseDim: baseDimCmFromGeometry(currentGeo),
      },
      recommendBake: false,
    }
  }

  if (options?.skipHollow) {
    return {
      object: {
        ...next,
        geometry: currentGeo,
        hollowBaseGeometry: currentGeo,
        baseDim: baseDimCmFromGeometry(currentGeo),
      },
      pendingHollowBase: currentGeo,
      recommendBake,
    }
  }

  const res = applyHollowModifier(
    { ...next, geometry: currentGeo, hollowBaseGeometry: currentGeo },
    next.hollowMm!,
    Boolean(next.hollowOpenTop),
    Boolean(next.hollowOpenBottom),
    next.hollowOpenTopMm ?? 1,
    next.hollowOpenBottomMm ?? 1
  )
  if (res.error) {
    return {
      object: {
        ...next,
        geometry: currentGeo,
        hollowBaseGeometry: currentGeo,
        baseDim: baseDimCmFromGeometry(currentGeo),
      },
      hollowError: res.error,
      recommendBake: true,
    }
  }
  return {
    object: {
      ...res.object,
      baseDim: baseDimCmFromGeometry(res.object.geometry),
    },
    recommendBake,
  }
}

/**
 * Applies a freshly computed Bevel output geometry, stores the base mesh,
 * and evaluates Deform -> Hollow downstream if active.
 */
export function applyBevelResultWithStack(
  obj: SceneObject,
  bevelGeometry: THREE.BufferGeometry,
  storedBevelBase: THREE.BufferGeometry | undefined,
  bevelModifiers: BevelModifierEntry[] | undefined,
  options?: DownstreamStackOptions
): StackApplyResult {
  const next: SceneObject = {
    ...obj,
    geometry: bevelGeometry,
    bevelBaseGeometry: storedBevelBase,
    bevelModifiers,
  }
  return evaluateDownstreamFromStage(next, "bevel", bevelGeometry, options)
}

/**
 * Applies Deform at its canonical stack stage (after Bevel) and evaluates
 * Hollow downstream if active.
 */
export function applyDeformWithStack(
  obj: SceneObject,
  rawParams: DeformParams,
  options?: DownstreamStackOptions
): StackApplyResult {
  if (obj.isAssembly) return { object: obj }
  const params = sanitizeDeformParams(rawParams)
  const base = getStageInputGeometry(obj, "deform")

  if (!hasActiveDeform(params)) {
    const restored = base.clone()
    restored.computeBoundingBox()
    restored.computeBoundingSphere()
    const keepSettings =
      params.axis !== DEFAULT_DEFORM_PARAMS.axis ||
      params.taperAxis !== DEFAULT_DEFORM_PARAMS.taperAxis ||
      params.twistAxis !== DEFAULT_DEFORM_PARAMS.twistAxis ||
      params.bendAxis !== DEFAULT_DEFORM_PARAMS.bendAxis ||
      params.taperMode !== DEFAULT_DEFORM_PARAMS.taperMode ||
      params.twistMode !== DEFAULT_DEFORM_PARAMS.twistMode ||
      params.bendMode !== DEFAULT_DEFORM_PARAMS.bendMode ||
      params.taperCurve !== undefined ||
      params.rangeMin !== DEFAULT_DEFORM_PARAMS.rangeMin ||
      params.rangeMax !== DEFAULT_DEFORM_PARAMS.rangeMax ||
      params.taperRangeMin !== DEFAULT_DEFORM_PARAMS.taperRangeMin ||
      params.taperRangeMax !== DEFAULT_DEFORM_PARAMS.taperRangeMax ||
      params.twistRangeMin !== DEFAULT_DEFORM_PARAMS.twistRangeMin ||
      params.twistRangeMax !== DEFAULT_DEFORM_PARAMS.twistRangeMax ||
      params.bendRangeMin !== DEFAULT_DEFORM_PARAMS.bendRangeMin ||
      params.bendRangeMax !== DEFAULT_DEFORM_PARAMS.bendRangeMax
    const next: SceneObject = {
      ...obj,
      geometry: restored,
      deformBaseGeometry: undefined,
      deform: keepSettings ? params : undefined,
    }
    return evaluateDownstreamFromStage(next, "deform", restored, options)
  }

  const deformed = runDeformOnGeometry(base, obj.scale, params, Boolean(options?.preview))
  const next: SceneObject = {
    ...obj,
    geometry: deformed,
    deformBaseGeometry: base,
    deform: params,
  }
  return evaluateDownstreamFromStage(next, "deform", deformed, options)
}
