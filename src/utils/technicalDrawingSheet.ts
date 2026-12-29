export type DrawingOrientation = "landscape" | "portrait"

export interface DrawingBoundsMm {
  minX: number
  maxX: number
  minY: number
  maxY: number
  minZ: number
  maxZ: number
  sizeX: number
  sizeY: number
  sizeZ: number
  cx: number
  cy: number
  cz: number
}

export interface DrawingRectMm {
  x: number
  y: number
  width: number
  height: number
}

export interface DrawingLayout {
  orientation: DrawingOrientation
  sheetW: number
  sheetH: number
  frame: DrawingRectMm
  titleBlock: DrawingRectMm
  scale: number
  scaleLabel: string
  front: DrawingRectMm
  side: DrawingRectMm
  top: DrawingRectMm
  iso: DrawingRectMm
}

export interface RenderedDrawingView {
  dataUrl: string
  imgX: number
  imgY: number
  imgW: number
  imgH: number
  paperRect?: DrawingRectMm
}

export interface DrawingManualMeasurement {
  pointA: [number, number, number]
  pointB: [number, number, number]
  axis?: "x" | "y" | "z" | null
  label?: string
}

export interface DrawingSheetLabels {
  front: string
  side: string
  top: string
  view3d: string
  scale: string
  units: string
  dimensions: string
  parts: string
  author: string
  date: string
  sheet: string
  createdIn: string
  untitled: string
}

export const ISO_SCALES: ReadonlyArray<{ scale: number; label: string }> = [
  { scale: 10, label: "10:1" },
  { scale: 5, label: "5:1" },
  { scale: 4, label: "4:1" },
  { scale: 3, label: "3:1" },
  { scale: 2, label: "2:1" },
  { scale: 1.5, label: "3:2" },
  { scale: 1, label: "1:1" },
  { scale: 1 / 1.5, label: "1:1.5" },
  { scale: 0.5, label: "1:2" },
  { scale: 0.4, label: "1:2.5" },
  { scale: 1 / 3, label: "1:3" },
  { scale: 0.25, label: "1:4" },
  { scale: 0.2, label: "1:5" },
  { scale: 1 / 7.5, label: "1:7.5" },
  { scale: 0.1, label: "1:10" },
  { scale: 1 / 15, label: "1:15" },
  { scale: 0.05, label: "1:20" },
  { scale: 0.04, label: "1:25" },
  { scale: 0.02, label: "1:50" },
  { scale: 0.01, label: "1:100" },
  { scale: 0.005, label: "1:200" },
  { scale: 0.002, label: "1:500" },
  { scale: 0.001, label: "1:1000" },
]

export function pickIsoScale(
  fitW: number,
  fitH: number,
  maxW: number,
  maxH: number,
  maxScale?: number
): { scale: number; label: string } {
  const safeW = Math.max(fitW, 0.1)
  const safeH = Math.max(fitH, 0.1)
  const chosen = ISO_SCALES.find(
    (entry) =>
      (maxScale === undefined || entry.scale <= maxScale + 1e-9) &&
      safeW * entry.scale <= maxW &&
      safeH * entry.scale <= maxH
  )
  if (chosen) return chosen
  const exact = Math.min(maxW / safeW, maxH / safeH, maxScale ?? Infinity)
  const denom = Math.max(1, Math.ceil(1 / Math.max(exact, 1e-6)))
  return { scale: 1 / denom, label: `1:${denom}` }
}

export function computeDrawingLayout(
  sizeX: number,
  sizeY: number,
  sizeZ: number,
  orientation: DrawingOrientation = "landscape"
): DrawingLayout {
  const sx = Math.max(sizeX, 0.1)
  const sy = Math.max(sizeY, 0.1)
  const sz = Math.max(sizeZ, 0.1)

  const maxDim = Math.max(sx, sy, sz)
  const maxAllowedScale = maxDim < 12 ? 10 : maxDim < 35 ? 2 : 1

  const isPortrait = orientation === "portrait"
  const sheetW = isPortrait ? 210 : 297
  const sheetH = isPortrait ? 297 : 210

  const tbW = 108
  const tbH = 32
  const frame: DrawingRectMm = isPortrait
    ? { x: 15, y: 10, width: 185, height: 277 }
    : { x: 15, y: 10, width: 272, height: 190 }
  const titleBlock: DrawingRectMm = {
    x: frame.x + frame.width - tbW,
    y: frame.y + frame.height - tbH,
    width: tbW,
    height: tbH,
  }

  const pad = 7
  const areaLeft = frame.x + pad // 22
  const areaTop = frame.y + pad // 17
  const areaRight = frame.x + frame.width - pad // 280 (L) / 193 (P)
  const areaBottom = frame.y + frame.height - pad // 193 (L) / 280 (P)

  const dimLeft = 14
  const dimTop = 12
  const orthoLeftMin = areaLeft + dimLeft // 36
  const orthoTopMin = areaTop + dimTop // 29
  const labelBottom = 6

  const minGapX = isPortrait ? 18 : 22
  const minGapY = 20
  const maxFrontW = isPortrait ? 92 : 132
  const maxOrthoW = isPortrait ? 139 : 222
  const maxFrontH = isPortrait ? 126 : 84
  const maxOrthoH = isPortrait ? 192 : 138

  let chosen = ISO_SCALES.find(
    (entry) =>
      entry.scale <= maxAllowedScale + 1e-9 &&
      sx * entry.scale <= maxFrontW &&
      (sx + sy) * entry.scale <= maxOrthoW &&
      sz * entry.scale <= maxFrontH &&
      (sz + sy) * entry.scale <= maxOrthoH
  )

  if (!chosen) {
    const exactFit = Math.min(
      maxAllowedScale,
      maxFrontW / sx,
      maxOrthoW / (sx + sy),
      maxFrontH / sz,
      maxOrthoH / (sz + sy)
    )
    const denom = Math.max(1, Math.ceil(1 / Math.max(exactFit, 1e-6)))
    chosen = { scale: 1 / denom, label: `1:${denom}` }
  }

  const s = chosen.scale
  const frontW = sx * s
  const frontH = sz * s
  const sideW = sy * s
  const topH = sy * s

  let frontX: number
  let frontY: number
  let gapX: number
  let gapY: number
  let isoX: number
  let isoY: number

  if (isPortrait) {
    const orthoBottomMax = titleBlock.y - 14 // 241
    const availW = areaRight - orthoLeftMin // 157
    const freeW = Math.max(0, availW - (frontW + sideW))
    gapX = Math.max(minGapX, Math.min(34, freeW * 0.36))
    const maxFrontX = Math.min(
      areaRight - 56 - frontW,
      areaRight - gapX - sideW - frontW
    )
    frontX = Math.max(
      orthoLeftMin,
      Math.min(maxFrontX, orthoLeftMin + (freeW - gapX) * 0.4)
    )

    const availH = orthoBottomMax - orthoTopMin // 212
    const freeH = Math.max(0, availH - (frontH + topH))
    gapY = Math.max(minGapY, Math.min(36, freeH * 0.36))
    const maxFrontY = Math.min(
      titleBlock.y - 60 - frontH,
      orthoBottomMax - gapY - topH - frontH
    )
    frontY = Math.max(
      orthoTopMin,
      Math.min(maxFrontY, orthoTopMin + (freeH - gapY) * 0.42)
    )

    isoX = frontX + frontW + Math.max(14, gapX * 0.75)
    isoY = frontY + frontH + 14
  } else {
    const availW = areaRight - orthoLeftMin // 244
    const freeW = Math.max(0, availW - (frontW + sideW))
    gapX = Math.max(minGapX, Math.min(42, freeW * 0.36))
    const maxFrontX = Math.min(
      titleBlock.x - 10 - frontW,
      areaRight - gapX - sideW - frontW
    )
    frontX = Math.max(
      orthoLeftMin,
      Math.min(maxFrontX, orthoLeftMin + (freeW - gapX) * 0.42)
    )

    const availH = areaBottom - labelBottom - orthoTopMin // 158
    const freeH = Math.max(0, availH - (frontH + topH))
    gapY = Math.max(minGapY, Math.min(34, freeH * 0.36))
    const maxFrontY = Math.min(
      titleBlock.y - 54 - frontH,
      areaBottom - labelBottom - gapY - topH - frontH
    )
    frontY = Math.max(
      orthoTopMin,
      Math.min(maxFrontY, orthoTopMin + (freeH - gapY) * 0.42)
    )

    isoX = frontX + frontW + Math.max(16, gapX * 0.8)
    isoY = frontY + frontH + 14
  }

  const front: DrawingRectMm = {
    x: frontX,
    y: frontY,
    width: frontW,
    height: frontH,
  }
  const side: DrawingRectMm = {
    x: frontX + frontW + gapX,
    y: frontY,
    width: sideW,
    height: frontH,
  }
  const top: DrawingRectMm = {
    x: frontX,
    y: frontY + frontH + gapY,
    width: frontW,
    height: topH,
  }
  const iso: DrawingRectMm = {
    x: isoX,
    y: isoY,
    width: Math.max(24, areaRight - isoX),
    height: Math.max(24, titleBlock.y - 11 - isoY),
  }

  return {
    orientation,
    sheetW,
    sheetH,
    frame,
    titleBlock,
    scale: s,
    scaleLabel: chosen.label,
    front,
    side,
    top,
    iso,
  }
}

export function formatDrawingDim(mm: number, unit: "mm" | "cm"): string {
  const safeMm = Number.isFinite(mm) ? Math.max(0, mm) : 0
  const val = unit === "cm" ? safeMm / 10 : safeMm
  const decimals = unit === "cm" ? 2 : safeMm < 1 && safeMm > 0 ? 2 : 1
  const fixed = val.toFixed(decimals)
  const trimmed = fixed.replace(/\.?0+$/, "")
  return trimmed === "" || trimmed === "-0" ? "0" : trimmed
}

export function escapeXml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

function n(v: number): string {
  return Number.isFinite(v) ? v.toFixed(2) : "0"
}

function truncateTitle(title: string, maxChars = 38): string {
  const clean = title.trim()
  if (clean.length <= maxChars) return clean
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`
}

function renderHorizontalDimension(
  x1: number,
  x2: number,
  refY: number,
  offsetUp: number,
  text: string
): string {
  const dimY = refY - offsetUp
  const extStartY = refY - 1.5
  const extEndY = dimY - 2.0
  const span = x2 - x1
  const arrowLen = 2.6
  const arrowHalfW = 0.55
  const midX = (x1 + x2) / 2
  const textY = dimY - 1.2

  const parts: string[] = [
    `<line x1="${n(x1)}" y1="${n(extStartY)}" x2="${n(x1)}" y2="${n(extEndY)}" stroke="#0f172a" stroke-width="0.18" />`,
    `<line x1="${n(x2)}" y1="${n(extStartY)}" x2="${n(x2)}" y2="${n(extEndY)}" stroke="#0f172a" stroke-width="0.18" />`,
    `<line x1="${n(x1)}" y1="${n(dimY)}" x2="${n(x2)}" y2="${n(dimY)}" stroke="#0f172a" stroke-width="0.18" />`,
  ]

  if (span >= 10) {
    parts.push(
      `<polygon points="${n(x1)},${n(dimY)} ${n(x1 + arrowLen)},${n(dimY - arrowHalfW)} ${n(x1 + arrowLen)},${n(dimY + arrowHalfW)}" fill="#0f172a" />`,
      `<polygon points="${n(x2)},${n(dimY)} ${n(x2 - arrowLen)},${n(dimY - arrowHalfW)} ${n(x2 - arrowLen)},${n(dimY + arrowHalfW)}" fill="#0f172a" />`
    )
  } else {
    const tail = 3.5
    parts.push(
      `<line x1="${n(x1 - tail)}" y1="${n(dimY)}" x2="${n(x1)}" y2="${n(dimY)}" stroke="#0f172a" stroke-width="0.18" />`,
      `<line x1="${n(x2)}" y1="${n(dimY)}" x2="${n(x2 + tail)}" y2="${n(dimY)}" stroke="#0f172a" stroke-width="0.18" />`,
      `<polygon points="${n(x1)},${n(dimY)} ${n(x1 - arrowLen)},${n(dimY - arrowHalfW)} ${n(x1 - arrowLen)},${n(dimY + arrowHalfW)}" fill="#0f172a" />`,
      `<polygon points="${n(x2)},${n(dimY)} ${n(x2 + arrowLen)},${n(dimY - arrowHalfW)} ${n(x2 + arrowLen)},${n(dimY + arrowHalfW)}" fill="#0f172a" />`
    )
  }

  parts.push(
    `<text x="${n(midX)}" y="${n(textY)}" font-size="3.1" fill="#0f172a" text-anchor="middle">${escapeXml(text)}</text>`
  )
  return parts.join("")
}

function renderVerticalDimension(
  y1: number,
  y2: number,
  refX: number,
  offsetLeft: number,
  text: string
): string {
  const dimX = refX - offsetLeft
  const extStartX = refX - 1.5
  const extEndX = dimX - 2.0
  const span = y2 - y1
  const arrowLen = 2.6
  const arrowHalfW = 0.55
  const midY = (y1 + y2) / 2
  const textX = dimX - 1.2

  const parts: string[] = [
    `<line x1="${n(extStartX)}" y1="${n(y1)}" x2="${n(extEndX)}" y2="${n(y1)}" stroke="#0f172a" stroke-width="0.18" />`,
    `<line x1="${n(extStartX)}" y1="${n(y2)}" x2="${n(extEndX)}" y2="${n(y2)}" stroke="#0f172a" stroke-width="0.18" />`,
    `<line x1="${n(dimX)}" y1="${n(y1)}" x2="${n(dimX)}" y2="${n(y2)}" stroke="#0f172a" stroke-width="0.18" />`,
  ]

  if (span >= 10) {
    parts.push(
      `<polygon points="${n(dimX)},${n(y1)} ${n(dimX - arrowHalfW)},${n(y1 + arrowLen)} ${n(dimX + arrowHalfW)},${n(y1 + arrowLen)}" fill="#0f172a" />`,
      `<polygon points="${n(dimX)},${n(y2)} ${n(dimX - arrowHalfW)},${n(y2 - arrowLen)} ${n(dimX + arrowHalfW)},${n(y2 - arrowLen)}" fill="#0f172a" />`
    )
  } else {
    const tail = 3.5
    parts.push(
      `<line x1="${n(dimX)}" y1="${n(y1 - tail)}" x2="${n(dimX)}" y2="${n(y1)}" stroke="#0f172a" stroke-width="0.18" />`,
      `<line x1="${n(dimX)}" y1="${n(y2)}" x2="${n(dimX)}" y2="${n(y2 + tail)}" stroke="#0f172a" stroke-width="0.18" />`,
      `<polygon points="${n(dimX)},${n(y1)} ${n(dimX - arrowHalfW)},${n(y1 - arrowLen)} ${n(dimX + arrowHalfW)},${n(y1 - arrowLen)}" fill="#0f172a" />`,
      `<polygon points="${n(dimX)},${n(y2)} ${n(dimX - arrowHalfW)},${n(y2 + arrowLen)} ${n(dimX + arrowHalfW)},${n(y2 + arrowLen)}" fill="#0f172a" />`
    )
  }

  parts.push(
    `<text x="${n(textX)}" y="${n(midY)}" font-size="3.1" fill="#0f172a" text-anchor="middle" transform="rotate(-90 ${n(textX)} ${n(midY)})">${escapeXml(text)}</text>`
  )
  return parts.join("")
}

function renderIsoFirstAngleSymbol(
  cellX: number,
  cellY: number,
  cellW: number,
  cellH: number
): string {
  const symAreaLeft = cellX + 12
  const symAreaRight = cellX + cellW - 1.5
  const symAreaW = symAreaRight - symAreaLeft
  const cy = cellY + (cellH + 0.2) / 2
  const r2 = 2.0
  const r1 = 1.0
  const trapW = 4.4
  const gap = 2.8
  const totalW = trapW + gap + r2 * 2
  const startX = symAreaLeft + (symAreaW - totalW) / 2
  const trapLeft = startX
  const trapRight = startX + trapW
  const circCx = trapRight + gap + r2

  const clLeft = trapLeft - 1.2
  const clRight = circCx + r2 + 1.2
  const clTop = cy - r2 - 0.9
  const clBottom = cy + r2 + 0.9

  return [
    `<text x="${n(cellX + 2.5)}" y="${n(cellY + 2.5)}" font-size="1.8" fill="#64748b">ISO E</text>`,
    `<g fill="none" stroke="#0f172a">`,
    `<line x1="${n(clLeft)}" y1="${n(cy)}" x2="${n(clRight)}" y2="${n(cy)}" stroke-width="0.14" stroke-dasharray="2.2,0.8,0.4,0.8" />`,
    `<line x1="${n(circCx)}" y1="${n(clTop)}" x2="${n(circCx)}" y2="${n(clBottom)}" stroke-width="0.14" stroke-dasharray="2.2,0.8,0.4,0.8" />`,
    `<polygon points="${n(trapLeft)},${n(cy - r2)} ${n(trapRight)},${n(cy - r1)} ${n(trapRight)},${n(cy + r1)} ${n(trapLeft)},${n(cy + r2)}" stroke-width="0.24" />`,
    `<circle cx="${n(circCx)}" cy="${n(cy)}" r="${n(r2)}" stroke-width="0.24" />`,
    `<circle cx="${n(circCx)}" cy="${n(cy)}" r="${n(r1)}" stroke-width="0.24" />`,
    `</g>`,
  ].join("")
}

function renderViewImage(view: RenderedDrawingView): string {
  return `<image href="${view.dataUrl}" xlink:href="${view.dataUrl}" x="${n(view.imgX)}" y="${n(view.imgY)}" width="${n(view.imgW)}" height="${n(view.imgH)}" preserveAspectRatio="none" />`
}

function renderManualHorizontalDim(
  pAx: number,
  pAy: number,
  pBx: number,
  pBy: number,
  dimY: number,
  text: string
): string {
  const x1 = Math.min(pAx, pBx)
  const x2 = Math.max(pAx, pBx)
  const span = x2 - x1
  const arrowLen = 2.4
  const arrowHalfW = 0.5
  const midX = (x1 + x2) / 2
  const extDir = dimY <= Math.min(pAy, pBy) ? -1 : 1
  const textY = extDir < 0 ? dimY - 1.1 : dimY + 3.2

  const parts: string[] = [
    `<circle cx="${n(pAx)}" cy="${n(pAy)}" r="0.5" fill="#0f172a" />`,
    `<circle cx="${n(pBx)}" cy="${n(pBy)}" r="0.5" fill="#0f172a" />`,
    `<line x1="${n(pAx)}" y1="${n(pAy)}" x2="${n(pAx)}" y2="${n(dimY + extDir * 1.8)}" stroke="#0f172a" stroke-width="0.16" />`,
    `<line x1="${n(pBx)}" y1="${n(pBy)}" x2="${n(pBx)}" y2="${n(dimY + extDir * 1.8)}" stroke="#0f172a" stroke-width="0.16" />`,
    `<line x1="${n(x1)}" y1="${n(dimY)}" x2="${n(x2)}" y2="${n(dimY)}" stroke="#0f172a" stroke-width="0.18" />`,
  ]

  if (span >= 9) {
    parts.push(
      `<polygon points="${n(x1)},${n(dimY)} ${n(x1 + arrowLen)},${n(dimY - arrowHalfW)} ${n(x1 + arrowLen)},${n(dimY + arrowHalfW)}" fill="#0f172a" />`,
      `<polygon points="${n(x2)},${n(dimY)} ${n(x2 - arrowLen)},${n(dimY - arrowHalfW)} ${n(x2 - arrowLen)},${n(dimY + arrowHalfW)}" fill="#0f172a" />`
    )
  } else {
    const tail = 3.2
    parts.push(
      `<line x1="${n(x1 - tail)}" y1="${n(dimY)}" x2="${n(x1)}" y2="${n(dimY)}" stroke="#0f172a" stroke-width="0.18" />`,
      `<line x1="${n(x2)}" y1="${n(dimY)}" x2="${n(x2 + tail)}" y2="${n(dimY)}" stroke="#0f172a" stroke-width="0.18" />`,
      `<polygon points="${n(x1)},${n(dimY)} ${n(x1 - arrowLen)},${n(dimY - arrowHalfW)} ${n(x1 - arrowLen)},${n(dimY + arrowHalfW)}" fill="#0f172a" />`,
      `<polygon points="${n(x2)},${n(dimY)} ${n(x2 + arrowLen)},${n(dimY - arrowHalfW)} ${n(x2 + arrowLen)},${n(dimY + arrowHalfW)}" fill="#0f172a" />`
    )
  }

  parts.push(
    `<text x="${n(midX)}" y="${n(textY)}" font-size="2.7" fill="#0f172a" text-anchor="middle" paint-order="stroke" stroke="#ffffff" stroke-width="1.2">${escapeXml(text)}</text>`
  )
  return parts.join("")
}

function renderManualVerticalDim(
  pAx: number,
  pAy: number,
  pBx: number,
  pBy: number,
  dimX: number,
  text: string
): string {
  const y1 = Math.min(pAy, pBy)
  const y2 = Math.max(pAy, pBy)
  const span = y2 - y1
  const arrowLen = 2.4
  const arrowHalfW = 0.5
  const midY = (y1 + y2) / 2
  const extDir = dimX <= Math.min(pAx, pBx) ? -1 : 1
  const textX = extDir < 0 ? dimX - 1.1 : dimX + 3.0

  const parts: string[] = [
    `<circle cx="${n(pAx)}" cy="${n(pAy)}" r="0.5" fill="#0f172a" />`,
    `<circle cx="${n(pBx)}" cy="${n(pBy)}" r="0.5" fill="#0f172a" />`,
    `<line x1="${n(pAx)}" y1="${n(pAy)}" x2="${n(dimX + extDir * 1.8)}" y2="${n(pAy)}" stroke="#0f172a" stroke-width="0.16" />`,
    `<line x1="${n(pBx)}" y1="${n(pBy)}" x2="${n(dimX + extDir * 1.8)}" y2="${n(pBy)}" stroke="#0f172a" stroke-width="0.16" />`,
    `<line x1="${n(dimX)}" y1="${n(y1)}" x2="${n(dimX)}" y2="${n(y2)}" stroke="#0f172a" stroke-width="0.18" />`,
  ]

  if (span >= 9) {
    parts.push(
      `<polygon points="${n(dimX)},${n(y1)} ${n(dimX - arrowHalfW)},${n(y1 + arrowLen)} ${n(dimX + arrowHalfW)},${n(y1 + arrowLen)}" fill="#0f172a" />`,
      `<polygon points="${n(dimX)},${n(y2)} ${n(dimX - arrowHalfW)},${n(y2 - arrowLen)} ${n(dimX + arrowHalfW)},${n(y2 - arrowLen)}" fill="#0f172a" />`
    )
  } else {
    const tail = 3.2
    parts.push(
      `<line x1="${n(dimX)}" y1="${n(y1 - tail)}" x2="${n(dimX)}" y2="${n(y1)}" stroke="#0f172a" stroke-width="0.18" />`,
      `<line x1="${n(dimX)}" y1="${n(y2)}" x2="${n(dimX)}" y2="${n(y2 + tail)}" stroke="#0f172a" stroke-width="0.18" />`,
      `<polygon points="${n(dimX)},${n(y1)} ${n(dimX - arrowHalfW)},${n(y1 - arrowLen)} ${n(dimX + arrowHalfW)},${n(y1 - arrowLen)}" fill="#0f172a" />`,
      `<polygon points="${n(dimX)},${n(y2)} ${n(dimX - arrowHalfW)},${n(y2 + arrowLen)} ${n(dimX + arrowHalfW)},${n(y2 + arrowLen)}" fill="#0f172a" />`
    )
  }

  parts.push(
    `<text x="${n(textX)}" y="${n(midY)}" font-size="2.7" fill="#0f172a" text-anchor="middle" paint-order="stroke" stroke="#ffffff" stroke-width="1.2" transform="rotate(-90 ${n(textX)} ${n(midY)})">${escapeXml(text)}</text>`
  )
  return parts.join("")
}

function renderManualAlignedDim(
  pAx: number,
  pAy: number,
  pBx: number,
  pBy: number,
  viewCenterX: number,
  viewCenterY: number,
  offsetMm: number,
  text: string
): string {
  const dx = pBx - pAx
  const dy = pBy - pAy
  const len = Math.hypot(dx, dy)
  if (len < 1.0) return ""

  const ux = dx / len
  const uy = dy / len
  let nx = -uy
  let ny = ux
  const midX = (pAx + pBx) / 2
  const midY = (pAy + pBy) / 2
  // Offset perpendicular outward away from the view center
  if ((midX - viewCenterX) * nx + (midY - viewCenterY) * ny < 0) {
    nx = -nx
    ny = -ny
  }

  const dAx = pAx + nx * offsetMm
  const dAy = pAy + ny * offsetMm
  const dBx = pBx + nx * offsetMm
  const dBy = pBy + ny * offsetMm
  const extAx = dAx + nx * 1.6
  const extAy = dAy + ny * 1.6
  const extBx = dBx + nx * 1.6
  const extBy = dBy + ny * 1.6

  const arrowLen = 2.4
  const arrowHalfW = 0.5
  const inside = len >= 9
  const aDir = inside ? 1 : -1

  const arrowA = `<polygon points="${n(dAx)},${n(dAy)} ${n(dAx + ux * arrowLen * aDir + nx * arrowHalfW)},${n(dAy + uy * arrowLen * aDir + ny * arrowHalfW)} ${n(dAx + ux * arrowLen * aDir - nx * arrowHalfW)},${n(dAy + uy * arrowLen * aDir - ny * arrowHalfW)}" fill="#0f172a" />`
  const arrowB = `<polygon points="${n(dBx)},${n(dBy)} ${n(dBx - ux * arrowLen * aDir + nx * arrowHalfW)},${n(dBy - uy * arrowLen * aDir + ny * arrowHalfW)} ${n(dBx - ux * arrowLen * aDir - nx * arrowHalfW)},${n(dBy - uy * arrowLen * aDir - ny * arrowHalfW)}" fill="#0f172a" />`

  let angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI
  if (angleDeg <= -90) angleDeg += 180
  if (angleDeg > 90) angleDeg -= 180

  const labelX = (dAx + dBx) / 2 + nx * 1.4
  const labelY = (dAy + dBy) / 2 + ny * 1.4

  const tailLines = inside
    ? ""
    : `<line x1="${n(dAx - ux * 3.0)}" y1="${n(dAy - uy * 3.0)}" x2="${n(dAx)}" y2="${n(dAy)}" stroke="#0f172a" stroke-width="0.18" />` +
      `<line x1="${n(dBx)}" y1="${n(dBy)}" x2="${n(dBx + ux * 3.0)}" y2="${n(dBy + uy * 3.0)}" stroke="#0f172a" stroke-width="0.18" />`

  return [
    `<circle cx="${n(pAx)}" cy="${n(pAy)}" r="0.5" fill="#0f172a" />`,
    `<circle cx="${n(pBx)}" cy="${n(pBy)}" r="0.5" fill="#0f172a" />`,
    `<line x1="${n(pAx)}" y1="${n(pAy)}" x2="${n(extAx)}" y2="${n(extAy)}" stroke="#0f172a" stroke-width="0.16" />`,
    `<line x1="${n(pBx)}" y1="${n(pBy)}" x2="${n(extBx)}" y2="${n(extBy)}" stroke="#0f172a" stroke-width="0.16" />`,
    `<line x1="${n(dAx)}" y1="${n(dAy)}" x2="${n(dBx)}" y2="${n(dBy)}" stroke="#0f172a" stroke-width="0.18" />`,
    tailLines,
    arrowA,
    arrowB,
    `<text x="${n(labelX)}" y="${n(labelY)}" font-size="2.7" fill="#0f172a" text-anchor="middle" paint-order="stroke" stroke="#ffffff" stroke-width="1.2" transform="rotate(${angleDeg.toFixed(1)} ${n(labelX)} ${n(labelY)})">${escapeXml(text)}</text>`,
  ].join("")
}

function renderManualMeasurements(
  measurements: DrawingManualMeasurement[] | undefined,
  layout: DrawingLayout,
  bounds: DrawingBoundsMm,
  unit: "mm" | "cm"
): string {
  if (!measurements || measurements.length === 0) return ""
  const { frame, front, side, top, scale: s } = layout

  const projectFront = (x: number, z: number) => ({
    x: front.x + (x - bounds.minX) * s,
    y: front.y + (bounds.maxZ - z) * s,
  })
  const projectSide = (y: number, z: number) => ({
    x: side.x + (bounds.maxY - y) * s,
    y: side.y + (bounds.maxZ - z) * s,
  })
  const projectTop = (x: number, y: number) => ({
    x: top.x + (x - bounds.minX) * s,
    y: top.y + (bounds.maxY - y) * s,
  })

  let topXTier = 0
  let topYTier = 0
  let frontZTier = 0
  const markup: string[] = []

  for (const m of measurements) {
    const [ax, ay, az] = m.pointA
    const [bx, by, bz] = m.pointB
    const dx = Math.abs(bx - ax)
    const dy = Math.abs(by - ay)
    const dz = Math.abs(bz - az)

    const distMm =
      m.axis === "x"
        ? dx
        : m.axis === "y"
          ? dy
          : m.axis === "z"
            ? dz
            : Math.hypot(dx, dy, dz)
    if (!Number.isFinite(distMm) || distMm < 0.05) continue

    const valStr = formatDrawingDim(distMm, unit)
    const cleanLabel = m.label?.trim()
    const rawText = cleanLabel ? `${valStr} (${cleanLabel})` : valStr
    const text = truncateTitle(rawText, 24)

    const isPureX = m.axis === "x" || (dx >= 0.05 && dy < 0.05 && dz < 0.05)
    const isPureY = m.axis === "y" || (dy >= 0.05 && dx < 0.05 && dz < 0.05)
    const isPureZ = m.axis === "z" || (dz >= 0.05 && dx < 0.05 && dy < 0.05)

    if (isPureX) {
      const pA = projectTop(ax, ay)
      const pB = projectTop(bx, by)
      const minAboveY = front.y + front.height + 7.5
      const preferredAboveY = top.y - 5.5 - topXTier * 5.0
      const dimY =
        topXTier === 0 || preferredAboveY >= minAboveY
          ? Math.max(minAboveY, preferredAboveY)
          : Math.min(
              frame.y + frame.height - 4.0,
              top.y + top.height + 8.5 + (topXTier - 1) * 5.0
            )
      topXTier += 1
      markup.push(renderManualHorizontalDim(pA.x, pA.y, pB.x, pB.y, dimY, text))
    } else if (isPureY) {
      const pA = projectTop(ax, ay)
      const pB = projectTop(bx, by)
      const dimX = Math.max(frame.x + 5.0, top.x - 6.5 - topYTier * 5.0)
      topYTier += 1
      markup.push(renderManualVerticalDim(pA.x, pA.y, pB.x, pB.y, dimX, text))
    } else if (isPureZ) {
      const pA = projectFront(ax, az)
      const pB = projectFront(bx, bz)
      const dimX = Math.min(side.x - 3.5, front.x + front.width + 6.5 + frontZTier * 5.0)
      frontZTier += 1
      markup.push(renderManualVerticalDim(pA.x, pA.y, pB.x, pB.y, dimX, text))
    } else {
      const lenTop = Math.hypot(dx, dy)
      const lenFront = Math.hypot(dx, dz)
      const lenSide = Math.hypot(dy, dz)
      if (lenTop >= lenFront && lenTop >= lenSide) {
        const pA = projectTop(ax, ay)
        const pB = projectTop(bx, by)
        markup.push(
          renderManualAlignedDim(
            pA.x,
            pA.y,
            pB.x,
            pB.y,
            top.x + top.width / 2,
            top.y + top.height / 2,
            5.5,
            text
          )
        )
      } else if (lenFront >= lenSide) {
        const pA = projectFront(ax, az)
        const pB = projectFront(bx, bz)
        markup.push(
          renderManualAlignedDim(
            pA.x,
            pA.y,
            pB.x,
            pB.y,
            front.x + front.width / 2,
            front.y + front.height / 2,
            5.5,
            text
          )
        )
      } else {
        const pA = projectSide(ay, az)
        const pB = projectSide(by, bz)
        markup.push(
          renderManualAlignedDim(
            pA.x,
            pA.y,
            pB.x,
            pB.y,
            side.x + side.width / 2,
            side.y + side.height / 2,
            5.5,
            text
          )
        )
      }
    }
  }

  return markup.length > 0 ? `<g>${markup.join("")}</g>` : ""
}

export function buildTechnicalDrawingSvg(params: {
  layout: DrawingLayout
  bounds: DrawingBoundsMm
  views: {
    front: RenderedDrawingView
    side: RenderedDrawingView
    top: RenderedDrawingView
    iso: RenderedDrawingView
  }
  isoScaleLabel: string
  title: string
  author?: string
  unit: "mm" | "cm"
  partCount: number
  pageNumber?: number
  pageCount?: number
  dateStr: string
  labels: DrawingSheetLabels
  manualMeasurements?: DrawingManualMeasurement[]
}): string {
  const {
    layout,
    bounds,
    views,
    isoScaleLabel,
    unit,
    partCount,
    dateStr,
    labels,
  } = params
  const { frame, titleBlock, front, side, top, iso } = layout
  const pageNumber = Math.max(1, params.pageNumber ?? 1)
  const pageCount = Math.max(pageNumber, params.pageCount ?? 1)
  const pageLabel = `${pageNumber}/${pageCount}`

  const displayTitle = truncateTitle(params.title || labels.untitled, 38)
  const cleanAuthor = (params.author ?? "").trim()
  const wStr = formatDrawingDim(bounds.sizeX, unit)
  const dStr = formatDrawingDim(bounds.sizeY, unit)
  const hStr = formatDrawingDim(bounds.sizeZ, unit)
  const dimsSummary = `${wStr} × ${dStr} × ${hStr}`

  const isoRect = views.iso.paperRect ?? iso
  const isoLabelY = Math.min(titleBlock.y - 2.5, isoRect.y + isoRect.height + 5.0)
  const view3dCaption = `${labels.view3d} (${isoScaleLabel})`

  const tbX = titleBlock.x
  const tbY = titleBlock.y
  const tbW = titleBlock.width
  const tbH = titleBlock.height
  const tbRight = tbX + tbW
  const tbBottom = tbY + tbH

  const r1 = tbY + 8.5
  const r2 = tbY + 16.0
  const r3 = tbY + 23.5

  const colScaleEnd = tbX + 36
  const colUnitsEnd = tbX + 64
  const colDimsEnd = tbX + 58
  const colPartsEnd = tbX + 83

  const row4Markup = cleanAuthor
    ? [
        `<line x1="${n(tbX + 48)}" y1="${n(r3)}" x2="${n(tbX + 48)}" y2="${n(tbBottom)}" stroke="#0f172a" stroke-width="0.2" />`,
        `<line x1="${n(tbX + 75)}" y1="${n(r3)}" x2="${n(tbX + 75)}" y2="${n(tbBottom)}" stroke="#0f172a" stroke-width="0.2" />`,
        `<text x="${n(tbX + 2.5)}" y="${n(r3 + 2.4)}" font-size="1.8" fill="#64748b">${escapeXml(labels.author)}</text>`,
        `<text x="${n(tbX + 2.5)}" y="${n(r3 + 6.0)}" font-size="2.5" font-weight="500" fill="#0f172a">${escapeXml(truncateTitle(cleanAuthor, 22))}</text>`,
        `<text x="${n(tbX + 50.5)}" y="${n(r3 + 2.4)}" font-size="1.8" fill="#64748b">${escapeXml(labels.date)}</text>`,
        `<text x="${n(tbX + 50.5)}" y="${n(r3 + 6.0)}" font-size="2.5" fill="#0f172a">${escapeXml(dateStr)}</text>`,
        `<text x="${n(tbX + 77.5)}" y="${n(r3 + 2.4)}" font-size="1.8" fill="#64748b">${escapeXml(labels.createdIn)}</text>`,
        `<text x="${n(tbX + 77.5)}" y="${n(r3 + 6.0)}" font-size="2.5" font-weight="500" fill="#0f172a">Adivi Addhole</text>`,
      ].join("")
    : [
        `<line x1="${n(tbX + 48)}" y1="${n(r3)}" x2="${n(tbX + 48)}" y2="${n(tbBottom)}" stroke="#0f172a" stroke-width="0.2" />`,
        `<text x="${n(tbX + 2.5)}" y="${n(r3 + 2.4)}" font-size="1.8" fill="#64748b">${escapeXml(labels.date)}</text>`,
        `<text x="${n(tbX + 2.5)}" y="${n(r3 + 6.0)}" font-size="2.5" fill="#0f172a">${escapeXml(dateStr)}</text>`,
        `<text x="${n(tbX + 50.5)}" y="${n(r3 + 2.4)}" font-size="1.8" fill="#64748b">${escapeXml(labels.createdIn)}</text>`,
        `<text x="${n(tbX + 50.5)}" y="${n(r3 + 6.0)}" font-size="2.5" font-weight="500" fill="#0f172a">Adivi Addhole</text>`,
      ].join("")

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${layout.sheetW} ${layout.sheetH}" width="${layout.sheetW}mm" height="${layout.sheetH}mm" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif">`,
    `<rect x="0" y="0" width="${layout.sheetW}" height="${layout.sheetH}" fill="#ffffff" />`,
    `<rect x="${n(frame.x)}" y="${n(frame.y)}" width="${n(frame.width)}" height="${n(frame.height)}" fill="none" stroke="#0f172a" stroke-width="0.5" />`,

    // Rendered orthographic and 3D views
    renderViewImage(views.front),
    renderViewImage(views.side),
    renderViewImage(views.top),
    renderViewImage(views.iso),

    // View labels
    `<g font-size="2.5" fill="#475569" letter-spacing="0.35" text-anchor="middle">`,
    `<text x="${n(front.x + front.width / 2)}" y="${n(front.y + front.height + 5.2)}">${escapeXml(labels.front)}</text>`,
    `<text x="${n(side.x + side.width / 2)}" y="${n(side.y + side.height + 5.2)}">${escapeXml(labels.side)}</text>`,
    `<text x="${n(top.x + top.width / 2)}" y="${n(top.y + top.height + 5.2)}">${escapeXml(labels.top)}</text>`,
    `<text x="${n(isoRect.x + isoRect.width / 2)}" y="${n(isoLabelY)}">${escapeXml(view3dCaption)}</text>`,
    `</g>`,

    // ISO 129-1 main overall dimensions (X width, Z height, Y depth)
    `<g>`,
    renderHorizontalDimension(front.x, front.x + front.width, front.y, 6.5, wStr),
    renderVerticalDimension(front.y, front.y + front.height, front.x, 6.5, hStr),
    renderHorizontalDimension(side.x, side.x + side.width, side.y, 6.5, dStr),
    `</g>`,

    // Manual measurements placed with the Measure tool
    renderManualMeasurements(params.manualMeasurements, layout, bounds, unit),

    // ISO 7200 compact title block
    `<g>`,
    `<rect x="${n(tbX)}" y="${n(tbY)}" width="${n(tbW)}" height="${n(tbH)}" fill="#ffffff" stroke="#0f172a" stroke-width="0.45" />`,
    `<line x1="${n(tbX)}" y1="${n(r1)}" x2="${n(tbRight)}" y2="${n(r1)}" stroke="#0f172a" stroke-width="0.2" />`,
    `<line x1="${n(tbX)}" y1="${n(r2)}" x2="${n(tbRight)}" y2="${n(r2)}" stroke="#0f172a" stroke-width="0.2" />`,
    `<line x1="${n(tbX)}" y1="${n(r3)}" x2="${n(tbRight)}" y2="${n(r3)}" stroke="#0f172a" stroke-width="0.2" />`,

    // Vertical column dividers (relative to tbX)
    `<line x1="${n(colScaleEnd)}" y1="${n(r1)}" x2="${n(colScaleEnd)}" y2="${n(r2)}" stroke="#0f172a" stroke-width="0.2" />`,
    `<line x1="${n(colUnitsEnd)}" y1="${n(r1)}" x2="${n(colUnitsEnd)}" y2="${n(r2)}" stroke="#0f172a" stroke-width="0.2" />`,
    `<line x1="${n(colDimsEnd)}" y1="${n(r2)}" x2="${n(colDimsEnd)}" y2="${n(r3)}" stroke="#0f172a" stroke-width="0.2" />`,
    `<line x1="${n(colPartsEnd)}" y1="${n(r2)}" x2="${n(colPartsEnd)}" y2="${n(r3)}" stroke="#0f172a" stroke-width="0.2" />`,

    // Row 1: Title
    `<text x="${n(tbX + 2.5)}" y="${n(tbY + 5.6)}" font-size="3.8" font-weight="700" fill="#0f172a">${escapeXml(displayTitle)}</text>`,

    // Row 2: Scale | Units | ISO E symbol
    `<text x="${n(tbX + 2.5)}" y="${n(r1 + 2.4)}" font-size="1.8" fill="#64748b">${escapeXml(labels.scale)}</text>`,
    `<text x="${n(tbX + 2.5)}" y="${n(r1 + 6.0)}" font-size="3.1" font-weight="600" fill="#0f172a">${escapeXml(layout.scaleLabel)}</text>`,

    `<text x="${n(colScaleEnd + 2.5)}" y="${n(r1 + 2.4)}" font-size="1.8" fill="#64748b">${escapeXml(labels.units)}</text>`,
    `<text x="${n(colScaleEnd + 2.5)}" y="${n(r1 + 6.0)}" font-size="3.1" font-weight="600" fill="#0f172a">${escapeXml(unit)}</text>`,

    renderIsoFirstAngleSymbol(colUnitsEnd, r1, tbRight - colUnitsEnd, r2 - r1),

    // Row 3: Overall dimensions | Parts | Sheet
    `<text x="${n(tbX + 2.5)}" y="${n(r2 + 2.4)}" font-size="1.8" fill="#64748b">${escapeXml(labels.dimensions)}</text>`,
    `<text x="${n(tbX + 2.5)}" y="${n(r2 + 5.8)}" font-size="2.6" font-weight="500" fill="#0f172a">${escapeXml(dimsSummary)}</text>`,

    `<text x="${n(colDimsEnd + 2.5)}" y="${n(r2 + 2.4)}" font-size="1.8" fill="#64748b">${escapeXml(labels.parts)}</text>`,
    `<text x="${n(colDimsEnd + 2.5)}" y="${n(r2 + 5.8)}" font-size="2.6" font-weight="500" fill="#0f172a">${escapeXml(String(partCount))}</text>`,

    `<text x="${n(colPartsEnd + 2.5)}" y="${n(r2 + 2.4)}" font-size="1.8" fill="#64748b">${escapeXml(labels.sheet)}</text>`,
    `<text x="${n(colPartsEnd + 2.5)}" y="${n(r2 + 5.8)}" font-size="2.6" font-weight="500" fill="#0f172a">${escapeXml(pageLabel)}</text>`,

    // Row 4: [Author |] Date | Created in: Adivi Addhole
    row4Markup,
    `</g>`,
    `</svg>`,
  ].join("")
}
