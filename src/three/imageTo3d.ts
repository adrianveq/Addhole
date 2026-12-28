import * as THREE from "three"
import { buildGeometryFromContourGroups } from "../utils/fileLoaders"

export interface ImageCropRect {
  x: number // 0..1
  y: number // 0..1
  w: number // 0..1
  h: number // 0..1
}

export const FULL_IMAGE_CROP: ImageCropRect = { x: 0, y: 0, w: 1, h: 1 }

export function detectImageImportMode(img: HTMLImageElement): "shape" | "lithophane" {
  const size = 64
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")
  if (!ctx) return "shape"
  ctx.drawImage(img, 0, 0, size, size)
  const { data } = ctx.getImageData(0, 0, size, size)

  let transparentCount = 0
  let midtoneCount = 0
  const total = size * size

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 240) {
      transparentCount++
      continue
    }
    const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255
    if (lum > 0.12 && lum < 0.88) {
      midtoneCount++
    }
  }

  if (transparentCount / total > 0.05) return "shape"
  return midtoneCount / total > 0.45 ? "lithophane" : "shape"
}

export function loadImageFromBuffer(
  buffer: ArrayBuffer,
  mimeType: string
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const blob = new Blob([buffer], { type: mimeType || "image/png" })
    const url = URL.createObjectURL(blob)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error("Could not decode image file."))
    }
    img.src = url
  })
}

export function sampleCroppedImage(
  img: HTMLImageElement,
  crop: ImageCropRect,
  maxDim: number
): ImageData {
  const sx = Math.max(0, Math.floor(crop.x * img.naturalWidth))
  const sy = Math.max(0, Math.floor(crop.y * img.naturalHeight))
  const sw = Math.max(1, Math.floor(crop.w * img.naturalWidth))
  const sh = Math.max(1, Math.floor(crop.h * img.naturalHeight))

  const scale = Math.min(1, maxDim / Math.max(sw, sh))
  const dw = Math.max(2, Math.round(sw * scale))
  const dh = Math.max(2, Math.round(sh * scale))

  const canvas = document.createElement("canvas")
  canvas.width = dw
  canvas.height = dh
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas 2D context unavailable.")
  ctx.fillStyle = "#FFFFFF"
  ctx.fillRect(0, 0, dw, dh)
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh)
  return ctx.getImageData(0, 0, dw, dh)
}

function pixelBrightness(data: Uint8ClampedArray, idx: number): number {
  const r = data[idx]
  const g = data[idx + 1]
  const b = data[idx + 2]
  const a = data[idx + 3] / 255
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
  return lum * a + (1 - a)
}

export function buildLithophaneGeometry(
  imageData: ImageData,
  opts: {
    widthMm: number
    heightMm: number
    minThickMm: number
    maxThickMm: number
    wallMm: number
    invert: boolean
  }
): THREE.BufferGeometry {
  const cols = imageData.width
  const rows = imageData.height
  const widthMm = Math.max(2, opts.widthMm)
  const heightMm = Math.max(2, opts.heightMm)
  const minT = Math.max(0.2, opts.minThickMm)
  const maxT = Math.max(minT + 0.1, opts.maxThickMm)
  const wallMm = Math.max(0, Math.min(opts.wallMm, Math.min(widthMm, heightMm) * 0.45))

  const halfW = widthMm / 2
  const halfH = heightMm / 2

  const gridZ = new Float32Array(cols * rows)
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const px = (r * cols + c) * 4
      const xMm = (c / (cols - 1)) * widthMm - halfW
      const yMm = halfH - (r / (rows - 1)) * heightMm
      const inFrame =
        wallMm > 0 &&
        (Math.abs(xMm) >= halfW - wallMm || Math.abs(yMm) >= halfH - wallMm)

      if (inFrame) {
        gridZ[r * cols + c] = maxT
      } else {
        const lum = pixelBrightness(imageData.data, px)
        const t = opts.invert ? lum : 1 - lum
        gridZ[r * cols + c] = minT + t * (maxT - minT)
      }
    }
  }

  const pos: number[] = []
  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number
  ) => {
    pos.push(ax, ay, az, bx, by, bz, cx, cy, cz)
  }

  const vx = (c: number) => (c / (cols - 1)) * widthMm - halfW
  const vy = (r: number) => halfH - (r / (rows - 1)) * heightMm

  // Top surface
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const x0 = vx(c), x1 = vx(c + 1)
      const y0 = vy(r), y1 = vy(r + 1)
      const z00 = gridZ[r * cols + c]
      const z10 = gridZ[r * cols + c + 1]
      const z01 = gridZ[(r + 1) * cols + c]
      const z11 = gridZ[(r + 1) * cols + c + 1]
      pushTri(x0, y0, z00, x0, y1, z01, x1, y1, z11)
      pushTri(x0, y0, z00, x1, y1, z11, x1, y0, z10)
    }
  }

  // Watertight bottom surface (Z = 0): fan from (0, 0, 0) to every perimeter segment
  for (let c = 0; c < cols - 1; c++) {
    const x0 = vx(c), x1 = vx(c + 1)
    pushTri(0, 0, 0, x0, halfH, 0, x1, halfH, 0)
    pushTri(0, 0, 0, x1, -halfH, 0, x0, -halfH, 0)
  }
  for (let r = 0; r < rows - 1; r++) {
    const y0 = vy(r), y1 = vy(r + 1)
    pushTri(0, 0, 0, -halfW, y1, 0, -halfW, y0, 0)
    pushTri(0, 0, 0, halfW, y0, 0, halfW, y1, 0)
  }

  // 4 side walls
  for (let c = 0; c < cols - 1; c++) {
    const x0 = vx(c), x1 = vx(c + 1)
    // Top edge (r = 0)
    pushTri(x0, halfH, gridZ[c], x1, halfH, gridZ[c + 1], x1, halfH, 0)
    pushTri(x0, halfH, gridZ[c], x1, halfH, 0, x0, halfH, 0)
    // Bottom edge (r = rows - 1)
    const bOff = (rows - 1) * cols
    pushTri(x0, -halfH, 0, x1, -halfH, 0, x1, -halfH, gridZ[bOff + c + 1])
    pushTri(x0, -halfH, 0, x1, -halfH, gridZ[bOff + c + 1], x0, -halfH, gridZ[bOff + c])
  }

  for (let r = 0; r < rows - 1; r++) {
    const y0 = vy(r), y1 = vy(r + 1)
    // Left edge (c = 0)
    pushTri(-halfW, y0, 0, -halfW, y1, 0, -halfW, y1, gridZ[(r + 1) * cols])
    pushTri(-halfW, y0, 0, -halfW, y1, gridZ[(r + 1) * cols], -halfW, y0, gridZ[r * cols])
    // Right edge (c = cols - 1)
    const rc = cols - 1
    pushTri(halfW, y0, gridZ[r * cols + rc], halfW, y1, gridZ[(r + 1) * cols + rc], halfW, y1, 0)
    pushTri(halfW, y0, gridZ[r * cols + rc], halfW, y1, 0, halfW, y0, 0)
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  geom.computeVertexNormals()
  return geom
}

export function buildShapeFromImageData(
  imageData: ImageData,
  opts: {
    widthMm: number
    heightMm: number
    depthMm: number
    threshold: number // 0..255
    invert: boolean
  }
): THREE.BufferGeometry {
  const w = imageData.width
  const h = imageData.height
  const mask = new Uint8Array((w + 2) * (h + 2))
  const threshNorm = opts.threshold / 255

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const lum = pixelBrightness(imageData.data, (y * w + x) * 4)
      const solid = opts.invert ? lum < threshNorm : lum >= threshNorm
      if (solid) mask[(y + 1) * (w + 2) + (x + 1)] = 1
    }
  }

  // Marching Squares edge extraction on padded grid
  const gw = w + 2
  const gh = h + 2
  const segments = new Map<string, Array<[number, number]>>()
  const keyOf = (x: number, y: number) => `${x},${y}`
  const addSeg = (ax: number, ay: number, bx: number, by: number) => {
    const ka = keyOf(ax, ay)
    const kb = keyOf(bx, by)
    if (!segments.has(ka)) segments.set(ka, [])
    if (!segments.has(kb)) segments.set(kb, [])
    segments.get(ka)!.push([bx, by])
    segments.get(kb)!.push([ax, ay])
  }

  for (let y = 0; y < gh - 1; y++) {
    for (let x = 0; x < gw - 1; x++) {
      const tl = mask[y * gw + x]
      const tr = mask[y * gw + x + 1]
      const br = mask[(y + 1) * gw + x + 1]
      const bl = mask[(y + 1) * gw + x]
      const code = (tl << 3) | (tr << 2) | (br << 1) | bl
      if (code === 0 || code === 15) continue

      const top: [number, number] = [x * 2 + 1, y * 2]
      const right: [number, number] = [x * 2 + 2, y * 2 + 1]
      const bottom: [number, number] = [x * 2 + 1, y * 2 + 2]
      const left: [number, number] = [x * 2, y * 2 + 1]

      switch (code) {
        case 1: case 14: addSeg(left[0], left[1], bottom[0], bottom[1]); break
        case 2: case 13: addSeg(bottom[0], bottom[1], right[0], right[1]); break
        case 3: case 12: addSeg(left[0], left[1], right[0], right[1]); break
        case 4: case 11: addSeg(top[0], top[1], right[0], right[1]); break
        case 5:
          addSeg(left[0], left[1], top[0], top[1])
          addSeg(bottom[0], bottom[1], right[0], right[1])
          break
        case 6: case 9: addSeg(top[0], top[1], bottom[0], bottom[1]); break
        case 7: case 8: addSeg(left[0], left[1], top[0], top[1]); break
        case 10:
          addSeg(left[0], left[1], bottom[0], bottom[1])
          addSeg(top[0], top[1], right[0], right[1])
          break
      }
    }
  }

  const visited = new Set<string>()
  const contours: THREE.Vector2[][] = []
  for (const startKey of segments.keys()) {
    if (visited.has(startKey)) continue
    const loop: THREE.Vector2[] = []
    let curKey = startKey
    let prevKey = ""
    while (!visited.has(curKey)) {
      visited.add(curKey)
      const [kx, ky] = curKey.split(",").map(Number)
      loop.push(new THREE.Vector2(kx / 2, -(ky / 2)))
      const neighbors = segments.get(curKey) || []
      const next = neighbors.find(([nx, ny]) => keyOf(nx, ny) !== prevKey && !visited.has(keyOf(nx, ny)))
      if (!next) break
      prevKey = curKey
      curKey = keyOf(next[0], next[1])
    }
    if (loop.length >= 4) contours.push(loop)
  }

  if (!contours.length) {
    throw new Error("No solid shape detected. Adjust Threshold or Invert.")
  }

  const simplifyDP = (pts: THREE.Vector2[], tol: number): THREE.Vector2[] => {
    if (pts.length < 4) return pts
    const distSeg = (p: THREE.Vector2, a: THREE.Vector2, b: THREE.Vector2) => {
      const dx = b.x - a.x
      const dy = b.y - a.y
      const l2 = dx * dx + dy * dy
      if (l2 === 0) return p.distanceTo(a)
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2))
      return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
    }
    const rdp = (arr: THREE.Vector2[]): THREE.Vector2[] => {
      let maxD = 0
      let idx = 0
      const end = arr.length - 1
      for (let i = 1; i < end; i++) {
        const d = distSeg(arr[i], arr[0], arr[end])
        if (d > maxD) { maxD = d; idx = i }
      }
      if (maxD > tol) {
        return [...rdp(arr.slice(0, idx + 1)).slice(0, -1), ...rdp(arr.slice(idx))]
      }
      return [arr[0], arr[end]]
    }
    const res = rdp([...pts, pts[0]])
    res.pop()
    return res.length >= 3 ? res : pts
  }

  const dpTol = Math.max(0.2, Math.min(0.45, 220 / Math.max(w, h, 1)))

  const smoothLoop = (pts: THREE.Vector2[], passes = 1): THREE.Vector2[] => {
    let cur = simplifyDP(pts, dpTol)
    for (let p = 0; p < passes; p++) {
      if (cur.length < 3) break
      const next: THREE.Vector2[] = []
      for (let i = 0; i < cur.length; i++) {
        const a = cur[i]
        const b = cur[(i + 1) % cur.length]
        next.push(
          new THREE.Vector2(a.x * 0.75 + b.x * 0.25, a.y * 0.75 + b.y * 0.25),
          new THREE.Vector2(a.x * 0.25 + b.x * 0.75, a.y * 0.25 + b.y * 0.75)
        )
      }
      cur = next
    }
    return cur
  }

  return buildGeometryFromContourGroups(
    [contours.map((loop) => smoothLoop(loop, 1))],
    1,
    -(h + 1),
    opts.widthMm / Math.max(1, w),
    opts.heightMm / Math.max(1, h),
    opts.depthMm
  )
}
