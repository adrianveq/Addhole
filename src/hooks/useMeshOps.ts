import * as React from "react"
import * as THREE from "three"
import {
  baseDimCmFromGeometry,
  clearedPrimitiveEdgeFields,
  getTriangleCount,
} from "../three/geometryOps"
import { packGeometry, type createGroupCsgTask } from "../three/groupCsgWorker"
import { trackToolUsed } from "../utils/analytics"
import { useWatertightCheck } from "./useWatertightCheck"
import type { SceneObject } from "../types/editor"
import type { TranslationKey } from "../i18n/translations"

export function applyBakedMeshResult(
  o: SceneObject,
  geometry: THREE.BufferGeometry,
  partCount: number
): SceneObject {
  return {
    ...o,
    geometry,
    partCount,
    isAssembly: false,
    type: "mesh",
    groupChildren: undefined,
    groupOriginWorld: undefined,
    inflateBaseGeometry: undefined,
    inflateMm: undefined,
    deformBaseGeometry: undefined,
    deform: undefined,
    hollowBaseGeometry: undefined,
    hollowMm: undefined,
    hollowOpenTop: undefined,
    hollowOpenBottom: undefined,
    hollowOpenTopMm: undefined,
    hollowOpenBottomMm: undefined,
    bevelBaseGeometry: undefined,
    bevelModifiers: undefined,
    baseDim: baseDimCmFromGeometry(geometry),
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}

export interface UseMeshOpsOptions {
  objects: SceneObject[]
  selectedIds: string[]
  selectedObj: SceneObject | null
  simplifyPercent: number
  repairingMesh: boolean
  setRepairingMesh: React.Dispatch<React.SetStateAction<boolean>>
  setSimplifyOpen: React.Dispatch<React.SetStateAction<boolean>>
  setLoadingText: React.Dispatch<React.SetStateAction<string>>
  onClearBevelError: () => void
  patchObject: (
    id: string,
    updater: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
  confirmBakeModifiersIfNeeded: (
    targets: SceneObject[],
    exclude?: Array<"Deform" | "Bevel" | "Hollow" | "Inflate">
  ) => Promise<boolean>
  runCsgTask: (
    request: Parameters<typeof createGroupCsgTask>[0]
  ) => ReturnType<typeof createGroupCsgTask>["promise"]
  onError: (message: string) => void
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
}

export function useMeshOps({
  objects,
  selectedIds,
  selectedObj,
  simplifyPercent,
  repairingMesh,
  setRepairingMesh,
  setSimplifyOpen,
  setLoadingText,
  onClearBevelError,
  patchObject,
  confirmBakeModifiersIfNeeded,
  runCsgTask,
  onError,
  t,
}: UseMeshOpsOptions) {
  const handleSimplifySelected = async (
    percentOverride?: number,
    targetOverride?: SceneObject
  ) => {
    const target = targetOverride ?? selectedObj
    if (!target) return
    const targetId = target.id
    const pct = typeof percentOverride === "number" ? percentOverride : simplifyPercent
    trackToolUsed("simplify")
    setLoadingText(`Simplifying mesh (${Math.round(pct)}%)...`)
    await new Promise((r) => setTimeout(r, 20))
    try {
      const ratio = THREE.MathUtils.clamp(pct / 100, 0.05, 0.9)
      const { geometry: simplifiedGeom, partCount } = await runCsgTask({
        type: "simplify",
        geometry: packGeometry(target.geometry),
        ratio,
      })
      patchObject(targetId, (o) => ({
        ...o,
        geometry: simplifiedGeom,
        partCount,
      }))
      setSimplifyOpen(false)
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        onError(t("app.err.simplifyFailed"))
      }
    } finally {
      setLoadingText("")
    }
  }

  const handleRemeshSelected = async (
    targetObj: SceneObject,
    targetTriangleLevel: number
  ): Promise<boolean> => {
    if (!(await confirmBakeModifiersIfNeeded([targetObj]))) return false
    setLoadingText("Remeshing mesh...")
    await new Promise((r) => setTimeout(r, 20))
    try {
      const { geometry, partCount } = await runCsgTask({
        type: "remesh",
        geometry: packGeometry(targetObj.geometry),
        scale: { ...targetObj.scale },
        targetTriangleLevel,
        preserveHardEdges: false,
      })
      patchObject(targetObj.id, (o) => applyBakedMeshResult(o, geometry, partCount), true)
      return true
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        onError(err instanceof Error ? err.message : "Remesh failed.")
      }
      return false
    } finally {
      setLoadingText("")
    }
  }

  const watertightIssue = useWatertightCheck(
    selectedIds.length === 1 ? selectedObj : null
  )

  const [dismissedHighPolyIds, setDismissedHighPolyIds] = React.useState<Set<string>>(
    () => new Set()
  )
  const highPolyObj = React.useMemo(() => {
    const ok = (o: SceneObject) =>
      !o.isAssembly &&
      !dismissedHighPolyIds.has(o.id) &&
      getTriangleCount(o.geometry) > 400000
    if (selectedObj && ok(selectedObj)) return selectedObj
    if (selectedObj) return null
    return objects.find(ok) ?? null
  }, [objects, selectedObj, dismissedHighPolyIds])

  const handleAutoRepairMesh = async (targetObj: SceneObject): Promise<boolean> => {
    if (repairingMesh) return false
    if (!(await confirmBakeModifiersIfNeeded([targetObj]))) return false
    setRepairingMesh(true)
    setLoadingText(t("watertight.repairing"))
    await new Promise((r) => setTimeout(r, 20))
    try {
      const { geometry, partCount } = await runCsgTask({
        type: "repairMesh",
        geometry: packGeometry(targetObj.geometry),
        scale: { ...targetObj.scale },
      })
      patchObject(targetObj.id, (o) => applyBakedMeshResult(o, geometry, partCount), true)
      onClearBevelError()
      return true
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        onError(err instanceof Error ? err.message : t("watertight.repairFailed"))
      }
      return false
    } finally {
      setRepairingMesh(false)
      setLoadingText("")
    }
  }

  const handleClayPolishSelected = async (
    targetObj: SceneObject,
    strength: number
  ): Promise<boolean> => {
    if (!(await confirmBakeModifiersIfNeeded([targetObj]))) return false
    setLoadingText("Polishing mesh...")
    await new Promise((r) => setTimeout(r, 20))
    try {
      const { geometry, partCount } = await runCsgTask({
        type: "clayPolish",
        geometry: packGeometry(targetObj.geometry),
        scale: { ...targetObj.scale },
        strength,
      })
      patchObject(targetObj.id, (o) => applyBakedMeshResult(o, geometry, partCount), true)
      return true
    } catch (err) {
      if (!(err instanceof Error && err.name === "AbortError")) {
        console.error(err)
        onError(err instanceof Error ? err.message : "Clay Polish failed.")
      }
      return false
    } finally {
      setLoadingText("")
    }
  }

  return {
    handleSimplifySelected,
    handleRemeshSelected,
    handleAutoRepairMesh,
    handleClayPolishSelected,
    watertightIssue,
    highPolyObj,
    setDismissedHighPolyIds,
  }
}
