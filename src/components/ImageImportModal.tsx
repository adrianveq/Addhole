import * as React from "react"
import * as THREE from "three"
import { LengthUnit } from "../types/editor"
import { fmt } from "../utils/format"
import { lengthFromDisplay, lengthToDisplay } from "../utils/dimUnits"
import { iconBtn, inp, lbl, modalBackdrop } from "../styles/uiStyles"
import {
  buildLithophaneGeometry,
  buildShapeFromImageData,
  detectImageImportMode,
  FULL_IMAGE_CROP,
  ImageCropRect,
  sampleCroppedImage,
} from "../three/imageTo3d"
import { Icon } from "./Icon"
import { StepperNumberInput } from "./StepperNumberInput"

export type ImageImportMode = "shape" | "lithophane"

export interface ImageModalState {
  fileName: string
  image: HTMLImageElement
}

export function ImageImportModal({
  modal,
  onClose,
  onConfirm,
  glass,
  radius,
  rSm,
  accent,
  accentBorder,
  lengthUnit,
  defaultHeightCm,
}: {
  modal: ImageModalState
  onClose: () => void
  onConfirm: (geometry: THREE.BufferGeometry, name: string) => void
  glass: React.CSSProperties
  radius: number
  rSm: number
  accent: string
  accentBorder: string
  lengthUnit: LengthUnit
  defaultHeightCm: number
}) {
  const [mode, setMode] = React.useState<ImageImportMode>(() =>
    detectImageImportMode(modal.image)
  )
  const [crop, setCrop] = React.useState<ImageCropRect>(FULL_IMAGE_CROP)

  const aspect =
    (modal.image.naturalHeight * crop.h) /
    Math.max(1, modal.image.naturalWidth * crop.w)

  const [dimXCm, setDimXCm] = React.useState(10)
  const [dimYCm, setDimYCm] = React.useState(Math.max(0.5, 10 * aspect))
  const [dimZCm, setDimZCm] = React.useState(defaultHeightCm)

  // Shape options
  const [threshold, setThreshold] = React.useState(128)
  const [invert, setInvert] = React.useState(false)

  // Lithophane options
  const [minThickMm, setMinThickMm] = React.useState(0.8)
  const [maxThickMm, setMaxThickMm] = React.useState(3.2)
  const [wallMm, setWallMm] = React.useState(2.0)
  const [pxPerMm, setPxPerMm] = React.useState(2)

  const [errorMsg, setErrorMsg] = React.useState("")
  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const dragStartRef = React.useRef<{ x: number; y: number } | null>(null)

  React.useEffect(() => {
    setDimYCm(Math.max(0.2, Number((dimXCm * aspect).toFixed(2))))
  }, [aspect, dimXCm])

  // Render live preview
  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const maxPreview = 520
    const scale = Math.min(
      maxPreview / Math.max(1, modal.image.naturalWidth),
      maxPreview / Math.max(1, modal.image.naturalHeight)
    )
    const cw = Math.max(2, Math.round(modal.image.naturalWidth * scale))
    const ch = Math.max(2, Math.round(modal.image.naturalHeight * scale))
    canvas.width = cw
    canvas.height = ch

    ctx.fillStyle = "#FFFFFF"
    ctx.fillRect(0, 0, cw, ch)
    ctx.drawImage(modal.image, 0, 0, cw, ch)

    const imgData = ctx.getImageData(0, 0, cw, ch)
    const d = imgData.data
    const threshNorm = threshold / 255

    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255
      const lum = ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255) * a + (1 - a)
      if (mode === "shape") {
        const solid = invert ? lum < threshNorm : lum >= threshNorm
        d[i] = solid ? 248 : 15
        d[i + 1] = solid ? 250 : 23
        d[i + 2] = solid ? 252 : 42
        d[i + 3] = 255
      } else {
        const g = Math.round((invert ? 1 - lum : lum) * 255)
        d[i] = g
        d[i + 1] = g
        d[i + 2] = g
        d[i + 3] = 255
      }
    }
    ctx.putImageData(imgData, 0, 0)

    // Draw crop overlay
    const cx = crop.x * cw
    const cy = crop.y * ch
    const crw = crop.w * cw
    const crh = crop.h * ch

    // Draw lithophane frame wall preview inside crop
    if (mode === "lithophane" && wallMm > 0) {
      const widthMm = Math.max(2, dimXCm * 10)
      const wallPx = Math.min(crw * 0.45, crh * 0.45, (wallMm / widthMm) * crw)
      if (wallPx >= 1) {
        ctx.strokeStyle = "rgba(248, 250, 252, 0.85)"
        ctx.lineWidth = wallPx
        ctx.strokeRect(
          cx + wallPx / 2,
          cy + wallPx / 2,
          Math.max(1, crw - wallPx),
          Math.max(1, crh - wallPx)
        )
      }
    }
    if (crop.w < 0.99 || crop.h < 0.99 || crop.x > 0.01 || crop.y > 0.01) {
      ctx.fillStyle = "rgba(0,0,0,0.45)"
      ctx.fillRect(0, 0, cw, cy)
      ctx.fillRect(0, cy + crh, cw, ch - (cy + crh))
      ctx.fillRect(0, cy, cx, crh)
      ctx.fillRect(cx + crw, cy, cw - (cx + crw), crh)
      ctx.strokeStyle = "rgba(255,255,255,0.7)"
      ctx.lineWidth = 1
      ctx.strokeRect(cx + 0.5, cy + 0.5, Math.max(1, crw - 1), Math.max(1, crh - 1))
    }
  }, [modal.image, mode, threshold, invert, crop, wallMm, dimXCm])

  const updateCropFromPointer = (
    e: React.PointerEvent<HTMLCanvasElement>,
    isStart: boolean
  ) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const nx = THREE.MathUtils.clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1)
    const ny = THREE.MathUtils.clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1)
    if (isStart) {
      dragStartRef.current = { x: nx, y: ny }
      return
    }
    const start = dragStartRef.current
    if (!start) return
    const x = Math.min(start.x, nx)
    const y = Math.min(start.y, ny)
    const w = Math.abs(nx - start.x)
    const h = Math.abs(ny - start.y)
    if (w > 0.03 && h > 0.03) {
      setCrop({ x, y, w, h })
    }
  }

  const handleConfirm = () => {
    setErrorMsg("")
    try {
      const widthMm = Math.max(2, dimXCm * 10)
      const heightMm = Math.max(2, dimYCm * 10)
      const baseName = modal.fileName.replace(/\.[^/.]+$/, "")

      if (mode === "shape") {
        const imgData = sampleCroppedImage(modal.image, crop, 640)
        const geom = buildShapeFromImageData(imgData, {
          widthMm,
          heightMm,
          depthMm: Math.max(0.4, dimZCm * 10),
          threshold,
          invert,
        })
        onConfirm(geom, baseName)
      } else {
        const autoDetailPx = THREE.MathUtils.clamp(
          Math.round(Math.max(widthMm, heightMm) * pxPerMm),
          60,
          800
        )
        const imgData = sampleCroppedImage(modal.image, crop, autoDetailPx)
        const geom = buildLithophaneGeometry(imgData, {
          widthMm,
          heightMm,
          minThickMm,
          maxThickMm,
          wallMm,
          invert,
        })
        onConfirm(geom, `${baseName}_lithophane`)
      }
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to generate 3D geometry from image.")
    }
  }

  const unitLabel = lengthUnit

  return (
    <div onClick={onClose} style={modalBackdrop}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth: 540,
          borderRadius: radius,
          padding: 18,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <strong style={{ fontSize: 15 }}>Import 2D — {modal.fileName}</strong>
          <button type="button" onClick={onClose} style={iconBtn("#94A3B8")}>
            <Icon name="x" size={16} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
          {([
            { id: "shape", label: "Shape (3D Cutout)" },
            { id: "lithophane", label: "Lithophane (Heightmap)" },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              style={{
                height: 32,
                borderRadius: rSm,
                border: mode === tab.id ? `1px solid ${accentBorder}` : "1px solid rgba(255,255,255,0.12)",
                background: mode === tab.id ? "rgba(13,148,136,0.22)" : "rgba(255,255,255,0.04)",
                color: "#F8FAFC",
                fontSize: 12.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "260px 1fr", gap: 14, alignItems: "start" }}>
          {/* Preview + Crop */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "center" }}>
            <canvas
              ref={canvasRef}
              title="Drag on image to crop"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                updateCropFromPointer(e, true)
              }}
              onPointerMove={(e) => {
                if (dragStartRef.current) updateCropFromPointer(e, false)
              }}
              onPointerUp={(e) => {
                dragStartRef.current = null
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId)
                }
              }}
              style={{
                maxWidth: 260,
                maxHeight: 260,
                border: "1px solid rgba(255,255,255,0.12)",
                cursor: "crosshair",
                touchAction: "none",
              }}
            />
            <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: 11, color: "#94A3B8" }}>
              <span>Drag on image to crop</span>
              {(crop.w < 0.99 || crop.h < 0.99) && (
                <button
                  type="button"
                  onClick={() => setCrop(FULL_IMAGE_CROP)}
                  style={{ background: "none", border: "none", color: accentBorder, cursor: "pointer", padding: 0, fontSize: 11 }}
                >
                  Reset Crop
                </button>
              )}
            </div>
          </div>

          {/* Controls */}
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <label style={lbl}>
                <span>Width ({unitLabel})</span>
                <StepperNumberInput
                  step={unitLabel === "mm" ? 1 : 0.5}
                  min={0.1}
                  value={fmt(lengthToDisplay(dimXCm, lengthUnit))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value)
                    if (Number.isFinite(v) && v > 0) setDimXCm(lengthFromDisplay(v, lengthUnit))
                  }}
                  style={inp}
                />
              </label>
              <label style={lbl}>
                <span>Depth ({unitLabel})</span>
                <StepperNumberInput
                  step={unitLabel === "mm" ? 1 : 0.5}
                  min={0.1}
                  value={fmt(lengthToDisplay(dimYCm, lengthUnit))}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value)
                    if (Number.isFinite(v) && v > 0) {
                      const cm = lengthFromDisplay(v, lengthUnit)
                      setDimYCm(cm)
                      setDimXCm(cm / Math.max(1e-3, aspect))
                    }
                  }}
                  style={inp}
                />
              </label>
            </div>

            {mode === "shape" ? (
              <>
                <label style={lbl}>
                  <span>Height Z ({unitLabel})</span>
                  <StepperNumberInput
                    step={unitLabel === "mm" ? 1 : 0.1}
                    min={0.1}
                    value={fmt(lengthToDisplay(dimZCm, lengthUnit))}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value)
                      if (Number.isFinite(v) && v > 0) setDimZCm(lengthFromDisplay(v, lengthUnit))
                    }}
                    style={inp}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5, color: "#CBD5E1" }}>
                  <span style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>Color / Gradient Threshold</span>
                    <strong>{threshold}</strong>
                  </span>
                  <input
                    type="range"
                    min={10}
                    max={245}
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    style={{ accentColor: accent, width: "100%", margin: 0 }}
                  />
                </label>
              </>
            ) : (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <label style={lbl}>
                    <span>Min Thick (mm)</span>
                    <StepperNumberInput
                      step={0.1}
                      min={0.2}
                      value={minThickMm}
                      onChange={(e) => setMinThickMm(Math.max(0.2, parseFloat(e.target.value) || 0.8))}
                      style={inp}
                    />
                  </label>
                  <label style={lbl}>
                    <span>Max Thick (mm)</span>
                    <StepperNumberInput
                      step={0.1}
                      min={0.4}
                      value={maxThickMm}
                      onChange={(e) => setMaxThickMm(Math.max(0.4, parseFloat(e.target.value) || 3.2))}
                      style={inp}
                    />
                  </label>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <label style={lbl}>
                    <span>Frame Wall (mm)</span>
                    <StepperNumberInput
                      step={0.5}
                      min={0}
                      value={wallMm}
                      onChange={(e) => setWallMm(Math.max(0, parseFloat(e.target.value) || 0))}
                      style={inp}
                    />
                  </label>
                  <label style={lbl}>
                    <span>Detail (px/mm)</span>
                    <StepperNumberInput
                      step={0.5}
                      min={0.5}
                      max={6}
                      value={pxPerMm}
                      onChange={(e) => setPxPerMm(THREE.MathUtils.clamp(parseFloat(e.target.value) || 2, 0.5, 6))}
                      style={inp}
                    />
                  </label>
                </div>
              </>
            )}

            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, color: "#CBD5E1", cursor: "pointer" }}>
              <input type="checkbox" checked={invert} onChange={(e) => setInvert(e.target.checked)} style={{ accentColor: accent }} />
              <span>Invert light / dark</span>
            </label>
          </div>
        </div>

        {errorMsg && (
          <div style={{ fontSize: 12, color: "#FCA5A5", background: "rgba(239,68,68,0.12)", padding: "6px 10px", borderRadius: rSm }}>
            {errorMsg}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              height: 34,
              padding: "0 14px",
              borderRadius: rSm,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "transparent",
              color: "#CBD5E1",
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            style={{
              height: 34,
              padding: "0 16px",
              borderRadius: rSm,
              border: "none",
              background: accent,
              color: "#FFF",
              fontWeight: 700,
              fontSize: 13,
              cursor: "pointer",
            }}
          >
            Extrude to 3D
          </button>
        </div>
      </div>
    </div>
  )
}
