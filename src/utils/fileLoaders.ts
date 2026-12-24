import * as THREE from "three"
import { ThreeMFLoader } from "three/examples/jsm/loaders/3MFLoader.js"
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js"
import { strToU8, unzipSync, zipSync } from "fflate"
import { OCCT_CDN } from "../constants/editorConfig"
import { compactIndexedGeometry } from "../three/meshTopology"
import { SvgAnalysis, SvgLayerInfo } from "../types/editor"

function getMaterialColor(material: THREE.Material | undefined): THREE.Color {
  if (material && "color" in material && material.color instanceof THREE.Color) {
    return material.color
  }
  return new THREE.Color("#FFFFFF")
}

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
  geom.computeVertexNormals()
  return geom
}

const MAX_3MF_ARCHIVE_BYTES = 128 * 1024 * 1024
const MAX_3MF_UNCOMPRESSED_BYTES = 512 * 1024 * 1024
const MAX_3MF_ENTRIES = 2000

function assert3mfBufferSize(buffer: ArrayBuffer): void {
  if (buffer.byteLength > MAX_3MF_ARCHIVE_BYTES) {
    throw new Error("3MF file is too large (max 128 MB).")
  }
}

export function unzip3mfSafe(buffer: ArrayBuffer): Record<string, Uint8Array> {
  assert3mfBufferSize(buffer)
  let entryCount = 0
  let totalUncompressedBytes = 0
  return unzipSync(new Uint8Array(buffer), {
    filter(file) {
      entryCount += 1
      if (entryCount > MAX_3MF_ENTRIES) {
        throw new Error("3MF archive contains too many files.")
      }
      totalUncompressedBytes += file.originalSize
      if (totalUncompressedBytes > MAX_3MF_UNCOMPRESSED_BYTES) {
        throw new Error("3MF archive is too large when uncompressed (max 512 MB).")
      }
      return true
    },
  })
}

export interface ImportProgressOptions {
  onProgress?: (pct: number, message?: string) => void
  signal?: AbortSignal
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Import cancelled", "AbortError")
  }
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function get3mfUnitScale(zip: Record<string, Uint8Array>): number {
  const relationshipXml = zip["_rels/.rels"]
  const relationshipDoc = relationshipXml
    ? new DOMParser().parseFromString(
        new TextDecoder().decode(relationshipXml),
        "application/xml"
      )
    : null
  const modelTarget = relationshipDoc
    ?.querySelector(
      'Relationship[Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"]'
    )
    ?.getAttribute("Target")
    ?.replace(/^\/+/, "")
  const modelPath =
    (modelTarget && zip[modelTarget] ? modelTarget : undefined) ||
    Object.keys(zip).find((path) => /^3D\/.*\.model$/i.test(path))
  if (!modelPath) throw new Error("No 3D model found in 3MF")

  const units: Record<string, number> = {
    micron: 0.001,
    millimeter: 1,
    centimeter: 10,
    inch: 25.4,
    foot: 304.8,
    meter: 1000,
  }
  const headText = new TextDecoder().decode(zip[modelPath].subarray(0, 4096))
  const unitMatch = headText.match(/<model\b[^>]*\bunit=["']([^"']+)["']/i)
  if (unitMatch) {
    return units[unitMatch[1].toLowerCase()] ?? 1
  }

  const modelDoc = new DOMParser().parseFromString(
    new TextDecoder().decode(zip[modelPath]),
    "application/xml"
  )
  if (modelDoc.querySelector("parsererror")) {
    throw new Error("Invalid 3MF model XML")
  }
  const model =
    modelDoc.documentElement.localName === "model"
      ? modelDoc.documentElement
      : Array.from(modelDoc.getElementsByTagName("*")).find(
          (element) => element.localName === "model"
        )
  const unit = model?.getAttribute("unit") || "millimeter"
  return units[unit.toLowerCase()] ?? 1
}

function parse3mfMeshData(zip: Record<string, Uint8Array>): THREE.BufferGeometry {
  const modelPaths = Object.keys(zip).filter((path) => /^3D\/.*\.model$/i.test(path))
  const positions: number[] = []
  const colors: number[] = []

  const descendants = (node: Element, name: string) =>
    [
      ...(node.localName === name ? [node] : []),
      ...Array.from(node.getElementsByTagName("*")).filter(
        (element) => element.localName === name
      ),
    ]
  const parseTransform = (value: string | null) => {
    if (!value) return new THREE.Matrix4()
    const t = value.trim().split(/[\s,]+/).map(Number)
    if (t.length !== 12 || t.some((n) => !Number.isFinite(n))) {
      throw new Error("Invalid 3MF component transform")
    }
    return new THREE.Matrix4().set(
      t[0], t[3], t[6], t[9],
      t[1], t[4], t[7], t[10],
      t[2], t[5], t[8], t[11],
      0, 0, 0, 1
    )
  }
  const readColor = (value: string | null) => {
    if (!value) return new THREE.Color("#FFFFFF")
    const color = new THREE.Color()
    color.setStyle(value.slice(0, 7), THREE.SRGBColorSpace)
    return color
  }

  for (const modelPath of modelPaths) {
    const doc = new DOMParser().parseFromString(
      new TextDecoder().decode(zip[modelPath]),
      "application/xml"
    )
    if (doc.querySelector("parsererror")) continue
    const model = descendants(doc.documentElement, "model")[0]
    if (!model) continue

    const units: Record<string, number> = {
      micron: 0.001,
      millimeter: 1,
      centimeter: 10,
      inch: 25.4,
      foot: 304.8,
      meter: 1000,
    }
    const unitScale =
      units[(model.getAttribute("unit") || "millimeter").toLowerCase()] ?? 1
    const resourceNodes = descendants(model, "resources")
    const resources = resourceNodes[0]
    if (!resources) continue

    const propertyColors = new Map<string, THREE.Color[]>()
    for (const tag of ["basematerials", "colorgroup"]) {
      for (const resource of descendants(resources, tag)) {
        const id = resource.getAttribute("id")
        if (!id) continue
        const propertyNodes =
          tag === "basematerials"
            ? descendants(resource, "base")
            : descendants(resource, "color")
        propertyColors.set(
          id,
          propertyNodes.map((property) =>
            readColor(
              property.getAttribute(
                tag === "basematerials" ? "displaycolor" : "color"
              )
            )
          )
        )
      }
    }

    const objects = new Map<string, Element>()
    for (const object of descendants(resources, "object")) {
      const id = object.getAttribute("id")
      if (id) objects.set(id, object)
    }

    const addObject = (
      objectId: string,
      transform: THREE.Matrix4,
      ancestors: Set<string>
    ) => {
      if (ancestors.has(objectId)) return
      const object = objects.get(objectId)
      if (!object) return
      const nextAncestors = new Set(ancestors).add(objectId)
      const mesh = descendants(object, "mesh")[0]

      if (mesh) {
        const verticesNode = descendants(mesh, "vertices")[0]
        const vertexNodes = verticesNode
          ? descendants(verticesNode, "vertex")
          : []
        const vertices = vertexNodes.map(
          (vertex) =>
            new THREE.Vector3(
              Number(vertex.getAttribute("x")),
              Number(vertex.getAttribute("y")),
              Number(vertex.getAttribute("z"))
            )
        )
        const trianglesNode = descendants(mesh, "triangles")[0]
        if (!trianglesNode) return

        for (const triangle of descendants(trianglesNode, "triangle")) {
          const indices = ["v1", "v2", "v3"].map((attribute) =>
            Number(triangle.getAttribute(attribute))
          )
          if (indices.some((index) => !Number.isInteger(index) || !vertices[index])) {
            continue
          }

          const pid = triangle.getAttribute("pid") || object.getAttribute("pid")
          const colorSet = pid ? propertyColors.get(pid) : undefined
          const propertyIndices = ["p1", "p2", "p3"].map((attribute) => {
            const value =
              triangle.getAttribute(attribute) ??
              object.getAttribute("pindex") ??
              "0"
            return Number(value)
          })

          for (let corner = 0; corner < 3; corner++) {
            const vertex = vertices[indices[corner]]
              .clone()
              .applyMatrix4(transform)
              .multiplyScalar(unitScale)
            positions.push(vertex.x, vertex.y, vertex.z)
            const color = colorSet?.[propertyIndices[corner]] ??
              colorSet?.[propertyIndices[0]] ??
              new THREE.Color("#FFFFFF")
            colors.push(color.r, color.g, color.b)
          }
        }
        return
      }

      for (const component of descendants(object, "component")) {
        const childId = component.getAttribute("objectid")
        if (!childId) continue
        addObject(
          childId,
          transform.clone().multiply(parseTransform(component.getAttribute("transform"))),
          nextAncestors
        )
      }
    }

    const build = descendants(model, "build")[0]
    const buildItems = build ? descendants(build, "item") : []
    if (buildItems.length) {
      for (const item of buildItems) {
        const objectId = item.getAttribute("objectid")
        if (objectId) {
          addObject(objectId, parseTransform(item.getAttribute("transform")), new Set())
        }
      }
    } else {
      for (const objectId of objects.keys()) {
        addObject(objectId, new THREE.Matrix4(), new Set())
      }
    }
  }

  if (!positions.length) throw new Error("No mesh found in 3MF")
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return compactIndexedGeometry(geometry, true)
}

export async function parse3mfToGeometry(
  buffer: ArrayBuffer,
  options?: ImportProgressOptions
): Promise<THREE.BufferGeometry> {
  const { onProgress, signal } = options ?? {}
  throwIfAborted(signal)
  assert3mfBufferSize(buffer)

  onProgress?.(5, "Unzipping 3MF archive...")
  await yieldToMain()
  throwIfAborted(signal)

  const zip = unzip3mfSafe(buffer)
  throwIfAborted(signal)

  try {
    const unitScale = get3mfUnitScale(zip)
    onProgress?.(18, "Parsing 3MF model...")
    await yieldToMain()
    throwIfAborted(signal)

    const root = new ThreeMFLoader().parse(buffer)
    throwIfAborted(signal)
    root.updateMatrixWorld(true)

    const meshes: THREE.Mesh[] = []
    let totalVertices = 0
    root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return
      const posAttr = node.geometry.getAttribute("position")
      if (!posAttr || posAttr.count === 0) return
      meshes.push(node)
      totalVertices += node.geometry.index
        ? node.geometry.index.count
        : posAttr.count
    })

    if (totalVertices === 0) throw new Error("No mesh found in 3MF")

    const positions = new Float32Array(totalVertices * 3)
    const colors = new Float32Array(totalVertices * 3)
    const vertex = new THREE.Vector3()
    let offset = 0
    const CHUNK_VERTICES = 40000

    onProgress?.(35, "Processing 3MF meshes...")

    for (let m = 0; m < meshes.length; m++) {
      throwIfAborted(signal)
      const node = meshes[m]
      const source = node.geometry
      const geometry = source.index ? source.toNonIndexed() : source
      const position = geometry.getAttribute("position")
      const vertexColor = geometry.getAttribute("color")
      const materialList = Array.isArray(node.material)
        ? node.material
        : [node.material]
      const groups = geometry.groups

      // Pre-fill colors per group in O(V + G) instead of groups.find() per vertex
      if (!vertexColor) {
        if (groups.length > 0) {
          const defaultColor = getMaterialColor(materialList[0])
          for (let i = 0; i < position.count; i++) {
            const cIdx = (offset + i) * 3
            colors[cIdx] = defaultColor.r
            colors[cIdx + 1] = defaultColor.g
            colors[cIdx + 2] = defaultColor.b
          }
          for (let g = 0; g < groups.length; g++) {
            const grp = groups[g]
            const c = getMaterialColor(materialList[grp.materialIndex ?? 0])
            const start = Math.max(0, grp.start)
            const end = Math.min(position.count, grp.start + grp.count)
            for (let i = start; i < end; i++) {
              const cIdx = (offset + i) * 3
              colors[cIdx] = c.r
              colors[cIdx + 1] = c.g
              colors[cIdx + 2] = c.b
            }
          }
        } else {
          const c = getMaterialColor(materialList[0])
          for (let i = 0; i < position.count; i++) {
            const cIdx = (offset + i) * 3
            colors[cIdx] = c.r
            colors[cIdx + 1] = c.g
            colors[cIdx + 2] = c.b
          }
        }
      }

      for (let i = 0; i < position.count; i++) {
        vertex.fromBufferAttribute(position, i).applyMatrix4(node.matrixWorld)
        const pIdx = (offset + i) * 3
        positions[pIdx] = vertex.x * unitScale
        positions[pIdx + 1] = vertex.y * unitScale
        positions[pIdx + 2] = vertex.z * unitScale

        if (vertexColor) {
          colors[pIdx] = vertexColor.getX(i)
          colors[pIdx + 1] = vertexColor.getY(i)
          colors[pIdx + 2] = vertexColor.getZ(i)
        }

        if (i > 0 && i % CHUNK_VERTICES === 0) {
          const pct = 35 + Math.round(((offset + i) / totalVertices) * 50)
          onProgress?.(pct, "Processing 3MF meshes...")
          await yieldToMain()
          throwIfAborted(signal)
        }
      }

      offset += position.count
      if (geometry !== source) geometry.dispose()
    }

    onProgress?.(88, "Optimizing geometry...")
    await yieldToMain()
    throwIfAborted(signal)

    const result = new THREE.BufferGeometry()
    result.setAttribute("position", new THREE.BufferAttribute(positions, 3))
    result.setAttribute("color", new THREE.BufferAttribute(colors, 3))
    result.computeVertexNormals()
    const compacted = compactIndexedGeometry(result, true)
    onProgress?.(100, "Done")
    return compacted
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err
    }
    throwIfAborted(signal)
    onProgress?.(60, "Parsing 3MF mesh data...")
    await yieldToMain()
    throwIfAborted(signal)
    const fallback = parse3mfMeshData(zip)
    onProgress?.(100, "Done")
    return fallback
  }
}

export function export3mf(
  meshes: Array<{ mesh: THREE.Mesh; name: string }>
): Blob {
  const materialColors = new Map<string, number>()
  const objects: string[] = []
  const buildItems: string[] = []

  meshes.forEach(({ mesh, name }, objectIndex) => {
    mesh.updateWorldMatrix(true, false)
    const geometry = mesh.geometry
    const position = geometry.getAttribute("position")
    const index = geometry.getIndex()
    const vertexColor = geometry.getAttribute("color")
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const triangleCount = index ? index.count / 3 : position.count / 3
    const vertices: string[] = []
    const triangles: string[] = []
    const vertex = new THREE.Vector3()
    const color = new THREE.Color()

    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
      vertices.push(
        `<vertex x="${vertex.x}" y="${vertex.y}" z="${vertex.z}"/>`
      )
    }

    for (let triangle = 0; triangle < triangleCount; triangle++) {
      const start = triangle * 3
      const a = index ? index.getX(start) : start
      const b = index ? index.getX(start + 1) : start + 1
      const c = index ? index.getX(start + 2) : start + 2
      const group = geometry.groups.find(
        (item) => start >= item.start && start < item.start + item.count
      )
      const material = materials[group?.materialIndex ?? 0]
      const materialColor = getMaterialColor(material)

      if (vertexColor) {
        color.setRGB(
          (vertexColor.getX(a) + vertexColor.getX(b) + vertexColor.getX(c)) / 3,
          (vertexColor.getY(a) + vertexColor.getY(b) + vertexColor.getY(c)) / 3,
          (vertexColor.getZ(a) + vertexColor.getZ(b) + vertexColor.getZ(c)) / 3
        )
      } else {
        color.copy(materialColor)
      }

      const hex = `#${color.getHexString(THREE.SRGBColorSpace).toUpperCase()}`
      let colorIndex = materialColors.get(hex)
      if (colorIndex === undefined) {
        colorIndex = materialColors.size
        materialColors.set(hex, colorIndex)
      }
      triangles.push(
        `<triangle v1="${a}" v2="${b}" v3="${c}" pid="1" p1="${colorIndex}"/>`
      )
    }

    const safeName = name.replace(/[&<>"']/g, (char) => {
      const entities: Record<string, string> = {
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&apos;",
      }
      return entities[char]
    })
    const objectId = objectIndex + 2
    objects.push(
      `<object id="${objectId}" type="model" name="${safeName}"><mesh><vertices>${vertices.join("")}</vertices><triangles>${triangles.join("")}</triangles></mesh></object>`
    )
    buildItems.push(`<item objectid="${objectId}"/>`)
  })

  const materialBases = Array.from(materialColors.entries())
    .sort((a, b) => a[1] - b[1])
    .map(
      ([hex]) =>
        `<base name="${hex}" displaycolor="${hex}"/>`
    )
    .join("")
  const model = `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">${materialBases}</basematerials>${objects.join("")}</resources><build>${buildItems.join("")}</build></model>`
  const archive = zipSync({
    "[Content_Types].xml": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`
    ),
    "_rels/.rels": strToU8(
      `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`
    ),
    "3D/3dmodel.model": strToU8(model),
  })
  const blobBuffer = new ArrayBuffer(archive.byteLength)
  new Uint8Array(blobBuffer).set(archive)
  return new Blob([blobBuffer], { type: "model/3mf" })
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
