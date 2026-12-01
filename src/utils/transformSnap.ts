/** 0.5 mm steps; position & scale size inputs use centimetres (0.05 cm). */
export const SNAP_CM_STEP = 0.05
export const SNAP_ROTATION_DEG_STEP = 5
export const ROTATION_PERIOD_DEG = 360
/** Rotation drag snap while Shift is held. */
export const SNAP_ROTATION_SHIFT_DEG_STEP = 15

/** @deprecated alias — scale UI is in cm, not unitless factors */
export const SNAP_SCALE_STEP = SNAP_CM_STEP
export const SNAP_POSITION_CM_STEP = SNAP_CM_STEP

function decimalsForStep(step: number) {
  for (let decimals = 0; decimals <= 6; decimals += 1) {
    const scaled = step * 10 ** decimals
    if (Math.abs(scaled - Math.round(scaled)) < 1e-8) return decimals
  }
  return 6
}

export function snapToStep(value: number, step: number): number {
  if (!Number.isFinite(value) || !Number.isFinite(step) || step <= 0) return value
  const snapped = Math.round(value / step) * step
  const places = decimalsForStep(step)
  return places ? Number(snapped.toFixed(places)) : snapped
}

/** Snap a length in centimetres (position or mesh size). */
export const snapCm = (v: number, stepCm = SNAP_CM_STEP) =>
  snapToStep(v, stepCm)

export function snapPositiveCm(value: number, stepCm = SNAP_CM_STEP) {
  if (!Number.isFinite(stepCm) || stepCm <= 0 || value <= 0) return value
  return Math.max(stepCm, snapCm(value, stepCm))
}

export const snapPositionCm = snapCm

export const snapRotationDeg = (v: number) => snapToStep(v, SNAP_ROTATION_DEG_STEP)

export function wrapRotationDegrees(value: number) {
  if (!Number.isFinite(value)) return value
  const wrapped = value % ROTATION_PERIOD_DEG
  if (wrapped === 0 && value > 0) return ROTATION_PERIOD_DEG
  if (wrapped === 0 && value < 0) return -ROTATION_PERIOD_DEG
  return wrapped
}

/** After position drag: `startCm + deltaCm`, snapped once to the grid. */
export function snapDragPositionCm(
  startCm: number,
  deltaCm: number,
  enabled: boolean,
  stepCm = SNAP_CM_STEP
) {
  const target = startCm + deltaCm
  return enabled ? snapToStep(target, stepCm) : target
}

/** After scale drag: `startSizeCm * factor`, snapped once on the cm size. */
export function snapDragSizeCm(
  startSizeCm: number,
  factor: number,
  enabled: boolean,
  stepCm = SNAP_CM_STEP
) {
  const target = startSizeCm * factor
  return enabled ? snapPositiveCm(target, stepCm) : target
}

/** Total rotation delta from drag start; snap in {@link stepDeg} steps when enabled. */
export function snapRotationDeltaDeg(
  rawDeltaDeg: number,
  enabled: boolean,
  stepDeg = SNAP_ROTATION_DEG_STEP
) {
  if (!enabled) return rawDeltaDeg
  return Math.round(rawDeltaDeg / stepDeg) * stepDeg
}

/** Snap policy for rotation drags (Shift → 15°, otherwise default grid when snapping is on). */
export function rotationDragSnap(
  e: Pick<PointerEvent, "shiftKey" | "ctrlKey" | "altKey" | "metaKey">
) {
  if (e.shiftKey) {
    return { enabled: true, stepDeg: SNAP_ROTATION_SHIFT_DEG_STEP }
  }
  const enabled = gizmoSnapEnabled(e)
  return { enabled, stepDeg: SNAP_ROTATION_DEG_STEP }
}

export function gizmoSnapEnabled(
  e: Pick<PointerEvent, "ctrlKey" | "altKey" | "metaKey">
) {
  return !(e.ctrlKey || e.altKey || e.metaKey)
}

/** Position and scale share one configurable snap step; modifiers temporarily disable it. */
export function positionDragSnap(
  e: Pick<PointerEvent, "ctrlKey" | "altKey" | "metaKey">,
  snapEnabled = true,
  stepCm = SNAP_CM_STEP
) {
  if (!snapEnabled || !gizmoSnapEnabled(e)) {
    return { enabled: false, stepCm }
  }
  return { enabled: true, stepCm }
}