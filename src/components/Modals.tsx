import * as React from "react"
import { APP_VERSION } from "../constants/editorConfig"
import {
  BevelMode,
  ConfirmDialogState,
  LengthUnit,
  PlateAxisVisibility,
  PrimitiveKind,
  SnapAction,
  SvgModalState,
} from "../types/editor"
import { createPrimitiveGeometry } from "../three/geometryOps"
import { fmt } from "../utils/format"
import { lengthFromDisplay, lengthStep, lengthToDisplay } from "../utils/dimUnits"
import { iconBtn, inp, lbl, modalBackdrop, neutralChipBtn } from "../styles/uiStyles"
import { useT } from "../i18n/LanguageContext"
import { Icon, ObjectMiniature } from "./Icon"
import { StepperNumberInput } from "./StepperNumberInput"
import { RoundedBox3DPreview } from "./RoundedBox3DPreview"

function displayLengthText(value: string, unit: LengthUnit) {
  if (!value) return ""
  const parsed = Number(value)
  return Number.isFinite(parsed)
    ? fmt(lengthToDisplay(parsed, unit))
    : value
}

function storeLengthText(value: string, unit: LengthUnit) {
  const parsed = parseFloat(value.replace(",", "."))
  return Number.isFinite(parsed)
    ? String(lengthFromDisplay(parsed, unit))
    : value
}

function PrimitivePreview({
  kind,
  color,
}: {
  kind: PrimitiveKind
  color: string
}) {
  const geometry = React.useMemo(() => createPrimitiveGeometry(kind), [kind])
  React.useEffect(() => () => geometry.dispose(), [geometry])
  return (
    <ObjectMiniature
      isHole={false}
      color={color}
      geometry={geometry}
      size={30}
    />
  )
}

export function EditorModals({
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  lengthUnit,
  aboutModalOpen,
  setAboutModalOpen,
  addMenuOpen,
  setAddMenuOpen,
  handleAddPrimitive,
  onPrimitiveDragStart,
  onPrimitiveDragMove,
  onPrimitiveDragEnd,
  onPrimitiveDragCancel,
  onTriggerFileInput,
  onTriggerSvgInput,
  onAddVector,
  roundedBoxModalOpen,
  setRoundedBoxModalOpen,
  rbDimCm,
  setRbDimCm,
  rbLockProp,
  setRbLockProp,
  bevelRadiusMm,
  setBevelRadiusMm,
  bevelMode,
  setBevelMode,
  confirmAddRoundedBox,
  snapshotModalOpen,
  setSnapshotModalOpen,
  snapIncludeModel,
  setSnapIncludeModel,
  snapIncludePlate,
  setSnapIncludePlate,
  snapIncludeBg,
  setSnapIncludeBg,
  snapAction,
  setSnapAction,
  plateSettingsOpen,
  setPlateSettingsOpen,
  plateSizeText,
  setPlateSizeText,
  plateStepText,
  setPlateStepText,
  plateAxes,
  setPlateAxes,
  applyPlateSettings,
  confirmDialog,
  setConfirmDialog,
  svgModal,
  setSvgModal,
  confirmSvgImport,
}: {
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  lengthUnit: LengthUnit
  aboutModalOpen: boolean
  setAboutModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  addMenuOpen: boolean
  setAddMenuOpen: React.Dispatch<React.SetStateAction<boolean>>
  handleAddPrimitive: (
    kind: PrimitiveKind,
    label: string,
    position?: { x: number; y: number; z: number }
  ) => void
  onPrimitiveDragStart: (kind: PrimitiveKind, x: number, y: number) => void
  onPrimitiveDragMove: (x: number, y: number) => void
  onPrimitiveDragEnd: (kind: PrimitiveKind, x: number, y: number) => void
  onPrimitiveDragCancel: () => void
  onTriggerFileInput: () => void
  onTriggerSvgInput: () => void
  onAddVector: () => void
  roundedBoxModalOpen: boolean
  setRoundedBoxModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  rbDimCm: { x: string; y: string; z: string }
  setRbDimCm: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  rbLockProp: boolean
  setRbLockProp: React.Dispatch<React.SetStateAction<boolean>>
  bevelRadiusMm: number
  setBevelRadiusMm: React.Dispatch<React.SetStateAction<number>>
  bevelMode: BevelMode
  setBevelMode: React.Dispatch<React.SetStateAction<BevelMode>>
  confirmAddRoundedBox: () => void
  snapshotModalOpen: boolean
  setSnapshotModalOpen: React.Dispatch<React.SetStateAction<boolean>>
  snapIncludeModel: boolean
  setSnapIncludeModel: React.Dispatch<React.SetStateAction<boolean>>
  snapIncludePlate: boolean
  setSnapIncludePlate: React.Dispatch<React.SetStateAction<boolean>>
  snapIncludeBg: boolean
  setSnapIncludeBg: React.Dispatch<React.SetStateAction<boolean>>
  snapAction: SnapAction
  setSnapAction: React.Dispatch<React.SetStateAction<SnapAction>>
  plateSettingsOpen: boolean
  setPlateSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>
  plateSizeText: string
  setPlateSizeText: React.Dispatch<React.SetStateAction<string>>
  plateStepText: string
  setPlateStepText: React.Dispatch<React.SetStateAction<string>>
  plateAxes: PlateAxisVisibility
  setPlateAxes: React.Dispatch<React.SetStateAction<PlateAxisVisibility>>
  applyPlateSettings: () => void
  confirmDialog: ConfirmDialogState | null
  setConfirmDialog: React.Dispatch<React.SetStateAction<ConfirmDialogState | null>>
  svgModal: SvgModalState | null
  setSvgModal: React.Dispatch<React.SetStateAction<SvgModalState | null>>
  confirmSvgImport: () => void
}) {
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
          event.clientY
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
          event.clientY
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

  const t = useT()
  const [copiedEmail, setCopiedEmail] = React.useState(false)

  return (
    <>
      {/* ABOUT MODAL */}
      {aboutModalOpen && (
        <div onClick={() => setAboutModalOpen(false)} style={modalBackdrop}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glass,
              width: "100%",
              maxWidth: 400,
              borderRadius: radius,
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <img
                    src="/addhole-logo-128.png"
                    alt=""
                    width={44}
                    height={44}
                    style={{
                      display: "block",
                      borderRadius: 6,
                      objectFit: "cover",
                    }}
                  />
                </div>
                <div>
                  <div style={{ fontSize: 15.5, fontWeight: 800 }}>
                    Addhole
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: accentBorder,
                      fontWeight: 700,
                    }}
                  >
                    {APP_VERSION}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAboutModalOpen(false)}
                style={iconBtn("#94A3B8")}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 8,
                fontSize: 13,
                color: "#CBD5E1",
                lineHeight: 1.55,
              }}
            >
              <div style={{ color: "#F1F5F9", fontWeight: 600 }}>
                W-hole new possibilities for fast 3D creation.
              </div>
              <div>
                Add holes, group, hollow and extrude SVGs or Images. Everything
                runs locally on your PC, tablet or mobile with print-ready STL
                and 3MF export.
              </div>
              <div>Time to be a complete Addhole.</div>
            </div>
            <div
              style={{
                padding: "10px 12px",
                borderRadius: rSm,
                backgroundColor: "rgba(0,0,0,0.55)",
                border: "1px solid rgba(255,255,255,0.08)",
                fontSize: 12.5,
                display: "flex",
                flexDirection: "column",
                gap: 3,
              }}
            >
              <div style={{ color: "#94A3B8", fontSize: 11.5 }}>{t("modal.about.createdBy")}</div>
              <div style={{ fontWeight: 700, color: "#F8FAFC" }}>
                Adrian Fałkowski - Adivi Studio
              </div>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 12,
              }}
            >
              <div
                style={{
                  fontSize: 11.5,
                  color: "#94A3B8",
                  display: "flex",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 4,
                }}
              >
                <span>{t("modal.about.reportBug")}</span>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <a
                    href="mailto:adrian@adivi.pl"
                    style={{
                      color: "#CBD5E1",
                      textDecoration: "none",
                      fontWeight: 500,
                    }}
                  >
                    adrian@adivi.pl
                  </a>
                  <button
                    type="button"
                    title={copiedEmail ? t("modal.about.copied") : t("modal.about.copyEmail")}
                    onClick={() => {
                      navigator.clipboard?.writeText("adrian@adivi.pl")
                      setCopiedEmail(true)
                      setTimeout(() => setCopiedEmail(false), 1800)
                    }}
                    style={{
                      padding: 2,
                      border: "none",
                      background: "transparent",
                      color: copiedEmail ? accentBorder : "#94A3B8",
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                    }}
                  >
                    <Icon name={copiedEmail ? "check" : "copy"} size={13} />
                  </button>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAboutModalOpen(false)}
                style={{
                  height: 32,
                  padding: "0 16px",
                  borderRadius: rSm,
                  border: "none",
                  background: accent,
                  color: "#FFF",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {t("modal.close")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD SHAPE & SVG MODAL */}
      {(addMenuOpen || draggingPrimitive) && (
        <div
          onClick={() => setAddMenuOpen(false)}
          style={{
            ...modalBackdrop,
            backgroundColor: draggingPrimitive
              ? "rgba(0, 0, 0, 0.18)"
              : modalBackdrop.backgroundColor,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glass,
              width: "100%",
              maxWidth: 430,
              maxHeight: "calc(100vh - 32px)",
              overflowY: "auto",
              boxSizing: "border-box",
              opacity: draggingPrimitive ? 0 : 1,
              borderRadius: radius,
              padding: 14,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
              }}
            >
              <strong style={{ fontSize: 15.5 }}>{t("modal.add.title")}</strong>
              <button
                type="button"
                aria-label={t("modal.add.closeAria")}
                onClick={() => setAddMenuOpen(false)}
                style={iconBtn("#94A3B8")}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <div style={{ fontSize: 11.5, color: "#94A3B8" }}>
              {t("modal.add.hint")}
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(4, 1fr)",
                gap: 8,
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
                  onClick={() => {
                    if (draggedPrimitiveRef.current) return
                    handleAddPrimitive(p.k, p.l)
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
                  style={{
                    height: 58,
                    borderRadius: rSm,
                    border: "1px solid rgba(255,255,255,0.14)",
                    backgroundColor: "rgba(255,255,255,0.05)",
                    color: "#F8FAFC",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 4,
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: "grab",
                    touchAction: "none",
                  }}
                >
                  <PrimitivePreview kind={p.k} color="#E2E8F0" />
                  <span>{p.l}</span>
                </button>
              ))}
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: 8,
                paddingTop: 2,
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setAddMenuOpen(false)
                  setDraggingPrimitive(false)
                  onTriggerFileInput()
                }}
                style={{
                  height: 52,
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
                style={{
                  height: 52,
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
                }}
              >
                <Icon name="svgFile" size={16} />
                <span>{t("modal.add.import2d")}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIGURE ROUNDED BOX MODAL */}
      {roundedBoxModalOpen && (
        <div onClick={() => setRoundedBoxModalOpen(false)} style={modalBackdrop}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glass,
              width: "100%",
              maxWidth: 400,
              borderRadius: radius,
              padding: 18,
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
              }}
            >
              <strong style={{ fontSize: 15.5 }}>{t("modal.rbox.title")}</strong>
              <button
                type="button"
                onClick={() => setRoundedBoxModalOpen(false)}
                style={iconBtn("#94A3B8")}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "150px 1fr",
                gap: 14,
                alignItems: "center",
              }}
            >
              <RoundedBox3DPreview
                dimCm={{
                  x: Math.max(0.1, parseFloat(rbDimCm.x) || 2),
                  y: Math.max(0.1, parseFloat(rbDimCm.y) || 2),
                  z: Math.max(0.1, parseFloat(rbDimCm.z) || 2),
                }}
                bevelMm={bevelRadiusMm}
                mode={bevelMode}
                accentBorder={accentBorder}
              />
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      color: "#CBD5E1",
                      fontWeight: 700,
                    }}
                  >
                    {t("modal.rbox.dimensions", { unit: lengthUnit })}
                  </span>
                  <button
                    type="button"
                    title={t("inspector.scale.lock")}
                    onClick={() => setRbLockProp((v) => !v)}
                    style={neutralChipBtn(rbLockProp)}
                  >
                    <Icon name={rbLockProp ? "lock" : "unlock"} size={13} />
                  </button>
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(3, 1fr)",
                    gap: 6,
                  }}
                >
                  {(["x", "y", "z"] as const).map((ax) => (
                    <label key={ax} style={lbl}>
                      <span>{ax.toUpperCase()} ({lengthUnit})</span>
                      <StepperNumberInput
                        className="adivi-num-input"
                        type="number"
                        step={lengthStep(lengthUnit)}
                        stepBy={lengthStep(lengthUnit)}
                        min={lengthUnit === "mm" ? 1 : 0.1}
                        value={displayLengthText(rbDimCm[ax], lengthUnit)}
                        onChange={(e) => {
                          const raw = e.target.value
                          const num = parseFloat(raw)
                          const dimensionCm = Number.isFinite(num)
                            ? lengthFromDisplay(num, lengthUnit)
                            : NaN
                          if (!rbLockProp || isNaN(num) || num <= 0) {
                            setRbDimCm((p) => ({
                              ...p,
                              [ax]: storeLengthText(raw, lengthUnit),
                            }))
                          } else {
                            const ratio =
                              dimensionCm /
                              Math.max(0.1, parseFloat(rbDimCm[ax]) || 2)
                            setRbDimCm({
                              x:
                                ax === "x"
                                  ? storeLengthText(raw, lengthUnit)
                                  : String((parseFloat(rbDimCm.x) || 2) * ratio),
                              y:
                                ax === "y"
                                  ? storeLengthText(raw, lengthUnit)
                                  : String((parseFloat(rbDimCm.y) || 2) * ratio),
                              z:
                                ax === "z"
                                  ? storeLengthText(raw, lengthUnit)
                                  : String((parseFloat(rbDimCm.z) || 2) * ratio),
                            })
                          }
                        }}
                        style={inp}
                      />
                    </label>
                  ))}
                </div>
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: 6,
                  }}
                >
                  {(["fillet", "chamfer"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setBevelMode(m)}
                      style={{
                        height: 28,
                        borderRadius: rSm,
                        border: `1px solid ${bevelMode === m ? accentBorder : "rgba(255,255,255,0.14)"}`,
                        backgroundColor:
                          bevelMode === m ? accent : "rgba(255,255,255,0.06)",
                        color: "#FFF",
                        fontSize: 12,
                        fontWeight: 700,
                        textTransform: "capitalize",
                        cursor: "pointer",
                      }}
                    >
                      {m === "chamfer" ? t("inspector.edges.chamfer") : t("inspector.edges.fillet")}
                    </button>
                  ))}
                </div>
                <label style={{ ...lbl, textAlign: "left", gap: 4 }}>
                  <span>
                    {bevelMode === "chamfer"
                      ? t("modal.rbox.chamferBevel", { unit: lengthUnit })
                      : t("modal.rbox.filletRadius", { unit: lengthUnit })}
                  </span>
                  <StepperNumberInput
                    className="adivi-num-input"
                    type="number"
                    min={lengthUnit === "mm" ? 0.5 : 0.05}
                    max={lengthUnit === "mm" ? 25 : 2.5}
                    step={lengthUnit === "mm" ? 0.5 : 0.05}
                    stepBy={lengthUnit === "mm" ? 0.5 : 0.05}
                    value={fmt(lengthToDisplay(bevelRadiusMm / 10, lengthUnit))}
                    onChange={(e) => {
                      const parsed = parseFloat(e.target.value)
                      if (Number.isFinite(parsed)) {
                        setBevelRadiusMm(
                          Math.max(
                            0.1,
                            Math.min(
                              25,
                              lengthFromDisplay(parsed, lengthUnit) * 10
                            )
                          )
                        )
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") confirmAddRoundedBox()
                    }}
                    style={inp}
                  />
                </label>
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                onClick={() => setRoundedBoxModalOpen(false)}
                style={{
                  height: 32,
                  padding: "0 12px",
                  borderRadius: rSm,
                  border: "1px solid rgba(255,255,255,0.2)",
                  background: "transparent",
                  color: "#CBD5E1",
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                {t("modal.cancel")}
              </button>
              <button
                type="button"
                onClick={confirmAddRoundedBox}
                style={{
                  height: 32,
                  padding: "0 16px",
                  borderRadius: rSm,
                  border: "none",
                  background: accent,
                  color: "#FFF",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {t("modal.rbox.addToPlate")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SNAPSHOT SETTINGS MODAL */}
      {snapshotModalOpen && (
        <div onClick={() => setSnapshotModalOpen(false)} style={modalBackdrop}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glass,
              width: "100%",
              maxWidth: 330,
              borderRadius: radius,
              padding: 18,
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
              }}
            >
              <strong style={{ fontSize: 15 }}>{t("menu.snapshotSettings")}</strong>
              <button
                type="button"
                onClick={() => setSnapshotModalOpen(false)}
                style={iconBtn("#94A3B8")}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <span
                style={{
                  fontSize: 11.5,
                  color: "#94A3B8",
                  fontWeight: 700,
                }}
              >
                {t("modal.snap.include")}
              </span>
              {[
                {
                  label: t("modal.snap.model"),
                  val: snapIncludeModel,
                  set: setSnapIncludeModel,
                },
                {
                  label: t("modal.snap.plate"),
                  val: snapIncludePlate,
                  set: setSnapIncludePlate,
                },
                {
                  label: t("modal.snap.bg"),
                  val: snapIncludeBg,
                  set: setSnapIncludeBg,
                },
              ].map((item) => (
                <label
                  key={item.label}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 8px",
                    borderRadius: rSm,
                    backgroundColor: "rgba(255,255,255,0.05)",
                    fontSize: 12.5,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={item.val}
                    onChange={(e) => item.set(e.target.checked)}
                    style={{
                      accentColor: accent,
                      width: 15,
                      height: 15,
                      cursor: "pointer",
                    }}
                  />
                  <span>{item.label}</span>
                </label>
              ))}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span
                style={{
                  fontSize: 11.5,
                  color: "#94A3B8",
                  fontWeight: 700,
                }}
              >
                {t("modal.snap.defaultAction")}
              </span>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 6,
                }}
              >
                {(["clipboard", "file"] as const).map((act) => (
                  <button
                    key={act}
                    type="button"
                    onClick={() => setSnapAction(act)}
                    style={{
                      height: 30,
                      borderRadius: rSm,
                      border: `1px solid ${snapAction === act ? accentBorder : "rgba(255,255,255,0.14)"}`,
                      backgroundColor:
                        snapAction === act ? accent : "rgba(255,255,255,0.06)",
                      color: "#FFF",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {act === "clipboard" ? t("modal.snap.copyClipboard") : t("modal.snap.savePng")}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                type="button"
                onClick={() => setSnapshotModalOpen(false)}
                style={{
                  height: 32,
                  padding: "0 14px",
                  borderRadius: rSm,
                  border: "none",
                  background: accent,
                  color: "#FFF",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BUILD PLATE SETTINGS MODAL */}
      {plateSettingsOpen && (
        <div onClick={() => setPlateSettingsOpen(false)} style={modalBackdrop}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glass,
              width: "100%",
              maxWidth: 320,
              borderRadius: radius,
              padding: 18,
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
              }}
            >
              <strong style={{ fontSize: 15 }}>Build Plate Settings</strong>
              <button
                type="button"
                onClick={() => setPlateSettingsOpen(false)}
                style={iconBtn("#94A3B8")}
              >
                <Icon name="x" size={15} />
              </button>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 8,
              }}
            >
              <label style={lbl}>
                <span>Plate Size (cm)</span>
                <StepperNumberInput
                  className="adivi-num-input"
                  type="number"
                  min={5}
                  max={100}
                  step={1}
                  stepBy={1}
                  value={plateSizeText}
                  onChange={(e) =>
                    setPlateSizeText(e.target.value)
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") applyPlateSettings()
                  }}
                  style={inp}
                />
              </label>
              <label style={lbl}>
                <span>Major Grid (cm)</span>
                <StepperNumberInput
                  className="adivi-num-input"
                  type="number"
                  min={1}
                  max={25}
                  step={1}
                  stepBy={1}
                  value={plateStepText}
                  onChange={(e) =>
                    setPlateStepText(e.target.value)
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") applyPlateSettings()
                  }}
                  style={inp}
                />
              </label>
            </div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                flexWrap: "wrap",
              }}
            >
              {(["x", "y", "z"] as const).map((axis) => (
                <label
                  key={axis}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    color: "#CBD5E1",
                    fontSize: 12.5,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={plateAxes[axis]}
                    onChange={(event) =>
                      setPlateAxes((current) => ({
                        ...current,
                        [axis]: event.target.checked,
                      }))
                    }
                    style={{ accentColor: accent }}
                  />
                  {axis.toUpperCase()} Axis
                </label>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                onClick={() => setPlateSettingsOpen(false)}
                style={{
                  height: 32,
                  padding: "0 12px",
                  borderRadius: rSm,
                  border: "1px solid rgba(255,255,255,0.2)",
                  background: "transparent",
                  color: "#CBD5E1",
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyPlateSettings}
                style={{
                  height: 32,
                  padding: "0 14px",
                  borderRadius: rSm,
                  border: "none",
                  background: accent,
                  color: "#FFF",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {confirmDialog && (
        <div onClick={() => setConfirmDialog(null)} style={modalBackdrop}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glass,
              width: "100%",
              maxWidth: 340,
              borderRadius: radius,
              padding: 18,
              display: "flex",
              flexDirection: "column",
              gap: 14,
            }}
          >
            <strong style={{ fontSize: 15 }}>{confirmDialog.title}</strong>
            <p
              title={confirmDialog.message}
              style={{
                margin: 0,
                fontSize: 13,
                color: "#CBD5E1",
                lineHeight: 1.5,
                overflowWrap: "anywhere",
              }}
            >
              {confirmDialog.message}
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                style={{
                  height: 32,
                  padding: "0 12px",
                  borderRadius: rSm,
                  border: "1px solid rgba(255,255,255,0.2)",
                  background: "transparent",
                  color: "#CBD5E1",
                  fontSize: 12.5,
                  cursor: "pointer",
                }}
              >
                {t("modal.cancel")}
              </button>
              <button
                type="button"
                onClick={confirmDialog.onConfirm}
                style={{
                  height: 32,
                  padding: "0 14px",
                  borderRadius: rSm,
                  border: "none",
                  background: "#DC2626",
                  color: "#FFF",
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SVG EXTRUSION MODAL */}
      {svgModal && (
        <div onClick={() => setSvgModal(null)} style={modalBackdrop}>
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              ...glass,
              width: "100%",
              maxWidth: 400,
              maxHeight: "88%",
              borderRadius: radius,
              padding: 18,
              display: "flex",
              flexDirection: "column",
              gap: 12,
              overflowY: "auto",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
              }}
            >
              <strong style={{ fontSize: 15.5 }}>
                {t("modal.svg.title", { name: svgModal.an.fileName })}
              </strong>
              <button
                type="button"
                onClick={() => setSvgModal(null)}
                style={iconBtn("#94A3B8")}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "flex-start",
              }}
            >
              <span
                style={{ fontSize: 12.5, color: "#94A3B8", fontWeight: 700 }}
              >
                {t("modal.rbox.dimensions", { unit: lengthUnit })}
              </span>
              <button
                type="button"
                title={t("modal.svg.lockXY")}
                onClick={() =>
                  setSvgModal((s) => (s ? { ...s, lockXY: !s.lockXY } : null))
                }
                style={neutralChipBtn(svgModal.lockXY)}
              >
                <Icon
                  name={svgModal.lockXY ? "lock" : "unlock"}
                  size={13}
                />
              </button>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, 1fr)",
                gap: 8,
              }}
            >
              {(["dimX", "dimY", "dimZ"] as const).map((k, idx) => (
                <label key={k} style={lbl}>
                  <span>{[t("modal.svg.widthX"), t("modal.svg.depthY"), t("modal.svg.heightZ")][idx]}</span>
                  <StepperNumberInput
                    className="adivi-num-input"
                    type="number"
                    step={lengthStep(lengthUnit)}
                    stepBy={lengthStep(lengthUnit)}
                    value={displayLengthText(svgModal[k], lengthUnit)}
                    onChange={(e) => {
                      const raw = e.target.value
                      const num = parseFloat(raw.replace(",", "."))
                      const asp = svgModal.an.spanY / svgModal.an.spanX
                      setSvgModal((s) => {
                        if (!s) return null
                        if (!s.lockXY || isNaN(num) || num <= 0 || k === "dimZ") {
                          return { ...s, [k]: storeLengthText(raw, lengthUnit) }
                        }
                        return k === "dimX"
                          ? {
                              ...s,
                              dimX: storeLengthText(raw, lengthUnit),
                              dimY: storeLengthText(String(num * asp), lengthUnit),
                            }
                          : {
                              ...s,
                              dimY: storeLengthText(raw, lengthUnit),
                              dimX: storeLengthText(String(num / asp), lengthUnit),
                            }
                      })
                    }}
                    style={inp}
                  />
                </label>
              ))}
            </div>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                fontSize: 12.5,
                color: "#CBD5E1",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={svgModal.splitByColor}
                onChange={(e) =>
                  setSvgModal((s) =>
                    s ? { ...s, splitByColor: e.target.checked } : null
                  )
                }
                style={{ accentColor: accent, width: 15, height: 15 }}
              />
              <span>Import each SVG color as an editable group part</span>
            </label>
            {svgModal.layers.some((layer) => layer.isBg) && (
              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 12.5,
                  color: "#CBD5E1",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={svgModal.layers
                    .filter((layer) => layer.isBg)
                    .every((layer) => layer.included)}
                  onChange={(e) =>
                    setSvgModal((s) =>
                      s
                        ? {
                            ...s,
                            layers: s.layers.map((layer) =>
                              layer.isBg
                                ? { ...layer, included: e.target.checked }
                                : layer
                            ),
                          }
                        : null
                    )
                  }
                  style={{ accentColor: accent, width: 15, height: 15 }}
                />
                <span>Include detected SVG background color</span>
              </label>
            )}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 5,
                maxHeight: 165,
                overflowY: "auto",
              }}
            >
              {svgModal.layers.map((l, idx) => (
                <label
                  key={l.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    padding: "6px 8px",
                    borderRadius: Math.min(5, rSm),
                    backgroundColor: "rgba(255,255,255,0.06)",
                    fontSize: 12.5,
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={l.included}
                    onChange={(e) =>
                      setSvgModal((s) =>
                        s
                          ? {
                              ...s,
                              layers: s.layers.map((it, i) =>
                                i === idx
                                  ? { ...it, included: e.target.checked }
                                  : it
                              ),
                            }
                          : null
                      )
                    }
                    style={{ accentColor: accent, width: 15, height: 15 }}
                  />
                  <span
                    style={{
                      width: 13,
                      height: 13,
                      borderRadius: 99,
                      backgroundColor: l.color,
                      border: "1px solid rgba(255,255,255,0.5)",
                    }}
                  />
                  <span>{l.name}</span>
                </label>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                onClick={() => setSvgModal(null)}
                style={{
                  height: 34,
                  padding: "0 14px",
                  borderRadius: rSm,
                  border: "1px solid rgba(255,255,255,0.2)",
                  background: "transparent",
                  color: "#CBD5E1",
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                {t("modal.cancel")}
              </button>
              <button
                type="button"
                onClick={confirmSvgImport}
                style={{
                  height: 34,
                  padding: "0 16px",
                  borderRadius: rSm,
                  border: "none",
                  background: accent,
                  color: "#FFF",
                  fontWeight: 700,
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                {t("modal.svg.extrude")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
