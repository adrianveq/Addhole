import * as React from "react"
import type { SceneObject } from "../types/editor"

export type SoloMode = "off" | "ghost" | "hide"

/**
 * Returns IDs of all objects outside the soloed targets (preserving descendants
 * of soloed groups and ancestor assembly containers so hierarchies stay intact).
 */
export function computeSoloOtherIds(
  objects: SceneObject[],
  soloIds: string[] | null
): Set<string> {
  const others = new Set<string>()
  if (!soloIds || soloIds.length === 0) return others

  const byId = new Map<string, SceneObject>()
  const childrenByParent = new Map<string, string[]>()
  for (const o of objects) {
    byId.set(o.id, o)
    if (!o.parentId) continue
    const kids = childrenByParent.get(o.parentId)
    if (kids) kids.push(o.id)
    else childrenByParent.set(o.parentId, [o.id])
  }

  const allowed = new Set<string>()
  const stack = soloIds.filter((id) => byId.has(id))
  if (stack.length === 0) return others

  while (stack.length > 0) {
    const id = stack.pop()!
    if (allowed.has(id)) continue
    allowed.add(id)
    const kids = childrenByParent.get(id)
    if (kids) stack.push(...kids)
  }

  for (const id of Array.from(allowed)) {
    let pid = byId.get(id)?.parentId ?? null
    while (pid && !allowed.has(pid)) {
      const parent = byId.get(pid)
      if (parent?.isAssembly) allowed.add(pid)
      pid = parent?.parentId ?? null
    }
  }

  for (const o of objects) {
    if (!allowed.has(o.id)) others.add(o.id)
  }
  return others
}

/**
 * Single source of truth for translating Solo state into ghost/hidden ID sets.
 */
export function resolveSoloVisibility(
  objects: SceneObject[],
  soloIds: string[] | null | undefined,
  soloMode: SoloMode | undefined
): { ghostIds: Set<string> | null; hiddenIds: Set<string> | null } {
  if (!soloMode || soloMode === "off" || !soloIds?.length) {
    return { ghostIds: null, hiddenIds: null }
  }
  const otherIds = computeSoloOtherIds(objects, soloIds)
  if (otherIds.size === 0) return { ghostIds: null, hiddenIds: null }
  return soloMode === "ghost"
    ? { ghostIds: otherIds, hiddenIds: null }
    : { ghostIds: null, hiddenIds: otherIds }
}

export function resolveAutoIncludedSoloIds(
  prevObjectIds: Set<string>,
  objects: SceneObject[],
  soloIds: string[]
): { nextSoloIds: string[] | null; autoExit: boolean } {
  const existing = new Set(objects.map((o) => o.id))
  const surviving = soloIds.filter((id) => existing.has(id))
  if (surviving.length === 0) return { nextSoloIds: null, autoExit: true }
  if (prevObjectIds.size > 0 && surviving.length * 2 < soloIds.length) {
    return { nextSoloIds: null, autoExit: true }
  }
  if (prevObjectIds.size === 0) {
    return { nextSoloIds: surviving, autoExit: false }
  }
  const seen = new Set(surviving)
  const additions: string[] = []
  for (const o of objects) {
    if (!prevObjectIds.has(o.id) && !o.isGhostContext && !seen.has(o.id)) {
      additions.push(o.id)
      seen.add(o.id)
    }
  }
  if (additions.length === 0 && surviving.length === soloIds.length) {
    return { nextSoloIds: soloIds, autoExit: false }
  }
  return { nextSoloIds: [...surviving, ...additions], autoExit: false }
}

export function useSoloMode(objects: SceneObject[]) {
  const [soloState, setSoloState] = React.useState<{
    ids: string[]
    mode: "ghost" | "hide"
  } | null>(null)
  const prevIdsRef = React.useRef<Set<string>>(new Set(objects.map((o) => o.id)))

  React.useEffect(() => {
    const prevIds = prevIdsRef.current
    prevIdsRef.current = new Set(objects.map((o) => o.id))
    if (!soloState) return
    const { nextSoloIds, autoExit } = resolveAutoIncludedSoloIds(
      prevIds,
      objects,
      soloState.ids
    )
    if (autoExit || !nextSoloIds?.length) {
      setSoloState(null)
    } else if (nextSoloIds !== soloState.ids) {
      setSoloState({ ...soloState, ids: nextSoloIds })
    }
  }, [objects, soloState])

  const soloCount = React.useMemo(() => {
    if (!soloState) return 0
    const existing = new Set(objects.map((o) => o.id))
    return soloState.ids.filter((id) => existing.has(id)).length
  }, [objects, soloState])

  const soloMode: SoloMode = soloCount > 0 && soloState ? soloState.mode : "off"
  const soloIds = soloMode !== "off" && soloState ? soloState.ids : null

  const exitSolo = React.useCallback(() => setSoloState(null), [])

  const cycleSolo = React.useCallback(
    (targetIds: string[]) => {
      setSoloState((prev) => {
        if (!prev) {
          const unique = Array.from(new Set(targetIds))
          if (!unique.length) return null
          prevIdsRef.current = new Set(objects.map((o) => o.id))
          return { ids: unique, mode: "ghost" }
        }
        return prev.mode === "ghost" ? { ...prev, mode: "hide" } : null
      })
    },
    [objects]
  )

  return {
    soloIds,
    soloMode,
    soloActive: soloMode !== "off",
    soloCount,
    cycleSolo,
    exitSolo,
  }
}
