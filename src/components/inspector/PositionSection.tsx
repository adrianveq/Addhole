import * as React from "react"
import { LengthUnit, SceneObject, Vec3 } from "../../types/editor"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import { inp, lbl } from "../../styles/uiStyles"
import { getTransformHome } from "../../utils/transformHome"
import { StepperNumberInput } from "../StepperNumberInput"
import {
  TransformSectionActions,
  axisInk,
  sectionHead,
  sectionTitle,
} from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface PositionSectionProps {
  selectedObj: SceneObject
  lengthUnit: LengthUnit
  posInputs: { x: string; y: string; z: string }
  setPosInputs: React.Dispatch<React.SetStateAction<{ x: string; y: string; z: string }>>
  isPosModified: boolean
  onAcceptPos: () => void
  commitPosAxis: (ax: "x" | "y" | "z", raw: string, fine: boolean) => void
  finePosCommitRef: React.MutableRefObject<boolean>
  hideTopBorder?: boolean
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function PositionSection({
  selectedObj,
  lengthUnit,
  posInputs,
  setPosInputs,
  isPosModified,
  onAcceptPos,
  commitPosAxis,
  finePosCommitRef,
  hideTopBorder = false,
  patchObject,
}: PositionSectionProps) {
  const t = useT()
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        ...(hideTopBorder
          ? {}
          : {
              paddingTop: 10,
              borderTop: "1px solid rgba(255,255,255,0.12)",
            }),
      }}
    >
      <div style={sectionHead}>
        <span style={sectionTitle}>{t("inspector.pos.title")}</span>
        <TransformSectionActions
          modified={isPosModified}
          acceptTitle={t("inspector.pos.accept")}
          onAccept={onAcceptPos}
          resetTitle={t("inspector.pos.reset")}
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
            <StepperNumberInput
              decimals={2}
              className="addhole-num-input"
              type="number"
              data-transform-kind="position"
              data-transform-axis={ax}
              stepBy={lengthToDisplay(0.05, lengthUnit)}
              step={lengthToDisplay(0.05, lengthUnit)}
              value={posInputs[ax]}
              onChange={(e) => {
                const raw = e.target.value
                const num = parseFloat(raw)
                setPosInputs((p) => ({
                  ...p,
                  [ax]: raw,
                }))
                if (!isNaN(num)) {
                  patchObject(
                    selectedObj.id,
                    (o) => ({
                      ...o,
                      pos: {
                        ...o.pos,
                        [ax]: lengthFromDisplay(num, lengthUnit),
                      } as Vec3,
                    }),
                    false
                  )
                }
              }}
              onBlur={(e) => {
                commitPosAxis(
                  ax,
                  e.currentTarget.value,
                  finePosCommitRef.current
                )
                finePosCommitRef.current = false
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  finePosCommitRef.current = e.altKey || e.ctrlKey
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
