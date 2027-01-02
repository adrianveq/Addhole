import * as React from "react"
import { ACCENT_GRADIENT, Z } from "../../styles/uiStyles"
import { useT } from "../../i18n/LanguageContext"
import type { EditingGroupState, SceneObject } from "../../types/editor"
import type { WatertightReport } from "../../three/meshWatertight"
import { WatertightWarningBanner } from "../WatertightWarningBanner"
import { Icon } from "../Icon"

export interface ModeBannersProps {
  glass: React.CSSProperties
  accent: string
  accentBorder: string
  rSm: number
  editingVectorId: string | null
  vectorDraftPointCount: number
  cancelVectorEditing: () => void
  finishVectorEditing: () => void
  currentFolderId: string | null
  editingGroupState: EditingGroupState | null
  breadcrumbs: Array<{ id: string | null; name: string }>
  setCurrentFolderId: (id: string | null) => void
  setSelectedIds: (ids: string[]) => void
  navigateFolderBack: () => void
  cancelGroupIsolation: () => void
  exitGroupIsolation: () => void
  canGroupSelected: boolean
  selectedCount: number
  layOnFaceMode: boolean
  setLayOnFaceMode: (value: boolean) => void
  handleGroupSelected: () => void | Promise<void>
  watertightIssue: { object: SceneObject; report: WatertightReport } | null
  repairingMesh: boolean
  onRepairWatertight: (obj: SceneObject) => void
  soloActive: boolean
  soloCount: number
  soloMode: "off" | "ghost" | "hide"
  onExitSolo: () => void
}

export const ModeBanners = React.memo(function ModeBanners({
  glass,
  accent,
  accentBorder,
  rSm,
  editingVectorId,
  vectorDraftPointCount,
  cancelVectorEditing,
  finishVectorEditing,
  currentFolderId,
  editingGroupState,
  breadcrumbs,
  setCurrentFolderId,
  setSelectedIds,
  navigateFolderBack,
  cancelGroupIsolation,
  exitGroupIsolation,
  canGroupSelected,
  selectedCount,
  layOnFaceMode,
  setLayOnFaceMode,
  handleGroupSelected,
  watertightIssue,
  repairingMesh,
  onRepairWatertight,
  soloActive,
  soloCount,
  soloMode,
  onExitSolo,
}: ModeBannersProps) {
  const t = useT()

  const baseBannerStyle: React.CSSProperties = {
    ...glass,
    borderColor: accentBorder,
    borderRadius: rSm,
    padding: "6px 14px",
    display: "flex",
    alignItems: "center",
    pointerEvents: "auto",
  }

  return (
    <>
      <div
        style={{
          position: "absolute",
          bottom: 58,
          left: "50%",
          transform: "translateX(-50%)",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 6,
          zIndex: Z.banner,
          pointerEvents: "none",
        }}
      >
      {editingVectorId && (
        <div
          className="addhole-mode-banner"
          style={{
            ...baseBannerStyle,
            gap: 8,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 700, color: "#CBD5E1" }}>
            Vector pen
          </span>
          <button
            type="button"
            onClick={cancelVectorEditing}
            style={{
              height: 24,
              borderRadius: 4,
              border: "1px solid rgba(255,255,255,0.12)",
              background: "rgba(255,255,255,0.06)",
              color: "#CBD5E1",
              fontSize: 11,
              cursor: "pointer",
              padding: "0 9px",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={vectorDraftPointCount < 3}
            onClick={finishVectorEditing}
            style={{
              height: 24,
              borderRadius: 4,
              border: "none",
              backgroundColor: accentBorder,
              backgroundImage: ACCENT_GRADIENT,
              color: "#071017",
              fontSize: 11,
              fontWeight: 800,
              cursor: vectorDraftPointCount >= 3 ? "pointer" : "not-allowed",
              opacity: vectorDraftPointCount >= 3 ? 1 : 0.45,
              padding: "0 10px",
            }}
          >
            Done
          </button>
        </div>
      )}

      {/* GROUP ISOLATION BANNER */}
      {currentFolderId && !editingGroupState && (
        <div
          className="addhole-mode-banner"
          style={{
            ...baseBannerStyle,
            gap: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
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
            })}
          </div>
          <button
            type="button"
            title={t("objects.stepUp")}
            onClick={() => navigateFolderBack()}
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
        </div>
      )}

      {editingGroupState && (
        <div
          className="addhole-mode-banner"
          style={{
            ...baseBannerStyle,
            gap: 10,
            fontSize: 13,
            fontWeight: 400,
          }}
        >
          <span style={{ color: "rgba(226,232,240,0.72)" }}>
            Editing Group:{" "}
            <span style={{ color: accentBorder }}>
              {editingGroupState.groupName}
            </span>
          </span>
          <button
            type="button"
            onClick={cancelGroupIsolation}
            style={{
              height: 24,
              padding: "0 10px",
              borderRadius: 4,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "rgba(255,255,255,0.08)",
              color: "#E2E8F0",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => exitGroupIsolation()}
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
              cursor: "pointer",
            }}
          >
            Done
          </button>
        </div>
      )}

      {/* MULTI-SELECTION GROUP BANNER */}
      {canGroupSelected &&
        selectedCount >= 2 &&
        !currentFolderId &&
        !editingGroupState &&
        !layOnFaceMode && (
          <div
            className="addhole-mode-banner"
            style={{
              ...baseBannerStyle,
              gap: 10,
              fontSize: 13,
              fontWeight: 400,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 4,
                fontSize: 11.5,
                whiteSpace: "nowrap",
              }}
            >
              <span style={{ color: "#CBD5E1", fontWeight: 500 }}>
                Selected
              </span>
              <span style={{ color: accentBorder, fontWeight: 700 }}>
                ({selectedCount})
              </span>
            </div>
            <button
              type="button"
              onClick={handleGroupSelected}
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
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                cursor: "pointer",
              }}
            >
              <Icon name="group" size={17} />
              Group
            </button>
          </div>
        )}

      {/* SOLO MODE BANNER */}
      {soloActive && !editingVectorId && !editingGroupState && (
        <div
          className="addhole-mode-banner"
          style={{
            ...baseBannerStyle,
            gap: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <span
            style={{
              color: accentBorder,
              fontSize: 12,
              fontWeight: 700,
              whiteSpace: "nowrap",
            }}
          >
            {soloMode === "ghost"
              ? t("mode.solo.ghost", { count: soloCount })
              : t("mode.solo.hidden", { count: soloCount })}
          </span>
          <button
            type="button"
            onClick={onExitSolo}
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
              cursor: "pointer",
              whiteSpace: "nowrap",
            }}
          >
            {t("mode.solo.exit")}
          </button>
        </div>
      )}

      {/* LAY ON FACE PROMPT BANNER */}
      {layOnFaceMode && (
        <div
          className="addhole-mode-banner"
          style={{
            ...baseBannerStyle,
            padding: "7px 14px",
            gap: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <span style={{ color: accentBorder }}>
            {t("app.layOnFace.hint")}
          </span>
          <button
            type="button"
            onClick={() => setLayOnFaceMode(false)}
            style={{
              height: 24,
              padding: "0 9px",
              borderRadius: 4,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "transparent",
              color: "#CBD5E1",
              fontSize: 12,
              cursor: "pointer",
            }}
          >
            {t("modal.cancel")}
          </button>
        </div>
      )}
      </div>

      {/* WATERTIGHT / NON-MANIFOLD WARNING BANNER */}
      {watertightIssue && (
        <WatertightWarningBanner
          report={watertightIssue.report}
          objectName={watertightIssue.object.name}
          busy={repairingMesh}
          glass={glass}
          rSm={rSm}
          hasOtherBottomBanner={Boolean(
            soloActive ||
              layOnFaceMode ||
              editingGroupState ||
              currentFolderId ||
              (canGroupSelected && selectedCount >= 2)
          )}
          onRepair={() => onRepairWatertight(watertightIssue.object)}
        />
      )}
    </>
  )
})
