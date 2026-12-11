import * as React from "react"
import { SceneObject } from "../../types/editor"
import { fmt } from "../../utils/format"
import { SNAP_ROTATION_DEG_STEP } from "../../utils/transformSnap"
import { inp, lbl } from "../../styles/uiStyles"
import { getTransformHome } from "../../utils/transformHome"
import { StepperNumberInput } from "../StepperNumberInput"
import {
  TransformSectionActions,
  axisInk,
  sectionHead,
  sectionTitle,
} from "./shared"

export interface RotationSectionProps {
  selectedObj: SceneObject
  rotInputs: { x: string; y: string; z: string }
  setRotInputs: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  isRotModified: boolean
  onAcceptRot: () => void
  commitRotAxis: (ax: "x" | "y" | "z", raw: string) => void
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function RotationSection({
  selectedObj,
  rotInputs,
  setRotInputs,
  isRotModified,
  onAcceptRot,
  commitRotAxis,
  patchObject,
}: RotationSectionProps) {
  return (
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
          acceptTitle="Apply rotation and reset to X=0°, Y=0°, Z=0°"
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
            <StepperNumberInput
              className="adivi-num-input"
              type="number"
              data-transform-kind="rotation"
              data-transform-axis={ax}
              stepBy={SNAP_ROTATION_DEG_STEP}
              step={SNAP_ROTATION_DEG_STEP}
              value={rotInputs[ax]}
              onChange={(e) => {
                const raw = e.target.value
                const num = parseFloat(raw.replace(",", "."))
                setRotInputs((p) => ({
                  ...p,
                  [ax]: Number.isFinite(num) ? fmt(num) : raw,
                }))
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
  )
}
