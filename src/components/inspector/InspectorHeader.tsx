import * as React from "react"
import { SceneObject, ToolMode } from "../../types/editor"
import { Icon } from "../Icon"
import { AppearanceAddHoleRow } from "../AppearancePopover"
import { useT } from "../../i18n/LanguageContext"
import { isTransformLikeToolMode } from "../../utils/inspectorHintTools"

function formatSelectedObjectsCount(
  count: number,
  t: ReturnType<typeof useT>
): string {
  const mod10 = count % 10
  const mod100 = count % 100
  const key =
    mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)
      ? "inspector.panel.selectedObjectsFew"
      : "inspector.panel.selectedObjectsMany"
  return t(key, { count })
}

function inspectorPanelToolIcon(toolMode: ToolMode): string {
  switch (toolMode) {
    case "move":
      return "move"
    case "rotate":
      return "rotate"
    case "scale":
      return "scale"
    case "transform":
      return "transform"
    case "inflate":
      return "inflate"
    case "hollow":
      return "hollow"
    case "deform":
      return "deform"
    case "cut":
      return "planeCut"
    case "bevel":
      return "bevel"
    case "measure":
      return "measure"
    case "pen":
      return "vector"
    default:
      return "transform"
  }
}

export interface InspectorHeaderProps {
  inspectorCollapsed: boolean
  setInspectorCollapsed: React.Dispatch<React.SetStateAction<boolean>>
  selectedIdsLength: number
  isEditingText: boolean
  toolMode: ToolMode
  selectedObj: SceneObject
  rSm: number
  accentBorder: string
  appearanceColor: string
  appearanceAnchorRef: React.MutableRefObject<HTMLDivElement | null>
  setAppearanceOpen: React.Dispatch<React.SetStateAction<boolean>>
  patchSelected: (
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
  containerStyle?: React.CSSProperties
}

export const InspectorHeader = React.memo(function InspectorHeader({
  inspectorCollapsed,
  setInspectorCollapsed,
  selectedIdsLength,
  isEditingText,
  toolMode,
  selectedObj,
  rSm,
  accentBorder,
  appearanceColor,
  appearanceAnchorRef,
  setAppearanceOpen,
  patchSelected,
  containerStyle,
}: InspectorHeaderProps) {
  const t = useT()
  const toggleLabel = inspectorCollapsed
    ? selectedIdsLength > 1
      ? t("inspector.panel.expandAlign", { count: selectedIdsLength })
      : t("inspector.panel.expandMesh")
    : selectedIdsLength > 1
      ? t("inspector.panel.collapseAlign", { count: selectedIdsLength })
      : t("inspector.panel.collapseMesh")

  const toolLabel = isEditingText
    ? t("transform.text")
    : toolMode === "move"
      ? t("transform.move")
      : toolMode === "rotate"
        ? t("transform.rotate")
        : toolMode === "scale"
          ? t("transform.scale")
          : toolMode === "measure"
            ? t("transform.measure")
            : toolMode === "inflate"
              ? t("transform.inflate")
              : toolMode === "hollow"
                ? t("transform.hollow")
                : toolMode === "deform"
                  ? t("transform.deform")
                  : toolMode === "cut"
                    ? t("transform.cut")
                    : toolMode === "bevel"
                      ? t("transform.bevel")
                      : t("transform.transform")

  const isObjectContext = !isEditingText && isTransformLikeToolMode(toolMode)
  const trimmedObjectName = selectedObj.name.trim()
  const headerLabel = isObjectContext
    ? selectedIdsLength > 1
      ? formatSelectedObjectsCount(selectedIdsLength, t)
      : trimmedObjectName || toolLabel
    : toolLabel
  const buttonTitle = isObjectContext
    ? `${headerLabel} (${toolLabel}) — ${toggleLabel}`
    : toggleLabel

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 8,
        minWidth: 0,
        flexShrink: 0,
        paddingRight: inspectorCollapsed ? 0 : 8,
        ...containerStyle,
      }}
    >
      <button
        type="button"
        title={buttonTitle}
        aria-label={toggleLabel}
        onClick={() => setInspectorCollapsed((v) => !v)}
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
          gap: 5,
          padding: 0,
          cursor: "pointer",
        }}
      >
        <span style={{ display: "inline-flex", flexShrink: 0 }}>
          <Icon
            name={isEditingText ? "textShape" : inspectorPanelToolIcon(toolMode)}
            size={16}
          />
        </span>
        <span
          style={{
            fontSize: 12.5,
            fontWeight: 700,
            color: "#94A3B8",
            lineHeight: "16px",
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {headerLabel}
        </span>
        <span style={{ display: "inline-flex", flexShrink: 0 }}>
          <Icon
            name={inspectorCollapsed ? "chevron-right" : "chevron-down"}
            size={13}
          />
        </span>
      </button>

      {!isEditingText && !selectedObj.vectorData && (
        <div ref={appearanceAnchorRef} style={{ flexShrink: 0 }}>
          <AppearanceAddHoleRow
            rSm={rSm}
            accentBorder={accentBorder}
            appearanceColor={appearanceColor}
            appearanceMaterialType={selectedObj.materialType}
            isAssembly={selectedObj.isAssembly}
            isHole={selectedObj.isHole}
            showLabels={false}
            compact
            onSelectKind={(kind: "solid" | "hole") => {
              if (kind === "solid") {
                if (selectedObj.isHole) {
                  patchSelected((o) => ({ ...o, isHole: false }))
                }
              } else {
                if (!selectedObj.isHole) {
                  patchSelected((o) => ({ ...o, isHole: true }))
                }
                setAppearanceOpen(false)
              }
            }}
            onSolidIconClick={() => {
              setAppearanceOpen((open) => !open)
            }}
          />
        </div>
      )}
    </div>
  )
})
