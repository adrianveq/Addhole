import * as React from "react"
import {
  EditingGroupState,
  SceneControllerHandle,
  SceneObject,
  isTextSceneObject,
} from "../../types/editor"
import { childrenOf } from "../../utils/objectGroups"
import { iconBtn } from "../../styles/uiStyles"
import { useLanguage } from "../../i18n/LanguageContext"
import { Icon, ObjectMiniature } from "../Icon"
import { ObjectsListAppearancePopover } from "../AppearancePopover"
import { GroupMiniatureDots } from "./GroupMiniatureDots"

export interface ObjectsTreeRowProps {
  object: SceneObject
  siblings: SceneObject[]
  parentId?: string
  allObjects: SceneObject[]
  editingGroupState: EditingGroupState | null
  selectedIds: string[]
  setSelectedIds: React.Dispatch<React.SetStateAction<string[]>>
  selectedObj: SceneObject | null
  collapsedGroups: Record<string, boolean>
  setCollapsedGroups: React.Dispatch<
    React.SetStateAction<Record<string, boolean>>
  >
  setCurrentFolderId: (id: string | null) => void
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
  requestDeleteObjects: (ids: string[]) => void
  draggingObjectId: string | null
  hierarchyDropStyle: (id: string) => React.CSSProperties
  handleRowPointerDown: (
    id: string,
    event: React.PointerEvent<HTMLDivElement>
  ) => void
  handleRowContextMenu: (
    id: string,
    event: React.MouseEvent<HTMLDivElement>
  ) => void
  handleHierarchyItemClick: (
    object: SceneObject,
    siblings: SceneObject[],
    event: React.MouseEvent,
    parentIdToFocus?: string
  ) => void
  glass: React.CSSProperties
  rSm: number
  accent: string
  accentBorder: string
}

export function ObjectsTreeRow(props: ObjectsTreeRowProps) {
  const {
    object,
    siblings,
    parentId,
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
  } = props
  const { t } = useLanguage()

  const isNested = parentId !== undefined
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
  const isGroup =
    (isNested || !editingGroupState) &&
    (Boolean(object.isAssembly) || isLegacyGroup)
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

  const openGroup = () => {
    if (object.isAssembly) {
      setCurrentFolderId(object.id)
      setSelectedIds(directChildren[0] ? [directChildren[0].id] : [])
    } else {
      enterGroupIsolation(object.id, 0)
    }
  }

  const commitRename = () => {
    if (renameText.trim()) {
      patchObject(object.id, (item) => ({
        ...item,
        name: renameText.trim(),
      }))
    }
    setRenamingId(null)
  }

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
        data-hierarchy-id={object.id}
        data-hierarchy-container={object.isAssembly ? "true" : undefined}
        onPointerDown={(event) => handleRowPointerDown(object.id, event)}
        onContextMenu={(event) => handleRowContextMenu(object.id, event)}
        onClick={(event) =>
          handleHierarchyItemClick(object, siblings, event, parentId)
        }
        onDoubleClick={(event) => {
          if (isNested) {
            event.stopPropagation()
            if (object.vectorData) {
              enterVectorEditor(object.id)
            } else if (isGroup) {
              openGroup()
            } else {
              setCurrentFolderId(parentId)
              setSelectedIds([object.id])
            }
          } else if (object.vectorData) {
            event.stopPropagation()
            enterVectorEditor(object.id)
          } else if (isGroup && event.target === event.currentTarget) {
            openGroup()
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
          ...(isNested ? undefined : { borderLeftWidth: selected ? 3 : 1 }),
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
          onDoubleClick={
            isNested
              ? undefined
              : (event) => {
                  if (object.vectorData) {
                    event.stopPropagation()
                    enterVectorEditor(object.id)
                  } else if (isGroup && event.target === event.currentTarget) {
                    event.stopPropagation()
                    openGroup()
                  }
                }
          }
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
            title={
              isGroup
                ? t("objects.group")
                : isNested
                  ? t("objects.objectColor")
                  : undefined
            }
            style={{
              position: "relative",
              width: isGroup || isNested ? 16 : undefined,
              height: isGroup || isNested ? 16 : undefined,
              background: "none",
              border: "none",
              padding: 0,
              flexShrink: isGroup || isNested ? 0 : undefined,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: isGroup || isNested ? "center" : undefined,
              color: isGroup && !isNested ? accentBorder : undefined,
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
              onBlur={commitRename}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  commitRename()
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
                  event.stopPropagation()
                  if (object.vectorData) {
                    enterVectorEditor(object.id)
                  } else if (isNested && isGroup) {
                    openGroup()
                  } else {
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
                      (item) => item.instanceGroupId === object.instanceGroupId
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
            title={t("objects.hideShow")}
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
            title={t("objects.deleteTitle")}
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
          {directChildren.map((child) => (
            <ObjectsTreeRow
              key={child.id}
              {...props}
              object={child}
              siblings={directChildren}
              parentId={object.id}
            />
          ))}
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
