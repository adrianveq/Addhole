import * as React from "react"
import { EditingGroupState, SceneObject } from "../types/editor"
import { Icon } from "./Icon"
import { useT } from "../i18n/LanguageContext"
import { Z } from "../styles/uiStyles"

export function ContextMenu({
  contextMenu,
  setContextMenu,
  glass,
  rSm,
  accentBorder,
  ctxMenuItemStyle,
  editingGroupState,
  selectedIds,
  selectedObj,
  canGroupSelected,
  canUngroupSelected,
  canSplitSelected,
  splitCount,
  handleGroupSelected,
  handleUngroupSelected,
  handleSplitSelected,
  duplicateSelected,
  onOpenArray,
  copySelected,
  cutSelected,
  pasteSelected,
  hasClipboard,
  showDropButton,
  showCenterButton,
  handleDropToPlate,
  handleCenterOnPlate,
  patchSelected,
  onLinkInstances,
  onRequestUnlinkInstance,
  requestDeleteObjects,
  setAddMenuOpen,
  onExportModel,
  onReplaceModel,
  soloActive,
  onToggleSolo,
}: {
  contextMenu: { x: number; y: number }
  setContextMenu: React.Dispatch<React.SetStateAction<null | { x: number; y: number }>>
  glass: React.CSSProperties
  rSm: number
  accentBorder: string
  ctxMenuItemStyle: React.CSSProperties
  editingGroupState: EditingGroupState | null
  selectedIds: string[]
  selectedObj: SceneObject | null
  canGroupSelected: boolean
  canUngroupSelected: boolean
  canSplitSelected: boolean
  splitCount: number
  handleGroupSelected: () => void
  handleUngroupSelected: () => void
  handleSplitSelected: () => void
  duplicateSelected: () => void
  onOpenArray?: () => void
  copySelected: () => void
  cutSelected: () => void
  pasteSelected: () => void
  hasClipboard: boolean
  showDropButton: boolean
  showCenterButton: boolean
  handleDropToPlate: () => void
  handleCenterOnPlate: () => void
  patchSelected: (fn: (o: SceneObject) => SceneObject, recordHistory?: boolean) => void
  onLinkInstances?: (ids: string[]) => void
  onRequestUnlinkInstance?: (id: string) => void
  requestDeleteObjects: (ids: string[]) => void
  setAddMenuOpen: React.Dispatch<React.SetStateAction<boolean>>
  onExportModel: () => void
  onReplaceModel: (targetId: string) => void
  soloActive?: boolean
  onToggleSolo?: () => void
}) {
  const t = useT()
  const menuRef = React.useRef<HTMLDivElement>(null)
  const [pos, setPos] = React.useState<{ x: number; y: number }>(() => ({
    x: contextMenu.x,
    y: contextMenu.y,
  }))

  React.useLayoutEffect(() => {
    const el = menuRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const margin = 8
    const maxX = Math.max(margin, window.innerWidth - rect.width - margin)
    const maxY = Math.max(margin, window.innerHeight - rect.height - margin)
    const nextX = Math.min(Math.max(margin, contextMenu.x), maxX)
    const nextY = Math.min(Math.max(margin, contextMenu.y), maxY)
    setPos((prev) =>
      prev.x === nextX && prev.y === nextY ? prev : { x: nextX, y: nextY }
    )
  }, [
    contextMenu.x,
    contextMenu.y,
    selectedIds.length,
    canGroupSelected,
    canUngroupSelected,
    canSplitSelected,
    showDropButton,
    showCenterButton,
  ])

  return (
    <div
      ref={menuRef}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        ...glass,
        position: "fixed",
        left: pos.x,
        top: pos.y,
        width: 185,
        maxHeight: "calc(100dvh - 16px)",
        overflowY: "auto",
        overscrollBehavior: "contain",
        borderRadius: rSm,
        padding: 5,
        display: "flex",
        flexDirection: "column",
        gap: 2,
        zIndex: Z.overlay,
        boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <button
          type="button"
          className="addhole-ctx-btn"
          onClick={() => {
            setContextMenu(null)
            setAddMenuOpen(true)
          }}
          style={ctxMenuItemStyle}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <Icon name="plus" size={13} />
            <span>{t("ctx.addShape")}</span>
          </span>
        </button>
        {selectedIds.length > 0 && (
          <button
            type="button"
            className="addhole-ctx-btn"
            onClick={() => {
              setContextMenu(null)
              onExportModel()
            }}
            style={ctxMenuItemStyle}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <Icon name="download" size={13} />
              <span>{t("ctx.exportModel")}</span>
            </span>
          </button>
        )}
        {selectedIds.length === 1 &&
          selectedObj &&
          !selectedObj.isAssembly &&
          !(selectedObj.groupChildren && selectedObj.groupChildren.length > 1) && (
          <button
            type="button"
            className="addhole-ctx-btn"
            onClick={() => {
              setContextMenu(null)
              onReplaceModel(selectedObj.id)
            }}
            style={ctxMenuItemStyle}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <Icon name="upload" size={13} />
              <span>{t("ctx.replaceModel")}</span>
            </span>
          </button>
        )}
      </div>
      <div
        style={{
          height: 1,
          backgroundColor: "rgba(255,255,255,0.1)",
          margin: "2px 4px",
        }}
      />
      {canGroupSelected && (
        <button
          type="button"
          className="addhole-ctx-btn"
          onClick={() => {
            setContextMenu(null)
            handleGroupSelected()
          }}
          style={{ ...ctxMenuItemStyle, color: accentBorder }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <Icon name="group" size={13} />
            <span>{t("objects.group")} ({selectedIds.length})</span>
          </span>
        </button>
      )}
      {canUngroupSelected && (
        <button
          type="button"
          className="addhole-ctx-btn"
          onClick={() => {
            setContextMenu(null)
            handleUngroupSelected()
          }}
          style={ctxMenuItemStyle}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <Icon name="ungroup" size={13} />
            <span>{t("objects.ungroup")}</span>
          </span>
        </button>
      )}
      {canSplitSelected && selectedObj && (
        <button
          type="button"
          className="addhole-ctx-btn"
          onClick={() => {
            setContextMenu(null)
            handleSplitSelected()
          }}
          style={ctxMenuItemStyle}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <Icon name="split" size={13} />
            <span>{t("ctx.split", { count: splitCount })}</span>
          </span>
        </button>
      )}
      {selectedIds.length > 0 && (
        <>
          <button
            type="button"
            className="addhole-ctx-btn"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setContextMenu(null)
              copySelected()
            }}
            style={{ ...ctxMenuItemStyle, opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <Icon name="copy" size={13} />
              <span>{t("toolbar.copy")}</span>
            </span>
            <span style={{ fontSize: 11, color: "#94A3B8" }}>Ctrl+C</span>
          </button>
          <button
            type="button"
            className="addhole-ctx-btn"
            disabled={!hasClipboard}
            onClick={() => {
              setContextMenu(null)
              pasteSelected()
            }}
            style={{ ...ctxMenuItemStyle, opacity: hasClipboard ? 1 : 0.35, cursor: hasClipboard ? "pointer" : "default" }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <Icon name="paste" size={13} />
              <span>{t("toolbar.paste")}</span>
            </span>
            <span style={{ fontSize: 11, color: "#94A3B8" }}>Ctrl+V</span>
          </button>
          <button
            type="button"
            className="addhole-ctx-btn"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setContextMenu(null)
              duplicateSelected()
            }}
            style={{ ...ctxMenuItemStyle, opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <Icon name="duplicate" size={13} />
              <span>{t("toolbar.duplicate")}</span>
            </span>
            <span style={{ fontSize: 11, color: "#94A3B8" }}>Ctrl+D</span>
          </button>
          {selectedIds.length > 0 && onOpenArray && (
            <button
              type="button"
              className="addhole-ctx-btn"
              onClick={() => {
                setContextMenu(null)
                onOpenArray()
              }}
              style={ctxMenuItemStyle}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <Icon name="array" size={13} />
                <span>{t("ctx.array")}</span>
              </span>
            </button>
          )}
          {selectedIds.length > 0 && !selectedObj?.instanceGroupId && (
            <button
              type="button"
              className="addhole-ctx-btn"
              onClick={() => {
                setContextMenu(null)
                if (onLinkInstances) {
                  onLinkInstances(selectedIds)
                } else {
                  const groupId = `inst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
                  patchSelected((o) => ({ ...o, instanceGroupId: groupId }))
                }
              }}
              style={ctxMenuItemStyle}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <Icon name="link" size={13} />
                <span>{t("ctx.convertToInstance")}</span>
              </span>
            </button>
          )}
          {selectedIds.length > 0 && Boolean(selectedObj?.instanceGroupId) && (
            <button
              type="button"
              className="addhole-ctx-btn"
              onClick={() => {
                setContextMenu(null)
                if (selectedObj?.id && onRequestUnlinkInstance) {
                  onRequestUnlinkInstance(selectedObj.id)
                } else {
                  patchSelected((o) => ({ ...o, instanceGroupId: undefined }))
                }
              }}
              style={ctxMenuItemStyle}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <Icon name="link" size={13} />
                <span>{t("ctx.applyInstance")}</span>
              </span>
            </button>
          )}
          <button
            type="button"
            className="addhole-ctx-btn"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setContextMenu(null)
              cutSelected()
            }}
            style={{ ...ctxMenuItemStyle, opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <Icon name="cut" size={13} />
              <span>{t("toolbar.cut")}</span>
            </span>
            <span style={{ fontSize: 11, color: "#94A3B8" }}>Ctrl+X</span>
          </button>
          {showDropButton && (
            <button
              type="button"
              className="addhole-ctx-btn"
              onClick={() => {
                setContextMenu(null)
                handleDropToPlate()
              }}
              style={ctxMenuItemStyle}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <Icon name="drop" size={13} />
                <span>{t("transform.drop")}</span>
              </span>
              <span style={{ fontSize: 11, color: "#94A3B8" }}>D</span>
            </button>
          )}
          {showCenterButton && (
            <button
              type="button"
              className="addhole-ctx-btn"
              onClick={() => {
                setContextMenu(null)
                handleCenterOnPlate()
              }}
              style={ctxMenuItemStyle}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <Icon name="center" size={13} />
                <span>{t("transform.center")}</span>
              </span>
            </button>
          )}
          <button
            type="button"
            className="addhole-ctx-btn"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setContextMenu(null)
              patchSelected((o) => ({ ...o, isHole: !o.isHole }))
            }}
            style={{ ...ctxMenuItemStyle, opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <span
                style={{
                  display: "inline-flex",
                  color: selectedObj?.isHole ? undefined : "#FCA5A5",
                }}
              >
                <Icon name={selectedObj?.isHole ? "solidIcon" : "holeIcon"} size={13} />
              </span>
              <span>
                {selectedObj?.isHole
                  ? t("ctx.convertToSolid")
                  : t("ctx.convertToHole")}
              </span>
            </span>
          </button>
          {onToggleSolo && (soloActive || selectedIds.length > 0) && (
            <button
              type="button"
              className="addhole-ctx-btn"
              onClick={() => {
                setContextMenu(null)
                onToggleSolo()
              }}
              style={{
                ...ctxMenuItemStyle,
                color: soloActive ? accentBorder : undefined,
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
                <Icon name={soloActive ? "eyeOff" : "eye"} size={13} />
                <span>{soloActive ? t("ctx.exitSolo") : t("ctx.solo")}</span>
              </span>
              <span style={{ fontSize: 11, color: "#94A3B8" }}>/</span>
            </button>
          )}
          <div
            style={{
              height: 1,
              backgroundColor: "rgba(255,255,255,0.1)",
              margin: "2px 4px",
            }}
          />
          <button
            type="button"
            className="addhole-ctx-btn"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setContextMenu(null)
              requestDeleteObjects(selectedIds)
            }}
            style={{ ...ctxMenuItemStyle, color: "#FCA5A5", opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
              <Icon name="trash" size={13} />
              <span>{t("objects.delete")}</span>
            </span>
            <span style={{ fontSize: 11, color: "#94A3B8" }}>Del</span>
          </button>
        </>
      )}
    </div>
  )
}
