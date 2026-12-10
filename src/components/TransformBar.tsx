import * as React from "react"
import { ToolMode } from "../types/editor"
import { Icon } from "./Icon"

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
  handleResetScale,
  handleMirrorAxis,
  layOnFaceMode,
  setLayOnFaceMode,
  contextualBtnStyle,
  showTextTool,
  textToolActive,
  onTextTool,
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
  handleResetScale?: () => void
  handleMirrorAxis: (axis: "x" | "y" | "z") => void
  layOnFaceMode: boolean
  setLayOnFaceMode: React.Dispatch<React.SetStateAction<boolean>>
  contextualBtnStyle: (active?: boolean) => React.CSSProperties
  showTextTool: boolean
  textToolActive: boolean
  onTextTool: () => void
}) {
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
            { id: "transform" as const, label: "Transform", key: "T", icon: "transform" },
            { id: "move" as const, label: "Move", key: "M", icon: "move" },
            { id: "rotate" as const, label: "Rotate", key: "R", icon: "rotate" },
            { id: "scale" as const, label: "Scale", key: "S", icon: "scale" },
          ].map((t) => {
            const active = toolMode === t.id && !textToolActive
            return (
              <button
                key={t.id}
                type="button"
                title={t.key ? `${t.label} (${t.key})` : t.label}
                onClick={() => setToolMode(t.id)}
                style={{
                  height: 30,
                  width: 32,
                  padding: 0,
                  borderRadius: Math.max(2, rSm - 2),
                  border: "none",
                  backgroundColor: active ? accent : "transparent",
                  color: active ? "#FFFFFF" : "#CBD5E1",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                }}
              >
                <Icon name={t.icon} size={18} />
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
            title="Inflate and Remesh (I)"
            aria-label="Inflate and Remesh"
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
            }}
          >
            <Icon name="inflate" size={18} />
          </button>
          <button
            type="button"
            title="Hollow"
            aria-label="Hollow"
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
                  ? accent
                  : "transparent",
              color:
                toolMode === "hollow" && !textToolActive
                  ? "#FFFFFF"
                  : "#CBD5E1",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <Icon name="hollow" size={18} />
          </button>
          <button
            type="button"
            title="Measure (U)"
            aria-label="Measure"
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
          {showTextTool && (
            <button
              type="button"
              title="Text settings (double-click mesh)"
              aria-label="Text"
              aria-pressed={textToolActive}
              onClick={onTextTool}
              style={{
                height: 30,
                width: 32,
                padding: 0,
                borderRadius: Math.max(2, rSm - 2),
                border: "none",
                backgroundColor: textToolActive ? accent : "transparent",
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
                title="Drop selected to build plate Z=0 (D)"
                onClick={handleDropToPlate}
                style={contextualBtnStyle(false)}
              >
                <Icon name="drop" size={15} />
                <span>Drop</span>
              </button>
            )}
            {showCenterButton &&
              (toolMode === "transform" || toolMode === "move") && (
                <button
                  type="button"
                  title="Center selected on build plate (X=0, Y=0)"
                  onClick={handleCenterOnPlate}
                  style={contextualBtnStyle(false)}
                >
                  <Icon name="center" size={15} />
                  <span>Center</span>
                </button>
              )}
          </div>
        )}

      {toolMode === "scale" && showResetScaleButton && handleResetScale && (
        <div style={{ display: "flex", gap: 5 }}>
          <button
            type="button"
            title="Reset scale to 100% (1, 1, 1)"
            onClick={handleResetScale}
            style={contextualBtnStyle(false)}
          >
            <Icon name="reset" size={15} />
            <span>Reset</span>
          </button>
        </div>
      )}

      {toolMode === "rotate" && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            justifyContent: "center",
            gap: 5,
          }}
        >
          {(["x", "y", "z"] as const).map((ax) => (
            <button
              key={ax}
              type="button"
              title={`Mirror along ${ax.toUpperCase()} axis`}
              onClick={() => handleMirrorAxis(ax)}
              style={{
                ...contextualBtnStyle(false),
                padding: "0 7px",
                gap: 4,
              }}
            >
              <Icon
                name={`mirror-${ax}`}
                size={16}
                accent={accentBorder}
              />
              <span>{ax.toUpperCase()}</span>
            </button>
          ))}
          <button
            type="button"
            title="Hover & tap/click any surface to lay it flat on the plate"
            onClick={() => setLayOnFaceMode((v) => !v)}
            style={contextualBtnStyle(layOnFaceMode)}
          >
            <Icon
              name="lay-face"
              size={15}
              accent={layOnFaceMode ? "#FFFFFF" : accentBorder}
            />
            <span>Lay on Face</span>
          </button>
        </div>
      )}
    </div>
  )
}
