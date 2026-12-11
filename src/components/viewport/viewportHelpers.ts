import * as THREE from "three"

export function isCoarsePointerDevice(): boolean {
  if (typeof window === "undefined") return false
  return (
    window.matchMedia("(pointer: coarse)").matches ||
    (navigator.maxTouchPoints ?? 0) > 0
  )
}

export function viewportRendererPixelRatio(): number {
  const dpr = window.devicePixelRatio || 1
  const cap = isCoarsePointerDevice() ? 1.5 : 2
  return Math.min(dpr, cap)
}

export async function webglRendererToPngBlob(
  renderer: THREE.WebGLRenderer
): Promise<Blob | null> {
  const canvas = renderer.domElement
  const width = canvas.width
  const height = canvas.height
  if (width <= 0 || height <= 0) return null
  const gl = renderer.getContext()
  const pixels = new Uint8Array(width * height * 4)
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  const flipped = new Uint8ClampedArray(width * height * 4)
  const rowSize = width * 4
  for (let y = 0; y < height; y++) {
    flipped.set(
      pixels.subarray((height - 1 - y) * rowSize, (height - y) * rowSize),
      y * rowSize
    )
  }
  const out = document.createElement("canvas")
  out.width = width
  out.height = height
  const ctx = out.getContext("2d")
  if (!ctx) return null
  ctx.putImageData(new ImageData(flipped, width, height), 0, 0)
  return new Promise((resolve) => out.toBlob(resolve, "image/png"))
}

export function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
) {
  const dx = x2 - x1
  const dy = y2 - y1
  const len2 = dx * dx + dy * dy
  const t =
    len2 < 1e-6
      ? 0
      : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2))
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t))
}
