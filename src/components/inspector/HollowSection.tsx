import * as React from "react"
import { ClippingPreviewState, SceneObject } from "../../types/editor"
import { applyHollowModifier, bakeHollowModifier } from "../../three/geometryOps"
import { bakeClipPlane } from "../../three/clipBake"
import { ACCENT_GRADIENT, inp, rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import { MeshOpRestore, disposeMeshOpRestore } from "./meshOpRestore"
import {
  ACCEPT_GREEN,
  RESET_ORANGE,
  limitToTwoDecimals,
  miniChip,
  sectionHead,
  sectionTitle,
} from "./shared"
import { useT } from "../../i18n/LanguageContext"

/** Show Open Top / Open Bottom planar cut controls in the Hollow inspector. */
export const SHOW_OPEN_FACES = true

export interface HollowSectionProps {
  selectedObj: SceneObject
  isSingleMeshSelected: boolean
  rSm: number
  glass: React.CSSProperties
  accent: string
  accentBorder: string
  canResetHollow: boolean
  hollowActive: boolean
  wallThickness: number
  wallInput: string
  setWallInput: React.Dispatch<React.SetStateAction<string>>
  openTop: boolean
  setOpenTop: React.Dispatch<React.SetStateAction<boolean>>
  openBottom: boolean
  setOpenBottom: React.Dispatch<React.SetStateAction<boolean>>
  openTopMm: number
  setOpenTopMm: React.Dispatch<React.SetStateAction<number>>
  openBottomMm: number
  setOpenBottomMm: React.Dispatch<React.SetStateAction<number>>
  hollowPreviewThickness: number
  hollowMessage: { text: string; error: boolean } | null
  hollowBusy: { progress: number; startedAt: number } | null
  setHollowMessage: React.Dispatch<
    React.SetStateAction<{ text: string; error: boolean } | null>
  >
  cancelHollowPreview: () => void
  revertPendingHollow: (id: string) => void
  beginHollowEdit: (id: string) => boolean
  queueHollowPreview: (
    id: string,
    thickness: number,
    cutTop: boolean,
    cutBottom: boolean,
    cutTopMm?: number,
    cutBottomMm?: number
  ) => void
  runHollowPreview: (
    id: string,
    thickness: number,
    cutTop: boolean,
    cutBottom: boolean,
    cutTopMm?: number,
    cutBottomMm?: number
  ) => void
  hollowEditSessionRef: React.MutableRefObject<string | null>
  hollowSuppressedRef: React.MutableRefObject<Set<string>>
  hollowAutoStartRef: React.MutableRefObject<string | null>
  hollowPendingRestoreRef: React.MutableRefObject<Map<string, MeshOpRestore>>
  clippingPreview: ClippingPreviewState
  setClippingPreview: React.Dispatch<React.SetStateAction<ClippingPreviewState>>
  onConfirmBakeModifiers?: (targets: SceneObject[]) => Promise<boolean>
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

function HollowBusyIndicator({
  progress,
  startedAt,
  accent,
  accentBorder,
  rSm,
  onCancel,
}: {
  progress: number
  startedAt: number
  accent: string
  accentBorder: string
  rSm: number
  onCancel: () => void
}) {
  const [elapsed, setElapsed] = React.useState(0)
  React.useEffect(() => {
    const timer = window.setInterval(
      () => setElapsed((performance.now() - startedAt) / 1000),
      200
    )
    return () => window.clearInterval(timer)
  }, [startedAt])
  const pct = Math.round(Math.min(0.95, Math.max(0.05, progress)) * 100)
  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 5,
        padding: "8px 10px",
        borderRadius: rSm,
        border: `1px solid ${accentBorder}`,
        background: "rgba(255,255,255,0.05)",
      }}
    >
      <style>{`
        @keyframes adivi-hollow-shimmer { 0% { transform: translateX(-100%) } 100% { transform: translateX(250%) } }
        @keyframes adivi-hollow-spin { to { transform: rotate(360deg) } }
      `}</style>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: 12,
          fontWeight: 700,
          color: "#F8FAFC",
        }}
      >
        <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: "50%",
              border: `2px solid ${accentBorder}`,
              borderTopColor: "transparent",
              animation: "adivi-hollow-spin 0.8s linear infinite",
            }}
          />
          Computing hollow…
        </span>
        <span style={{ fontVariantNumeric: "tabular-nums", color: "#CBD5E1" }}>
          {elapsed.toFixed(1)} s
        </span>
      </div>
      <div
        style={{
          position: "relative",
          height: 6,
          borderRadius: 999,
          background: "rgba(255,255,255,0.14)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${pct}%`,
            height: "100%",
            borderRadius: 999,
            background: accent,
            transition: "width 200ms ease-out",
          }}
        />
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: "40%",
            height: "100%",
            background:
              "linear-gradient(90deg, transparent, rgba(255,255,255,0.45), transparent)",
            animation: "adivi-hollow-shimmer 1.2s ease-in-out infinite",
          }}
        />
      </div>
      <div style={{ fontSize: 10.5, color: "#94A3B8" }}>
        Dense mesh. This may take a while.
        <br />
        Try simplifying the model first; it can make Hollow faster.
      </div>
      <button
        type="button"
        onClick={onCancel}
        style={{
          alignSelf: "flex-end",
          height: 26,
          padding: "0 12px",
          borderRadius: rSm,
          border: "1px solid rgba(255,255,255,0.22)",
          background: "rgba(255,255,255,0.08)",
          color: "#F8FAFC",
          fontSize: 12,
          fontWeight: 700,
          cursor: "pointer",
        }}
      >
        Cancel
      </button>
    </div>
  )
}

export function HollowSection({
  selectedObj,
  isSingleMeshSelected,
  rSm,
  glass,
  accent,
  accentBorder,
  canResetHollow,
  hollowActive,
  wallThickness,
  wallInput,
  setWallInput,
  openTop,
  setOpenTop,
  openBottom,
  setOpenBottom,
  openTopMm,
  setOpenTopMm,
  openBottomMm,
  setOpenBottomMm,
  hollowPreviewThickness,
  hollowMessage,
  hollowBusy,
  setHollowMessage,
  cancelHollowPreview,
  revertPendingHollow,
  beginHollowEdit,
  queueHollowPreview,
  runHollowPreview,
  hollowEditSessionRef,
  hollowSuppressedRef,
  hollowAutoStartRef,
  hollowPendingRestoreRef,
  clippingPreview,
  setClippingPreview,
  onConfirmBakeModifiers,
  patchObject,
}: HollowSectionProps) {
  const t = useT()
  const applyDisabled =
    !isSingleMeshSelected || selectedObj.isAssembly || !hollowActive
  const handleResetHollow = () => {
    if (!canResetHollow) return
    cancelHollowPreview()
    hollowEditSessionRef.current = null
    hollowSuppressedRef.current.add(selectedObj.id)
    hollowAutoStartRef.current = selectedObj.id
    setWallInput("0.00")
    setOpenTop(false)
    setOpenBottom(false)
    setOpenTopMm(1)
    setOpenBottomMm(1)
    setHollowMessage(null)
    const snap = hollowPendingRestoreRef.current.get(selectedObj.id)
    if (snap) {
      disposeMeshOpRestore(snap)
      hollowPendingRestoreRef.current.delete(selectedObj.id)
    }
    patchObject(
      selectedObj.id,
      (o) => applyHollowModifier(o, 0, false, false, 1, 1).object,
      true
    )
  }
  const handleApplyHollow = () => {
    if (applyDisabled) return
    cancelHollowPreview()
    hollowEditSessionRef.current = null
    const snap = hollowPendingRestoreRef.current.get(selectedObj.id)
    if (snap) {
      disposeMeshOpRestore(snap)
      hollowPendingRestoreRef.current.delete(selectedObj.id)
    }
    hollowSuppressedRef.current.delete(selectedObj.id)
    patchObject(
      selectedObj.id,
      (object) => bakeHollowModifier(object),
      true
    )
    hollowAutoStartRef.current = selectedObj.id
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={sectionHead}>
        <span style={sectionTitle}>{t("inspector.hollow.title")} (mm)</span>
        <button
          type="button"
          title={t("inspector.hollow.reset")}
          aria-label={t("inspector.hollow.reset")}
          disabled={!canResetHollow}
          onClick={handleResetHollow}
          style={{
            ...miniChip(false),
            color: canResetHollow ? RESET_ORANGE : "#64748B",
            opacity: canResetHollow ? 1 : 0.45,
            cursor: canResetHollow ? "pointer" : "default",
          }}
        >
          <Icon name="reset" size={10} />
        </button>
      </div>
      {!isSingleMeshSelected ? (
        <div style={{ fontSize: 11.5, color: "#94A3B8" }}>
          Select a single object to Hollow.
        </div>
      ) : (
        <>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <div
              className="adivi-stepper-input adivi-stepper-input--segmented"
              style={{ flex: 1, minWidth: 0, width: "auto" }}
            >
              <button
                type="button"
                className="adivi-stepper-btn"
                title={t("inspector.hollow.dec")}
                aria-label={t("inspector.hollow.dec")}
                onClick={() => {
                  const next =
                    wallThickness <= 0.05
                      ? 0
                      : Math.max(
                          0,
                          Math.round((wallThickness - 0.1) * 100) / 100
                        )
                  setWallInput(next.toFixed(2))
                  beginHollowEdit(selectedObj.id)
                  queueHollowPreview(
                    selectedObj.id,
                    next,
                    openTop,
                    openBottom
                  )
                }}
              >
                −
              </button>
              <input
                className="adivi-num-input"
                type="number"
                aria-label="Wall Thickness (mm)"
                min={0}
                max={20}
                step={0.1}
                value={wallInput}
                onFocus={() => {
                  hollowEditSessionRef.current = selectedObj.id
                }}
                onChange={(event) => {
                  const raw = limitToTwoDecimals(event.currentTarget.value)
                  setWallInput(raw)
                  const parsed = parseFloat(raw.replace(",", "."))
                  if (!Number.isFinite(parsed)) return
                  const thickness = Math.min(
                    20,
                    Math.max(0, Math.round(parsed * 100) / 100)
                  )
                  beginHollowEdit(selectedObj.id)
                  queueHollowPreview(
                    selectedObj.id,
                    thickness,
                    openTop,
                    openBottom
                  )
                }}
                onBlur={() => {
                  hollowEditSessionRef.current = null
                  setWallInput(wallThickness.toFixed(2))
                }}
                style={{
                  ...inp,
                  flex: 1,
                  minWidth: 0,
                  textAlign: "center",
                }}
              />
              <button
                type="button"
                className="adivi-stepper-btn"
                title={t("inspector.hollow.inc")}
                aria-label={t("inspector.hollow.inc")}
                onClick={() => {
                  const next = Math.min(
                    20,
                    wallThickness < 0.05
                      ? 0.1
                      : Math.round((wallThickness + 0.1) * 100) / 100
                  )
                  setWallInput(next.toFixed(2))
                  beginHollowEdit(selectedObj.id)
                  queueHollowPreview(
                    selectedObj.id,
                    next,
                    openTop,
                    openBottom
                  )
                }}
              >
                +
              </button>
            </div>
            <button
              type="button"
              title={t("inspector.hollow.apply")}
              aria-label={t("inspector.hollow.apply")}
              disabled={applyDisabled}
              onClick={handleApplyHollow}
              style={{
                ...glass,
                height: 32,
                width: 74,
                padding: 0,
                borderRadius: rSm,
                backgroundColor:
                  isSingleMeshSelected && !selectedObj.isAssembly && hollowActive
                    ? accent
                    : glass.backgroundColor,
                border: `1px solid ${
                  isSingleMeshSelected && !selectedObj.isAssembly && hollowActive
                    ? accentBorder
                    : "rgba(255,255,255,0.12)"
                }`,
                fontWeight: 700,
                fontSize: 12.5,
                color: "#FFFFFF",
                cursor:
                  isSingleMeshSelected && !selectedObj.isAssembly && hollowActive
                    ? "pointer"
                    : "not-allowed",
                opacity:
                  isSingleMeshSelected && !selectedObj.isAssembly && hollowActive
                    ? 1
                    : 0.45,
                flexShrink: 0,
              }}
            >
              Hollow
            </button>
          </div>
          <input
            type="range"
            aria-label="Wall Thickness (mm) slider"
            min={0}
            max={3}
            step={0.1}
            value={Math.min(3, wallThickness)}
            onPointerDown={() => {
              hollowEditSessionRef.current = selectedObj.id
            }}
            onPointerUp={(event) => {
              hollowEditSessionRef.current = null
              const thickness = Math.min(
                3,
                Math.max(0, Number(event.currentTarget.value))
              )
              setWallInput(thickness.toFixed(2))
              beginHollowEdit(selectedObj.id)
              queueHollowPreview(
                selectedObj.id,
                thickness,
                openTop,
                openBottom
              )
            }}
            onPointerCancel={() => {
              hollowEditSessionRef.current = null
            }}
            onKeyUp={(event) => {
              if (
                event.key === "ArrowLeft" ||
                event.key === "ArrowRight" ||
                event.key === "ArrowUp" ||
                event.key === "ArrowDown" ||
                event.key === "Home" ||
                event.key === "End"
              ) {
                const thickness = Math.min(
                  3,
                  Math.max(0, Number(event.currentTarget.value))
                )
                setWallInput(thickness.toFixed(2))
                beginHollowEdit(selectedObj.id)
                queueHollowPreview(
                  selectedObj.id,
                  thickness,
                  openTop,
                  openBottom
                )
              }
            }}
            onBlur={() => {
              hollowEditSessionRef.current = null
            }}
            onInput={(event: React.FormEvent<HTMLInputElement>) => {
              const thickness = Math.min(
                3,
                Math.max(0, Number(event.currentTarget.value))
              )
              setWallInput(thickness.toFixed(2))
            }}
            onChange={() => {}}
            style={{
              width: "100%",
              accentColor: accent,
              cursor: "pointer",
              margin: 0,
              ...rangePctStyle(Math.min(3, wallThickness), 0, 3),
            }}
          />
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 10.5,
              color: "#64748B",
            }}
          >
            <span>{t("inspector.hollow.off")}</span>
            <span>3.00 mm</span>
          </div>
          {hollowBusy && (
            <HollowBusyIndicator
              progress={hollowBusy.progress}
              startedAt={hollowBusy.startedAt}
              accent={accent}
              accentBorder={accentBorder}
              rSm={rSm}
              onCancel={() => {
                cancelHollowPreview()
                hollowEditSessionRef.current = null
                hollowSuppressedRef.current.add(selectedObj.id)
                setWallInput("0.00")
                setHollowMessage(null)
                revertPendingHollow(selectedObj.id)
              }}
            />
          )}
          {SHOW_OPEN_FACES && (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span style={sectionTitle}>{t("inspector.hollow.openTop")}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={openTop}
                  title={t("inspector.hollow.openTopTitle")}
                  onClick={() => {
                    const next = !openTop
                    setOpenTop(next)
                    cancelHollowPreview()
                    hollowEditSessionRef.current = null
                    if (hollowPreviewThickness < 0.05) return
                    beginHollowEdit(selectedObj.id)
                    runHollowPreview(
                      selectedObj.id,
                      hollowPreviewThickness,
                      next,
                      openBottom,
                      openTopMm,
                      openBottomMm
                    )
                  }}
                  style={{
                    height: 28,
                    minWidth: 52,
                    padding: "0 10px",
                    borderRadius: rSm,
                    border: `1px solid ${openTop ? accentBorder : "rgba(255,255,255,0.16)"}`,
                    backgroundColor: openTop ? accent : "rgba(255,255,255,0.06)",
                    backgroundImage: openTop ? ACCENT_GRADIENT : undefined,
                    color: openTop ? "#FFFFFF" : "#CBD5E1",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {openTop ? t("inspector.hollow.on") : t("inspector.hollow.off")}
                </button>
              </div>
              {openTop && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <StepperNumberInput
                    segmented
                    className="adivi-num-input"
                    type="number"
                    aria-label="Open Top cut depth (mm)"
                    min={0}
                    max={10}
                    step={0.1}
                    stepBy={0.1}
                    value={openTopMm.toFixed(1)}
                    onFocus={() => {
                      hollowEditSessionRef.current = selectedObj.id
                    }}
                    onChange={(event) => {
                      const parsed = parseFloat(event.currentTarget.value.replace(",", "."))
                      if (!Number.isFinite(parsed)) return
                      const nextDepth = Math.min(
                        10,
                        Math.max(0, Math.round(parsed * 10) / 10)
                      )
                      setOpenTopMm(nextDepth)
                      if (hollowPreviewThickness < 0.05) return
                      beginHollowEdit(selectedObj.id)
                      queueHollowPreview(
                        selectedObj.id,
                        hollowPreviewThickness,
                        openTop,
                        openBottom,
                        nextDepth,
                        openBottomMm
                      )
                    }}
                    onBlur={() => {
                      hollowEditSessionRef.current = null
                    }}
                    style={{
                      ...inp,
                      width: "100%",
                      textAlign: "center",
                    }}
                  />
                  <input
                    type="range"
                    aria-label="Open Top cut depth (mm) slider"
                    min={0}
                    max={10}
                    step={0.1}
                    value={Math.min(10, Math.max(0, openTopMm))}
                    onPointerDown={() => {
                      hollowEditSessionRef.current = selectedObj.id
                    }}
                    onPointerUp={(event) => {
                      hollowEditSessionRef.current = null
                      const nextDepth = Math.min(
                        10,
                        Math.max(0, Math.round(Number(event.currentTarget.value) * 10) / 10)
                      )
                      setOpenTopMm(nextDepth)
                      if (hollowPreviewThickness < 0.05) return
                      beginHollowEdit(selectedObj.id)
                      queueHollowPreview(
                        selectedObj.id,
                        hollowPreviewThickness,
                        openTop,
                        openBottom,
                        nextDepth,
                        openBottomMm
                      )
                    }}
                    onPointerCancel={() => {
                      hollowEditSessionRef.current = null
                    }}
                    onKeyUp={(event) => {
                      if (
                        event.key === "ArrowLeft" ||
                        event.key === "ArrowRight" ||
                        event.key === "ArrowUp" ||
                        event.key === "ArrowDown" ||
                        event.key === "Home" ||
                        event.key === "End"
                      ) {
                        const nextDepth = Math.min(
                          10,
                          Math.max(0, Math.round(Number(event.currentTarget.value) * 10) / 10)
                        )
                        setOpenTopMm(nextDepth)
                        if (hollowPreviewThickness < 0.05) return
                        beginHollowEdit(selectedObj.id)
                        queueHollowPreview(
                          selectedObj.id,
                          hollowPreviewThickness,
                          openTop,
                          openBottom,
                          nextDepth,
                          openBottomMm
                        )
                      }
                    }}
                    onBlur={() => {
                      hollowEditSessionRef.current = null
                    }}
                    onInput={(event: React.FormEvent<HTMLInputElement>) => {
                      const nextDepth = Math.min(
                        10,
                        Math.max(0, Math.round(Number(event.currentTarget.value) * 10) / 10)
                      )
                      setOpenTopMm(nextDepth)
                    }}
                    onChange={() => {}}
                    style={{
                      width: "100%",
                      accentColor: accent,
                      cursor: "pointer",
                      margin: 0,
                      ...rangePctStyle(Math.min(10, Math.max(0, openTopMm)), 0, 10),
                    }}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 10.5,
                      color: "#64748B",
                    }}
                  >
                    <span>0.0 mm</span>
                    <span>10.0 mm</span>
                  </div>
                </div>
              )}
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <span style={sectionTitle}>{t("inspector.hollow.openBottom")}</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={openBottom}
                  title={t("inspector.hollow.openBottomTitle")}
                  onClick={() => {
                    const next = !openBottom
                    setOpenBottom(next)
                    cancelHollowPreview()
                    hollowEditSessionRef.current = null
                    if (hollowPreviewThickness < 0.05) return
                    beginHollowEdit(selectedObj.id)
                    runHollowPreview(
                      selectedObj.id,
                      hollowPreviewThickness,
                      openTop,
                      next,
                      openTopMm,
                      openBottomMm
                    )
                  }}
                  style={{
                    height: 28,
                    minWidth: 52,
                    padding: "0 10px",
                    borderRadius: rSm,
                    border: `1px solid ${openBottom ? accentBorder : "rgba(255,255,255,0.16)"}`,
                    backgroundColor: openBottom ? accent : "rgba(255,255,255,0.06)",
                    backgroundImage: openBottom ? ACCENT_GRADIENT : undefined,
                    color: openBottom ? "#FFFFFF" : "#CBD5E1",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {openBottom ? t("inspector.hollow.on") : t("inspector.hollow.off")}
                </button>
              </div>
              {openBottom && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <StepperNumberInput
                    segmented
                    className="adivi-num-input"
                    type="number"
                    aria-label="Open Bottom cut depth (mm)"
                    min={0}
                    max={10}
                    step={0.1}
                    stepBy={0.1}
                    value={openBottomMm.toFixed(1)}
                    onFocus={() => {
                      hollowEditSessionRef.current = selectedObj.id
                    }}
                    onChange={(event) => {
                      const parsed = parseFloat(event.currentTarget.value.replace(",", "."))
                      if (!Number.isFinite(parsed)) return
                      const nextDepth = Math.min(
                        10,
                        Math.max(0, Math.round(parsed * 10) / 10)
                      )
                      setOpenBottomMm(nextDepth)
                      if (hollowPreviewThickness < 0.05) return
                      beginHollowEdit(selectedObj.id)
                      queueHollowPreview(
                        selectedObj.id,
                        hollowPreviewThickness,
                        openTop,
                        openBottom,
                        openTopMm,
                        nextDepth
                      )
                    }}
                    onBlur={() => {
                      hollowEditSessionRef.current = null
                    }}
                    style={{
                      ...inp,
                      width: "100%",
                      textAlign: "center",
                    }}
                  />
                  <input
                    type="range"
                    aria-label="Open Bottom cut depth (mm) slider"
                    min={0}
                    max={10}
                    step={0.1}
                    value={Math.min(10, Math.max(0, openBottomMm))}
                    onPointerDown={() => {
                      hollowEditSessionRef.current = selectedObj.id
                    }}
                    onPointerUp={(event) => {
                      hollowEditSessionRef.current = null
                      const nextDepth = Math.min(
                        10,
                        Math.max(0, Math.round(Number(event.currentTarget.value) * 10) / 10)
                      )
                      setOpenBottomMm(nextDepth)
                      if (hollowPreviewThickness < 0.05) return
                      beginHollowEdit(selectedObj.id)
                      queueHollowPreview(
                        selectedObj.id,
                        hollowPreviewThickness,
                        openTop,
                        openBottom,
                        openTopMm,
                        nextDepth
                      )
                    }}
                    onPointerCancel={() => {
                      hollowEditSessionRef.current = null
                    }}
                    onKeyUp={(event) => {
                      if (
                        event.key === "ArrowLeft" ||
                        event.key === "ArrowRight" ||
                        event.key === "ArrowUp" ||
                        event.key === "ArrowDown" ||
                        event.key === "Home" ||
                        event.key === "End"
                      ) {
                        const nextDepth = Math.min(
                          10,
                          Math.max(0, Math.round(Number(event.currentTarget.value) * 10) / 10)
                        )
                        setOpenBottomMm(nextDepth)
                        if (hollowPreviewThickness < 0.05) return
                        beginHollowEdit(selectedObj.id)
                        queueHollowPreview(
                          selectedObj.id,
                          hollowPreviewThickness,
                          openTop,
                          openBottom,
                          openTopMm,
                          nextDepth
                        )
                      }
                    }}
                    onBlur={() => {
                      hollowEditSessionRef.current = null
                    }}
                    onInput={(event: React.FormEvent<HTMLInputElement>) => {
                      const nextDepth = Math.min(
                        10,
                        Math.max(0, Math.round(Number(event.currentTarget.value) * 10) / 10)
                      )
                      setOpenBottomMm(nextDepth)
                    }}
                    onChange={() => {}}
                    style={{
                      width: "100%",
                      accentColor: accent,
                      cursor: "pointer",
                      margin: 0,
                      ...rangePctStyle(Math.min(10, Math.max(0, openBottomMm)), 0, 10),
                    }}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 10.5,
                      color: "#64748B",
                    }}
                  >
                    <span>0.0 mm</span>
                    <span>10.0 mm</span>
                  </div>
                </div>
              )}
            </>
          )}
          <div
            style={{
              height: 1,
              background: "rgba(255,255,255,0.12)",
              margin: "4px 0 2px",
            }}
          />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <span style={sectionTitle}>{t("inspector.hollow.clipPreview")}</span>
            <button
              type="button"
              role="switch"
              aria-checked={clippingPreview.enabled}
              title={t("inspector.hollow.clipTitle")}
              onClick={() => {
                setClippingPreview((current) => ({
                  ...current,
                  enabled: !current.enabled,
                }))
              }}
              style={{
                height: 28,
                minWidth: 52,
                padding: "0 10px",
                borderRadius: rSm,
                border: `1px solid ${clippingPreview.enabled ? accentBorder : "rgba(255,255,255,0.16)"}`,
                backgroundColor: clippingPreview.enabled ? accent : "rgba(255,255,255,0.06)",
                backgroundImage: clippingPreview.enabled ? ACCENT_GRADIENT : undefined,
                color: clippingPreview.enabled ? "#FFFFFF" : "#CBD5E1",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {clippingPreview.enabled ? t("inspector.hollow.on") : t("inspector.hollow.off")}
            </button>
          </div>
          {clippingPreview.enabled && isSingleMeshSelected && (
            <>
              {(["x", "y", "z"] as const).map((axis) => (
                <div
                  key={axis}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    gap: 4,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: 11,
                      color: "#94A3B8",
                      fontWeight: 600,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <span>{t("inspector.hollow.clipPlane", { axis: axis.toUpperCase() })}</span>
                      {(() => {
                        const clipIdle = Math.abs(clippingPreview[axis]) <= 0.01
                        return (
                          <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
                            <button
                              type="button"
                              title={t(
                                hollowActive
                                  ? "inspector.hollow.clipApplyHollow"
                                  : "inspector.hollow.clipApply",
                                { axis: axis.toUpperCase() }
                              )}
                              aria-label={t("inspector.hollow.clipApply", { axis: axis.toUpperCase() })}
                              disabled={clipIdle}
                              onClick={async () => {
                                if (
                                  onConfirmBakeModifiers &&
                                  !(await onConfirmBakeModifiers([selectedObj]))
                                ) {
                                  return
                                }
                                const pct = clippingPreview[axis]
                                const id = selectedObj.id
                                const hadHollow = hollowActive
                                if (hadHollow) {
                                  cancelHollowPreview()
                                  hollowEditSessionRef.current = null
                                  const snap =
                                    hollowPendingRestoreRef.current.get(id)
                                  if (snap) {
                                    disposeMeshOpRestore(snap)
                                    hollowPendingRestoreRef.current.delete(id)
                                  }
                                  hollowSuppressedRef.current.delete(id)
                                }
                                patchObject(
                                  id,
                                  (o) =>
                                    bakeClipPlane(
                                      hadHollow ? bakeHollowModifier(o) : o,
                                      axis,
                                      pct
                                    ),
                                  true
                                )
                                setClippingPreview((current) => ({
                                  ...current,
                                  [axis]: 0,
                                }))
                                if (hadHollow) hollowAutoStartRef.current = id
                              }}
                              style={{
                                ...miniChip(false),
                                color: ACCEPT_GREEN,
                                opacity: clipIdle ? 0.4 : 1,
                                cursor: clipIdle ? "default" : "pointer",
                              }}
                            >
                              <Icon name="check" size={10} />
                            </button>
                            <button
                              type="button"
                              title={t("inspector.hollow.clipReset", { axis: axis.toUpperCase() })}
                              aria-label={t("inspector.hollow.clipReset", { axis: axis.toUpperCase() })}
                              disabled={clipIdle}
                              onClick={() =>
                                setClippingPreview((current) => ({
                                  ...current,
                                  [axis]: 0,
                                }))
                              }
                              style={{
                                ...miniChip(false),
                                color: RESET_ORANGE,
                                opacity: clipIdle ? 0.4 : 1,
                                cursor: clipIdle ? "default" : "pointer",
                              }}
                            >
                              <Icon name="reset" size={10} />
                            </button>
                          </div>
                        )
                      })()}
                    </div>
                    <span>{`${Math.round(clippingPreview[axis])}%`}</span>
                  </div>
                  <input
                    type="range"
                    aria-label={`${axis.toUpperCase()} clip plane`}
                    min={-100}
                    max={100}
                    step={1}
                    value={clippingPreview[axis]}
                    onChange={(event) => {
                      const value = Number(event.currentTarget.value)
                      setClippingPreview((current) => ({
                        ...current,
                        [axis]: value,
                      }))
                    }}
                    style={{
                      width: "100%",
                      accentColor: accent,
                      ...rangePctStyle(clippingPreview[axis], -100, 100),
                      cursor: "pointer",
                      margin: 0,
                    }}
                  />
                </div>
              ))}
              <div style={{ fontSize: 10.5, color: "#64748B", lineHeight: 1.35 }}>
                {t("inspector.hollow.clipHint")}
              </div>
            </>
          )}
          {hollowMessage && (
            <div
              style={{
                fontSize: 10.5,
                lineHeight: 1.35,
                color: hollowMessage.error ? "#FDBA74" : "#94A3B8",
              }}
            >
              {hollowMessage.text}
            </div>
          )}
          <div
            style={{
              display: "flex",
              gap: 6,
              alignItems: "center",
              paddingTop: 8,
              borderTop: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            <button
              type="button"
              disabled={applyDisabled}
              title={t("inspector.hollow.apply")}
              onClick={handleApplyHollow}
              style={{
                height: 32,
                flex: 1,
                padding: "0 10px",
                borderRadius: rSm,
                backgroundColor: applyDisabled
                  ? "rgba(255,255,255,0.06)"
                  : accent,
                backgroundImage: applyDisabled ? undefined : ACCENT_GRADIENT,
                border: applyDisabled
                  ? "1px solid rgba(255,255,255,0.12)"
                  : `1px solid ${accentBorder}`,
                color: applyDisabled ? "#94A3B8" : "#FFFFFF",
                fontWeight: 700,
                fontSize: 12.5,
                cursor: applyDisabled ? "default" : "pointer",
                opacity: applyDisabled ? 0.55 : 1,
                whiteSpace: "nowrap",
              }}
            >
              {t("inspector.hollow.applyAll")}
            </button>
            <button
              type="button"
              title={t("inspector.hollow.reset")}
              aria-label={t("inspector.hollow.reset")}
              disabled={!canResetHollow}
              onClick={handleResetHollow}
              style={{
                ...miniChip(false),
                width: 32,
                height: 32,
                borderRadius: rSm,
                color: RESET_ORANGE,
                opacity: canResetHollow ? 1 : 0.4,
                cursor: canResetHollow ? "pointer" : "default",
                flexShrink: 0,
              }}
            >
              <Icon name="reset" size={14} />
            </button>
          </div>
        </>
      )}
    </div>
  )
}
