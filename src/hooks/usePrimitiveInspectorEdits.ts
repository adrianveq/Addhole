import * as React from "react"
import * as THREE from "three"
import {
  BoxEdgeTreatment,
  DEFAULT_PIPE_DIMENSIONS,
  DEFAULT_PRISM_WALLS,
  DEFAULT_TORUS_DIMENSIONS,
  LengthUnit,
  PipeDimensions,
  PrimitiveParams,
  SceneObject,
  getPrimitiveParamDefaults,
  primitiveEdgeStatePatch,
  primitiveSupportsEdgeBevel,
  readPrimitiveEdgeSizeMm,
  readPrimitiveEdgeTreatment,
} from "../types/editor"
import {
  applyDeformModifier,
  applyInflateModifier,
  createPrimitiveGeometry,
  createScaledEdgeGeometry,
} from "../three/geometryOps"
import { lengthFromDisplay, lengthToDisplay } from "../utils/dimUnits"
import { fmt } from "../utils/format"

export interface UsePrimitiveInspectorEditsOptions {
  selectedObj: SceneObject
  lengthUnit: LengthUnit
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

function applyModifiersOnBase(
  object: SceneObject,
  baseGeometry: THREE.BufferGeometry
): SceneObject {
  let next: SceneObject = {
    ...object,
    geometry: baseGeometry,
    inflateBaseGeometry: undefined,
    deformBaseGeometry: undefined,
    hollowBaseGeometry: undefined,
  }
  if (object.inflateMm) {
    next = applyInflateModifier(
      { ...next, inflateMm: undefined, inflateBaseGeometry: undefined },
      object.inflateMm
    )
  }
  if (object.deform) {
    next = applyDeformModifier(
      { ...next, deform: undefined, deformBaseGeometry: undefined },
      object.deform
    )
  }
  return next
}

export function usePrimitiveInspectorEdits({
  selectedObj,
  lengthUnit,
  patchObject,
}: UsePrimitiveInspectorEditsOptions) {
  const [ringInputs, setRingInputs] = React.useState({
    outerDiameter: "",
    holeDiameter: "",
  })
  const [edgeSizeInput, setEdgeSizeInput] = React.useState("")
  const [prismWallsInput, setPrismWallsInput] = React.useState("")

  const ringEditSessionRef = React.useRef<string | null>(null)
  const edgeEditSessionRef = React.useRef<string | null>(null)
  const prismEditSessionRef = React.useRef<string | null>(null)
  const paramEditSessionRef = React.useRef<string | null>(null)
  const paramRafRef = React.useRef<number | null>(null)
  const pendingParamPatchRef = React.useRef<Partial<PrimitiveParams> | null>(null)
  const prismRafRef = React.useRef<number | null>(null)
  const pendingPrismWallsRef = React.useRef<number | null>(null)
  const selectedObjRef = React.useRef(selectedObj)
  selectedObjRef.current = selectedObj
  const patchObjectRef = React.useRef(patchObject)
  patchObjectRef.current = patchObject

  const cancelPendingRafs = React.useCallback(() => {
    if (paramRafRef.current !== null) {
      window.cancelAnimationFrame(paramRafRef.current)
      paramRafRef.current = null
    }
    pendingParamPatchRef.current = null
    if (prismRafRef.current !== null) {
      window.cancelAnimationFrame(prismRafRef.current)
      prismRafRef.current = null
    }
    pendingPrismWallsRef.current = null
  }, [])

  const primitiveParams: Required<PrimitiveParams> = {
    ...getPrimitiveParamDefaults(selectedObj.primitiveKind),
    ...selectedObj.primitiveParams,
  }

  const ringKind =
    selectedObj.primitiveKind === "pipe" || selectedObj.primitiveKind === "torus"
      ? selectedObj.primitiveKind
      : null
  const ringDimensions =
    ringKind === "torus"
      ? selectedObj.torusDimensions ?? DEFAULT_TORUS_DIMENSIONS
      : selectedObj.pipeDimensions ?? DEFAULT_PIPE_DIMENSIONS
  const edgeKind = primitiveSupportsEdgeBevel(selectedObj.primitiveKind)
    ? selectedObj.primitiveKind
    : null
  const edgeTreatment = readPrimitiveEdgeTreatment(selectedObj)
  const edgeSizeMm = readPrimitiveEdgeSizeMm(selectedObj)
  const edgeDimensionsMm = {
    x: selectedObj.baseDim.x * selectedObj.scale.sx * 10,
    y: selectedObj.baseDim.y * selectedObj.scale.sy * 10,
    z: selectedObj.baseDim.z * selectedObj.scale.sz * 10,
  }
  const prismWalls = selectedObj.prismWalls ?? DEFAULT_PRISM_WALLS

  React.useEffect(() => {
    ringEditSessionRef.current = null
    edgeEditSessionRef.current = null
    paramEditSessionRef.current = null
    cancelPendingRafs()
    return cancelPendingRafs
  }, [lengthUnit, selectedObj.id, cancelPendingRafs])

  React.useEffect(() => {
    if (ringEditSessionRef.current === selectedObj.id) return
    setRingInputs({
      outerDiameter: String(
        fmt(lengthToDisplay(ringDimensions.outerDiameterMm / 10, lengthUnit))
      ),
      holeDiameter: String(
        fmt(lengthToDisplay(ringDimensions.holeDiameterMm / 10, lengthUnit))
      ),
    })
  }, [
    selectedObj.id,
    selectedObj.primitiveKind,
    ringDimensions.outerDiameterMm,
    ringDimensions.holeDiameterMm,
    lengthUnit,
  ])

  React.useEffect(() => {
    if (edgeEditSessionRef.current === selectedObj.id) return
    setEdgeSizeInput(fmt(lengthToDisplay(edgeSizeMm / 10, lengthUnit)))
  }, [selectedObj.id, selectedObj.primitiveKind, edgeSizeMm, edgeTreatment, lengthUnit])

  React.useEffect(() => {
    if (prismEditSessionRef.current === selectedObj.id) return
    setPrismWallsInput(String(prismWalls))
  }, [selectedObj.id, selectedObj.primitiveKind, prismWalls, lengthUnit])

  const updateRingDimension = (
    field: keyof PipeDimensions,
    input: HTMLInputElement,
    reportInvalid = false
  ): boolean => {
    if (!ringKind) return false
    const parsed = Number(input.value.replace(",", "."))
    const valueMm = Math.round(lengthFromDisplay(parsed, lengthUnit) * 1000) / 100
    const nextDimensions = {
      ...ringDimensions,
      [field]: valueMm,
    }
    const valid =
      Number.isFinite(parsed) &&
      valueMm > 0 &&
      nextDimensions.outerDiameterMm - nextDimensions.holeDiameterMm >= 1
    input.setCustomValidity(
      valid
        ? ""
        : field === "outerDiameterMm"
          ? "Outer diameter must be at least 1 mm larger than the hole."
          : "Hole must be at least 1 mm smaller than the outer diameter."
    )
    if (!valid) {
      if (reportInvalid) input.reportValidity()
      return false
    }

    input.setCustomValidity("")
    const unchanged =
      Math.abs(nextDimensions.outerDiameterMm - ringDimensions.outerDiameterMm) <
        1e-6 &&
      Math.abs(nextDimensions.holeDiameterMm - ringDimensions.holeDiameterMm) <
        1e-6
    if (unchanged) return true

    const geometry =
      ringKind === "pipe"
        ? createPrimitiveGeometry("pipe", {
            pipeDimensions: nextDimensions,
            primitiveParams: selectedObj.primitiveParams,
          })
        : createPrimitiveGeometry("torus", {
            torusDimensions: nextDimensions,
            primitiveParams: selectedObj.primitiveParams,
          })
    geometry.computeBoundingBox()
    const bounds = geometry.boundingBox
    if (!bounds || bounds.isEmpty()) {
      geometry.dispose()
      throw new Error(`${ringKind} geometry has no measurable bounds.`)
    }
    const recordHistory = ringEditSessionRef.current !== selectedObj.id
    patchObject(
      selectedObj.id,
      (object) =>
        object.primitiveKind === ringKind
          ? applyModifiersOnBase(
              {
                ...object,
                ...(ringKind === "pipe"
                  ? { pipeDimensions: nextDimensions }
                  : { torusDimensions: nextDimensions }),
                baseDim: {
                  x: (bounds.max.x - bounds.min.x) / 10,
                  y: (bounds.max.y - bounds.min.y) / 10,
                  z: (bounds.max.z - bounds.min.z) / 10,
                },
              },
              geometry
            )
          : object,
      recordHistory
    )
    ringEditSessionRef.current = selectedObj.id
    return true
  }

  const updateEdgeSize = (
    input: HTMLInputElement | number,
    reportInvalid = false
  ): boolean => {
    if (!edgeKind) return false
    const parsed =
      typeof input === "number" ? input : Number(input.value.replace(",", "."))
    const sizeMm = Math.round(lengthFromDisplay(parsed, lengthUnit) * 1000) / 100
    const maxSizeMm = Math.max(
      0.1,
      Math.min(edgeDimensionsMm.x, edgeDimensionsMm.y, edgeDimensionsMm.z) / 2 - 0.1
    )
    const valid = Number.isFinite(parsed) && sizeMm >= 0.5 && sizeMm <= maxSizeMm
    if (typeof input !== "number") {
      input.setCustomValidity(
        valid
          ? ""
          : `Edge size must be between 0.5 and ${fmt(lengthToDisplay(maxSizeMm / 10, lengthUnit))} ${lengthUnit}.`
      )
    }
    if (!valid) {
      if (reportInvalid && typeof input !== "number") input.reportValidity()
      return false
    }

    if (typeof input !== "number") input.setCustomValidity("")
    if (Math.abs(sizeMm - edgeSizeMm) < 1e-6) return true
    const geometry =
      edgeTreatment === "none"
        ? undefined
        : createScaledEdgeGeometry(
            edgeKind,
            selectedObj.baseDim,
            selectedObj.scale,
            sizeMm,
            edgeTreatment,
            {
              prismWalls: edgeKind === "prism" ? prismWalls : undefined,
              primitiveParams: selectedObj.primitiveParams,
            }
          )
    const recordHistory = edgeEditSessionRef.current !== selectedObj.id
    patchObject(
      selectedObj.id,
      (object) =>
        object.primitiveKind === edgeKind
          ? {
              ...object,
              ...primitiveEdgeStatePatch(edgeKind, edgeTreatment, sizeMm),
              ...(geometry ? { geometry } : {}),
            }
          : object,
      recordHistory
    )
    edgeEditSessionRef.current = selectedObj.id
    return true
  }

  const updateEdgeTreatment = (treatment: BoxEdgeTreatment) => {
    if (!edgeKind || edgeTreatment === treatment) return
    const dimMm = {
      x: selectedObj.baseDim.x * 10,
      y: selectedObj.baseDim.y * 10,
      z: selectedObj.baseDim.z * 10,
    }
    const geometry =
      treatment === "none"
        ? createPrimitiveGeometry(edgeKind, {
            dimMm,
            ...(edgeKind === "prism" ? { prismWalls } : {}),
            primitiveParams: selectedObj.primitiveParams,
          })
        : createScaledEdgeGeometry(
            edgeKind,
            selectedObj.baseDim,
            selectedObj.scale,
            edgeSizeMm,
            treatment,
            {
              prismWalls: edgeKind === "prism" ? prismWalls : undefined,
              primitiveParams: selectedObj.primitiveParams,
            }
          )
    patchObject(selectedObj.id, (object) => {
      if (object.primitiveKind !== edgeKind) return object
      return applyModifiersOnBase(
        {
          ...object,
          ...primitiveEdgeStatePatch(edgeKind, treatment, edgeSizeMm),
        },
        geometry
      )
    })
    edgeEditSessionRef.current = null
  }

  const commitPrismWalls = React.useCallback((walls: number) => {
    const obj = selectedObjRef.current
    if (obj.primitiveKind !== "prism") return
    const edgeActive =
      readPrimitiveEdgeTreatment(obj) === "fillet" ||
      readPrimitiveEdgeTreatment(obj) === "chamfer"
    const geometry = edgeActive
      ? createScaledEdgeGeometry(
          "prism",
          obj.baseDim,
          obj.scale,
          readPrimitiveEdgeSizeMm(obj),
          readPrimitiveEdgeTreatment(obj) as "fillet" | "chamfer",
          { prismWalls: walls, primitiveParams: obj.primitiveParams }
        )
      : createPrimitiveGeometry("prism", {
          prismWalls: walls,
          dimMm: {
            x: obj.baseDim.x * 10,
            y: obj.baseDim.y * 10,
            z: obj.baseDim.z * 10,
          },
          primitiveParams: obj.primitiveParams,
        })
    geometry.computeBoundingBox()
    const bounds = geometry.boundingBox
    if (!bounds || bounds.isEmpty()) {
      geometry.dispose()
      throw new Error("Hex prism geometry has no measurable bounds.")
    }
    const recordHistory = prismEditSessionRef.current !== obj.id
    patchObjectRef.current(
      obj.id,
      (object) => {
        if (object.primitiveKind !== "prism") return object
        return applyModifiersOnBase(
          {
            ...object,
            prismWalls: walls,
          },
          geometry
        )
      },
      recordHistory
    )
    prismEditSessionRef.current = obj.id
  }, [])

  const updatePrismWalls = (
    input: HTMLInputElement | number,
    reportInvalid = false
  ): boolean => {
    const walls = typeof input === "number" ? input : Number(input.value)
    const valid = Number.isInteger(walls) && walls >= 3 && walls <= 32
    if (typeof input !== "number") {
      input.setCustomValidity(
        valid ? "" : "Walls must be a whole number between 3 and 32."
      )
    }
    if (!valid) {
      if (reportInvalid && typeof input !== "number") input.reportValidity()
      return false
    }

    if (typeof input !== "number") input.setCustomValidity("")
    setPrismWallsInput(String(walls))
    if (walls === prismWalls && pendingPrismWallsRef.current === null) return true
    if (prismEditSessionRef.current === null) {
      commitPrismWalls(walls)
      return true
    }
    pendingPrismWallsRef.current = walls
    if (prismRafRef.current === null) {
      prismRafRef.current = window.requestAnimationFrame(() => {
        prismRafRef.current = null
        const next = pendingPrismWallsRef.current
        pendingPrismWallsRef.current = null
        if (next !== null) commitPrismWalls(next)
      })
    }
    return true
  }

  const commitPrimitiveParams = React.useCallback(
    (partial: Partial<PrimitiveParams>, recordHistoryOverride?: boolean) => {
      const obj = selectedObjRef.current
      const kind = obj.primitiveKind
      if (!kind || kind === "text") return
      const nextParams: PrimitiveParams = {
        ...obj.primitiveParams,
        ...partial,
      }
      const dimMm = {
        x: obj.baseDim.x * 10,
        y: obj.baseDim.y * 10,
        z: obj.baseDim.z * 10,
      }
      const currentPrismWalls = obj.prismWalls ?? DEFAULT_PRISM_WALLS
      const currentRingDimensions =
        kind === "torus"
          ? obj.torusDimensions ?? DEFAULT_TORUS_DIMENSIONS
          : obj.pipeDimensions ?? DEFAULT_PIPE_DIMENSIONS
      const activeEdge =
        primitiveSupportsEdgeBevel(kind) &&
        (readPrimitiveEdgeTreatment(obj) === "fillet" ||
          readPrimitiveEdgeTreatment(obj) === "chamfer")
      const geometry = activeEdge
        ? createScaledEdgeGeometry(
            kind,
            obj.baseDim,
            obj.scale,
            readPrimitiveEdgeSizeMm(obj),
            readPrimitiveEdgeTreatment(obj) as "fillet" | "chamfer",
            {
              prismWalls: kind === "prism" ? currentPrismWalls : undefined,
              primitiveParams: nextParams,
            }
          )
        : createPrimitiveGeometry(kind, {
            dimMm,
            pipeDimensions: kind === "pipe" ? currentRingDimensions : undefined,
            torusDimensions: kind === "torus" ? currentRingDimensions : undefined,
            prismWalls: kind === "prism" ? currentPrismWalls : undefined,
            primitiveParams: nextParams,
          })
      geometry.computeBoundingBox()
      const bounds = geometry.boundingBox
      if (!bounds || bounds.isEmpty()) {
        geometry.dispose()
        return
      }
      const recordHistory =
        recordHistoryOverride ?? paramEditSessionRef.current !== obj.id
      patchObjectRef.current(
        obj.id,
        (object) => {
          if (object.primitiveKind !== kind) return object
          return applyModifiersOnBase(
            {
              ...object,
              primitiveParams: nextParams,
            },
            geometry
          )
        },
        recordHistory
      )
      paramEditSessionRef.current = obj.id
    },
    []
  )

  const updatePrimitiveParams = (
    partial: Partial<PrimitiveParams>,
    recordHistoryOverride?: boolean
  ) => {
    if (recordHistoryOverride) {
      if (paramRafRef.current !== null) {
        window.cancelAnimationFrame(paramRafRef.current)
        paramRafRef.current = null
      }
      pendingParamPatchRef.current = null
      commitPrimitiveParams(partial, true)
      return
    }
    pendingParamPatchRef.current = {
      ...pendingParamPatchRef.current,
      ...partial,
    }
    if (paramRafRef.current !== null) return
    paramRafRef.current = window.requestAnimationFrame(() => {
      paramRafRef.current = null
      const next = pendingParamPatchRef.current
      pendingParamPatchRef.current = null
      if (next) commitPrimitiveParams(next)
    })
  }

  return {
    ringInputs,
    setRingInputs,
    edgeSizeInput,
    setEdgeSizeInput,
    prismWallsInput,
    setPrismWallsInput,
    ringEditSessionRef,
    edgeEditSessionRef,
    prismEditSessionRef,
    paramEditSessionRef,
    ringKind,
    ringDimensions,
    edgeKind,
    edgeTreatment,
    edgeSizeMm,
    edgeDimensionsMm,
    prismWalls,
    primitiveParams,
    updateRingDimension,
    updateEdgeSize,
    updateEdgeTreatment,
    updatePrismWalls,
    updatePrimitiveParams,
  }
}
