import { describe, expect, it } from "vitest"
import {
  type DrawingOrientation,
  ISO_SCALES,
  buildTechnicalDrawingSvg,
  computeDrawingLayout,
  formatDrawingDim,
  pickIsoScale,
} from "./technicalDrawingSheet"

function rectsOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  )
}

describe("technicalDrawingSheet", () => {
  it("picks smart ISO 5455 standard scales across model sizes", () => {
    const cases: Array<[number, number, number]> = [
      [10, 10, 5],
      [20, 20, 20],
      [50, 50, 50],
      [100, 60, 40],
      [500, 300, 200],
      [300, 15, 20],
    ]
    const labels = new Set(ISO_SCALES.map((s) => s.label))

    for (const [sx, sy, sz] of cases) {
      const layout = computeDrawingLayout(sx, sy, sz)
      expect(labels.has(layout.scaleLabel)).toBe(true)
      expect(layout.scale).toBeGreaterThan(0)
    }

    // Very small (< 12 mm) enlarges beyond 2:1
    expect(computeDrawingLayout(10, 10, 5).scale).toBeGreaterThan(2)
    // Small (12..35 mm) enlarges up to 2:1 for legibility
    expect(computeDrawingLayout(20, 20, 20).scale).toBe(2)
    expect(computeDrawingLayout(20, 20, 20).scaleLabel).toBe("2:1")
    // Medium (>= 35 mm that fits) uses exact 1:1
    expect(computeDrawingLayout(50, 50, 50).scale).toBe(1)
    expect(computeDrawingLayout(50, 50, 50).scaleLabel).toBe("1:1")
    expect(computeDrawingLayout(100, 60, 40).scale).toBe(1)
    expect(computeDrawingLayout(100, 60, 40).scaleLabel).toBe("1:1")
    // Tall model fits 1:1 on portrait
    expect(computeDrawingLayout(40, 30, 120, "portrait").scale).toBe(1)
    // Large model scales down
    expect(computeDrawingLayout(500, 300, 200).scale).toBeLessThan(1)
    expect(pickIsoScale(120, 80, 90, 60, 0.5).scale).toBeLessThanOrEqual(0.5)
  })

  it("maintains exact ISO First-Angle alignment without overlap in landscape and portrait", () => {
    const orientations: DrawingOrientation[] = ["landscape", "portrait"]
    const cases: Array<[number, number, number]> = [
      [10, 10, 5],
      [20, 20, 20],
      [50, 50, 50],
      [100, 60, 40],
      [40, 30, 120],
      [500, 300, 200],
      [300, 15, 20],
      [40, 250, 30],
      [30, 30, 250],
      [15000, 8000, 4000],
    ]

    for (const orientation of orientations) {
      for (const [sx, sy, sz] of cases) {
        const layout = computeDrawingLayout(sx, sy, sz, orientation)

        expect(layout.orientation).toBe(orientation)
        expect(layout.sheetW).toBe(orientation === "portrait" ? 210 : 297)
        expect(layout.sheetH).toBe(orientation === "portrait" ? 297 : 210)

        // Front and Side share horizontal baseline and height
        expect(layout.front.y).toBeCloseTo(layout.side.y, 6)
        expect(layout.front.height).toBeCloseTo(layout.side.height, 6)

        // Front and Top share vertical alignment and width
        expect(layout.front.x).toBeCloseTo(layout.top.x, 6)
        expect(layout.front.width).toBeCloseTo(layout.top.width, 6)

        // Zero overlaps with title block and between views
        expect(rectsOverlap(layout.front, layout.side)).toBe(false)
        expect(rectsOverlap(layout.front, layout.top)).toBe(false)
        expect(rectsOverlap(layout.front, layout.titleBlock)).toBe(false)
        expect(rectsOverlap(layout.top, layout.titleBlock)).toBe(false)
        expect(rectsOverlap(layout.iso, layout.titleBlock)).toBe(false)
        expect(rectsOverlap(layout.iso, layout.top)).toBe(false)

        // 3D view region stays inside frame and strictly above title block & right of top
        expect(layout.iso.x).toBeGreaterThanOrEqual(
          layout.top.x + layout.top.width
        )
        expect(layout.iso.x + layout.iso.width).toBeLessThanOrEqual(
          layout.frame.x + layout.frame.width
        )
        expect(layout.iso.y + layout.iso.height).toBeLessThanOrEqual(
          layout.titleBlock.y
        )
      }
    }
  })

  it("formats mm and cm dimensions with trimmed trailing zeros", () => {
    expect(formatDrawingDim(120, "mm")).toBe("120")
    expect(formatDrawingDim(45.5, "mm")).toBe("45.5")
    expect(formatDrawingDim(0.25, "mm")).toBe("0.25")
    expect(formatDrawingDim(0, "mm")).toBe("0")

    expect(formatDrawingDim(120, "cm")).toBe("12")
    expect(formatDrawingDim(45.5, "cm")).toBe("4.55")
    expect(formatDrawingDim(10, "cm")).toBe("1")
    expect(formatDrawingDim(0, "cm")).toBe("0")
  })

  it("renders optional author cell (XML-escaped) and omits it when empty", () => {
    const bounds = {
      minX: -60,
      maxX: 60,
      minY: -22.5,
      maxY: 22.5,
      minZ: 0,
      maxZ: 30,
      sizeX: 120,
      sizeY: 45,
      sizeZ: 30,
      cx: 0,
      cy: 0,
      cz: 15,
    }
    const layout = computeDrawingLayout(bounds.sizeX, bounds.sizeY, bounds.sizeZ, "portrait")
    const dummyView = {
      dataUrl: "data:image/png;base64,AAAA",
      imgX: 0,
      imgY: 0,
      imgW: 10,
      imgH: 10,
    }
    const labels = {
      front: "PRZÓD",
      side: "BOK",
      top: "GÓRA",
      view3d: "WIDOK 3D",
      scale: "SKALA",
      units: "JEDN.",
      dimensions: "GABARYTY",
      parts: "CZĘŚCI",
      author: "AUTOR",
      date: "DATA",
      sheet: "ARKUSZ",
      createdIn: "STWORZONE W",
      untitled: "Model bez nazwy",
    }

    const withAuthor = buildTechnicalDrawingSvg({
      layout,
      bounds,
      views: { front: dummyView, side: dummyView, top: dummyView, iso: dummyView },
      isoScaleLabel: "1:2",
      title: `Bracket <A&B> "v1"`,
      author: `Jan <K&N>`,
      unit: "mm",
      partCount: 3,
      pageNumber: 2,
      pageCount: 3,
      dateStr: "2026-12-29",
      labels,
    })

    expect(withAuthor).toContain('viewBox="0 0 210 297"')
    expect(withAuthor).toContain('width="210mm" height="297mm"')
    expect(withAuthor).toContain("Bracket &lt;A&amp;B&gt; &quot;v1&quot;")
    expect(withAuthor).toContain(">AUTOR</text>")
    expect(withAuthor).toContain("Jan &lt;K&amp;N&gt;")
    expect(withAuthor).toContain(">STWORZONE W</text>")
    expect(withAuthor).toContain(">Adivi Addhole</text>")
    expect(withAuthor).not.toContain("Adivi AddHole")
    expect(withAuthor).toContain(">ARKUSZ</text>")
    expect(withAuthor).toContain(">2/3</text>")
    expect(withAuthor).toContain("WIDOK 3D (1:2)")
    expect(withAuthor).not.toContain("IZOMETRIA")
    expect(withAuthor).toContain(">ISO E</text>")
    expect(withAuthor).toContain("120 × 45 × 30")
    expect(withAuthor).toContain("2026-12-29")

    const withoutAuthor = buildTechnicalDrawingSvg({
      layout,
      bounds,
      views: { front: dummyView, side: dummyView, top: dummyView, iso: dummyView },
      isoScaleLabel: "1:2",
      title: "Bracket",
      author: "   ",
      unit: "mm",
      partCount: 3,
      pageNumber: 2,
      pageCount: 3,
      dateStr: "2026-12-29",
      labels,
    })

    expect(withoutAuthor).not.toContain(">AUTOR</text>")
    expect(withoutAuthor).toContain(">STWORZONE W</text>")
    expect(withoutAuthor).toContain(">Adivi Addhole</text>")
    expect(withoutAuthor).not.toContain("Adivi AddHole")
    expect(withoutAuthor).toContain(">ARKUSZ</text>")
    expect(withoutAuthor).toContain(">2/3</text>")
  })

  it("renders manual X, Y, Z, and diagonal measurements onto orthographic views", () => {
    const bounds = {
      minX: -50,
      maxX: 50,
      minY: -30,
      maxY: 30,
      minZ: 0,
      maxZ: 40,
      sizeX: 100,
      sizeY: 60,
      sizeZ: 40,
      cx: 0,
      cy: 0,
      cz: 20,
    }
    const layout = computeDrawingLayout(bounds.sizeX, bounds.sizeY, bounds.sizeZ, "landscape")
    const dummyView = {
      dataUrl: "data:image/png;base64,AAAA",
      imgX: 0,
      imgY: 0,
      imgW: 10,
      imgH: 10,
    }

    const svg = buildTechnicalDrawingSvg({
      layout,
      bounds,
      views: { front: dummyView, side: dummyView, top: dummyView, iso: dummyView },
      isoScaleLabel: "1:1",
      title: "Measured Part",
      unit: "mm",
      partCount: 1,
      dateStr: "2026-12-29",
      labels: {
        front: "PRZÓD",
        side: "BOK",
        top: "GÓRA",
        view3d: "WIDOK 3D",
        scale: "SKALA",
        units: "JEDN.",
        dimensions: "GABARYTY",
        parts: "CZĘŚCI",
        author: "AUTOR",
        date: "DATA",
        sheet: "ARKUSZ",
        createdIn: "STWORZONE W",
        untitled: "Model bez nazwy",
      },
      manualMeasurements: [
        { pointA: [-20, 0, 0], pointB: [25, 0, 0], axis: "x", label: "Otwór" },
        { pointA: [0, -15, 0], pointB: [0, 10, 0], axis: "y" },
        { pointA: [10, 0, 5], pointB: [10, 0, 25], axis: "z" },
        { pointA: [-30, -20, 40], pointB: [0, 20, 40], axis: null }, // diagonal = 50
      ],
    })

    expect(svg).toContain("45 (Otwór)")
    expect(svg).toContain(">25</text>")
    expect(svg).toContain(">20</text>")
    expect(svg).toContain(">50</text>")
    expect(svg).toContain('paint-order="stroke" stroke="#ffffff"')
    expect(svg).toContain('r="0.5"')
  })
})
