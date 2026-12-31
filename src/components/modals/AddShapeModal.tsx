import * as React from "react"
import { PrimitiveKind } from "../../types/editor"
import { createPrimitiveGeometry } from "../../three/geometryOps"
import { iconBtn, MODAL_WIDTH_LG, MODAL_WIDTH_MD, modalBackdrop } from "../../styles/uiStyles"
import { useT } from "../../i18n/LanguageContext"
import { Icon, ObjectMiniature } from "../Icon"
import { safeGetItem, safeGetItemWithLegacy, safeSetItem } from "../../utils/safeStorage"
import { useIsPhoneLandscape } from "../../hooks/useViewportLayout"

function PrimitivePreview({
  kind,
  color,
  isHole,
}: {
  kind: PrimitiveKind
  color: string
  isHole: boolean
}) {
  const geometry = React.useMemo(() => createPrimitiveGeometry(kind), [kind])
  React.useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <ObjectMiniature
      isHole={isHole}
      color={color}
      geometry={geometry}
      size={30}
      showHoleBadge={false}
    />
  )
}

export function AddShapeModal({
  glass,
  radius,
  rSm,
  accentBorder,
  addMenuOpen,
  setAddMenuOpen,
  handleAddPrimitive,
  onPrimitiveDragStart,
  onPrimitiveDragMove,
  onPrimitiveDragEnd,
  onPrimitiveDragCancel,
  onTriggerFileInput,
  onTriggerSvgInput,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accentBorder: string
  addMenuOpen: boolean
  setAddMenuOpen: React.Dispatch<React.SetStateAction<boolean>>
  handleAddPrimitive: (
    kind: PrimitiveKind,
    label: string,
    position?: { x: number; y: number; z: number },
    isHole?: boolean
  ) => void
  onPrimitiveDragStart: (
    kind: PrimitiveKind,
    x: number,
    y: number,
    isHole: boolean
  ) => void
  onPrimitiveDragMove: (x: number, y: number) => void
  onPrimitiveDragEnd: (
    kind: PrimitiveKind,
    x: number,
    y: number,
    isHole: boolean
  ) => void
  onPrimitiveDragCancel: () => void
  onTriggerFileInput: () => void
  onTriggerSvgInput: () => void
}) {
  const t = useT()
  const isPhoneLandscape = useIsPhoneLandscape()
  const [isHole, setIsHole] = React.useState(
    () => safeGetItemWithLegacy("addhole-add-shape-is-hole", "adivi-add-shape-is-hole") === "1"
  )
  const updateIsHole = React.useCallback((next: boolean) => {
    setIsHole(next)
    safeSetItem("addhole-add-shape-is-hole", next ? "1" : "0")
  }, [])
  const isHoleRef = React.useRef(isHole)
  isHoleRef.current = isHole
  const [draggingPrimitive, setDraggingPrimitive] = React.useState(false)
  const dragCandidateRef = React.useRef<{
    kind: PrimitiveKind
    pointerId: number
    startX: number
    startY: number
    active: boolean
  } | null>(null)
  const draggedPrimitiveRef = React.useRef(false)
  const primitiveDragCallbacksRef = React.useRef({
    onPrimitiveDragStart,
    onPrimitiveDragMove,
    onPrimitiveDragEnd,
    onPrimitiveDragCancel,
  })
  primitiveDragCallbacksRef.current = {
    onPrimitiveDragStart,
    onPrimitiveDragMove,
    onPrimitiveDragEnd,
    onPrimitiveDragCancel,
  }

  React.useEffect(() => {
    const onPointerMove = (event: PointerEvent) => {
      const candidate = dragCandidateRef.current
      if (!candidate || candidate.pointerId !== event.pointerId) return

      if (!candidate.active) {
        const distance = Math.hypot(
          event.clientX - candidate.startX,
          event.clientY - candidate.startY
        )
        if (distance < 6) return
        candidate.active = true
        draggedPrimitiveRef.current = true
        setDraggingPrimitive(true)
        primitiveDragCallbacksRef.current.onPrimitiveDragStart(
          candidate.kind,
          event.clientX,
          event.clientY,
          isHoleRef.current
        )
      }

      event.preventDefault()
      primitiveDragCallbacksRef.current.onPrimitiveDragMove(
        event.clientX,
        event.clientY
      )
    }

    const finishPointer = (event: PointerEvent, cancelled = false) => {
      const candidate = dragCandidateRef.current
      if (!candidate || candidate.pointerId !== event.pointerId) return
      dragCandidateRef.current = null
      if (!candidate.active) return

      if (cancelled) {
        primitiveDragCallbacksRef.current.onPrimitiveDragCancel()
      } else {
        primitiveDragCallbacksRef.current.onPrimitiveDragEnd(
          candidate.kind,
          event.clientX,
          event.clientY,
          isHoleRef.current
        )
      }
      setDraggingPrimitive(false)
      window.setTimeout(() => {
        draggedPrimitiveRef.current = false
      }, 0)
    }

    const onPointerUp = (event: PointerEvent) => finishPointer(event)
    const onPointerCancel = (event: PointerEvent) =>
      finishPointer(event, true)
    window.addEventListener("pointermove", onPointerMove, { passive: false })
    window.addEventListener("pointerup", onPointerUp)
    window.addEventListener("pointercancel", onPointerCancel)
    return () => {
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
      window.removeEventListener("pointercancel", onPointerCancel)
    }
  }, [])

  if (!addMenuOpen && !draggingPrimitive) return null

  return (
    <div
      className="addhole-modal-backdrop"
      onClick={() => setAddMenuOpen(false)}
      style={{
        ...modalBackdrop,
        backgroundColor: draggingPrimitive
          ? "rgba(0, 0, 0, 0.18)"
          : modalBackdrop.backgroundColor,
      }}
    >
      <div
        className="addhole-modal-card addhole-modal-card--scroll"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth: isPhoneLandscape ? MODAL_WIDTH_LG : MODAL_WIDTH_MD,
          opacity: draggingPrimitive ? 0 : 1,
          borderRadius: radius,
          padding: isPhoneLandscape ? "10px 12px" : 14,
          display: "flex",
          flexDirection: "column",
          gap: isPhoneLandscape ? 6 : 8,
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: isPhoneLandscape ? "baseline" : "flex-start",
              flexDirection: isPhoneLandscape ? "row" : "column",
              gap: isPhoneLandscape ? 10 : 2,
              minWidth: 0,
            }}
          >
            <strong style={{ fontSize: isPhoneLandscape ? 14.5 : 15.5, whiteSpace: "nowrap" }}>
              {t("modal.add.title")}
            </strong>
            {isPhoneLandscape && (
              <span
                style={{
                  fontSize: 11,
                  color: "#94A3B8",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {t("modal.add.hint")}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-label={t("modal.add.closeAria")}
            onClick={() => setAddMenuOpen(false)}
            style={iconBtn("#94A3B8")}
          >
            <Icon name="x" size={16} />
          </button>
        </div>
        {!isPhoneLandscape && (
          <div style={{ fontSize: 11.5, color: "#94A3B8" }}>
            {t("modal.add.hint")}
          </div>
        )}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: isPhoneLandscape ? 6 : 8,
            flexShrink: 0,
          }}
        >
          {(
            [
              { kind: "solid" as const, label: t("appearance.add"), title: t("appearance.setAsSolid") },
              { kind: "hole" as const, label: t("appearance.hole"), title: t("appearance.setAsHole") },
            ] as const
          ).map((option) => {
            const active = option.kind === "solid" ? !isHole : isHole
            const isHoleOption = option.kind === "hole"
            return (
              <button
                key={option.kind}
                type="button"
                data-testid={isHoleOption ? "add-shape-mode-hole" : "add-shape-mode-solid"}
                title={option.title}
                aria-label={option.label}
                aria-pressed={active}
                onClick={() => updateIsHole(isHoleOption)}
                style={{
                  height: isPhoneLandscape ? 30 : 38,
                  padding: "0 12px",
                  borderRadius: rSm,
                  border: active
                    ? isHoleOption
                      ? "1px solid #FCA5A5"
                      : `1px solid ${accentBorder}`
                    : "1px solid rgba(255,255,255,0.12)",
                  background: active
                    ? isHoleOption
                      ? "rgba(248,113,113,0.18)"
                      : "rgba(13,148,136,0.18)"
                    : "rgba(255,255,255,0.04)",
                  color: active ? "#FFFFFF" : "#CBD5E1",
                  fontFamily: "inherit",
                  fontSize: isPhoneLandscape ? 12 : 12.5,
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  cursor: "pointer",
                }}
              >
                {!isHoleOption && <span>{option.label}</span>}
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    lineHeight: 0,
                    color: isHoleOption ? "#F87171" : "#E2E8F0",
                  }}
                >
                  <Icon name={isHoleOption ? "holeIcon" : "solidIcon"} size={isPhoneLandscape ? 18 : 22} />
                </span>
                {isHoleOption && <span>{option.label}</span>}
              </button>
            )
          })}
        </div>
        <div
          style={{
            height: 1,
            background: "rgba(255,255,255,0.08)",
            margin: isPhoneLandscape ? "1px 0" : "2px 0",
            flexShrink: 0,
          }}
        />
        <div
          style={{
            display: "grid",
            gridTemplateColumns: isPhoneLandscape ? "repeat(6, 1fr)" : "repeat(4, 1fr)",
            gap: isPhoneLandscape ? 6 : 8,
          }}
        >
          {[
            { k: "box" as const, l: t("prim.box") },
            { k: "cylinder" as const, l: t("prim.cylinder") },
            { k: "sphere" as const, l: t("prim.sphere") },
            { k: "hemisphere" as const, l: t("prim.hemisphere") },
            { k: "cone" as const, l: t("prim.cone") },
            { k: "pyramid" as const, l: t("prim.pyramid") },
            { k: "prism" as const, l: t("prim.prism") },
            { k: "torus" as const, l: t("prim.torus") },
            { k: "wedge" as const, l: t("prim.wedge") },
            { k: "arch" as const, l: t("prim.arch") },
            { k: "pipe" as const, l: t("prim.pipe") },
            { k: "text" as const, l: t("prim.text") },
          ].map((p) => (
            <button
              key={p.k}
              type="button"
              data-testid={`add-shape-prim-${p.k}`}
              onClick={() => {
                if (draggedPrimitiveRef.current) return
                handleAddPrimitive(p.k, p.l, undefined, isHole)
              }}
              onPointerDown={(event) => {
                if (event.button !== 0) return
                dragCandidateRef.current = {
                  kind: p.k,
                  pointerId: event.pointerId,
                  startX: event.clientX,
                  startY: event.clientY,
                  active: false,
                }
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.11)"
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.05)"
              }}
              style={{
                height: isPhoneLandscape ? 46 : 58,
                borderRadius: rSm,
                border: "1px solid rgba(255,255,255,0.14)",
                backgroundColor: "rgba(255,255,255,0.05)",
                color: "#F8FAFC",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: isPhoneLandscape ? 2 : 4,
                fontSize: isPhoneLandscape ? 10.5 : 11.5,
                fontWeight: 600,
                cursor: "grab",
                touchAction: "none",
                transition: "background-color 0.15s ease",
              }}
            >
              <PrimitivePreview kind={p.k} color="#E2E8F0" isHole={isHole} />
              <span>{p.l}</span>
            </button>
          ))}
        </div>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: isPhoneLandscape ? 6 : 8,
            paddingTop: isPhoneLandscape ? 0 : 2,
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            onClick={() => {
              setAddMenuOpen(false)
              setDraggingPrimitive(false)
              onTriggerFileInput()
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.14)"
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.08)"
            }}
            style={{
              height: isPhoneLandscape ? 36 : 52,
              borderRadius: rSm,
              border: "1px solid rgba(255,255,255,0.18)",
              backgroundColor: "rgba(255,255,255,0.08)",
              color: "#F8FAFC",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              transition: "background-color 0.15s ease",
            }}
          >
            <Icon name="upload" size={16} />
            <span>{t("menu.openImport")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAddMenuOpen(false)
              onTriggerSvgInput()
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.14)"
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "rgba(255,255,255,0.08)"
            }}
            style={{
              height: isPhoneLandscape ? 36 : 52,
              borderRadius: rSm,
              border: "1px solid rgba(255,255,255,0.18)",
              backgroundColor: "rgba(255,255,255,0.08)",
              color: "#F8FAFC",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
              transition: "background-color 0.15s ease",
            }}
          >
            <Icon name="svgFile" size={16} />
            <span>{t("modal.add.import2d")}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
