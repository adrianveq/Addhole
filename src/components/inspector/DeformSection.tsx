import * as React from "react"
import {
  DEFAULT_DEFORM_PARAMS,
  DeformAxis,
  DeformParams,
  SceneObject,
} from "../../types/editor"
import {
  applyDeformModifier,
  bakeDeformModifier,
  hasActiveDeform,
  sanitizeDeformParams,
} from "../../three/geometryOps"
import { inp, neutralChipBtn } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import {
  AppearanceAddHoleRow,
  AppearanceColorPopoverPanel,
  appearanceInspectorColorPopoverStyle,
} from "../AppearancePopover"
import {
  ACCEPT_GREEN,
  RESET_ORANGE,
  miniChip,
  sectionHead,
  sectionTitle,
} from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface DeformSectionProps {
  selectedObj: SceneObject
  isSingleMeshSelected: boolean
  rSm: number
  glass: React.CSSProperties
  accent: string
  accentBorder: string
  appearanceColor: string
  appearanceOpacity: number
  appearanceOpen: boolean
  setAppearanceOpen: React.Dispatch<React.SetStateAction<boolean>>
  applyAppearanceLive: (patch: { color?: string; opacity?: number }) => void
  startColorEdit: () => void
  appearanceColorPickingRef: React.MutableRefObject<boolean>
  appearanceLiveRef: React.MutableRefObject<{ color: string; opacity: number } | null>
  colorEditSessionRef: React.MutableRefObject<string | null>
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function DeformSection({
  selectedObj,
  isSingleMeshSelected,
  rSm,
  glass,
  accent,
  accentBorder,
  appearanceColor,
  appearanceOpacity,
  appearanceOpen,
  setAppearanceOpen,
  applyAppearanceLive,
  startColorEdit,
  appearanceColorPickingRef,
  appearanceLiveRef,
  colorEditSessionRef,
  patchObject,
}: DeformSectionProps) {
  const t = useT()
  const editSessionRef = React.useRef<string | null>(null)
  const current = sanitizeDeformParams(selectedObj.deform ?? DEFAULT_DEFORM_PARAMS)

  const [taperInput, setTaperInput] = React.useState(() =>
    Math.round(current.taper * 100).toString()
  )
  const [twistInput, setTwistInput] = React.useState(() =>
    Math.round(current.twistDeg).toString()
  )
  const [minInput, setMinInput] = React.useState(() =>
    Math.round(current.rangeMin * 100).toString()
  )
  const [maxInput, setMaxInput] = React.useState(() =>
    Math.round(current.rangeMax * 100).toString()
  )

  React.useEffect(() => {
    const p = sanitizeDeformParams(selectedObj.deform ?? DEFAULT_DEFORM_PARAMS)
    setTaperInput(Math.round(p.taper * 100).toString())
    setTwistInput(Math.round(p.twistDeg).toString())
    setMinInput(Math.round(p.rangeMin * 100).toString())
    setMaxInput(Math.round(p.rangeMax * 100).toString())
    editSessionRef.current = null
  }, [
    selectedObj.id,
    selectedObj.deform?.axis,
    selectedObj.deform?.taper,
    selectedObj.deform?.twistDeg,
    selectedObj.deform?.rangeMin,
    selectedObj.deform?.rangeMax,
  ])

  const deformDisabled =
    !isSingleMeshSelected ||
    Boolean(selectedObj.isAssembly) ||
    !hasActiveDeform(selectedObj.deform)

  const applyDeformPatch = (
    partial: Partial<DeformParams>,
    recordHistory: boolean
  ) => {
    patchObject(
      selectedObj.id,
      (o) => {
        const baseParams = sanitizeDeformParams(o.deform ?? DEFAULT_DEFORM_PARAMS)
        return applyDeformModifier(o, { ...baseParams, ...partial })
      },
      recordHistory
    )
  }

  const commitContinuous = (partial: Partial<DeformParams>) => {
    const firstInSession = editSessionRef.current !== `${selectedObj.id}:active`
    if (firstInSession) {
      editSessionRef.current = `${selectedObj.id}:active`
    }
    applyDeformPatch(partial, firstInSession)
  }

  const subLabelStyle: React.CSSProperties = {
    fontSize: 11,
    color: "#94A3B8",
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
  }

  return (
    <>
      <AppearanceAddHoleRow
        rSm={rSm}
        accentBorder={accentBorder}
        appearanceColor={appearanceColor}
        isAssembly={selectedObj.isAssembly}
        isHole={selectedObj.isHole}
        onSelectKind={(kind) => {
          if (kind === "solid") {
            patchObject(selectedObj.id, (o) => ({ ...o, isHole: false }))
            setAppearanceOpen((open) => !open || selectedObj.isHole)
          } else {
            patchObject(selectedObj.id, (o) => ({ ...o, isHole: true }))
            setAppearanceOpen(false)
          }
        }}
      />
      {appearanceOpen && (
        <div
          onClick={(event) => event.stopPropagation()}
          style={appearanceInspectorColorPopoverStyle(glass, rSm)}
        >
          <AppearanceColorPopoverPanel
            accent={accent}
            accentBorder={accentBorder}
            appearanceColor={appearanceColor}
            appearanceOpacity={appearanceOpacity}
            isHole={selectedObj.isHole}
            isAssembly={selectedObj.isAssembly}
            applyAppearanceLive={applyAppearanceLive}
            startColorEdit={startColorEdit}
            appearanceColorPickingRef={appearanceColorPickingRef}
            appearanceLiveRef={appearanceLiveRef}
            colorEditSessionRef={colorEditSessionRef}
          />
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
        <div style={sectionHead}>
          <span style={sectionTitle}>{t("inspector.deform.title")}</span>
          <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
            <button
              type="button"
              title={t("inspector.deform.accept")}
              aria-label={t("inspector.deform.accept")}
              disabled={deformDisabled}
              onClick={() => {
                editSessionRef.current = null
                patchObject(selectedObj.id, (o) => bakeDeformModifier(o), true)
              }}
              style={{
                ...miniChip(false),
                color: ACCEPT_GREEN,
                opacity: deformDisabled ? 0.4 : 1,
                cursor: deformDisabled ? "default" : "pointer",
              }}
            >
              <Icon name="check" size={10} />
            </button>
            <button
              type="button"
              title={t("inspector.deform.reset")}
              aria-label={t("inspector.deform.reset")}
              disabled={deformDisabled}
              onClick={() => {
                editSessionRef.current = null
                patchObject(
                  selectedObj.id,
                  (o) => applyDeformModifier(o, DEFAULT_DEFORM_PARAMS),
                  true
                )
              }}
              style={{
                ...miniChip(false),
                color: RESET_ORANGE,
                opacity: deformDisabled ? 0.4 : 1,
                cursor: deformDisabled ? "default" : "pointer",
              }}
            >
              <Icon name="reset" size={10} />
            </button>
          </div>
        </div>

        {!isSingleMeshSelected || selectedObj.isAssembly ? (
          <div style={{ fontSize: 11.5, color: "#94A3B8" }}>
            {t("inspector.deform.selectSingle")}
          </div>
        ) : (
          <>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={subLabelStyle}>{t("inspector.deform.axis")}</span>
              <div style={{ display: "flex", gap: 5 }}>
                {(["x", "y", "z"] as DeformAxis[]).map((axis) => {
                  const active = current.axis === axis
                  return (
                    <button
                      key={axis}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        editSessionRef.current = null
                        applyDeformPatch({ axis }, true)
                      }}
                      style={{
                        ...neutralChipBtn(active),
                        height: 25,
                        flex: 1,
                        fontSize: 11.5,
                        fontWeight: 700,
                      }}
                    >
                      {axis.toUpperCase()}
                    </button>
                  )
                })}
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={subLabelStyle}>
                <span>{t("inspector.deform.taper")} (%)</span>
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <StepperNumberInput
                  className="adivi-num-input"
                  type="number"
                  aria-label={`${t("inspector.deform.taper")} (%)`}
                  step={5}
                  stepBy={5}
                  min={-95}
                  max={200}
                  value={taperInput}
                  onFocus={() => {
                    editSessionRef.current = selectedObj.id
                  }}
                  onChange={(event) => {
                    const raw = event.currentTarget.value
                    setTaperInput(raw)
                    const parsed = parseFloat(raw.replace(",", "."))
                    if (!Number.isFinite(parsed)) return
                    commitContinuous({ taper: parsed / 100 })
                  }}
                  onBlur={(event) => {
                    const parsed = parseFloat(event.currentTarget.value.replace(",", "."))
                    const pct = Number.isFinite(parsed)
                      ? Math.max(-95, Math.min(200, Math.round(parsed)))
                      : Math.round(current.taper * 100)
                    const firstInSession =
                      editSessionRef.current !== `${selectedObj.id}:active`
                    editSessionRef.current = null
                    setTaperInput(String(pct))
                    if (Math.abs(pct / 100 - current.taper) > 1e-4) {
                      applyDeformPatch({ taper: pct / 100 }, firstInSession)
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault()
                      event.currentTarget.blur()
                    }
                  }}
                  style={{ ...inp, flex: 1, minWidth: 0 }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseFloat(taperInput.replace(",", "."))
                    const pct = Number.isFinite(parsed)
                      ? Math.max(-95, Math.min(200, Math.round(parsed)))
                      : Math.round(current.taper * 100)
                    editSessionRef.current = null
                    patchObject(
                      selectedObj.id,
                      (o) => {
                        const baseParams = sanitizeDeformParams(
                          o.deform ?? DEFAULT_DEFORM_PARAMS
                        )
                        const taperOnly = applyDeformModifier(o, {
                          ...baseParams,
                          taper: pct / 100,
                          twistDeg: 0,
                        })
                        const baked = bakeDeformModifier(taperOnly)
                        if (Math.abs(baseParams.twistDeg) > 1e-3) {
                          return applyDeformModifier(baked, {
                            ...baseParams,
                            taper: 0,
                          })
                        }
                        return baked
                      },
                      true
                    )
                  }}
                  style={{
                    height: 32,
                    width: 74,
                    padding: 0,
                    borderRadius: rSm,
                    backgroundColor: accent,
                    border: `1px solid ${accentBorder}`,
                    color: "#FFFFFF",
                    fontWeight: 700,
                    fontSize: 12.5,
                    cursor: "pointer",
                    flexShrink: 0,
                  }}
                >
                  {t("inspector.deform.applyBtn")}
                </button>
              </div>
              <input
                type="range"
                aria-label={t("inspector.deform.taper")}
                min={-95}
                max={200}
                step={5}
                value={Math.max(-95, Math.min(200, Math.round(current.taper * 100)))}
                onPointerDown={() => {
                  editSessionRef.current = selectedObj.id
                }}
                onPointerUp={() => {
                  editSessionRef.current = null
                }}
                onBlur={() => {
                  editSessionRef.current = null
                }}
                onInput={(event: React.FormEvent<HTMLInputElement>) => {
                  const pct = Number(event.currentTarget.value)
                  setTaperInput(String(pct))
                  commitContinuous({ taper: pct / 100 })
                }}
                onChange={() => {}}
                style={{ width: "100%", accentColor: accent, cursor: "pointer", margin: 0 }}
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={subLabelStyle}>
                <span>{t("inspector.deform.twist")} (°)</span>
              </div>
              <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                <StepperNumberInput
                  className="adivi-num-input"
                  type="number"
                  aria-label={`${t("inspector.deform.twist")} (°)`}
                  step={5}
                  stepBy={5}
                  min={-720}
                  max={720}
                  value={twistInput}
                  onFocus={() => {
                    editSessionRef.current = selectedObj.id
                  }}
                  onChange={(event) => {
                    const raw = event.currentTarget.value
                    setTwistInput(raw)
                    const parsed = parseFloat(raw.replace(",", "."))
                    if (!Number.isFinite(parsed)) return
                    commitContinuous({ twistDeg: parsed })
                  }}
                  onBlur={(event) => {
                    const parsed = parseFloat(event.currentTarget.value.replace(",", "."))
                    const deg = Number.isFinite(parsed)
                      ? Math.max(-720, Math.min(720, Math.round(parsed)))
                      : Math.round(current.twistDeg)
                    const firstInSession =
                      editSessionRef.current !== `${selectedObj.id}:active`
                    editSessionRef.current = null
                    setTwistInput(String(deg))
                    if (Math.abs(deg - current.twistDeg) > 1e-3) {
                      applyDeformPatch({ twistDeg: deg }, firstInSession)
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault()
                      event.currentTarget.blur()
                    }
                  }}
                  style={{ ...inp, flex: 1, minWidth: 0 }}
                />
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseFloat(twistInput.replace(",", "."))
                    const deg = Number.isFinite(parsed)
                      ? Math.max(-720, Math.min(720, Math.round(parsed)))
                      : Math.round(current.twistDeg)
                    editSessionRef.current = null
                    patchObject(
                      selectedObj.id,
                      (o) => {
                        const baseParams = sanitizeDeformParams(
                          o.deform ?? DEFAULT_DEFORM_PARAMS
                        )
                        const twistOnly = applyDeformModifier(o, {
                          ...baseParams,
                          taper: 0,
                          twistDeg: deg,
                        })
                        const baked = bakeDeformModifier(twistOnly)
                        if (Math.abs(baseParams.taper) > 1e-4) {
                          return applyDeformModifier(baked, {
                            ...baseParams,
                            twistDeg: 0,
                          })
                        }
                        return baked
                      },
                      true
                    )
                  }}
                  style={{
                    height: 32,
                    width: 74,
                    padding: 0,
                    borderRadius: rSm,
                    backgroundColor: accent,
                    border: `1px solid ${accentBorder}`,
                    color: "#FFFFFF",
                    fontWeight: 700,
                    fontSize: 12.5,
                    cursor: "pointer",
                    flexShrink: 0,
                  }}
                >
                  {t("inspector.deform.applyBtn")}
                </button>
              </div>
              <input
                type="range"
                aria-label={t("inspector.deform.twist")}
                min={-360}
                max={360}
                step={5}
                value={Math.max(-360, Math.min(360, Math.round(current.twistDeg)))}
                onPointerDown={() => {
                  editSessionRef.current = selectedObj.id
                }}
                onPointerUp={() => {
                  editSessionRef.current = null
                }}
                onBlur={() => {
                  editSessionRef.current = null
                }}
                onInput={(event: React.FormEvent<HTMLInputElement>) => {
                  const deg = Number(event.currentTarget.value)
                  setTwistInput(String(deg))
                  commitContinuous({ twistDeg: deg })
                }}
                onChange={() => {}}
                style={{ width: "100%", accentColor: accent, cursor: "pointer", margin: 0 }}
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <span style={subLabelStyle}>{t("inspector.deform.zone")} (%)</span>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 10, color: "#64748B" }}>
                    {t("inspector.deform.zoneMin")}
                  </span>
                  <StepperNumberInput
                    className="adivi-num-input"
                    type="number"
                    aria-label={t("inspector.deform.zoneMin")}
                    step={5}
                    stepBy={5}
                    min={0}
                    max={100}
                    value={minInput}
                    onFocus={() => {
                      editSessionRef.current = selectedObj.id
                    }}
                    onChange={(event) => {
                      const raw = event.currentTarget.value
                      setMinInput(raw)
                      const parsed = parseFloat(raw.replace(",", "."))
                      if (!Number.isFinite(parsed)) return
                      const clamped = Math.max(0, Math.min(100, parsed)) / 100
                      const nextMax = Math.max(clamped, current.rangeMax)
                      if (nextMax !== current.rangeMax) {
                        setMaxInput(Math.round(nextMax * 100).toString())
                      }
                      commitContinuous({ rangeMin: clamped, rangeMax: nextMax })
                    }}
                    onBlur={(event) => {
                      const parsed = parseFloat(event.currentTarget.value.replace(",", "."))
                      const pct = Number.isFinite(parsed)
                        ? Math.max(0, Math.min(100, Math.round(parsed)))
                        : Math.round(current.rangeMin * 100)
                      const nextMin = pct / 100
                      const nextMax = Math.max(nextMin, current.rangeMax)
                      const firstInSession =
                        editSessionRef.current !== `${selectedObj.id}:active`
                      editSessionRef.current = null
                      setMinInput(String(pct))
                      setMaxInput(Math.round(nextMax * 100).toString())
                      if (Math.abs(nextMin - current.rangeMin) > 1e-4) {
                        applyDeformPatch(
                          { rangeMin: nextMin, rangeMax: nextMax },
                          firstInSession
                        )
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault()
                        event.currentTarget.blur()
                      }
                    }}
                    style={inp}
                  />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <span style={{ fontSize: 10, color: "#64748B" }}>
                    {t("inspector.deform.zoneMax")}
                  </span>
                  <StepperNumberInput
                    className="adivi-num-input"
                    type="number"
                    aria-label={t("inspector.deform.zoneMax")}
                    step={5}
                    stepBy={5}
                    min={0}
                    max={100}
                    value={maxInput}
                    onFocus={() => {
                      editSessionRef.current = selectedObj.id
                    }}
                    onChange={(event) => {
                      const raw = event.currentTarget.value
                      setMaxInput(raw)
                      const parsed = parseFloat(raw.replace(",", "."))
                      if (!Number.isFinite(parsed)) return
                      const clamped = Math.max(0, Math.min(100, parsed)) / 100
                      const nextMin = Math.min(clamped, current.rangeMin)
                      if (nextMin !== current.rangeMin) {
                        setMinInput(Math.round(nextMin * 100).toString())
                      }
                      commitContinuous({ rangeMin: nextMin, rangeMax: clamped })
                    }}
                    onBlur={(event) => {
                      const parsed = parseFloat(event.currentTarget.value.replace(",", "."))
                      const pct = Number.isFinite(parsed)
                        ? Math.max(0, Math.min(100, Math.round(parsed)))
                        : Math.round(current.rangeMax * 100)
                      const nextMax = pct / 100
                      const nextMin = Math.min(nextMax, current.rangeMin)
                      const firstInSession =
                        editSessionRef.current !== `${selectedObj.id}:active`
                      editSessionRef.current = null
                      setMaxInput(String(pct))
                      setMinInput(Math.round(nextMin * 100).toString())
                      if (Math.abs(nextMax - current.rangeMax) > 1e-4) {
                        applyDeformPatch(
                          { rangeMin: nextMin, rangeMax: nextMax },
                          firstInSession
                        )
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault()
                        event.currentTarget.blur()
                      }
                    }}
                    style={inp}
                  />
                </div>
              </div>
            </div>

          </>
        )}
      </div>
    </>
  )
}
