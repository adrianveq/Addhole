import * as React from "react"
import { clearedPrimitiveEdgeFields, SceneControllerHandle, SceneObject } from "../../types/editor"
import {
  applyInflateModifier,
  bakeInflateModifier,
  hasActiveDeform,
} from "../../three/geometryOps"
import {
  createInflatePreviewSession,
  InflatePreviewSession,
} from "../../three/inflatePreview"
import { hasActiveHollow } from "../../three/modifierStack"
import { inp, rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import {
  ACCEPT_GREEN,
  RESET_ORANGE,
  miniChip,
  sectionHead,
  sectionTitle,
} from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface InflateSectionProps {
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
  inflateInput: string
  setInflateInput: React.Dispatch<React.SetStateAction<string>>
  inflateEditSessionRef: React.MutableRefObject<string | null>
  sceneRef: React.MutableRefObject<SceneControllerHandle | null>
  onConfirmBakeModifiers?: (targets: SceneObject[]) => Promise<boolean>
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

function hasStackModifiersToBake(o: SceneObject): boolean {
  return Boolean(
    (o.bevelModifiers?.length ?? 0) > 0 ||
      hasActiveDeform(o.deform) ||
      hasActiveHollow(o)
  )
}

function bakeOtherModifiersForInflate(o: SceneObject): SceneObject {
  if (!hasStackModifiersToBake(o)) return o
  return {
    ...o,
    bevelBaseGeometry: undefined,
    bevelModifiers: undefined,
    deformBaseGeometry: undefined,
    deform: undefined,
    hollowBaseGeometry: undefined,
    hollowMm: undefined,
    hollowOpenTop: undefined,
    hollowOpenBottom: undefined,
    hollowOpenTopMm: undefined,
    hollowOpenBottomMm: undefined,
    primitiveKind: undefined,
    ...clearedPrimitiveEdgeFields(),
  }
}

export function InflateSection({
  selectedObj,
  isSingleMeshSelected,
  accent,
  accentBorder,
  inflateInput,
  setInflateInput,
  inflateEditSessionRef,
  sceneRef,
  onConfirmBakeModifiers,
  patchObject,
}: InflateSectionProps) {
  const t = useT()
  const previewRef = React.useRef<InflatePreviewSession | null>(null)
  const stopPreview = React.useCallback(() => {
    if (previewRef.current) {
      previewRef.current.dispose()
      previewRef.current = null
    }
  }, [])
  const updatePreview = React.useCallback(
    (value: number) => {
      const handle = sceneRef.current
      if (!handle) return
      if (!previewRef.current) {
        const mesh = handle.meshMap.get(selectedObj.id)
        if (!mesh) return
        previewRef.current = createInflatePreviewSession(
          handle.scene,
          mesh,
          selectedObj,
          accentBorder,
          handle.requestSceneRender
        )
      }
      previewRef.current?.update(value)
    },
    [accentBorder, sceneRef, selectedObj]
  )
  React.useEffect(() => {
    return () => {
      stopPreview()
    }
  }, [selectedObj.id, stopPreview])

  const inflateDisabled =
    !isSingleMeshSelected ||
    selectedObj.isAssembly ||
    Math.abs(selectedObj.inflateMm ?? 0) <= 1e-6

  const applyInflateWithBakeCheck = React.useCallback(
    async (value: number, recordHistory: boolean) => {
      if (Math.abs(value) > 1e-6 && hasStackModifiersToBake(selectedObj)) {
        if (
          onConfirmBakeModifiers &&
          !(await onConfirmBakeModifiers([selectedObj]))
        ) {
          setInflateInput((selectedObj.inflateMm ?? 0).toFixed(2))
          return
        }
        patchObject(
          selectedObj.id,
          (o) => applyInflateModifier(bakeOtherModifiersForInflate(o), value),
          true
        )
        return
      }
      patchObject(
        selectedObj.id,
        (o) => applyInflateModifier(o, value),
        recordHistory
      )
    },
    [onConfirmBakeModifiers, patchObject, selectedObj, setInflateInput]
  )

  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div style={sectionHead}>
          <span style={sectionTitle}>{t("inspector.inflate.title")} (mm)</span>
          <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
            <button
              type="button"
              title={t("inspector.inflate.accept")}
              aria-label={t("inspector.inflate.accept")}
              disabled={inflateDisabled}
              onClick={() => {
                inflateEditSessionRef.current = null
                patchObject(selectedObj.id, (o) => bakeInflateModifier(o), true)
              }}
              style={{
                ...miniChip(false),
                color: ACCEPT_GREEN,
                opacity: inflateDisabled ? 0.4 : 1,
                cursor: inflateDisabled ? "default" : "pointer",
              }}
            >
              <Icon name="check" size={10} />
            </button>
            <button
              type="button"
              title={t("inspector.inflate.reset")}
              aria-label={t("inspector.inflate.reset")}
              disabled={inflateDisabled}
              onClick={() => {
                inflateEditSessionRef.current = null
                setInflateInput("0.00")
                patchObject(
                  selectedObj.id,
                  (o) => applyInflateModifier(o, 0),
                  true
                )
              }}
              style={{
                ...miniChip(false),
                color: RESET_ORANGE,
                opacity: inflateDisabled ? 0.4 : 1,
                cursor: inflateDisabled ? "default" : "pointer",
              }}
            >
              <Icon name="reset" size={10} />
            </button>
          </div>
        </div>

        {!isSingleMeshSelected ? (
          <div style={{ fontSize: 11.5, color: "#94A3B8" }}>
            Select a single object to Inflate or Remesh.
          </div>
        ) : (
          <>
            <StepperNumberInput
              segmented
              decimals={2}
              className="addhole-num-input"
              type="number"
              aria-label="Inflate (mm)"
              step={0.05}
              stepBy={0.2}
              min={-5}
              max={5}
              value={inflateInput}
              onFocus={() => {
                inflateEditSessionRef.current = selectedObj.id
              }}
              onChange={(event) => {
                const raw = event.currentTarget.value
                setInflateInput(raw)
                const parsed = parseFloat(raw.replace(",", "."))
                if (!Number.isFinite(parsed)) return
                const firstInSession =
                  inflateEditSessionRef.current !== `${selectedObj.id}:active`
                if (firstInSession) {
                  inflateEditSessionRef.current = `${selectedObj.id}:active`
                }
                void applyInflateWithBakeCheck(parsed, firstInSession)
              }}
              onBlur={(event) => {
                const parsed = parseFloat(
                  event.currentTarget.value.replace(",", ".")
                )
                const val = Number.isFinite(parsed)
                  ? Math.round(parsed * 100) / 100
                  : selectedObj.inflateMm ?? 0
                const firstInSession =
                  inflateEditSessionRef.current !== `${selectedObj.id}:active`
                inflateEditSessionRef.current = null
                setInflateInput(val.toFixed(2))
                if (Math.abs(val - (selectedObj.inflateMm ?? 0)) > 1e-6) {
                  void applyInflateWithBakeCheck(val, firstInSession)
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
            <input
              type="range"
              aria-label="Inflate (mm) slider"
              min={-5}
              max={5}
              step={0.05}
              value={(() => {
                const parsed = parseFloat(inflateInput)
                const v = Number.isFinite(parsed) ? parsed : (selectedObj.inflateMm ?? 0)
                return Math.max(-5, Math.min(5, v))
              })()}
              onPointerDown={() => {
                inflateEditSessionRef.current = selectedObj.id
              }}
              onPointerUp={(event) => {
                const val = Math.round(Number(event.currentTarget.value) * 100) / 100
                inflateEditSessionRef.current = null
                stopPreview()
                setInflateInput(val.toFixed(2))
                if (Math.abs(val - (selectedObj.inflateMm ?? 0)) > 1e-6) {
                  void applyInflateWithBakeCheck(val, true)
                }
              }}
              onKeyUp={(event) => {
                if (
                  event.key === "ArrowLeft" ||
                  event.key === "ArrowRight" ||
                  event.key === "ArrowUp" ||
                  event.key === "ArrowDown" ||
                  event.key === "Home" ||
                  event.key === "End"
                ) {
                  const val = Math.round(Number(event.currentTarget.value) * 100) / 100
                  inflateEditSessionRef.current = null
                  stopPreview()
                  setInflateInput(val.toFixed(2))
                  if (Math.abs(val - (selectedObj.inflateMm ?? 0)) > 1e-6) {
                    void applyInflateWithBakeCheck(val, true)
                  }
                }
              }}
              onBlur={() => {
                inflateEditSessionRef.current = null
                stopPreview()
              }}
              onInput={(event: React.FormEvent<HTMLInputElement>) => {
                const val = Number(event.currentTarget.value)
                setInflateInput(val.toFixed(2))
                updatePreview(val)
              }}
              onChange={() => {}}
              style={{
                width: "100%",
                accentColor: accent,
                cursor: "pointer",
                margin: 0,
                ...rangePctStyle(
                  (() => {
                    const parsed = parseFloat(inflateInput)
                    const v = Number.isFinite(parsed)
                      ? parsed
                      : (selectedObj.inflateMm ?? 0)
                    return Math.max(-5, Math.min(5, v))
                  })(),
                  -5,
                  5
                ),
              }}
            />
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 10.5,
                color: "#64748B",
              }}
            >
              <span>-5.00 mm</span>
              <span>0.00</span>
              <span>+5.00 mm</span>
            </div>
            <div
              style={{
                fontSize: 10.5,
                color: "#94A3B8",
                lineHeight: 1.35,
              }}
            >
              {t("inspector.inflate.warning")}
            </div>
          </>
        )}
      </div>
    </>
  )
}
