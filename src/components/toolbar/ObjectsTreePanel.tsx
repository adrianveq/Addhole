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
import { childrenOf } from "../../utils/objectGroups"
import { partitionObjectsByPlate } from "../../utils/plateBounds"
import {
  isObjectsPanelMeshEntry,
  PANEL_HINT_FLASH_MS,
} from "../../utils/inspectorHintTools"
import { useLanguage } from "../../i18n/LanguageContext"
import { useViewportLayout } from "../../hooks/useViewportLayout"
import { Icon } from "../Icon"
import { ObjectsHeaderActions } from "./ObjectsHeaderActions"
import { ObjectsMeasurementsSection } from "./ObjectsMeasurementsSection"
import { ObjectsTreeRow } from "./ObjectsTreeRow"
import { useHierarchyDrag } from "./useHierarchyDrag"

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

export const ObjectsTreePanel = React.memo(function ObjectsTreePanel({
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
  const lastClickedObjectIdRef = React.useRef<string | null>(null)
  const lastPointerTypeRef = React.useRef<string>("mouse")
  const objectsScrollRef = React.useRef<HTMLDivElement | null>(null)
  const objectsMeshIdsRef = React.useRef<Set<string> | null>(null)
  const [objectsHintFlash, setObjectsHintFlash] = React.useState(false)

  const {
    draggingObjectId,
    suppressClickRef,
    beginHierarchyDrag,
    hierarchyDropStyle,
  } = useHierarchyDrag({
    scrollRef: objectsScrollRef,
    accentBorder,
    moveObjectInHierarchy,
  })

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
    <ObjectsHeaderActions
      accent={accent}
      editingGroupState={editingGroupState}
      exitGroupIsolation={exitGroupIsolation}
      currentFolderId={currentFolderId}
      navigateFolderBack={navigateFolderBack}
      canGroupSelected={canGroupSelected}
      selectedIdsCount={selectedIds.length}
      handleGroupSelected={handleGroupSelected}
      canUngroupSelected={canUngroupSelected}
      ungroupCount={ungroupCount}
      handleUngroupSelected={handleUngroupSelected}
      canSplitSelected={canSplitSelected}
      splitCount={splitCount}
      selectedObj={selectedObj}
      handleSplitSelected={handleSplitSelected}
      canUnifySelected={canUnifySelected}
      handleUnifySelected={handleUnifySelected}
    />
  )

  const sharedRowProps = {
    allObjects,
    editingGroupState,
    selectedIds,
    setSelectedIds,
    selectedObj,
    collapsedGroups,
    setCollapsedGroups,
    setCurrentFolderId,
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
    requestDeleteObjects,
    draggingObjectId,
    hierarchyDropStyle,
    handleRowPointerDown,
    handleRowContextMenu,
    handleHierarchyItemClick,
    glass,
    rSm,
    accent,
    accentBorder,
  }

  return (
    <div
      className={`addhole-objects-panel${objectsCollapsed ? " addhole-objects-panel-collapsed" : ""}${selectedObj ? "" : " addhole-objects-panel-no-inspector"}${objectsHintFlash ? " addhole-panel-hint-flash" : ""}`}
      style={
        {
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
        } as React.CSSProperties
      }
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
            aria-label={t("objects.count", {
              count: visibleListObjects.length,
            })}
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

                {!hasOutsideObjects ? (
                  visibleListObjects.map((o) => (
                    <ObjectsTreeRow
                      key={o.id}
                      {...sharedRowProps}
                      object={o}
                      siblings={visibleListObjects}
                    />
                  ))
                ) : (
                  <>
                    {platePartition.onPlate.map((o) => (
                      <ObjectsTreeRow
                        key={o.id}
                        {...sharedRowProps}
                        object={o}
                        siblings={platePartition.onPlate}
                      />
                    ))}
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
                    {platePartition.outside.map((o) => (
                      <ObjectsTreeRow
                        key={o.id}
                        {...sharedRowProps}
                        object={o}
                        siblings={platePartition.outside}
                      />
                    ))}
                  </>
                )}

                <ObjectsMeasurementsSection
                  measurements={measurements}
                  measureProportional={measureProportional}
                  lengthUnit={lengthUnit}
                  rSm={rSm}
                  accentBorder={accentBorder}
                  onToggleMeasureProportional={onToggleMeasureProportional}
                  onScaleMeasurement={onScaleMeasurement}
                  onToggleMeasurementVisible={onToggleMeasurementVisible}
                  onDeleteMeasurement={onDeleteMeasurement}
                  onClearMeasurements={onClearMeasurements}
                  onFlashMeasurement={onFlashMeasurement}
                />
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
                      THREE.MathUtils.clamp(
                        startH + (ev.clientY - startY),
                        minH,
                        520
                      )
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
})
