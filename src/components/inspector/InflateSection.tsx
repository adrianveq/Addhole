import * as React from "react"
import { SceneObject } from "../../types/editor"
import {
  applyInflateModifier,
  bakeInflateModifier,
} from "../../three/geometryOps"
import { inp } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { StepperNumberInput } from "../StepperNumberInput"
import {
  AppearanceAddHoleRow,
  AppearanceColorPopoverPanel,
  appearanceInspectorColorPopoverStyle,
} from "../AppearancePopover"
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
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function InflateSection({
  selectedObj,
  isSingleMeshSelected,
  rSm,
  glass,
  accent,
  accentBorder,
  appearanceColor,
  appearanceOpacity,
  appearanceOpen,
  setAppearanceOpen,
  applyAppearanceLive,
  startColorEdit,
  appearanceColorPickingRef,
  appearanceLiveRef,
  colorEditSessionRef,
  inflateInput,
  setInflateInput,
  inflateEditSessionRef,
  patchObject,
}: InflateSectionProps) {
  const t = useT()
  const inflateDisabled =
    !isSingleMeshSelected ||
    selectedObj.isAssembly ||
    Math.abs(selectedObj.inflateMm ?? 0) <= 1e-6

  return (
    <>
      <AppearanceAddHoleRow
        rSm={rSm}
        accentBorder={accentBorder}
        appearanceColor={appearanceColor}
        isAssembly={selectedObj.isAssembly}
        isHole={selectedObj.isHole}
        onSelectKind={(kind) => {
          if (kind === "solid") {
            patchObject(selectedObj.id, (o) => ({ ...o, isHole: false }))
            setAppearanceOpen((open) => !open || selectedObj.isHole)
          } else {
            patchObject(selectedObj.id, (o) => ({ ...o, isHole: true }))
            setAppearanceOpen(false)
          }
        }}
      />
      {appearanceOpen && (
        <div
          onClick={(event) => event.stopPropagation()}
          style={appearanceInspectorColorPopoverStyle(glass, rSm)}
        >
          <AppearanceColorPopoverPanel
            accent={accent}
            accentBorder={accentBorder}
            appearanceColor={appearanceColor}
            appearanceOpacity={appearanceOpacity}
            isHole={selectedObj.isHole}
            isAssembly={selectedObj.isAssembly}
            applyAppearanceLive={applyAppearanceLive}
            startColorEdit={startColorEdit}
            appearanceColorPickingRef={appearanceColorPickingRef}
            appearanceLiveRef={appearanceLiveRef}
            colorEditSessionRef={colorEditSessionRef}
          />
        </div>
      )}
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
              className="adivi-num-input"
              type="number"
              aria-label="Inflate (mm)"
              step={0.05}
              stepBy={0.05}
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
                patchObject(
                  selectedObj.id,
                  (o) => applyInflateModifier(o, parsed),
                  firstInSession
                )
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
                  patchObject(
                    selectedObj.id,
                    (o) => applyInflateModifier(o, val),
                    firstInSession
                  )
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
              value={Math.max(-5, Math.min(5, selectedObj.inflateMm ?? 0))}
              onPointerDown={() => {
                inflateEditSessionRef.current = selectedObj.id
              }}
              onPointerUp={() => {
                inflateEditSessionRef.current = null
              }}
              onBlur={() => {
                inflateEditSessionRef.current = null
              }}
              onInput={(event: React.FormEvent<HTMLInputElement>) => {
                const val = Number(event.currentTarget.value)
                setInflateInput(val.toFixed(2))
                const firstInSession =
                  inflateEditSessionRef.current !== `${selectedObj.id}:active`
                if (firstInSession) {
                  inflateEditSessionRef.current = `${selectedObj.id}:active`
                }
                patchObject(
                  selectedObj.id,
                  (o) => applyInflateModifier(o, val),
                  firstInSession
                )
              }}
              onChange={() => {}}
              style={{
                width: "100%",
                accentColor: accent,
                cursor: "pointer",
                margin: 0,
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
              Be carefull. Too much inflate can destroy your model
            </div>
          </>
        )}
      </div>
    </>
  )
}
