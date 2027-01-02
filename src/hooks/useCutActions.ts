import * as React from "react"
import * as THREE from "three"
import {
  applyCutPiecesToInstances,
  splitObjectByPlanePiecesAsync,
} from "../three/cutPlaneOps"
import { splitObjectByOrganicCurveAsync } from "../three/organicCutOps"
import { splitObjectByLineAsync, hasLineBlade } from "../three/lineCutOps"
import { resampleAndSnapClosedLoop } from "../three/curveSurfaceSnap"
import { getTriangleCount } from "../three/geometryOps"
import { createGroupCsgTask, packGeometry } from "../three/groupCsgWorker"
import {
  createAssemblySceneObject,
  parentWorldMatrix,
  worldMatrixOf,
} from "../utils/objectGroups"
import { trackToolUsed } from "../utils/analytics"
import { uid } from "../utils/format"
import type { TranslationKey } from "../i18n/translations"
import {
  type CutConnectorConfig,
  CutPlaneState,
  CutToolMode,
  DEFAULT_CUT_PLANE_STATE,
  DEFAULT_LINE_CUT_STATE,
  DEFAULT_ORGANIC_CUT_STATE,
  DEFAULT_PLANE_CUT_CONNECTOR_STATE,
  type LineCutState,
  OrganicCutState,
  type PlaneCutConnectorState,
  SceneControllerHandle,
  SceneObject,
  ToolMode,
} from "../types/editor"

function wrapDowelCutResultsInGroup(
  nextObjects: SceneObject[],
  resultIds: string[],
  source: SceneObject
): { objects: SceneObject[]; selectedIds: string[] } {
  // If already in a group, applyCutPiecesToInstances inherited source.parentId
  if (source.parentId || resultIds.length < 2) {
    return { objects: nextObjects, selectedIds: resultIds }
  }
  const resultSet = new Set(resultIds)
  const groupId = uid("grp")
  const baseName = source.name.replace(/\.[^/.]+$/, "")
  const groupObj = {
    ...createAssemblySceneObject({
      id: groupId,
      name: baseName,
      parentId: null,
      color: source.color,
      pos: { x: source.pos.x, y: source.pos.y, z: source.pos.z },
    }),
    isHole: Boolean(source.isHole),
  }
  const updated = nextObjects.map((o) =>
    resultSet.has(o.id)
      ? {
          ...o,
          isHole: source.isHole ? false : o.isHole,
          parentId: groupId,
          pos: {
            x: o.pos.x - groupObj.pos.x,
            y: o.pos.y - groupObj.pos.y,
            z: o.pos.z - groupObj.pos.z,
          },
        }
      : o
  )
  updated.push(groupObj)
  return { objects: updated, selectedIds: [groupId] }
}

function createCsgOps(
  runCsgTask: (
    request: Parameters<typeof createGroupCsgTask>[0]
  ) => ReturnType<typeof createGroupCsgTask>["promise"]
) {
  return {
    subtractFn: async (
      solid: THREE.BufferGeometry,
      hole: THREE.BufferGeometry
    ) =>
      (
        await runCsgTask({
          type: "subtract",
          solid: packGeometry(solid),
          hole: packGeometry(hole),
        })
      ).geometry,
    unionFn: async (
      solidA: THREE.BufferGeometry,
      solidB: THREE.BufferGeometry
    ) =>
      (
        await runCsgTask({
          type: "union",
          solidA: packGeometry(solidA),
          solidB: packGeometry(solidB),
        })
      ).geometry,
    intersectFn: async (
      solid: THREE.BufferGeometry,
      hole: THREE.BufferGeometry
    ) =>
      (
        await runCsgTask({
          type: "intersect",
          solid: packGeometry(solid),
          hole: packGeometry(hole),
        })
      ).geometry,
  }
}

export interface UseCutActionsOptions {
  objects: SceneObject[]
  selectedIds: string[]
  selectedObj: SceneObject | null | undefined
  toolMode: ToolMode
  setToolMode: React.Dispatch<React.SetStateAction<ToolMode>>
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  commitObjects: (
    updater: (prev: SceneObject[]) => SceneObject[],
    recordHistory?: boolean
  ) => void
  confirmBakeModifiersIfNeeded: (
    targets: SceneObject[],
    exclude?: Array<"Deform" | "Bevel" | "Hollow" | "Inflate">
  ) => Promise<boolean>
  runCsgTask: (
    request: Parameters<typeof createGroupCsgTask>[0]
  ) => ReturnType<typeof createGroupCsgTask>["promise"]
  setLoadingText: React.Dispatch<React.SetStateAction<string>>
  setShowLoadingOverlay: React.Dispatch<React.SetStateAction<boolean>>
  sceneRef: React.RefObject<SceneControllerHandle | null>
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
}

export function useCutActions({
  objects,
  selectedIds,
  selectedObj,
  toolMode,
  setToolMode: _setToolMode,
  setSelectedIds,
  commitObjects,
  confirmBakeModifiersIfNeeded,
  runCsgTask,
  setLoadingText,
  setShowLoadingOverlay,
  sceneRef,
  t,
}: UseCutActionsOptions) {
  const [cutToolMode, setCutToolMode] = React.useState<CutToolMode>("plane")
  const [cutPlaneState, setCutPlaneStateRaw] = React.useState<CutPlaneState>(
    DEFAULT_CUT_PLANE_STATE
  )
  const cutPlaneStateRef = React.useRef<CutPlaneState>(cutPlaneState)
  cutPlaneStateRef.current = cutPlaneState
  const cutPlaneHistoryRef = React.useRef<{
    past: Array<{ state: CutPlaneState; ts: number }>
    future: Array<{ state: CutPlaneState; ts: number }>
    lastEditTs: number
  }>({ past: [], future: [], lastEditTs: 0 })
  const [cutPlaneHistFlags, setCutPlaneHistFlags] = React.useState({
    canUndo: false,
    canRedo: false,
  })
  const cloneCutPlane = (s: CutPlaneState): CutPlaneState => ({
    pos: { ...s.pos },
    rot: { ...s.rot },
  })
  const sameCutPlane = (a: CutPlaneState, b: CutPlaneState) =>
    Math.abs(a.pos.x - b.pos.x) <= 1e-4 &&
    Math.abs(a.pos.y - b.pos.y) <= 1e-4 &&
    Math.abs(a.pos.z - b.pos.z) <= 1e-4 &&
    Math.abs(a.rot.x - b.rot.x) <= 1e-4 &&
    Math.abs(a.rot.y - b.rot.y) <= 1e-4 &&
    Math.abs(a.rot.z - b.rot.z) <= 1e-4
  const syncCutPlaneHistFlags = React.useCallback(() => {
    setCutPlaneHistFlags({
      canUndo: cutPlaneHistoryRef.current.past.length > 0,
      canRedo: cutPlaneHistoryRef.current.future.length > 0,
    })
  }, [])
  const clearCutPlaneHistory = React.useCallback(() => {
    if (
      cutPlaneHistoryRef.current.past.length === 0 &&
      cutPlaneHistoryRef.current.future.length === 0 &&
      cutPlaneHistoryRef.current.lastEditTs === 0
    ) {
      return
    }
    cutPlaneHistoryRef.current = { past: [], future: [], lastEditTs: 0 }
    setCutPlaneHistFlags({ canUndo: false, canRedo: false })
  }, [])
  const recordCutPlaneHistory = React.useCallback(
    (before: CutPlaneState) => {
      const now = Date.now()
      cutPlaneHistoryRef.current.past.push({ state: cloneCutPlane(before), ts: now })
      if (cutPlaneHistoryRef.current.past.length > 40) {
        cutPlaneHistoryRef.current.past.shift()
      }
      cutPlaneHistoryRef.current.future = []
      cutPlaneHistoryRef.current.lastEditTs = now
      syncCutPlaneHistFlags()
    },
    [syncCutPlaneHistFlags]
  )
  const setCutPlaneState = React.useCallback<
    React.Dispatch<React.SetStateAction<CutPlaneState>>
  >(
    (updater) => {
      setCutPlaneStateRaw((prev) => {
        const next = typeof updater === "function" ? updater(prev) : updater
        if (!sameCutPlane(prev, next)) {
          const now = Date.now()
          if (now - cutPlaneHistoryRef.current.lastEditTs > 350) {
            cutPlaneHistoryRef.current.past.push({ state: cloneCutPlane(prev), ts: now })
            if (cutPlaneHistoryRef.current.past.length > 40) {
              cutPlaneHistoryRef.current.past.shift()
            }
          }
          cutPlaneHistoryRef.current.future = []
          cutPlaneHistoryRef.current.lastEditTs = now
          syncCutPlaneHistFlags()
        }
        return next
      })
    },
    [syncCutPlaneHistFlags]
  )
  const handleUndoCutPlane = React.useCallback(() => {
    const entry = cutPlaneHistoryRef.current.past.pop()
    if (!entry) return
    cutPlaneHistoryRef.current.future.push({
      state: cloneCutPlane(cutPlaneStateRef.current),
      ts: Date.now(),
    })
    cutPlaneHistoryRef.current.lastEditTs = 0
    setCutPlaneStateRaw(entry.state)
    syncCutPlaneHistFlags()
  }, [syncCutPlaneHistFlags])
  const handleRedoCutPlane = React.useCallback(() => {
    const entry = cutPlaneHistoryRef.current.future.pop()
    if (!entry) return
    cutPlaneHistoryRef.current.past.push({
      state: cloneCutPlane(cutPlaneStateRef.current),
      ts: Date.now(),
    })
    cutPlaneHistoryRef.current.lastEditTs = 0
    setCutPlaneStateRaw(entry.state)
    syncCutPlaneHistFlags()
  }, [syncCutPlaneHistFlags])
  const getLastCutPlanePastTs = React.useCallback(() => {
    const p = cutPlaneHistoryRef.current.past
    return p.length > 0 ? p[p.length - 1].ts : 0
  }, [])
  const getLastCutPlaneFutureTs = React.useCallback(() => {
    const f = cutPlaneHistoryRef.current.future
    return f.length > 0 ? f[f.length - 1].ts : 0
  }, [])
  React.useEffect(() => {
    const st = sceneRef.current
    if (!st) return
    st.onCutPlaneCommit = recordCutPlaneHistory
    return () => {
      if (st.onCutPlaneCommit === recordCutPlaneHistory) {
        st.onCutPlaneCommit = undefined
      }
    }
  }, [sceneRef, recordCutPlaneHistory])
  const [planeCutConnectorState, setPlaneCutConnectorState] =
    React.useState<PlaneCutConnectorState>(DEFAULT_PLANE_CUT_CONNECTOR_STATE)
  const [organicCutState, setOrganicCutState] = React.useState<OrganicCutState>(
    DEFAULT_ORGANIC_CUT_STATE
  )
  const [lineCutState, setLineCutState] = React.useState<LineCutState>(
    DEFAULT_LINE_CUT_STATE
  )

  const sameConnector = (a?: CutConnectorConfig, b?: CutConnectorConfig) =>
    a === b ||
    (Boolean(a && b) &&
      a!.type === b!.type &&
      a!.sizeMm === b!.sizeMm &&
      a!.heightMm === b!.heightMm &&
      a!.taperDeg === b!.taperDeg &&
      a!.toleranceMm === b!.toleranceMm &&
      a!.flipSide === b!.flipSide)

  React.useEffect(() => {
    const conn = organicCutState.connector
    if (!conn) return
    setLineCutState((prev) =>
      sameConnector(prev.connector, conn) ? prev : { ...prev, connector: conn }
    )
  }, [organicCutState.connector])

  React.useEffect(() => {
    const conn = lineCutState.connector
    if (!conn) return
    setOrganicCutState((prev) =>
      sameConnector(prev.connector, conn) ? prev : { ...prev, connector: conn }
    )
  }, [lineCutState.connector])
  const [organicCutSelfIntersection, setOrganicCutSelfIntersection] =
    React.useState(false)
  const [cutError, setCutError] = React.useState<string | null>(null)
  const [cutDeleteHover, setCutDeleteHover] = React.useState(false)

  const cutBoundsCm = React.useMemo(() => {
    if (!selectedObj || selectedObj.isAssembly || !selectedObj.geometry) {
      return { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }
    }
    const m = worldMatrixOf(objects, selectedObj)
    selectedObj.geometry.computeBoundingBox()
    const bb = selectedObj.geometry.boundingBox
    if (!bb || bb.isEmpty()) {
      return { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }
    }
    const worldBb = bb.clone().applyMatrix4(m)
    return {
      min: { x: worldBb.min.x / 10, y: worldBb.min.y / 10, z: worldBb.min.z / 10 },
      max: { x: worldBb.max.x / 10, y: worldBb.max.y / 10, z: worldBb.max.z / 10 },
    }
  }, [objects, selectedObj])

  const resetCutPlaneToSelected = React.useCallback(() => {
    setCutError(null)
    if (!selectedObj || selectedObj.isAssembly || !selectedObj.geometry) {
      setCutPlaneState(DEFAULT_CUT_PLANE_STATE)
      return
    }
    const m = worldMatrixOf(objects, selectedObj)
    selectedObj.geometry.computeBoundingBox()
    const bb = selectedObj.geometry.boundingBox
    if (!bb || bb.isEmpty()) {
      setCutPlaneState(DEFAULT_CUT_PLANE_STATE)
      return
    }
    const center = bb.getCenter(new THREE.Vector3()).applyMatrix4(m)
    setCutPlaneStateRaw({
      pos: {
        x: Number((center.x / 10).toFixed(2)),
        y: Number((center.y / 10).toFixed(2)),
        z: Number((center.z / 10).toFixed(2)),
      },
      rot: { x: 0, y: 0, z: 0 },
    })
  }, [objects, selectedObj])

  const lastCutObjectIdRef = React.useRef<string | null>(null)
  const lastCutBoundsCenterRef = React.useRef<{ x: number; y: number; z: number } | null>(null)
  const lastPlaneCutRef = React.useRef<{
    objectId: string
    beforeGeometry: THREE.BufferGeometry
    planeState: CutPlaneState
    connectorState: PlaneCutConnectorState
  } | null>(null)
  const lastCurveCutRef = React.useRef<{
    objectId: string
    beforeGeometry: THREE.BufferGeometry
    state: OrganicCutState
  } | null>(null)
  const lastLineCutRef = React.useRef<{
    objectId: string
    beforeGeometry: THREE.BufferGeometry
    state: LineCutState
  } | null>(null)
  React.useEffect(() => {
    if (objects.length === 0) {
      lastPlaneCutRef.current = null
      lastCurveCutRef.current = null
      lastLineCutRef.current = null
      return
    }
    if (toolMode !== "cut") {
      for (const ref of [lastPlaneCutRef, lastCurveCutRef, lastLineCutRef]) {
        if (ref.current && !objects.some((o) => o.id === ref.current!.objectId)) {
          ref.current = null
        }
      }
      lastCutObjectIdRef.current = null
      lastCutBoundsCenterRef.current = null
      setCutError(null)
      clearCutPlaneHistory()
      return
    }
    const curId = selectedObj?.id ?? null
    if (!curId || selectedObj?.isAssembly || !selectedObj?.geometry) {
      lastCutObjectIdRef.current = null
      lastCutBoundsCenterRef.current = null
      return
    }
    const curCenter = {
      x: (cutBoundsCm.min.x + cutBoundsCm.max.x) / 2,
      y: (cutBoundsCm.min.y + cutBoundsCm.max.y) / 2,
      z: (cutBoundsCm.min.z + cutBoundsCm.max.z) / 2,
    }
    const savedPlane = lastPlaneCutRef.current
    if (
      savedPlane &&
      curId === savedPlane.objectId &&
      selectedObj.geometry === savedPlane.beforeGeometry
    ) {
      setCutToolMode("plane")
      setCutPlaneStateRaw(savedPlane.planeState)
      setPlaneCutConnectorState(savedPlane.connectorState)
      setCutError(null)
      lastCutObjectIdRef.current = curId
      lastCutBoundsCenterRef.current = curCenter
      lastPlaneCutRef.current = null
      return
    }
    if (curId !== lastCutObjectIdRef.current) {
      lastCutObjectIdRef.current = curId
      lastCutBoundsCenterRef.current = curCenter
      clearCutPlaneHistory()
      resetCutPlaneToSelected()
      setPlaneCutConnectorState((prev) =>
        prev.placements.length === 0 && !prev.selectedId
          ? prev
          : { ...prev, placements: [], selectedId: null }
      )
    } else if (lastCutBoundsCenterRef.current) {
      const dx = curCenter.x - lastCutBoundsCenterRef.current.x
      const dy = curCenter.y - lastCutBoundsCenterRef.current.y
      const dz = curCenter.z - lastCutBoundsCenterRef.current.z
      if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4 || Math.abs(dz) > 1e-4) {
        lastCutBoundsCenterRef.current = curCenter
        setCutPlaneStateRaw((prev) => ({
          ...prev,
          pos: {
            x: Number((prev.pos.x + dx).toFixed(2)),
            y: Number((prev.pos.y + dy).toFixed(2)),
            z: Number((prev.pos.z + dz).toFixed(2)),
          },
        }))
      }
    } else {
      lastCutBoundsCenterRef.current = curCenter
    }
  }, [toolMode, selectedObj?.id, selectedObj?.isAssembly, selectedObj?.geometry, cutBoundsCm, resetCutPlaneToSelected])

  const performCut = React.useCallback(
    async (keepSide: "both" | "B"): Promise<string[] | null> => {
      if (!selectedObj || selectedObj.isAssembly) return null
      if (!(await confirmBakeModifiersIfNeeded([selectedObj]))) return null
      setCutError(null)
      setLoadingText("Cutting...")
      // Show overlay at once only for big meshes (blocking work); otherwise the delayed overlay avoids flicker on fast cuts.
      const bigMesh = selectedObj ? getTriangleCount(selectedObj.geometry) > 100000 : false
      if (bigMesh) setShowLoadingOverlay(true)
      await new Promise((r) => setTimeout(r, bigMesh ? 30 : 0))
      const { subtractFn, unionFn, intersectFn } = createCsgOps(runCsgTask)
      const hasConnectors =
        planeCutConnectorState.config.type !== "none" &&
        planeCutConnectorState.placements.length > 0
      const connectorOpts = hasConnectors
        ? {
            config: planeCutConnectorState.config,
            placements: planeCutConnectorState.placements,
            autoSizeMm: planeCutConnectorState.autoSizeMm ?? 6,
            autoHeightMm: planeCutConnectorState.autoHeightMm ?? 4,
            unionFn,
            intersectFn,
          }
        : undefined
      const parentMat = parentWorldMatrix(objects, selectedObj.parentId ?? null)

      try {
        const pieces = await splitObjectByPlanePiecesAsync(
          selectedObj,
          cutPlaneState,
          subtractFn,
          keepSide,
          parentMat,
          connectorOpts
        )
        if (!pieces || pieces.length === 0) {
          setCutError(t("inspector.cut.errEmpty"))
          return null
        }
        lastPlaneCutRef.current = {
          objectId: selectedObj.id,
          beforeGeometry: selectedObj.geometry,
          planeState: {
            pos: { ...cutPlaneState.pos },
            rot: { ...cutPlaneState.rot },
          },
          connectorState: {
            config: { ...planeCutConnectorState.config },
            placements: planeCutConnectorState.placements.map((p) => ({ ...p })),
            selectedId: null,
            autoSizeMm: planeCutConnectorState.autoSizeMm,
            autoHeightMm: planeCutConnectorState.autoHeightMm,
          },
        }
        let nextSelectedIds: string[] = []
        commitObjects((prev) => {
          const { nextObjects, selectedResultIds } = applyCutPiecesToInstances(
            prev,
            selectedObj,
            pieces,
            uid
          )
          if (
            hasConnectors &&
            keepSide === "both" &&
            planeCutConnectorState.config.type === "dowel"
          ) {
            const grouped = wrapDowelCutResultsInGroup(
              nextObjects,
              selectedResultIds,
              selectedObj
            )
            nextSelectedIds = grouped.selectedIds
            return grouped.objects
          }
          nextSelectedIds = selectedResultIds
          return nextObjects
        })
        setPlaneCutConnectorState(DEFAULT_PLANE_CUT_CONNECTOR_STATE)
        return nextSelectedIds
      } catch (err) {
        if (err instanceof Error && /cancel/i.test(err.message)) return null
        console.error("[Addhole Plane Cut]", err)
        setCutError(t("inspector.cut.errEmpty"))
        return null
      } finally {
        setLoadingText("")
      }
    },
    [
      commitObjects,
      confirmBakeModifiersIfNeeded,
      cutPlaneState,
      objects,
      planeCutConnectorState,
      runCsgTask,
      selectedObj,
      setLoadingText,
      setShowLoadingOverlay,
      t,
    ]
  )

  const handleApplyCut = React.useCallback(async () => {
    const nextIds = await performCut("both")
    if (!nextIds?.length) return
    const keptId = nextIds.length >= 2 ? nextIds[1] : nextIds[0]
    setCutDeleteHover(false)
    lastCutObjectIdRef.current = keptId
    lastCutBoundsCenterRef.current = null
    setSelectedIds([keptId])
  }, [performCut, setSelectedIds])

  const handleDeleteCut = React.useCallback(async () => {
    const nextIds = await performCut("B")
    if (!nextIds?.length) return
    setCutDeleteHover(false)
    lastCutObjectIdRef.current = nextIds[0]
    lastCutBoundsCenterRef.current = null
    setSelectedIds(nextIds)
  }, [performCut, setSelectedIds])

  const lastOrganicTargetRef = React.useRef<string | null>(null)
  React.useEffect(() => {
    const nextTarget =
      toolMode === "cut" && selectedIds.length === 1 ? selectedIds[0] : null
    const savedLine = lastLineCutRef.current
    if (
      savedLine &&
      nextTarget === savedLine.objectId &&
      selectedObj?.geometry === savedLine.beforeGeometry
    ) {
      setCutToolMode("line")
      setLineCutState(savedLine.state)
      setCutError(null)
      lastOrganicTargetRef.current = nextTarget
      lastLineCutRef.current = null
      return
    }
    const saved = lastCurveCutRef.current
    if (
      saved &&
      nextTarget === saved.objectId &&
      selectedObj?.geometry === saved.beforeGeometry
    ) {
      setCutToolMode("curve")
      setOrganicCutState(saved.state)
      setCutError(null)
      lastOrganicTargetRef.current = nextTarget
      lastCurveCutRef.current = null
      return
    }
    if (nextTarget !== lastOrganicTargetRef.current) {
      lastOrganicTargetRef.current = nextTarget
      setOrganicCutState((prev) =>
        prev.points.length === 0 && !prev.closed
          ? prev
          : { ...prev, points: [], closed: false }
      )
      setOrganicCutSelfIntersection(false)
      setCutError(null)
    }
  }, [toolMode, selectedIds, selectedObj])

  const handleApplyCurveCut = React.useCallback(
    async (mode: "both" | "deleteSmallest") => {
      if (!selectedObj || selectedObj.isAssembly) return
      if (organicCutState.points.length < 3) {
        setCutError(t("inspector.cut.curveNeedClosed"))
        return
      }
      const effectiveState: OrganicCutState = organicCutState.closed
        ? organicCutState
        : { ...organicCutState, closed: true }
      if (!organicCutState.closed) {
        setOrganicCutState(effectiveState)
      }
      if (!(await confirmBakeModifiersIfNeeded([selectedObj]))) return
      trackToolUsed("curve_cut")
      setCutError(null)
      setLoadingText("Cutting...")
      // Show overlay at once only for big meshes (blocking work); otherwise the delayed overlay avoids flicker on fast cuts.
      const bigMesh = selectedObj ? getTriangleCount(selectedObj.geometry) > 100000 : false
      if (bigMesh) setShowLoadingOverlay(true)
      await new Promise((r) => setTimeout(r, bigMesh ? 30 : 0))

      const { subtractFn, unionFn, intersectFn } = createCsgOps(runCsgTask)

      try {
        const effectiveMode =
          mode === "deleteSmallest" && effectiveState.invertDeleteSide
            ? "deleteLargest"
            : mode
        const result = await splitObjectByOrganicCurveAsync(
          selectedObj,
          effectiveState,
          subtractFn,
          effectiveMode,
          intersectFn,
          unionFn,
          worldMatrixOf(objects, selectedObj)
        )
        if ("status" in result) {
          setCutError(
            result.status === "invalid"
              ? t("inspector.cut.curveNeedClosed")
              : t("inspector.cut.curveNotSplit")
          )
          return
        }
        lastCurveCutRef.current = {
          objectId: selectedObj.id,
          beforeGeometry: selectedObj.geometry,
          state: effectiveState,
        }
        let nextSelectedIds: string[] = []
        commitObjects((prev) => {
          const { nextObjects, selectedResultIds } = applyCutPiecesToInstances(
            prev,
            selectedObj,
            result.pieces,
            uid
          )
          if (mode === "both" && effectiveState.connector?.type === "dowel") {
            const grouped = wrapDowelCutResultsInGroup(
              nextObjects,
              selectedResultIds,
              selectedObj
            )
            nextSelectedIds = grouped.selectedIds
            return grouped.objects
          }
          nextSelectedIds = selectedResultIds
          return nextObjects
        })
        setOrganicCutState((prev) => ({ ...prev, points: [], closed: false }))
        setOrganicCutSelfIntersection(false)
        if (nextSelectedIds.length > 0) setSelectedIds([nextSelectedIds[0]])
      } catch (err) {
        if (err instanceof Error && /cancel/i.test(err.message)) return
        console.error("[Addhole Curve Cut]", err)
        setCutError(t("inspector.cut.errEmpty"))
      } finally {
        setLoadingText("")
      }
    },
    [
      commitObjects,
      confirmBakeModifiersIfNeeded,
      organicCutState,
      runCsgTask,
      selectedObj,
      setLoadingText,
      setSelectedIds,
      setShowLoadingOverlay,
      t,
    ]
  )

  const handleResampleCurvePoints = React.useCallback(
    (targetCount: number) => {
      const clamped = Math.max(4, Math.min(32, Math.round(targetCount)))
      const mesh = selectedObj
        ? sceneRef.current?.meshMap.get(selectedObj.id)
        : undefined
      setOrganicCutState((prev) => {
        if (prev.points.length < 3) {
          return { ...prev, autoLoopPoints: clamped }
        }
        return {
          ...prev,
          autoLoopPoints: clamped,
          points: resampleAndSnapClosedLoop(
            prev.points,
            clamped,
            mesh?.geometry
          ),
        }
      })
    },
    [sceneRef, selectedObj]
  )

  const handleApplyLineCut = React.useCallback(
    async (mode: "both" | "deleteSmallest") => {
      if (!selectedObj || selectedObj.isAssembly) return
      if (!hasLineBlade(lineCutState)) {
        setCutError(t("inspector.cut.lineNeedPoints"))
        return
      }
      setCutError(null)
      setCutDeleteHover(false)
      const ok = await confirmBakeModifiersIfNeeded([selectedObj])
      if (!ok) return
      setLoadingText("Cutting...")
      // Show overlay at once only for big meshes (blocking work); otherwise the delayed overlay avoids flicker on fast cuts.
      const bigMesh = selectedObj ? getTriangleCount(selectedObj.geometry) > 100000 : false
      if (bigMesh) setShowLoadingOverlay(true)
      await new Promise((r) => setTimeout(r, bigMesh ? 30 : 0))
      const effectiveMode: "both" | "deleteSmallest" | "deleteLargest" =
        mode === "deleteSmallest" && lineCutState.invertDeleteSide
          ? "deleteLargest"
          : mode
      const { subtractFn, unionFn, intersectFn } = createCsgOps(runCsgTask)

      try {
        const s = new THREE.Vector3()
        worldMatrixOf(objects, selectedObj).decompose(
          new THREE.Vector3(),
          new THREE.Quaternion(),
          s
        )
        const worldScale = Math.max(
          1e-4,
          (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3
        )
        const result = await splitObjectByLineAsync(
          selectedObj,
          lineCutState,
          subtractFn,
          effectiveMode,
          intersectFn,
          worldScale,
          unionFn,
          worldMatrixOf(objects, selectedObj)
        )
        if ("status" in result) {
          setCutError(
            result.status === "invalid"
              ? t("inspector.cut.lineNeedPoints")
              : t("inspector.cut.lineNotSplit")
          )
          return
        }
        lastLineCutRef.current = {
          objectId: selectedObj.id,
          beforeGeometry: selectedObj.geometry,
          state: {
            ...lineCutState,
            frontA: lineCutState.frontA ? { ...lineCutState.frontA } : null,
            frontB: lineCutState.frontB ? { ...lineCutState.frontB } : null,
            backA: lineCutState.backA ? { ...lineCutState.backA } : null,
            backB: lineCutState.backB ? { ...lineCutState.backB } : null,
            points: lineCutState.points?.map((p) => ({
              ...p,
              front: { ...p.front },
              back: { ...p.back },
            })),
            connector: lineCutState.connector
              ? { ...lineCutState.connector }
              : undefined,
          },
        }
        let nextSelectedIds: string[] = []
        commitObjects((prev) => {
          const { nextObjects, selectedResultIds } = applyCutPiecesToInstances(
            prev,
            selectedObj,
            result.pieces,
            uid
          )
          if (mode === "both" && lineCutState.connector?.type === "dowel") {
            const grouped = wrapDowelCutResultsInGroup(
              nextObjects,
              selectedResultIds,
              selectedObj
            )
            nextSelectedIds = grouped.selectedIds
            return grouped.objects
          }
          nextSelectedIds = selectedResultIds
          return nextObjects
        })
        if (nextSelectedIds.length > 0) setSelectedIds([nextSelectedIds[0]])
        setLineCutState((prev) => ({
          ...prev,
          frontA: null,
          frontB: null,
          backA: null,
          backB: null,
          points: undefined,
        }))
      } catch (err) {
        if (err instanceof Error && /cancel/i.test(err.message)) return
        console.error("[Addhole Line Cut]", err)
        setCutError(t("inspector.cut.errEmpty"))
      } finally {
        setLoadingText("")
      }
    },
    [
      commitObjects,
      confirmBakeModifiersIfNeeded,
      lineCutState,
      objects,
      runCsgTask,
      selectedObj,
      setLoadingText,
      setSelectedIds,
      setShowLoadingOverlay,
      t,
    ]
  )

  const handleInvertCut = React.useCallback(() => {
    if (cutToolMode === "line") {
      setLineCutState((prev) => ({
        ...prev,
        invertDeleteSide: !prev.invertDeleteSide,
      }))
      return
    }
    if (cutToolMode === "curve") {
      setOrganicCutState((prev) => ({
        ...prev,
        invertDeleteSide: !prev.invertDeleteSide,
      }))
      return
    }
    setCutPlaneStateRaw((prev) => {
      recordCutPlaneHistory(prev)
      const deg2rad = Math.PI / 180
      const q = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(
          prev.rot.x * deg2rad,
          prev.rot.y * deg2rad,
          prev.rot.z * deg2rad,
          "ZYX"
        )
      )
      q.multiply(
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI)
      )
      const e = new THREE.Euler().setFromQuaternion(q, "ZYX")
      const rad2deg = 180 / Math.PI
      return {
        ...prev,
        rot: {
          x: Math.round(e.x * rad2deg * 100) / 100,
          y: Math.round(e.y * rad2deg * 100) / 100,
          z: Math.round(e.z * rad2deg * 100) / 100,
        },
      }
    })
  }, [cutToolMode])

  return {
    cutToolMode,
    setCutToolMode,
    cutPlaneState,
    setCutPlaneState,
    setCutPlaneStateLive: setCutPlaneStateRaw,
    cutPlaneHistFlags,
    handleUndoCutPlane,
    handleRedoCutPlane,
    getLastCutPlanePastTs,
    getLastCutPlaneFutureTs,
    planeCutConnectorState,
    setPlaneCutConnectorState,
    organicCutState,
    setOrganicCutState,
    lineCutState,
    setLineCutState,
    organicCutSelfIntersection,
    setOrganicCutSelfIntersection,
    cutError,
    setCutError,
    cutDeleteHover,
    setCutDeleteHover,
    cutBoundsCm,
    resetCutPlaneToSelected,
    performCut,
    handleApplyCut,
    handleDeleteCut,
    handleApplyCurveCut,
    handleResampleCurvePoints,
    handleApplyLineCut,
    handleInvertCut,
  }
}
