import * as React from "react"
import * as THREE from "three"
import {
  EditingGroupState,
  LengthUnit,
  SavedMeasurement,
  SceneControllerHandle,
  SceneObject,
  isTextSceneObject,
} from "../../types/editor"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { fmtTransform } from "../../utils/format"
import { formatMeasurePrefix } from "../../three/measureTool"
import { childrenOf } from "../../utils/objectGroups"
import { partitionObjectsByPlate } from "../../utils/plateBounds"
import {
  isObjectsPanelMeshEntry,
  PANEL_HINT_FLASH_MS,
} from "../../utils/inspectorHintTools"
import { ACCENT_GRADIENT, iconBtn } from "../../styles/uiStyles"
import { useLanguage } from "../../i18n/LanguageContext"
import { useViewportLayout } from "../../hooks/useViewportLayout"
import { Icon, ObjectMiniature } from "../Icon"
import { ObjectsListAppearancePopover } from "../AppearancePopover"
import { GroupMiniatureDots } from "./GroupMiniatureDots"

export interface ObjectsTreePanelProps {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  allObjects: SceneObject[]
  gridSizeCm?: number
  gridDepthCm?: number
  visibleListObjects: SceneObject[]
  currentFolderId: string | null
  setCurrentFolderId: (id: string | null) => void
  navigateFolderBack: () => void
  breadcrumbs: { id: string | null; name: string }[]
  canGroupSelected: boolean
  editingGroupState: EditingGroupState | null
  exitGroupIsolation: (nextSelectedIdsAfterExit?: string[]) => Promise<void>
  objectsCollapsed: boolean
  setObjectsCollapsed: React.Dispatch<React.SetStateAction<boolean>>
  selectedIds: string[]
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  handleGroupSelected: () => void
  canUngroupSelected: boolean
  handleUngroupSelected: () => void
  canSplitSelected: boolean
  splitCount: number
  handleSplitSelected: () => void
  canUnifySelected: boolean
  handleUnifySelected: () => void
  selectedObj: SceneObject | null
  objectsListHeight: number
  setObjectsListHeight: React.Dispatch<React.SetStateAction<number>>
  objectsPanelWidth: number
  setObjectsPanelWidth: React.Dispatch<React.SetStateAction<number>>
  collapsedGroups: Record<string, boolean>
  setCollapsedGroups: React.Dispatch<
    React.SetStateAction<Record<string, boolean>>
  >
  enterGroupIsolation: (groupId: string, initialChildIndex?: number) => void
  enterVectorEditor: (objectId: string) => void
  enterTextEditor: (objectId: string) => void
  editingTextId?: string | null
  colorPopoverId: string | null
  setColorPopoverId: React.Dispatch<React.SetStateAction<string | null>>
  renamingId: string | null
  setRenamingId: React.Dispatch<React.SetStateAction<string | null>>
  renameText: string
  setRenameText: React.Dispatch<React.SetStateAction<string>>
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
  onLinkInstances?: (ids: string[]) => void
  onRequestUnlinkInstance?: (id: string) => void
  beginHistorySession: () => void
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  moveObjectInHierarchy: (
    id: string,
    targetId: string,
    placement: "before" | "after" | "inside"
  ) => void
  requestDeleteObjects: (ids: string[]) => void
  marqueeSelectMode: boolean
  lengthUnit: LengthUnit
  measurements: SavedMeasurement[]
  measureProportional: boolean
  onToggleMeasureProportional?: () => void
  onScaleMeasurement?: (id: string, factor: number) => void
  onToggleMeasurementVisible?: (id: string) => void
  onDeleteMeasurement?: (id: string) => void
  onClearMeasurements?: () => void
  onFlashMeasurement?: (id: string) => void
  onOpenContextMenu?: (x: number, y: number) => void
}

export function ObjectsTreePanel({
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  allObjects,
  gridSizeCm,
  gridDepthCm,
  visibleListObjects,
  currentFolderId,
  setCurrentFolderId,
  navigateFolderBack,
  breadcrumbs,
  canGroupSelected,
  editingGroupState,
  exitGroupIsolation,
  objectsCollapsed,
  setObjectsCollapsed,
  selectedIds,
  setSelectedIds,
  handleGroupSelected,
  canUngroupSelected,
  handleUngroupSelected,
  canSplitSelected,
  splitCount,
  handleSplitSelected,
  canUnifySelected,
  handleUnifySelected,
  selectedObj,
  objectsListHeight,
  setObjectsListHeight,
  objectsPanelWidth,
  setObjectsPanelWidth,
  collapsedGroups,
  setCollapsedGroups,
  enterGroupIsolation,
  enterVectorEditor,
  enterTextEditor,
  editingTextId,
  colorPopoverId,
  setColorPopoverId,
  renamingId,
  setRenamingId,
  renameText,
  setRenameText,
  patchObject,
  onLinkInstances,
  onRequestUnlinkInstance,
  beginHistorySession,
  sceneRef,
  moveObjectInHierarchy,
  requestDeleteObjects,
  marqueeSelectMode,
  lengthUnit,
  measurements,
  measureProportional,
  onToggleMeasureProportional,
  onScaleMeasurement,
  onToggleMeasurementVisible,
  onDeleteMeasurement,
  onClearMeasurements,
  onFlashMeasurement,
  onOpenContextMenu,
}: ObjectsTreePanelProps) {
  const { t } = useLanguage()
  const { isPortraitMobile } = useViewportLayout()
  const isMobileExpanded = isPortraitMobile && !objectsCollapsed
  const [measurementsExpanded, setMeasurementsExpanded] = React.useState(true)
  const [editingMeasureId, setEditingMeasureId] = React.useState<string | null>(
    null
  )
  const [editingMeasureText, setEditingMeasureText] = React.useState("")
  const lastClickedObjectIdRef = React.useRef<string | null>(null)
  const lastPointerTypeRef = React.useRef<string>("mouse")
  const [draggingObjectId, setDraggingObjectId] = React.useState<string | null>(
    null
  )
  const [dropTarget, setDropTarget] = React.useState<{
    id: string
    placement: "before" | "after" | "inside"
  } | null>(null)
  const [dragPointerId, setDragPointerId] = React.useState<number | null>(null)
  const objectsScrollRef = React.useRef<HTMLDivElement | null>(null)
  const dragSessionRef = React.useRef<{
    id: string
    pointerId: number
    pointerType: string
    startX: number
    startY: number
    lastX: number
    lastY: number
    isDragging: boolean
    longPressTimer: number | null
  } | null>(null)
  const suppressClickRef = React.useRef(false)
  const objectsMeshIdsRef = React.useRef<Set<string> | null>(null)
  const [objectsHintFlash, setObjectsHintFlash] = React.useState(false)

  React.useEffect(() => {
    if (!objectsCollapsed) setObjectsHintFlash(false)
  }, [objectsCollapsed])

  React.useEffect(() => {
    objectsMeshIdsRef.current = null
  }, [currentFolderId, editingGroupState])

  React.useEffect(() => {
    const meshIds = new Set(
      visibleListObjects.filter(isObjectsPanelMeshEntry).map((o) => o.id)
    )
    if (objectsMeshIdsRef.current === null) {
      objectsMeshIdsRef.current = meshIds
      return
    }
    const prev = objectsMeshIdsRef.current
    const added = [...meshIds].filter((id) => !prev.has(id))
    objectsMeshIdsRef.current = meshIds
    if (!objectsCollapsed || added.length === 0) return
    setObjectsHintFlash(true)
    const timer = window.setTimeout(
      () => setObjectsHintFlash(false),
      PANEL_HINT_FLASH_MS
    )
    return () => window.clearTimeout(timer)
  }, [visibleListObjects, objectsCollapsed])

  const ungroupCount = selectedObj
    ? selectedObj.isAssembly
      ? childrenOf(allObjects, selectedObj.id).length
      : selectedObj.groupChildren?.length || 0
    : 0

  const isRootLevel = !editingGroupState && !currentFolderId
  const platePartition = React.useMemo(() => {
    if (!isRootLevel || !gridSizeCm || !gridDepthCm) {
      return { onPlate: visibleListObjects, outside: [] as SceneObject[] }
    }
    return partitionObjectsByPlate(
      allObjects,
      visibleListObjects,
      gridSizeCm,
      gridDepthCm
    )
  }, [isRootLevel, allObjects, visibleListObjects, gridSizeCm, gridDepthCm])
  const hasOutsideObjects = platePartition.outside.length > 0
  const allObjectsOutside =
    hasOutsideObjects && platePartition.onPlate.length === 0

  const resolveDropTarget = (
    clientX: number,
    clientY: number,
    draggedId: string
  ) => {
    const element = document
      .elementFromPoint(clientX, clientY)
      ?.closest<HTMLElement>("[data-hierarchy-id]")
    const id = element?.dataset.hierarchyId
    if (!element || !id || id === draggedId) return null

    const rect = element.getBoundingClientRect()
    const relativeY = (clientY - rect.top) / rect.height
    const placement =
      element.dataset.hierarchyContainer === "true" &&
      relativeY >= 0.25 &&
      relativeY <= 0.75
        ? "inside"
        : relativeY < 0.5
          ? "before"
          : "after"
    return { id, placement } as const
  }

  const beginHierarchyDrag = (
    id: string,
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (event.button !== 0 || !event.isPrimary) return
    if (
      event.target instanceof Element &&
      event.target.closest("button, input, textarea, select")
    ) {
      return
    }
    if (dragSessionRef.current?.longPressTimer != null) {
      window.clearTimeout(dragSessionRef.current.longPressTimer)
    }
    const isTouch = event.pointerType === "touch"
    const session = {
      id,
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      lastY: event.clientY,
      isDragging: false,
      longPressTimer: null as number | null,
    }
    if (isTouch) {
      session.longPressTimer = window.setTimeout(() => {
        const current = dragSessionRef.current
        if (!current || current !== session || current.isDragging) return
        current.longPressTimer = null
        current.isDragging = true
        suppressClickRef.current = true
        setDraggingObjectId(current.id)
        setDropTarget(
          resolveDropTarget(current.lastX, current.lastY, current.id)
        )
        navigator.vibrate?.(15)
      }, 350)
    }
    dragSessionRef.current = session
    setDragPointerId(event.pointerId)
  }

  React.useEffect(() => {
    if (dragPointerId === null) return

    const clearSessionTimer = (session: typeof dragSessionRef.current) => {
      if (session && session.longPressTimer != null) {
        window.clearTimeout(session.longPressTimer)
        session.longPressTimer = null
      }
    }

    const onPointerMove = (event: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || session.pointerId !== event.pointerId) return
      session.lastX = event.clientX
      session.lastY = event.clientY
      if (!session.isDragging) {
        const dist = Math.hypot(
          event.clientX - session.startX,
          event.clientY - session.startY
        )
        if (session.pointerType === "touch") {
          if (dist > 8) {
            clearSessionTimer(session)
            dragSessionRef.current = null
            setDragPointerId(null)
          }
          return
        }
        if (dist < 6) {
          return
        }
        session.isDragging = true
        setDraggingObjectId(session.id)
      }
      const scrollEl = objectsScrollRef.current
      if (scrollEl) {
        const rect = scrollEl.getBoundingClientRect()
        const edgePx = 28
        if (event.clientY < rect.top + edgePx) {
          scrollEl.scrollTop -= 8
        } else if (event.clientY > rect.bottom - edgePx) {
          scrollEl.scrollTop += 8
        }
      }
      setDropTarget(
        resolveDropTarget(event.clientX, event.clientY, session.id)
      )
    }

    const onTouchMove = (event: TouchEvent) => {
      if (dragSessionRef.current?.isDragging) {
        event.preventDefault()
      }
    }

    const onContextMenu = (event: MouseEvent) => {
      if (dragSessionRef.current?.pointerType === "touch") {
        event.preventDefault()
      }
    }

    const finishDrag = (event: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || session.pointerId !== event.pointerId) return
      clearSessionTimer(session)
      if (session.isDragging) {
        const destination = resolveDropTarget(
          event.clientX,
          event.clientY,
          session.id
        )
        if (destination) {
          moveObjectInHierarchy(
            session.id,
            destination.id,
            destination.placement
          )
        }
        suppressClickRef.current = true
        window.setTimeout(() => {
          suppressClickRef.current = false
        }, 0)
      }
      dragSessionRef.current = null
      setDragPointerId(null)
      setDraggingObjectId(null)
      setDropTarget(null)
    }

    const cancelDrag = (event: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || session.pointerId !== event.pointerId) return
      if (session.isDragging && session.pointerType === "touch") return
      clearSessionTimer(session)
      dragSessionRef.current = null
      setDragPointerId(null)
      setDraggingObjectId(null)
      setDropTarget(null)
    }

    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("touchmove", onTouchMove, { passive: false })
    window.addEventListener("contextmenu", onContextMenu)
    window.addEventListener("pointerup", finishDrag)
    window.addEventListener("pointercancel", cancelDrag)
    return () => {
      clearSessionTimer(dragSessionRef.current)
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("touchmove", onTouchMove)
      window.removeEventListener("contextmenu", onContextMenu)
      window.removeEventListener("pointerup", finishDrag)
      window.removeEventListener("pointercancel", cancelDrag)
    }
  }, [dragPointerId, moveObjectInHierarchy])

  const hierarchyDropStyle = (id: string): React.CSSProperties => {
    if (dropTarget?.id !== id) return {}
    if (dropTarget.placement === "inside") {
      return {
        boxShadow: `inset 0 0 0 1px ${accentBorder}`,
        backgroundColor: "rgba(13,148,136,0.22)",
      }
    }
    return {
      boxShadow:
        dropTarget.placement === "before"
          ? `inset 0 2px ${accentBorder}`
          : `inset 0 -2px ${accentBorder}`,
    }
  }

  const handleHierarchyItemClick = (
    object: SceneObject,
    siblings: SceneObject[],
    event: React.MouseEvent,
    parentIdToFocus?: string
  ) => {
    if (suppressClickRef.current) {
      event.preventDefault()
      event.stopPropagation()
      suppressClickRef.current = false
      return
    }
    if (event.shiftKey) {
      const anchorId =
        lastClickedObjectIdRef.current ??
        selectedIds[selectedIds.length - 1] ??
        null
      const anchorIdx = anchorId
        ? siblings.findIndex((s) => s.id === anchorId)
        : -1
      const targetIdx = siblings.findIndex((s) => s.id === object.id)
      if (anchorIdx !== -1 && targetIdx !== -1) {
        const start = Math.min(anchorIdx, targetIdx)
        const end = Math.max(anchorIdx, targetIdx)
        const rangeIds = siblings.slice(start, end + 1).map((s) => s.id)
        if (event.ctrlKey || event.metaKey) {
          setSelectedIds((current) =>
            Array.from(new Set([...current, ...rangeIds]))
          )
        } else {
          setSelectedIds(rangeIds)
        }
      } else {
        setSelectedIds([object.id])
        lastClickedObjectIdRef.current = object.id
      }
    } else if (
      event.ctrlKey ||
      event.metaKey ||
      marqueeSelectMode ||
      (typeof PointerEvent !== "undefined" &&
        event.nativeEvent instanceof PointerEvent &&
        event.nativeEvent.pointerType === "touch")
    ) {
      lastClickedObjectIdRef.current = object.id
      setSelectedIds((current) =>
        current.includes(object.id)
          ? current.filter((id) => id !== object.id)
          : [...current, object.id]
      )
    } else {
      lastClickedObjectIdRef.current = object.id
      if (parentIdToFocus !== undefined) {
        setCurrentFolderId(parentIdToFocus)
      }
      setSelectedIds([object.id])
    }
    if (isTextSceneObject(object)) {
      enterTextEditor(object.id)
    }
  }

  const handleRowPointerDown = (
    id: string,
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    lastPointerTypeRef.current = event.pointerType
    beginHierarchyDrag(id, event)
  }

  const handleRowContextMenu = (
    id: string,
    event: React.MouseEvent<HTMLDivElement>
  ) => {
    if (!onOpenContextMenu) return
    const nativePointerType =
      "pointerType" in event.nativeEvent
        ? (event.nativeEvent as PointerEvent).pointerType
        : lastPointerTypeRef.current
    if (nativePointerType === "touch") return
    event.preventDefault()
    event.stopPropagation()
    if (!selectedIds.includes(id)) {
      setSelectedIds([id])
    }
    onOpenContextMenu(event.clientX, event.clientY)
  }

  function renderAssemblyChild(
    object: SceneObject,
    siblings: SceneObject[],
    parentId: string
  ): React.ReactNode {
    const selected = selectedIds.includes(object.id)
    const isLinkedSibling =
      !selected &&
      Boolean(
        selectedObj?.instanceGroupId &&
          object.instanceGroupId === selectedObj.instanceGroupId
      )
    const directChildren = object.isAssembly
      ? childrenOf(allObjects, object.id)
      : []
    const isLegacyGroup = Boolean((object.groupChildren?.length || 0) > 1)
    const isGroup = Boolean(object.isAssembly) || isLegacyGroup
    const firstChild = object.isAssembly
      ? directChildren[0] || null
      : isLegacyGroup
        ? object.groupChildren![0]
        : null
    const secondChild = object.isAssembly
      ? directChildren[1] || null
      : isLegacyGroup
        ? object.groupChildren![1]
        : null
    const isExpanded = isGroup && collapsedGroups[object.id] === false
    const groupCount = object.isAssembly
      ? directChildren.length
      : object.groupChildren?.length || 0

    return (
      <div
        key={object.id}
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          gap: 3,
        }}
      >
        <div
          data-hierarchy-id={object.id}
          data-hierarchy-container={object.isAssembly ? "true" : undefined}
          onPointerDown={(event) => handleRowPointerDown(object.id, event)}
          onContextMenu={(event) => handleRowContextMenu(object.id, event)}
          onClick={(event) =>
            handleHierarchyItemClick(object, siblings, event, parentId)
          }
          onDoubleClick={(event) => {
            event.stopPropagation()
            if (object.vectorData) {
              enterVectorEditor(object.id)
            } else if (object.isAssembly) {
              setCurrentFolderId(object.id)
              setSelectedIds(directChildren[0] ? [directChildren[0].id] : [])
            } else if (isLegacyGroup) {
              enterGroupIsolation(object.id, 0)
            } else {
              setCurrentFolderId(parentId)
              setSelectedIds([object.id])
            }
          }}
          title={isGroup ? t("objects.doubleClickGroup") : undefined}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            padding: "6px 7px",
            borderRadius: Math.min(5, rSm),
            backgroundColor: selected
              ? "rgba(13,148,136,0.26)"
              : isLinkedSibling
                ? "rgba(56, 189, 248, 0.09)"
                : isGroup
                  ? "rgba(255, 255, 255, 0.08)"
                  : "rgba(255,255,255,0.04)",
            border: `1px solid ${
              selected
                ? accentBorder
                : isLinkedSibling
                  ? "rgba(56, 189, 248, 0.45)"
                  : isGroup
                    ? "rgba(255,255,255,0.14)"
                    : "transparent"
            }`,
            cursor: draggingObjectId === object.id ? "grabbing" : "grab",
            touchAction: draggingObjectId === object.id ? "none" : "pan-y",
            userSelect: "none",
            WebkitTouchCallout: "none",
            fontSize: 12.5,
            fontWeight: isGroup ? 700 : 400,
            opacity: draggingObjectId === object.id ? 0.72 : 1,
            transform: draggingObjectId === object.id ? "scale(1.01)" : undefined,
            boxShadow:
              draggingObjectId === object.id
                ? `0 4px 14px rgba(0,0,0,0.35), inset 0 0 0 1px ${accentBorder}`
                : undefined,
            ...hierarchyDropStyle(object.id),
          }}
        >
          <span
            data-hierarchy-row-spacer="true"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              minWidth: 0,
              flex: 1,
            }}
          >
            {isGroup && (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation()
                  setCollapsedGroups((previous) => ({
                    ...previous,
                    [object.id]: isExpanded,
                  }))
                }}
                onDoubleClick={(event) => event.stopPropagation()}
                style={{
                  background: "none",
                  border: "none",
                  color: accentBorder,
                  padding: 0,
                  display: "inline-flex",
                  alignItems: "center",
                  cursor: "pointer",
                  flexShrink: 0,
                }}
              >
                <Icon
                  name={isExpanded ? "chevron-down" : "chevron-right"}
                  size={14}
                />
              </button>
            )}

            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                setColorPopoverId((current) =>
                  current === object.id ? null : object.id
                )
              }}
              onDoubleClick={(event) => {
                event.stopPropagation()
                if (object.vectorData) enterVectorEditor(object.id)
              }}
              title={isGroup ? t("objects.group") : t("objects.objectColor")}
              style={{
                position: "relative",
                width: 16,
                height: 16,
                background: "none",
                border: "none",
                padding: 0,
                flexShrink: 0,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              {isGroup ? (
                object.isHole ? (
                  <span
                    style={{
                      width: 16,
                      height: 16,
                      borderRadius: 99,
                      backgroundColor: "#EF4444",
                      border: "1px solid #FCA5A5",
                      color: "#FFFFFF",
                      display: "inline-flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Icon name="holeIcon" size={12} />
                  </span>
                ) : (
                  <GroupMiniatureDots
                    objects={allObjects}
                    group={object}
                    firstChild={firstChild}
                    secondChild={secondChild}
                  />
                )
              ) : object.vectorData ? (
                <Icon name="vector" size={14} />
              ) : isTextSceneObject(object) ? (
                <Icon name="textShape" size={14} />
              ) : (
                <ObjectMiniature
                  isHole={object.isHole}
                  color={object.color}
                  geometry={object.geometry}
                  size={14}
                />
              )}
            </button>

            {renamingId === object.id ? (
              <input
                autoFocus
                value={renameText}
                onClick={(event) => event.stopPropagation()}
                onDoubleClick={(event) => event.stopPropagation()}
                onChange={(event) => setRenameText(event.target.value)}
                onBlur={() => {
                  if (renameText.trim()) {
                    patchObject(object.id, (item) => ({
                      ...item,
                      name: renameText.trim(),
                    }))
                  }
                  setRenamingId(null)
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    if (renameText.trim()) {
                      patchObject(object.id, (item) => ({
                        ...item,
                        name: renameText.trim(),
                      }))
                    }
                    setRenamingId(null)
                  } else if (event.key === "Escape") {
                    setRenamingId(null)
                  }
                }}
                style={{
                  width: "100%",
                  height: 20,
                  borderRadius: 4,
                  border: `1px solid ${accentBorder}`,
                  background: "#1A2028",
                  color: "#FFF",
                  fontSize: 12,
                  padding: "0 5px",
                  outline: "none",
                }}
              />
            ) : (
              <>
                <span
                  onDoubleClick={(event) => {
                    if (object.vectorData) {
                      event.stopPropagation()
                      enterVectorEditor(object.id)
                    } else if (isGroup) {
                      event.stopPropagation()
                      if (object.isAssembly) {
                        setCurrentFolderId(object.id)
                        setSelectedIds(
                          directChildren[0] ? [directChildren[0].id] : []
                        )
                      } else {
                        enterGroupIsolation(object.id, 0)
                      }
                    } else {
                      event.stopPropagation()
                      setRenamingId(object.id)
                      setRenameText(object.name)
                    }
                  }}
                  title={object.name}
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    opacity: object.visible ? 1 : 0.45,
                    touchAction: "none",
                  }}
                >
                  {object.name}
                  {isGroup && (
                    <span
                      style={{
                        color: accentBorder,
                        fontSize: 11,
                        fontWeight: 700,
                        marginLeft: 5,
                      }}
                    >
                      ({groupCount})
                    </span>
                  )}
                </span>
                {isTextSceneObject(object) && editingTextId !== object.id && (
                  <button
                    type="button"
                    onPointerDown={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation()
                      enterTextEditor(object.id)
                    }}
                    title={t("objects.edit")}
                    aria-label={t("objects.edit")}
                    style={{
                      ...iconBtn("#94A3B8"),
                      width: 14,
                      height: 14,
                      minHeight: 0,
                      lineHeight: 1,
                      opacity: 0.65,
                      flexShrink: 0,
                      marginLeft: 2,
                    }}
                  >
                    <Icon name="edit" size={11} />
                  </button>
                )}
              </>
            )}
          </span>

          <span
            onDoubleClick={(event) => event.stopPropagation()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              onPointerDown={(event) => event.stopPropagation()}
              title={
                object.instanceGroupId
                  ? t("objects.linkedInstance")
                  : t("objects.linkAsInstance")
              }
              onClick={(event) => {
                event.stopPropagation()
                if (
                  object.instanceGroupId &&
                  onRequestUnlinkInstance &&
                  (selectedIds.length <= 1 ||
                    !selectedIds.includes(object.id) ||
                    allObjects
                      .filter((item) => selectedIds.includes(item.id))
                      .every(
                        (item) =>
                          item.instanceGroupId === object.instanceGroupId
                      ))
                ) {
                  onRequestUnlinkInstance(object.id)
                  return
                }
                if (
                  selectedIds.length > 1 &&
                  selectedIds.includes(object.id) &&
                  onLinkInstances
                ) {
                  onLinkInstances(selectedIds)
                  return
                }
                patchObject(object.id, (item) => ({
                  ...item,
                  instanceGroupId: item.instanceGroupId
                    ? undefined
                    : `inst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                }))
              }}
              style={{
                ...iconBtn(object.instanceGroupId ? "#38BDF8" : "#64748B"),
                opacity: object.instanceGroupId ? 1 : 0.75,
              }}
            >
              <Icon name="link" size={12} />
            </button>
            <button
              type="button"
              title="Hide / Show (H)"
              onClick={(event) => {
                event.stopPropagation()
                patchObject(object.id, (item) => ({
                  ...item,
                  visible: !item.visible,
                }))
              }}
              style={iconBtn("#94A3B8")}
            >
              <Icon name={object.visible ? "eye" : "eye-off"} size={13} />
            </button>
            <button
              type="button"
              title="Delete (Del)"
              onClick={(event) => {
                event.stopPropagation()
                requestDeleteObjects([object.id])
              }}
              style={iconBtn("#FCA5A5")}
            >
              <Icon name="trash" size={13} />
            </button>
          </span>
        </div>

        {isExpanded && object.isAssembly && (
          <div
            style={{
              marginLeft: 14,
              paddingLeft: 8,
              borderLeft: "1.5px solid rgba(20, 184, 166, 0.35)",
              display: "flex",
              flexDirection: "column",
              gap: 3,
            }}
          >
            {directChildren.map((child) =>
              renderAssemblyChild(child, directChildren, object.id)
            )}
          </div>
        )}
        {isExpanded && !object.isAssembly && object.groupChildren && (
          <div
            style={{
              marginLeft: 14,
              paddingLeft: 8,
              borderLeft: "1.5px solid rgba(20, 184, 166, 0.35)",
              display: "flex",
              flexDirection: "column",
              gap: 3,
            }}
          >
            {object.groupChildren.map((child, childIndex) => (
              <div
                key={`${object.id}_c_${childIndex}`}
                onClick={(event) => {
                  event.stopPropagation()
                  enterGroupIsolation(object.id, childIndex)
                }}
                title="Click to edit this part inside group"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 7,
                  padding: "4.5px 7px",
                  borderRadius: Math.min(4, rSm),
                  backgroundColor: "rgba(26, 32, 40, 0.55)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  fontSize: 11.5,
                  color: "#CBD5E1",
                  cursor: "pointer",
                }}
              >
                <ObjectMiniature
                  isHole={child.isHole}
                  color={child.color}
                  geometry={child.geometry}
                  size={12}
                />
                <span
                  title={child.name}
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {child.name}
                </span>
              </div>
            ))}
          </div>
        )}
        {colorPopoverId === object.id && (
          <ObjectsListAppearancePopover
            object={object}
            glass={glass}
            rSm={rSm}
            accent={accent}
            accentBorder={accentBorder}
            patchObject={patchObject}
            beginHistorySession={beginHistorySession}
            sceneRef={sceneRef}
            onClose={() => setColorPopoverId(null)}
          />
        )}
      </div>
    )
  }

  if (visibleListObjects.length === 0) return null

  const hasHeaderActions = Boolean(
    editingGroupState ||
      currentFolderId ||
      canGroupSelected ||
      canUngroupSelected ||
      canSplitSelected ||
      canUnifySelected
  )
  const headerActions = (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        flexShrink: 0,
      }}
    >
      {editingGroupState ? (
        <button
          type="button"
          onClick={() => exitGroupIsolation()}
          style={{
            height: 24,
            padding: "0 9px",
            borderRadius: 4,
            border: "none",
            backgroundColor: accent,
            backgroundImage: ACCENT_GRADIENT,
            color: "#FFF",
            fontSize: 11.5,
            fontWeight: 700,
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            cursor: "pointer",
          }}
        >
          <Icon name="check" size={12} />
          <span>{t("objects.done")}</span>
        </button>
      ) : (
        <>
          {currentFolderId && (
            <button
              type="button"
              title={t("objects.stepUp")}
              onClick={navigateFolderBack}
              style={{
                height: 24,
                padding: "0 10px",
                borderRadius: 4,
                border: "none",
                backgroundColor: accent,
                backgroundImage: ACCENT_GRADIENT,
                color: "#FFF",
                fontSize: 12,
                fontWeight: 700,
                lineHeight: 1,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
                cursor: "pointer",
                boxSizing: "border-box",
              }}
            >
              <span style={{ lineHeight: 1 }}>{t("objects.done")}</span>
            </button>
          )}
          {canGroupSelected && (
            <button
              type="button"
              title={t("objects.groupTitle")}
              aria-label={t("objects.groupAria", {
                count: selectedIds.length,
              })}
              onClick={handleGroupSelected}
              style={{
                height: 24,
                padding: "0 7px",
                borderRadius: 4,
                border: "none",
                backgroundColor: accent,
                backgroundImage: ACCENT_GRADIENT,
                color: "#FFF",
                display: "inline-flex",
                justifyContent: "center",
                alignItems: "center",
                gap: 4,
                cursor: "pointer",
              }}
            >
              <span style={{ fontSize: 11.5 }}>
                {t("objects.group")} ({selectedIds.length})
              </span>
            </button>
          )}
          {canUngroupSelected && (
            <button
              type="button"
              title={t("objects.ungroupTitle", { count: ungroupCount })}
              aria-label={t("objects.ungroupTitle", {
                count: ungroupCount,
              })}
              onClick={handleUngroupSelected}
              style={{
                height: 24,
                padding: "0 7px",
                borderRadius: 4,
                border: "1px solid rgba(255,255,255,0.18)",
                backgroundColor: "rgba(255,255,255,0.1)",
                color: "#F8FAFC",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
                cursor: "pointer",
              }}
            >
              <span style={{ fontSize: 11.5 }}>
                {t("objects.ungroup")} ({ungroupCount})
              </span>
            </button>
          )}
          {canSplitSelected && selectedObj && (
            <button
              type="button"
              title={
                selectedObj.isAssembly || selectedObj.groupChildren?.length
                  ? t("objects.splitGroupTitle")
                  : t("objects.splitPartsTitle")
              }
              aria-label={t("objects.splitAria", { count: splitCount })}
              onClick={handleSplitSelected}
              style={{
                minWidth: 40,
                height: 24,
                padding: "0 5px",
                borderRadius: 4,
                border: "1px solid rgba(255,255,255,0.18)",
                backgroundColor: "rgba(255,255,255,0.1)",
                color: "#F8FAFC",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 3,
                cursor: "pointer",
              }}
            >
              <Icon name="split" size={14} />
              <span style={{ fontSize: 11.5 }}>({splitCount})</span>
            </button>
          )}
          {canUnifySelected && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              title={t("objects.unifyTitle")}
              aria-label={t("objects.unifyTitle")}
              onClick={handleUnifySelected}
              style={{
                width: 26,
                height: 24,
                padding: 0,
                borderRadius: 4,
                border: "1px solid rgba(255,255,255,0.18)",
                backgroundColor: "rgba(255,255,255,0.1)",
                color: "#34D399",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              <Icon name="check" size={14} strokeWidth={2.6} />
            </button>
          )}
        </>
      )}
    </div>
  )

  return (
    <div
      className={`addhole-objects-panel${objectsCollapsed ? " addhole-objects-panel-collapsed" : ""}${selectedObj ? "" : " addhole-objects-panel-no-inspector"}${objectsHintFlash ? " addhole-panel-hint-flash" : ""}`}
      style={{
        ...glass,
        width: objectsCollapsed ? undefined : objectsPanelWidth,
        minWidth: objectsCollapsed ? undefined : "fit-content",
        maxWidth: "calc(100vw - 28px)",
        borderRadius: radius,
        padding: objectsCollapsed ? "6px 8px" : "6px 3px 4px 8px",
        position: "relative",
        display: "flex",
        flexDirection: "column",
        gap: objectsCollapsed ? 0 : 6,
        pointerEvents: "auto",
        "--addhole-mobile-panel-height": `${objectsListHeight}px`,
      } as React.CSSProperties}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 12,
          color: "#94A3B8",
          fontWeight: 700,
          minHeight: 24,
          gap: 6,
          paddingRight: objectsCollapsed ? 0 : 5,
          ...(isMobileExpanded
            ? {
                ...glass,
                borderRadius: radius,
              }
            : undefined),
        }}
      >
        <button
          type="button"
          onPointerDown={(event) => event.stopPropagation()}
          title={objectsCollapsed ? t("objects.expand") : t("objects.collapse")}
          aria-label={
            objectsCollapsed ? t("objects.expand") : t("objects.collapse")
          }
          onClick={() => setObjectsCollapsed((v) => !v)}
          style={{
            background: "none",
            border: "none",
            color: "#94A3B8",
            fontFamily: "inherit",
            fontSize: 12.5,
            fontWeight: 700,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "flex-start",
            flex: 1,
            minWidth: 0,
            whiteSpace: "nowrap",
            gap: 5,
            padding: 0,
            cursor: "pointer",
          }}
        >
          <Icon name="objects" size={16} />
          <span
            style={{
              fontSize: 12.5,
              fontWeight: 700,
              color: "#94A3B8",
              lineHeight: "16px",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {t("objects.title")}
          </span>
          <span
            data-testid="objects-count"
            aria-label={t("objects.count", { count: visibleListObjects.length })}
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: accentBorder,
              flexShrink: 0,
            }}
          >
            ({visibleListObjects.length})
          </span>
          <Icon
            name={objectsCollapsed ? "chevron-right" : "chevron-down"}
            size={13}
          />
        </button>

        {!objectsCollapsed && !isPortraitMobile && headerActions}
      </div>

      {!objectsCollapsed &&
        (() => {
          const bodyContent = (
            <>
              {isMobileExpanded && hasHeaderActions && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: 6,
                    flexShrink: 0,
                  }}
                >
                  {headerActions}
                </div>
              )}
          <div
            ref={objectsScrollRef}
            className="addhole-objects-scroll"
            onPointerDown={(e) => {
              lastPointerTypeRef.current = e.pointerType
            }}
            onContextMenu={(e) => {
              if (!onOpenContextMenu) return
              const nativePointerType =
                "pointerType" in e.nativeEvent
                  ? (e.nativeEvent as PointerEvent).pointerType
                  : lastPointerTypeRef.current
              if (nativePointerType === "touch") return
              e.preventDefault()
              e.stopPropagation()
              onOpenContextMenu(e.clientX, e.clientY)
            }}
            style={{
              height: objectsListHeight,
              maxHeight: 540,
              overflowY: "auto",
              overscrollBehavior: "contain",
              touchAction: draggingObjectId ? "none" : "pan-y",
              userSelect: draggingObjectId ? "none" : undefined,
              contain: "inline-size",
              paddingRight: 5,
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            {!editingGroupState && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "nowrap",
                  gap: 4,
                  fontSize: 11.5,
                  height: 16,
                  minWidth: 0,
                  flexShrink: 0,
                  overflow: "hidden",
                  whiteSpace: "nowrap",
                }}
              >
                {allObjectsOutside ? (
                  <span
                    style={{
                      padding: "0 2px",
                      color: accentBorder,
                      fontWeight: 700,
                      fontSize: 11.5,
                      lineHeight: "16px",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      minWidth: 0,
                    }}
                    title={t("objects.outside")}
                  >
                    {t("objects.outside")}
                  </span>
                ) : (
                  breadcrumbs.map((crumb, bIdx) => {
                    const isLast = bIdx === breadcrumbs.length - 1
                    const label = crumb.name
                    return (
                      <React.Fragment key={crumb.id ?? "scene"}>
                        {bIdx > 0 && (
                          <span
                            style={{
                              color: "#64748B",
                              fontWeight: 600,
                              flexShrink: 0,
                            }}
                          >
                            /
                          </span>
                        )}
                        {isLast ? (
                          <span
                            style={{
                              padding: "0 2px",
                              color: accentBorder,
                              fontWeight: 700,
                              fontSize: 11.5,
                              lineHeight: "16px",
                              maxWidth: 110,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              minWidth: 0,
                              flexShrink: 1,
                            }}
                            title={label}
                          >
                            {label}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              if (crumb.id !== currentFolderId) {
                                setCurrentFolderId(crumb.id)
                                setSelectedIds(crumb.id ? [crumb.id] : [])
                              }
                            }}
                            style={{
                              background: "none",
                              border: "none",
                              padding: "0 2px",
                              color: "#CBD5E1",
                              fontWeight: 500,
                              fontSize: 11.5,
                              lineHeight: "16px",
                              cursor: "pointer",
                              maxWidth: 110,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              minWidth: 0,
                              flexShrink: 1,
                            }}
                            title={label}
                          >
                            {label}
                          </button>
                        )}
                      </React.Fragment>
                    )
                  })
                )}
              </div>
            )}
            {(() => {
              const renderTopLevelObject = (
                o: SceneObject,
                siblings: SceneObject[]
              ) => {
                const sel = selectedIds.includes(o.id)
                const isLinkedSibling =
                  !sel &&
                  Boolean(
                    selectedObj?.instanceGroupId &&
                      o.instanceGroupId === selectedObj.instanceGroupId
                  )
                const directKids = o.isAssembly ? childrenOf(allObjects, o.id) : []
                const isLegacyGroup = Boolean((o.groupChildren?.length || 0) > 1)
                const isGroup =
                  !editingGroupState && (Boolean(o.isAssembly) || isLegacyGroup)
                const firstChild = o.isAssembly
                  ? directKids[0] || null
                  : isLegacyGroup
                    ? o.groupChildren![0]
                    : null
                const secondChild = o.isAssembly
                  ? directKids[1] || null
                  : isLegacyGroup
                    ? o.groupChildren![1]
                    : null
                const isGroupExpanded = isGroup && collapsedGroups[o.id] === false
                const groupCount = o.isAssembly
                  ? directKids.length
                  : o.groupChildren?.length || 0

                return (
                  <div
                    key={o.id}
                    style={{
                      position: "relative",
                      display: "flex",
                      flexDirection: "column",
                      gap: 3,
                    }}
                  >
                    <div
                      data-hierarchy-id={o.id}
                      data-hierarchy-container={o.isAssembly ? "true" : undefined}
                      onPointerDown={(e) => handleRowPointerDown(o.id, e)}
                      onContextMenu={(e) => handleRowContextMenu(o.id, e)}
                      onClick={(e) => handleHierarchyItemClick(o, siblings, e)}
                    onDoubleClick={(e) => {
                      if (o.vectorData) {
                        e.stopPropagation()
                        enterVectorEditor(o.id)
                      } else if (isGroup && e.target === e.currentTarget) {
                        if (o.isAssembly) {
                          setCurrentFolderId(o.id)
                          setSelectedIds(
                            directKids[0] ? [directKids[0].id] : []
                          )
                        } else {
                          enterGroupIsolation(o.id, 0)
                        }
                      }
                    }}
                    title={isGroup ? t("objects.doubleClickGroup") : undefined}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                      padding: "6px 7px",
                      borderRadius: Math.min(5, rSm),
                      backgroundColor: sel
                        ? "rgba(13,148,136,0.26)"
                        : isLinkedSibling
                          ? "rgba(56, 189, 248, 0.09)"
                          : isGroup
                            ? "rgba(255, 255, 255, 0.08)"
                            : "rgba(255,255,255,0.04)",
                      border: `1px solid ${
                        sel
                          ? accentBorder
                          : isLinkedSibling
                            ? "rgba(56, 189, 248, 0.45)"
                            : isGroup
                              ? "rgba(255,255,255,0.14)"
                              : "transparent"
                      }`,
                      borderLeftWidth: sel ? 3 : 1,
                      cursor: draggingObjectId === o.id ? "grabbing" : "grab",
                      touchAction: draggingObjectId === o.id ? "none" : "pan-y",
                      userSelect: "none",
                      WebkitTouchCallout: "none",
                      fontSize: 12.5,
                      fontWeight: isGroup ? 700 : 400,
                      opacity: draggingObjectId === o.id ? 0.72 : 1,
                      transform:
                        draggingObjectId === o.id ? "scale(1.01)" : undefined,
                      boxShadow:
                        draggingObjectId === o.id
                          ? `0 4px 14px rgba(0,0,0,0.35), inset 0 0 0 1px ${accentBorder}`
                          : undefined,
                      ...hierarchyDropStyle(o.id),
                    }}
                  >
                    <span
                      data-hierarchy-row-spacer="true"
                      onDoubleClick={(e) => {
                        if (o.vectorData) {
                          e.stopPropagation()
                          enterVectorEditor(o.id)
                        } else if (isGroup && e.target === e.currentTarget) {
                          e.stopPropagation()
                          if (o.isAssembly) {
                            setCurrentFolderId(o.id)
                            setSelectedIds(
                              directKids[0] ? [directKids[0].id] : []
                            )
                          } else {
                            enterGroupIsolation(o.id, 0)
                          }
                        }
                      }}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      {isGroup && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setCollapsedGroups((prev) => ({
                              ...prev,
                              [o.id]: isGroupExpanded,
                            }))
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                          style={{
                            background: "none",
                            border: "none",
                            color: accentBorder,
                            padding: 0,
                            display: "inline-flex",
                            alignItems: "center",
                            cursor: "pointer",
                            flexShrink: 0,
                          }}
                        >
                          <Icon
                            name={
                              isGroupExpanded
                                ? "chevron-down"
                                : "chevron-right"
                            }
                            size={14}
                          />
                        </button>
                      )}

                      {isGroup ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setColorPopoverId((cur) =>
                              cur === o.id ? null : o.id
                            )
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                          title={t("objects.group")}
                          style={{
                            position: "relative",
                            width: 16,
                            height: 16,
                            background: "none",
                            border: "none",
                            padding: 0,
                            flexShrink: 0,
                            cursor: "pointer",
                            display: "inline-flex",
                            alignItems: "center",
                            justifyContent: "center",
                            color: accentBorder,
                          }}
                        >
                          {o.isHole ? (
                            <span
                              style={{
                                width: 16,
                                height: 16,
                                borderRadius: 99,
                                backgroundColor: "#EF4444",
                                border: "1px solid #FCA5A5",
                                color: "#FFFFFF",
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              <Icon name="holeIcon" size={12} />
                            </span>
                          ) : (
                            <GroupMiniatureDots
                              objects={allObjects}
                              group={o}
                              firstChild={firstChild}
                              secondChild={secondChild}
                            />
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setColorPopoverId((cur) =>
                              cur === o.id ? null : o.id
                            )
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation()
                            if (o.vectorData) enterVectorEditor(o.id)
                          }}
                          style={{
                            background: "none",
                            border: "none",
                            padding: 0,
                            display: "inline-flex",
                            alignItems: "center",
                            cursor: "pointer",
                          }}
                        >
                          {o.vectorData ? (
                            <Icon name="vector" size={14} />
                          ) : isTextSceneObject(o) ? (
                            <Icon name="textShape" size={14} />
                          ) : (
                            <ObjectMiniature
                              isHole={o.isHole}
                              color={o.color}
                              geometry={o.geometry}
                              size={14}
                            />
                          )}
                        </button>
                      )}

                      {renamingId === o.id ? (
                        <input
                          autoFocus
                          value={renameText}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameText(e.target.value)}
                          onBlur={() => {
                            if (renameText.trim()) {
                              patchObject(o.id, (it) => ({
                                ...it,
                                name: renameText.trim(),
                              }))
                            }
                            setRenamingId(null)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              if (renameText.trim()) {
                                patchObject(o.id, (it) => ({
                                  ...it,
                                  name: renameText.trim(),
                                }))
                              }
                              setRenamingId(null)
                            } else if (e.key === "Escape") {
                              setRenamingId(null)
                            }
                          }}
                          style={{
                            width: "100%",
                            height: 20,
                            borderRadius: 4,
                            border: `1px solid ${accentBorder}`,
                            background: "#1A2028",
                            color: "#FFF",
                            fontSize: 12,
                            padding: "0 5px",
                            outline: "none",
                          }}
                        />
                      ) : (
                        <>
                          <span
                            onDoubleClick={(e) => {
                              e.stopPropagation()
                              if (o.vectorData) {
                                enterVectorEditor(o.id)
                              } else {
                                setRenamingId(o.id)
                                setRenameText(o.name)
                              }
                            }}
                            title={o.name}
                            style={{
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                              opacity: o.visible ? 1 : 0.45,
                              touchAction: "none",
                            }}
                          >
                            {o.name}
                            {isGroup && (
                              <span
                                style={{
                                  color: accentBorder,
                                  fontSize: 11,
                                  fontWeight: 700,
                                  marginLeft: 5,
                                }}
                              >
                                ({groupCount})
                              </span>
                            )}
                          </span>
                          {isTextSceneObject(o) && editingTextId !== o.id && (
                            <button
                              type="button"
                              onPointerDown={(e) => e.stopPropagation()}
                              onDoubleClick={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation()
                                enterTextEditor(o.id)
                              }}
                              title={t("objects.edit")}
                              aria-label={t("objects.edit")}
                              style={{
                                ...iconBtn("#94A3B8"),
                                width: 14,
                                height: 14,
                                minHeight: 0,
                                lineHeight: 1,
                                opacity: 0.65,
                                flexShrink: 0,
                                marginLeft: 2,
                              }}
                            >
                              <Icon name="edit" size={11} />
                            </button>
                          )}
                        </>
                      )}
                    </span>

                    <span
                      onDoubleClick={(e) => e.stopPropagation()}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 6,
                        flexShrink: 0,
                      }}
                    >
                      <button
                        type="button"
                        onPointerDown={(e) => e.stopPropagation()}
                        title={
                          o.instanceGroupId
                            ? t("objects.linkedInstance")
                            : t("objects.linkAsInstance")
                        }
                        onClick={(e) => {
                          e.stopPropagation()
                          if (
                            o.instanceGroupId &&
                            onRequestUnlinkInstance &&
                            (selectedIds.length <= 1 ||
                              !selectedIds.includes(o.id) ||
                              allObjects
                                .filter((item) => selectedIds.includes(item.id))
                                .every(
                                  (item) =>
                                    item.instanceGroupId === o.instanceGroupId
                                ))
                          ) {
                            onRequestUnlinkInstance(o.id)
                            return
                          }
                          if (
                            selectedIds.length > 1 &&
                            selectedIds.includes(o.id) &&
                            onLinkInstances
                          ) {
                            onLinkInstances(selectedIds)
                            return
                          }
                          patchObject(o.id, (item) => ({
                            ...item,
                            instanceGroupId: item.instanceGroupId
                              ? undefined
                              : `inst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                          }))
                        }}
                        style={{
                          ...iconBtn(o.instanceGroupId ? "#38BDF8" : "#64748B"),
                          opacity: o.instanceGroupId ? 1 : 0.75,
                        }}
                      >
                        <Icon name="link" size={12} />
                      </button>
                      <button
                        type="button"
                        title={t("objects.hideShow")}
                        onClick={(e) => {
                          e.stopPropagation()
                          patchObject(o.id, (it) => ({
                            ...it,
                            visible: !it.visible,
                          }))
                        }}
                        style={iconBtn("#94A3B8")}
                      >
                        <Icon name={o.visible ? "eye" : "eye-off"} size={13} />
                      </button>
                      <button
                        type="button"
                        title={t("objects.deleteTitle")}
                        onClick={(e) => {
                          e.stopPropagation()
                          requestDeleteObjects([o.id])
                        }}
                        style={iconBtn("#FCA5A5")}
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    </span>
                  </div>

                  {isGroupExpanded && o.isAssembly && (
                    <div
                      style={{
                        marginLeft: 14,
                        paddingLeft: 8,
                        borderLeft: "1.5px solid rgba(20, 184, 166, 0.35)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 3,
                      }}
                    >
                      {directKids.map((child) =>
                        renderAssemblyChild(child, directKids, o.id)
                      )}
                    </div>
                  )}

                  {isGroupExpanded && !o.isAssembly && o.groupChildren && (
                    <div
                      style={{
                        marginLeft: 14,
                        paddingLeft: 8,
                        borderLeft: "1.5px solid rgba(20, 184, 166, 0.35)",
                        display: "flex",
                        flexDirection: "column",
                        gap: 3,
                      }}
                    >
                      {o.groupChildren.map((child, cIdx) => (
                        <div
                          key={`${o.id}_c_${cIdx}`}
                          onClick={(e) => {
                            e.stopPropagation()
                            enterGroupIsolation(o.id, cIdx)
                          }}
                          title={t("objects.editPartInGroup")}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 7,
                            padding: "4.5px 7px",
                            borderRadius: Math.min(4, rSm),
                            backgroundColor: "rgba(26, 32, 40, 0.55)",
                            border: "1px solid rgba(255,255,255,0.06)",
                            fontSize: 11.5,
                            color: "#CBD5E1",
                            cursor: "pointer",
                          }}
                        >
                          <ObjectMiniature
                            isHole={child.isHole}
                            color={child.color}
                            geometry={child.geometry}
                            size={12}
                          />
                          <span
                            title={child.name}
                            style={{
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {child.name}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {colorPopoverId === o.id && (
                    <ObjectsListAppearancePopover
                      object={o}
                      glass={glass}
                      rSm={rSm}
                      accent={accent}
                      accentBorder={accentBorder}
                      patchObject={patchObject}
                      beginHistorySession={beginHistorySession}
                      sceneRef={sceneRef}
                      onClose={() => setColorPopoverId(null)}
                    />
                  )}
                </div>
              )
              }

              if (!hasOutsideObjects) {
                return visibleListObjects.map((o) =>
                  renderTopLevelObject(o, visibleListObjects)
                )
              }

              return (
                <>
                  {platePartition.onPlate.map((o) =>
                    renderTopLevelObject(o, platePartition.onPlate)
                  )}
                  {!allObjectsOutside && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        fontSize: 11.5,
                        fontWeight: 700,
                        lineHeight: "16px",
                        color: accentBorder,
                        height: 16,
                        padding: "0 2px",
                        marginTop: 2,
                        whiteSpace: "nowrap",
                      }}
                      title={t("objects.outside")}
                    >
                      {t("objects.outside")}
                    </div>
                  )}
                  {platePartition.outside.map((o) =>
                    renderTopLevelObject(o, platePartition.outside)
                  )}
                </>
              )
            })()}
            {measurements.length > 0 &&
              (() => {
                const anyVisible = measurements.some((m) => m.visible)
                return (
                  <div
                    style={{
                      position: "relative",
                      display: "flex",
                      flexDirection: "column",
                      gap: 3,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 6,
                        padding: "6px 7px",
                        borderRadius: Math.min(5, rSm),
                        backgroundColor: "rgba(255, 255, 255, 0.08)",
                        border: "1px solid rgba(255,255,255,0.14)",
                        fontSize: 12.5,
                        fontWeight: 700,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => setMeasurementsExpanded((v) => !v)}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                          flex: 1,
                          minWidth: 0,
                          border: "none",
                          background: "transparent",
                          color: "inherit",
                          font: "inherit",
                          cursor: "pointer",
                          padding: 0,
                          textAlign: "left",
                        }}
                      >
                        <span
                          style={{
                            color: "#A855F7",
                            display: "inline-flex",
                            alignItems: "center",
                            flexShrink: 0,
                          }}
                        >
                          <Icon
                            name={
                              measurementsExpanded
                                ? "chevron-down"
                                : "chevron-right"
                            }
                            size={14}
                          />
                        </span>
                        <span
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            color: "#A855F7",
                            flexShrink: 0,
                          }}
                        >
                          <Icon name="measure" size={14} />
                        </span>
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {t("measure.title")}{" "}
                          <span style={{ color: "#A855F7", fontWeight: 700 }}>
                            ({measurements.length})
                          </span>
                        </span>
                      </button>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          flexShrink: 0,
                        }}
                      >
                        {onToggleMeasureProportional && (
                          <button
                            type="button"
                            title={
                              measureProportional
                                ? t("measure.propOn")
                                : t("measure.propOff")
                            }
                            aria-label={t("measure.propAria")}
                            onClick={(e) => {
                              e.stopPropagation()
                              onToggleMeasureProportional()
                            }}
                            style={iconBtn(
                              measureProportional ? accentBorder : "#FCA5A5"
                            )}
                          >
                            <Icon
                              name={measureProportional ? "lock" : "unlock"}
                              size={12}
                            />
                          </button>
                        )}
                        {onToggleMeasurementVisible && (
                          <button
                            type="button"
                            title={
                              anyVisible
                                ? t("measure.hideAll")
                                : t("measure.showAll")
                            }
                            aria-label={
                              anyVisible
                                ? t("measure.hideAll")
                                : t("measure.showAll")
                            }
                            onClick={(e) => {
                              e.stopPropagation()
                              const target = !anyVisible
                              for (const m of measurements) {
                                if (m.visible !== target) {
                                  onToggleMeasurementVisible(m.id)
                                }
                              }
                            }}
                            style={iconBtn("#94A3B8")}
                          >
                            <Icon
                              name={anyVisible ? "eye" : "eye-off"}
                              size={13}
                            />
                          </button>
                        )}
                        {onClearMeasurements && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              onClearMeasurements()
                            }}
                            title={t("measure.deleteAll")}
                            aria-label={t("measure.deleteAll")}
                            style={iconBtn("#FCA5A5")}
                          >
                            <Icon name="trash" size={13} />
                          </button>
                        )}
                      </span>
                    </div>
                    {measurementsExpanded && (
                      <div
                        style={{
                          marginLeft: 14,
                          paddingLeft: 8,
                          borderLeft: "1.5px solid rgba(168, 85, 247, 0.38)",
                          display: "flex",
                          flexDirection: "column",
                          gap: 3,
                        }}
                      >
                        {measurements.map((m, i) => {
                          const displayDist = lengthToDisplay(
                            m.distanceCm / 10,
                            lengthUnit
                          )
                          const formattedDist = fmtTransform(displayDist)
                          return (
                            <div
                              key={m.id}
                              onClick={() => onFlashMeasurement?.(m.id)}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 6,
                                padding: "4px 7px",
                                borderRadius: Math.min(5, rSm),
                                backgroundColor: "rgba(255,255,255,0.04)",
                                border: "1px solid transparent",
                                fontSize: 12,
                                opacity: m.visible ? 1 : 0.5,
                                cursor: "pointer",
                              }}
                            >
                              <span
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 6,
                                  minWidth: 0,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                                title={t("measure.itemTitle", {
                                  index: i + 1,
                                  dist: formattedDist,
                                  unit: lengthUnit,
                                })}
                              >
                                <span
                                  style={{
                                    display: "inline-flex",
                                    alignItems: "center",
                                    color: "#A855F7",
                                    flexShrink: 0,
                                  }}
                                >
                                  {m.kind === "circle" ? (
                                    <svg
                                      width="13"
                                      height="13"
                                      viewBox="0 0 16 16"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.8"
                                      strokeLinecap="round"
                                    >
                                      <circle cx="8" cy="8" r="4.5" />
                                      <line x1="3.1" y1="12.9" x2="12.9" y2="3.1" />
                                    </svg>
                                  ) : m.kind === "arc" ? (
                                    <svg
                                      width="13"
                                      height="13"
                                      viewBox="0 0 16 16"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.8"
                                      strokeLinecap="round"
                                    >
                                      <circle cx="8" cy="8" r="4.5" />
                                    </svg>
                                  ) : m.kind === "edge" ? (
                                    <svg
                                      width="13"
                                      height="13"
                                      viewBox="0 0 16 16"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.8"
                                      strokeLinecap="round"
                                    >
                                      <line x1="3.6" y1="12.4" x2="12.4" y2="3.6" />
                                      <line x1="2.2" y1="11" x2="5" y2="13.8" strokeWidth="1.5" />
                                      <line x1="11" y1="2.2" x2="13.8" y2="5" strokeWidth="1.5" />
                                    </svg>
                                  ) : (
                                    <Icon name="measure" size={12} />
                                  )}
                                </span>
                                {editingMeasureId === m.id ? (
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    autoFocus
                                    onFocus={(e) => e.currentTarget.select()}
                                    value={editingMeasureText}
                                    onChange={(e) =>
                                      setEditingMeasureText(e.target.value)
                                    }
                                    onClick={(e) => e.stopPropagation()}
                                    onKeyDown={(e) => {
                                      e.stopPropagation()
                                      if (e.key === "Enter") {
                                        const parsed = parseFloat(
                                          editingMeasureText.replace(",", ".")
                                        )
                                        setEditingMeasureId(null)
                                        const targetMm =
                                          lengthFromDisplay(
                                            parsed,
                                            lengthUnit
                                          ) * 10
                                        if (
                                          Number.isFinite(targetMm) &&
                                          targetMm > 0 &&
                                          m.distanceCm > 0
                                        ) {
                                          onScaleMeasurement?.(
                                            m.id,
                                            targetMm / m.distanceCm
                                          )
                                        }
                                      } else if (e.key === "Escape") {
                                        setEditingMeasureId(null)
                                      }
                                    }}
                                    onBlur={() => {
                                      const parsed = parseFloat(
                                        editingMeasureText.replace(",", ".")
                                      )
                                      setEditingMeasureId(null)
                                      const targetMm =
                                        lengthFromDisplay(parsed, lengthUnit) *
                                        10
                                      if (
                                        Number.isFinite(targetMm) &&
                                        targetMm > 0 &&
                                        m.distanceCm > 0
                                      ) {
                                        onScaleMeasurement?.(
                                          m.id,
                                          targetMm / m.distanceCm
                                        )
                                      }
                                    }}
                                    style={{
                                      width: 64,
                                      height: 18,
                                      borderRadius: 4,
                                      border: "1px solid #A855F7",
                                      backgroundColor:
                                        "rgba(15, 23, 42, 0.9)",
                                      color: "#F8FAFC",
                                      padding: "0 4px",
                                      fontSize: 11.5,
                                      fontWeight: 600,
                                      outline: "none",
                                      fontVariantNumeric: "tabular-nums",
                                    }}
                                  />
                                ) : (
                                  <span
                                    onDoubleClick={(e) => {
                                      e.stopPropagation()
                                      setEditingMeasureId(m.id)
                                      setEditingMeasureText(formattedDist)
                                    }}
                                    title={t("measure.editDim")}
                                    style={{
                                      fontVariantNumeric: "tabular-nums",
                                      cursor: "text",
                                    }}
                                  >
                                    {m.label ||
                                      `${
                                        m.kind === "circle" || m.kind === "edge"
                                          ? ""
                                          : formatMeasurePrefix(m.kind)
                                      }${formattedDist} ${lengthUnit}`}
                                  </span>
                                )}
                              </span>
                              <span
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 6,
                                  flexShrink: 0,
                                }}
                              >
                                {onToggleMeasurementVisible && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onToggleMeasurementVisible(m.id)
                                    }}
                                    title={
                                      m.visible
                                        ? t("measure.hide")
                                        : t("measure.show")
                                    }
                                    aria-label={
                                      m.visible
                                        ? t("measure.hide")
                                        : t("measure.show")
                                    }
                                    style={iconBtn("#94A3B8")}
                                  >
                                    <Icon
                                      name={m.visible ? "eye" : "eye-off"}
                                      size={13}
                                    />
                                  </button>
                                )}
                                {onDeleteMeasurement && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onDeleteMeasurement(m.id)
                                    }}
                                    title={t("measure.delete")}
                                    aria-label={t("measure.delete")}
                                    style={iconBtn("#FCA5A5")}
                                  >
                                    <Icon name="trash" size={13} />
                                  </button>
                                )}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })()}
          </div>

          <div
            title={t("objects.resizeVert")}
            onPointerDown={(e) => {
              e.stopPropagation()
              const startY = e.clientY
              const minH = isPortraitMobile ? 124 : 88
              const startH = Math.max(minH, objectsListHeight)
              const onMove = (ev: PointerEvent) =>
                setObjectsListHeight(
                  THREE.MathUtils.clamp(startH + (ev.clientY - startY), minH, 520)
                )
              const onUp = () => {
                window.removeEventListener("pointermove", onMove)
                window.removeEventListener("pointerup", onUp)
              }
              window.addEventListener("pointermove", onMove)
              window.addEventListener("pointerup", onUp)
            }}
            style={{
              position: "relative",
              height: 11,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "ns-resize",
              touchAction: "none",
              zIndex: 5,
            }}
          >
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                left: 0,
                right: 0,
                top: -10,
                bottom: -10,
              }}
            />
            <div
              style={{
                width: 32,
                height: 3,
                borderRadius: 99,
                backgroundColor: "rgba(148, 163, 184, 0.36)",
              }}
            />
          </div>
            </>
          )
          return isMobileExpanded ? (
            <div
              className="addhole-mobile-panel-body addhole-mobile-objects-body"
              style={{ ...glass, borderRadius: radius }}
            >
              {bodyContent}
            </div>
          ) : (
            bodyContent
          )
        })()}

      {!objectsCollapsed && (
        <div
          className="addhole-panel-width-resize-handle"
          title={t("objects.resizeHoriz")}
          onPointerDown={(event) => {
            event.stopPropagation()
            const startX = event.clientX
            const startWidth = objectsPanelWidth
            const onMove = (moveEvent: PointerEvent) => {
              setObjectsPanelWidth(
                THREE.MathUtils.clamp(
                  startWidth + (moveEvent.clientX - startX),
                  220,
                  520
                )
              )
            }
            const onUp = () => {
              window.removeEventListener("pointermove", onMove)
              window.removeEventListener("pointerup", onUp)
            }
            window.addEventListener("pointermove", onMove)
            window.addEventListener("pointerup", onUp)
          }}
        >
          <div />
        </div>
      )}
    </div>
  )
}
