import * as React from "react"
import { LengthUnit } from "../types/editor"
import { lengthFromDisplay, lengthToDisplay } from "../utils/dimUnits"
import { fmtTransform } from "../utils/format"
import { MEASURE_COLOR_CSS } from "../three/measureTool"
import { dimensionArrow } from "./viewport/CalloutOverlays"

export interface MeasureOverlayProps {
  active: boolean
  hoverScreen: { x: number; y: number } | null
  hoverEdgeScreen?: [{ x: number; y: number }, { x: number; y: number }] | null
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
}

export interface MeasureOverlayState {
  active: boolean
  hoverScreen: { x: number; y: number } | null
  hoverEdgeScreen: [{ x: number; y: number }, { x: number; y: number }] | null
  pointAScreen: { x: number; y: number } | null
  pointBScreen: { x: number; y: number } | null
  dimAScreen: { x: number; y: number } | null
  dimBScreen: { x: number; y: number } | null
  labelScreen: { x: number; y: number } | null
  distanceCm: number
  confirmed: boolean
  canScale: boolean
}

export function MeasureOverlayHost({
  updaterRef,
  lengthUnit,
  onScaleByFactor,
}: {
  updaterRef: React.MutableRefObject<((next: MeasureOverlayState) => void) | null>
  lengthUnit: LengthUnit
  onScaleByFactor: (factor: number) => void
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
    />
  )
}

export function MeasureOverlay({
  active,
  hoverScreen,
  hoverEdgeScreen,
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
}: MeasureOverlayProps) {
  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState("")
  const inputRef = React.useRef<HTMLInputElement | null>(null)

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

  if (!active) return null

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
      <svg
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          pointerEvents: "none",
          zIndex: 24,
        }}
      >
        {pointAScreen && pointBScreen && dimAScreen && dimBScreen && (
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

      {showLabel && (
        <div
          style={{
            position: "absolute",
            left: labelScreen.x,
            top: labelScreen.y,
            transform: "translate(-50%, -50%)",
            zIndex: 25,
            pointerEvents: pointBScreen && !confirmed ? "none" : "auto",
          }}
          onPointerDown={block}
          onPointerUp={block}
          onClick={block}
        >
          {editing ? (
            <input
              ref={inputRef}
              className="adivi-num-input"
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
                  ? "Click to scale model to target length"
                  : "Measured distance"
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
