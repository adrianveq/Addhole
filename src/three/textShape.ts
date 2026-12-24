import * as THREE from "three"
import type * as OpentypeNS from "opentype.js"
import { ensureManifoldReady, getManifoldApi } from "./manifoldRuntime"
import {
  ALL_TEXT_FONTS,
  DEFAULT_TEXT_SHAPE_DATA,
  resolveTextFontMeta,
  TextFontId,
  TextFontMeta,
  TextShapeData,
} from "../types/editor"

const TEXT_CURVE_SEGMENTS = 10

type OpentypeModule = typeof OpentypeNS
let opentypeMod: OpentypeModule | null = null
let opentypePromise: Promise<OpentypeModule> | null = null

function loadOpentype(): Promise<OpentypeModule> {
  if (opentypeMod) return Promise.resolve(opentypeMod)
  if (!opentypePromise) {
    opentypePromise = import("opentype.js")
      .then((mod) => {
        opentypeMod = mod
        return mod
      })
      .catch((err) => {
        opentypePromise = null
        throw err
      })
  }
  return opentypePromise
}

let notifiedTextManifold = false

function ensureTextManifold(): Promise<void> {
  return ensureManifoldReady().then((m) => {
    if (m && !notifiedTextManifold) {
      notifiedTextManifold = true
      for (const fontId of fontCache.keys()) {
        for (const listener of fontListeners) listener(fontId)
      }
    }
  })
}

const fontCache = new Map<TextFontId, OpentypeNS.Font>()
const fontPromises = new Map<TextFontId, Promise<OpentypeNS.Font | null>>()
const customFontMetas = new Map<TextFontId, TextFontMeta>()
const fontListeners = new Set<(fontId: TextFontId) => void>()
let fontFacesInjected = false

export function getCustomTextFonts(): TextFontMeta[] {
  return Array.from(customFontMetas.values())
}

export function resolveTextFontMetaWithCustom(fontId: TextFontId): TextFontMeta {
  return customFontMetas.get(fontId) ?? resolveTextFontMeta(fontId)
}

export async function registerCustomTextFont(
  buffer: ArrayBuffer,
  fileName: string
): Promise<TextFontMeta | null> {
  void ensureTextManifold()
  try {
    const opentype = await loadOpentype()
    const font = opentype.parse(buffer.slice(0))
    const rawName =
      font.names?.fontFamily?.en ||
      font.names?.fullName?.en ||
      fileName.replace(/\.[^.]+$/, "")
    const familyLabel = rawName.trim() || "Custom Font"
    const slug =
      familyLabel
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "") || "font"
    let id: TextFontId = `custom:${slug}`
    let idx = 2
    while (customFontMetas.has(id)) {
      id = `custom:${slug}_${idx}`
      idx += 1
    }
    const fontFamily = `AddHole_${id.replace(/[^a-zA-Z0-9_]/g, "_")}`
    const meta: TextFontMeta = {
      id,
      label: familyLabel,
      familyLabel,
      variantCount: 1,
      file: "",
      fontFamily,
    }
    fontCache.set(id, font)
    customFontMetas.set(id, meta)
    if (typeof FontFace !== "undefined" && typeof document !== "undefined") {
      try {
        const face = new FontFace(fontFamily, buffer.slice(0))
        await face.load()
        document.fonts.add(face)
      } catch {
        // Fallback: 3D extrusion still works via opentype.js even if browser FontFace preview fails
      }
    }
    for (const listener of fontListeners) listener(id)
    return meta
  } catch (err) {
    console.error("Failed to parse custom font:", err)
    return null
  }
}

export function onTextFontLoaded(listener: (fontId: TextFontId) => void): () => void {
  fontListeners.add(listener)
  return () => fontListeners.delete(listener)
}

export function injectFontFaces(): void {
  if (fontFacesInjected || typeof document === "undefined") return
  fontFacesInjected = true
  const css = ALL_TEXT_FONTS.map(
    (f) =>
      `@font-face { font-family: "${f.fontFamily}"; src: url("${f.file}") format("truetype"); font-display: swap; }`
  ).join("\n")
  const style = document.createElement("style")
  style.textContent = css
  document.head.appendChild(style)
}

export function loadTextFont(fontId: TextFontId): Promise<OpentypeNS.Font | null> {
  void ensureTextManifold()
  const cached = fontCache.get(fontId)
  if (cached) return Promise.resolve(cached)
  if (typeof fontId === "string" && fontId.startsWith("custom:")) {
    return Promise.resolve(null)
  }
  const existing = fontPromises.get(fontId)
  if (existing) return existing

  const meta = resolveTextFontMeta(fontId)
  const promise = Promise.all([
    loadOpentype(),
    fetch(meta.file).then((response) => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} loading ${meta.file}`)
      }
      return response.arrayBuffer()
    }),
  ])
    .then(([opentype, buffer]) => {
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

function getFontPathSafe(
  font: OpentypeNS.Font,
  content: string,
  sizeMm: number,
  letterSpacing = 0
): OpentypeNS.Path {
  try {
    return font.getPath(
      content,
      0,
      0,
      sizeMm,
      letterSpacing ? { letterSpacing } : undefined
    )
  } catch {
    if (!opentypeMod) throw new Error("opentype.js not loaded")
    // opentype.js 2.0 throws on GSUB lookupType 6 substFormat 2 in some fonts; fall back to direct glyph + kerning lookup
    const fullPath = new opentypeMod.Path()
    const scale = sizeMm / font.unitsPerEm
    let x = 0
    let prevGlyph: OpentypeNS.Glyph | null = null
    for (const ch of Array.from(content)) {
      const glyph = font.charToGlyph(ch)
      if (prevGlyph) {
        x += font.getKerningValue(prevGlyph, glyph) * scale
        if (letterSpacing) {
          x += letterSpacing * sizeMm
        }
      }
      fullPath.extend(glyph.getPath(x, 0, sizeMm, undefined, font))
      x += (glyph.advanceWidth || 0) * scale
      prevGlyph = glyph
    }
    return fullPath
  }
}

function opentypePathToShapes(path: OpentypeNS.Path): THREE.Shape[] {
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
  const CrossSection = getManifoldApi()?.CrossSection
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
    // Manifold CrossSection.toPolygons() emits CCW outer contours and CW holes.
    return cleanPath.toShapes(true)
  } catch (err) {
    console.warn("Manifold CrossSection text cleanup failed, using raw shapes:", err)
    return null
  } finally {
    cs?.delete()
  }
}

function subdivideTrianglesAlongX(
  g: THREE.BufferGeometry,
  maxSegX: number
): THREE.BufferGeometry {
  const nonIndexed = g.index ? g.toNonIndexed() : g
  const pos = nonIndexed.getAttribute("position") as THREE.BufferAttribute
  if (!pos || pos.count < 3) return nonIndexed

  const out: number[] = []
  const MAX_DEPTH = 6

  const pushTri = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    depth: number
  ) => {
    const dxAB = Math.abs(ax - bx)
    const dxBC = Math.abs(bx - cx)
    const dxCA = Math.abs(cx - ax)
    const maxDx = Math.max(dxAB, dxBC, dxCA)
    if (depth >= MAX_DEPTH || maxDx <= maxSegX) {
      out.push(ax, ay, az, bx, by, bz, cx, cy, cz)
      return
    }
    if (dxAB >= dxBC && dxAB >= dxCA) {
      const mx = (ax + bx) * 0.5
      const my = (ay + by) * 0.5
      const mz = (az + bz) * 0.5
      pushTri(ax, ay, az, mx, my, mz, cx, cy, cz, depth + 1)
      pushTri(mx, my, mz, bx, by, bz, cx, cy, cz, depth + 1)
    } else if (dxBC >= dxAB && dxBC >= dxCA) {
      const mx = (bx + cx) * 0.5
      const my = (by + cy) * 0.5
      const mz = (bz + cz) * 0.5
      pushTri(ax, ay, az, bx, by, bz, mx, my, mz, depth + 1)
      pushTri(ax, ay, az, mx, my, mz, cx, cy, cz, depth + 1)
    } else {
      const mx = (cx + ax) * 0.5
      const my = (cy + ay) * 0.5
      const mz = (cz + az) * 0.5
      pushTri(ax, ay, az, bx, by, bz, mx, my, mz, depth + 1)
      pushTri(mx, my, mz, bx, by, bz, cx, cy, cz, depth + 1)
    }
  }

  for (let i = 0; i + 2 < pos.count; i += 3) {
    pushTri(
      pos.getX(i), pos.getY(i), pos.getZ(i),
      pos.getX(i + 1), pos.getY(i + 1), pos.getZ(i + 1),
      pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2),
      0
    )
  }

  const next = new THREE.BufferGeometry()
  next.setAttribute("position", new THREE.Float32BufferAttribute(out, 3))
  if (nonIndexed !== g) nonIndexed.dispose()
  return next
}

function applyTextArcAndOffset(
  g: THREE.BufferGeometry,
  bendRadiusMm: number,
  surfaceOffsetMm: number,
  sizeMm: number
): THREE.BufferGeometry {
  const hasBend = Number.isFinite(bendRadiusMm) && Math.abs(bendRadiusMm) >= 1
  const hasOffset = Number.isFinite(surfaceOffsetMm) && Math.abs(surfaceOffsetMm) > 1e-5
  if (!hasBend && !hasOffset) return g

  let result = g
  if (hasBend) {
    const maxSegX = Math.max(0.75, Math.min(2.5, sizeMm * 0.06))
    const subdivided = subdivideTrianglesAlongX(result, maxSegX)
    if (subdivided !== result) {
      result.dispose()
      result = subdivided
    }
  }

  const pos = result.getAttribute("position") as THREE.BufferAttribute
  if (!pos) return result

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i) + (hasOffset ? surfaceOffsetMm : 0)
    if (hasBend) {
      const r = bendRadiusMm
      const theta = x / r
      const effR = r + z
      pos.setXYZ(
        i,
        effR * Math.sin(theta),
        y,
        effR * Math.cos(theta) - r
      )
    } else {
      pos.setZ(i, z)
    }
  }
  pos.needsUpdate = true
  result.computeVertexNormals()
  result.computeBoundingBox()
  result.computeBoundingSphere()
  return result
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

  const letterSpacing = Number.isFinite(data.letterSpacing)
    ? (data.letterSpacing as number)
    : 0
  const path = getFontPathSafe(font, content, sizeMm, letterSpacing)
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
  const centered = normalizeBottomCenter(geometry)
  return applyTextArcAndOffset(
    centered,
    data.bendRadiusMm ?? 0,
    data.surfaceOffsetMm ?? 0,
    sizeMm
  )
}

export function createTextPrimitivePreviewGeometry(): THREE.BufferGeometry {
  return createTextShapeGeometry({
    ...DEFAULT_TEXT_SHAPE_DATA,
    content: "T",
    sizeMm: 18,
    heightMm: 6,
  })
}
