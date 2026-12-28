import * as React from "react"
import * as THREE from "three"
import { SceneObject } from "../../types/editor"
import { fmt } from "../../utils/format"
import { SNAP_ROTATION_DEG_STEP, wrapRotationDegrees } from "../../utils/transformSnap"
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

export interface RotationSectionProps {
  selectedObj: SceneObject
  hideTopBorder?: boolean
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

export function rotateObjectAroundCenter(
  o: SceneObject,
  nextRot: SceneObject["rot"]
): SceneObject {
  const geom = o.geometry
  if (!geom) return { ...o, rot: nextRot }
  if (!geom.boundingBox) geom.computeBoundingBox()
  const bb = geom.boundingBox
  if (!bb || bb.isEmpty()) return { ...o, rot: nextRot }
  const c = bb.getCenter(new THREE.Vector3())
  c.set(c.x * o.scale.sx, c.y * o.scale.sy, c.z * o.scale.sz)
  const qOld = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(o.rot.x),
      THREE.MathUtils.degToRad(o.rot.y),
      THREE.MathUtils.degToRad(o.rot.z),
      "ZYX"
    )
  )
  const qNew = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(nextRot.x),
      THREE.MathUtils.degToRad(nextRot.y),
      THREE.MathUtils.degToRad(nextRot.z),
      "ZYX"
    )
  )
  const offsetMm = c.clone().applyQuaternion(qOld).sub(c.clone().applyQuaternion(qNew))
  return {
    ...o,
    pos: {
      x: o.pos.x + offsetMm.x / 10,
      y: o.pos.y + offsetMm.y / 10,
      z: o.pos.z + offsetMm.z / 10,
    },
    rot: nextRot,
  }
}

export function RotationSection({
  selectedObj,
  rotInputs,
  setRotInputs,
  isRotModified,
  onAcceptRot,
  commitRotAxis,
  patchObject,
  hideTopBorder = false,
}: RotationSectionProps) {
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
        <span style={sectionTitle}>{t("inspector.rot.title")}</span>
        <TransformSectionActions
          modified={isRotModified}
          acceptTitle={t("inspector.rot.accept")}
          onAccept={onAcceptRot}
          resetTitle={t("inspector.rot.reset")}
          onReset={() =>
            patchObject(selectedObj.id, (o) =>
              rotateObjectAroundCenter(o, { ...getTransformHome(o).rot })
            )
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
              className="addhole-num-input"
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
                if (Number.isFinite(num)) {
                  patchObject(
                    selectedObj.id,
                    (o) =>
                      rotateObjectAroundCenter(o, {
                        ...o.rot,
                        [ax]: wrapRotationDegrees(num),
                      }),
                    false
                  )
                }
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
