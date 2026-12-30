import * as THREE from "three"
import type { ToolMode } from "../../types/editor"

export interface KeyboardAxisConfig {
  dragAxis: string
  moveAxis: THREE.Vector3 | null
  movePlane: { normal: THREE.Vector3; axisA: THREE.Vector3; axisB: THREE.Vector3 } | null
  rotBasis: { axis: THREE.Vector3; xDir: THREE.Vector3; yDir: THREE.Vector3 } | null
  scaleSign: THREE.Vector3 | null
  normal: THREE.Vector3
  guideDir: THREE.Vector3 | null
  guideColor: string
}

const AXES = {
  x: new THREE.Vector3(1, 0, 0),
  y: new THREE.Vector3(0, 1, 0),
  z: new THREE.Vector3(0, 0, 1),
}

const AXIS_COLORS: Record<"x" | "y" | "z", string> = {
  x: "#EF4444",
  y: "#22C55E",
  z: "#3B82F6",
}

const PLANE_PAIRS: Record<"x" | "y" | "z", { code: string; a: "x" | "y" | "z"; b: "x" | "y" | "z" }> = {
  x: { code: "yz", a: "y", b: "z" },
  y: { code: "xz", a: "x", b: "z" },
  z: { code: "xy", a: "x", b: "y" },
}

function planeAlongAxis(camPos: THREE.Vector3, origin: THREE.Vector3, dir: THREE.Vector3) {
  const toCam = camPos.clone().sub(origin)
  const n = toCam.clone().addScaledVector(dir, -toCam.dot(dir))
  if (n.lengthSq() < 1e-6) {
    n.crossVectors(dir, Math.abs(dir.z) < 0.85 ? AXES.z : AXES.x)
  }
  return n.lengthSq() < 1e-6 ? AXES.y.clone() : n.normalize()
}

export function resolveKeyboardAxisConfig(
  toolMode: ToolMode | undefined,
  axisKey: "x" | "y" | "z",
  planeExclude: boolean,
  pivot: THREE.Vector3,
  camPos: THREE.Vector3,
  frameQuat?: THREE.Quaternion
): KeyboardAxisConfig | null {
  if (toolMode !== "move" && toolMode !== "rotate" && toolMode !== "scale" && toolMode !== "transform") {
    return null
  }
  const isRotate = toolMode === "rotate"
  const isScale = toolMode === "scale"
  if (isRotate && planeExclude) return null

  const axisVec = AXES[axisKey].clone()
  const pair = PLANE_PAIRS[axisKey]
  const guideColor = AXIS_COLORS[axisKey]

  if (isRotate) {
    const rotBasis =
      axisKey === "x"
        ? { axis: AXES.x.clone(), xDir: AXES.y.clone(), yDir: AXES.z.clone() }
        : axisKey === "y"
          ? { axis: AXES.y.clone(), xDir: AXES.z.clone(), yDir: AXES.x.clone() }
          : { axis: AXES.z.clone(), xDir: AXES.x.clone(), yDir: AXES.y.clone() }
    return {
      dragAxis: `r${axisKey}`,
      moveAxis: null,
      movePlane: null,
      rotBasis,
      scaleSign: null,
      normal: rotBasis.axis,
      guideDir: rotBasis.axis.clone(),
      guideColor,
    }
  }

  if (isScale) {
    const scaleAxisVec = frameQuat
      ? axisVec.clone().applyQuaternion(frameQuat).normalize()
      : axisVec.clone()
    const scaleSign = planeExclude
      ? new THREE.Vector3(1 - axisVec.x, 1 - axisVec.y, 1 - axisVec.z)
      : axisVec.clone()
    return {
      dragAxis: planeExclude ? `s${pair.code}` : `s${axisKey}`,
      moveAxis: null,
      movePlane: null,
      rotBasis: null,
      scaleSign,
      normal: planeExclude ? scaleAxisVec : planeAlongAxis(camPos, pivot, scaleAxisVec),
      guideDir: planeExclude ? null : scaleAxisVec,
      guideColor,
    }
  }

  if (planeExclude) {
    const movePlane = {
      normal: axisVec,
      axisA: AXES[pair.a].clone(),
      axisB: AXES[pair.b].clone(),
    }
    return {
      dragAxis: `m${pair.code}`,
      moveAxis: null,
      movePlane,
      rotBasis: null,
      scaleSign: null,
      normal: movePlane.normal,
      guideDir: null,
      guideColor,
    }
  }

  return {
    dragAxis: `m${axisKey}`,
    moveAxis: axisVec,
    movePlane: null,
    rotBasis: null,
    scaleSign: null,
    normal: planeAlongAxis(camPos, pivot, axisVec),
    guideDir: axisVec.clone(),
    guideColor,
  }
}
