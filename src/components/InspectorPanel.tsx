import * as React from "react"
import { LengthUnit, ScaleDimUnit, SceneObject } from "../types/editor"
import { fmt } from "../utils/format"
import {
  lengthFromDisplay,
  lengthStep,
  lengthToDisplay,
  scaleFactorFromDisplay,
  scaleSizeToDisplay,
} from "../utils/dimUnits"
import {
  SNAP_ROTATION_DEG_STEP,
  snapCm,
  wrapRotationDegrees,
} from "../utils/transformSnap"
import { PALETTE } from "../constants/editorConfig"
import { inp, lbl, neutralChipBtn } from "../styles/uiStyles"
import { getTransformHome } from "../utils/transformHome"
import { Icon } from "./Icon"

const axisInk = (ax: "x" | "y" | "z") =>
  ax === "x" ? "#EB9090" : ax === "y" ? "#78D896" : "#84B4F8"

const RESET_ORANGE = "#F6C09A"
const ACCEPT_GREEN = "#9DD9B4"

const sectionHead: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  height: 16,
  minHeight: 16,
}

const sectionTitle: React.CSSProperties = {
  fontSize: 12.5,
  fontWeight: 700,
  color: "#94A3B8",
  lineHeight: "16px",
}

/** Same height as the section title so these controls never grow the panel. */
const miniChip = (active = false): React.CSSProperties => ({
  ...neutralChipBtn(active),
  height: 16,
  minWidth: 16,
  padding: 0,
  borderRadius: 4,
  flexShrink: 0,
})

function TransformSectionActions({
  modified,
  acceptTitle,
  onAccept,
  resetTitle,
  onReset,
  children,
}: {
  modified: boolean
  acceptTitle: string
  onAccept: () => void
  resetTitle: string
  onReset: () => void
  children?: React.ReactNode
}) {
  return (
    <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
      {modified && (
        <>
          <button
            type="button"
            title={acceptTitle}
            onClick={onAccept}
            style={{ ...miniChip(false), color: ACCEPT_GREEN }}
          >
            <Icon name="check" size={10} />
          </button>
          <button
            type="button"
            title={resetTitle}
            onClick={onReset}
            style={{ ...miniChip(false), color: RESET_ORANGE }}
          >
            <Icon name="reset" size={10} />
          </button>
        </>
      )}
      {children}
    </div>
  )
}

export function InspectorPanel({
  topOffset,
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  selectedObj,
  selectedIds,
  selectedTriCount,
  inspectorCollapsed,
  setInspectorCollapsed,
  handleAlignSelected,
  isScaleModified,
  isPosModified,
  isRotModified,
  onAcceptScale,
  onAcceptPos,
  onAcceptRot,
  lengthUnit,
  setLengthUnit,
  scaleUnit,
  setScaleUnit,
  lockProp,
  setLockProp,
  dimInputs,
  setDimInputs,
  posInputs,
  setPosInputs,
  rotInputs,
  setRotInputs,
  patchObject,
  showWireframe,
  setShowWireframe,
  simplifyOpen,
  setSimplifyOpen,
  simplifyPercent,
  setSimplifyPercent,
  handleSimplifySelected,
}: {
  topOffset: number
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  selectedObj: SceneObject
  selectedIds: string[]
  selectedTriCount: number
  inspectorCollapsed: boolean
  setInspectorCollapsed: React.Dispatch<React.SetStateAction<boolean>>
  handleAlignSelected: (axis: "x" | "y" | "z", mode: "min" | "center" | "max") => void
  isScaleModified: boolean
  isPosModified: boolean
  isRotModified: boolean
  onAcceptScale: () => void
  onAcceptPos: () => void
  onAcceptRot: () => void
  lengthUnit: LengthUnit
  setLengthUnit: React.Dispatch<React.SetStateAction<LengthUnit>>
  scaleUnit: ScaleDimUnit
  setScaleUnit: React.Dispatch<React.SetStateAction<ScaleDimUnit>>
  lockProp: boolean
  setLockProp: React.Dispatch<React.SetStateAction<boolean>>
  dimInputs: { x: string; y: string; z: string }
  setDimInputs: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  posInputs: { x: string; y: string; z: string }
  setPosInputs: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  rotInputs: { x: string; y: string; z: string }
  setRotInputs: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  patchObject: (id: string, fn: (o: SceneObject) => SceneObject, recordHistory?: boolean) => void
  showWireframe: boolean
  setShowWireframe: React.Dispatch<React.SetStateAction<boolean>>
  simplifyOpen: boolean
  setSimplifyOpen: React.Dispatch<React.SetStateAction<boolean>>
  simplifyPercent: number
  setSimplifyPercent: React.Dispatch<React.SetStateAction<number>>
  handleSimplifySelected: () => void
}) {
  const [appearanceOpen, setAppearanceOpen] = React.useState(false)
  const panelRef = React.useRef<HTMLDivElement>(null)
  const colorEditSessionRef = React.useRef<string | null>(null)

  const startColorEdit = () => {
    if (colorEditSessionRef.current === selectedObj.id) return
    colorEditSessionRef.current = selectedObj.id
    patchObject(selectedObj.id, (o) => o)
  }

  React.useEffect(() => {
    const closePopovers = (event: PointerEvent) => {
      if (!panelRef.current?.contains(event.target as Node)) {
        setAppearanceOpen(false)
      }
    }
    document.addEventListener("pointerdown", closePopovers)
    return () => document.removeEventListener("pointerdown", closePopovers)
  }, [])

  const commitScaleAxis = (
    ax: "x" | "y" | "z",
    raw: string,
    fine: boolean
  ) => {
    const num = parseFloat(raw.replace(",", "."))
    if (!Number.isFinite(num) || num <= 0) return
    const k = `s${ax}` as "sx" | "sy" | "sz"
    const sizeCm =
      scaleUnit === "%"
        ? (num / 100) * selectedObj.baseDim[ax]
        : lengthFromDisplay(num, scaleUnit)
    const snappedCm = fine ? sizeCm : snapCm(sizeCm)
    const s = snappedCm / selectedObj.baseDim[ax]
    if (lockProp) {
      setDimInputs({
        x: fmt(scaleSizeToDisplay(selectedObj.baseDim.x * s, selectedObj.baseDim.x, scaleUnit)),
        y: fmt(scaleSizeToDisplay(selectedObj.baseDim.y * s, selectedObj.baseDim.y, scaleUnit)),
        z: fmt(scaleSizeToDisplay(selectedObj.baseDim.z * s, selectedObj.baseDim.z, scaleUnit)),
      })
      patchObject(selectedObj.id, (o) => ({
        ...o,
        scale: { sx: s, sy: s, sz: s },
      }))
    } else {
      setDimInputs((p) => ({
        ...p,
        [ax]: fmt(
          scaleSizeToDisplay(
            selectedObj.baseDim[ax] * s,
            selectedObj.baseDim[ax],
            scaleUnit
          )
        ),
      }))
      patchObject(selectedObj.id, (o) => ({
        ...o,
        scale: { ...o.scale, [k]: s },
      }))
    }
  }

  const commitPosAxis = (ax: "x" | "y" | "z", raw: string, fine: boolean) => {
    const num = parseFloat(raw.replace(",", "."))
    if (!Number.isFinite(num)) return
    const cm = lengthFromDisplay(num, lengthUnit)
    const snapped = fine ? cm : snapCm(cm)
    setPosInputs((p) => ({ ...p, [ax]: fmt(lengthToDisplay(snapped, lengthUnit)) }))
    patchObject(selectedObj.id, (o) => ({
      ...o,
      pos: { ...o.pos, [ax]: snapped },
    }))
  }

  const commitRotAxis = (ax: "x" | "y" | "z", raw: string) => {
    const num = parseFloat(raw.replace(",", "."))
    if (!Number.isFinite(num)) {
      setRotInputs((p) => ({
        ...p,
        [ax]: fmt(wrapRotationDegrees(selectedObj.rot[ax])),
      }))
      return
    }
    const rotation = wrapRotationDegrees(num)
    setRotInputs((p) => ({ ...p, [ax]: fmt(rotation) }))
    patchObject(selectedObj.id, (o) => ({
      ...o,
      rot: { ...o.rot, [ax]: rotation },
    }))
  }

  return (
    <div
      ref={panelRef}
      className="adivi-inspector-panel"
      style={{
        ...glass,
        position: "absolute",
        top: topOffset,
        right: 14,
        width: 256,
        maxWidth: "calc(100vw - 28px)",
        borderRadius: radius,
        padding: 11,
        display: "flex",
        flexDirection: "column",
        gap: inspectorCollapsed ? 0 : 10,
        zIndex: 13,
      }}
    >
      <div
        style={{
          position: "relative",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <button
          type="button"
          onClick={() => setInspectorCollapsed((v) => !v)}
          style={{
            background: "none",
            border: "none",
            color: "#CBD5E1",
            fontSize: 12.5,
            fontWeight: 700,
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            padding: 0,
            cursor: "pointer",
          }}
        >
          <Icon
            name={inspectorCollapsed ? "chevron-right" : "chevron-down"}
            size={14}
          />
          <span>
            {selectedIds.length > 1
              ? `Align & Transform (${selectedIds.length})`
              : "Mesh"}
          </span>
        </button>
        {!inspectorCollapsed && (
          <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
            <button
              type="button"
              title={selectedObj.isHole ? "Set as solid" : "Set as solid and edit appearance"}
              aria-label="Solid"
              onClick={() => {
                patchObject(selectedObj.id, (o) => ({ ...o, isHole: false }))
                setAppearanceOpen((open) => !open || selectedObj.isHole)
              }}
              style={{
                width: 22,
                height: 22,
                padding: 2,
                borderRadius: "50%",
                border: `1px solid ${!selectedObj.isHole ? accentBorder : "rgba(255,255,255,0.2)"}`,
                background: "rgba(255,255,255,0.06)",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: "50%",
                  backgroundColor: selectedObj.color || "#E2E8F0",
                  border: "1px solid rgba(255,255,255,0.75)",
                }}
              />
            </button>
            <button
              type="button"
              title="Set as hole"
              aria-label="Hole"
              onClick={() => {
                patchObject(selectedObj.id, (o) => ({ ...o, isHole: true }))
                setAppearanceOpen(false)
              }}
              style={{
                width: 22,
                height: 22,
                padding: 2,
                borderRadius: "50%",
                border: `1px solid ${selectedObj.isHole ? "#FCA5A5" : "rgba(255,255,255,0.2)"}`,
                background: "rgba(255,255,255,0.06)",
                color: "#F87171",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: "50%",
                  background:
                    "repeating-linear-gradient(135deg, #EF4444 0 2px, #7F1D1D 2px 4px)",
                  border: "1px solid #FCA5A5",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Icon name="holeIcon" size={11} />
              </span>
            </button>
          </div>
        )}

        {!inspectorCollapsed && appearanceOpen && (
          <div
            onClick={(event) => event.stopPropagation()}
            style={{
              ...glass,
              position: "absolute",
              top: 29,
              right: 0,
              width: 224,
              padding: 10,
              borderRadius: rSm,
              display: "flex",
              flexDirection: "column",
              gap: 9,
              zIndex: 25,
              boxShadow: "0 10px 26px rgba(0,0,0,0.45)",
            }}
          >
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              {PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={`Set color ${hex}`}
                  aria-label={`Set color ${hex}`}
                  onClick={() =>
                    patchObject(selectedObj.id, (o) => ({
                      ...o,
                      color: hex,
                      isHole: false,
                    }))
                  }
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: "50%",
                    backgroundColor: hex,
                    border:
                      selectedObj.color === hex
                        ? `2px solid ${accentBorder}`
                        : "1.5px solid rgba(255,255,255,0.5)",
                    padding: 0,
                    cursor: "pointer",
                    flexShrink: 0,
                  }}
                />
              ))}
              <label
                title="Custom color"
                style={{
                  position: "relative",
                  width: 20,
                  height: 20,
                  borderRadius: "50%",
                  background:
                    "conic-gradient(#EF4444, #F59E0B, #10B981, #38BDF8, #A78BFA, #EF4444)",
                  border: "1.5px solid rgba(255,255,255,0.7)",
                  cursor: "pointer",
                  overflow: "hidden",
                  flexShrink: 0,
                }}
              >
                <input
                  type="color"
                  value={selectedObj.color}
                  aria-label="Custom object color"
                  onPointerDown={startColorEdit}
                  onFocus={startColorEdit}
                  onBlur={() => {
                    colorEditSessionRef.current = null
                  }}
                  onChange={(event) =>
                    patchObject(selectedObj.id, (o) => ({
                      ...o,
                      color: event.target.value,
                      isHole: false,
                    }), false)
                  }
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
            </div>
            <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: 11.5,
                  color: "#CBD5E1",
                }}
              >
                <span>Opacity</span>
                <strong style={{ color: accentBorder }}>
                  {Math.round((selectedObj.opacity ?? 1) * 100)}%
                </strong>
              </span>
              <input
                type="range"
                min={15}
                max={100}
                step={5}
                value={Math.round((selectedObj.opacity ?? 1) * 100)}
                onChange={(event) =>
                  patchObject(selectedObj.id, (o) => ({
                    ...o,
                    opacity: Number(event.target.value) / 100,
                  }))
                }
                style={{ width: "100%", accentColor: accent, cursor: "pointer", margin: 0 }}
              />
            </label>
          </div>
        )}
      </div>

      {!inspectorCollapsed && (
        <>
          {selectedIds.length >= 2 && (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                paddingBottom: 10,
                borderBottom: "1px solid rgba(255,255,255,0.12)",
              }}
            >
              <span style={{ fontSize: 12.5, fontWeight: 700, color: "#94A3B8" }}>
                Align Selection
              </span>
              {(["x", "y", "z"] as const).map((ax) => (
                <div
                  key={ax}
                  style={{
                    display: "grid",
                    gridTemplateColumns: "24px repeat(3, 1fr)",
                    gap: 4,
                    alignItems: "center",
                  }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 800,
                      color: axisInk(ax),
                      textTransform: "uppercase",
                    }}
                  >
                    {ax}
                  </span>
                  {(["min", "center", "max"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      title={`Align ${ax.toUpperCase()} ${mode}`}
                      onClick={() => handleAlignSelected(ax, mode)}
                      style={{
                        height: 26,
                        borderRadius: Math.min(4, rSm),
                        border: "1px solid rgba(255,255,255,0.14)",
                        backgroundColor: "rgba(255,255,255,0.06)",
                        color: "#E2E8F0",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        cursor: "pointer",
                        padding: 0,
                      }}
                    >
                      <Icon
                        name={`align-${ax}-${mode}`}
                        size={16}
                        accent={accentBorder}
                      />
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          {/* SCALE SECTION */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={sectionHead}>
              <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                <span style={sectionTitle}>Scale</span>
                <button
                  type="button"
                  title="Lock Proportions"
                  onClick={() => setLockProp((v) => !v)}
                  style={{
                    ...miniChip(false),
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: lockProp ? accentBorder : "#F0A8A8",
                    backgroundColor: lockProp
                      ? "rgba(94, 234, 212, 0.14)"
                      : "rgba(248, 113, 113, 0.1)",
                    border: lockProp
                      ? `1px solid ${accentBorder}`
                      : "1px solid rgba(248, 113, 113, 0.45)",
                  }}
                >
                  <Icon name={lockProp ? "lock" : "unlock"} size={9} />
                </button>
              </div>
              <TransformSectionActions
                modified={isScaleModified}
                acceptTitle="Accept scale as default"
                onAccept={onAcceptScale}
                resetTitle="Reset Scale"
                onReset={() =>
                  patchObject(selectedObj.id, (o) => {
                    const home = getTransformHome(o).scale
                    return { ...o, scale: { ...home } }
                  })
                }
              />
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
                  <span style={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <span style={{ color: axisInk(ax) }}>{ax.toUpperCase()}</span>
                    <span style={{ position: "relative", marginLeft: 2 }}>
                      <button
                        type="button"
                        title="Cycle scale units; cm and mm also change position units"
                        aria-label={`Scale unit for ${ax.toUpperCase()}: ${scaleUnit}. Click to change`}
                        onClick={() => {
                          const nextUnit =
                            scaleUnit === "cm"
                              ? "mm"
                              : scaleUnit === "mm"
                                ? "%"
                                : "cm"
                          setScaleUnit(nextUnit)
                          if (nextUnit !== "%") setLengthUnit(nextUnit)
                        }}
                        style={{
                          border: "none",
                          background: "transparent",
                          color: "#94A3B8",
                          padding: 0,
                          font: "inherit",
                          fontWeight: 400,
                          cursor: "pointer",
                        }}
                      >
                        ({scaleUnit})
                      </button>
                    </span>
                  </span>
                  <input
                    className="adivi-num-input"
                    type="number"
                    step={scaleUnit === "%" ? "0.5" : lengthStep(scaleUnit)}
                    value={dimInputs[ax]}
                    onChange={(e) => {
                      const raw = e.target.value
                      const num = parseFloat(raw)
                      if (!lockProp || isNaN(num) || num <= 0) {
                        setDimInputs((p) => ({ ...p, [ax]: raw }))
                        if (!isNaN(num) && num > 0) {
                          const k = `s${ax}` as "sx" | "sy" | "sz"
                          const s = scaleFactorFromDisplay(
                            num,
                            selectedObj.baseDim[ax],
                            scaleUnit
                          )
                          patchObject(
                            selectedObj.id,
                            (o) => ({
                              ...o,
                              scale: { ...o.scale, [k]: s },
                            }),
                            false
                          )
                        }
                      } else {
                        const s = scaleFactorFromDisplay(
                          num,
                          selectedObj.baseDim[ax],
                          scaleUnit
                        )
                        setDimInputs({
                          x:
                            ax === "x"
                              ? raw
                              : fmt(
                                  scaleSizeToDisplay(
                                    selectedObj.baseDim.x * s,
                                    selectedObj.baseDim.x,
                                    scaleUnit
                                  )
                                ),
                          y:
                            ax === "y"
                              ? raw
                              : fmt(
                                  scaleSizeToDisplay(
                                    selectedObj.baseDim.y * s,
                                    selectedObj.baseDim.y,
                                    scaleUnit
                                  )
                                ),
                          z:
                            ax === "z"
                              ? raw
                              : fmt(
                                  scaleSizeToDisplay(
                                    selectedObj.baseDim.z * s,
                                    selectedObj.baseDim.z,
                                    scaleUnit
                                  )
                                ),
                        })
                        patchObject(
                          selectedObj.id,
                          (o) => ({
                            ...o,
                            scale: { sx: s, sy: s, sz: s },
                          }),
                          false
                        )
                      }
                    }}
                    onBlur={(e) => commitScaleAxis(ax, e.currentTarget.value, false)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()
                        commitScaleAxis(
                          ax,
                          e.currentTarget.value,
                          e.altKey || e.ctrlKey
                        )
                        e.currentTarget.blur()
                      }
                    }}
                    style={inp}
                  />
                </label>
              ))}
            </div>
          </div>

          {/* POSITION SECTION */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              paddingTop: 10,
              borderTop: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            <div style={sectionHead}>
              <span style={sectionTitle}>Position</span>
              <TransformSectionActions
                modified={isPosModified}
                acceptTitle="Accept position as default"
                onAccept={onAcceptPos}
                resetTitle="Reset Position"
                onReset={() =>
                  patchObject(selectedObj.id, (o) => ({
                    ...o,
                    pos: { ...getTransformHome(o).pos },
                  }))
                }
              />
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
                  <span>
                    <span style={{ color: axisInk(ax) }}>{ax.toUpperCase()}</span> (
                    {lengthUnit})
                  </span>
                  <input
                    className="adivi-num-input"
                    type="number"
                    step={lengthStep(lengthUnit)}
                    value={posInputs[ax]}
                    onChange={(e) => {
                      const raw = e.target.value
                      const num = parseFloat(raw)
                      setPosInputs((p) => ({ ...p, [ax]: raw }))
                      if (!isNaN(num)) {
                        patchObject(
                          selectedObj.id,
                          (o) => ({
                            ...o,
                            pos: {
                              ...o.pos,
                              [ax]: lengthFromDisplay(num, lengthUnit),
                            },
                          }),
                          false
                        )
                      }
                    }}
                    onBlur={(e) => commitPosAxis(ax, e.currentTarget.value, false)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()
                        commitPosAxis(
                          ax,
                          e.currentTarget.value,
                          e.altKey || e.ctrlKey
                        )
                        e.currentTarget.blur()
                      }
                    }}
                    style={inp}
                  />
                </label>
              ))}
            </div>
          </div>

          {/* ROTATION SECTION */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              paddingTop: 10,
              borderTop: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            <div style={sectionHead}>
              <span style={sectionTitle}>Rotation</span>
              <TransformSectionActions
                modified={isRotModified}
                acceptTitle="Accept rotation as default"
                onAccept={onAcceptRot}
                resetTitle="Reset Rotation"
                onReset={() =>
                  patchObject(selectedObj.id, (o) => ({
                    ...o,
                    rot: { ...getTransformHome(o).rot },
                  }))
                }
              />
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
                  <span>
                    <span style={{ color: axisInk(ax) }}>{ax.toUpperCase()}</span> (°)
                  </span>
                  <input
                    className="adivi-num-input"
                    type="number"
                    step={SNAP_ROTATION_DEG_STEP}
                    value={rotInputs[ax]}
                    onChange={(e) => {
                      setRotInputs((p) => ({ ...p, [ax]: e.target.value }))
                    }}
                    onBlur={(e) => commitRotAxis(ax, e.currentTarget.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault()
                        e.currentTarget.blur()
                      }
                    }}
                    style={inp}
                  />
                </label>
              ))}
            </div>
          </div>

          {/* WIREFRAME & SIMPLIFY MESH TOOLS */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 6,
              paddingTop: 10,
              borderTop: "1px solid rgba(255,255,255,0.12)",
            }}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "26px 1fr 1fr",
                gap: 6,
                alignItems: "stretch",
              }}
            >
              <button
                type="button"
                title="Show mesh wireframe overlay on the selected object"
                onClick={() => setShowWireframe((v) => !v)}
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: Math.min(5, rSm),
                  border: `1px solid ${showWireframe ? accentBorder : "rgba(255,255,255,0.14)"}`,
                  backgroundColor: showWireframe
                    ? accent
                    : "rgba(255,255,255,0.06)",
                  color: "#FFF",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: 0,
                  cursor: "pointer",
                }}
              >
                <Icon name="wireframe" size={12} />
              </button>
              <button
                type="button"
                onClick={() => setSimplifyOpen((v) => !v)}
                style={{
                  height: 26,
                  width: "100%",
                  minWidth: 0,
                  boxSizing: "border-box",
                  borderRadius: Math.min(5, rSm),
                  border: `1px solid ${simplifyOpen ? accentBorder : "rgba(255,255,255,0.14)"}`,
                  backgroundColor: simplifyOpen
                    ? accent
                    : "rgba(255,255,255,0.06)",
                  color: "#FFF",
                  fontSize: 11.5,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                  cursor: "pointer",
                }}
              >
                <Icon name="simplify" size={13} />
                <span>Simplify</span>
              </button>
              <span
                title={`${selectedTriCount.toLocaleString()} triangles — finer detail and larger files when this count is higher`}
                style={{
                  height: 26,
                  minWidth: 0,
                  boxSizing: "border-box",
                  borderRadius: Math.min(5, rSm),
                  border: "1px solid rgba(255,255,255,0.14)",
                  backgroundColor: "rgba(255,255,255,0.04)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  padding: "0 4px",
                  fontSize: 11.5,
                  fontWeight: 700,
                  fontVariantNumeric: "tabular-nums",
                  color: accentBorder,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  cursor: "help",
                }}
              >
                {selectedTriCount.toLocaleString()}
              </span>
            </div>

            {simplifyOpen && (
              <div
                style={{
                  padding: 8,
                  borderRadius: Math.min(5, rSm),
                  backgroundColor: "rgba(2, 6, 23, 0.55)",
                  border: "1px solid rgba(255,255,255,0.1)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 11.5,
                    color: "#CBD5E1",
                  }}
                >
                  <span>Reduce Triangles</span>
                  <strong style={{ color: accentBorder }}>{simplifyPercent}%</strong>
                </div>
                <input
                  type="range"
                  min={10}
                  max={85}
                  step={5}
                  value={simplifyPercent}
                  onChange={(e) => setSimplifyPercent(Number(e.target.value))}
                  style={{ width: "100%", accentColor: accent, cursor: "pointer" }}
                />
                <button
                  type="button"
                  onClick={handleSimplifySelected}
                  style={{
                    height: 26,
                    borderRadius: 4,
                    border: "none",
                    backgroundColor: accent,
                    color: "#FFF",
                    fontSize: 11.5,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  Apply Decimation
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}
