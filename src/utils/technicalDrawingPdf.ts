import { zlibSync } from "fflate"
import type { DrawingOrientation } from "./technicalDrawingSheet"

const A4_SHORT_PT = 595.28
const A4_LONG_PT = 841.89

export interface GrayscalePdfPage {
  grayPixels: Uint8Array
  widthPx: number
  heightPx: number
}

function concatChunks(chunks: Uint8Array[]): Uint8Array {
  let total = 0
  for (const c of chunks) total += c.length
  const out = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.length
  }
  return out
}

export function buildMultiPageGrayscalePdfBytes(
  pages: GrayscalePdfPage[],
  orientation: DrawingOrientation = "landscape"
): Uint8Array {
  const ptW = orientation === "portrait" ? A4_SHORT_PT : A4_LONG_PT
  const ptH = orientation === "portrait" ? A4_LONG_PT : A4_SHORT_PT

  const enc = new TextEncoder()
  const contentStream = enc.encode(
    `q\n${ptW.toFixed(2)} 0 0 ${ptH.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`
  )

  const parts: Uint8Array[] = []
  let cursor = 0
  const push = (chunk: Uint8Array | string) => {
    const bytes = typeof chunk === "string" ? enc.encode(chunk) : chunk
    parts.push(bytes)
    cursor += bytes.length
  }

  // Header + canonical PDF binary marker
  push("%PDF-1.4\n")
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]))

  const offsets: number[] = [0]
  const pageObjIds = pages.map((_, i) => 3 + i * 3)

  // 1: Catalog
  offsets.push(cursor)
  push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")

  // 2: Pages
  offsets.push(cursor)
  push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>\nendobj\n`
  )

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]
    const pageObjId = 3 + i * 3
    const imgObjId = 4 + i * 3
    const contentObjId = 5 + i * 3
    const compressed = zlibSync(page.grayPixels, { level: 6 })

    // Page object
    offsets.push(cursor)
    push(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${ptW.toFixed(2)} ${ptH.toFixed(2)}] ` +
        `/Resources << /XObject << /Im0 ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    )

    // Grayscale Image XObject (lossless FlateDecode)
    offsets.push(cursor)
    push(
      `${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.widthPx} /Height ${page.heightPx} ` +
        `/ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`
    )
    push(compressed)
    push("\nendstream\nendobj\n")

    // Content stream
    offsets.push(cursor)
    push(`${contentObjId} 0 obj\n<< /Length ${contentStream.length} >>\nstream\n`)
    push(contentStream)
    push("endstream\nendobj\n")
  }

  const xrefOffset = cursor
  const objCount = offsets.length
  push(`xref\n0 ${objCount}\n`)
  push("0000000000 65535 f \n")
  for (let i = 1; i < objCount; i++) {
    push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`)
  }

  push(
    `trailer\n<< /Size ${objCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  )

  return concatChunks(parts)
}

export function buildGrayscalePdfBytes(
  grayPixels: Uint8Array,
  widthPx: number,
  heightPx: number,
  orientation: DrawingOrientation = "landscape"
): Uint8Array {
  return buildMultiPageGrayscalePdfBytes(
    [{ grayPixels, widthPx, heightPx }],
    orientation
  )
}

async function rasterizeSvgToGrayscalePage(
  svgMarkup: string,
  widthPx: number,
  heightPx: number
): Promise<GrayscalePdfPage> {
  const svgBlob = new Blob([svgMarkup], { type: "image/svg+xml;charset=utf-8" })
  const url = URL.createObjectURL(svgBlob)

  try {
    const img = new Image()
    img.width = widthPx
    img.height = heightPx
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error("Failed to rasterize SVG drawing."))
      img.src = url
    })
    if (typeof img.decode === "function") {
      await img.decode().catch(() => {})
    }

    const canvas = document.createElement("canvas")
    canvas.width = widthPx
    canvas.height = heightPx
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Could not create 2D canvas context.")

    ctx.fillStyle = "#ffffff"
    ctx.fillRect(0, 0, widthPx, heightPx)
    ctx.drawImage(img, 0, 0, widthPx, heightPx)

    const rgba = ctx.getImageData(0, 0, widthPx, heightPx).data
    const pixelCount = widthPx * heightPx
    const gray = new Uint8Array(pixelCount)
    for (let i = 0; i < pixelCount; i++) {
      const o = i * 4
      gray[i] = (rgba[o] * 77 + rgba[o + 1] * 150 + rgba[o + 2] * 29) >> 8
    }

    return { grayPixels: gray, widthPx, heightPx }
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function svgsToA4PdfBlob(
  svgPages: string[],
  orientation: DrawingOrientation = "landscape",
  dpi = 250
): Promise<Blob> {
  const sheetMmW = orientation === "portrait" ? 210 : 297
  const sheetMmH = orientation === "portrait" ? 297 : 210
  const widthPx = Math.round((sheetMmW / 25.4) * dpi)
  const heightPx = Math.round((sheetMmH / 25.4) * dpi)

  const pages: GrayscalePdfPage[] = []
  for (const svgMarkup of svgPages) {
    pages.push(await rasterizeSvgToGrayscalePage(svgMarkup, widthPx, heightPx))
  }

  const pdfBytes = buildMultiPageGrayscalePdfBytes(pages, orientation)
  const buffer = pdfBytes.buffer.slice(
    pdfBytes.byteOffset,
    pdfBytes.byteOffset + pdfBytes.byteLength
  ) as ArrayBuffer
  return new Blob([buffer], { type: "application/pdf" })
}

export async function svgToA4PdfBlob(
  svgMarkup: string,
  orientation: DrawingOrientation = "landscape",
  dpi = 250
): Promise<Blob> {
  return svgsToA4PdfBlob([svgMarkup], orientation, dpi)
}
