import * as THREE from "three"
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js"
import { OCCT_CDN } from "../constants/editorConfig"
import { compactIndexedGeometry } from "../three/meshTopology"
import { SvgAnalysis, SvgLayerInfo } from "../types/editor"

export {
  decodeTrianglePaintExtruder,
  export3mf,
  parse3mfToGeometry,
  parse3mfToParts,
  unzip3mfSafe,
} from "./threemfFormat"
export type {
  Export3mfMeshItem,
  ImportedMeshPart,
  ImportProgressOptions,
} from "./threemfFormat"

function pointInPoly(pt: THREE.Vector2, poly: THREE.Vector2[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x
    const yi = poly[i].y
    const xj = poly[j].x
    const yj = poly[j].y
    if (
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi
    ) {
      inside = !inside
    }
  }
  return inside
}

export function analyzeSvg(svgText: string, fileName: string): SvgAnalysis {
  const data = new SVGLoader().parse(svgText)
  const svgEl = new DOMParser()
    .parseFromString(svgText, "image/svg+xml")
    .querySelector("svg")

  let vbX = 0
  let vbY = 0
  let vbW = 100
  let vbH = 100

  if (svgEl) {
    const vb = (svgEl.getAttribute("viewBox") || "")
      .trim()
      .split(/[\s,]+/)
      .map(Number)
    if (vb.length === 4 && vb[2] > 0 && vb[3] > 0) {
      ;[vbX, vbY, vbW, vbH] = vb
    } else {
      vbW = parseFloat(svgEl.getAttribute("width") || "100") || 100
      vbH = parseFloat(svgEl.getAttribute("height") || "100") || 100
    }
  }

  const groupsMap = new Map<string, SvgLayerInfo>()
  let bgCounter = 0

  data.paths.forEach((path) => {
    const fill = path.userData?.style?.fill
    const fillOpacity = path.userData?.style?.fillOpacity
    if (fill === "none" || fillOpacity === 0 || fillOpacity === "0") return

    const contours: THREE.Vector2[][] = []
    for (const sub of path.subPaths) {
      const clean: THREE.Vector2[] = []
      for (const p of sub.getPoints(16)) {
        const v = new THREE.Vector2(p.x, -p.y)
        if (!clean.length || clean[clean.length - 1].distanceToSquared(v) > 1e-6) {
          clean.push(v)
        }
      }
      if (
        clean.length > 2 &&
        clean[0].distanceToSquared(clean[clean.length - 1]) < 1e-6
      ) {
        clean.pop()
      }
      if (clean.length >= 3) contours.push(clean)
    }
    if (!contours.length) return

    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity

    for (const c of contours) {
      for (const p of c) {
        minX = Math.min(minX, p.x)
        maxX = Math.max(maxX, p.x)
        minY = Math.min(minY, p.y)
        maxY = Math.max(maxY, p.y)
      }
    }

    const area = (maxX - minX) * (maxY - minY)
    const isBg =
      contours.length === 1 &&
      contours[0].length <= 5 &&
      vbW * vbH > 0 &&
      area / (vbW * vbH) >= 0.85

    const colorStr = path.color
      ? `#${path.color.getHexString().toUpperCase()}`
      : "#1E293B"
    const key = isBg ? `bg_${++bgCounter}` : `col_${colorStr}`

    if (!groupsMap.has(key)) {
      groupsMap.set(key, {
        id: key,
        name: isBg ? `Background (${colorStr})` : `Color ${colorStr}`,
        color: colorStr,
        isBg,
        included: !isBg,
        contourGroups: [],
        bounds: {
          minX: Infinity,
          maxX: -Infinity,
          minY: Infinity,
          maxY: -Infinity,
        },
      })
    }

    const g = groupsMap.get(key)!
    g.contourGroups.push(contours)
    g.bounds.minX = Math.min(g.bounds.minX, minX)
    g.bounds.maxX = Math.max(g.bounds.maxX, maxX)
    g.bounds.minY = Math.min(g.bounds.minY, minY)
    g.bounds.maxY = Math.max(g.bounds.maxY, maxY)
  })

  const layers = Array.from(groupsMap.values())
  if (!layers.length) throw new Error("No filled vector shapes found in SVG")
  if (!layers.some((l) => l.included)) layers[0].included = true

  const getBounds = (active: SvgLayerInfo[]) => {
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const l of active) {
      minX = Math.min(minX, l.bounds.minX)
      maxX = Math.max(maxX, l.bounds.maxX)
      minY = Math.min(minY, l.bounds.minY)
      maxY = Math.max(maxY, l.bounds.maxY)
    }
    return {
      minX: isFinite(minX) ? minX : 0,
      maxX: isFinite(maxX) ? maxX : 100,
      minY: isFinite(minY) ? minY : 0,
      maxY: isFinite(maxY) ? maxY : 100,
    }
  }

  const b = getBounds(layers.filter((l) => l.included))
  return {
    fileName,
    vb: `${vbX} ${vbY} ${vbW} ${vbH}`,
    layers,
    getBounds,
    spanX: Math.max(1e-3, b.maxX - b.minX),
    spanY: Math.max(1e-3, b.maxY - b.minY),
  }
}

export function buildGeometryFromContourGroups(
  contourGroups: THREE.Vector2[][][],
  minX: number,
  minY: number,
  scaleX: number,
  scaleY: number,
  depthMm: number
): THREE.BufferGeometry {
  const shapes: THREE.Shape[] = []
  for (const contours of contourGroups) {
    const items = contours
      .map((pts, i) => {
        const scaled = pts.map(
          (p) =>
            new THREE.Vector2((p.x - minX) * scaleX, (p.y - minY) * scaleY)
        )
        return {
          i,
          pts: scaled,
          area: Math.abs(THREE.ShapeUtils.area(scaled)),
          depth: 0,
          parent: -1,
        }
      })
      .sort((a, b) => b.area - a.area)

    for (let i = 0; i < items.length; i++) {
      let depth = 0
      let parent = -1
      for (let j = 0; j < i; j++) {
        if (pointInPoly(items[i].pts[0], items[j].pts)) {
          depth++
          parent = j
        }
      }
      items[i].depth = depth
      items[i].parent = parent
    }

    for (let i = 0; i < items.length; i++) {
      if (items[i].depth % 2 === 1) continue
      const shape = new THREE.Shape(items[i].pts)
      for (let j = i + 1; j < items.length; j++) {
        if (items[j].depth === items[i].depth + 1 && items[j].parent === i) {
          shape.holes.push(new THREE.Path(items[j].pts))
        }
      }
      shapes.push(shape)
    }
  }

  const geom = new THREE.ExtrudeGeometry(shapes, {
    depth: Math.max(0.4, depthMm),
    bevelEnabled: false,
    curveSegments: 12,
  })
  geom.clearGroups()
  geom.computeVertexNormals()
  return geom
}

interface OcctMesh {
  attributes: { position: { array: ArrayLike<number> } }
  index?: { array: ArrayLike<number> }
}

interface OcctModule {
  ReadStepFile(
    data: Uint8Array,
    options: {
      linearUnit: string
      linearDeflectionType: string
      linearDeflection: number
      angularDeflection: number
    }
  ): { success: boolean; meshes?: OcctMesh[] }
}

type OcctImportFn = (opts: {
  locateFile: (file: string) => string
}) => Promise<OcctModule>

type OcctWindow = Window & { occtimportjs?: OcctImportFn }

let occtPromise: Promise<OcctModule> | null = null

export async function parseStepToGeometry(
  buffer: ArrayBuffer
): Promise<THREE.BufferGeometry> {
  if (!occtPromise) {
    occtPromise = new Promise<OcctModule>((resolve, reject) => {
      const fail = (err: unknown) => {
        occtPromise = null
        reject(err instanceof Error ? err : new Error("Failed to load STEP decoder"))
      }
      const boot = (fn: OcctImportFn | undefined) => {
        if (typeof fn !== "function") {
          fail(new Error("STEP decoder script did not expose occtimportjs"))
          return
        }
        fn({ locateFile: (f: string) => `${OCCT_CDN}/${f}` })
          .then(resolve)
          .catch(fail)
      }

      const existing = (window as OcctWindow).occtimportjs
      if (typeof existing === "function") {
        boot(existing)
        return
      }
      const s = document.createElement("script")
      s.src = `${OCCT_CDN}/occt-import-js.js`
      s.crossOrigin = "anonymous"
      s.async = true
      s.onload = () => boot((window as OcctWindow).occtimportjs)
      s.onerror = () => fail(new Error("Failed to load STEP decoder"))
      document.head.appendChild(s)
    })
  }

  const occt = await occtPromise
  const res = occt.ReadStepFile(new Uint8Array(buffer), {
    linearUnit: "millimeter",
    linearDeflectionType: "bounding_box_ratio",
    linearDeflection: 0.002,
    angularDeflection: 0.35,
  })
  if (!res?.success || !res.meshes?.length) {
    throw new Error("Failed to parse STEP file")
  }

  let totalFloats = 0
  for (const m of res.meshes) {
    const p = m.attributes?.position?.array
    const idx = m.index?.array
    if (!p || !idx) continue
    totalFloats += Math.floor(idx.length / 3) * 9
  }

  const coords = new Float32Array(totalFloats)
  let write = 0
  for (const m of res.meshes) {
    const p = m.attributes?.position?.array
    const idx = m.index?.array
    if (!p || !idx) continue
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const a = idx[i] * 3
      const b = idx[i + 1] * 3
      const c = idx[i + 2] * 3
      coords[write++] = p[a]
      coords[write++] = p[a + 1]
      coords[write++] = p[a + 2]
      coords[write++] = p[b]
      coords[write++] = p[b + 1]
      coords[write++] = p[b + 2]
      coords[write++] = p[c]
      coords[write++] = p[c + 1]
      coords[write++] = p[c + 2]
    }
  }

  const geom = new THREE.BufferGeometry()
  geom.setAttribute("position", new THREE.BufferAttribute(coords, 3))
  geom.computeVertexNormals()
  return compactIndexedGeometry(geom, true)
}
