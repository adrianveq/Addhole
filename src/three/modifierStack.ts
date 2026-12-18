import type * as THREE from "three"
import type { BevelModifierEntry, SceneObject } from "../types/editor"
import { applyHollowModifier } from "./hollowOps"

export type ModifierStage = "bevel" | "hollow"

/**
 * Canonical non-destructive evaluation order.
 * Only Bevel and Hollow coexist without baking: Bevel -> Hollow.
 */
export const MODIFIER_STACK_ORDER: readonly ModifierStage[] = ["bevel", "hollow"]

export function hasActiveHollow(obj: SceneObject): boolean {
  return Math.abs(obj.hollowMm ?? 0) >= 0.05
}

/**
 * Returns the input geometry for the given stage.
 * Invariant:
 *   bevelBaseGeometry  = input to Bevel (original mesh)
 *   hollowBaseGeometry = input to Hollow (output of Bevel, or original)
 */
export function getStageInputGeometry(
  obj: SceneObject,
  stage: ModifierStage
): THREE.BufferGeometry {
  if (stage === "bevel") {
    return obj.bevelBaseGeometry ?? obj.hollowBaseGeometry ?? obj.geometry
  }
  return obj.hollowBaseGeometry ?? obj.geometry
}

export interface DownstreamStackOptions {
  /** If true, skips executing Hollow synchronously (caller will run it in a worker). */
  skipHollow?: boolean
}

/**
 * Applies a freshly computed Bevel output geometry, stores the base mesh,
 * and evaluates Hollow downstream if active.
 */
export function applyBevelResultWithStack(
  obj: SceneObject,
  bevelGeometry: THREE.BufferGeometry,
  storedBevelBase: THREE.BufferGeometry | undefined,
  bevelModifiers: BevelModifierEntry[] | undefined,
  options?: DownstreamStackOptions
): {
  object: SceneObject
  hollowError?: string
  pendingHollowBase?: THREE.BufferGeometry
} {
  let next: SceneObject = {
    ...obj,
    geometry: bevelGeometry,
    bevelBaseGeometry: storedBevelBase,
    bevelModifiers,
  }

  if (!hasActiveHollow(next)) {
    return {
      object: {
        ...next,
        hollowBaseGeometry: undefined,
      },
    }
  }

  if (options?.skipHollow) {
    return {
      object: {
        ...next,
        geometry: bevelGeometry,
        hollowBaseGeometry: bevelGeometry,
      },
      pendingHollowBase: bevelGeometry,
    }
  }

  const res = applyHollowModifier(
    { ...next, geometry: bevelGeometry, hollowBaseGeometry: bevelGeometry },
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
        geometry: bevelGeometry,
        hollowBaseGeometry: bevelGeometry,
      },
      hollowError: res.error,
    }
  }
  return { object: res.object }
}
