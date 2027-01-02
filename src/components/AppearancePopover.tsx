import * as React from "react"
import { createPortal } from "react-dom"
import {
  GROUP_COLOR_TRANSPARENT,
  isGroupColorTransparent,
  PALETTE,
} from "../constants/editorConfig"
import {
  SceneControllerHandle,
  SceneObject,
} from "../types/editor"
import { Icon, SolidCheckerIcon } from "./Icon"
import { UI_COLORS, Z } from "../styles/uiStyles"
import { neutralChipBtn, rangePctStyle } from "../styles/uiStyles"
import {
  MATERIAL_PRESETS,
  type MaterialType,
  normalizeMaterialType,
} from "../three/materialTypes"
import { useT } from "../i18n/LanguageContext"

const APPEARANCE_POPOVER_CHECKER_TILE_PX = 9

function appearancePopoverBase(
  glass: React.CSSProperties,
  rSm: number
): React.CSSProperties {
  return {
    ...glass,
    width: 268,
    maxWidth: "calc(100vw - 28px)",
    padding: "16px 18px 14px",
    borderRadius: rSm,
    display: "flex",
    flexDirection: "column",
    gap: 12,
    alignItems: "stretch",
    zIndex: Z.popover,
    overflow: "visible",
    boxShadow: "0 8px 24px rgba(0,0,0,0.18)",
  }
}

export function appearanceInspectorColorPopoverStyle(
  glass: React.CSSProperties,
  rSm: number
): React.CSSProperties {
  return {
    ...appearancePopoverBase(glass, rSm),
    position: "fixed",
    left: 0,
    top: 0,
    zIndex: Z.popover,
    maxHeight: "calc(100dvh - 28px)",
    overflowY: "auto",
    fontFamily: "Inter, system-ui, sans-serif",
    color: UI_COLORS.text,
    userSelect: "none",
  }
}

export function appearanceObjectsListColorPopoverStyle(
  glass: React.CSSProperties,
  rSm: number
): React.CSSProperties {
  return {
    ...appearancePopoverBase(glass, rSm),
    position: "fixed",
    left: 0,
    top: 0,
    zIndex: Z.popover,
    maxHeight: "calc(100dvh - 20px)",
    overflowY: "auto",
    overscrollBehavior: "contain",
    fontFamily: "Inter, system-ui, sans-serif",
    color: UI_COLORS.text,
    userSelect: "none",
  }
}

/** Reserved space per swatch so selection rings do not shift the row. */
export const APPEARANCE_SWATCH_SLOT_PX = 24

export const appearanceSwatchSlotStyle: React.CSSProperties = {
  width: APPEARANCE_SWATCH_SLOT_PX,
  height: APPEARANCE_SWATCH_SLOT_PX,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
}

export const appearanceSwatchRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  flexWrap: "nowrap",
  width: "100%",
  boxSizing: "border-box",
  padding: "4px 0",
}

function AppearanceSwatchSlot({
  children,
}: {
  children: React.ReactNode
}) {
  return <span style={appearanceSwatchSlotStyle}>{children}</span>
}

/** Shared 20px circle; selection ring is drawn outside via box-shadow (fits 24px slot). */
function appearancePaletteSwatchButtonStyle(
  selected: boolean,
  accentBorder: string,
  extra: React.CSSProperties = {}
): React.CSSProperties {
  return {
    width: 20,
    height: 20,
    borderRadius: 99,
    boxSizing: "border-box",
    padding: 0,
    cursor: "pointer",
    border: "1.5px solid rgba(255,255,255,0.5)",
    boxShadow: selected ? `0 0 0 2px ${accentBorder}` : "none",
    ...extra,
  }
}

function SolidMaterialIcon({
  size = 24,
  color,
  materialType,
}: {
  size?: number
  color: string
  materialType: "wood" | "metal"
}) {
  const clipId = React.useId().replace(/:/g, "")
  const sheenId = `${clipId}-sheen`
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="12" cy="12" r="8" />
        </clipPath>
        {materialType === "metal" && (
          <linearGradient id={sheenId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="rgba(255,255,255,0.42)" />
            <stop offset="32%" stopColor="rgba(255,255,255,0.06)" />
            <stop offset="52%" stopColor="rgba(0,0,0,0.22)" />
            <stop offset="76%" stopColor="rgba(255,255,255,0.3)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0.18)" />
          </linearGradient>
        )}
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <circle cx="12" cy="12" r="8" fill={color} />
        {materialType === "wood" ? (
          <>
            <path
              d="M2 7.2 Q8 5.4, 14 7.8 T22 6.8"
              fill="none"
              stroke="rgba(45,25,8,0.34)"
              strokeWidth="1.2"
            />
            <path
              d="M2 10.6 Q9 8.6, 15 11.2 T22 10.2"
              fill="none"
              stroke="rgba(45,25,8,0.42)"
              strokeWidth="1.1"
            />
            <path
              d="M2 14.0 Q8 12.2, 13 14.4 T22 13.6"
              fill="none"
              stroke="rgba(45,25,8,0.38)"
              strokeWidth="1.2"
            />
            <path
              d="M2 17.4 Q9 15.8, 15 18.0 T22 17.0"
              fill="none"
              stroke="rgba(45,25,8,0.32)"
              strokeWidth="1.1"
            />
            <path
              d="M2 9.0 Q8.5 7.4, 14.5 9.6 T22 8.6"
              fill="none"
              stroke="rgba(255,235,200,0.16)"
              strokeWidth="0.7"
            />
            <path
              d="M2 15.6 Q8.5 14.0, 14.5 16.2 T22 15.2"
              fill="none"
              stroke="rgba(255,235,200,0.14)"
              strokeWidth="0.7"
            />
          </>
        ) : (
          <>
            <circle cx="12" cy="12" r="8" fill={`url(#${sheenId})`} />
            <g stroke="rgba(255,255,255,0.2)" strokeWidth="0.65">
              <line x1="3" y1="7" x2="21" y2="7" />
              <line x1="3" y1="10.2" x2="21" y2="10.2" />
              <line x1="3" y1="13.4" x2="21" y2="13.4" />
              <line x1="3" y1="16.6" x2="21" y2="16.6" />
            </g>
            <g stroke="rgba(0,0,0,0.18)" strokeWidth="0.55">
              <line x1="3" y1="8.6" x2="21" y2="8.6" />
              <line x1="3" y1="11.8" x2="21" y2="11.8" />
              <line x1="3" y1="15.0" x2="21" y2="15.0" />
            </g>
          </>
        )}
      </g>
    </svg>
  )
}

export function AppearanceModeIcon({
  kind,
  active,
  accentBorder,
  color,
  materialType,
  isAssembly,
  isHole,
  onClick,
  compact = false,
}: {
  kind: "solid" | "hole"
  active: boolean
  accentBorder: string
  color: string
  materialType?: MaterialType
  isAssembly?: boolean
  isHole: boolean
  onClick?: React.MouseEventHandler<HTMLSpanElement>
  compact?: boolean
}) {
  const showChecker =
    kind === "solid" &&
    Boolean(isAssembly) &&
    isGroupColorTransparent(color) &&
    !isHole
  const normalizedMaterial = normalizeMaterialType(materialType)
  const effectiveSolidColor = isGroupColorTransparent(color)
    ? "#E2E8F0"
    : color || "#E2E8F0"
  const showMaterialTexture =
    kind === "solid" &&
    !showChecker &&
    (normalizedMaterial === "wood" || normalizedMaterial === "metal")
  const outerSize = compact ? 24 : 26
  const iconSize = compact ? 22 : 24
  return (
    <span
      onClick={onClick}
      style={{
        width: outerSize,
        height: outerSize,
        borderRadius: "50%",
        border: compact
          ? "none"
          : active
            ? kind === "hole"
              ? "2px solid #FCA5A5"
              : `2px solid ${accentBorder}`
            : "2px solid transparent",
        boxSizing: "border-box",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        lineHeight: 0,
        flexShrink: 0,
        color: kind === "hole" ? "#F87171" : effectiveSolidColor,
      }}
    >
      {showChecker ? (
        <SolidCheckerIcon size={iconSize} />
      ) : showMaterialTexture ? (
        <SolidMaterialIcon
          size={iconSize}
          color={effectiveSolidColor}
          materialType={normalizedMaterial}
        />
      ) : (
        <Icon
          name={kind === "solid" ? "solidIcon" : "holeIcon"}
          size={iconSize}
        />
      )}
    </span>
  )
}

export function AppearanceTransparentSwatch({
  active,
  accentBorder,
  onClick,
}: {
  active: boolean
  accentBorder: string
  onClick: () => void
}) {
  const t = useT()
  return (
    <button
      type="button"
      title={t("appearance.transparent")}
      aria-label={t("appearance.transparentAria")}
      onClick={onClick}
      style={{
        ...appearancePaletteSwatchButtonStyle(active, accentBorder, {
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          overflow: "visible",
          background: "transparent",
          margin: 0,
        }),
      }}
    >
      <SolidCheckerIcon
        size={20}
        radius={12}
        tilePxAtSize={APPEARANCE_POPOVER_CHECKER_TILE_PX}
      />
    </button>
  )
}

export function AppearanceAddHoleRow({
  rSm,
  accentBorder,
  appearanceColor,
  appearanceMaterialType,
  isAssembly,
  isHole,
  onSelectKind,
  onSolidIconClick,
  showLabels = true,
  compact = false,
}: {
  rSm: number
  accentBorder: string
  appearanceColor: string
  appearanceMaterialType?: MaterialType
  isAssembly?: boolean
  isHole: boolean
  onSelectKind: (kind: "solid" | "hole") => void
  onSolidIconClick?: () => void
  showLabels?: boolean
  compact?: boolean
}) {
  const t = useT()
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "center",
        alignItems: compact ? "center" : "flex-start",
        gap: compact ? 4 : 8,
      }}
    >
      {(
        [
          { kind: "solid" as const, label: t("appearance.add") },
          { kind: "hole" as const, label: t("appearance.hole") },
        ] as const
      ).map((option) => {
        const active =
          option.kind === "solid" ? !isHole : isHole
        return (
          <button
            key={option.kind}
            type="button"
            title={
              option.kind === "solid" ? t("appearance.setAsSolid") : t("appearance.setAsHole")
            }
            aria-label={option.label}
            onClick={() => onSelectKind(option.kind)}
            style={{
              width: compact ? 24 : showLabels ? 48 : 34,
              height: compact ? 24 : undefined,
              minHeight: compact ? 24 : showLabels ? 44 : 30,
              marginBlock: compact ? -4 : 0,
              padding: compact ? 0 : showLabels ? "1px 4px" : "2px 4px",
              boxSizing: "border-box",
              border: compact
                ? active
                  ? option.kind === "hole"
                    ? "2px solid #FCA5A5"
                    : `2px solid ${accentBorder}`
                  : "2px solid transparent"
                : "none",
              borderRadius: compact ? "50%" : rSm,
              background:
                compact && active
                  ? option.kind === "hole"
                    ? "rgba(248,113,113,0.22)"
                    : "rgba(255,255,255,0.16)"
                  : "transparent",
              color: "#CBD5E1",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              lineHeight: 0,
              gap: 5,
              cursor: "pointer",
            }}
          >
            <AppearanceModeIcon
              kind={option.kind}
              active={active}
              accentBorder={accentBorder}
              color={appearanceColor}
              materialType={appearanceMaterialType}
              isAssembly={isAssembly}
              isHole={isHole}
              compact={compact}
              onClick={
                option.kind === "solid" && onSolidIconClick && !isHole
                  ? (event) => {
                      event.stopPropagation()
                      onSolidIconClick()
                    }
                  : undefined
              }
            />
            {showLabels && !compact && (
              <span
                style={{
                  color: active ? "#FFFFFF" : "#CBD5E1",
                  fontSize: 11,
                  fontWeight: 700,
                  lineHeight: 1,
                }}
              >
                {option.label}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}

export function AppearanceColorPopoverPanel({
  accent,
  accentBorder,
  appearanceColor,
  appearanceOpacity,
  appearanceMaterialType,
  isHole,
  isAssembly,
  applyAppearanceLive,
  startColorEdit,
  appearanceColorPickingRef,
  appearanceLiveRef,
  colorEditSessionRef,
}: {
  accent: string
  accentBorder: string
  appearanceColor: string
  appearanceOpacity: number
  appearanceMaterialType?: MaterialType
  isHole: boolean
  isAssembly?: boolean
  applyAppearanceLive: (
    partial: Partial<Pick<SceneObject, "color" | "opacity" | "materialType" | "isHole">>
  ) => void
  startColorEdit: () => void
  appearanceColorPickingRef: React.MutableRefObject<boolean>
  appearanceLiveRef: React.MutableRefObject<{
    color: string
    opacity: number
  } | null>
  colorEditSessionRef: React.MutableRefObject<string | null>
}) {
  const t = useT()
  const customColorSelected =
    !isHole &&
    !isGroupColorTransparent(appearanceColor) &&
    !PALETTE.some(
      (hex) => hex.toUpperCase() === appearanceColor.toUpperCase()
    )

  return (
    <>
      <div style={appearanceSwatchRowStyle}>
        {PALETTE.map((hex) => {
          const selected = appearanceColor === hex && !isHole
          return (
            <AppearanceSwatchSlot key={hex}>
              <button
                type="button"
                title={t("appearance.setColor", { hex })}
                aria-label={t("appearance.setColor", { hex })}
                onClick={() =>
                  applyAppearanceLive({ color: hex, isHole: false })
                }
                style={appearancePaletteSwatchButtonStyle(
                  selected,
                  accentBorder,
                  { backgroundColor: hex }
                )}
              />
            </AppearanceSwatchSlot>
          )
        })}
        {isAssembly && (
          <AppearanceSwatchSlot>
            <AppearanceTransparentSwatch
              active={
                isGroupColorTransparent(appearanceColor) && !isHole
              }
              accentBorder={accentBorder}
              onClick={() =>
                applyAppearanceLive({
                  color: GROUP_COLOR_TRANSPARENT,
                  isHole: false,
                })
              }
            />
          </AppearanceSwatchSlot>
        )}
        <AppearanceSwatchSlot>
          <label
            title={t("appearance.customColor")}
            style={appearancePaletteSwatchButtonStyle(
              customColorSelected,
              accentBorder,
              {
                position: "relative",
                display: "inline-block",
                background:
                  "conic-gradient(#EF4444, #F59E0B, #10B981, #38BDF8, #A78BFA, #EF4444)",
                overflow: "hidden",
              }
            )}
          >
          <input
            type="color"
            value={
              isGroupColorTransparent(appearanceColor)
                ? "#E2E8F0"
                : appearanceColor
            }
            aria-label={t("appearance.customColorAria")}
            onPointerDown={() => {
              appearanceColorPickingRef.current = true
              startColorEdit()
            }}
            onFocus={startColorEdit}
            onBlur={() => {
              if (
                !appearanceColorPickingRef.current &&
                !appearanceLiveRef.current
              ) {
                colorEditSessionRef.current = null
              }
            }}
            onChange={(event) => {
              applyAppearanceLive({
                color: event.target.value,
                isHole: false,
              })
              appearanceColorPickingRef.current = false
            }}
            style={{
              position: "absolute",
              inset: -6,
              width: 32,
              height: 32,
              opacity: 0,
              cursor: "pointer",
            }}
          />
          </label>
        </AppearanceSwatchSlot>
      </div>
      {!isHole && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span
            style={{
              fontSize: 11.5,
              color: "#CBD5E1",
            }}
          >
            {t("appearance.material")}
          </span>
          <div
            style={{
              display: "flex",
              gap: 5,
            }}
          >
            {(["plastic", "wood", "metal"] as const).map((mat) => {
              const active = isAssembly
                ? appearanceMaterialType === mat
                : normalizeMaterialType(appearanceMaterialType) === mat
              return (
                <button
                  key={mat}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (isAssembly) {
                      applyAppearanceLive({
                        materialType: active ? undefined : mat,
                      })
                      return
                    }
                    const defaultColorForMaterial = (m: MaterialType) =>
                      m === "wood"
                        ? PALETTE[PALETTE.length - 2]
                        : m === "metal"
                          ? PALETTE[PALETTE.length - 1]
                          : PALETTE[0]
                    const currentMat = normalizeMaterialType(appearanceMaterialType)
                    const currentHex = appearanceColor.toUpperCase()
                    const isUnmodifiedColor =
                      (isGroupColorTransparent(appearanceColor) &&
                        mat !== "plastic") ||
                      currentHex === PALETTE[0].toUpperCase() ||
                      currentHex ===
                        defaultColorForMaterial(currentMat).toUpperCase()
                    applyAppearanceLive(
                      isUnmodifiedColor
                        ? {
                            materialType: mat,
                            color: defaultColorForMaterial(mat),
                          }
                        : { materialType: mat }
                    )
                  }}
                  style={{
                    ...neutralChipBtn(active),
                    height: 28,
                    flex: 1,
                    fontSize: 12,
                    fontWeight: 700,
                    outline: "none",
                  }}
                >
                  {t(`appearance.material.${mat}` as const)}
                </button>
              )
            })}
          </div>
        </div>
      )}
      {!isHole && (
        <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <span
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 11.5,
              color: "#CBD5E1",
            }}
          >
            <span>{t("appearance.opacity")}</span>
            <strong style={{ color: accentBorder }}>
              {Math.round(appearanceOpacity * 100)}%
            </strong>
          </span>
          <input
            type="range"
            min={15}
            max={100}
            step={5}
            value={Math.round(appearanceOpacity * 100)}
            onInput={(event: React.FormEvent<HTMLInputElement>) =>
              applyAppearanceLive({
                opacity: Number(event.currentTarget.value) / 100,
              })
            }
            style={{
              width: "100%",
              accentColor: accent,
              cursor: "pointer",
              margin: 0,
              ...rangePctStyle(Math.round(appearanceOpacity * 100), 15, 100),
            }}
          />
        </label>
      )}
    </>
  )
}

export function useAppearanceLiveEdit(
  target: SceneObject,
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void,
  beginHistorySession: () => void,
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>,
  colorEditSessionRef: React.MutableRefObject<string | null>,
  active: boolean
) {
  const [appearanceDraft, setAppearanceDraft] = React.useState<{
    color: string
    opacity: number
  } | null>(null)
  const appearanceLiveRef = React.useRef<{
    color: string
    opacity: number
  } | null>(null)
  const appearanceColorPickingRef = React.useRef(false)

  const flushAppearanceCommit = React.useCallback(() => {
    const live = appearanceLiveRef.current
    appearanceLiveRef.current = null
    if (!live || colorEditSessionRef.current !== target.id) {
      if (colorEditSessionRef.current === target.id) {
        colorEditSessionRef.current = null
      }
      return
    }
    colorEditSessionRef.current = null
    if (
      live.color === target.color &&
      Math.abs(live.opacity - (target.opacity ?? 1)) < 1e-6
    ) {
      return
    }
    patchObject(
      target.id,
      (o) => ({
        ...o,
        color: live.color,
        opacity: live.opacity,
      }),
      false
    )
  }, [
    colorEditSessionRef,
    patchObject,
    target.color,
    target.id,
    target.opacity,
  ])

  const startColorEdit = React.useCallback(() => {
    if (colorEditSessionRef.current === target.id) return
    colorEditSessionRef.current = target.id
    beginHistorySession()
  }, [beginHistorySession, colorEditSessionRef, target.id])

  const applyAppearanceLive = React.useCallback(
    (partial: Partial<Pick<SceneObject, "color" | "opacity" | "materialType" | "isHole">>) => {
      if (colorEditSessionRef.current !== target.id) {
        colorEditSessionRef.current = target.id
        beginHistorySession()
      }
      const base =
        appearanceLiveRef.current ??
        appearanceDraft ?? {
          color: target.color,
          opacity: target.opacity ?? 1,
        }
      const nextColor = partial.color ?? base.color
      const nextOpacity = partial.opacity ?? base.opacity
      const displayModeChange =
        target.isAssembly &&
        partial.color !== undefined &&
        isGroupColorTransparent(base.color) !==
          isGroupColorTransparent(nextColor)
      const nextLive = { color: nextColor, opacity: nextOpacity }
      appearanceLiveRef.current = nextLive
      setAppearanceDraft(nextLive)
      sceneRef.current?.previewObjectAppearance?.(target.id, {
        ...partial,
        color: nextColor,
        opacity: nextOpacity,
      })
      const hasMaterialChange = "materialType" in partial
      if (displayModeChange || partial.opacity !== undefined || hasMaterialChange) {
        patchObject(
          target.id,
          (object) => ({
            ...object,
            color: nextColor,
            opacity: nextOpacity,
            ...(hasMaterialChange
              ? { materialType: partial.materialType }
              : {}),
            ...(partial.isHole !== undefined
              ? { isHole: partial.isHole }
              : {}),
          }),
          false
        )
      }
    },
    [
      appearanceDraft,
      beginHistorySession,
      colorEditSessionRef,
      patchObject,
      sceneRef,
      target.color,
      target.id,
      target.isAssembly,
      target.opacity,
    ]
  )

  const appearanceColor = appearanceDraft?.color ?? target.color
  const appearanceOpacity =
    appearanceDraft?.opacity ?? target.opacity ?? 1

  React.useEffect(() => {
    if (!active) {
      flushAppearanceCommit()
      setAppearanceDraft(null)
      return
    }
    const initial = {
      color: target.color,
      opacity: target.opacity ?? 1,
    }
    appearanceLiveRef.current = initial
    setAppearanceDraft(initial)
    return () => {
      flushAppearanceCommit()
    }
  }, [active, target.id, flushAppearanceCommit])

  return {
    appearanceColor,
    appearanceOpacity,
    applyAppearanceLive,
    flushAppearanceCommit,
    appearanceLiveRef,
    appearanceColorPickingRef,
    startColorEdit,
  }
}

export function ObjectsListAppearancePopover({
  object,
  glass,
  rSm,
  accent,
  accentBorder,
  patchObject,
  beginHistorySession,
  sceneRef,
  onClose,
}: {
  object: SceneObject
  glass: React.CSSProperties
  rSm: number
  accent: string
  accentBorder: string
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
  beginHistorySession: () => void
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  onClose?: () => void
}) {
  const colorEditSessionRef = React.useRef<string | null>(null)
  const {
    appearanceColor,
    appearanceOpacity,
    applyAppearanceLive,
    appearanceLiveRef,
    appearanceColorPickingRef,
    startColorEdit,
  } = useAppearanceLiveEdit(
    object,
    patchObject,
    beginHistorySession,
    sceneRef,
    colorEditSessionRef,
    true
  )

  const anchorRef = React.useRef<HTMLSpanElement | null>(null)
  const popoverRef = React.useRef<HTMLDivElement | null>(null)
  const [popoverPos, setPopoverPos] = React.useState<{
    left: number
    top: number
  } | null>(null)

  const updatePosition = React.useCallback(() => {
    const anchor = anchorRef.current
    const popover = popoverRef.current
    if (!anchor || !popover) return

    const anchorRect = anchor.getBoundingClientRect()
    const popoverRect = popover.getBoundingClientRect()
    const margin = window.innerHeight <= 520 ? 8 : 14
    const rowHeight = 34

    let top = anchorRect.top
    if (top + popoverRect.height > window.innerHeight - margin) {
      const aboveTop = anchorRect.top - rowHeight - popoverRect.height - 4
      top =
        aboveTop >= margin
          ? aboveTop
          : Math.max(margin, window.innerHeight - margin - popoverRect.height)
    }

    const maxLeft = Math.max(margin, window.innerWidth - margin - popoverRect.width)
    const left = Math.min(Math.max(margin, anchorRect.left), maxLeft)

    setPopoverPos((prev) =>
      prev && prev.left === left && prev.top === top ? prev : { left, top }
    )
  }, [])

  React.useLayoutEffect(() => {
    updatePosition()
    window.addEventListener("scroll", updatePosition, true)
    window.addEventListener("resize", updatePosition)
    return () => {
      window.removeEventListener("scroll", updatePosition, true)
      window.removeEventListener("resize", updatePosition)
    }
  }, [updatePosition, object.id, object.isHole])

  React.useEffect(() => {
    if (!onClose) return
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (popoverRef.current?.contains(target)) return
      if (anchorRef.current?.parentElement?.contains(target)) return
      if (appearanceColorPickingRef.current) {
        appearanceColorPickingRef.current = false
        colorEditSessionRef.current = null
        return
      }
      onClose()
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        onClose()
      }
    }
    document.addEventListener("pointerdown", handlePointerDown, true)
    window.addEventListener("keydown", handleKeyDown, true)
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true)
      window.removeEventListener("keydown", handleKeyDown, true)
    }
  }, [onClose, appearanceColorPickingRef])

  return (
    <>
      <span
        ref={anchorRef}
        aria-hidden="true"
        style={{
          position: "absolute",
          left: 0,
          top: 34,
          width: 0,
          height: 0,
          pointerEvents: "none",
        }}
      />
      {createPortal(
        <div
          ref={popoverRef}
          onClick={(event) => event.stopPropagation()}
          onDoubleClick={(event) => event.stopPropagation()}
          style={{
            ...appearanceObjectsListColorPopoverStyle(glass, rSm),
            left: popoverPos?.left ?? -9999,
            top: popoverPos?.top ?? -9999,
            visibility: popoverPos ? "visible" : "hidden",
          }}
        >
          <AppearanceAddHoleRow
            rSm={rSm}
            accentBorder={accentBorder}
            appearanceColor={appearanceColor}
            appearanceMaterialType={object.materialType}
            isAssembly={object.isAssembly}
            isHole={object.isHole}
            onSelectKind={(kind) => {
              if (kind === "solid") {
                patchObject(object.id, (o) => ({ ...o, isHole: false }))
              } else {
                patchObject(object.id, (o) => ({ ...o, isHole: true }))
              }
            }}
          />
          <AppearanceColorPopoverPanel
            accent={accent}
            accentBorder={accentBorder}
            appearanceColor={appearanceColor}
            appearanceOpacity={appearanceOpacity}
            appearanceMaterialType={object.materialType}
            isHole={object.isHole}
            isAssembly={object.isAssembly}
            applyAppearanceLive={applyAppearanceLive}
            startColorEdit={startColorEdit}
            appearanceColorPickingRef={appearanceColorPickingRef}
            appearanceLiveRef={appearanceLiveRef}
            colorEditSessionRef={colorEditSessionRef}
          />
        </div>,
        document.body
      )}
    </>
  )
}