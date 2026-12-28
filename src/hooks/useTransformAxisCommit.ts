import * as React from "react"
import { LengthUnit, ScaleDimUnit, SceneObject } from "../types/editor"
import {
  lengthFromDisplay,
  lengthToDisplay,
  scaleSizeToDisplay,
} from "../utils/dimUnits"
import { fmt, fmtTransform } from "../utils/format"
import {
  snapCm,
  snapPositiveCm,
  wrapRotationDegrees,
} from "../utils/transformSnap"
import { rotateObjectAroundCenter } from "../components/inspector/RotationSection"

export interface UseTransformAxisCommitOptions {
  selectedObj: SceneObject
  scaleBaseDim: SceneObject["baseDim"]
  scaleUnit: ScaleDimUnit
  lengthUnit: LengthUnit
  snapEnabled: boolean
  snapStepMm: number
  lockProp: boolean
  setDimInputs: React.Dispatch<
    React.SetStateAction<{ x: string; y: string; z: string }>
  >
  setPosInputs: React.Dispatch<
    React.SetStateAction<{ x: string; y: string; z: string }>
  >
  setRotInputs: React.Dispatch<
    React.SetStateAction<{ x: string; y: string; z: string }>
  >
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function useTransformAxisCommit({
  selectedObj,
  scaleBaseDim,
  scaleUnit,
  lengthUnit,
  snapEnabled,
  snapStepMm,
  lockProp,
  setDimInputs,
  setPosInputs,
  setRotInputs,
  patchObject,
}: UseTransformAxisCommitOptions) {
  const scaleEditStartRef = React.useRef<{
    objectId: string
    scale: SceneObject["scale"]
  } | null>(null)
  const fineScaleCommitRef = React.useRef(false)
  const finePosCommitRef = React.useRef(false)

  const getScaleEditStart = () => {
    if (scaleEditStartRef.current?.objectId === selectedObj.id) {
      return scaleEditStartRef.current.scale
    }
    const scale = { ...selectedObj.scale }
    scaleEditStartRef.current = { objectId: selectedObj.id, scale }
    return scale
  }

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
        ? (num / 100) * scaleBaseDim[ax]
        : lengthFromDisplay(num, scaleUnit)
    const snappedCm =
      fine || !snapEnabled ? sizeCm : snapPositiveCm(sizeCm, snapStepMm / 10)
    const targetScale = snappedCm / scaleBaseDim[ax]
    if (lockProp) {
      const startScale = getScaleEditStart()
      const factor = targetScale / startScale[k]
      const nextScale = {
        sx: startScale.sx * factor,
        sy: startScale.sy * factor,
        sz: startScale.sz * factor,
      }
      setDimInputs({
        x: fmtTransform(
          scaleSizeToDisplay(scaleBaseDim.x * nextScale.sx, scaleBaseDim.x, scaleUnit)
        ),
        y: fmtTransform(
          scaleSizeToDisplay(scaleBaseDim.y * nextScale.sy, scaleBaseDim.y, scaleUnit)
        ),
        z: fmtTransform(
          scaleSizeToDisplay(scaleBaseDim.z * nextScale.sz, scaleBaseDim.z, scaleUnit)
        ),
      })
      patchObject(selectedObj.id, (o) => ({
        ...o,
        scale: nextScale,
      }))
    } else {
      setDimInputs((p) => ({
        ...p,
        [ax]: fmtTransform(
          scaleSizeToDisplay(
            scaleBaseDim[ax] * targetScale,
            scaleBaseDim[ax],
            scaleUnit
          )
        ),
      }))
      patchObject(selectedObj.id, (o) => ({
        ...o,
        scale: { ...o.scale, [k]: targetScale },
      }))
    }
  }

  const commitPosAxis = (ax: "x" | "y" | "z", raw: string, fine: boolean) => {
    const num = parseFloat(raw.replace(",", "."))
    if (!Number.isFinite(num)) return
    const cm = lengthFromDisplay(num, lengthUnit)
    const snapped = fine || !snapEnabled ? cm : snapCm(cm, snapStepMm / 10)
    setPosInputs((p) => ({
      ...p,
      [ax]: fmtTransform(lengthToDisplay(snapped, lengthUnit)),
    }))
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
    patchObject(selectedObj.id, (o) =>
      rotateObjectAroundCenter(o, { ...o.rot, [ax]: rotation })
    )
  }

  return {
    scaleEditStartRef,
    fineScaleCommitRef,
    finePosCommitRef,
    getScaleEditStart,
    commitScaleAxis,
    commitPosAxis,
    commitRotAxis,
  }
}
