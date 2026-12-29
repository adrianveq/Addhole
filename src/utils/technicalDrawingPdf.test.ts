import { describe, expect, it } from "vitest"
import {
  buildGrayscalePdfBytes,
  buildMultiPageGrayscalePdfBytes,
} from "./technicalDrawingPdf"

function assertValidPdf(
  bytes: Uint8Array,
  expectedMediaBox: string,
  expectedPageCount: number
) {
  const text = new TextDecoder("latin1").decode(bytes)
  expect(text.startsWith("%PDF-1.4\n")).toBe(true)
  expect(text).toContain(`/MediaBox ${expectedMediaBox}`)
  expect(text).toContain("/ColorSpace /DeviceGray")
  expect(text).toContain("/Filter /FlateDecode")
  expect(text).toContain(`/Count ${expectedPageCount}`)
  expect(text.trimEnd().endsWith("%%EOF")).toBe(true)

  const expectedObjTotal = 1 + 2 + expectedPageCount * 3 // free + Catalog + Pages + 3*pages
  const startXrefMatch = text.match(/startxref\n(\d+)\n%%EOF/)
  expect(startXrefMatch).not.toBeNull()
  const xrefPos = Number(startXrefMatch![1])
  expect(text.slice(xrefPos, xrefPos + 5)).toBe("xref\n")

  const xrefBlock = text.slice(xrefPos).split("trailer")[0]
  const entryLines = xrefBlock.trim().split("\n").slice(2)
  expect(entryLines.length).toBe(expectedObjTotal)
  for (let objNum = 1; objNum < entryLines.length; objNum++) {
    const offset = Number(entryLines[objNum].slice(0, 10))
    const header = `${objNum} 0 obj`
    expect(text.slice(offset, offset + header.length)).toBe(header)
  }
}

describe("technicalDrawingPdf", () => {
  it("builds valid landscape and portrait single-page A4 grayscale PDF 1.4 documents", () => {
    const w = 16
    const h = 12
    const gray = new Uint8Array(w * h)
    gray.fill(255)
    for (let x = 0; x < w; x++) gray[x] = 0

    assertValidPdf(
      buildGrayscalePdfBytes(gray, w, h, "landscape"),
      "[0 0 841.89 595.28]",
      1
    )
    assertValidPdf(
      buildGrayscalePdfBytes(gray, w, h, "portrait"),
      "[0 0 595.28 841.89]",
      1
    )
  })

  it("builds a valid 3-page A4 grayscale PDF with accurate Kids and xref offsets", () => {
    const makePage = (shade: number) => {
      const gray = new Uint8Array(12 * 8)
      gray.fill(shade)
      return { grayPixels: gray, widthPx: 12, heightPx: 8 }
    }
    const bytes = buildMultiPageGrayscalePdfBytes(
      [makePage(255), makePage(200), makePage(150)],
      "landscape"
    )
    const text = new TextDecoder("latin1").decode(bytes)
    expect(text).toContain("/Kids [3 0 R 6 0 R 9 0 R] /Count 3")
    assertValidPdf(bytes, "[0 0 841.89 595.28]", 3)
  })
})
