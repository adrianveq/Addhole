import * as React from "react"
import {
  DEFAULT_CUT_CONNECTOR,
  type CutConnectorConfig,
  type CutConnectorType,
} from "../../types/editor"
import {
  DEFAULT_MAGNET_DEPTH_MM,
  DEFAULT_MAGNET_SIZE_MM,
  emitConnectorLivePreview,
} from "../../three/cutConnectors"
import { neutralChipBtn } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { fmt } from "../../utils/format"
import { useT } from "../../i18n/LanguageContext"
import { sectionHead, sectionTitle } from "./shared"
import { InspectorSliderRow } from "./InspectorSliderRow"

export interface CutConnectorControlsProps {
  connector: CutConnectorConfig | undefined
  onPatch: (patch: Partial<CutConnectorConfig>) => void
  autoSizeMm: number
  autoHeightMm: number
  rSm: number
  accent: string
}

const MODES: CutConnectorType[] = ["none", "key", "snap", "magnet", "dowel"]

function ConnectorModeIcon({ mode }: { mode: CutConnectorType }) {
  if (mode === "none") {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8.2" />
        <line x1="6.2" y1="6.2" x2="17.8" y2="17.8" />
      </svg>
    )
  }
  if (mode === "key") {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <line x1="3" y1="18.5" x2="21" y2="18.5" />
        <path d="M5.5 18.5L8 6.5H16L18.5 18.5Z" fill="currentColor" fillOpacity="0.28" />
      </svg>
    )
  }
  if (mode === "snap") {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <line x1="3" y1="19" x2="21" y2="19" />
        <path
          d="M7 19V12.5L5.2 10.7L7.8 5.2H10.5V13.2C10.5 14.1 11.2 14.7 12 14.7C12.8 14.7 13.5 14.1 13.5 13.2V5.2H16.2L18.8 10.7L17 12.5V19Z"
          fill="currentColor"
          fillOpacity="0.26"
        />
      </svg>
    )
  }
  if (mode === "magnet") {
    return (
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="8.2" fill="currentColor" fillOpacity="0.16" />
        <path
          d="M13 6.2L8.8 12.6H12L11 17.8L15.2 11.4H12L13 6.2Z"
          fill="currentColor"
          stroke="currentColor"
          strokeWidth="0.9"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="12" cy="6.2" rx="5.2" ry="2.2" fill="currentColor" fillOpacity="0.3" />
      <path d="M6.8 6.2V17.8C6.8 19 9.1 20 12 20C14.9 20 17.2 19 17.2 17.8V6.2" fill="currentColor" fillOpacity="0.18" />
    </svg>
  )
}

export function CutConnectorControls({
  connector: rawConnector,
  onPatch,
  autoSizeMm,
  autoHeightMm,
  rSm,
  accent,
}: CutConnectorControlsProps) {
  const t = useT()
  const [draft, setDraft] = React.useState<CutConnectorConfig>(
    () => rawConnector ?? DEFAULT_CUT_CONNECTOR
  )
  const draftRef = React.useRef<CutConnectorConfig>(draft)
  const dirtyRef = React.useRef(false)
  const rafRef = React.useRef<number | null>(null)
  const onPatchRef = React.useRef(onPatch)
  onPatchRef.current = onPatch

  // Sync external updates when not mid-drag
  React.useEffect(() => {
    if (dirtyRef.current) return
    const next = rawConnector ?? DEFAULT_CUT_CONNECTOR
    draftRef.current = next
    setDraft(next)
  }, [rawConnector])

  const flushRaf = React.useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const commitDraft = React.useCallback(() => {
    flushRaf()
    emitConnectorLivePreview(draftRef.current, false)
    if (!dirtyRef.current) return
    dirtyRef.current = false
    onPatchRef.current(draftRef.current)
  }, [flushRaf])

  const onSliderDraft = React.useCallback(
    (patch: Partial<CutConnectorConfig>, showTolerance = false) => {
      const next = { ...draftRef.current, ...patch }
      draftRef.current = next
      dirtyRef.current = true
      setDraft(next)
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null
          emitConnectorLivePreview(draftRef.current, showTolerance)
        })
      }
    },
    []
  )

  const applyImmediate = React.useCallback(
    (patch: Partial<CutConnectorConfig>) => {
      flushRaf()
      dirtyRef.current = false
      const next = { ...draftRef.current, ...patch }
      draftRef.current = next
      setDraft(next)
      emitConnectorLivePreview(next, false)
      onPatchRef.current(next)
    },
    [flushRaf]
  )

  React.useEffect(() => {
    return () => {
      flushRaf()
      if (dirtyRef.current) {
        dirtyRef.current = false
        onPatchRef.current(draftRef.current)
      }
    }
  }, [flushRaf])

  const isMagnet = draft.type === "magnet"
  const baseSizeMm = isMagnet ? DEFAULT_MAGNET_SIZE_MM : autoSizeMm
  const baseHeightMm = isMagnet ? DEFAULT_MAGNET_DEPTH_MM : autoHeightMm
  const maxSizeMm = Math.max(12, Math.floor(autoSizeMm * 2.5 * 10) / 10)
  const effectiveSizeMm = Math.min(
    maxSizeMm,
    draft.sizeMm > 0 ? draft.sizeMm : baseSizeMm
  )
  const effectiveHeightMm = draft.heightMm > 0 ? draft.heightMm : baseHeightMm

  const labelFor = (mode: CutConnectorType) =>
    mode === "none"
      ? t("inspector.cut.connectorNone")
      : mode === "key"
        ? t("inspector.cut.connectorKey")
        : mode === "snap"
          ? t("inspector.cut.connectorSnap")
          : mode === "magnet"
            ? t("inspector.cut.connectorMagnet")
            : t("inspector.cut.connectorDowel")

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        paddingTop: 10,
        borderTop: "1px solid rgba(255,255,255,0.12)",
      }}
    >
      <div style={sectionHead}>
        <span style={sectionTitle}>{t("inspector.cut.connector")}</span>
        {(draft.type === "key" || draft.type === "snap") && (
          <button
            type="button"
            title={t("inspector.cut.connectorFlip")}
            aria-label={t("inspector.cut.connectorFlip")}
            onClick={() => applyImmediate({ flipSide: !draftRef.current.flipSide })}
            style={{
              height: 22,
              padding: "0 6px",
              borderRadius: rSm,
              backgroundColor: "rgba(255,255,255,0.06)",
              border: "1px solid rgba(255,255,255,0.16)",
              color: "#E2E8F0",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <Icon name="invert" size={12} strokeWidth={2.1} />
          </button>
        )}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(5, 1fr)",
          gap: 5,
        }}
      >
        {MODES.map((mode) => {
          const active = draft.type === mode
          const label = labelFor(mode)
          return (
            <button
              key={mode}
              type="button"
              title={label}
              aria-label={label}
              aria-pressed={active}
              onClick={() => {
                const cur = draftRef.current
                if (cur.type === mode) return
                if (mode === "none") {
                  applyImmediate({ type: mode })
                  return
                }
                if (mode === "magnet") {
                  applyImmediate({
                    type: mode,
                    sizeMm: 0,
                    heightMm: 0,
                  })
                  return
                }
                // Lock current auto dimensions when enabling non-magnet connectors so
                // sliding the cut plane or changing point count never resizes them unexpectedly.
                const fromMagnet = cur.type === "magnet"
                applyImmediate({
                  type: mode,
                  sizeMm: !fromMagnet && cur.sizeMm > 0 ? cur.sizeMm : autoSizeMm,
                  heightMm: !fromMagnet && cur.heightMm > 0 ? cur.heightMm : autoHeightMm,
                })
              }}
              style={{
                ...neutralChipBtn(active),
                height: 32,
                width: "100%",
                padding: 0,
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <ConnectorModeIcon mode={mode} />
            </button>
          )
        })}
      </div>

      {draft.type !== "none" && (
        <>
          <InspectorSliderRow
            label={t("inspector.cut.connectorSize")}
            valueLabel={`${fmt(effectiveSizeMm)} mm`}
            value={effectiveSizeMm}
            min={2}
            max={maxSizeMm}
            step={0.1}
            accent={accent}
            canReset={
              isMagnet
                ? Math.abs(effectiveSizeMm - DEFAULT_MAGNET_SIZE_MM) >= 0.05
                : draft.sizeMm > 0
            }
            resetTitle={t("inspector.cut.resetParam")}
            resetAriaLabel={t("inspector.cut.connectorSize")}
            onReset={() => applyImmediate({ sizeMm: 0 })}
            onChange={(v) => onSliderDraft({ sizeMm: Math.min(maxSizeMm, v) })}
            onCommit={commitDraft}
          />
          <InspectorSliderRow
            label={
              draft.type === "magnet"
                ? t("inspector.cut.connectorDepth")
                : t("inspector.cut.connectorHeight")
            }
            valueLabel={`${fmt(effectiveHeightMm)} mm`}
            value={effectiveHeightMm}
            min={1}
            max={20}
            step={0.1}
            accent={accent}
            canReset={
              isMagnet
                ? Math.abs(effectiveHeightMm - DEFAULT_MAGNET_DEPTH_MM) >= 0.05
                : draft.heightMm > 0
            }
            resetTitle={t("inspector.cut.resetParam")}
            resetAriaLabel={t("inspector.cut.connectorHeight")}
            onReset={() => applyImmediate({ heightMm: 0 })}
            onChange={(v) => onSliderDraft({ heightMm: v })}
            onCommit={commitDraft}
          />
          <InspectorSliderRow
            label={t("inspector.cut.connectorTolerance")}
            valueLabel={`${fmt(draft.toleranceMm)} mm`}
            value={draft.toleranceMm}
            min={0}
            max={1}
            step={0.01}
            accent={accent}
            canReset={Math.abs(draft.toleranceMm - 0.2) >= 0.01}
            resetTitle={t("inspector.cut.resetParam")}
            resetAriaLabel={t("inspector.cut.connectorTolerance")}
            onReset={() => applyImmediate({ toleranceMm: 0.2 })}
            onCommit={commitDraft}
            onChange={(v) => onSliderDraft({ toleranceMm: v }, true)}
          />
        </>
      )}
    </div>
  )
}
