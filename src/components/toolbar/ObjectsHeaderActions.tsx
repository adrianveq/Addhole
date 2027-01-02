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
}: ObjectsHeaderActionsProps) {
  const { t } = useLanguage()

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
                count: selectedIdsCount,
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
                {t("objects.group")} ({selectedIdsCount})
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
}
