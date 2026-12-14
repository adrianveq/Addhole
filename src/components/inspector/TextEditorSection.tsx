import * as React from "react"
import { LengthUnit, SceneObject, TextShapeData } from "../../types/editor"
import { useT } from "../../i18n/LanguageContext"
import { inp } from "../../styles/uiStyles"
import { AppearanceModeIcon } from "../AppearancePopover"
import { TextFontPicker, TextMmField, textFieldTitle } from "./TextControls"

export interface TextEditorSectionProps {
  selectedObj: SceneObject
  textSettings: TextShapeData
  lengthUnit: LengthUnit
  rSm: number
  accentBorder: string
  appearanceColor: string
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
  patchTextData: (partial: Partial<TextShapeData>, recordHistory?: boolean) => void
  syncTextObjectNameFromContent: (
    objectId: string,
    nextContent: string,
    editStart: { name: string; content: string }
  ) => void
  textEditSessionRef: React.MutableRefObject<string | null>
  textContentEditStartRef: React.MutableRefObject<{
    name: string
    content: string
  } | null>
}

export function TextEditorSection({
  selectedObj,
  textSettings,
  lengthUnit,
  rSm,
  accentBorder,
  appearanceColor,
  patchObject,
  patchTextData,
  syncTextObjectNameFromContent,
  textEditSessionRef,
  textContentEditStartRef,
}: TextEditorSectionProps) {
  const t = useT()

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        paddingBottom: 2,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          alignItems: "flex-start",
          gap: 8,
        }}
      >
        {[
          { kind: "solid", label: t("appearance.add") },
          { kind: "hole", label: t("appearance.hole") },
        ].map((option) => {
          const active =
            option.kind === "solid" ? !selectedObj.isHole : selectedObj.isHole
          return (
            <button
              key={option.kind}
              type="button"
              title={
                option.kind === "solid"
                  ? t("appearance.setAsSolid")
                  : t("appearance.setAsHole")
              }
              aria-label={option.label}
              onClick={() => {
                if (option.kind === "solid") {
                  patchObject(selectedObj.id, (o) => ({ ...o, isHole: false }))
                } else {
                  patchObject(selectedObj.id, (o) => ({ ...o, isHole: true }))
                }
              }}
              style={{
                width: 48,
                minHeight: 44,
                padding: "1px 4px",
                border: "none",
                borderRadius: rSm,
                background: "transparent",
                color: "#CBD5E1",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                gap: 5,
                cursor: "pointer",
              }}
            >
              <AppearanceModeIcon
                kind={option.kind as "solid" | "hole"}
                active={active}
                accentBorder={accentBorder}
                color={appearanceColor}
                isAssembly={selectedObj.isAssembly}
                isHole={selectedObj.isHole}
              />
              <span
                style={{
                  color: active ? "#FFFFFF" : "#CBD5E1",
                  fontSize: 11,
                  fontWeight: 700,
                  lineHeight: 1,
                }}
              >
                {option.label}
              </span>
            </button>
          )
        })}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={textFieldTitle}>{t("inspector.text.content")}</span>
        <input
          type="text"
          value={textSettings.content}
          onFocus={() => {
            textEditSessionRef.current = selectedObj.id
            textContentEditStartRef.current = {
              name: selectedObj.name,
              content: textSettings.content,
            }
          }}
          onChange={(event) => {
            patchTextData({ content: event.target.value }, false)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.currentTarget.blur()
            }
          }}
          onBlur={() => {
            const editStart = textContentEditStartRef.current
            textContentEditStartRef.current = null
            textEditSessionRef.current = null
            if (editStart) {
              syncTextObjectNameFromContent(
                selectedObj.id,
                textSettings.content,
                editStart
              )
            }
          }}
          style={{
            ...inp,
            height: 28,
            padding: "0 8px",
            fontSize: 12.5,
            textAlign: "left",
          }}
        />
      </div>
      <TextMmField
        label={t("inspector.text.size", { unit: lengthUnit })}
        valueMm={textSettings.sizeMm}
        lengthUnit={lengthUnit}
        minMm={lengthUnit === "mm" ? 0.5 : 0.05}
        stepMm={lengthUnit === "mm" ? 0.5 : 0.05}
        onChangeMm={(sizeMm) => patchTextData({ sizeMm }, false)}
        onBlurField={() => {
          textEditSessionRef.current = null
        }}
      />
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={textFieldTitle}>{t("inspector.text.font")}</span>
        <TextFontPicker
          value={textSettings.fontId}
          rSm={rSm}
          onChange={(fontId) => patchTextData({ fontId })}
        />
      </div>
      <TextMmField
        label={t("inspector.text.height", { unit: lengthUnit })}
        valueMm={textSettings.heightMm}
        lengthUnit={lengthUnit}
        minMm={lengthUnit === "mm" ? 0.1 : 0.01}
        stepMm={lengthUnit === "mm" ? 0.5 : 0.05}
        onChangeMm={(heightMm) => patchTextData({ heightMm }, false)}
        onBlurField={() => {
          textEditSessionRef.current = null
        }}
      />
      <TextMmField
        label={t("inspector.text.chamfer", { unit: lengthUnit })}
        valueMm={textSettings.chamferMm ?? 0}
        lengthUnit={lengthUnit}
        minMm={0}
        maxMm={Math.min(
          textSettings.sizeMm * 0.04,
          textSettings.heightMm * 0.45
        )}
        stepMm={lengthUnit === "mm" ? 0.1 : 0.01}
        onChangeMm={(chamferMm) => patchTextData({ chamferMm }, false)}
        onBlurField={() => {
          textEditSessionRef.current = null
        }}
      />
    </div>
  )
}
