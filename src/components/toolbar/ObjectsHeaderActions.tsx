import * as React from "react"
import { EditingGroupState, SceneObject } from "../../types/editor"
import { ACCENT_GRADIENT } from "../../styles/uiStyles"
import { useLanguage } from "../../i18n/LanguageContext"
import { Icon } from "../Icon"

export interface ObjectsHeaderActionsProps {
  accent: string
  editingGroupState: EditingGroupState | null
  exitGroupIsolation: (nextSelectedIdsAfterExit?: string[]) => Promise<void>
  currentFolderId: string | null
  navigateFolderBack: () => void
  canGroupSelected: boolean
  selectedIdsCount: number
  handleGroupSelected: () => void
  canUngroupSelected: boolean
  ungroupCount: number
  handleUngroupSelected: () => void
  canSplitSelected: boolean
  splitCount: number
  selectedObj: SceneObject | null
  handleSplitSelected: () => void
  canUnifySelected: boolean
  handleUnifySelected: () => void
  collapsed?: boolean
}

export function ObjectsHeaderActions({
  accent,
  editingGroupState,
  exitGroupIsolation,
  currentFolderId,
  navigateFolderBack,
  canGroupSelected,
  selectedIdsCount,
  handleGroupSelected,
  canUngroupSelected,
  ungroupCount,
  handleUngroupSelected,
  canSplitSelected,
  splitCount,
  selectedObj,
  handleSplitSelected,
  canUnifySelected,
  handleUnifySelected,
  collapsed = false,
}: ObjectsHeaderActionsProps) {
  const { t } = useLanguage()
  const maxActions = collapsed ? 2 : 99
  let shownActions = 0
  const showGroup = canGroupSelected && shownActions < maxActions && ++shownActions > 0
  const showUngroup = canUngroupSelected && shownActions < maxActions && ++shownActions > 0
  const showUnify = canUnifySelected && shownActions < maxActions && ++shownActions > 0
  const showSplit = canSplitSelected && Boolean(selectedObj) && shownActions < maxActions && ++shownActions > 0

  return (
    <div
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 4,
        flexShrink: 0,
      }}
    >
      {editingGroupState ? (
        collapsed ? null : (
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
        )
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
          {showGroup && (
            <button
              type="button"
              title={t("objects.groupTitle")}
              aria-label={t("objects.groupAria", {
                count: selectedIdsCount,
              })}
              onClick={handleGroupSelected}
              style={{
                width: collapsed ? 26 : undefined,
                height: 24,
                padding: collapsed ? 0 : "0 7px",
                borderRadius: 4,
                border: "none",
                backgroundColor: accent,
                backgroundImage: ACCENT_GRADIENT,
                color: "#F8FAFC",
                display: "inline-flex",
                justifyContent: "center",
                alignItems: "center",
                gap: 4,
                cursor: "pointer",
              }}
            >
              <Icon name="group" size={16} />
              {!collapsed && (
                <span style={{ fontSize: 11.5 }}>{selectedIdsCount}</span>
              )}
            </button>
          )}
          {showUngroup && (
            <button
              type="button"
              title={t("objects.ungroupTitle", { count: ungroupCount })}
              aria-label={t("objects.ungroupTitle", {
                count: ungroupCount,
              })}
              onClick={handleUngroupSelected}
              style={{
                width: collapsed ? 26 : undefined,
                height: 24,
                padding: collapsed ? 0 : "0 7px",
                borderRadius: 4,
                border: "1px solid rgba(148,163,184,0.22)",
                backgroundColor: "rgba(148,163,184,0.12)",
                color: "#CBD5E1",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
                cursor: "pointer",
              }}
            >
              <Icon name="ungroup" size={16} />
              {!collapsed && (
                <span style={{ fontSize: 11.5 }}>{ungroupCount}</span>
              )}
            </button>
          )}
          {showSplit && selectedObj && (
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
                width: collapsed ? 26 : undefined,
                minWidth: collapsed ? undefined : 40,
                height: 24,
                padding: collapsed ? 0 : "0 5px",
                borderRadius: 4,
                border: "1px solid rgba(148,163,184,0.22)",
                backgroundColor: "rgba(148,163,184,0.12)",
                color: "#CBD5E1",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
                cursor: "pointer",
              }}
            >
              <Icon name="split" size={14} />
              {!collapsed && (
                <span style={{ fontSize: 11.5 }}>{splitCount}</span>
              )}
            </button>
          )}
          {showUnify && (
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
                border: "1px solid rgba(148,163,184,0.22)",
                backgroundColor: "rgba(148,163,184,0.12)",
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
}
