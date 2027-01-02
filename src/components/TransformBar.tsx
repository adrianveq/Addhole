import * as React from "react"
import { ArrayToolMode, MeasureSubMode, ToolMode } from "../types/editor"
import { Icon } from "./Icon"
import { useT } from "../i18n/LanguageContext"
import { axisInk } from "./inspector/shared"
import { ACCENT_GRADIENT, Z } from "../styles/uiStyles"
import { MEASURE_COLOR_CSS } from "../three/measureTool"
import { SecondaryToolId, useTransformBarOrder } from "../hooks/useTransformBarOrder"
import { useViewportLayout } from "../hooks/useViewportLayout"
import { useTransformBarLayout } from "../hooks/useTransformBarLayout"

export const TransformBar = React.memo(function TransformBar({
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
  cutToolMode = "plane",
  onApplyCurveCut,
  canApplyCurveCut = false,
  onApplyLineCut,
  canApplyLineCut = false,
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
  objectsPanelWidth,
  inspectorPanelWidth,
  arrayMode = "off",
  onToggleArray,
  onApplyArray,
  onResetArray,
  canApplyArray = false,
  measureSubMode = "points",
  onMeasureSubModeChange,
  selectedIsGroup = false,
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
  cutToolMode?: import("../types/editor").CutToolMode
  onApplyCurveCut?: (mode: "both" | "deleteSmallest") => void
  canApplyCurveCut?: boolean
  onApplyLineCut?: (mode: "both" | "deleteSmallest") => void
  canApplyLineCut?: boolean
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
  unbakedTools?: Partial<Record<"deform" | "bevel" | "hollow" | "inflate" | "cut", boolean>>
  objectsPanelWidth?: number
  inspectorPanelWidth?: number
  arrayMode?: ArrayToolMode
  onToggleArray?: () => void
  onApplyArray?: () => void
  onResetArray?: () => void
  canApplyArray?: boolean
  measureSubMode?: MeasureSubMode
  onMeasureSubModeChange?: (mode: MeasureSubMode) => void
  selectedIsGroup?: boolean
}) {
  const t = useT()
  const [moreOpen, setMoreOpen] = React.useState(false)
  const moreRef = React.useRef<HTMLDivElement | null>(null)
  const {
    width: viewportWidth,
    height: viewportHeight,
    isPhoneLandscape,
    isPortraitMobile,
  } = useViewportLayout()
  const {
    transformOrder,
    secondaryOrder,
    transformGroupRef,
    secondaryGroupRef,
    overflowMenuRef,
    moreButtonRef,
    secondaryLayoutRef,
    dragging,
    onToolPointerDown,
    consumeSuppressedClick,
  } = useTransformBarOrder()

  React.useEffect(() => {
    if (dragging?.group === "transform") {
      setMoreOpen(false)
    }
  }, [dragging])

  React.useEffect(() => {
    if (!moreOpen) return
    const onPointerDown = (e: PointerEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) {
        setMoreOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMoreOpen(false)
    }
    window.addEventListener("pointerdown", onPointerDown)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("pointerdown", onPointerDown)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [moreOpen])
  const toolBtnStyle = (
    active: boolean,
    activeBg: string,
    hasBadge = false,
    isDragged = false
  ): React.CSSProperties => ({
    height: 30,
    width: 32,
    padding: 0,
    borderRadius: Math.max(2, rSm - 2),
    border: isDragged ? `1px dashed ${accentBorder}` : "none",
    backgroundColor: active ? activeBg : isDragged ? "rgba(255,255,255,0.08)" : "transparent",
    backgroundImage: active ? ACCENT_GRADIENT : undefined,
    color: active ? "#FFFFFF" : "#CBD5E1",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: isDragged ? "grabbing" : "pointer",
    position: hasBadge || isDragged ? "relative" : undefined,
    opacity: isDragged ? 0.55 : 1,
    transform: isDragged ? "scale(0.95)" : undefined,
    transition: isDragged ? "none" : "opacity 120ms ease, transform 120ms ease",
    userSelect: "none",
    zIndex: isDragged ? 2 : undefined,
  })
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
  const secondaryToolMap: Record<
    string,
    {
      id: string
      icon: string
      label: string
      title: string
      shortcut?: string
      active: boolean
      activeBg: string
      unbaked?: boolean
      disabled?: boolean
      onClick: () => void
    }
  > = {
    measure: {
      id: "measure",
      icon: "measure",
      label: t("transform.measure"),
      title: t("transform.measureTitle"),
      shortcut: "U",
      active: toolMode === "measure" && !textToolActive,
      activeBg: MEASURE_COLOR_CSS,
      onClick: () => setToolMode("measure"),
    },
    bevel: {
      id: "bevel",
      icon: "bevel",
      label: t("transform.bevel"),
      title: selectedIsGroup
        ? t("transform.groupToolUnavailable", { tool: t("transform.bevel") })
        : t("transform.bevelTitle"),
      shortcut: "B",
      active: toolMode === "bevel" && !textToolActive,
      activeBg: accent,
      unbaked: unbakedTools?.bevel,
      disabled: selectedIsGroup,
      onClick: () => setToolMode("bevel"),
    },
    hollow: {
      id: "hollow",
      icon: "hollow",
      label: t("transform.hollow"),
      title: selectedIsGroup
        ? t("transform.groupToolUnavailable", { tool: t("transform.hollow") })
        : t("transform.hollow"),
      active: toolMode === "hollow" && !textToolActive,
      activeBg: accent,
      unbaked: unbakedTools?.hollow,
      disabled: selectedIsGroup,
      onClick: () => setToolMode("hollow"),
    },
    cut: {
      id: "cut",
      icon: "planeCut",
      label: t("transform.cut"),
      title: selectedIsGroup
        ? t("transform.groupToolUnavailable", { tool: t("transform.cut") })
        : t("transform.cutTitle"),
      shortcut: "C",
      active: toolMode === "cut" && !textToolActive,
      activeBg: accent,
      unbaked: unbakedTools?.cut,
      disabled: selectedIsGroup,
      onClick: () => setToolMode("cut"),
    },
    deform: {
      id: "deform",
      icon: "deform",
      label: t("transform.deform"),
      title: selectedIsGroup
        ? t("transform.groupToolUnavailable", { tool: t("transform.deform") })
        : t("transform.deformTitle"),
      active: toolMode === "deform" && !textToolActive,
      activeBg: accent,
      unbaked: unbakedTools?.deform,
      disabled: selectedIsGroup,
      onClick: () => setToolMode("deform"),
    },
    inflate: {
      id: "inflate",
      icon: "inflate",
      label: t("transform.inflate"),
      title: selectedIsGroup
        ? t("transform.groupToolUnavailable", { tool: t("transform.inflate") })
        : t("transform.inflateTitle"),
      shortcut: "I",
      active: toolMode === "inflate" && !textToolActive,
      activeBg: accent,
      unbaked: unbakedTools?.inflate,
      disabled: selectedIsGroup,
      onClick: () => setToolMode("inflate"),
    },
  }
  if (showTextTool) {
    secondaryToolMap.text = {
      id: "text",
      icon: "textShape",
      label: t("transform.text"),
      title: t("transform.textTitle"),
      active: textToolActive,
      activeBg: accent,
      onClick: onTextTool,
    }
  }
  const secondaryTools = secondaryOrder
    .map((id) => secondaryToolMap[id])
    .filter((item): item is NonNullable<typeof item> => Boolean(item))

  const transformToolMap = {
    transform: { id: "transform" as const, label: t("transform.transform"), key: "T", icon: "transform" },
    move: { id: "move" as const, label: t("transform.move"), key: "M", icon: "move" },
    rotate: { id: "rotate" as const, label: t("transform.rotate"), key: "R", icon: "rotate" },
    scale: { id: "scale" as const, label: t("transform.scale"), key: "S", icon: "scale" },
  }
  const transformTools = transformOrder.map((id) => transformToolMap[id])

  const landLayout = useTransformBarLayout({
    viewportWidth,
    viewportHeight,
    isPhoneLandscape,
    objectsCollapsed,
    inspectorCollapsed,
    toolMode,
    textToolActive,
    secondaryCount: secondaryTools.length,
  })

  const leftBound = 14 + Math.max(298, objectsPanelWidth ?? 298) + 12
  const rightBound = 14 + (inspectorPanelWidth ?? objectsPanelWidth ?? 308) + 12
  const availableBarWidth = isPortraitMobile
    ? viewportWidth - 16
    : Math.max(200, viewportWidth - 2 * Math.max(leftBound, rightBound))
  const barCenterLeft: string | number = landLayout.active
    ? landLayout.centerX
    : "50%"
  const rightBudgetPx = availableBarWidth - 144
  const maxSlots = landLayout.active
    ? landLayout.maxSlots
    : Math.max(1, Math.floor((rightBudgetPx - 4) / 34))
  const contextualStyleOverride: React.CSSProperties | undefined = landLayout.active
    ? { maxWidth: landLayout.contextualMaxWidth }
    : undefined

  let visibleTools = secondaryTools
  let overflowTools: typeof secondaryTools = []
  let promotedActiveId: SecondaryToolId | null = null
  if (secondaryTools.length > maxSlots) {
    const visibleCount = Math.max(1, maxSlots - 1)
    visibleTools = secondaryTools.slice(0, visibleCount)
    overflowTools = secondaryTools.slice(visibleCount)
    const activeOverflowIdx = overflowTools.findIndex((item) => item.active)
    if (activeOverflowIdx >= 0) {
      const [activeItem] = overflowTools.splice(activeOverflowIdx, 1)
      promotedActiveId = activeItem.id as SecondaryToolId
      const displaced = visibleTools[visibleTools.length - 1]
      visibleTools[visibleTools.length - 1] = activeItem
      if (displaced) overflowTools.unshift(displaced)
    }
  }
  secondaryLayoutRef.current = {
    visibleIds: visibleTools.map((item) => item.id as SecondaryToolId),
    overflowIds: overflowTools.map((item) => item.id as SecondaryToolId),
    promotedActiveId,
  }
  const hasOverflowUnbaked = overflowTools.some((item) => item.unbaked)
  const secondaryDropTarget = dragging?.group === "secondary" ? dragging.dropTarget : null
  const draggedSecondaryTool =
    dragging?.group === "secondary" ? secondaryToolMap[dragging.id] ?? null : null
  const moreRect = dragging?.group === "secondary" ? moreRef.current?.getBoundingClientRect() : null

  return (
    <div
      className={`addhole-transform-bar${objectsCollapsed ? "" : " addhole-transform-bar-below-objects"}${inspectorCollapsed ? "" : " addhole-transform-bar-below-inspector"}${landLayout.active && landLayout.useSecondRow ? " addhole-transform-bar--land-row2" : ""}`}
      style={{
        position: "absolute",
        top: topOffset,
        left: barCenterLeft,
        transform: "translateX(-50%)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 6,
        zIndex: Z.panel,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, position: "relative", zIndex: 2 }}>
        <div
          ref={transformGroupRef}
          style={{
            ...glass,
            height: 36,
            borderRadius: rSm,
            padding: 2,
            display: "flex",
            gap: 2,
            flexShrink: 0,
            cursor: dragging?.group === "transform" ? "grabbing" : undefined,
          }}
        >
          {transformTools.map((tool) => {
            const active = toolMode === tool.id && !textToolActive
            const isDragged =
              dragging?.group === "transform" && dragging.id === tool.id
            return (
              <button
                key={tool.id}
                type="button"
                data-tool-id={tool.id}
                data-testid={`tool-${tool.id}`}
                title={tool.key ? `${tool.label} (${tool.key})` : tool.label}
                onPointerDown={(e) => onToolPointerDown("transform", tool.id, e)}
                onClick={() => {
                  if (consumeSuppressedClick()) return
                  setToolMode(tool.id)
                }}
                style={toolBtnStyle(active, accent, false, isDragged)}
              >
                <Icon name={tool.icon} size={18} />
              </button>
            )
          })}
        </div>

        <div ref={moreRef} style={{ position: "relative", flexShrink: 0 }}>
          <div
            ref={secondaryGroupRef}
            style={{
              ...glass,
              position: "relative",
              height: 36,
              borderRadius: rSm,
              padding: 2,
              display: "flex",
              gap: 2,
              cursor: dragging?.group === "secondary" ? "grabbing" : undefined,
              boxShadow:
                secondaryDropTarget?.zone === "bar"
                  ? `0 0 0 1px ${accentBorder}`
                  : undefined,
            }}
          >
            {visibleTools.map((tool) => {
              const isDragged =
                dragging?.group === "secondary" && dragging.id === tool.id
              return (
                <button
                  key={tool.id}
                  type="button"
                  data-tool-id={tool.id}
                  data-testid={`tool-${tool.id}`}
                  title={tool.title}
                  aria-label={tool.label}
                  aria-pressed={tool.active}
                  aria-disabled={tool.disabled ? true : undefined}
                  onPointerDown={(e) => onToolPointerDown("secondary", tool.id, e, "bar")}
                  onClick={() => {
                    if (consumeSuppressedClick() || tool.disabled) return
                    tool.onClick()
                  }}
                  style={{
                    ...toolBtnStyle(
                      tool.active,
                      tool.activeBg,
                      tool.unbaked !== undefined,
                      isDragged
                    ),
                    opacity: tool.disabled ? 0.36 : undefined,
                    cursor: tool.disabled ? "default" : undefined,
                    touchAction: "none",
                  }}
                >
                  <Icon name={tool.icon} size={18} />
                  {renderUnbakedDot(tool.unbaked)}
                </button>
              )
            })}
            {secondaryDropTarget?.zone === "bar" && (
              <span
                aria-hidden="true"
                style={{
                  position: "absolute",
                  top: 6,
                  bottom: 6,
                  left: secondaryDropTarget.indicatorX - 1,
                  width: 2,
                  borderRadius: 1,
                  backgroundColor: accentBorder,
                  boxShadow: "0 0 6px rgba(96,165,250,0.8)",
                  pointerEvents: "none",
                  zIndex: 5,
                }}
              />
            )}
            {overflowTools.length > 0 && (
              <button
                ref={moreButtonRef}
                type="button"
                title={t("transform.moreTools")}
                aria-label={t("transform.moreTools")}
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                onClick={() => setMoreOpen((v) => !v)}
                style={{
                  ...toolBtnStyle(
                    moreOpen || secondaryDropTarget?.zone === "moreBtn",
                    secondaryDropTarget?.zone === "moreBtn"
                      ? "rgba(96,165,250,0.28)"
                      : "rgba(255,255,255,0.12)",
                    true
                  ),
                  boxShadow:
                    secondaryDropTarget?.zone === "moreBtn"
                      ? `0 0 0 1px ${accentBorder}`
                      : undefined,
                  outline: "none",
                }}
              >
                <Icon name="more" size={18} />
                {renderUnbakedDot(hasOverflowUnbaked)}
              </button>
            )}
          </div>
          {overflowTools.length > 0 && moreOpen && (
            <div
              ref={overflowMenuRef}
              role="menu"
              className="addhole-inspector-scroll"
              onClick={(e) => e.stopPropagation()}
              style={{
                ...glass,
                position: "absolute",
                top: isPhoneLandscape ? 36 : 40,
                right: 0,
                minWidth: 176,
                maxHeight:
                  landLayout.active && landLayout.useSecondRow
                    ? "calc(100dvh - 96px)"
                    : "calc(100dvh - 56px)",
                overflowY: "auto",
                overscrollBehavior: "contain",
                borderRadius: rSm,
                padding: 4,
                display: "flex",
                flexDirection: "column",
                gap: 2,
                zIndex: 3,
                boxShadow:
                  secondaryDropTarget?.zone === "overflow"
                    ? `0 0 0 1px ${accentBorder}, 0 10px 28px rgba(0,0,0,0.38)`
                    : "0 10px 28px rgba(0,0,0,0.38)",
              }}
            >
              {overflowTools.map((tool) => {
                const isDragged =
                  dragging?.group === "secondary" && dragging.id === tool.id
                return (
                  <button
                    key={tool.id}
                    type="button"
                    role="menuitem"
                    data-overflow-tool-id={tool.id}
                    className="addhole-ctx-btn"
                    title={tool.title}
                    aria-disabled={tool.disabled ? true : undefined}
                    onPointerDown={(e) =>
                      onToolPointerDown("secondary", tool.id, e, "overflow")
                    }
                    onClick={() => {
                      if (consumeSuppressedClick() || tool.disabled) return
                      setMoreOpen(false)
                      tool.onClick()
                    }}
                    style={{
                      height: 30,
                      padding: "0 8px",
                      border: isDragged ? `1px dashed ${accentBorder}` : "none",
                      borderRadius: Math.max(2, rSm - 2),
                      backgroundColor: tool.active
                        ? tool.activeBg
                        : isDragged
                          ? "rgba(255,255,255,0.08)"
                          : "transparent",
                      color: tool.active ? "#FFFFFF" : "#E2E8F0",
                      fontSize: 12,
                      fontWeight: 600,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      cursor: tool.disabled
                        ? "default"
                        : isDragged
                          ? "grabbing"
                          : "pointer",
                      opacity: tool.disabled ? 0.42 : isDragged ? 0.5 : 1,
                      textAlign: "left",
                      whiteSpace: "nowrap",
                      userSelect: "none",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <Icon name={tool.icon} size={15} />
                      <span>{tool.label}</span>
                      {tool.unbaked && (
                        <span
                          aria-hidden="true"
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: "50%",
                            backgroundColor: "#F97316",
                            flexShrink: 0,
                          }}
                        />
                      )}
                    </span>
                    {tool.shortcut && (
                      <span style={{ fontSize: 11, color: tool.active ? "#E2E8F0" : "#94A3B8" }}>
                        ({tool.shortcut})
                      </span>
                    )}
                  </button>
                )
              })}
              {secondaryDropTarget?.zone === "overflow" && (
                <span
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    left: 6,
                    right: 6,
                    top: secondaryDropTarget.indicatorY - 1,
                    height: 2,
                    borderRadius: 1,
                    backgroundColor: accentBorder,
                    boxShadow: "0 0 6px rgba(96,165,250,0.8)",
                    pointerEvents: "none",
                    zIndex: 5,
                  }}
                />
              )}
            </div>
          )}
          {dragging?.group === "secondary" && draggedSecondaryTool && moreRect && (
            <div
              aria-hidden="true"
              style={{
                ...glass,
                position: "absolute",
                left: dragging.pointerX - moreRect.left,
                top: dragging.pointerY - moreRect.top,
                transform: "translate(-50%, -50%)",
                height: 30,
                padding: "0 8px",
                borderRadius: Math.max(2, rSm - 2),
                border: `1px solid ${accentBorder}`,
                backgroundColor: draggedSecondaryTool.active
                  ? draggedSecondaryTool.activeBg
                  : "rgba(30,41,59,0.92)",
                color: "#FFFFFF",
                fontSize: 12,
                fontWeight: 600,
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                whiteSpace: "nowrap",
                pointerEvents: "none",
                zIndex: 4,
                boxShadow: "0 6px 18px rgba(0,0,0,0.45)",
              }}
            >
              <Icon name={draggedSecondaryTool.icon} size={15} />
              {secondaryDropTarget?.zone !== "bar" && (
                <span>{draggedSecondaryTool.label}</span>
              )}
            </div>
          )}
        </div>
      </div>

      {toolMode === "cut" && !textToolActive && cutToolMode === "curve" && onApplyCurveCut && (
        <div className="addhole-transform-contextual" style={{ display: "flex", gap: 5, flexWrap: "wrap", justifyContent: "center", position: "relative", zIndex: 1, ...contextualStyleOverride }}>
          <button
            type="button"
            disabled={!canApplyCurveCut}
            title={t("inspector.cut.apply")}
            onClick={() => onApplyCurveCut("both")}
            style={{
              ...contextualBtnStyle(false),
              opacity: canApplyCurveCut ? 1 : 0.45,
              cursor: canApplyCurveCut ? "pointer" : "default",
            }}
          >
            <span>{t("inspector.cut.actionCut")}</span>
          </button>
          <button
            type="button"
            disabled={!canApplyCurveCut}
            title={t("inspector.cut.curveDeleteHint")}
            onClick={() => onApplyCurveCut("deleteSmallest")}
            onMouseEnter={() => onDeleteCutHoverChange?.(true)}
            onMouseLeave={() => onDeleteCutHoverChange?.(false)}
            style={{
              ...contextualBtnStyle(false),
              opacity: canApplyCurveCut ? 1 : 0.45,
              cursor: canApplyCurveCut ? "pointer" : "default",
            }}
          >
            <span>{t("inspector.cut.actionDeleteCut")}</span>
          </button>
          {onInvertCut && (
            <button
              type="button"
              disabled={!canApplyCurveCut}
              title={t("inspector.cut.invert")}
              aria-label={t("inspector.cut.invert")}
              onClick={onInvertCut}
              style={{
                ...contextualBtnStyle(false),
                padding: "0 8px",
                opacity: canApplyCurveCut ? 1 : 0.45,
                cursor: canApplyCurveCut ? "pointer" : "default",
              }}
            >
              <Icon name="invert" size={14} strokeWidth={2.2} />
            </button>
          )}
        </div>
      )}

      {toolMode === "cut" && !textToolActive && cutToolMode === "line" && onApplyLineCut && (
        <div className="addhole-transform-contextual" style={{ display: "flex", gap: 5, flexWrap: "wrap", justifyContent: "center", position: "relative", zIndex: 1, ...contextualStyleOverride }}>
          <button
            type="button"
            data-testid="cut-line-apply-btn"
            disabled={!canApplyLineCut}
            title={t("inspector.cut.apply")}
            onClick={() => onApplyLineCut("both")}
            style={{
              ...contextualBtnStyle(false),
              opacity: canApplyLineCut ? 1 : 0.45,
              cursor: canApplyLineCut ? "pointer" : "default",
            }}
          >
            <span>{t("inspector.cut.actionCut")}</span>
          </button>
          <button
            type="button"
            data-testid="cut-line-delete-btn"
            disabled={!canApplyLineCut}
            title={t("inspector.cut.curveDeleteHint")}
            onClick={() => onApplyLineCut("deleteSmallest")}
            onMouseEnter={() => onDeleteCutHoverChange?.(true)}
            onMouseLeave={() => onDeleteCutHoverChange?.(false)}
            style={{
              ...contextualBtnStyle(false),
              opacity: canApplyLineCut ? 1 : 0.45,
              cursor: canApplyLineCut ? "pointer" : "default",
            }}
          >
            <span>{t("inspector.cut.actionDeleteCut")}</span>
          </button>
          {onInvertCut && (
            <button
              type="button"
              disabled={!canApplyLineCut}
              title={t("inspector.cut.invert")}
              aria-label={t("inspector.cut.invert")}
              onClick={onInvertCut}
              style={{
                ...contextualBtnStyle(false),
                padding: "0 8px",
                opacity: canApplyLineCut ? 1 : 0.45,
                cursor: canApplyLineCut ? "pointer" : "default",
              }}
            >
              <Icon name="invert" size={14} strokeWidth={2.2} />
            </button>
          )}
        </div>
      )}

      {toolMode === "cut" && !textToolActive && cutToolMode !== "curve" && cutToolMode !== "line" && cutToolMode !== "section" && onApplyCut && (
        <div className="addhole-transform-contextual" style={{ display: "flex", gap: 5, flexWrap: "wrap", justifyContent: "center", position: "relative", zIndex: 1, ...contextualStyleOverride }}>
          <button
            type="button"
            data-testid="cut-apply-btn"
            title={t("inspector.cut.apply")}
            onClick={onApplyCut}
            style={contextualBtnStyle(false)}
          >
            <span>{t("inspector.cut.actionCut")}</span>
          </button>
          {onDeleteCut && (
            <button
              type="button"
              title={t("inspector.cut.actionDeleteCut")}
              onClick={onDeleteCut}
              onMouseEnter={() => onDeleteCutHoverChange?.(true)}
              onMouseLeave={() => onDeleteCutHoverChange?.(false)}
              style={contextualBtnStyle(false)}
            >
              <span>{t("inspector.cut.actionDeleteCut")}</span>
            </button>
          )}
          {onInvertCut && (
            <button
              type="button"
              title={t("inspector.cut.invert")}
              aria-label={t("inspector.cut.invert")}
              onClick={onInvertCut}
              style={{
                ...contextualBtnStyle(false),
                padding: "0 8px",
              }}
            >
              <Icon name="invert" size={14} strokeWidth={2.2} />
            </button>
          )}
        </div>
      )}

      {toolMode === "move" && arrayMode !== "off" && (onApplyArray || onResetArray) ? (
        <div className="addhole-transform-contextual" style={{ display: "flex", gap: 5, flexWrap: "wrap", justifyContent: "center", position: "relative", zIndex: 1, ...contextualStyleOverride }}>
          {onApplyArray && (
            <button
              type="button"
              disabled={!canApplyArray}
              onClick={onApplyArray}
              style={{
                ...contextualBtnStyle(false),
                opacity: canApplyArray ? 1 : 0.45,
                cursor: canApplyArray ? "pointer" : "default",
              }}
            >
              <span>{t("inspector.array.apply")}</span>
            </button>
          )}
          {onResetArray && (
            <button
              type="button"
              title={t("inspector.array.reset")}
              aria-label={t("inspector.array.reset")}
              onClick={onResetArray}
              style={contextualBtnStyle(false)}
            >
              <Icon name="reset" size={14} />
              <span>{t("menu.reset")}</span>
            </button>
          )}
        </div>
      ) : (toolMode === "transform" ||
        toolMode === "move" ||
        toolMode === "rotate") &&
        (showDropButton ||
          (showCenterButton &&
            (toolMode === "transform" || toolMode === "move")) ||
          (toolMode === "move" && Boolean(onToggleArray))) && (
          <div className="addhole-transform-contextual" style={{ display: "flex", gap: 5, flexWrap: "wrap", justifyContent: "center", position: "relative", zIndex: 1, ...contextualStyleOverride }}>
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
            {toolMode === "move" && onToggleArray && (
              <button
                type="button"
                title={t("transform.arrayTitle")}
                aria-pressed={arrayMode !== "off"}
                onClick={onToggleArray}
                style={contextualBtnStyle(false)}
              >
                <Icon name="array" size={14} />
                <span>{t("transform.array")}</span>
              </button>
            )}
          </div>
        )}

      {toolMode === "bevel" &&
        !textToolActive &&
        (onBevelResetActiveEntry || onBevelAddEntry) && (
          <div className="addhole-transform-contextual" style={{ display: "flex", gap: 5, flexWrap: "wrap", justifyContent: "center", position: "relative", zIndex: 1, ...contextualStyleOverride }}>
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
            {onBevelResetActiveEntry && (
              <button
                type="button"
                title={t("inspector.bevel.remove")}
                aria-label={t("inspector.bevel.remove")}
                disabled={!canBevelResetActiveEntry}
                onClick={onBevelResetActiveEntry}
                style={{
                  ...contextualBtnStyle(false),
                  opacity: canBevelResetActiveEntry ? 1 : 0.45,
                  cursor: canBevelResetActiveEntry ? "pointer" : "default",
                }}
              >
                <Icon name="trash" size={14} />
                <span>{t("objects.delete")}</span>
              </button>
            )}
          </div>
        )}

      {toolMode === "measure" && !textToolActive && (
        <div
          className="addhole-transform-contextual"
          style={{
            ...glass,
            height: 36,
            borderRadius: rSm,
            padding: 2,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 2,
            position: "relative",
            zIndex: 1,
          }}
        >
          {(
            [
              {
                id: "points" as const,
                label: t("measure.mode.points"),
                title: t("measure.mode.pointsTitle"),
                icon: (
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2">
                    <line x1="6.8" y1="13.2" x2="9.1" y2="10.9" strokeLinecap="butt" />
                    <line x1="10.9" y1="9.1" x2="13.2" y2="6.8" strokeLinecap="butt" />
                    <circle cx="4" cy="16" r="2.3" fill="currentColor" stroke="none" />
                    <circle cx="16" cy="4" r="2.3" fill="currentColor" stroke="none" />
                  </svg>
                ),
              },
              {
                id: "edge" as const,
                label: t("measure.mode.edge"),
                title: t("measure.mode.edgeTitle"),
                icon: (
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round">
                    <line x1="4.5" y1="15.5" x2="15.5" y2="4.5" />
                    <line x1="2.7" y1="13.7" x2="6.3" y2="17.3" strokeWidth="1.7" />
                    <line x1="13.7" y1="2.7" x2="17.3" y2="6.3" strokeWidth="1.7" />
                  </svg>
                ),
              },
              {
                id: "circle" as const,
                label: t("measure.mode.circle"),
                title: t("measure.mode.circleTitle"),
                icon: (
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <circle cx="10" cy="10" r="5.5" />
                    <line x1="4.2" y1="15.8" x2="15.8" y2="4.2" />
                  </svg>
                ),
              },
            ] as const
          ).map((item) => {
            const active = measureSubMode === item.id
            return (
              <button
                key={item.id}
                type="button"
                title={item.title}
                aria-label={item.label}
                aria-pressed={active}
                onClick={() => onMeasureSubModeChange?.(item.id)}
                style={toolBtnStyle(active, MEASURE_COLOR_CSS)}
              >
                {item.icon}
              </button>
            )
          })}
        </div>
      )}

      {toolMode === "scale" && showResetScaleButton && handleResetScale && (
        <div className="addhole-transform-contextual" style={{ display: "flex", gap: 5, flexWrap: "wrap", justifyContent: "center", position: "relative", zIndex: 1, ...contextualStyleOverride }}>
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
          className="addhole-transform-contextual"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            position: "relative",
            zIndex: 1,
            ...contextualStyleOverride,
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
})
