import * as React from "react"
import { LengthUnit, ScaleDimUnit, SceneObject } from "../../types/editor"
import { fmtTransform } from "../../utils/format"
import {
  lengthToDisplay,
  scaleFactorFromDisplay,
  scaleSizeToDisplay,
} from "../../utils/dimUnits"
import { inp, lbl } from "../../styles/uiStyles"
import { getTransformHome } from "../../utils/transformHome"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import {
  TransformSectionActions,
  axisInk,
  miniChip,
  sectionHead,
  sectionTitle,
} from "./shared"

export interface ScaleSectionProps {
  selectedObj: SceneObject
  lockProp: boolean
  setLockProp: React.Dispatch<React.SetStateAction<boolean>>
  accentBorder: string
  isScaleModified: boolean
  onAcceptScale: () => void
  scaleUnit: ScaleDimUnit
  setScaleUnit: React.Dispatch<React.SetStateAction<ScaleDimUnit>>
  setLengthUnit: React.Dispatch<React.SetStateAction<LengthUnit>>
  scaleBaseDim: SceneObject["baseDim"]
  dimInputs: { x: string; y: string; z: string }
  setDimInputs: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  getScaleEditStart: () => SceneObject["scale"]
  scaleEditStartRef: React.MutableRefObject<{
    objectId: string
    scale: { sx: number; sy: number; sz: number }
  } | null>
  fineScaleCommitRef: React.MutableRefObject<boolean>
  commitScaleAxis: (ax: "x" | "y" | "z", raw: string, fine: boolean) => void
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function ScaleSection({
  selectedObj,
  lockProp,
  setLockProp,
  accentBorder,
  isScaleModified,
  onAcceptScale,
  scaleUnit,
  setScaleUnit,
  setLengthUnit,
  scaleBaseDim,
  dimInputs,
  setDimInputs,
  getScaleEditStart,
  scaleEditStartRef,
  fineScaleCommitRef,
  commitScaleAxis,
  patchObject,
}: ScaleSectionProps) {
  return (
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
          acceptTitle="Apply scale and reset to 100%"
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
            <StepperNumberInput
              className="adivi-num-input"
              type="number"
              data-transform-kind="scale"
              data-transform-axis={ax}
              stepBy={
                scaleUnit === "%"
                  ? scaleBaseDim[ax] > 0
                    ? (0.05 / scaleBaseDim[ax]) * 100
                    : 1
                  : lengthToDisplay(0.05, scaleUnit)
              }
              step={
                scaleUnit === "%"
                  ? scaleBaseDim[ax] > 0
                    ? (0.05 / scaleBaseDim[ax]) * 100
                    : "any"
                  : lengthToDisplay(0.05, scaleUnit)
              }
              value={dimInputs[ax]}
              onChange={(e) => {
                const raw = e.target.value
                const num = parseFloat(raw)
                const k = `s${ax}` as "sx" | "sy" | "sz"
                if (!lockProp || isNaN(num) || num <= 0) {
                  setDimInputs((p) => ({
                    ...p,
                    [ax]: raw,
                  }))
                  if (!isNaN(num) && num > 0) {
                    const s = scaleFactorFromDisplay(
                      num,
                      scaleBaseDim[ax],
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
                  const targetScale = scaleFactorFromDisplay(
                    num,
                    scaleBaseDim[ax],
                    scaleUnit
                  )
                  const startScale = getScaleEditStart()
                  const factor = targetScale / startScale[k]
                  const nextScale = {
                    sx: startScale.sx * factor,
                    sy: startScale.sy * factor,
                    sz: startScale.sz * factor,
                  }
                  setDimInputs({
                    x:
                      ax === "x"
                        ? raw
                        : fmtTransform(
                            scaleSizeToDisplay(
                              scaleBaseDim.x * nextScale.sx,
                              scaleBaseDim.x,
                              scaleUnit
                            )
                          ),
                    y:
                      ax === "y"
                        ? raw
                        : fmtTransform(
                            scaleSizeToDisplay(
                              scaleBaseDim.y * nextScale.sy,
                              scaleBaseDim.y,
                              scaleUnit
                            )
                          ),
                    z:
                      ax === "z"
                        ? raw
                        : fmtTransform(
                            scaleSizeToDisplay(
                              scaleBaseDim.z * nextScale.sz,
                              scaleBaseDim.z,
                              scaleUnit
                            )
                          ),
                  })
                  patchObject(
                    selectedObj.id,
                    (o) => ({
                      ...o,
                      scale: nextScale,
                    }),
                    false
                  )
                }
              }}
              onFocus={() => {
                scaleEditStartRef.current = {
                  objectId: selectedObj.id,
                  scale: { ...selectedObj.scale },
                }
                fineScaleCommitRef.current = false
              }}
              onBlur={(e) => {
                commitScaleAxis(
                  ax,
                  e.currentTarget.value,
                  fineScaleCommitRef.current
                )
                fineScaleCommitRef.current = false
                scaleEditStartRef.current = null
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  fineScaleCommitRef.current = e.altKey || e.ctrlKey
                  e.currentTarget.blur()
                }
              }}
              style={inp}
            />
          </label>
        ))}
      </div>
    </div>
  )
}
