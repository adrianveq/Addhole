import * as React from "react"
import { ToolMode } from "../types/editor"
import { Icon } from "./Icon"
import { useT } from "../i18n/LanguageContext"
import { axisInk } from "./inspector/shared"
import { ACCENT_GRADIENT } from "../styles/uiStyles"

export function TransformBar({
  topOffset,
  objectsCollapsed,
  inspectorCollapsed,
  glass,
  rSm,
  accent,
  accentBorder,
  toolMode,
  setToolMode,
  showDropButton,
  showCenterButton,
  showResetScaleButton,
  handleDropToPlate,
  handleCenterOnPlate,
  onApplyCut,
  onDeleteCut,
  onDeleteCutHoverChange,
  onInvertCut,
  bevelProfile,
  onBevelProfileChange,
  onBevelAddEntry,
  canBevelAddEntry = true,
  onBevelResetActiveEntry,
  canBevelResetActiveEntry,
  handleResetScale,
  handleMirrorAxis,
  handleSymmetrizeAxis,
  onMirrorHoverChange,
  mirrorSpace = "local",
  layOnFaceMode,
  setLayOnFaceMode,
  contextualBtnStyle,
  showTextTool,
  textToolActive,
  onTextTool,
  unbakedTools,
}: {
  topOffset: number
  objectsCollapsed: boolean
  inspectorCollapsed: boolean
  glass: React.CSSProperties
  rSm: number
  accent: string
  accentBorder: string
  toolMode: ToolMode
  setToolMode: (mode: ToolMode) => void
  showDropButton: boolean
  showCenterButton: boolean
  showResetScaleButton?: boolean
  handleDropToPlate: () => void
  handleCenterOnPlate: () => void
  onApplyCut?: () => void
  onDeleteCut?: () => void
  onDeleteCutHoverChange?: (hovered: boolean) => void
  onInvertCut?: () => void
  bevelProfile?: "chamfer" | "fillet"
  onBevelProfileChange?: (profile: "chamfer" | "fillet") => void
  onBevelAddEntry?: () => void
  canBevelAddEntry?: boolean
  onBevelResetActiveEntry?: () => void
  canBevelResetActiveEntry?: boolean
  handleResetScale?: () => void
  handleMirrorAxis: (axis: "x" | "y" | "z", space?: "local" | "global") => void
  handleSymmetrizeAxis: (axis: "x" | "y" | "z", space?: "local" | "global") => void
  onMirrorHoverChange?: (
    preview: { mode: "mirror" | "flip"; axis: "x" | "y" | "z"; space?: "local" | "global" } | null
  ) => void
  mirrorSpace?: "local" | "global"
  layOnFaceMode: boolean
  setLayOnFaceMode: React.Dispatch<React.SetStateAction<boolean>>
  contextualBtnStyle: (active?: boolean) => React.CSSProperties
  showTextTool: boolean
  textToolActive: boolean
  onTextTool: () => void
  unbakedTools?: Partial<Record<"deform" | "bevel" | "hollow" | "inflate", boolean>>
}) {
  const t = useT()
  const renderUnbakedDot = (visible?: boolean) =>
    visible ? (
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          top: -2,
          right: 1,
          width: 6,
          height: 6,
          borderRadius: "50%",
          backgroundColor: "#F97316",
          boxShadow: "0 1px 2px rgba(0, 0, 0, 0.45)",
          pointerEvents: "none",
        }}
      />
    ) : null
  return (
    <div
      className={`adivi-transform-bar${objectsCollapsed ? "" : " adivi-transform-bar-below-objects"}${inspectorCollapsed ? "" : " adivi-transform-bar-below-inspector"}`}
      style={{
        position: "absolute",
        top: topOffset,
        left: "50%",
        transform: "translateX(-50%)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 6,
        zIndex: 14,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <div
          style={{
            ...glass,
            height: 36,
            borderRadius: rSm,
            padding: 2,
            display: "flex",
            gap: 2,
          }}
        >
          {[
            { id: "transform" as const, label: t("transform.transform"), key: "T", icon: "transform" },
            { id: "move" as const, label: t("transform.move"), key: "M", icon: "move" },
            { id: "rotate" as const, label: t("transform.rotate"), key: "R", icon: "rotate" },
            { id: "scale" as const, label: t("transform.scale"), key: "S", icon: "scale" },
          ].map((tool) => {
            const active = toolMode === tool.id && !textToolActive
            return (
              <button
                key={tool.id}
                type="button"
                title={tool.key ? `${tool.label} (${tool.key})` : tool.label}
                onClick={() => setToolMode(tool.id)}
                style={{
                  height: 30,
                  width: 32,
                  padding: 0,
                  borderRadius: Math.max(2, rSm - 2),
                  border: "none",
                  backgroundColor: active ? accent : "transparent",
                  backgroundImage: active ? ACCENT_GRADIENT : undefined,
                  color: active ? "#FFFFFF" : "#CBD5E1",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <Icon name={tool.icon} size={18} />
              </button>
            )
          })}
        </div>

        <div
          style={{
            ...glass,
            height: 36,
            borderRadius: rSm,
            padding: 2,
            display: "flex",
            gap: 2,
          }}
        >
          <button
            type="button"
            title={t("transform.measureTitle")}
            aria-label={t("transform.measure")}
            aria-pressed={toolMode === "measure" && !textToolActive}
            onClick={() => setToolMode("measure")}
            style={{
              height: 30,
              width: 32,
              padding: 0,
              borderRadius: Math.max(2, rSm - 2),
              border: "none",
              backgroundColor:
                toolMode === "measure" && !textToolActive
                  ? "#A855F7"
                  : "transparent",
              color:
                toolMode === "measure" && !textToolActive
                  ? "#FFFFFF"
                  : "#CBD5E1",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <Icon name="measure" size={18} />
          </button>
          <button
            type="button"
            title={t("transform.bevelTitle")}
            aria-label={t("transform.bevel")}
            aria-pressed={toolMode === "bevel" && !textToolActive}
            onClick={() => setToolMode("bevel")}
            style={{
              height: 30,
              width: 32,
              padding: 0,
              borderRadius: Math.max(2, rSm - 2),
              border: "none",
              backgroundColor:
                toolMode === "bevel" && !textToolActive ? accent : "transparent",
              color:
                toolMode === "bevel" && !textToolActive ? "#FFFFFF" : "#CBD5E1",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              position: "relative",
            }}
          >
            <Icon name="bevel" size={18} />
            {renderUnbakedDot(unbakedTools?.bevel)}
          </button>
          <button
            type="button"
            title={t("transform.hollow")}
            aria-label={t("transform.hollow")}
            aria-pressed={toolMode === "hollow" && !textToolActive}
            onClick={() => setToolMode("hollow")}
            style={{
              height: 30,
              width: 32,
              padding: 0,
              borderRadius: Math.max(2, rSm - 2),
              border: "none",
              backgroundColor:
                toolMode === "hollow" && !textToolActive
                  ? "#0284C7"
                  : "transparent",
              color:
                toolMode === "hollow" && !textToolActive
                  ? "#FFFFFF"
                  : "#CBD5E1",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              position: "relative",
            }}
          >
            <Icon name="hollow" size={18} />
            {renderUnbakedDot(unbakedTools?.hollow)}
          </button>
          <button
            type="button"
            title={t("transform.deformTitle")}
            aria-label={t("transform.deform")}
            aria-pressed={toolMode === "deform" && !textToolActive}
            onClick={() => setToolMode("deform")}
            style={{
              height: 30,
              width: 32,
              padding: 0,
              borderRadius: Math.max(2, rSm - 2),
              border: "none",
              backgroundColor:
                toolMode === "deform" && !textToolActive
                  ? accent
                  : "transparent",
              color:
                toolMode === "deform" && !textToolActive
                  ? "#FFFFFF"
                  : "#CBD5E1",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              position: "relative",
            }}
          >
            <Icon name="deform" size={18} />
            {renderUnbakedDot(unbakedTools?.deform)}
          </button>
          <button
            type="button"
            title={t("transform.inflateTitle")}
            aria-label={t("transform.inflate")}
            aria-pressed={toolMode === "inflate" && !textToolActive}
            onClick={() => setToolMode("inflate")}
            style={{
              height: 30,
              width: 32,
              padding: 0,
              borderRadius: Math.max(2, rSm - 2),
              border: "none",
              backgroundColor:
                toolMode === "inflate" && !textToolActive
                  ? accent
                  : "transparent",
              color:
                toolMode === "inflate" && !textToolActive
                  ? "#FFFFFF"
                  : "#CBD5E1",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              position: "relative",
            }}
          >
            <Icon name="inflate" size={18} />
            {renderUnbakedDot(unbakedTools?.inflate)}
          </button>
          <button
            type="button"
            title={t("transform.cutTitle")}
            aria-label={t("transform.cut")}
            aria-pressed={toolMode === "cut" && !textToolActive}
            onClick={() => setToolMode("cut")}
            style={{
              height: 30,
              width: 32,
              padding: 0,
              borderRadius: Math.max(2, rSm - 2),
              border: "none",
              backgroundColor:
                toolMode === "cut" && !textToolActive ? accent : "transparent",
              color:
                toolMode === "cut" && !textToolActive ? "#FFFFFF" : "#CBD5E1",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <Icon name="planeCut" size={18} />
          </button>
          {showTextTool && (
            <button
              type="button"
              title={t("transform.textTitle")}
              aria-label={t("transform.text")}
              aria-pressed={textToolActive}
              onClick={onTextTool}
              style={{
                height: 30,
                width: 32,
                padding: 0,
                borderRadius: Math.max(2, rSm - 2),
                border: "none",
                backgroundColor: textToolActive ? accent : "transparent",
                backgroundImage: textToolActive ? ACCENT_GRADIENT : undefined,
                color: textToolActive ? "#FFFFFF" : "#CBD5E1",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              <Icon name="textShape" size={18} />
            </button>
          )}
        </div>
      </div>

      {toolMode === "cut" && !textToolActive && onApplyCut && (
        <div style={{ display: "flex", gap: 5 }}>
          <button
            type="button"
            title={t("inspector.cut.apply")}
            onClick={onApplyCut}
            style={contextualBtnStyle(false)}
          >
            <span>Cut</span>
          </button>
          {onDeleteCut && (
            <button
              type="button"
              title="Delete Cut"
              onClick={onDeleteCut}
              onMouseEnter={() => onDeleteCutHoverChange?.(true)}
              onMouseLeave={() => onDeleteCutHoverChange?.(false)}
              style={contextualBtnStyle(false)}
            >
              <span>Delete Cut</span>
            </button>
          )}
          {onInvertCut && (
            <button
              type="button"
              title="Invert"
              aria-label="Invert"
              onClick={onInvertCut}
              style={{
                ...contextualBtnStyle(false),
                padding: "0 8px",
              }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M5 3v10" />
                <path d="M2.5 5.5L5 3l2.5 2.5" />
                <path d="M11 13V3" />
                <path d="M8.5 10.5L11 13l2.5-2.5" />
              </svg>
            </button>
          )}
        </div>
      )}

      {(toolMode === "transform" ||
        toolMode === "move" ||
        toolMode === "rotate") &&
        (showDropButton ||
          (showCenterButton &&
            (toolMode === "transform" || toolMode === "move"))) && (
          <div style={{ display: "flex", gap: 5 }}>
            {showDropButton && (
              <button
                type="button"
                title={t("transform.dropTitle")}
                onClick={handleDropToPlate}
                style={contextualBtnStyle(false)}
              >
                <Icon name="drop" size={15} />
                <span>{t("transform.drop")}</span>
              </button>
            )}
            {showCenterButton &&
              (toolMode === "transform" || toolMode === "move") && (
                <button
                  type="button"
                  title={t("transform.centerTitle")}
                  onClick={handleCenterOnPlate}
                  style={contextualBtnStyle(false)}
                >
                  <Icon name="center" size={15} />
                  <span>{t("transform.center")}</span>
                </button>
              )}
          </div>
        )}

      {toolMode === "bevel" &&
        !textToolActive &&
        (onBevelResetActiveEntry || onBevelAddEntry) && (
          <div style={{ display: "flex", gap: 5 }}>
            {onBevelResetActiveEntry && (
              <button
                type="button"
                title={t("inspector.bevel.resetSet")}
                aria-label={t("inspector.bevel.resetSet")}
                disabled={!canBevelResetActiveEntry}
                onClick={onBevelResetActiveEntry}
                style={{
                  ...contextualBtnStyle(false),
                  opacity: canBevelResetActiveEntry ? 1 : 0.45,
                  cursor: canBevelResetActiveEntry ? "pointer" : "default",
                }}
              >
                <Icon name="reset" size={14} />
                <span>{t("menu.reset")}</span>
              </button>
            )}
            {onBevelAddEntry && (
              <button
                type="button"
                title={t("inspector.bevel.add")}
                aria-label={t("inspector.bevel.add")}
                disabled={!canBevelAddEntry}
                onClick={onBevelAddEntry}
                style={{
                  ...contextualBtnStyle(false),
                  opacity: canBevelAddEntry ? 1 : 0.45,
                  cursor: canBevelAddEntry ? "pointer" : "default",
                }}
              >
                <Icon name="plus" size={14} />
                <span>{t("inspector.bevel.addShort")}</span>
              </button>
            )}
          </div>
        )}

      {toolMode === "scale" && showResetScaleButton && handleResetScale && (
        <div style={{ display: "flex", gap: 5 }}>
          <button
            type="button"
            title={t("transform.resetScaleTitle")}
            onClick={handleResetScale}
            style={contextualBtnStyle(false)}
          >
            <Icon name="reset" size={15} />
            <span>{t("menu.reset")}</span>
          </button>
        </div>
      )}

      {toolMode === "rotate" && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
          }}
        >
          {(
            [
              {
                mode: "flip" as const,
                label: t("transform.flipGroup"),
                titleKey: "transform.flipAxis",
                onClick: handleMirrorAxis,
              },
              {
                mode: "mirror" as const,
                label: t("transform.mirrorGroup"),
                titleKey: "transform.mirrorAxis",
                onClick: handleSymmetrizeAxis,
              },
            ] as const
          ).map((group) => (
            <div
              key={group.label}
              style={{
                ...contextualBtnStyle(false),
                padding: "0 5px",
                gap: 2,
                cursor: "default",
              }}
            >
              <span
                style={{
                  fontWeight: 600,
                  padding: "0 3px 0 1px",
                  userSelect: "none",
                }}
              >
                {group.label}
              </span>
              {(["x", "y", "z"] as const).map((ax) => (
                <button
                  key={ax}
                  type="button"
                  title={t(group.titleKey, { axis: ax.toUpperCase() })}
                  onClick={() => {
                    onMirrorHoverChange?.(null)
                    group.onClick(ax, mirrorSpace)
                  }}
                  onPointerEnter={() =>
                    onMirrorHoverChange?.({ mode: group.mode, axis: ax, space: mirrorSpace })
                  }
                  onPointerLeave={() => onMirrorHoverChange?.(null)}
                  style={{
                    background: "transparent",
                    border: "none",
                    minWidth: 18,
                    height: 20,
                    padding: "0 3px",
                    fontSize: 11,
                    fontWeight: 700,
                    color: axisInk(ax),
                    borderRadius: 4,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {ax.toUpperCase()}
                </button>
              ))}
            </div>
          ))}
          <button
            type="button"
            title={t("transform.layOnFaceTitle")}
            onClick={() => setLayOnFaceMode((v) => !v)}
            style={contextualBtnStyle(layOnFaceMode)}
          >
            <Icon
              name="lay-face"
              size={15}
              accent={layOnFaceMode ? "#FFFFFF" : accentBorder}
            />
            <span>{t("transform.layOnFace")}</span>
          </button>
        </div>
      )}
    </div>
  )
}
