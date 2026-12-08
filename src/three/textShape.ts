import * as THREE from "three"
import { TextGeometry } from "three/examples/jsm/geometries/TextGeometry.js"
import { FontLoader } from "three/examples/jsm/loaders/FontLoader.js"
import { Font } from "three/examples/jsm/loaders/FontLoader.js"
import helvetikerRegular from "three/examples/fonts/helvetiker_regular.typeface.json"
import helvetikerBold from "three/examples/fonts/helvetiker_bold.typeface.json"
import gentilisRegular from "three/examples/fonts/gentilis_regular.typeface.json"
import gentilisBold from "three/examples/fonts/gentilis_bold.typeface.json"
import optimerRegular from "three/examples/fonts/optimer_regular.typeface.json"
import optimerBold from "three/examples/fonts/optimer_bold.typeface.json"
import droidSansRegular from "three/examples/fonts/droid/droid_sans_regular.typeface.json"
import droidSansBold from "three/examples/fonts/droid/droid_sans_bold.typeface.json"
import droidSerifRegular from "three/examples/fonts/droid/droid_serif_regular.typeface.json"
import droidSerifBold from "three/examples/fonts/droid/droid_serif_bold.typeface.json"
import droidSansMonoRegular from "three/examples/fonts/droid/droid_sans_mono_regular.typeface.json"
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
  optimer_regular: fontLoader.parse(optimerRegular),
  optimer_bold: fontLoader.parse(optimerBold),
  droid_sans_regular: fontLoader.parse(droidSansRegular),
  droid_sans_bold: fontLoader.parse(droidSansBold),
  droid_serif_regular: fontLoader.parse(droidSerifRegular),
  droid_serif_bold: fontLoader.parse(droidSerifBold),
  droid_sans_mono_regular: fontLoader.parse(droidSansMonoRegular),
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

  const geometry = new TextGeometry(content, {
    font,
    size: sizeMm,
    height: heightMm,
    curveSegments: 12,
    bevelEnabled: false,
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