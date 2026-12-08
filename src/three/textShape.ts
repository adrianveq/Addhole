import * as THREE from "three"
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js"
import { FontLoader } from "three/examples/jsm/loaders/FontLoader.js"
import { Font } from "three/examples/jsm/loaders/FontLoader.js"
import helvetikerRegular from "three/examples/fonts/helvetiker_regular.typeface.json"
import helvetikerBold from "three/examples/fonts/helvetiker_bold.typeface.json"
import gentilisRegular from "three/examples/fonts/gentilis_regular.typeface.json"
import gentilisBold from "three/examples/fonts/gentilis_bold.typeface.json"
import {
  DEFAULT_TEXT_SHAPE_DATA,
  TextFontId,
  TextShapeData,
} from "../types/editor"

const fontLoader = new FontLoader()
const fontById: Record<TextFontId, Font> = {
  helvetiker_regular: fontLoader.parse(helvetikerRegular),
  helvetiker_bold: fontLoader.parse(helvetikerBold),
  gentilis_regular: fontLoader.parse(gentilisRegular),
  gentilis_bold: fontLoader.parse(gentilisBold),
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

/** Extrude total Z = depth + 2×bevelThickness; keep that equal to targetHeightMm. */
function fitExtrusionHeight(
  geometry: THREE.BufferGeometry,
  targetHeightMm: number
): void {
  geometry.computeBoundingBox()
  const bb = geometry.boundingBox
  if (!bb || bb.isEmpty()) return
  const current = bb.max.z - bb.min.z
  if (current < 1e-6) return
  geometry.translate(0, 0, -bb.min.z)
  geometry.computeBoundingBox()
  const afterBottom = geometry.boundingBox
  if (!afterBottom || afterBottom.isEmpty()) return
  const h = afterBottom.max.z - afterBottom.min.z
  if (h < 1e-6) return
  const scaleZ = targetHeightMm / h
  if (Math.abs(scaleZ - 1) > 1e-5) {
    geometry.scale(1, 1, scaleZ)
  }
}

export function getTextFont(fontId: TextFontId): Font {
  return fontById[fontId]
}

export function createTextShapeGeometry(
  data: TextShapeData = DEFAULT_TEXT_SHAPE_DATA
): THREE.BufferGeometry {
  const content = data.content?.trim() ? data.content : " "
  const font = getTextFont(data.fontId)
  const sizeMm = Math.max(0.5, data.sizeMm)
  const heightMm = Math.max(0.1, data.heightMm)
  const chamferRequested = Math.max(0, data.chamferMm)
  let bevelEnabled = chamferRequested > 0.01

  let chamfer = bevelEnabled
    ? Math.min(chamferRequested, heightMm * 0.48, sizeMm * 0.12)
    : 0
  if (bevelEnabled) {
    // Keep depth + 2×bevelThickness === heightMm (Three.js extrude extends ±bevel on Z).
    const maxChamferForHeight = Math.max(0, (heightMm - 0.05) / 2)
    chamfer = Math.min(chamfer, maxChamferForHeight)
    bevelEnabled = chamfer > 0.01
  }

  const extrudeDepth = bevelEnabled ? heightMm - 2 * chamfer : heightMm

  const geometry = new TextGeometry(content, {
    font,
    size: sizeMm,
    height: extrudeDepth,
    curveSegments: 8,
    bevelEnabled,
    bevelThickness: chamfer,
    bevelSize: chamfer,
    bevelOffset: -chamfer,
    bevelSegments: 2,
  })
  fitExtrusionHeight(geometry, heightMm)
  return normalizeBottomCenter(geometry)
}

/** 3D “T” mesh for the Add Shape grid preview. */
export function createTextPrimitivePreviewGeometry(): THREE.BufferGeometry {
  return createTextShapeGeometry({
    ...DEFAULT_TEXT_SHAPE_DATA,
    content: "T",
    sizeMm: 18,
    heightMm: 6,
    chamferMm: 0.8,
  })
}