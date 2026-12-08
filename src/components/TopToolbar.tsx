import * as React from "react"
import * as THREE from "three"
import { APP_VERSION, PALETTE } from "../constants/editorConfig"
import { EditingGroupState, SceneObject, isTextSceneObject } from "../types/editor"
import { childrenOf } from "../utils/objectGroups"
import {
  isObjectsPanelMeshEntry,
  PANEL_HINT_FLASH_MS,
} from "../utils/inspectorHintTools"
import { iconBtn, UiTheme } from "../styles/uiStyles"
import { Icon, ObjectMiniature } from "./Icon"

export function TopToolbar({
  topOffset,
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  sqToolBtn,
  setAboutModalOpen,
  onNewProject,
  onSaveProject,
  onExport,
  onExport3mf,
  onSnapshot,
  onSnapshotSettings,
  canSaveProject,
  uiTheme,
  onChangeUiTheme,
  onResetUiTheme,
  onTriggerFileInput,
  addMenuOpen,
  setAddMenuOpen,
  marqueeSelectMode,
  setMarqueeSelectMode,
  allObjects,
  currentFolderId,
  setCurrentFolderId,
  navigateFolderBack,
  breadcrumbs,
  canGroupSelected,
  editingGroupState,
  exitGroupIsolation,
  histFlags,
  handleUndo,
  handleRedo,
  copySelected,
  cutSelected,
  pasteSelected,
  duplicateSelected,
  hasClipboard,
  visibleListObjects,
  objectsCollapsed,
  inspectorCollapsed,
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
  handleUnifyGroup,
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
  colorPopoverId,
  setColorPopoverId,
  renamingId,
  setRenamingId,
  renameText,
  setRenameText,
  patchObject,
  moveObjectInList,
  moveObjectInHierarchy,
  requestDeleteObjects,
}: {
  topOffset: number
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  sqToolBtn: (active?: boolean) => React.CSSProperties
  setAboutModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  onNewProject: () => void
  onSaveProject: () => void
  onExport: () => void
  onExport3mf: () => void
  onSnapshot: () => void
  onSnapshotSettings: () => void
  canSaveProject: boolean
  uiTheme: UiTheme
  onChangeUiTheme: (patch: Partial<UiTheme>) => void
  onResetUiTheme: () => void
  onTriggerFileInput: () => void
  addMenuOpen: boolean
  setAddMenuOpen: React.Dispatch<React.SetStateAction<boolean>>
  marqueeSelectMode: boolean
  setMarqueeSelectMode: React.Dispatch<React.SetStateAction<boolean>>
  allObjects: SceneObject[]
  currentFolderId: string | null
  setCurrentFolderId: (id: string | null) => void
  navigateFolderBack: () => void
  breadcrumbs: { id: string | null; name: string }[]
  canGroupSelected: boolean
  editingGroupState: EditingGroupState | null
  exitGroupIsolation: (nextSelectedIdsAfterExit?: string[]) => Promise<void>
  histFlags: { canUndo: boolean; canRedo: boolean }
  handleUndo: () => void
  handleRedo: () => void
  copySelected: () => void
  cutSelected: () => void
  pasteSelected: () => void
  duplicateSelected: () => void
  hasClipboard: boolean
  visibleListObjects: SceneObject[]
  objectsCollapsed: boolean
  inspectorCollapsed: boolean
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
  handleUnifyGroup: (groupId: string) => void
  selectedObj: SceneObject | null
  objectsListHeight: number
  setObjectsListHeight: React.Dispatch<React.SetStateAction<number>>
  objectsPanelWidth: number
  setObjectsPanelWidth: React.Dispatch<React.SetStateAction<number>>
  collapsedGroups: Record<string, boolean>
  setCollapsedGroups: React.Dispatch<React.SetStateAction<Record<string, boolean>>>
  enterGroupIsolation: (groupId: string, initialChildIndex?: number) => void
  enterVectorEditor: (objectId: string) => void
  enterTextEditor: (objectId: string) => void
  colorPopoverId: string | null
  setColorPopoverId: React.Dispatch<React.SetStateAction<string | null>>
  renamingId: string | null
  setRenamingId: React.Dispatch<React.SetStateAction<string | null>>
  renameText: string
  setRenameText: React.Dispatch<React.SetStateAction<string>>
  patchObject: (id: string, fn: (o: SceneObject) => SceneObject, recordHistory?: boolean) => void
  moveObjectInList: (id: string, direction: -1 | 1) => void
  moveObjectInHierarchy: (
    id: string,
    targetId: string,
    placement: "before" | "after" | "inside"
  ) => void
  requestDeleteObjects: (ids: string[]) => void
}) {
  const [mainMenuOpen, setMainMenuOpen] = React.useState(false)
  const mainMenuRef = React.useRef<HTMLDivElement>(null)
  const [draggingObjectId, setDraggingObjectId] = React.useState<string | null>(
    null
  )
  const [dropTarget, setDropTarget] = React.useState<{
    id: string
    placement: "before" | "after" | "inside"
  } | null>(null)
  const [dragPointerId, setDragPointerId] = React.useState<number | null>(null)
  const colorEditSessionRef = React.useRef<string | null>(null)
  const dragSessionRef = React.useRef<{
    id: string
    pointerId: number
    startX: number
    startY: number
    isDragging: boolean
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

  const startColorEdit = (id: string) => {
    if (colorEditSessionRef.current === id) return
    colorEditSessionRef.current = id
    patchObject(id, (object) => object)
  }
  const ungroupCount = selectedObj
    ? selectedObj.isAssembly
      ? childrenOf(allObjects, selectedObj.id).length
      : selectedObj.groupChildren?.length || 0
    : 0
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
    dragSessionRef.current = {
      id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      isDragging: false,
    }
    setDragPointerId(event.pointerId)
  }

  React.useEffect(() => {
    if (dragPointerId === null) return

    const onPointerMove = (event: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || session.pointerId !== event.pointerId) return
      if (!session.isDragging) {
        if (
          Math.hypot(
            event.clientX - session.startX,
            event.clientY - session.startY
          ) < 6
        ) {
          return
        }
        session.isDragging = true
        setDraggingObjectId(session.id)
      }
      setDropTarget(
        resolveDropTarget(event.clientX, event.clientY, session.id)
      )
    }

    const finishDrag = (event: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || session.pointerId !== event.pointerId) return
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
      dragSessionRef.current = null
      setDragPointerId(null)
      setDraggingObjectId(null)
      setDropTarget(null)
    }

    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", finishDrag)
    window.addEventListener("pointercancel", cancelDrag)
    return () => {
      window.removeEventListener("pointermove", onPointerMove)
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

  React.useEffect(() => {
    if (!mainMenuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!mainMenuRef.current?.contains(event.target as Node)) {
        setMainMenuOpen(false)
      }
    }
    window.addEventListener("pointerdown", onPointerDown)
    return () => window.removeEventListener("pointerdown", onPointerDown)
  }, [mainMenuOpen])

  const closeMenu = () => setMainMenuOpen(false)

  const menuItem = (
    label: string,
    icon: string,
    onClick: () => void,
    disabled = false,
    itemStyle?: React.CSSProperties
  ) => (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        if (disabled) return
        closeMenu()
        onClick()
      }}
      style={{
        width: "100%",
        padding: "7px 10px",
        borderRadius: Math.min(5, rSm),
        border: "none",
        background: "transparent",
        color: "#F8FAFC",
        fontSize: 12.5,
        fontWeight: 600,
        display: "flex",
        alignItems: "center",
        gap: 8,
        cursor: disabled ? "not-allowed" : "pointer",
        textAlign: "left",
        opacity: disabled ? 0.4 : 1,
        ...itemStyle,
      }}
      className="adivi-ctx-btn"
    >
      <Icon name={icon} size={14} />
      <span>{label}</span>
    </button>
  )

  function renderAssemblyChild(
    object: SceneObject,
    siblings: SceneObject[],
    parentId: string
  ): React.ReactNode {
    const selected = selectedIds.includes(object.id)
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
    const index = siblings.findIndex((sibling) => sibling.id === object.id)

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
          onPointerDown={(event) => beginHierarchyDrag(object.id, event)}
          onClick={(event) => {
            if (suppressClickRef.current) {
              event.preventDefault()
              event.stopPropagation()
              suppressClickRef.current = false
              return
            }
            if (
              event.shiftKey ||
              event.ctrlKey ||
              event.metaKey ||
              marqueeSelectMode ||
              (typeof PointerEvent !== "undefined" &&
                event.nativeEvent instanceof PointerEvent &&
                event.nativeEvent.pointerType === "touch")
            ) {
              setSelectedIds((current) =>
                current.includes(object.id)
                  ? current.filter((id) => id !== object.id)
                  : [...current, object.id]
              )
            } else {
              setCurrentFolderId(parentId)
              setSelectedIds([object.id])
            }
              if (isTextSceneObject(object)) {
                enterTextEditor(object.id)
              }
          }}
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
          title={isGroup ? "Double-click bar to enter group" : undefined}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 6,
            padding: "6px 7px",
            borderRadius: Math.min(5, rSm),
            backgroundColor: selected
              ? "rgba(13,148,136,0.26)"
              : isGroup
                ? "rgba(255, 255, 255, 0.08)"
                : "rgba(255,255,255,0.04)",
            border: `1px solid ${
              selected
                ? accentBorder
                : isGroup
                  ? "rgba(255,255,255,0.14)"
                  : "transparent"
            }`,
            cursor: draggingObjectId === object.id ? "grabbing" : "grab",
            touchAction: "none",
            fontSize: 12.5,
            fontWeight: isGroup ? 700 : 400,
            opacity: draggingObjectId === object.id ? 0.55 : 1,
            ...hierarchyDropStyle(object.id),
          }}
        >
          <span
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
              title={isGroup ? "Group" : "Object color"}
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
                  <>
                    <span
                      style={{
                        position: "absolute",
                        top: 0,
                        right: 0,
                        width: 11,
                        height: 11,
                        borderRadius: 99,
                        backgroundColor: secondChild
                          ? secondChild.isHole
                            ? "#F87171"
                            : secondChild.color || object.color
                          : object.color,
                        border: "1px solid rgba(255,255,255,0.7)",
                      }}
                    />
                    <span
                      style={{
                        position: "absolute",
                        bottom: 0,
                        left: 0,
                        width: 11,
                        height: 11,
                        borderRadius: 99,
                        backgroundColor: firstChild
                          ? firstChild.isHole
                            ? "#F87171"
                            : firstChild.color || object.color
                          : object.color,
                        border: "1px solid rgba(255,255,255,0.7)",
                      }}
                    />
                  </>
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
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  opacity: object.visible ? 1 : 0.45,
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
            )}
          </span>

          <span
            onDoubleClick={(event) => event.stopPropagation()}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              title="Move up"
              disabled={index <= 0}
              onClick={(event) => {
                event.stopPropagation()
                moveObjectInList(object.id, -1)
              }}
              style={{
                ...iconBtn(index <= 0 ? "#475569" : "#94A3B8"),
                opacity: index <= 0 ? 0.35 : 1,
              }}
            >
              <Icon name="arrow-up" size={12} />
            </button>
            <button
              type="button"
              title="Move down"
              disabled={index === siblings.length - 1}
              onClick={(event) => {
                event.stopPropagation()
                moveObjectInList(object.id, 1)
              }}
              style={{
                ...iconBtn(
                  index === siblings.length - 1 ? "#475569" : "#94A3B8"
                ),
                opacity: index === siblings.length - 1 ? 0.35 : 1,
              }}
            >
              <Icon name="arrow-down" size={12} />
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
            {isGroup && (
              <button
                type="button"
                onPointerDown={(event) => event.stopPropagation()}
                title="Unify group into one mesh"
                aria-label={`Unify ${object.name} into one mesh`}
                onClick={(event) => {
                  event.stopPropagation()
                  handleUnifyGroup(object.id)
                }}
                style={iconBtn("#34D399")}
              >
                <Icon name="check" size={13} strokeWidth={2.6} />
              </button>
            )}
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
      </div>
    )
  }

  return (
    <div
      className={`adivi-top-toolbar${objectsCollapsed ? "" : " adivi-top-toolbar-expanded"}${inspectorCollapsed ? "" : " adivi-mobile-inspector-open"}`}
      style={{
        position: "absolute",
        top: topOffset,
        left: 14,
        width: 520,
        maxWidth: "calc(100vw - 28px)",
        display: "flex",
        flexDirection: "column",
        gap: 7,
        zIndex: 15,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 5,
          flexWrap: "nowrap",
          width: "max-content",
          maxWidth: "100%",
          overflow: "visible",
          pointerEvents: "auto",
        }}
      >
        <div
          ref={mainMenuRef}
          onPointerDown={(event) => event.stopPropagation()}
          style={{ position: "relative", flexShrink: 0 }}
        >
          <button
            type="button"
            title="Menu"
            onClick={() => setMainMenuOpen((open) => !open)}
            style={sqToolBtn(mainMenuOpen)}
          >
            <img
              src="/addhole-logo-64.png"
              alt=""
              width={26}
              height={26}
              style={{
                display: "block",
                borderRadius: 3,
                objectFit: "cover",
                filter: mainMenuOpen
                  ? "brightness(0.18) saturate(0.55)"
                  : "none",
              }}
            />
          </button>
          {mainMenuOpen && (
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                ...glass,
                position: "absolute",
                top: 40,
                left: 0,
                width: 228,
                borderRadius: rSm,
                padding: 5,
                display: "flex",
                flexDirection: "column",
                gap: 2,
                zIndex: 40,
                boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
              }}
            >
              {menuItem("New Project", "filePlus", onNewProject)}
              {menuItem("Open / Import", "upload", onTriggerFileInput)}
              <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
                {menuItem("Snapshot", "camera", onSnapshot, false, { flex: 1, width: "auto" })}
                <button
                  type="button"
                  title="Snapshot Settings"
                  aria-label="Snapshot Settings"
                  onClick={() => {
                    closeMenu()
                    onSnapshotSettings()
                  }}
                  style={{
                    width: 28,
                    height: 28,
                    flexShrink: 0,
                    border: "none",
                    borderRadius: Math.min(5, rSm),
                    background: "transparent",
                    color: "#94A3B8",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                  className="adivi-ctx-btn"
                >
                  <Icon name="gear" size={14} />
                </button>
              </div>
              {menuItem("Save", "save", onSaveProject, !canSaveProject)}
              {menuItem("Export STL", "download", onExport, !canSaveProject)}
              {menuItem("Export 3MF", "download", onExport3mf, !canSaveProject)}

              <div
                style={{
                  height: 1,
                  margin: "4px 6px",
                  backgroundColor: "rgba(255,255,255,0.1)",
                }}
              />

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "4px 10px 2px",
                }}
              >
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 11.5,
                    fontWeight: 700,
                    color: "#94A3B8",
                    letterSpacing: 0.2,
                  }}
                >
                  <Icon name="palette" size={14} />
                  Colors
                </span>
                <button
                  type="button"
                  onClick={onResetUiTheme}
                  style={{
                    background: "none",
                    border: "none",
                    color: accentBorder,
                    fontSize: 11,
                    fontWeight: 700,
                    padding: 0,
                    cursor: "pointer",
                  }}
                >
                  Reset
                </button>
              </div>
              {(
                [
                  ["Accent", "accent"],
                  ["Background", "background"],
                  ["Panels", "surface"],
                ] as const
              ).map(([label, key]) => (
                <label
                  key={key}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "5px 10px",
                    borderRadius: Math.min(5, rSm),
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                  className="adivi-ctx-btn"
                >
                  <span>{label}</span>
                  <span
                    style={{
                      position: "relative",
                      width: 18,
                      height: 18,
                      borderRadius: 99,
                      backgroundColor: uiTheme[key],
                      backgroundImage: `linear-gradient(${uiTheme[key]}, ${uiTheme[key]}), conic-gradient(#cbd5e1 90deg, #334155 0 180deg, #cbd5e1 0 270deg, #334155 0)`,
                      backgroundSize: "auto, 8px 8px",
                      border: "1.5px solid rgba(255,255,255,0.75)",
                      overflow: "hidden",
                      flexShrink: 0,
                    }}
                  >
                    <input
                      type="color"
                      aria-label={label}
                      value={uiTheme[key]}
                      onChange={(e) => onChangeUiTheme({ [key]: e.target.value })}
                      style={{
                        position: "absolute",
                        inset: -6,
                        width: 32,
                        height: 32,
                        opacity: 0,
                        cursor: "pointer",
                        border: "none",
                        padding: 0,
                      }}
                    />
                  </span>
                </label>
              ))}

              <div
                style={{
                  height: 1,
                  margin: "4px 6px",
                  backgroundColor: "rgba(255,255,255,0.1)",
                }}
              />
              {menuItem("Info", "info", () => setAboutModalOpen(true))}
              <div
                style={{
                  padding: "0 10px 4px",
                  fontSize: 10.5,
                  color: "#64748B",
                  fontWeight: 600,
                }}
              >
                Addhole {APP_VERSION}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          title="Add Shape or SVG"
          onClick={() => setAddMenuOpen(true)}
          style={sqToolBtn(addMenuOpen)}
        >
          <Icon name="plus" size={18} />
        </button>

        <button
          type="button"
          title="Multi-Select Mode (drag box or tap multiple objects on touch screens)"
          onClick={() => setMarqueeSelectMode((v) => !v)}
          style={sqToolBtn(marqueeSelectMode)}
        >
          <Icon
            name="marquee"
            size={18}
            accent={marqueeSelectMode ? "#FFFFFF" : accentBorder}
          />
        </button>

        <button
          type="button"
          title="Undo (Ctrl+Z)"
          disabled={!histFlags.canUndo}
          onClick={handleUndo}
          style={{
            ...sqToolBtn(false),
            opacity: histFlags.canUndo ? 1 : 0.4,
          }}
        >
          <Icon name="undo" size={18} />
        </button>
        <button
          type="button"
          title="Redo (Ctrl+Y)"
          disabled={!histFlags.canRedo}
          onClick={handleRedo}
          style={{
            ...sqToolBtn(false),
            opacity: histFlags.canRedo ? 1 : 0.4,
          }}
        >
          <Icon name="redo" size={18} />
        </button>
        <button
          type="button"
          title="Copy (Ctrl+C)"
          aria-label="Copy"
          disabled={selectedIds.length === 0}
          onClick={copySelected}
          style={{ ...sqToolBtn(false), opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
        >
          <Icon name="copy" size={18} />
        </button>
        <button
          type="button"
          title="Paste (Ctrl+V)"
          aria-label="Paste"
          disabled={!hasClipboard}
          onClick={pasteSelected}
          style={{ ...sqToolBtn(false), opacity: hasClipboard ? 1 : 0.35, cursor: hasClipboard ? "pointer" : "default" }}
        >
          <Icon name="paste" size={18} />
        </button>
        <button
          type="button"
          title="Duplicate (Ctrl+D)"
          aria-label="Duplicate"
          disabled={selectedIds.length === 0}
          onClick={duplicateSelected}
          style={{ ...sqToolBtn(false), opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
        >
          <Icon name="duplicate" size={18} />
        </button>
      </div>

      {/* OBJECTS TREE PANEL */}
      {visibleListObjects.length > 0 && (
        <div
          className={`adivi-objects-panel${objectsCollapsed ? " adivi-objects-panel-collapsed" : ""}${objectsHintFlash ? " adivi-panel-hint-flash" : ""}`}
          style={{
            ...glass,
            width: objectsCollapsed ? undefined : objectsPanelWidth,
            minWidth: objectsCollapsed ? undefined : "max-content",
            maxWidth: "calc(100vw - 28px)",
            borderRadius: radius,
            padding: "8px 8px 4px 8px",
            position: "relative",
            display: "flex",
            flexDirection: "column",
            gap: objectsCollapsed ? 0 : 6,
            pointerEvents: "auto",
            "--adivi-mobile-panel-height": `${objectsListHeight}px`,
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
            }}
          >
            <button
              type="button"
              title={objectsCollapsed ? "Expand Objects panel" : "Collapse Objects panel"}
              aria-label={objectsCollapsed ? "Expand Objects panel" : "Collapse Objects panel"}
              onClick={() => setObjectsCollapsed((v) => !v)}
              style={{
                background: "none",
                border: "none",
                color: "#CBD5E1",
                fontSize: 12,
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "flex-start",
                flex: 1,
                gap: 5,
                padding: 0,
                cursor: "pointer",
              }}
            >
              <Icon name="objects" size={16} />
              <span>Objects</span>
              <span
                aria-label={`${visibleListObjects.length} objects`}
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: accentBorder,
                }}
              >
                ({visibleListObjects.length})
              </span>
              <Icon
                name={objectsCollapsed ? "chevron-right" : "chevron-down"}
                size={13}
              />
            </button>

            {!objectsCollapsed && <div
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
                  <span>Done</span>
                </button>
              ) : (
                <>
                  {currentFolderId && (
                    <button
                      type="button"
                      title="Step up one level (Esc)"
                      onClick={navigateFolderBack}
                      style={{
                        height: 24,
                        padding: "0 10px",
                        borderRadius: 4,
                        border: "none",
                        backgroundColor: accent,
                        color: "#FFF",
                        fontSize: 12,
                        fontWeight: 700,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        cursor: "pointer",
                      }}
                    >
                      <span>Done</span>
                    </button>
                  )}
                  {canGroupSelected && (
                    <button
                      type="button"
                      title="Group selected objects"
                      aria-label={`Group selected objects (${selectedIds.length})`}
                      onClick={handleGroupSelected}
                      style={{
                        height: 24,
                        padding: "0 7px",
                        borderRadius: 4,
                        border: "none",
                        backgroundColor: accent,
                        color: "#FFF",
                        display: "inline-flex",
                        justifyContent: "center",
                        alignItems: "center",
                        gap: 4,
                        cursor: "pointer",
                      }}
                    >
                      <span style={{ fontSize: 11.5 }}>
                        Group ({selectedIds.length})
                      </span>
                    </button>
                  )}
                  {canUngroupSelected && (
                    <button
                      type="button"
                      title={`Ungroup into ${ungroupCount} objects`}
                      aria-label={`Ungroup into ${ungroupCount} objects`}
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
                        Ungroup ({ungroupCount})
                      </span>
                    </button>
                  )}
                  {canSplitSelected && selectedObj && (
                    <button
                      type="button"
                      title={
                        selectedObj.isAssembly || selectedObj.groupChildren?.length
                          ? "Split group into separate meshes"
                          : "Split disconnected parts"
                      }
                      aria-label={`Split into ${splitCount} meshes`}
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
                      title="Unify group into one mesh"
                      aria-label="Unify group into one mesh"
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
            </div>}
          </div>

          {!objectsCollapsed && (
            <>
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
                    overflow: "hidden",
                    whiteSpace: "nowrap",
                  }}
                >
                  {breadcrumbs.map((crumb, bIdx) => {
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
                            color: isLast ? accentBorder : "#CBD5E1",
                            fontWeight: isLast ? 700 : 500,
                            fontSize: 11.5,
                            cursor: isLast ? "default" : "pointer",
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
                      </React.Fragment>
                    )
                  })}
                </div>
              )}
              <div
                className="adivi-objects-scroll"
                style={{
                  height: objectsListHeight,
                  maxHeight: 540,
                  overflowY: "auto",
                  paddingRight: 2,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                {visibleListObjects.map((o, idx) => {
                  const sel = selectedIds.includes(o.id)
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
                  const isGroupExpanded =
                    isGroup && collapsedGroups[o.id] === false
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
                        onPointerDown={(e) => beginHierarchyDrag(o.id, e)}
                        onClick={(e) => {
                          if (suppressClickRef.current) {
                            e.preventDefault()
                            e.stopPropagation()
                            suppressClickRef.current = false
                            return
                          }
                          if (
                            e.shiftKey ||
                            e.ctrlKey ||
                            e.metaKey ||
                            marqueeSelectMode ||
                            (typeof PointerEvent !== "undefined" &&
                              e.nativeEvent instanceof PointerEvent &&
                              e.nativeEvent.pointerType === "touch")
                          ) {
                            setSelectedIds((cur) =>
                              cur.includes(o.id)
                                ? cur.filter((id) => id !== o.id)
                                : [...cur, o.id]
                            )
                          } else {
                            setSelectedIds([o.id])
                          }
                            if (isTextSceneObject(o)) {
                              enterTextEditor(o.id)
                            }
                        }}
                        onDoubleClick={(e) => {
                          if (o.vectorData) {
                            e.stopPropagation()
                            enterVectorEditor(o.id)
                          } else if (isGroup && e.target === e.currentTarget) {
                            if (o.isAssembly) {
                              setCurrentFolderId(o.id)
                              setSelectedIds(directKids[0] ? [directKids[0].id] : [])
                            } else {
                              enterGroupIsolation(o.id, 0)
                            }
                          }
                        }}
                        title={
                          isGroup
                            ? "Double-click bar to enter group"
                            : undefined
                        }
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 6,
                          padding: "6px 7px",
                          borderRadius: Math.min(5, rSm),
                          backgroundColor: sel
                            ? "rgba(13,148,136,0.26)"
                            : isGroup
                              ? "rgba(255, 255, 255, 0.08)"
                              : "rgba(255,255,255,0.04)",
                          border: `1px solid ${
                            sel
                              ? accentBorder
                              : isGroup
                                ? "rgba(255,255,255,0.14)"
                                : "transparent"
                          }`,
                          cursor: draggingObjectId === o.id ? "grabbing" : "grab",
                          touchAction: "none",
                          fontSize: 12.5,
                          fontWeight: isGroup ? 700 : 400,
                          opacity: draggingObjectId === o.id ? 0.55 : 1,
                          ...hierarchyDropStyle(o.id),
                        }}
                      >
                        <span
                          onDoubleClick={(e) => {
                            if (o.vectorData) {
                              e.stopPropagation()
                              enterVectorEditor(o.id)
                            } else if (isGroup && e.target === e.currentTarget) {
                              e.stopPropagation()
                              if (o.isAssembly) {
                                setCurrentFolderId(o.id)
                                setSelectedIds(directKids[0] ? [directKids[0].id] : [])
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
                                  isGroupExpanded ? "chevron-down" : "chevron-right"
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
                              title="Group"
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
                                <>
                                  <span
                                    style={{
                                      position: "absolute",
                                      top: 0,
                                      right: 0,
                                      width: 11,
                                      height: 11,
                                      borderRadius: 99,
                                      backgroundColor: secondChild
                                        ? secondChild.isHole
                                          ? "#F87171"
                                          : secondChild.color || o.color
                                        : o.color,
                                      border: "1px solid rgba(255,255,255,0.7)",
                                    }}
                                  />
                                  <span
                                    style={{
                                      position: "absolute",
                                      bottom: 0,
                                      left: 0,
                                      width: 11,
                                      height: 11,
                                      borderRadius: 99,
                                      backgroundColor: firstChild
                                        ? firstChild.isHole
                                          ? "#F87171"
                                          : firstChild.color || o.color
                                        : o.color,
                                      border: "1px solid rgba(255,255,255,0.7)",
                                    }}
                                  />
                                </>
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
                              style={{
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                opacity: o.visible ? 1 : 0.45,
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
                          )}
                        </span>

                        <span
                          onDoubleClick={(e) => e.stopPropagation()}
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 4,
                            flexShrink: 0,
                          }}
                        >
                          <button
                            type="button"
                            title="Move up"
                            disabled={idx === 0}
                            onClick={(e) => {
                              e.stopPropagation()
                              moveObjectInList(o.id, -1)
                            }}
                            style={{
                              ...iconBtn(idx === 0 ? "#475569" : "#94A3B8"),
                              opacity: idx === 0 ? 0.35 : 1,
                            }}
                          >
                            <Icon name="arrow-up" size={12} />
                          </button>
                          <button
                            type="button"
                            title="Move down"
                            disabled={idx === visibleListObjects.length - 1}
                            onClick={(e) => {
                              e.stopPropagation()
                              moveObjectInList(o.id, 1)
                            }}
                            style={{
                              ...iconBtn(
                                idx === visibleListObjects.length - 1
                                  ? "#475569"
                                  : "#94A3B8"
                              ),
                              opacity:
                                idx === visibleListObjects.length - 1 ? 0.35 : 1,
                            }}
                          >
                            <Icon name="arrow-down" size={12} />
                          </button>
                          <button
                            type="button"
                            title="Hide / Show (H)"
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
                          {isGroup && (
                            <button
                              type="button"
                              title="Unify group into one mesh"
                              aria-label={`Unify ${o.name} into one mesh`}
                              onClick={(e) => {
                                e.stopPropagation()
                                handleUnifyGroup(o.id)
                              }}
                              style={iconBtn("#34D399")}
                            >
                              <Icon name="check" size={13} strokeWidth={2.6} />
                            </button>
                          )}
                          <button
                            type="button"
                            title="Delete (Del)"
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

                      {/* COLOR / OPACITY POPOVER */}
                      {colorPopoverId === o.id && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          style={{
                            ...glass,
                            position: "absolute",
                            left: 0,
                            top: 34,
                            width: 244,
                            padding: 11,
                            borderRadius: rSm,
                            display: "flex",
                            flexDirection: "column",
                            gap: 10,
                            zIndex: 25,
                            boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              gap: 6,
                              alignItems: "center",
                              justifyContent: "space-between",
                            }}
                          >
                            {PALETTE.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                onClick={() => {
                                  patchObject(o.id, (it) => ({
                                    ...it,
                                    color: hex,
                                    isHole: false,
                                  }))
                                  setColorPopoverId(null)
                                }}
                                style={{
                                  width: 20,
                                  height: 20,
                                  borderRadius: 99,
                                  backgroundColor: hex,
                                  border:
                                    o.color === hex && !o.isHole
                                      ? `2px solid ${accentBorder}`
                                      : "1.5px solid rgba(255,255,255,0.5)",
                                  padding: 0,
                                  cursor: "pointer",
                                  flexShrink: 0,
                                }}
                              />
                            ))}
                            <label
                              title="Custom Color"
                              style={{
                                position: "relative",
                                width: 20,
                                height: 20,
                                borderRadius: 99,
                                background:
                                  "conic-gradient(#EF4444, #F59E0B, #10B981, #38BDF8, #A78BFA, #EF4444)",
                                border: "1.5px solid rgba(255,255,255,0.7)",
                                cursor: "pointer",
                                overflow: "hidden",
                                flexShrink: 0,
                              }}
                            >
                              <input
                                type="color"
                                value={o.color}
                                onPointerDown={() => startColorEdit(o.id)}
                                onFocus={() => startColorEdit(o.id)}
                                onBlur={() => {
                                  colorEditSessionRef.current = null
                                }}
                                onChange={(e) =>
                                  patchObject(o.id, (it) => ({
                                    ...it,
                                    color: e.target.value,
                                    isHole: false,
                                  }), false)
                                }
                                style={{
                                  position: "absolute",
                                  inset: -6,
                                  width: 32,
                                  height: 32,
                                  opacity: 0,
                                  cursor: "pointer",
                                }}
                              />
                            </label>
                          </div>

                          {!o.isHole && (
                            <div
                              style={{
                                display: "flex",
                                flexDirection: "column",
                                gap: 4,
                              }}
                            >
                              <div
                                style={{
                                  display: "flex",
                                  justifyContent: "space-between",
                                  fontSize: 11.5,
                                  color: "#CBD5E1",
                                }}
                              >
                                <span>Opacity</span>
                                <strong style={{ color: accentBorder }}>
                                  {Math.round((o.opacity ?? 1) * 100)}%
                                </strong>
                              </div>
                              <input
                                type="range"
                                min={15}
                                max={100}
                                step={5}
                                value={Math.round((o.opacity ?? 1) * 100)}
                                onInput={(e: React.FormEvent<HTMLInputElement>) =>
                                  patchObject(o.id, (it) => ({
                                    ...it,
                                    opacity: Number(e.currentTarget.value) / 100,
                                  }), false)
                                }
                                style={{
                                  width: "100%",
                                  accentColor: accent,
                                  cursor: "pointer",
                                  margin: 0,
                                }}
                              />
                            </div>
                          )}

                          <div
                            style={{
                              display: "grid",
                              gridTemplateColumns: "1fr 1fr",
                              gap: 6,
                            }}
                          >
                            <button
                              type="button"
                              aria-label="Set object as solid"
                              onClick={() => {
                                patchObject(o.id, (it) => ({
                                  ...it,
                                  isHole: false,
                                }))
                                setColorPopoverId(null)
                              }}
                              style={{
                                height: 27,
                                borderRadius: 4,
                                border: `1px solid ${!o.isHole ? accentBorder : "rgba(255,255,255,0.14)"}`,
                                backgroundColor: !o.isHole
                                  ? accent
                                  : "rgba(255,255,255,0.06)",
                                color: "#FFF",
                                fontSize: 11.5,
                                fontWeight: 700,
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 5,
                                cursor: "pointer",
                              }}
                            >
                              <Icon name="solidIcon" size={12} />
                              <span>Solid</span>
                            </button>
                            <button
                              type="button"
                              aria-label="Set object as hole"
                              onClick={() => {
                                patchObject(o.id, (it) => ({
                                  ...it,
                                  isHole: true,
                                }))
                                setColorPopoverId(null)
                              }}
                              style={{
                                height: 27,
                                borderRadius: 4,
                                border: `1px solid ${o.isHole ? "#FCA5A5" : "rgba(255,255,255,0.14)"}`,
                                backgroundColor: o.isHole
                                  ? "rgba(239, 68, 68, 0.35)"
                                  : "rgba(255,255,255,0.06)",
                                color: "#FFF",
                                fontSize: 11.5,
                                fontWeight: 700,
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                gap: 5,
                                cursor: "pointer",
                              }}
                            >
                              <Icon name="holeIcon" size={12} />
                              <span>Hole</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>

              <div
                title="Drag vertically to resize Objects panel"
                onPointerDown={(e) => {
                  e.stopPropagation()
                  const startY = e.clientY
                  const startH = objectsListHeight
                  const onMove = (ev: PointerEvent) =>
                    setObjectsListHeight(
                      THREE.MathUtils.clamp(startH + (ev.clientY - startY), 88, 520)
                    )
                  const onUp = () => {
                    window.removeEventListener("pointermove", onMove)
                    window.removeEventListener("pointerup", onUp)
                  }
                  window.addEventListener("pointermove", onMove)
                  window.addEventListener("pointerup", onUp)
                }}
                style={{
                  height: 11,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "ns-resize",
                  touchAction: "none",
                }}
              >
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
          )}

          {!objectsCollapsed && (
            <div
              className="adivi-panel-width-resize-handle"
              title="Drag horizontally to resize Objects panel"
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
      )}
    </div>
  )
}
