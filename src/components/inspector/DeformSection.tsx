import * as React from "react"
import * as THREE from "three"
import {
  DEFAULT_DEFORM_PARAMS,
  DeformAxis,
  DeformCurve,
  DeformMode,
  DeformParams,
  LengthUnit,
  SceneObject,
} from "../../types/editor"
import { fmt } from "../../utils/format"
import { lengthFromDisplay, lengthToDisplay } from "../../utils/dimUnits"
import {
  applyDeformModifier,
  bakeDeformModifier,
  baseDimCmFromGeometry,
  hasActiveDeform,
  sanitizeDeformParams,
} from "../../three/geometryOps"
import {
  applyDeformWithStack,
  COMPLEX_STACK_TRI_THRESHOLD,
  getStageInputGeometry,
  hasActiveHollow,
} from "../../three/modifierStack"
import {
  HollowStackNotice,
  useAsyncHollowRecalc,
} from "../../hooks/useAsyncHollowRecalc"
import { neutralChipBtn } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { RESET_ORANGE, miniChip } from "./shared"
import { DeformParamControl } from "./DeformParamControl"
import { DeformAxisModeControls } from "./DeformAxisModeControls"
import { DeformHeightControl } from "./DeformHeightControl"
import { useT } from "../../i18n/LanguageContext"

export interface DeformSectionProps {
  selectedObj: SceneObject
  isSingleMeshSelected: boolean
  lengthUnit: LengthUnit
  rSm: number
  accent: string
  accentBorder: string
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

type DeformTab = "taper" | "twist" | "bend"

const HEIGHT_STEP_MM = 0.5
const HEIGHT_MIN_MM = 0.5

function computeHeightSliderMax(baseMm: number, currMm: number) {
  return Math.max(
    100,
    Math.ceil((baseMm * 3) / 10) * 10,
    Math.ceil((currMm * 1.25) / 10) * 10
  )
}

export const DeformSection = React.memo(function DeformSection({
  selectedObj,
  isSingleMeshSelected,
  lengthUnit,
  rSm,
  accent,
  accentBorder,
  patchObject,
}: DeformSectionProps) {
  const t = useT()
  const [activeTab, setActiveTab] = React.useState<DeformTab>("taper")
  const editSessionRef = React.useRef<string | null>(null)
  const debounceTimerRef = React.useRef<number | null>(null)
  const pendingPatchRef = React.useRef<Partial<DeformParams> | null>(null)
  const heightRafRef = React.useRef<number | null>(null)
  const pendingHeightMmRef = React.useRef<number | null>(null)
  const deformRafRef = React.useRef<number | null>(null)
  const pendingContinuousRef = React.useRef<Partial<DeformParams> | null>(null)

  const current = sanitizeDeformParams(selectedObj.deform ?? DEFAULT_DEFORM_PARAMS)
  const baseGeo = getStageInputGeometry(selectedObj, "deform")
  const triCount = baseGeo.index
    ? baseGeo.index.count / 3
    : (baseGeo.attributes.position?.count ?? 0) / 3
  const isHeavyModel = triCount > COMPLEX_STACK_TRI_THRESHOLD
  const [stackNotice, setStackNotice] = React.useState<HollowStackNotice>(null)
  React.useEffect(() => {
    setStackNotice(null)
  }, [selectedObj.id])
  const { runHollowAsync, cancelHollowAsync } = useAsyncHollowRecalc({
    objectId: selectedObj.id,
    patchObject,
    setNotice: setStackNotice,
  })

  const clearPendingDebounce = React.useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current)
      debounceTimerRef.current = null
    }
    pendingPatchRef.current = null
  }, [])

  const [taperInput, setTaperInput] = React.useState(() =>
    Math.round(current.taper * 100).toString()
  )
  const [twistInput, setTwistInput] = React.useState(() =>
    Math.round(current.twistDeg).toString()
  )
  const [bendInput, setBendInput] = React.useState(() =>
    Math.round(current.bendDeg ?? 0).toString()
  )

  const baseHeightMm = Math.max(0.1, selectedObj.baseDim.z * 10)
  const currentHeightMm = Math.max(
    0.1,
    selectedObj.baseDim.z * Math.abs(selectedObj.scale.sz) * 10
  )
  const [heightSliderMaxMm, setHeightSliderMaxMm] = React.useState(() =>
    computeHeightSliderMax(baseHeightMm, currentHeightMm)
  )
  const [heightInput, setHeightInput] = React.useState(() =>
    fmt(lengthToDisplay(currentHeightMm / 10, lengthUnit))
  )

  React.useEffect(() => {
    if (editSessionRef.current === `${selectedObj.id}:height-active`) return
    setHeightInput(fmt(lengthToDisplay(currentHeightMm / 10, lengthUnit)))
    setHeightSliderMaxMm(computeHeightSliderMax(baseHeightMm, currentHeightMm))
  }, [selectedObj.id, baseHeightMm, currentHeightMm, lengthUnit])

  const activeAxisKey: "taperAxis" | "twistAxis" | "bendAxis" =
    activeTab === "taper"
      ? "taperAxis"
      : activeTab === "twist"
        ? "twistAxis"
        : "bendAxis"
  const activeAxis: DeformAxis = current[activeAxisKey] ?? current.axis
  const activeModeKey: "taperMode" | "twistMode" | "bendMode" =
    activeTab === "taper"
      ? "taperMode"
      : activeTab === "twist"
        ? "twistMode"
        : "bendMode"
  const activeMode: DeformMode =
    current[activeModeKey] ?? (activeTab === "bend" ? "both" : "top")
  const activeTaperCurve: DeformCurve =
    current.taperCurve === "linear" || current.taperCurve === "smooth"
      ? current.taperCurve
      : activeMode === "middle"
        ? "smooth"
        : "linear"
  const activeMinKey: "taperRangeMin" | "twistRangeMin" | "bendRangeMin" =
    activeTab === "taper"
      ? "taperRangeMin"
      : activeTab === "twist"
        ? "twistRangeMin"
        : "bendRangeMin"
  const activeMaxKey: "taperRangeMax" | "twistRangeMax" | "bendRangeMax" =
    activeTab === "taper"
      ? "taperRangeMax"
      : activeTab === "twist"
        ? "twistRangeMax"
        : "bendRangeMax"
  const activeRangeMin = current[activeMinKey] ?? current.rangeMin
  const activeRangeMax = current[activeMaxKey] ?? current.rangeMax

  const [minInput, setMinInput] = React.useState(() =>
    Math.round(activeRangeMin * 100).toString()
  )
  const [maxInput, setMaxInput] = React.useState(() =>
    Math.round(activeRangeMax * 100).toString()
  )

  React.useEffect(() => {
    editSessionRef.current = null
  }, [selectedObj.id])

  React.useEffect(() => {
    if (
      editSessionRef.current === selectedObj.id ||
      editSessionRef.current === `${selectedObj.id}:active`
    ) {
      return
    }
    const p = sanitizeDeformParams(selectedObj.deform ?? DEFAULT_DEFORM_PARAMS)
    setTaperInput(Math.round(p.taper * 100).toString())
    setTwistInput(Math.round(p.twistDeg).toString())
    setBendInput(Math.round(p.bendDeg ?? 0).toString())
    const rMin =
      activeTab === "taper"
        ? p.taperRangeMin ?? p.rangeMin
        : activeTab === "twist"
          ? p.twistRangeMin ?? p.rangeMin
          : p.bendRangeMin ?? p.rangeMin
    const rMax =
      activeTab === "taper"
        ? p.taperRangeMax ?? p.rangeMax
        : activeTab === "twist"
          ? p.twistRangeMax ?? p.rangeMax
          : p.bendRangeMax ?? p.rangeMax
    setMinInput(Math.round(rMin * 100).toString())
    setMaxInput(Math.round(rMax * 100).toString())
  }, [
    activeTab,
    selectedObj.id,
    selectedObj.deform?.axis,
    selectedObj.deform?.taperAxis,
    selectedObj.deform?.twistAxis,
    selectedObj.deform?.bendAxis,
    selectedObj.deform?.taperMode,
    selectedObj.deform?.twistMode,
    selectedObj.deform?.bendMode,
    selectedObj.deform?.taper,
    selectedObj.deform?.twistDeg,
    selectedObj.deform?.bendDeg,
    selectedObj.deform?.rangeMin,
    selectedObj.deform?.rangeMax,
    selectedObj.deform?.taperRangeMin,
    selectedObj.deform?.taperRangeMax,
    selectedObj.deform?.twistRangeMin,
    selectedObj.deform?.twistRangeMax,
    selectedObj.deform?.bendRangeMin,
    selectedObj.deform?.bendRangeMax,
  ])

  const hasTaperChange = Math.abs(current.taper) > 1e-4
  const hasTwistChange = Math.abs(current.twistDeg) > 1e-3
  const hasBendChange = Math.abs(current.bendDeg ?? 0) > 1e-3

  const deformDisabled =
    !isSingleMeshSelected ||
    Boolean(selectedObj.isAssembly) ||
    !hasActiveDeform(selectedObj.deform)
  const taperApplyDisabled =
    !isSingleMeshSelected ||
    Boolean(selectedObj.isAssembly) ||
    Math.abs(current.taper) <= 1e-4
  const twistApplyDisabled =
    !isSingleMeshSelected ||
    Boolean(selectedObj.isAssembly) ||
    Math.abs(current.twistDeg) <= 1e-3
  const bendApplyDisabled =
    !isSingleMeshSelected ||
    Boolean(selectedObj.isAssembly) ||
    Math.abs(current.bendDeg ?? 0) <= 1e-3
  const heightResetDisabled =
    !isSingleMeshSelected ||
    Boolean(selectedObj.isAssembly) ||
    Math.abs(Math.abs(selectedObj.scale.sz) - 1) <= 1e-4

  const applyHeightMm = React.useCallback(
    (targetMm: number, recordHistory: boolean, preview = false) => {
      const clampedMm = Math.max(0.1, targetMm)
      patchObject(
        selectedObj.id,
        (o) => {
          const baseCm = Math.max(1e-4, o.baseDim.z)
          const oldSz = o.scale.sz
          const sign = oldSz < 0 ? -1 : 1
          const nextSz = sign * (clampedMm / 10 / baseCm)
          const deltaSz = nextSz - oldSz
          if (Math.abs(deltaSz) <= 1e-8) return o

          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
          const minZMm = o.geometry.boundingBox?.min.z ?? -o.baseDim.z * 5
          const deltaCm = -deltaSz * (minZMm / 10)
          const quat = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(
              THREE.MathUtils.degToRad(o.rot.x),
              THREE.MathUtils.degToRad(o.rot.y),
              THREE.MathUtils.degToRad(o.rot.z),
              "XYZ"
            )
          )
          const axisZ = new THREE.Vector3(0, 0, 1).applyQuaternion(quat)
          const nextObj: SceneObject = {
            ...o,
            pos: {
              x: o.pos.x + axisZ.x * deltaCm,
              y: o.pos.y + axisZ.y * deltaCm,
              z: o.pos.z + axisZ.z * deltaCm,
            },
            scale: { ...o.scale, sz: nextSz },
          }
          if (hasActiveDeform(o.deform) && o.deform) {
            return applyDeformWithStack(nextObj, o.deform, {
              skipHollow: true,
              preview,
            }).object
          }
          return nextObj
        },
        recordHistory
      )
    },
    [patchObject, selectedObj.id]
  )

  const flushPendingHeightRaf = React.useCallback(() => {
    if (heightRafRef.current !== null) {
      window.cancelAnimationFrame(heightRafRef.current)
      heightRafRef.current = null
    }
    const pending = pendingHeightMmRef.current
    pendingHeightMmRef.current = null
    if (pending !== null) {
      const firstInSession =
        editSessionRef.current !== `${selectedObj.id}:height-active`
      if (firstInSession) {
        editSessionRef.current = `${selectedObj.id}:height-active`
      }
      applyHeightMm(pending, firstInSession)
    }
  }, [applyHeightMm, selectedObj.id])

  const commitHeightContinuous = React.useCallback(
    (targetMm: number, throttleRaf = false) => {
      if (!throttleRaf) {
        if (heightRafRef.current !== null) {
          window.cancelAnimationFrame(heightRafRef.current)
          heightRafRef.current = null
        }
        pendingHeightMmRef.current = null
        const firstInSession =
          editSessionRef.current !== `${selectedObj.id}:height-active`
        if (firstInSession) {
          editSessionRef.current = `${selectedObj.id}:height-active`
        }
        applyHeightMm(targetMm, firstInSession)
        return
      }
      pendingHeightMmRef.current = targetMm
      if (heightRafRef.current !== null) return
      heightRafRef.current = window.requestAnimationFrame(() => {
        heightRafRef.current = null
        const next = pendingHeightMmRef.current
        pendingHeightMmRef.current = null
        if (next === null) return
        const firstInSession =
          editSessionRef.current !== `${selectedObj.id}:height-active`
        if (firstInSession) {
          editSessionRef.current = `${selectedObj.id}:height-active`
        }
        applyHeightMm(next, firstInSession, true)
      })
    },
    [applyHeightMm, selectedObj.id]
  )

  const applyDeformPatch = React.useCallback(
    (
      partial: Partial<DeformParams>,
      recordHistory: boolean,
      deferHollow = false
    ) => {
      const baseParams = sanitizeDeformParams(
        selectedObj.deform ?? DEFAULT_DEFORM_PARAMS
      )
      const res = applyDeformWithStack(
        selectedObj,
        { ...baseParams, ...partial },
        { skipHollow: true, preview: deferHollow }
      )
      patchObject(selectedObj.id, () => res.object, recordHistory)
      setStackNotice(
        res.recommendBake
          ? { text: t("inspector.stack.bakeHint"), error: false }
          : null
      )
      if (res.pendingHollowBase) {
        if (deferHollow) {
          cancelHollowAsync()
        } else {
          runHollowAsync(res.object, res.pendingHollowBase, {
            recommendBake: res.recommendBake,
          })
        }
      }
    },
    [patchObject, selectedObj, t, cancelHollowAsync, runHollowAsync]
  )

  const flushPendingDeformRaf = React.useCallback(() => {
    if (deformRafRef.current !== null) {
      window.cancelAnimationFrame(deformRafRef.current)
      deformRafRef.current = null
    }
    const patch = pendingContinuousRef.current
    pendingContinuousRef.current = null
    if (patch) {
      const firstInSession = editSessionRef.current !== `${selectedObj.id}:active`
      if (firstInSession) {
        editSessionRef.current = `${selectedObj.id}:active`
      }
      applyDeformPatch(patch, firstInSession)
    }
  }, [applyDeformPatch, selectedObj.id])

  React.useEffect(() => {
    clearPendingDebounce()
    return () => {
      clearPendingDebounce()
      if (heightRafRef.current !== null) {
        window.cancelAnimationFrame(heightRafRef.current)
        heightRafRef.current = null
      }
      pendingHeightMmRef.current = null
      if (deformRafRef.current !== null) {
        window.cancelAnimationFrame(deformRafRef.current)
        deformRafRef.current = null
      }
      pendingContinuousRef.current = null
    }
  }, [selectedObj.id, clearPendingDebounce])

  const commitContinuous = React.useCallback(
    (partial: Partial<DeformParams>, throttleRaf = false) => {
      if (!throttleRaf) {
        if (deformRafRef.current !== null) {
          window.cancelAnimationFrame(deformRafRef.current)
          deformRafRef.current = null
        }
        pendingContinuousRef.current = null
        const firstInSession = editSessionRef.current !== `${selectedObj.id}:active`
        if (firstInSession) {
          editSessionRef.current = `${selectedObj.id}:active`
        }
        applyDeformPatch(partial, firstInSession, throttleRaf)
        return
      }
      pendingContinuousRef.current = { ...pendingContinuousRef.current, ...partial }
      if (deformRafRef.current !== null) return
      deformRafRef.current = window.requestAnimationFrame(() => {
        deformRafRef.current = null
        const patch = pendingContinuousRef.current
        pendingContinuousRef.current = null
        if (!patch) return
        const firstInSession = editSessionRef.current !== `${selectedObj.id}:active`
        if (firstInSession) {
          editSessionRef.current = `${selectedObj.id}:active`
        }
        applyDeformPatch(patch, firstInSession, true)
      })
    },
    [applyDeformPatch, selectedObj.id]
  )

  const commitStepped = React.useCallback(
    (partial: Partial<DeformParams>) => {
      if (!isHeavyModel) {
        commitContinuous(partial)
        return
      }
      pendingPatchRef.current = { ...pendingPatchRef.current, ...partial }
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current)
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null
        const patch = pendingPatchRef.current
        pendingPatchRef.current = null
        if (patch) {
          commitContinuous(patch)
        }
      }, 220)
    },
    [commitContinuous, isHeavyModel]
  )

  const handleParamReset = React.useCallback(
    (tab: DeformTab) => {
      clearPendingDebounce()
      editSessionRef.current = null
      if (tab === "taper") {
        setTaperInput("0")
        applyDeformPatch({ taper: 0 }, true)
      } else if (tab === "twist") {
        setTwistInput("0")
        applyDeformPatch({ twistDeg: 0 }, true)
      } else {
        setBendInput("0")
        applyDeformPatch({ bendDeg: 0 }, true)
      }
    },
    [applyDeformPatch, clearPendingDebounce]
  )

  const handleApplySingle = React.useCallback(
    (tab: DeformTab) => {
      editSessionRef.current = null
      if (tab === "taper") {
        const parsed = parseFloat(taperInput.replace(",", "."))
        const pct = Number.isFinite(parsed)
          ? Math.max(-95, Math.min(200, Math.round(parsed)))
          : Math.round(current.taper * 100)
        patchObject(
          selectedObj.id,
          (o) => {
            const baseParams = sanitizeDeformParams(o.deform ?? DEFAULT_DEFORM_PARAMS)
            const baked = bakeDeformModifier(
              applyDeformModifier(o, {
                ...baseParams,
                taper: pct / 100,
                twistDeg: 0,
                bendDeg: 0,
              })
            )
            if (
              Math.abs(baseParams.twistDeg) > 1e-3 ||
              Math.abs(baseParams.bendDeg ?? 0) > 1e-3
            ) {
              return applyDeformModifier(baked, { ...baseParams, taper: 0 })
            }
            return baked
          },
          true
        )
      } else if (tab === "twist") {
        const parsed = parseFloat(twistInput.replace(",", "."))
        const deg = Number.isFinite(parsed)
          ? Math.max(-720, Math.min(720, Math.round(parsed)))
          : Math.round(current.twistDeg)
        patchObject(
          selectedObj.id,
          (o) => {
            const baseParams = sanitizeDeformParams(o.deform ?? DEFAULT_DEFORM_PARAMS)
            const baked = bakeDeformModifier(
              applyDeformModifier(o, {
                ...baseParams,
                taper: 0,
                bendDeg: 0,
                twistDeg: deg,
              })
            )
            if (
              Math.abs(baseParams.taper) > 1e-4 ||
              Math.abs(baseParams.bendDeg ?? 0) > 1e-3
            ) {
              return applyDeformModifier(baked, { ...baseParams, twistDeg: 0 })
            }
            return baked
          },
          true
        )
      } else {
        const parsed = parseFloat(bendInput.replace(",", "."))
        const deg = Number.isFinite(parsed)
          ? Math.max(-360, Math.min(360, Math.round(parsed)))
          : Math.round(current.bendDeg ?? 0)
        patchObject(
          selectedObj.id,
          (o) => {
            const baseParams = sanitizeDeformParams(o.deform ?? DEFAULT_DEFORM_PARAMS)
            const baked = bakeDeformModifier(
              applyDeformModifier(o, {
                ...baseParams,
                taper: 0,
                twistDeg: 0,
                bendDeg: deg,
              })
            )
            if (
              Math.abs(baseParams.taper) > 1e-4 ||
              Math.abs(baseParams.twistDeg) > 1e-3
            ) {
              return applyDeformModifier(baked, { ...baseParams, bendDeg: 0 })
            }
            return baked
          },
          true
        )
      }
    },
    [bendInput, current.bendDeg, current.taper, current.twistDeg, patchObject, selectedObj.id, taperInput, twistInput]
  )

  const handleApplyHeight = React.useCallback(() => {
    flushPendingHeightRaf()
    const parsed = parseFloat(heightInput.replace(",", "."))
    const targetMm =
      Number.isFinite(parsed) && parsed > 0
        ? Math.max(0.1, lengthFromDisplay(parsed, lengthUnit) * 10)
        : currentHeightMm
    editSessionRef.current = null
    patchObject(
      selectedObj.id,
      (o) => {
        const baseCm = Math.max(1e-4, o.baseDim.z)
        const oldSz = o.scale.sz
        const sign = oldSz < 0 ? -1 : 1
        const nextSz = sign * (targetMm / 10 / baseCm)
        const absScale = Math.abs(nextSz)
        if (Math.abs(absScale - 1) <= 1e-6) return o

        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox()
        const minZMm = o.geometry.boundingBox?.min.z ?? -o.baseDim.z * 5
        const deltaCm = -(nextSz - oldSz) * (minZMm / 10)
        const quat = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(
            THREE.MathUtils.degToRad(o.rot.x),
            THREE.MathUtils.degToRad(o.rot.y),
            THREE.MathUtils.degToRad(o.rot.z),
            "XYZ"
          )
        )
        const axisZ = new THREE.Vector3(0, 0, 1).applyQuaternion(quat)
        const scaleGeo = (g?: THREE.BufferGeometry) => {
          if (!g) return undefined
          const cloned = g.clone()
          cloned.scale(1, 1, absScale)
          cloned.computeBoundingBox()
          cloned.computeBoundingSphere()
          return cloned
        }
        const nextGeo = scaleGeo(o.geometry)!
        return {
          ...o,
          geometry: nextGeo,
          inflateBaseGeometry: scaleGeo(o.inflateBaseGeometry),
          deformBaseGeometry: scaleGeo(o.deformBaseGeometry),
          bevelBaseGeometry: scaleGeo(o.bevelBaseGeometry),
          hollowBaseGeometry: scaleGeo(o.hollowBaseGeometry),
          baseDim: baseDimCmFromGeometry(nextGeo),
          pos: {
            x: o.pos.x + axisZ.x * deltaCm,
            y: o.pos.y + axisZ.y * deltaCm,
            z: o.pos.z + axisZ.z * deltaCm,
          },
          scale: { ...o.scale, sz: sign },
        }
      },
      true
    )
  }, [currentHeightMm, flushPendingHeightRaf, heightInput, lengthUnit, patchObject, selectedObj.id])

  const handleFocus = React.useCallback(() => {
    editSessionRef.current = selectedObj.id
  }, [selectedObj.id])
  const handleHeightFocus = React.useCallback(() => {
    editSessionRef.current = `${selectedObj.id}:height`
  }, [selectedObj.id])
  const handleParamBlurSession = React.useCallback(() => {
    flushPendingDeformRaf()
    editSessionRef.current = null
  }, [flushPendingDeformRaf])
  const handleHeightBlurSession = React.useCallback(() => {
    flushPendingHeightRaf()
    editSessionRef.current = null
  }, [flushPendingHeightRaf])

  const activeConfig =
    activeTab === "taper"
      ? {
          label: t("inspector.deform.taper"),
          unit: "%",
          inputValue: taperInput,
          min: -95,
          max: 200,
          sliderMin: -95,
          sliderMax: 200,
          fallbackNumeric: current.taper * 100,
          disabled: taperApplyDisabled,
          onInputChange: (raw: string) => {
            setTaperInput(raw)
            const parsed = parseFloat(raw.replace(",", "."))
            if (!Number.isFinite(parsed)) return
            commitStepped({ taper: parsed / 100 })
          },
          onInputBlur: (raw: string) => {
            clearPendingDebounce()
            const parsed = parseFloat(raw.replace(",", "."))
            const pct = Number.isFinite(parsed)
              ? Math.max(-95, Math.min(200, Math.round(parsed)))
              : Math.round(current.taper * 100)
            const firstInSession = editSessionRef.current !== `${selectedObj.id}:active`
            editSessionRef.current = null
            setTaperInput(String(pct))
            if (Math.abs(pct / 100 - current.taper) > 1e-4) {
              applyDeformPatch({ taper: pct / 100 }, firstInSession)
            }
          },
          onSliderInput: (val: number) => {
            setTaperInput(String(val))
            if (!isHeavyModel) commitContinuous({ taper: val / 100 }, true)
          },
          onSliderCommit: (val: number, heavy: boolean) => {
            flushPendingDeformRaf()
            applyDeformPatch({ taper: val / 100 }, heavy)
            editSessionRef.current = null
          },
        }
      : activeTab === "twist"
        ? {
            label: t("inspector.deform.twist"),
            unit: "°",
            inputValue: twistInput,
            min: -720,
            max: 720,
            sliderMin: -360,
            sliderMax: 360,
            fallbackNumeric: current.twistDeg,
            disabled: twistApplyDisabled,
            onInputChange: (raw: string) => {
              setTwistInput(raw)
              const parsed = parseFloat(raw.replace(",", "."))
              if (!Number.isFinite(parsed)) return
              commitStepped({ twistDeg: parsed })
            },
            onInputBlur: (raw: string) => {
              clearPendingDebounce()
              const parsed = parseFloat(raw.replace(",", "."))
              const deg = Number.isFinite(parsed)
                ? Math.max(-720, Math.min(720, Math.round(parsed)))
                : Math.round(current.twistDeg)
              const firstInSession = editSessionRef.current !== `${selectedObj.id}:active`
              editSessionRef.current = null
              setTwistInput(String(deg))
              if (Math.abs(deg - current.twistDeg) > 1e-3) {
                applyDeformPatch({ twistDeg: deg }, firstInSession)
              }
            },
            onSliderInput: (val: number) => {
              setTwistInput(String(val))
              if (!isHeavyModel) commitContinuous({ twistDeg: val }, true)
            },
            onSliderCommit: (val: number, heavy: boolean) => {
              flushPendingDeformRaf()
              applyDeformPatch({ twistDeg: val }, heavy)
              editSessionRef.current = null
            },
          }
        : {
            label: t("inspector.deform.bend"),
            unit: "°",
            inputValue: bendInput,
            min: -360,
            max: 360,
            sliderMin: -360,
            sliderMax: 360,
            fallbackNumeric: current.bendDeg ?? 0,
            disabled: bendApplyDisabled,
            onInputChange: (raw: string) => {
              setBendInput(raw)
              const parsed = parseFloat(raw.replace(",", "."))
              if (!Number.isFinite(parsed)) return
              commitStepped({ bendDeg: parsed })
            },
            onInputBlur: (raw: string) => {
              clearPendingDebounce()
              const parsed = parseFloat(raw.replace(",", "."))
              const deg = Number.isFinite(parsed)
                ? Math.max(-360, Math.min(360, Math.round(parsed)))
                : Math.round(current.bendDeg ?? 0)
              const firstInSession = editSessionRef.current !== `${selectedObj.id}:active`
              editSessionRef.current = null
              setBendInput(String(deg))
              if (Math.abs(deg - (current.bendDeg ?? 0)) > 1e-3) {
                applyDeformPatch({ bendDeg: deg }, firstInSession)
              }
            },
            onSliderInput: (val: number) => {
              setBendInput(String(val))
              if (!isHeavyModel) commitContinuous({ bendDeg: val }, true)
            },
            onSliderCommit: (val: number, heavy: boolean) => {
              flushPendingDeformRaf()
              applyDeformPatch({ bendDeg: val }, heavy)
              editSessionRef.current = null
            },
          }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {!isSingleMeshSelected || selectedObj.isAssembly ? (
        <div style={{ fontSize: 11.5, color: "#94A3B8" }}>
          {t("inspector.deform.selectSingle")}
        </div>
      ) : (
        <>
          <div style={{ display: "flex", gap: 5 }}>
            {(["taper", "twist", "bend"] as const).map((tab) => {
              const active = activeTab === tab
              const hasChanges =
                tab === "taper"
                  ? hasTaperChange
                  : tab === "twist"
                    ? hasTwistChange
                    : hasBendChange
              const label =
                tab === "taper"
                  ? t("inspector.deform.taper")
                  : tab === "twist"
                    ? t("inspector.deform.twist")
                    : t("inspector.deform.bend")
              return (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={active}
                  aria-label={label}
                  title={label}
                  onClick={() => setActiveTab(tab)}
                  style={{
                    ...neutralChipBtn(active),
                    position: "relative",
                    height: 30,
                    flex: 1,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "0 4px",
                  }}
                >
                  {hasChanges && (
                    <span
                      aria-hidden="true"
                      style={{
                        position: "absolute",
                        top: 3,
                        right: 3,
                        width: 6,
                        height: 6,
                        borderRadius: "50%",
                        background: "#F59E0B",
                        boxShadow: "0 0 0 1px rgba(15, 23, 42, 0.7)",
                      }}
                    />
                  )}
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    style={{ flexShrink: 0 }}
                  >
                    {tab === "taper" ? (
                      <path d="M5 20L8.5 4h7L19 20H5Z" />
                    ) : tab === "twist" ? (
                      <>
                        <line x1="6.5" y1="4" x2="17.5" y2="4" />
                        <line x1="6.5" y1="20" x2="17.5" y2="20" />
                        <path d="M7 4c0 6 10 10 10 16" />
                        <path d="M17 4c0 6-10 10-10 16" />
                      </>
                    ) : (
                      <path d="M5.5 20C5.5 11.5 10.5 6 19 6v6c-5 0-7.5 3-7.5 8Z" />
                    )}
                  </svg>
                </button>
              )
            })}
          </div>

          <DeformParamControl
            label={activeConfig.label}
            unit={activeConfig.unit}
            inputValue={activeConfig.inputValue}
            min={activeConfig.min}
            max={activeConfig.max}
            sliderMin={activeConfig.sliderMin}
            sliderMax={activeConfig.sliderMax}
            step={5}
            fallbackNumeric={activeConfig.fallbackNumeric}
            disabled={activeConfig.disabled}
            applyLabel={t("inspector.deform.applyBtn")}
            accent={accent}
            accentBorder={accentBorder}
            rSm={rSm}
            isHeavyModel={isHeavyModel}
            onReset={() => handleParamReset(activeTab)}
            onFocus={handleFocus}
            onInputChange={activeConfig.onInputChange}
            onInputBlur={activeConfig.onInputBlur}
            onApplySingle={() => handleApplySingle(activeTab)}
            onSliderInput={activeConfig.onSliderInput}
            onSliderCommit={activeConfig.onSliderCommit}
            onSliderBlur={handleParamBlurSession}
          />

          <DeformAxisModeControls
            activeTab={activeTab}
            activeAxis={activeAxis}
            activeMode={activeMode}
            activeTaperCurve={activeTaperCurve}
            minInput={minInput}
            maxInput={maxInput}
            onAxisChange={(axis) => {
              editSessionRef.current = null
              applyDeformPatch({ [activeAxisKey]: axis }, true)
            }}
            onModeChange={(mode) => {
              editSessionRef.current = null
              applyDeformPatch({ [activeModeKey]: mode }, true)
            }}
            onTaperCurveChange={(curve) => {
              editSessionRef.current = null
              applyDeformPatch({ taperCurve: curve }, true)
            }}
            onRangeFocus={handleFocus}
            onMinChange={(raw) => {
              setMinInput(raw)
              const parsed = parseFloat(raw.replace(",", "."))
              if (!Number.isFinite(parsed)) return
              const clamped = Math.max(0, Math.min(100, parsed)) / 100
              const nextMax = Math.max(clamped, activeRangeMax)
              if (nextMax !== activeRangeMax) {
                setMaxInput(Math.round(nextMax * 100).toString())
              }
              commitStepped({ [activeMinKey]: clamped, [activeMaxKey]: nextMax })
            }}
            onMinBlur={(raw) => {
              clearPendingDebounce()
              const parsed = parseFloat(raw.replace(",", "."))
              const pct = Number.isFinite(parsed)
                ? Math.max(0, Math.min(100, Math.round(parsed)))
                : Math.round(activeRangeMin * 100)
              const nextMin = pct / 100
              const nextMax = Math.max(nextMin, activeRangeMax)
              const firstInSession = editSessionRef.current !== `${selectedObj.id}:active`
              editSessionRef.current = null
              setMinInput(String(pct))
              setMaxInput(Math.round(nextMax * 100).toString())
              if (Math.abs(nextMin - activeRangeMin) > 1e-4) {
                applyDeformPatch(
                  { [activeMinKey]: nextMin, [activeMaxKey]: nextMax },
                  firstInSession
                )
              }
            }}
            onMaxChange={(raw) => {
              setMaxInput(raw)
              const parsed = parseFloat(raw.replace(",", "."))
              if (!Number.isFinite(parsed)) return
              const clamped = Math.max(0, Math.min(100, parsed)) / 100
              const nextMin = Math.min(clamped, activeRangeMin)
              if (nextMin !== activeRangeMin) {
                setMinInput(Math.round(nextMin * 100).toString())
              }
              commitStepped({ [activeMinKey]: nextMin, [activeMaxKey]: clamped })
            }}
            onMaxBlur={(raw) => {
              clearPendingDebounce()
              const parsed = parseFloat(raw.replace(",", "."))
              const pct = Number.isFinite(parsed)
                ? Math.max(0, Math.min(100, Math.round(parsed)))
                : Math.round(activeRangeMax * 100)
              const nextMax = pct / 100
              const nextMin = Math.min(nextMax, activeRangeMin)
              const firstInSession = editSessionRef.current !== `${selectedObj.id}:active`
              editSessionRef.current = null
              setMaxInput(String(pct))
              setMinInput(Math.round(nextMin * 100).toString())
              if (Math.abs(nextMax - activeRangeMax) > 1e-4) {
                applyDeformPatch(
                  { [activeMinKey]: nextMin, [activeMaxKey]: nextMax },
                  firstInSession
                )
              }
            }}
          />

          <DeformHeightControl
            lengthUnit={lengthUnit}
            heightInput={heightInput}
            currentHeightMm={currentHeightMm}
            heightMinMm={HEIGHT_MIN_MM}
            heightStepMm={HEIGHT_STEP_MM}
            heightSliderMaxMm={heightSliderMaxMm}
            disabled={heightResetDisabled}
            accent={accent}
            accentBorder={accentBorder}
            rSm={rSm}
            onReset={() => {
              editSessionRef.current = null
              setHeightInput(fmt(lengthToDisplay(baseHeightMm / 10, lengthUnit)))
              applyHeightMm(baseHeightMm, true)
            }}
            onFocus={handleHeightFocus}
            onInputChange={(raw) => {
              setHeightInput(raw)
              const parsed = parseFloat(raw.replace(",", "."))
              if (!Number.isFinite(parsed) || parsed <= 0) return
              const mm = lengthFromDisplay(parsed, lengthUnit) * 10
              if (mm >= 0.1) commitHeightContinuous(mm)
            }}
            onInputBlur={(raw) => {
              const parsed = parseFloat(raw.replace(",", "."))
              const mm =
                Number.isFinite(parsed) && parsed > 0
                  ? Math.max(0.1, lengthFromDisplay(parsed, lengthUnit) * 10)
                  : currentHeightMm
              const firstInSession =
                editSessionRef.current !== `${selectedObj.id}:height-active`
              editSessionRef.current = null
              setHeightInput(fmt(lengthToDisplay(mm / 10, lengthUnit)))
              if (Math.abs(mm - currentHeightMm) > 1e-3) {
                applyHeightMm(mm, firstInSession)
              }
            }}
            onApply={handleApplyHeight}
            onSliderInput={(val) => {
              const mm = Math.max(0.1, lengthFromDisplay(val, lengthUnit) * 10)
              setHeightInput(fmt(val))
              commitHeightContinuous(mm, true)
            }}
            onSliderCommit={(mm) => {
              flushPendingHeightRaf()
              editSessionRef.current = null
              applyHeightMm(mm, false)
            }}
            onSliderBlur={handleHeightBlurSession}
          />

          <div style={{ display: "flex", gap: 6, alignItems: "center", paddingTop: 2 }}>
            <button
              type="button"
              disabled={deformDisabled}
              onClick={() => {
                clearPendingDebounce()
                flushPendingDeformRaf()
                editSessionRef.current = null
                patchObject(selectedObj.id, (o) => bakeDeformModifier(o), true)
              }}
              style={{
                height: 32,
                flex: 1,
                padding: "0 10px",
                borderRadius: rSm,
                backgroundColor: deformDisabled
                  ? "rgba(255,255,255,0.06)"
                  : accent,
                border: deformDisabled
                  ? "1px solid rgba(255,255,255,0.12)"
                  : `1px solid ${accentBorder}`,
                color: deformDisabled ? "#94A3B8" : "#FFFFFF",
                fontWeight: 700,
                fontSize: 12.5,
                cursor: deformDisabled ? "default" : "pointer",
                opacity: deformDisabled ? 0.55 : 1,
              }}
            >
              {t("inspector.deform.acceptAll")}
            </button>
            <button
              type="button"
              title={t("inspector.deform.reset")}
              aria-label={t("inspector.deform.reset")}
              disabled={deformDisabled}
              onClick={() => {
                clearPendingDebounce()
                flushPendingDeformRaf()
                editSessionRef.current = null
                const res = applyDeformWithStack(
                  selectedObj,
                  DEFAULT_DEFORM_PARAMS,
                  { skipHollow: true }
                )
                patchObject(selectedObj.id, () => res.object, true)
                setStackNotice(
                  res.recommendBake
                    ? { text: t("inspector.stack.bakeHint"), error: false }
                    : null
                )
                if (res.pendingHollowBase) {
                  runHollowAsync(res.object, res.pendingHollowBase, {
                    recommendBake: res.recommendBake,
                  })
                }
              }}
              style={{
                ...miniChip(false),
                width: 32,
                height: 32,
                borderRadius: rSm,
                color: RESET_ORANGE,
                opacity: deformDisabled ? 0.4 : 1,
                cursor: deformDisabled ? "default" : "pointer",
                flexShrink: 0,
              }}
            >
              <Icon name="reset" size={14} />
            </button>
          </div>

          {(stackNotice || (isHeavyModel && hasActiveHollow(selectedObj))) && (
            <div
              role="status"
              style={{
                fontSize: 10.5,
                lineHeight: 1.35,
                padding: "6px 8px",
                borderRadius: rSm,
                color: stackNotice?.error ? "#FCA5A5" : "#FCD34D",
                background: stackNotice?.error
                  ? "rgba(239,68,68,0.12)"
                  : "rgba(245,158,11,0.12)",
                border: `1px solid ${
                  stackNotice?.error
                    ? "rgba(239,68,68,0.32)"
                    : "rgba(245,158,11,0.32)"
                }`,
              }}
            >
              {stackNotice ? stackNotice.text : t("inspector.stack.bakeHint")}
            </div>
          )}
        </>
      )}
    </div>
  )
})
