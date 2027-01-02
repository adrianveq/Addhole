import { fmt, formatInt } from "../utils/format"
import * as React from "react"
import { LengthUnit, SceneControllerHandle, SnapAction, SceneObject } from "../types/editor"
import { lengthToDisplay } from "../utils/dimUnits"
import { Icon } from "./Icon"
import { SnapOptionsPopover } from "./SnapOptionsPopover"
import { OverhangOptionsPopover } from "./OverhangOptionsPopover"
import { useLongPressHandlers } from "../hooks/useLongPress"
import { useT } from "../i18n/LanguageContext"
import { ACCENT_GRADIENT, UI_COLORS, Z } from "../styles/uiStyles"

export const BottomBar = React.memo(function BottomBar({
  glass,
  rSm,
  accent,
  accentBorder,
  subtleSqBtn,
  isOrtho,
  setIsOrtho,
  showScaleRef,
  setShowScaleRef,
  refTooltip,
  onTriggerRefModelInput,
  showGrid,
  setShowGrid,
  showOverhangs,
  setShowOverhangs,
  overhangAngleDeg,
  setOverhangAngleDeg,
  showWireframe,
  setShowWireframe,
  snapEnabled,
  setSnapEnabled,
  objectSnapEnabled,
  setObjectSnapEnabled,
  snapStepMm,
  setSnapStepMm,
  lengthUnit,
  sceneRef,
  isTurntable,
  setIsTurntable,
  primarySelectedId,
  snapAction,
  executeSnapshot,
  copiedShot,
  setSnapshotModalOpen,
  objects,
  handleSaveProjectFile,
  savedBadge,
  onOpenExportModal,
  selectedIds,
  selectedTriCount = 0,
}: {
  glass: React.CSSProperties
  rSm: number
  accent: string
  accentBorder: string
  subtleSqBtn: (active?: boolean) => React.CSSProperties
  isOrtho: boolean
  setIsOrtho: React.Dispatch<React.SetStateAction<boolean>>
  showScaleRef: boolean
  setShowScaleRef: React.Dispatch<React.SetStateAction<boolean>>
  refTooltip: string
  onTriggerRefModelInput: () => void
  showGrid: boolean
  setShowGrid: React.Dispatch<React.SetStateAction<boolean>>
  showOverhangs: boolean
  setShowOverhangs: React.Dispatch<React.SetStateAction<boolean>>
  overhangAngleDeg: number
  setOverhangAngleDeg: React.Dispatch<React.SetStateAction<number>>
  showWireframe: boolean
  setShowWireframe: React.Dispatch<React.SetStateAction<boolean>>
  snapEnabled: boolean
  setSnapEnabled: React.Dispatch<React.SetStateAction<boolean>>
  objectSnapEnabled: boolean
  setObjectSnapEnabled: React.Dispatch<React.SetStateAction<boolean>>
  snapStepMm: number
  setSnapStepMm: React.Dispatch<React.SetStateAction<number>>
  lengthUnit: LengthUnit
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  isTurntable: boolean
  setIsTurntable: React.Dispatch<React.SetStateAction<boolean>>
  primarySelectedId: string | null
  snapAction: SnapAction
  executeSnapshot: () => void
  copiedShot: boolean
  setSnapshotModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  objects: SceneObject[]
  handleSaveProjectFile: () => void
  savedBadge: boolean
  onOpenExportModal: () => void
  selectedIds: string[]
  selectedTriCount?: number
}) {
  const t = useT()
  const [snapPopoverOpen, setSnapPopoverOpen] = React.useState(false)
  const [overhangPopoverOpen, setOverhangPopoverOpen] = React.useState(false)
  const snapBtnRef = React.useRef<HTMLButtonElement>(null)
  const overhangBtnRef = React.useRef<HTMLButtonElement>(null)
  const bananaLongPress = useLongPressHandlers({
    onClick: () => setShowScaleRef((v) => !v),
    onLongPress: onTriggerRefModelInput,
  })
  const overhangLongPress = useLongPressHandlers({
    onClick: () => setShowOverhangs((v) => !v),
    onLongPress: () => {
      setSnapPopoverOpen(false)
      setOverhangPopoverOpen((v) => !v)
    },
  })
  const snapLongPress = useLongPressHandlers({
    onClick: () => setSnapEnabled((v) => !v),
    onLongPress: () => {
      setOverhangPopoverOpen(false)
      setSnapPopoverOpen((v) => !v)
    },
  })
  const touchBtnStyle = (active: boolean): React.CSSProperties => ({
    ...subtleSqBtn(active),
    WebkitTouchCallout: "none",
    userSelect: "none",
  })
  const snapActiveParts: string[] = []
  if (snapEnabled) {
    snapActiveParts.push(
      t("snap.gridShort", {
        step: fmt(lengthToDisplay(snapStepMm / 10, lengthUnit)),
        unit: lengthUnit,
      })
    )
  }
  if (objectSnapEnabled) {
    snapActiveParts.push(t("snap.objectsShort"))
  }
  const snapTooltip = t("bottom.snapStatus", {
    status: snapActiveParts.length > 0 ? snapActiveParts.join(", ") : t("snap.off"),
  })
  const wireTitle =
    selectedTriCount > 0
      ? `${t("bottom.wireframe")} (${formatInt(selectedTriCount)})`
      : t("bottom.wireframe")
  return (
    <div
      className="addhole-bottom-bar"
      style={{
        position: "absolute",
        bottom: 14,
        left: 14,
        right: 14,
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-end",
        gap: 8,
        zIndex: Z.panel,
        pointerEvents: "none",
      }}
    >
      {/* BOTTOM-LEFT: DISPLAY TOGGLES */}
      <div
        className="addhole-bottom-display"
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 6,
          pointerEvents: "auto",
        }}
      >
        <div className="addhole-display-toggles" style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <button
            type="button"
            title={
              isOrtho
                ? t("bottom.ortho")
                : t("bottom.persp")
            }
            onClick={() => setIsOrtho((v) => !v)}
            style={subtleSqBtn(false)}
          >
            <Icon name={isOrtho ? "ortho" : "persp"} size={18} />
          </button>

          <button
            type="button"
            title={refTooltip}
            {...bananaLongPress}
            style={touchBtnStyle(showScaleRef)}
          >
            <Icon name="banana" size={18} />
          </button>

          <button
            type="button"
            title={t("bottom.grid")}
            onClick={() => setShowGrid((v) => !v)}
            style={subtleSqBtn(showGrid)}
          >
            <Icon name="grid" size={18} />
          </button>

          <button
            ref={overhangBtnRef}
            type="button"
            title={t("bottom.overhangTitle", { angle: overhangAngleDeg })}
            aria-label={t("bottom.overhang")}
            aria-pressed={showOverhangs}
            aria-expanded={overhangPopoverOpen}
            {...overhangLongPress}
            style={touchBtnStyle(showOverhangs)}
          >
            <Icon name="overhang" size={18} />
          </button>
          {overhangPopoverOpen && (
            <OverhangOptionsPopover
              anchorRef={overhangBtnRef}
              onClose={() => setOverhangPopoverOpen(false)}
              glass={glass}
              rSm={rSm}
              accentBorder={accentBorder}
              showOverhangs={showOverhangs}
              setShowOverhangs={setShowOverhangs}
              overhangAngleDeg={overhangAngleDeg}
              setOverhangAngleDeg={setOverhangAngleDeg}
            />
          )}

          <button
            type="button"
            title={wireTitle}
            aria-label={wireTitle}
            onClick={() => setShowWireframe((v) => !v)}
            style={subtleSqBtn(showWireframe)}
          >
            <Icon name="tris" size={18} />
          </button>

          <button
            ref={snapBtnRef}
            type="button"
            title={snapTooltip}
            aria-label={snapTooltip}
            aria-pressed={snapEnabled}
            aria-expanded={snapPopoverOpen}
            {...snapLongPress}
            style={touchBtnStyle(snapEnabled)}
          >
            <Icon name="magnet" size={18} />
          </button>
          {snapPopoverOpen && (
            <SnapOptionsPopover
              anchorRef={snapBtnRef}
              onClose={() => setSnapPopoverOpen(false)}
              glass={glass}
              rSm={rSm}
              accentBorder={accentBorder}
              snapEnabled={snapEnabled}
              setSnapEnabled={setSnapEnabled}
              objectSnapEnabled={objectSnapEnabled}
              setObjectSnapEnabled={setObjectSnapEnabled}
              snapStepMm={snapStepMm}
              setSnapStepMm={setSnapStepMm}
              lengthUnit={lengthUnit}
            />
          )}
        </div>

        <div className="addhole-view-presets" style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
          {[
            { l: t("bottom.view.front"), p: [0, -1, 0] },
            { l: t("bottom.view.left"), p: [-1, 0, 0] },
            { l: t("bottom.view.right"), p: [1, 0, 0] },
            { l: t("bottom.view.top"), p: [0, -0.001, 1] },
          ].map((v) => (
            <button
              key={v.l}
              type="button"
              onClick={() => {
                sceneRef.current?.setViewPreset(v.p[0], v.p[1], v.p[2])
              }}
              style={{
                ...glass,
                height: 30,
                padding: "0 9px",
                borderRadius: rSm,
                fontSize: 12,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {v.l}
            </button>
          ))}

          <button
            type="button"
            title={t("bottom.turntable")}
            onClick={() => setIsTurntable((v) => !v)}
            style={{
              ...glass,
              height: 30,
              padding: "0 9px",
              borderRadius: rSm,
              backgroundColor: isTurntable
                ? "rgba(255,255,255,0.12)"
                : glass.backgroundColor,
              border: `1px solid ${
                isTurntable
                  ? "rgba(255,255,255,0.22)"
                  : "rgba(255,255,255,0.12)"
              }`,
              fontSize: 12,
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              cursor: "pointer",
            }}
          >
            <Icon name="turntable" size={18} />
            <span>360°</span>
          </button>

          <button
            type="button"
            className="addhole-bottom-focus-btn"
            title={t("bottom.focus")}
            onClick={() => sceneRef.current?.focusObject(primarySelectedId)}
            style={{
              ...glass,
              width: 30,
              height: 30,
              padding: 0,
              borderRadius: rSm,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <Icon name="focus" size={18} />
          </button>
        </div>
      </div>

      {/* BOTTOM-RIGHT: SNAPSHOT + SAVE .AHO + EXPORT STL */}
      <div
        className="addhole-bottom-actions"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          pointerEvents: "auto",
        }}
      >
        <div
          className="addhole-bottom-snapshot-group"
          style={{
            ...glass,
            height: 32,
            borderRadius: rSm,
            display: "inline-flex",
            alignItems: "center",
            overflow: "hidden",
          }}
        >
          <button
            type="button"
            title={
              snapAction === "clipboard"
                ? t("bottom.snapClipboard")
                : t("bottom.snapPng")
            }
            onClick={executeSnapshot}
            style={{
              height: "100%",
              padding: "0 10px",
              border: "none",
              background: "transparent",
              color: UI_COLORS.text,
              fontSize: 12.5,
              fontWeight: 600,
              display: "inline-flex",
              alignItems: "center",
              gap: 5,
              cursor: "pointer",
            }}
          >
            <Icon name="camera" size={18} />
            <span>{copiedShot ? t("bottom.done") : t("menu.snapshot")}</span>
          </button>
          <button
            type="button"
            title={t("menu.snapshotSettings")}
            onClick={() => setSnapshotModalOpen(true)}
            style={{
              width: 28,
              height: "100%",
              border: "none",
              borderLeft: "1px solid rgba(255,255,255,0.14)",
              background: "transparent",
              color: "#94A3B8",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              padding: 0,
            }}
          >
            <Icon name="gear" size={14} />
          </button>
        </div>

        <button
          type="button"
          className="addhole-bottom-save-btn"
          title={t("bottom.saveTitle")}
          disabled={objects.length === 0}
          onClick={handleSaveProjectFile}
          style={{
            ...glass,
            height: 32,
            padding: "0 11px",
            borderRadius: rSm,
            fontSize: 12.5,
            fontWeight: 600,
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            cursor: objects.length ? "pointer" : "not-allowed",
            opacity: objects.length ? 1 : 0.45,
          }}
        >
          <Icon name="save" size={18} />
          <span>{savedBadge ? t("bottom.saved") : t("menu.save")}</span>
        </button>

        <button
          type="button"
          data-testid="export-modal-open"
          className="addhole-bottom-export-btn"
          title={t("bottom.exportStlTitle")}
          disabled={objects.length === 0}
          onClick={onOpenExportModal}
          style={{
            ...glass,
            height: 32,
            padding: "0 12px",
            borderRadius: rSm,
            backgroundColor: objects.length ? accent : glass.backgroundColor,
            backgroundImage: objects.length ? ACCENT_GRADIENT : undefined,
            border: `1px solid ${
              objects.length ? accentBorder : "rgba(255,255,255,0.12)"
            }`,
            fontWeight: 700,
            fontSize: 12.5,
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            cursor: objects.length ? "pointer" : "not-allowed",
            opacity: objects.length ? 1 : 0.45,
          }}
        >
          <Icon name="download" size={18} />
          <span className="addhole-bottom-export-label">
            {selectedIds.length > 0
              ? t("bottom.exportSelected", { count: selectedIds.length })
              : t("bottom.exportLabel")}
          </span>
        </button>
      </div>
    </div>
  )
})
