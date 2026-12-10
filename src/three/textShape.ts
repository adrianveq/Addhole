import * as THREE from "three"
import * as opentype from "opentype.js"
import Module from "manifold-3d"
import manifoldWasmUrl from "manifold-3d/manifold.wasm?url"
import {
  DEFAULT_TEXT_SHAPE_DATA,
  TEXT_FONT_OPTIONS,
  TextFontId,
  TextShapeData,
} from "../types/editor"

const TEXT_CURVE_SEGMENTS = 10

type ManifoldModule = Awaited<ReturnType<typeof Module>>
let manifoldInstance: ManifoldModule | null = null
let manifoldPromise: Promise<ManifoldModule | null> | null = null

function ensureTextManifold(): Promise<ManifoldModule | null> {
  if (manifoldInstance) return Promise.resolve(manifoldInstance)
  if (manifoldPromise) return manifoldPromise
  manifoldPromise = Module({ locateFile: () => manifoldWasmUrl })
    .then((m) => {
      m.setup()
      manifoldInstance = m
      for (const fontId of fontCache.keys()) {
        for (const listener of fontListeners) listener(fontId)
      }
      return m
    })
    .catch((err) => {
      manifoldPromise = null
      console.warn("Failed to initialize manifold-3d for text:", err)
      return null
    })
  return manifoldPromise
}

const fontCache = new Map<TextFontId, opentype.Font>()
const fontPromises = new Map<TextFontId, Promise<opentype.Font | null>>()
const fontListeners = new Set<(fontId: TextFontId) => void>()
let fontFacesInjected = false

export function onTextFontLoaded(listener: (fontId: TextFontId) => void): () => void {
  fontListeners.add(listener)
  return () => fontListeners.delete(listener)
}

export function injectFontFaces(): void {
  if (fontFacesInjected || typeof document === "undefined") return
  fontFacesInjected = true
  const css = TEXT_FONT_OPTIONS.map(
    (f) =>
      `@font-face { font-family: "${f.fontFamily}"; src: url("${f.file}") format("truetype"); font-display: swap; }`
  ).join("\n")
  const style = document.createElement("style")
  style.textContent = css
  document.head.appendChild(style)
}

export function loadTextFont(fontId: TextFontId): Promise<opentype.Font | null> {
  void ensureTextManifold()
  const cached = fontCache.get(fontId)
  if (cached) return Promise.resolve(cached)
  const existing = fontPromises.get(fontId)
  if (existing) return existing

  const meta = TEXT_FONT_OPTIONS.find((f) => f.id === fontId) ?? TEXT_FONT_OPTIONS[0]
  const promise = fetch(meta.file)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} loading ${meta.file}`)
      }
      return response.arrayBuffer()
    })
    .then((buffer) => {
      const font = opentype.parse(buffer)
      fontCache.set(fontId, font)
      for (const listener of fontListeners) listener(fontId)
      return font
    })
    .catch((err) => {
      fontPromises.delete(fontId)
      console.error(`Failed to load font ${meta.file}:`, err)
      return null
    })
  fontPromises.set(fontId, promise)
  return promise
}

function getFontPathSafe(font: opentype.Font, content: string, sizeMm: number): opentype.Path {
  try {
    return font.getPath(content, 0, 0, sizeMm)
  } catch {
    // opentype.js 2.0 throws on GSUB lookupType 6 substFormat 2 in some fonts; fall back to direct glyph + kerning lookup
    const fullPath = new opentype.Path()
    const scale = sizeMm / font.unitsPerEm
    let x = 0
    let prevGlyph: opentype.Glyph | null = null
    for (const ch of Array.from(content)) {
      const glyph = font.charToGlyph(ch)
      if (prevGlyph) {
        x += font.getKerningValue(prevGlyph, glyph) * scale
      }
      fullPath.extend(glyph.getPath(x, 0, sizeMm, undefined, font))
      x += (glyph.advanceWidth || 0) * scale
      prevGlyph = glyph
    }
    return fullPath
  }
}

function opentypePathToShapes(path: opentype.Path): THREE.Shape[] {
  const shapePath = new THREE.ShapePath()
  for (const cmd of path.commands) {
    if (cmd.type === "M") {
      shapePath.moveTo(cmd.x, -cmd.y)
    } else if (cmd.type === "L") {
      shapePath.lineTo(cmd.x, -cmd.y)
    } else if (cmd.type === "Q") {
      shapePath.quadraticCurveTo(cmd.x1, -cmd.y1, cmd.x, -cmd.y)
    } else if (cmd.type === "C") {
      shapePath.bezierCurveTo(cmd.x1, -cmd.y1, cmd.x2, -cmd.y2, cmd.x, -cmd.y)
    } else if (cmd.type === "Z") {
      shapePath.currentPath?.closePath()
    }
  }
  return cleanShapesWithManifold(shapePath) ?? shapePath.toShapes(false)
}

function cleanShapesWithManifold(shapePath: THREE.ShapePath): THREE.Shape[] | null {
  const CrossSection = manifoldInstance?.CrossSection
  if (!CrossSection || !shapePath.subPaths.length) return null

  const contours: [number, number][][] = []
  for (const subPath of shapePath.subPaths) {
    const pts = subPath.getPoints(TEXT_CURVE_SEGMENTS)
    if (pts.length < 3) continue
    const ring: [number, number][] = pts.map((p) => [p.x, p.y])
    const first = ring[0]
    const last = ring[ring.length - 1]
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 1e-6) {
      ring.pop()
    }
    if (ring.length >= 3) {
      contours.push(ring)
    }
  }
  if (!contours.length) return null

  let cs: InstanceType<typeof CrossSection> | null = null
  try {
    cs = new CrossSection(contours, "NonZero")
    const polygons = cs.toPolygons()
    if (!polygons.length) return []

    const cleanPath = new THREE.ShapePath()
    for (const poly of polygons) {
      if (poly.length < 3) continue
      cleanPath.moveTo(poly[0][0], poly[0][1])
      for (let i = 1; i < poly.length; i++) {
        cleanPath.lineTo(poly[i][0], poly[i][1])
      }
      cleanPath.currentPath?.closePath()
    }
    return cleanPath.toShapes(false)
  } catch (err) {
    console.warn("Manifold CrossSection text cleanup failed, using raw shapes:", err)
    return null
  } finally {
    cs?.delete()
  }
}

function normalizeBottomCenter(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.computeBoundingBox()
  const bb = g.boundingBox
  if (!bb || bb.isEmpty()) return g
  g.translate(
    -(bb.min.x + bb.max.x) / 2,
    -(bb.min.y + bb.max.y) / 2,
    -bb.min.z
  )
  g.computeVertexNormals()
  return g
}

export function createTextShapeGeometry(
  data: TextShapeData = DEFAULT_TEXT_SHAPE_DATA
): THREE.BufferGeometry {
  const content = data.content?.trim() ? data.content : " "
  const sizeMm = Math.max(0.5, data.sizeMm)
  const heightMm = Math.max(0.1, data.heightMm)
  const font = fontCache.get(data.fontId)

  if (!font) {
    void loadTextFont(data.fontId)
    const fallback = new THREE.BoxGeometry(sizeMm * 0.6, sizeMm * 0.6, heightMm)
    return normalizeBottomCenter(fallback)
  }

  const path = getFontPathSafe(font, content, sizeMm)
  const shapes = opentypePathToShapes(path)
  if (!shapes.length) {
    const empty = new THREE.BoxGeometry(0.1, 0.1, heightMm)
    return normalizeBottomCenter(empty)
  }

  const maxChamferMm = Math.min(sizeMm * 0.04, heightMm * 0.45)
  const chamferMm = Math.min(Math.max(0, data.chamferMm ?? 0), maxChamferMm)
  const useChamfer = chamferMm > 0.001

  const geometry = new THREE.ExtrudeGeometry(shapes, {
    depth: useChamfer ? Math.max(0.02, heightMm - chamferMm * 2) : heightMm,
    bevelEnabled: useChamfer,
    bevelThickness: useChamfer ? chamferMm : 0,
    bevelSize: useChamfer ? chamferMm : 0,
    bevelSegments: 1,
    curveSegments: TEXT_CURVE_SEGMENTS,
  })
  return normalizeBottomCenter(geometry)
}

export function createTextPrimitivePreviewGeometry(): THREE.BufferGeometry {
  return createTextShapeGeometry({
    ...DEFAULT_TEXT_SHAPE_DATA,
    content: "T",
    sizeMm: 18,
    heightMm: 6,
  })
}
