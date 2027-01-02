import * as React from "react"
import { LengthUnit } from "../types/editor"
import { lengthFromDisplay, lengthToDisplay } from "../utils/dimUnits"
import { fmtTransform } from "../utils/format"
import { formatMeasurePrefix, MEASURE_COLOR_CSS } from "../three/measureTool"
import { dimensionArrow } from "./viewport/CalloutOverlays"
import { useT } from "../i18n/LanguageContext"
import { UI_COLORS } from "../styles/uiStyles"

export interface SavedMeasurementScreenItem {
  id: string
  pointAScreen: { x: number; y: number }
  pointBScreen: { x: number; y: number }
  dimAScreen: { x: number; y: number }
  dimBScreen: { x: number; y: number }
  labelScreen: { x: number; y: number }
  distanceCm: number
  label?: string
  kind?: "distance" | "edge" | "circle" | "arc"
  isCurvedEdge?: boolean
  chainScreen?: Array<{ x: number; y: number }>
}

export interface MeasureOverlayProps {
  active: boolean
  hoverScreen: { x: number; y: number } | null
  objectCentersScreen?: Array<{ x: number; y: number; isMain?: boolean }>
  hoverEdgeScreen?: [{ x: number; y: number }, { x: number; y: number }] | null
  hoverChainScreen?: Array<{ x: number; y: number }> | null
  hoverFeatureKind?: "edge" | "circle" | "arc" | null
  hoverFeatureIsCurved?: boolean
  hoverFeatureCenterScreen?: { x: number; y: number } | null
  hoverEdgeLabelScreen?: { x: number; y: number } | null
  hoverEdgeDistanceCm?: number
  activeKind?: "distance" | "edge" | "circle" | "arc"
  activeIsCurved?: boolean
  touchAiming?: boolean
  pointAScreen: { x: number; y: number } | null
  pointBScreen: { x: number; y: number } | null
  dimAScreen?: { x: number; y: number } | null
  dimBScreen?: { x: number; y: number } | null
  labelScreen: { x: number; y: number } | null
  distanceCm: number
  confirmed?: boolean
  lengthUnit: LengthUnit
  canScale: boolean
  onScaleByFactor: (factor: number) => void
  onScaleSavedMeasurement?: (id: string, factor: number) => void
  onStartDragSavedMeasurementOffset?: (id: string, e: React.PointerEvent) => void
  savedItems?: SavedMeasurementScreenItem[]
  flashingMeasure?: { id: string; seq: number } | null
}

export interface MeasureOverlayState {
  active: boolean
  hoverScreen: { x: number; y: number } | null
  objectCentersScreen?: Array<{ x: number; y: number; isMain?: boolean }>
  hoverEdgeScreen: [{ x: number; y: number }, { x: number; y: number }] | null
  hoverChainScreen?: Array<{ x: number; y: number }> | null
  hoverFeatureKind?: "edge" | "circle" | "arc" | null
  hoverFeatureIsCurved?: boolean
  hoverFeatureCenterScreen?: { x: number; y: number } | null
  hoverEdgeLabelScreen?: { x: number; y: number } | null
  hoverEdgeDistanceCm?: number
  activeKind?: "distance" | "edge" | "circle" | "arc"
  activeIsCurved?: boolean
  touchAiming?: boolean
  pointAScreen: { x: number; y: number } | null
  pointBScreen: { x: number; y: number } | null
  dimAScreen: { x: number; y: number } | null
  dimBScreen: { x: number; y: number } | null
  labelScreen: { x: number; y: number } | null
  distanceCm: number
  confirmed: boolean
  canScale: boolean
  savedItems?: SavedMeasurementScreenItem[]
}

export function MeasureOverlayHost({
  updaterRef,
  lengthUnit,
  onScaleByFactor,
  onScaleSavedMeasurement,
  onStartDragSavedMeasurementOffset,
  flashingMeasure,
}: {
  updaterRef: React.MutableRefObject<((next: MeasureOverlayState) => void) | null>
  lengthUnit: LengthUnit
  onScaleByFactor: (factor: number) => void
  onScaleSavedMeasurement?: (id: string, factor: number) => void
  onStartDragSavedMeasurementOffset?: (id: string, e: React.PointerEvent) => void
  flashingMeasure?: { id: string; seq: number } | null
}) {
  const [state, setState] = React.useState<MeasureOverlayState>({
    active: false,
    hoverScreen: null,
    hoverEdgeScreen: null,
    pointAScreen: null,
    pointBScreen: null,
    dimAScreen: null,
    dimBScreen: null,
    labelScreen: null,
    distanceCm: 0,
    confirmed: false,
    canScale: false,
  })

  React.useEffect(() => {
    updaterRef.current = setState
    return () => {
      if (updaterRef.current === setState) {
        updaterRef.current = null
      }
    }
  }, [updaterRef])

  return (
    <MeasureOverlay
      {...state}
      lengthUnit={lengthUnit}
      onScaleByFactor={onScaleByFactor}
      onScaleSavedMeasurement={onScaleSavedMeasurement}
      onStartDragSavedMeasurementOffset={onStartDragSavedMeasurementOffset}
      flashingMeasure={flashingMeasure}
    />
  )
}

export function MeasureOverlay({
  active,
  hoverScreen,
  objectCentersScreen,
  hoverEdgeScreen,
  hoverChainScreen,
  hoverFeatureKind,
  hoverFeatureIsCurved = false,
  hoverFeatureCenterScreen,
  hoverEdgeLabelScreen,
  hoverEdgeDistanceCm = 0,
  activeKind = "distance",
  activeIsCurved = false,
  touchAiming = false,
  pointAScreen,
  pointBScreen,
  dimAScreen,
  dimBScreen,
  labelScreen,
  distanceCm,
  confirmed = false,
  lengthUnit,
  canScale,
  onScaleByFactor,
  onScaleSavedMeasurement,
  onStartDragSavedMeasurementOffset,
  savedItems = [],
  flashingMeasure,
}: MeasureOverlayProps) {
  const t = useT()
  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState("")
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const [editingSavedId, setEditingSavedId] = React.useState<string | null>(null)
  const [savedDraft, setSavedDraft] = React.useState("")
  const savedInputRef = React.useRef<HTMLInputElement | null>(null)
  const savedDragMovedRef = React.useRef(false)

  React.useEffect(() => {
    if (!active || !pointBScreen) setEditing(false)
  }, [active, pointBScreen])

  React.useEffect(() => {
    if (editing) {
      requestAnimationFrame(() => {
        inputRef.current?.focus()
        inputRef.current?.select()
      })
    }
  }, [editing])

  if (!active && savedItems.length === 0) return null

  const endScreen = pointBScreen ?? (pointAScreen ? hoverScreen : null)
  const lineA = pointBScreen ? (dimAScreen ?? pointAScreen) : pointAScreen
  const lineB = pointBScreen ? (dimBScreen ?? pointBScreen) : endScreen
  const showLabel = !!labelScreen && !!lineA && !!lineB && distanceCm > 0
  const displayVal = lengthToDisplay(distanceCm, lengthUnit)
  const formatted = fmtTransform(displayVal)

  const commit = () => {
    const parsed = parseFloat(draft.replace(",", "."))
    setEditing(false)
    if (!Number.isFinite(parsed) || parsed <= 0) return
    const targetCm = lengthFromDisplay(parsed, lengthUnit)
    if (targetCm <= 0 || distanceCm <= 0) return
    const factor = targetCm / distanceCm
    if (Math.abs(factor - 1) > 1e-6) {
      onScaleByFactor(factor)
    }
  }

  const block = (e: React.SyntheticEvent) => {
    e.stopPropagation()
  }

  return (
    <>
      {savedItems.length > 0 && (
        <style>{`
          @keyframes measureFlashLine {
            0%, 100% { stroke: ${MEASURE_COLOR_CSS}; stroke-width: 1.5; }
            40% { stroke: #E9D5FF; stroke-width: 2.6; }
          }
          @keyframes measureFlashPill {
            0%, 100% { transform: scale(1); background-color: var(--addhole-bg-overlay, rgba(24, 30, 38, 0.92)); }
            40% { transform: scale(1.06); background-color: rgba(168, 85, 247, 0.48); border-color: #E9D5FF; }
          }
        `}</style>
      )}
      <svg
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
          zIndex: 5,
        }}
      >
        {savedItems.map((item) => {
          const isFlashing = flashingMeasure?.id === item.id
          const isCurved = Boolean(item.isCurvedEdge)
          return (
          <React.Fragment key={isFlashing ? `${item.id}-f-${flashingMeasure!.seq}` : item.id}>
            {item.chainScreen && item.chainScreen.length >= 2 && (
              <polyline
                points={item.chainScreen.map((p) => `${p.x},${p.y}`).join(" ")}
                fill="none"
                stroke={isFlashing ? "#E9D5FF" : MEASURE_COLOR_CSS}
                strokeWidth={isFlashing ? 3 : isCurved ? 2.2 : 1.5}
                strokeOpacity={isFlashing ? 0.95 : isCurved ? 0.85 : 0.45}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            )}
            {isCurved ? (
              <>
                <line
                  x1={item.pointAScreen.x}
                  y1={item.pointAScreen.y}
                  x2={item.labelScreen.x}
                  y2={item.labelScreen.y}
                  stroke={isFlashing ? "#E9D5FF" : MEASURE_COLOR_CSS}
                  strokeWidth={1.25}
                  strokeDasharray="3 3"
                  opacity={0.75}
                />
                <circle
                  cx={item.pointAScreen.x}
                  cy={item.pointAScreen.y}
                  r={3.5}
                  fill={MEASURE_COLOR_CSS}
                  stroke="#F8FAFC"
                  strokeWidth={1.25}
                />
              </>
            ) : (
              <>
                <line
                  x1={item.pointAScreen.x}
                  y1={item.pointAScreen.y}
                  x2={item.dimAScreen.x}
                  y2={item.dimAScreen.y}
                  stroke={isFlashing ? "#E9D5FF" : "#94A3B8"}
                  strokeWidth={isFlashing ? 1.5 : 1}
                  opacity={isFlashing ? 0.85 : 0.45}
                />
                <line
                  x1={item.pointBScreen.x}
                  y1={item.pointBScreen.y}
                  x2={item.dimBScreen.x}
                  y2={item.dimBScreen.y}
                  stroke={isFlashing ? "#E9D5FF" : "#94A3B8"}
                  strokeWidth={isFlashing ? 1.5 : 1}
                  opacity={isFlashing ? 0.85 : 0.45}
                />
                <line
                  x1={item.dimAScreen.x}
                  y1={item.dimAScreen.y}
                  x2={item.dimBScreen.x}
                  y2={item.dimBScreen.y}
                  stroke={MEASURE_COLOR_CSS}
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  opacity={isFlashing ? 1 : 0.9}
                  style={isFlashing ? { animation: "measureFlashLine 0.65s ease-out" } : undefined}
                />
                {onStartDragSavedMeasurementOffset && (
                  <line
                    x1={item.dimAScreen.x}
                    y1={item.dimAScreen.y}
                    x2={item.dimBScreen.x}
                    y2={item.dimBScreen.y}
                    stroke="transparent"
                    strokeWidth={28}
                    strokeLinecap="round"
                    style={{ pointerEvents: "stroke", cursor: "grab", touchAction: "none" }}
                    onPointerDown={(e) => {
                      e.preventDefault()
                      block(e)
                      onStartDragSavedMeasurementOffset(item.id, e)
                    }}
                    onPointerUp={block}
                    onClick={block}
                  />
                )}
                <path
                  d={dimensionArrow(
                    item.dimAScreen.x,
                    item.dimAScreen.y,
                    item.dimBScreen.x,
                    item.dimBScreen.y,
                    true
                  )}
                  fill={MEASURE_COLOR_CSS}
                  opacity={0.9}
                />
                <path
                  d={dimensionArrow(
                    item.dimAScreen.x,
                    item.dimAScreen.y,
                    item.dimBScreen.x,
                    item.dimBScreen.y,
                    false
                  )}
                  fill={MEASURE_COLOR_CSS}
                  opacity={0.9}
                />
                <circle
                  cx={item.pointAScreen.x}
                  cy={item.pointAScreen.y}
                  r={3.5}
                  fill={MEASURE_COLOR_CSS}
                  stroke="#F8FAFC"
                  strokeWidth={1.25}
                />
                <circle
                  cx={item.pointBScreen.x}
                  cy={item.pointBScreen.y}
                  r={3.5}
                  fill={MEASURE_COLOR_CSS}
                  stroke="#F8FAFC"
                  strokeWidth={1.25}
                />
              </>
            )}
          </React.Fragment>
          )
        })}
        {active && activeIsCurved && pointAScreen && labelScreen && (
          <line
            x1={pointAScreen.x}
            y1={pointAScreen.y}
            x2={labelScreen.x}
            y2={labelScreen.y}
            stroke={MEASURE_COLOR_CSS}
            strokeWidth={1.25}
            strokeDasharray="3 3"
            opacity={0.85}
          />
        )}
        {active && !activeIsCurved && pointAScreen && pointBScreen && dimAScreen && dimBScreen && (
          <>
            <line
              x1={pointAScreen.x}
              y1={pointAScreen.y}
              x2={dimAScreen.x}
              y2={dimAScreen.y}
              stroke="#94A3B8"
              strokeWidth={1}
              opacity={0.45}
            />
            <line
              x1={pointBScreen.x}
              y1={pointBScreen.y}
              x2={dimBScreen.x}
              y2={dimBScreen.y}
              stroke="#94A3B8"
              strokeWidth={1}
              opacity={0.45}
            />
          </>
        )}
        {!activeIsCurved && lineA && lineB && (
          <>
            <line
              x1={lineA.x}
              y1={lineA.y}
              x2={lineB.x}
              y2={lineB.y}
              stroke={MEASURE_COLOR_CSS}
              strokeWidth={1.5}
              strokeDasharray={pointBScreen ? undefined : "5 4"}
              strokeLinecap="round"
              opacity={0.9}
            />
            {pointBScreen && (
              <>
                <path
                  d={dimensionArrow(lineA.x, lineA.y, lineB.x, lineB.y, true)}
                  fill={MEASURE_COLOR_CSS}
                  opacity={0.9}
                />
                <path
                  d={dimensionArrow(lineA.x, lineA.y, lineB.x, lineB.y, false)}
                  fill={MEASURE_COLOR_CSS}
                  opacity={0.9}
                />
              </>
            )}
          </>
        )}
        {hoverChainScreen && hoverChainScreen.length >= 2 && (
          <polyline
            points={hoverChainScreen.map((p) => `${p.x},${p.y}`).join(" ")}
            fill="none"
            stroke="#E9D5FF"
            strokeWidth={4}
            strokeOpacity={0.85}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}
        {hoverFeatureCenterScreen && (hoverFeatureKind === "circle" || hoverFeatureKind === "arc") && (
          <g opacity={0.9}>
            <line
              x1={hoverFeatureCenterScreen.x - 6}
              y1={hoverFeatureCenterScreen.y}
              x2={hoverFeatureCenterScreen.x + 6}
              y2={hoverFeatureCenterScreen.y}
              stroke="#E9D5FF"
              strokeWidth={1.6}
            />
            <line
              x1={hoverFeatureCenterScreen.x}
              y1={hoverFeatureCenterScreen.y - 6}
              x2={hoverFeatureCenterScreen.x}
              y2={hoverFeatureCenterScreen.y + 6}
              stroke="#E9D5FF"
              strokeWidth={1.6}
            />
          </g>
        )}
        {hoverEdgeScreen && (
          <line
            x1={hoverEdgeScreen[0].x}
            y1={hoverEdgeScreen[0].y}
            x2={hoverEdgeScreen[1].x}
            y2={hoverEdgeScreen[1].y}
            stroke="#E9D5FF"
            strokeWidth={4}
            strokeOpacity={0.75}
            strokeLinecap="round"
          />
        )}
        {objectCentersScreen?.map((c, idx) => (
          <circle
            key={`center-${idx}`}
            cx={c.x}
            cy={c.y}
            r={c.isMain ? 3.2 : 2.2}
            fill={MEASURE_COLOR_CSS}
            opacity={c.isMain ? 0.8 : 0.5}
          />
        ))}
        {hoverScreen && (!pointBScreen || confirmed) && (
          <g>
            {touchAiming && (
              <>
                <circle
                  cx={hoverScreen.x}
                  cy={hoverScreen.y}
                  r={18}
                  fill="rgba(168, 85, 247, 0.14)"
                  stroke={MEASURE_COLOR_CSS}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                />
                <line x1={hoverScreen.x - 24} y1={hoverScreen.y} x2={hoverScreen.x - 9} y2={hoverScreen.y} stroke="#E9D5FF" strokeWidth={1.5} />
                <line x1={hoverScreen.x + 9} y1={hoverScreen.y} x2={hoverScreen.x + 24} y2={hoverScreen.y} stroke="#E9D5FF" strokeWidth={1.5} />
                <line x1={hoverScreen.x} y1={hoverScreen.y - 24} x2={hoverScreen.x} y2={hoverScreen.y - 9} stroke="#E9D5FF" strokeWidth={1.5} />
                <line x1={hoverScreen.x} y1={hoverScreen.y + 9} x2={hoverScreen.x} y2={hoverScreen.y + 24} stroke="#E9D5FF" strokeWidth={1.5} />
              </>
            )}
            <circle
              cx={hoverScreen.x}
              cy={hoverScreen.y}
              r={touchAiming ? 6 : 5}
              fill="rgba(168, 85, 247, 0.35)"
              stroke="#E9D5FF"
              strokeWidth={2}
            />
          </g>
        )}
        {pointAScreen && (
          <circle
            cx={pointAScreen.x}
            cy={pointAScreen.y}
            r={5.5}
            fill={MEASURE_COLOR_CSS}
            stroke="#FFFFFF"
            strokeWidth={2}
          />
        )}
        {pointBScreen && (
          <circle
            cx={pointBScreen.x}
            cy={pointBScreen.y}
            r={5.5}
            fill={MEASURE_COLOR_CSS}
            stroke="#FFFFFF"
            strokeWidth={2}
          />
        )}
      </svg>

      {savedItems.map((item) => {
        const isFlashing = flashingMeasure?.id === item.id
        const displaySaved = lengthToDisplay(item.distanceCm, lengthUnit)
        const itemText =
          item.label ||
          `${item.isCurvedEdge ? "L " : formatMeasurePrefix(item.kind)}${fmtTransform(displaySaved)}`
        const isEditingThis = editingSavedId === item.id
        const commitSaved = () => {
          const parsed = parseFloat(savedDraft.replace(",", "."))
          setEditingSavedId(null)
          if (!Number.isFinite(parsed) || parsed <= 0) return
          const targetCm = lengthFromDisplay(parsed, lengthUnit)
          if (targetCm <= 0 || item.distanceCm <= 0) return
          const factor = targetCm / item.distanceCm
          if (Math.abs(factor - 1) > 1e-6) {
            onScaleSavedMeasurement?.(item.id, factor)
          }
        }
        return (
          <div
            key={isFlashing ? `lbl-${item.id}-f-${flashingMeasure!.seq}` : `lbl-${item.id}`}
            style={{
              position: "absolute",
              left: item.labelScreen.x,
              top: item.labelScreen.y,
              transform: "translate(-50%, -50%)",
              zIndex: 6,
              pointerEvents: "auto",
            }}
            onPointerDown={block}
            onPointerUp={block}
            onClick={block}
          >
            {isEditingThis ? (
              <input
                ref={savedInputRef}
                className="addhole-num-input"
                type="text"
                inputMode="decimal"
                value={savedDraft}
                onChange={(e) => setSavedDraft(e.target.value)}
                onBlur={commitSaved}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === "Enter") {
                    e.preventDefault()
                    commitSaved()
                  } else if (e.key === "Escape") {
                    e.preventDefault()
                    setEditingSavedId(null)
                  }
                }}
                style={{
                  width: 78,
                  height: 24,
                  borderRadius: 6,
                  border: `1px solid ${MEASURE_COLOR_CSS}`,
                  backgroundColor: UI_COLORS.pillBg,
                  color: UI_COLORS.text,
                  padding: "0 6px",
                  fontSize: 12,
                  fontWeight: 700,
                  textAlign: "center",
                  outline: "none",
                  boxSizing: "border-box",
                  boxShadow: `0 0 0 1px ${MEASURE_COLOR_CSS}, 0 4px 14px rgba(0,0,0,0.4)`,
                }}
              />
            ) : (
              <button
                type="button"
                title={t("measure.clickToScale")}
                onPointerDown={(e) => {
                  block(e)
                  if (!onStartDragSavedMeasurementOffset || e.button !== 0) return
                  savedDragMovedRef.current = false
                  const sx = e.clientX
                  const sy = e.clientY
                  const pid = e.pointerId
                  let dragging = false
                  const onMove = (ev: PointerEvent) => {
                    if (ev.pointerId !== pid) return
                    if (!dragging && Math.hypot(ev.clientX - sx, ev.clientY - sy) >= 5) {
                      dragging = true
                      savedDragMovedRef.current = true
                      onStartDragSavedMeasurementOffset(item.id, e)
                      window.removeEventListener("pointermove", onMove, true)
                      window.removeEventListener("pointerup", onEnd, true)
                      window.removeEventListener("pointercancel", onEnd, true)
                    }
                  }
                  const onEnd = (ev: PointerEvent) => {
                    if (ev.pointerId !== pid) return
                    window.removeEventListener("pointermove", onMove, true)
                    window.removeEventListener("pointerup", onEnd, true)
                    window.removeEventListener("pointercancel", onEnd, true)
                  }
                  window.addEventListener("pointermove", onMove, true)
                  window.addEventListener("pointerup", onEnd, true)
                  window.addEventListener("pointercancel", onEnd, true)
                }}
                onClick={() => {
                  if (savedDragMovedRef.current) {
                    savedDragMovedRef.current = false
                    return
                  }
                  setSavedDraft(fmtTransform(displaySaved))
                  setEditingSavedId(item.id)
                  requestAnimationFrame(() => {
                    savedInputRef.current?.focus()
                    savedInputRef.current?.select()
                  })
                }}
                style={{
                  height: 24,
                  borderRadius: 6,
                  border: `1px solid ${MEASURE_COLOR_CSS}`,
                  backgroundColor: UI_COLORS.overlayBg,
                  color: UI_COLORS.text,
                  padding: "0 8px",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: onStartDragSavedMeasurementOffset ? "grab" : "pointer",
                  touchAction: "none",
                  boxShadow: `0 0 0 1px ${MEASURE_COLOR_CSS}, 0 4px 14px rgba(0,0,0,0.35)`,
                  whiteSpace: "nowrap",
                  ...(isFlashing ? { animation: "measureFlashPill 0.65s ease-out" } : {}),
                }}
              >
                {itemText}
              </button>
            )}
          </div>
        )
      })}
      {active &&
        !showLabel &&
        (hoverEdgeScreen || (hoverChainScreen && hoverChainScreen.length >= 2)) &&
        hoverEdgeLabelScreen &&
        hoverEdgeDistanceCm > 0 && (
          <div
            style={{
              position: "absolute",
              left: hoverEdgeLabelScreen.x,
              top: hoverEdgeLabelScreen.y,
              transform: "translate(-50%, -50%)",
              zIndex: 6,
              pointerEvents: "none",
              opacity: 0.88,
            }}
          >
            <div
              style={{
                height: 20,
                display: "inline-flex",
                alignItems: "center",
                borderRadius: 5,
                border: "1px solid rgba(168, 85, 247, 0.72)",
                backgroundColor: UI_COLORS.pillBgSoft,
                color: "#E9D5FF",
                padding: "0 6px",
                fontSize: 11,
                fontWeight: 600,
                boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
                whiteSpace: "nowrap",
              }}
            >
              {hoverFeatureIsCurved ? "L " : formatMeasurePrefix(hoverFeatureKind ?? undefined)}
              {fmtTransform(lengthToDisplay(hoverEdgeDistanceCm, lengthUnit))}
            </div>
          </div>
        )}
      {active && showLabel && (
        <div
          style={{
            position: "absolute",
            left: labelScreen.x,
            top: labelScreen.y,
            transform: "translate(-50%, -50%)",
            zIndex: 6,
            pointerEvents: pointBScreen && !confirmed ? "none" : "auto",
          }}
          onPointerDown={block}
          onPointerUp={block}
          onClick={block}
        >
          {editing ? (
            <input
              ref={inputRef}
              className="addhole-num-input"
              type="text"
              inputMode="decimal"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === "Enter") {
                  e.preventDefault()
                  commit()
                } else if (e.key === "Escape") {
                  e.preventDefault()
                  setEditing(false)
                }
              }}
              style={{
                width: 78,
                height: 24,
                borderRadius: 6,
                border: `1px solid ${MEASURE_COLOR_CSS}`,
                backgroundColor: UI_COLORS.pillBg,
                color: UI_COLORS.text,
                padding: "0 6px",
                fontSize: 12,
                fontWeight: 700,
                textAlign: "center",
                outline: "none",
                boxSizing: "border-box",
                boxShadow: `0 0 0 1px ${MEASURE_COLOR_CSS}, 0 4px 14px rgba(0,0,0,0.4)`,
              }}
            />
          ) : (
            <button
              type="button"
              title={
                canScale
                  ? t("measure.clickToScale")
                  : t("measure.measuredDist")
              }
              onClick={() => {
                if (!canScale) return
                setDraft(fmtTransform(displayVal))
                setEditing(true)
              }}
              style={{
                height: 24,
                borderRadius: 6,
                border: `1px solid ${MEASURE_COLOR_CSS}`,
                backgroundColor: UI_COLORS.overlayBg,
                color: UI_COLORS.text,
                padding: "0 8px",
                fontSize: 12,
                fontWeight: 700,
                cursor: canScale ? "pointer" : "default",
                boxShadow: `0 0 0 1px ${MEASURE_COLOR_CSS}, 0 4px 14px rgba(0,0,0,0.35)`,
                whiteSpace: "nowrap",
              }}
            >
              {activeIsCurved ? "L " : formatMeasurePrefix(activeKind)}
              {formatted}
            </button>
          )}
        </div>
      )}
    </>
  )
}
