import * as React from "react"
import * as THREE from "three"
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"
import { LengthUnit } from "../types/editor"
import { fmt } from "../utils/format"
import { lengthFromDisplay, lengthToDisplay } from "../utils/dimUnits"
import { ACCENT_GRADIENT, iconBtn, inp, lbl, MODAL_WIDTH_LG, modalBackdrop, rangePctStyle, UI_COLORS } from "../styles/uiStyles"
import {
  buildLithophaneGeometry,
  buildShapeFromImageData,
  detectImageImportMode,
  FULL_IMAGE_CROP,
  ImageCropRect,
  sampleCroppedImage,
} from "../three/imageTo3d"
import { Icon } from "./Icon"
import { useT } from "../i18n/LanguageContext"
import { StepperNumberInput } from "./StepperNumberInput"
import { useViewportLayout } from "../hooks/useViewportLayout"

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

  const [dimXText, setDimXText] = React.useState(() => fmt(lengthToDisplay(10, lengthUnit)))
  const [dimYText, setDimYText] = React.useState(() => fmt(lengthToDisplay(Math.max(0.5, 10 * aspect), lengthUnit)))
  const [dimZText, setDimZText] = React.useState(() => fmt(lengthToDisplay(defaultHeightCm, lengthUnit)))

  // Shape options
  const [threshold, setThreshold] = React.useState(128)
  const [invert, setInvert] = React.useState(false)

  // Lithophane options
  const [minThickMm, setMinThickMm] = React.useState(0.8)
  const [maxThickMm, setMaxThickMm] = React.useState(3.2)
  const [wallMm, setWallMm] = React.useState(2.0)
  const [pxPerMm, setPxPerMm] = React.useState(2)

  const [errorMsg, setErrorMsg] = React.useState("")
  const [cropCursor, setCropCursor] = React.useState<string>("default")
  const [previewView, setPreviewView] = React.useState<"2d" | "3d">("2d")
  const preview3dRef = React.useRef<HTMLDivElement>(null)
  const preview3dSceneRef = React.useRef<{
    scene: THREE.Scene
    cam: THREE.PerspectiveCamera
    controls: OrbitControls
    mesh: THREE.Mesh | null
    cameraInitialized: boolean
  } | null>(null)
  const { width: viewportWidth, height: viewportHeight, isPhoneLandscape } = useViewportLayout()
  const isMobile = viewportWidth < 640 && !isPhoneLandscape
  const previewHeight = isPhoneLandscape
    ? Math.max(130, Math.min(185, viewportHeight - 155))
    : isMobile
      ? 220
      : 250

  const canvasRef = React.useRef<HTMLCanvasElement>(null)
  const processedCanvasRef = React.useRef<HTMLCanvasElement | null>(null)
  type CropDragMode = "n" | "s" | "w" | "e" | "nw" | "ne" | "sw" | "se" | "move"
  const dragStateRef = React.useRef<{
    mode: CropDragMode
    startX: number
    startY: number
    startCrop: ImageCropRect
  } | null>(null)

  React.useEffect(() => {
    const nextY = Math.max(0.2, Number((dimXCm * aspect).toFixed(2)))
    setDimYCm(nextY)
    setDimYText(fmt(lengthToDisplay(nextY, lengthUnit)))
  }, [aspect, dimXCm, lengthUnit])

  // Cache thresholded/grayscale image on an offscreen canvas so crop drags stay fast
  React.useEffect(() => {
    const maxPreview = 520
    const scale = Math.min(
      maxPreview / Math.max(1, modal.image.naturalWidth),
      maxPreview / Math.max(1, modal.image.naturalHeight)
    )
    const cw = Math.max(2, Math.round(modal.image.naturalWidth * scale))
    const ch = Math.max(2, Math.round(modal.image.naturalHeight * scale))
    let off = processedCanvasRef.current
    if (!off) {
      off = document.createElement("canvas")
      processedCanvasRef.current = off
    }
    off.width = cw
    off.height = ch
    const octx = off.getContext("2d")
    if (!octx) return

    octx.fillStyle = "#FFFFFF"
    octx.fillRect(0, 0, cw, ch)
    octx.drawImage(modal.image, 0, 0, cw, ch)

    const imgData = octx.getImageData(0, 0, cw, ch)
    const d = imgData.data
    const threshNorm = threshold / 255

    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3] / 255
      const lum =
        ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255) * a + (1 - a)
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
    octx.putImageData(imgData, 0, 0)
  }, [modal.image, mode, threshold, invert])

  // Render live preview (blits cached processed canvas + lightweight crop overlay)
  React.useEffect(() => {
    const canvas = canvasRef.current
    const off = processedCanvasRef.current
    if (!canvas || !off) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    const cw = off.width
    const ch = off.height
    if (canvas.width !== cw) canvas.width = cw
    if (canvas.height !== ch) canvas.height = ch
    ctx.drawImage(off, 0, 0)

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
    if (crop.w < 0.999 || crop.h < 0.999 || crop.x > 0.001 || crop.y > 0.001) {
      ctx.fillStyle = "rgba(0,0,0,0.52)"
      ctx.fillRect(0, 0, cw, cy)
      ctx.fillRect(0, cy + crh, cw, ch - (cy + crh))
      ctx.fillRect(0, cy, cx, crh)
      ctx.fillRect(cx + crw, cy, cw - (cx + crw), crh)
    }

    // Rule of thirds grid inside crop
    ctx.strokeStyle = "rgba(255,255,255,0.22)"
    ctx.lineWidth = 1
    for (let t = 1; t <= 2; t++) {
      const gx = cx + (crw * t) / 3
      const gy = cy + (crh * t) / 3
      ctx.beginPath()
      ctx.moveTo(gx, cy)
      ctx.lineTo(gx, cy + crh)
      ctx.moveTo(cx, gy)
      ctx.lineTo(cx + crw, gy)
      ctx.stroke()
    }

    // Crop border
    ctx.strokeStyle = "rgba(255,255,255,0.9)"
    ctx.lineWidth = 1.5
    ctx.strokeRect(cx + 0.75, cy + 0.75, Math.max(1, crw - 1.5), Math.max(1, crh - 1.5))

    // Corner & edge handles (iPhone/Android gallery style)
    const cornerLen = Math.min(18, crw * 0.25, crh * 0.25)
    const edgeLen = Math.min(20, crw * 0.25, crh * 0.25)
    ctx.strokeStyle = "#FFFFFF"
    ctx.lineWidth = 3
    ctx.lineCap = "round"
    const x1 = cx + 1.5
    const y1 = cy + 1.5
    const x2 = cx + crw - 1.5
    const y2 = cy + crh - 1.5
    ctx.beginPath()
    // Top-left
    ctx.moveTo(x1, y1 + cornerLen)
    ctx.lineTo(x1, y1)
    ctx.lineTo(x1 + cornerLen, y1)
    // Top-right
    ctx.moveTo(x2 - cornerLen, y1)
    ctx.lineTo(x2, y1)
    ctx.lineTo(x2, y1 + cornerLen)
    // Bottom-left
    ctx.moveTo(x1, y2 - cornerLen)
    ctx.lineTo(x1, y2)
    ctx.lineTo(x1 + cornerLen, y2)
    // Bottom-right
    ctx.moveTo(x2 - cornerLen, y2)
    ctx.lineTo(x2, y2)
    ctx.lineTo(x2, y2 - cornerLen)
    // Edge mid handles
    const mx = (x1 + x2) / 2
    const my = (y1 + y2) / 2
    ctx.moveTo(mx - edgeLen / 2, y1)
    ctx.lineTo(mx + edgeLen / 2, y1)
    ctx.moveTo(mx - edgeLen / 2, y2)
    ctx.lineTo(mx + edgeLen / 2, y2)
    ctx.moveTo(x1, my - edgeLen / 2)
    ctx.lineTo(x1, my + edgeLen / 2)
    ctx.moveTo(x2, my - edgeLen / 2)
    ctx.lineTo(x2, my + edgeLen / 2)
    ctx.stroke()
  }, [modal.image, mode, threshold, invert, crop, wallMm, dimXCm, previewView])

  const t = useT()
  // Initialize interactive 3D mini-scene when previewView === "3d"
  React.useEffect(() => {
    if (previewView !== "3d") {
      preview3dSceneRef.current = null
      return
    }
    const el = preview3dRef.current
    if (!el) return

    let disposed = false
    const width = Math.max(180, el.clientWidth || (isPhoneLandscape ? 210 : 260))
    const height = previewHeight

    const scene = new THREE.Scene()
    const cam = new THREE.PerspectiveCamera(36, width / height, 0.1, 2000)
    cam.up.set(0, 0, 1)

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(width, height)
    el.innerHTML = ""
    el.appendChild(renderer.domElement)

    const controls = new OrbitControls(cam, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enableZoom = true
    controls.enablePan = true

    scene.add(new THREE.AmbientLight(0xffffff, 0.6))
    const key = new THREE.DirectionalLight(0xffffff, 1.1)
    key.position.set(-40, -50, 70)
    const rim = new THREE.DirectionalLight(0x5eead4, 0.5)
    rim.position.set(45, 35, -20)
    scene.add(key, rim)

    preview3dSceneRef.current = {
      scene,
      cam,
      controls,
      mesh: null,
      cameraInitialized: false,
    }

    let raf = 0
    const loop = () => {
      if (disposed) return
      raf = requestAnimationFrame(loop)
      controls.update()
      renderer.render(scene, cam)
    }
    loop()

    return () => {
      disposed = true
      cancelAnimationFrame(raf)
      controls.dispose()
      const currentMesh = preview3dSceneRef.current?.mesh
      if (currentMesh) {
        currentMesh.geometry.dispose()
        if (Array.isArray(currentMesh.material)) {
          currentMesh.material.forEach((m) => m.dispose())
        } else {
          currentMesh.material.dispose()
        }
      }
      preview3dSceneRef.current = null
      renderer.dispose()
    }
  }, [previewView, previewHeight, isPhoneLandscape])

  // Update 3D preview geometry without resetting camera
  React.useEffect(() => {
    if (previewView !== "3d") return
    const ctx3d = preview3dSceneRef.current
    if (!ctx3d) return

    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      try {
        const widthMm = Math.max(2, dimXCm * 10)
        const heightMm = Math.max(2, dimYCm * 10)
        let geom: THREE.BufferGeometry
        if (mode === "shape") {
          const imgData = sampleCroppedImage(modal.image, crop, 1600)
          geom = buildShapeFromImageData(imgData, {
            widthMm,
            heightMm,
            depthMm: Math.max(0.4, dimZCm * 10),
            threshold,
            invert,
          })
        } else {
          const detailPx = THREE.MathUtils.clamp(
            Math.round(Math.max(widthMm, heightMm) * pxPerMm),
            60,
            800
          )
          const imgData = sampleCroppedImage(modal.image, crop, detailPx)
          geom = buildLithophaneGeometry(imgData, {
            widthMm,
            heightMm,
            minThickMm,
            maxThickMm,
            wallMm,
            invert,
          })
        }
        geom.computeVertexNormals()
        geom.center()

        if (!ctx3d.cameraInitialized) {
          geom.computeBoundingSphere()
          const r = Math.max(1, geom.boundingSphere?.radius || 20)
          ctx3d.cam.position.set(r * 1.45, -r * 1.65, r * 1.25)
          ctx3d.controls.target.set(0, 0, 0)
          ctx3d.controls.update()
          ctx3d.cameraInitialized = true
        }

        if (ctx3d.mesh) {
          ctx3d.mesh.geometry.dispose()
          ctx3d.mesh.geometry = geom
        } else {
          const mesh = new THREE.Mesh(
            geom,
            new THREE.MeshStandardMaterial({
              color: 0x94a3b8,
              roughness: 0.45,
              metalness: 0.1,
              side: THREE.DoubleSide,
            })
          )
          ctx3d.scene.add(mesh)
          ctx3d.mesh = mesh
        }
      } catch {
        // Ignore preview generation errors; confirm handler reports them
      }
    }, 40)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [
    previewView,
    modal.image,
    mode,
    crop,
    dimXCm,
    dimYCm,
    dimZCm,
    threshold,
    invert,
    minThickMm,
    maxThickMm,
    wallMm,
    pxPerMm,
  ])

  const detectCropDragMode = (nx: number, ny: number): CropDragMode | null => {
    const edgeTol = isMobile ? 0.09 : 0.06
    const nearLeft = Math.abs(nx - crop.x) <= edgeTol
    const nearRight = Math.abs(nx - (crop.x + crop.w)) <= edgeTol
    const nearTop = Math.abs(ny - crop.y) <= edgeTol
    const nearBottom = Math.abs(ny - (crop.y + crop.h)) <= edgeTol
    const inX = nx >= crop.x - edgeTol && nx <= crop.x + crop.w + edgeTol
    const inY = ny >= crop.y - edgeTol && ny <= crop.y + crop.h + edgeTol

    if (nearTop && nearLeft) return "nw"
    if (nearTop && nearRight) return "ne"
    if (nearBottom && nearLeft) return "sw"
    if (nearBottom && nearRight) return "se"
    if (nearTop && inX) return "n"
    if (nearBottom && inX) return "s"
    if (nearLeft && inY) return "w"
    if (nearRight && inY) return "e"
    if (nx >= crop.x && nx <= crop.x + crop.w && ny >= crop.y && ny <= crop.y + crop.h) {
      return "move"
    }
    return null
  }

  const cursorForCropMode = (mode: CropDragMode | null, dragging = false): string => {
    switch (mode) {
      case "nw":
      case "se":
        return "nwse-resize"
      case "ne":
      case "sw":
        return "nesw-resize"
      case "n":
      case "s":
        return "ns-resize"
      case "w":
      case "e":
        return "ew-resize"
      case "move":
        return dragging ? "grabbing" : "grab"
      default:
        return "default"
    }
  }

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
      const mode = detectCropDragMode(nx, ny)
      if (!mode) return
      dragStateRef.current = {
        mode,
        startX: nx,
        startY: ny,
        startCrop: { ...crop },
      }
      return
    }
    const drag = dragStateRef.current
    if (!drag) return
    const dx = nx - drag.startX
    const dy = ny - drag.startY
    const minSize = 0.08
    const sc = drag.startCrop

    if (drag.mode === "move") {
      const x = THREE.MathUtils.clamp(sc.x + dx, 0, 1 - sc.w)
      const y = THREE.MathUtils.clamp(sc.y + dy, 0, 1 - sc.h)
      setCrop({ x, y, w: sc.w, h: sc.h })
      return
    }

    let left = sc.x
    let right = sc.x + sc.w
    let top = sc.y
    let bottom = sc.y + sc.h

    if (drag.mode.includes("w")) {
      left = THREE.MathUtils.clamp(sc.x + dx, 0, right - minSize)
    }
    if (drag.mode.includes("e")) {
      right = THREE.MathUtils.clamp(sc.x + sc.w + dx, left + minSize, 1)
    }
    if (drag.mode.includes("n")) {
      top = THREE.MathUtils.clamp(sc.y + dy, 0, bottom - minSize)
    }
    if (drag.mode.includes("s")) {
      bottom = THREE.MathUtils.clamp(sc.y + sc.h + dy, top + minSize, 1)
    }

    setCrop({
      x: left,
      y: top,
      w: right - left,
      h: bottom - top,
    })
  }

  const handleConfirm = () => {
    setErrorMsg("")
    try {
      const widthMm = Math.max(2, dimXCm * 10)
      const heightMm = Math.max(2, dimYCm * 10)
      const baseName = modal.fileName.replace(/\.[^/.]+$/, "")

      if (mode === "shape") {
        const imgData = sampleCroppedImage(modal.image, crop, 1600)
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
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Failed to generate 3D geometry from image."
      )
    }
  }

  const unitLabel = lengthUnit

  return (
    <div className="addhole-modal-backdrop" onClick={onClose} style={modalBackdrop}>
      <div
        className="addhole-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{
          ...glass,
          width: "100%",
          maxWidth: isMobile ? "100%" : MODAL_WIDTH_LG,
          height: isPhoneLandscape ? "calc(100dvh - 16px)" : undefined,
          maxHeight: isPhoneLandscape ? "calc(100dvh - 16px)" : "calc(100dvh - 24px)",
          overflow: isPhoneLandscape ? "hidden" : undefined,
          overflowY: isPhoneLandscape ? undefined : "auto",
          borderRadius: radius,
          padding: isPhoneLandscape ? "10px 14px" : isMobile ? 14 : 18,
          display: "flex",
          flexDirection: "column",
          gap: isPhoneLandscape ? 8 : isMobile ? 12 : 14,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8, flexShrink: 0 }}>
          <strong
            style={{
              fontSize: 15,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {t("img.title", { name: modal.fileName })}
          </strong>
          <button type="button" onClick={onClose} style={iconBtn("#94A3B8")}>
            <Icon name="x" size={16} />
          </button>
        </div>

        {/* Mode Tabs */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, flexShrink: 0 }}>
          {([
            { id: "shape", label: t("img.mode.shape") },
            { id: "lithophane", label: t("img.mode.lithophane") },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMode(tab.id)}
              style={{
                height: isPhoneLandscape ? 28 : 32,
                borderRadius: rSm,
                border: mode === tab.id ? `1px solid ${accentBorder}` : "1px solid rgba(255,255,255,0.12)",
                background: mode === tab.id ? "rgba(13,148,136,0.22)" : "rgba(255,255,255,0.04)",
                color: UI_COLORS.text,
                fontSize: 12.5,
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: isPhoneLandscape ? "210px 1fr" : isMobile ? "1fr" : "260px 1fr",
            gap: isPhoneLandscape ? 12 : 14,
            alignItems: isPhoneLandscape ? "stretch" : "start",
            flex: isPhoneLandscape ? "1 1 auto" : undefined,
            minHeight: 0,
          }}
        >
          {/* Preview + Crop / 3D Toggle */}
          <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "center", width: "100%", minHeight: 0 }}>
            <div
              style={{
                position: "relative",
                width: "100%",
                height: previewHeight,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <button
                type="button"
                onClick={() => setPreviewView((v) => (v === "2d" ? "3d" : "2d"))}
                title={previewView === "2d" ? t("img.preview.to3d") : t("img.preview.to2d")}
                style={{
                  position: "absolute",
                  left: 8,
                  bottom: 8,
                  zIndex: 2,
                  height: 24,
                  padding: "0 8px",
                  borderRadius: rSm,
                  border: `1px solid ${accentBorder}`,
                  background: "rgba(15, 23, 42, 0.82)",
                  backdropFilter: "blur(6px)",
                  color: UI_COLORS.text,
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                {previewView === "2d" ? "3D" : "2D"}
              </button>

              {previewView === "2d" ? (
                <canvas
                  ref={canvasRef}
                  title={t("img.crop.hint")}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId)
                    updateCropFromPointer(e, true)
                    if (dragStateRef.current) {
                      setCropCursor(cursorForCropMode(dragStateRef.current.mode, true))
                    }
                  }}
                  onPointerMove={(e) => {
                    if (dragStateRef.current) {
                      updateCropFromPointer(e, false)
                      return
                    }
                    const rect = e.currentTarget.getBoundingClientRect()
                    const nx = THREE.MathUtils.clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1)
                    const ny = THREE.MathUtils.clamp((e.clientY - rect.top) / Math.max(1, rect.height), 0, 1)
                    setCropCursor(cursorForCropMode(detectCropDragMode(nx, ny), false))
                  }}
                  onPointerUp={(e) => {
                    dragStateRef.current = null
                    setCropCursor("default")
                    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                      e.currentTarget.releasePointerCapture(e.pointerId)
                    }
                  }}
                  onPointerLeave={() => {
                    if (!dragStateRef.current) setCropCursor("default")
                  }}
                  style={{
                    width: "100%",
                    maxWidth: isPhoneLandscape ? 210 : isMobile ? "100%" : 260,
                    maxHeight: "100%",
                    objectFit: "contain",
                    borderRadius: rSm,
                    border: "1px solid rgba(255,255,255,0.12)",
                    cursor: cropCursor,
                    touchAction: "none",
                  }}
                />
              ) : (
                <div
                  ref={preview3dRef}
                  style={{
                    width: "100%",
                    height: "100%",
                    borderRadius: rSm,
                    backgroundColor: "#0B1120",
                    border: "1px solid rgba(255,255,255,0.12)",
                    overflow: "hidden",
                    touchAction: "none",
                  }}
                />
              )}
            </div>

            {previewView === "2d" ? (
              <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: 11, color: "#94A3B8" }}>
                <span>{t("img.crop.hint")}</span>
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
            ) : (
              <div style={{ display: "flex", justifyContent: "space-between", width: "100%", fontSize: 11, color: "#94A3B8" }}>
                <span>{t("img.rotate.hint")}</span>
              </div>
            )}
          </div>

          {/* Controls */}
          <div
            className={isPhoneLandscape ? "addhole-inspector-scroll" : undefined}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 10,
              minHeight: 0,
              overflowY: isPhoneLandscape ? "auto" : undefined,
              overscrollBehavior: isPhoneLandscape ? "contain" : undefined,
              paddingRight: isPhoneLandscape ? 4 : undefined,
            }}
          >
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <label style={lbl}>
                <span>{t("img.width", { unit: unitLabel })}</span>
                <StepperNumberInput
                  step={unitLabel === "mm" ? 1 : 0.5}
                  min={0.1}
                  value={dimXText}
                  onChange={(e) => {
                    const raw = e.target.value
                    setDimXText(raw)
                    const v = parseFloat(raw)
                    if (Number.isFinite(v) && v > 0) setDimXCm(lengthFromDisplay(v, lengthUnit))
                  }}
                  onBlur={() => setDimXText(fmt(lengthToDisplay(dimXCm, lengthUnit)))}
                  style={inp}
                />
              </label>
              <label style={lbl}>
                <span>{t("img.depth", { unit: unitLabel })}</span>
                <StepperNumberInput
                  step={unitLabel === "mm" ? 1 : 0.5}
                  min={0.1}
                  value={dimYText}
                  onChange={(e) => {
                    const raw = e.target.value
                    setDimYText(raw)
                    const v = parseFloat(raw)
                    if (Number.isFinite(v) && v > 0) {
                      const cm = lengthFromDisplay(v, lengthUnit)
                      const nextX = cm / Math.max(1e-3, aspect)
                      setDimYCm(cm)
                      setDimXCm(nextX)
                      setDimXText(fmt(lengthToDisplay(nextX, lengthUnit)))
                    }
                  }}
                  onBlur={() => setDimYText(fmt(lengthToDisplay(dimYCm, lengthUnit)))}
                  style={inp}
                />
              </label>
            </div>

            {mode === "shape" ? (
              <>
                <label style={lbl}>
                  <span>{t("img.heightZ", { unit: unitLabel })}</span>
                  <StepperNumberInput
                    step={unitLabel === "mm" ? 1 : 0.1}
                    min={0.1}
                    value={dimZText}
                    onChange={(e) => {
                      const raw = e.target.value
                      setDimZText(raw)
                      const v = parseFloat(raw)
                      if (Number.isFinite(v) && v > 0) setDimZCm(lengthFromDisplay(v, lengthUnit))
                    }}
                    onBlur={() => setDimZText(fmt(lengthToDisplay(dimZCm, lengthUnit)))}
                    style={inp}
                  />
                </label>
                <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 11.5, color: "#CBD5E1" }}>
                  <span style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>{t("img.threshold")}</span>
                    <strong>{threshold}</strong>
                  </span>
                  <input
                    type="range"
                    min={10}
                    max={245}
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    style={{
                      accentColor: accent,
                      width: "100%",
                      margin: 0,
                      ...rangePctStyle(threshold, 10, 245),
                    }}
                  />
                </label>
              </>
            ) : (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <label style={lbl}>
                    <span>{t("img.minThick")}</span>
                    <StepperNumberInput
                      step={0.1}
                      min={0.2}
                      value={minThickMm}
                      onChange={(e) => setMinThickMm(Math.max(0.2, parseFloat(e.target.value) || 0.8))}
                      style={inp}
                    />
                  </label>
                  <label style={lbl}>
                    <span>{t("img.maxThick")}</span>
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
                    <span>{t("img.frameWall")}</span>
                    <StepperNumberInput
                      step={0.5}
                      min={0}
                      value={wallMm}
                      onChange={(e) => setWallMm(Math.max(0, parseFloat(e.target.value) || 0))}
                      style={inp}
                    />
                  </label>
                  <label style={lbl}>
                    <span>{t("img.detail")}</span>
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
              <span>{t("img.invert")}</span>
            </label>
          </div>
        </div>

        {errorMsg && (
          <div style={{ fontSize: 12, color: "#FCA5A5", background: "rgba(239,68,68,0.12)", padding: "6px 10px", borderRadius: rSm, flexShrink: 0 }}>
            {errorMsg}
          </div>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              height: 32,
              padding: "0 14px",
              borderRadius: rSm,
              border: "1px solid rgba(255,255,255,0.2)",
              background: "transparent",
              color: "#CBD5E1",
              fontSize: 12.5,
              cursor: "pointer",
            }}
          >
            {t("modal.cancel")}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            style={{
              height: 32,
              padding: "0 16px",
              borderRadius: rSm,
              border: "none",
              backgroundColor: accent,
              backgroundImage: ACCENT_GRADIENT,
              color: "#FFF",
              fontWeight: 700,
              fontSize: 12.5,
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
