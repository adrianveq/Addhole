import * as React from "react"
import { EditingGroupState, SceneObject } from "../types/editor"
import { Icon } from "./Icon"
import { useT } from "../i18n/LanguageContext"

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
  copySelected,
  cutSelected,
  pasteSelected,
  hasClipboard,
  handleDropToPlate,
  handleCenterOnPlate,
  patchSelected,
  onLinkInstances,
  onRequestUnlinkInstance,
  requestDeleteObjects,
  setAddMenuOpen,
  onTriggerFileInput,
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
  copySelected: () => void
  cutSelected: () => void
  pasteSelected: () => void
  hasClipboard: boolean
  handleDropToPlate: () => void
  handleCenterOnPlate: () => void
  patchSelected: (fn: (o: SceneObject) => SceneObject, recordHistory?: boolean) => void
  onLinkInstances?: (ids: string[]) => void
  onRequestUnlinkInstance?: (id: string) => void
  requestDeleteObjects: (ids: string[]) => void
  setAddMenuOpen: React.Dispatch<React.SetStateAction<boolean>>
  onTriggerFileInput: () => void
}) {
  const t = useT()
  return (
    <div
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        ...glass,
        position: "absolute",
        left: contextMenu.x,
        top: contextMenu.y,
        width: 185,
        borderRadius: rSm,
        padding: 5,
        display: "flex",
        flexDirection: "column",
        gap: 2,
        zIndex: 35,
        boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        <button
          type="button"
          className="adivi-ctx-btn"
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
        <button
          type="button"
          className="adivi-ctx-btn"
          onClick={() => {
            setContextMenu(null)
            onTriggerFileInput()
          }}
          style={ctxMenuItemStyle}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
            <Icon name="upload" size={13} />
            <span>{t("ctx.openImport")}</span>
          </span>
        </button>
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
          className="adivi-ctx-btn"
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
          className="adivi-ctx-btn"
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
          className="adivi-ctx-btn"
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
            className="adivi-ctx-btn"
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
            className="adivi-ctx-btn"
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
            className="adivi-ctx-btn"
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
          {selectedIds.length > 0 && !selectedObj?.instanceGroupId && (
            <button
              type="button"
              className="adivi-ctx-btn"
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
              className="adivi-ctx-btn"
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
            className="adivi-ctx-btn"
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
          <button
            type="button"
            className="adivi-ctx-btn"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setContextMenu(null)
              handleDropToPlate()
            }}
            style={{ ...ctxMenuItemStyle, opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
          >
            <span>{t("ctx.dropToPlate")}</span>
            <span style={{ fontSize: 11, color: "#94A3B8" }}>D</span>
          </button>
          <button
            type="button"
            className="adivi-ctx-btn"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setContextMenu(null)
              handleCenterOnPlate()
            }}
            style={{ ...ctxMenuItemStyle, opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
          >
            <span>{t("ctx.centerOnPlate")}</span>
          </button>
          <button
            type="button"
            className="adivi-ctx-btn"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setContextMenu(null)
              patchSelected((o) => ({ ...o, isHole: !o.isHole }))
            }}
            style={{ ...ctxMenuItemStyle, opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
          >
            <span>
              {selectedObj?.isHole
                ? t("ctx.convertToSolid")
                : t("ctx.convertToHole")}
            </span>
          </button>
          <div
            style={{
              height: 1,
              backgroundColor: "rgba(255,255,255,0.1)",
              margin: "2px 4px",
            }}
          />
          <button
            type="button"
            className="adivi-ctx-btn"
            disabled={selectedIds.length === 0}
            onClick={() => {
              setContextMenu(null)
              requestDeleteObjects(selectedIds)
            }}
            style={{ ...ctxMenuItemStyle, color: "#FCA5A5", opacity: selectedIds.length > 0 ? 1 : 0.35, cursor: selectedIds.length > 0 ? "pointer" : "default" }}
          >
            <span>{t("objects.delete")}</span>
            <span style={{ fontSize: 11, color: "#94A3B8" }}>Del</span>
          </button>
        </>
      )}
    </div>
  )
}
