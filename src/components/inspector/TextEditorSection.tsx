import * as React from "react"
import {
  getTextFontFamilyVariants,
  getUnsupportedBeadChars,
  isBeadFontId,
  LengthUnit,
  SceneObject,
  TextFontId,
  TextShapeData,
} from "../../types/editor"
import { loadTextFont } from "../../three/textShape"
import { useT } from "../../i18n/LanguageContext"
import { inp, rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { AppearanceModeIcon } from "../AppearancePopover"
import { RESET_ORANGE, miniChip } from "./shared"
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
  const [letterSpacingDraftPct, setLetterSpacingDraftPct] = React.useState<
    number | null
  >(null)
  const letterSpacingRafRef = React.useRef<number | null>(null)
  const pendingLetterSpacingRef = React.useRef<number | null>(null)
  const patchTextDataRef = React.useRef(patchTextData)
  patchTextDataRef.current = patchTextData

  const flushPendingLetterSpacingRaf = React.useCallback(() => {
    if (letterSpacingRafRef.current !== null) {
      window.cancelAnimationFrame(letterSpacingRafRef.current)
      letterSpacingRafRef.current = null
    }
    const next = pendingLetterSpacingRef.current
    pendingLetterSpacingRef.current = null
    if (next !== null) {
      patchTextDataRef.current({ letterSpacing: next })
    }
  }, [])

  const queueLetterSpacing = React.useCallback((pct: number) => {
    const clamped = Math.max(-25, Math.min(50, Math.round(pct)))
    setLetterSpacingDraftPct(clamped)
    pendingLetterSpacingRef.current = clamped / 100
    if (letterSpacingRafRef.current !== null) return
    letterSpacingRafRef.current = window.requestAnimationFrame(() => {
      letterSpacingRafRef.current = null
      const next = pendingLetterSpacingRef.current
      pendingLetterSpacingRef.current = null
      if (next !== null) {
        patchTextDataRef.current({ letterSpacing: next })
      }
    })
  }, [])

  React.useEffect(() => {
    setLetterSpacingDraftPct(null)
    return () => {
      if (letterSpacingRafRef.current !== null) {
        window.cancelAnimationFrame(letterSpacingRafRef.current)
        letterSpacingRafRef.current = null
      }
      pendingLetterSpacingRef.current = null
    }
  }, [selectedObj.id])

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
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
                materialType={selectedObj.materialType}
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
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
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
            fontWeight: 400,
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
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={textFieldTitle}>
          {t("inspector.text.font")}
          {t("inspector.text.fontNote") && (
            <span style={{ fontWeight: 400 }}>{` ${t("inspector.text.fontNote")}`}</span>
          )}
        </span>
        <TextFontPicker
          value={textSettings.fontId}
          rSm={rSm}
          accentBorder={accentBorder}
          onChange={(fontId) => patchTextData({ fontId })}
        />
        {(() => {
          const isBead = isBeadFontId(textSettings.fontId)
          const unsupportedBeadChars = isBead
            ? getUnsupportedBeadChars(textSettings.content)
            : []
          if (unsupportedBeadChars.length > 0) {
            return (
              <div
                style={{
                  fontSize: 11.5,
                  lineHeight: 1.4,
                  color: "#FCD34D",
                  background: "rgba(245, 158, 11, 0.12)",
                  border: "1px solid rgba(245, 158, 11, 0.3)",
                  borderRadius: rSm,
                  padding: "6px 8px",
                  marginTop: 2,
                }}
              >
                {t("inspector.text.beadUnsupported", {
                  chars: unsupportedBeadChars.join(" "),
                })}
              </div>
            )
          }
          if (textSettings.fontId === "anton_regular") {
            return (
              <div style={{ fontSize: 11.5, lineHeight: 1.4, color: "#94A3B8", marginTop: 2 }}>
                {t("inspector.text.hintAnton")}
              </div>
            )
          }
          if (textSettings.fontId === "pacifico_regular") {
            return (
              <div style={{ fontSize: 11.5, lineHeight: 1.4, color: "#94A3B8", marginTop: 2 }}>
                {t("inspector.text.hintPacifico")}
              </div>
            )
          }
          return null
        })()}
        {isBeadFontId(textSettings.fontId) && (() => {
          const activeTier = textSettings.fontId.includes("_medium")
            ? "medium"
            : textSettings.fontId.includes("_large")
              ? "large"
              : "small"
          const activeSuffix = textSettings.fontId.endsWith("_cut")
            ? "_cut"
            : textSettings.fontId.endsWith("_open")
              ? "_open"
              : ""
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 2 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={textFieldTitle} title={t("inspector.text.beadPresetHint", { tier: "S/M/L", size: "5.6 / 7.2 / 10.0" })}>
                  {t("inspector.text.beadPresets")}
                </span>
                <div style={{ display: "flex", gap: 4 }}>
                  {(
                    [
                      { tier: "small", tierLabel: "S", label: "S · 5.6 mm", sizeMm: 5.6 },
                      { tier: "medium", tierLabel: "M", label: "M · 7.2 mm", sizeMm: 7.2 },
                      { tier: "large", tierLabel: "L", label: "L · 10.0 mm", sizeMm: 10.0 },
                    ] as const
                  ).map((preset) => {
                    const active = activeTier === preset.tier
                    const targetFontId = `bead_${preset.tier}${activeSuffix}` as TextFontId
                    return (
                      <button
                        key={preset.tier}
                        type="button"
                        title={t("inspector.text.beadPresetHint", {
                          tier: preset.tierLabel,
                          size: preset.sizeMm.toFixed(1),
                        })}
                        onClick={() => {
                          void loadTextFont(targetFontId).then((loaded) => {
                            if (loaded) {
                              patchTextData({
                                fontId: targetFontId,
                                sizeMm: preset.sizeMm,
                              })
                            }
                          })
                        }}
                        style={{
                          flex: 1,
                          height: 26,
                          borderRadius: rSm,
                          border: active
                            ? `1px solid ${accentBorder}`
                            : "1px solid rgba(255,255,255,0.12)",
                          background: active
                            ? "rgba(13,148,136,0.22)"
                            : "rgba(255,255,255,0.04)",
                          color: "#F8FAFC",
                          fontSize: 11,
                          cursor: "pointer",
                          padding: "0 4px",
                        }}
                      >
                        {preset.label}
                      </button>
                    )
                  })}
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                <span style={textFieldTitle}>{t("inspector.text.beadStyleTitle")}</span>
                <div style={{ display: "flex", gap: 4 }}>
                  {(
                    [
                      {
                        suffix: "",
                        label: t("inspector.text.beadStyleRaised"),
                        hint: t("inspector.text.beadStyleRaisedHint"),
                      },
                      {
                        suffix: "_cut",
                        label: t("inspector.text.beadStyleCut"),
                        hint: t("inspector.text.beadStyleCutHint"),
                      },
                      {
                        suffix: "_open",
                        label: t("inspector.text.beadStyleOpen"),
                        hint: t("inspector.text.beadStyleOpenHint"),
                      },
                    ] as const
                  ).map((styleOpt) => {
                    const active = activeSuffix === styleOpt.suffix
                    const targetFontId = `bead_${activeTier}${styleOpt.suffix}` as TextFontId
                    return (
                      <button
                        key={styleOpt.suffix || "raised"}
                        type="button"
                        title={styleOpt.hint}
                        onClick={() => {
                          if (active) return
                          void loadTextFont(targetFontId).then((loaded) => {
                            if (loaded) patchTextData({ fontId: targetFontId })
                          })
                        }}
                        style={{
                          flex: 1,
                          height: 28,
                          borderRadius: rSm,
                          border: active
                            ? `1px solid ${accentBorder}`
                            : "1px solid rgba(255,255,255,0.12)",
                          background: active
                            ? "rgba(13,148,136,0.22)"
                            : "rgba(255,255,255,0.04)",
                          color: "#F8FAFC",
                          fontSize: 11.5,
                          cursor: active ? "default" : "pointer",
                          padding: "0 6px",
                        }}
                      >
                        {styleOpt.label}
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )
        })()}
        {!isBeadFontId(textSettings.fontId) && (() => {
          const variants = getTextFontFamilyVariants(textSettings.fontId)
          if (variants.length < 2) return null
          const useGrid = variants.length > 4
          return (
            <div
              style={
                useGrid
                  ? {
                      display: "grid",
                      gridTemplateColumns: "repeat(3, 1fr)",
                      gap: 4,
                      marginTop: 2,
                    }
                  : { display: "flex", gap: 4, marginTop: 2 }
              }
            >
              {variants.map((variant) => {
                const active = variant.id === textSettings.fontId
                return (
                  <button
                    key={variant.id}
                    type="button"
                    onClick={() => {
                      if (active) return
                      void loadTextFont(variant.id).then((loaded) => {
                        if (loaded) patchTextData({ fontId: variant.id })
                      })
                    }}
                    style={{
                      flex: useGrid ? undefined : 1,
                      height: 28,
                      borderRadius: rSm,
                      border: active
                        ? `1px solid ${accentBorder}`
                        : "1px solid rgba(255,255,255,0.12)",
                      background: active
                        ? "rgba(13,148,136,0.22)"
                        : "rgba(255,255,255,0.04)",
                      color: "#F8FAFC",
                      fontSize: useGrid ? 11 : 12,
                      cursor: active ? "default" : "pointer",
                      padding: "0 6px",
                    }}
                  >
                    {variant.label}
                  </button>
                )
              })}
            </div>
          )
        })()}
      </div>
      {(() => {
        const storeLetterSpacingPct = Math.round(
          (textSettings.letterSpacing ?? 0) * 100
        )
        const letterSpacingPct = letterSpacingDraftPct ?? storeLetterSpacingPct
        const clampedPct = Math.max(-25, Math.min(50, letterSpacingPct))
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={textFieldTitle}>
                  {t("inspector.text.letterSpacing")}
                </span>
                <button
                  type="button"
                  disabled={clampedPct === 0 && storeLetterSpacingPct === 0}
                  title={t("inspector.cut.resetParam")}
                  aria-label={`${t("inspector.cut.resetParam")}: ${t("inspector.text.letterSpacing")}`}
                  onClick={() => {
                    if (letterSpacingRafRef.current !== null) {
                      window.cancelAnimationFrame(letterSpacingRafRef.current)
                      letterSpacingRafRef.current = null
                    }
                    pendingLetterSpacingRef.current = null
                    setLetterSpacingDraftPct(null)
                    if (clampedPct === 0 && storeLetterSpacingPct === 0) return
                    textEditSessionRef.current = null
                    patchTextData({ letterSpacing: 0 })
                    textEditSessionRef.current = null
                  }}
                  style={{
                    ...miniChip(),
                    color: RESET_ORANGE,
                    opacity:
                      clampedPct === 0 && storeLetterSpacingPct === 0
                        ? 0.35
                        : 1,
                    cursor:
                      clampedPct === 0 && storeLetterSpacingPct === 0
                        ? "default"
                        : "pointer",
                  }}
                >
                  <Icon name="reset" size={10} />
                </button>
              </div>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: accentBorder,
                }}
              >
                {letterSpacingPct > 0
                  ? `+${letterSpacingPct}%`
                  : `${letterSpacingPct}%`}
              </span>
            </div>
            <input
              type="range"
              aria-label={t("inspector.text.letterSpacing")}
              min={-25}
              max={50}
              step={1}
              value={clampedPct}
              onPointerDown={() => {
                textEditSessionRef.current = null
              }}
              onInput={(event: React.FormEvent<HTMLInputElement>) => {
                const pct = Number(event.currentTarget.value)
                if (Number.isFinite(pct)) {
                  queueLetterSpacing(pct)
                }
              }}
              onChange={() => {}}
              onPointerUp={() => {
                flushPendingLetterSpacingRaf()
                setLetterSpacingDraftPct(null)
                textEditSessionRef.current = null
              }}
              onPointerCancel={() => {
                flushPendingLetterSpacingRaf()
                setLetterSpacingDraftPct(null)
                textEditSessionRef.current = null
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
                  flushPendingLetterSpacingRaf()
                  setLetterSpacingDraftPct(null)
                  textEditSessionRef.current = null
                }
              }}
              onBlur={() => {
                flushPendingLetterSpacingRaf()
                setLetterSpacingDraftPct(null)
                textEditSessionRef.current = null
              }}
              style={{
                width: "100%",
                accentColor: accentBorder,
                cursor: "pointer",
                margin: 0,
                ...rangePctStyle(clampedPct, -25, 50),
              }}
            />
          </div>
        )
      })()}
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
      {(() => {
        const offsetMm = Math.max(
          -10,
          Math.min(10, textSettings.surfaceOffsetMm ?? 0)
        )
        const displayOffset =
          lengthUnit === "cm" ? offsetMm / 10 : offsetMm
        const formattedOffset =
          Math.abs(offsetMm) < 1e-4
            ? `0 ${lengthUnit}`
            : `${offsetMm > 0 ? "+" : ""}${displayOffset.toFixed(lengthUnit === "cm" ? 2 : 1)} ${lengthUnit}`
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span
                  style={textFieldTitle}
                  title={t("inspector.text.surfaceOffsetHint")}
                >
                  {t("inspector.text.surfaceOffset", { unit: lengthUnit })}
                </span>
                <button
                  type="button"
                  disabled={Math.abs(offsetMm) < 1e-4}
                  title={t("inspector.cut.resetParam")}
                  aria-label={`${t("inspector.cut.resetParam")}: ${t("inspector.text.surfaceOffset", { unit: lengthUnit })}`}
                  onClick={() => {
                    if (Math.abs(offsetMm) < 1e-4) return
                    textEditSessionRef.current = null
                    patchTextData({ surfaceOffsetMm: 0 })
                    textEditSessionRef.current = null
                  }}
                  style={{
                    ...miniChip(),
                    color: RESET_ORANGE,
                    opacity: Math.abs(offsetMm) < 1e-4 ? 0.35 : 1,
                    cursor: Math.abs(offsetMm) < 1e-4 ? "default" : "pointer",
                  }}
                >
                  <Icon name="reset" size={10} />
                </button>
              </div>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: accentBorder,
                }}
              >
                {formattedOffset}
              </span>
            </div>
            <input
              type="range"
              aria-label={t("inspector.text.surfaceOffset", { unit: lengthUnit })}
              title={t("inspector.text.surfaceOffsetHint")}
              min={-10}
              max={10}
              step={0.1}
              value={offsetMm}
              onPointerDown={() => {
                textEditSessionRef.current = null
              }}
              onInput={(event: React.FormEvent<HTMLInputElement>) => {
                const nextMm = Number(event.currentTarget.value)
                if (Number.isFinite(nextMm)) {
                  patchTextData({ surfaceOffsetMm: nextMm }, false)
                }
              }}
              onChange={() => {}}
              onPointerUp={() => {
                textEditSessionRef.current = null
              }}
              onBlur={() => {
                textEditSessionRef.current = null
              }}
              style={{
                width: "100%",
                accentColor: accentBorder,
                cursor: "pointer",
                margin: 0,
                ...rangePctStyle(offsetMm, -10, 10),
              }}
            />
          </div>
        )
      })()}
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
