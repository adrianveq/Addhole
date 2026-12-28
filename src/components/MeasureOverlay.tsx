import * as React from "react"
import { LengthUnit } from "../types/editor"
import { lengthFromDisplay, lengthToDisplay } from "../utils/dimUnits"
import { fmtTransform } from "../utils/format"
import { MEASURE_COLOR_CSS } from "../three/measureTool"
import { dimensionArrow } from "./viewport/CalloutOverlays"
import { useT } from "../i18n/LanguageContext"

export interface SavedMeasurementScreenItem {
  id: string
  pointAScreen: { x: number; y: number }
  pointBScreen: { x: number; y: number }
  dimAScreen: { x: number; y: number }
  dimBScreen: { x: number; y: number }
  labelScreen: { x: number; y: number }
  distanceCm: number
  label?: string
}

export interface MeasureOverlayProps {
  active: boolean
  hoverScreen: { x: number; y: number } | null
  objectCentersScreen?: Array<{ x: number; y: number; isMain?: boolean }>
  hoverEdgeScreen?: [{ x: number; y: number }, { x: number; y: number }] | null
  hoverEdgeLabelScreen?: { x: number; y: number } | null
  hoverEdgeDistanceCm?: number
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
  hoverEdgeLabelScreen?: { x: number; y: number } | null
  hoverEdgeDistanceCm?: number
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
  hoverEdgeLabelScreen,
  hoverEdgeDistanceCm = 0,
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
            0%, 100% { transform: scale(1); background-color: rgba(26, 32, 40, 0.92); }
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
          return (
          <React.Fragment key={isFlashing ? `${item.id}-f-${flashingMeasure!.seq}` : item.id}>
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
                strokeWidth={12}
                strokeLinecap="round"
                style={{ pointerEvents: "stroke", cursor: "grab" }}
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
          </React.Fragment>
          )
        })}
        {active && pointAScreen && pointBScreen && dimAScreen && dimBScreen && (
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
        {lineA && lineB && (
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
          <circle
            cx={hoverScreen.x}
            cy={hoverScreen.y}
            r={5}
            fill="rgba(168, 85, 247, 0.35)"
            stroke="#E9D5FF"
            strokeWidth={2}
          />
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
        const itemText = item.label || fmtTransform(displaySaved)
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
                  backgroundColor: "rgba(26, 32, 40, 0.96)",
                  color: "#F8FAFC",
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
                onClick={() => {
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
                  backgroundColor: "rgba(26, 32, 40, 0.92)",
                  color: "#F8FAFC",
                  padding: "0 8px",
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: "pointer",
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
        hoverEdgeScreen &&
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
                backgroundColor: "rgba(26, 32, 40, 0.85)",
                color: "#E9D5FF",
                padding: "0 6px",
                fontSize: 11,
                fontWeight: 600,
                boxShadow: "0 2px 8px rgba(0,0,0,0.3)",
                whiteSpace: "nowrap",
              }}
            >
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
                backgroundColor: "rgba(26, 32, 40, 0.96)",
                color: "#F8FAFC",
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
                backgroundColor: "rgba(26, 32, 40, 0.92)",
                color: "#F8FAFC",
                padding: "0 8px",
                fontSize: 12,
                fontWeight: 700,
                cursor: canScale ? "pointer" : "default",
                boxShadow: `0 0 0 1px ${MEASURE_COLOR_CSS}, 0 4px 14px rgba(0,0,0,0.35)`,
                whiteSpace: "nowrap",
              }}
            >
              {formatted}
            </button>
          )}
        </div>
      )}
    </>
  )
}
