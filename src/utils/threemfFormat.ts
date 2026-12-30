import * as THREE from "three"
import { strToU8, unzipSync, zipSync } from "fflate"
import { mergeColoredGeometries } from "../three/geometryOps"
import { compactIndexedGeometry } from "../three/meshTopology"

const MAX_3MF_ARCHIVE_BYTES = 128 * 1024 * 1024
const MAX_3MF_UNCOMPRESSED_BYTES = 512 * 1024 * 1024
const MAX_3MF_ENTRIES = 2000
const DEFAULT_IMPORT_COLOR = "#CBD5E1"

const UNIT_TO_MM: Record<string, number> = {
  micron: 0.001,
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000,
}

export interface ImportedMeshPart {
  geometry: THREE.BufferGeometry
  name: string
  color: string
  isHole?: boolean
}

export interface Export3mfMeshItem {
  mesh: THREE.Mesh
  name: string
  groupId?: string
  groupName?: string
}

export interface ImportProgressOptions {
  onProgress?: (pct: number, message?: string) => void
  signal?: AbortSignal
}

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

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Import cancelled", "AbortError")
  }
}

function yieldToMain(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function escapeXml(raw: string): string {
  return raw.replace(/[&<>"']/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;"
      case "<":
        return "&lt;"
      case ">":
        return "&gt;"
      case '"':
        return "&quot;"
      case "'":
        return "&apos;"
      default:
        return char
    }
  })
}

function decodeXmlEntities(raw: string): string {
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, ent: string) => {
    if (ent === "amp") return "&"
    if (ent === "lt") return "<"
    if (ent === "gt") return ">"
    if (ent === "quot") return '"'
    if (ent === "apos") return "'"
    if (ent.startsWith("#x")) {
      const cp = parseInt(ent.slice(2), 16)
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : ""
    }
    if (ent.startsWith("#")) {
      const cp = parseInt(ent.slice(1), 10)
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : ""
    }
    return ""
  })
}

function parseXmlAttrs(attrText: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
  let m: RegExpExecArray | null
  while ((m = re.exec(attrText)) !== null) {
    out[m[1]] = decodeXmlEntities(m[2] ?? m[3] ?? "")
  }
  return out
}

function normalizeZipPath(raw: string): string {
  return raw.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase()
}

function format3mfCoord(value: number): string {
  if (!Number.isFinite(value)) return "0"
  const cleaned = Math.abs(value) < 1e-6 ? 0 : value
  const rounded = Number(cleaned.toFixed(5))
  return (rounded === 0 ? 0 : rounded).toString()
}

function canonicalTriKey(a: number, b: number, c: number): string {
  if (a <= b && a <= c) return `${a},${b},${c}`
  if (b <= a && b <= c) return `${b},${c},${a}`
  return `${c},${a},${b}`
}

function getMaterialColor(material: THREE.Material | undefined): THREE.Color {
  if (material && "color" in material && material.color instanceof THREE.Color) {
    return material.color
  }
  return new THREE.Color("#FFFFFF")
}

function normalizeHexColor(raw: string | undefined | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim().replace(/^["']|["']$/g, "")
  if (!trimmed) return null
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(trimmed)) {
    return trimmed.slice(0, 7).toUpperCase()
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1]
    const g = trimmed[2]
    const b = trimmed[3]
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase()
  }
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(trimmed)) {
    return `#${trimmed.slice(0, 6)}`.toUpperCase()
  }
  return null
}

function parseHexToLinearColor(hex: string, target = new THREE.Color()): THREE.Color {
  return target.setStyle(hex, THREE.SRGBColorSpace)
}

function parse3mfTransform(value: string | undefined | null): THREE.Matrix4 {
  if (!value) return new THREE.Matrix4()
  const parts = value.trim().split(/[\s,]+/).map(Number)
  if (parts.length !== 12 || parts.some((n) => !Number.isFinite(n))) {
    return new THREE.Matrix4()
  }
  return new THREE.Matrix4().set(
    parts[0], parts[3], parts[6], parts[9],
    parts[1], parts[4], parts[7], parts[10],
    parts[2], parts[5], parts[8], parts[11],
    0, 0, 0, 1
  )
}

/**
 * Decodes Bambu Studio / OrcaSlicer `paint_color` and PrusaSlicer
 * `slic3rpe:mmu_segmentation` triangle attribute strings (TriangleSelector::deserialize).
 * Returns the dominant 1-based extruder/filament slot (0 = unpainted).
 */
export function decodeTrianglePaintExtruder(hexStr: string | undefined | null): number {
  if (!hexStr) return 0
  const s = hexStr.trim()
  if (!s.length || s.length > 4096) return 0
  if (!/^[0-9a-fA-F]+$/.test(s)) return 0

  let cursor = s.length - 1
  const slotWeights = new Map<number, number>()
  const MAX_DEPTH = 16

  const readNibble = (): number => {
    if (cursor < 0) return -1
    const v = parseInt(s[cursor--], 16)
    return Number.isFinite(v) ? v : -1
  }

  let valid = true
  const visit = (depth: number, weight: number): void => {
    if (!valid || depth > MAX_DEPTH) {
      valid = false
      return
    }
    const nibble = readNibble()
    if (nibble < 0) {
      valid = false
      return
    }
    const splitSides = nibble & 0x03
    const state = (nibble >> 2) & 0x03
    if (splitSides === 0) {
      let slot = state
      if (state === 3) {
        const ext = readNibble()
        if (ext < 0) {
          valid = false
          return
        }
        slot = ext + 3
      }
      if (slot > 0) {
        slotWeights.set(slot, (slotWeights.get(slot) ?? 0) + weight)
      }
      return
    }
    const childCount = splitSides + 1
    const childWeight = weight / childCount
    for (let i = 0; i < childCount; i++) {
      visit(depth + 1, childWeight)
      if (!valid) return
    }
  }

  visit(0, 1)
  if (slotWeights.size === 0) return 0

  let bestSlot = 0
  let bestWeight = -1
  for (const [slot, w] of slotWeights.entries()) {
    if (w > bestWeight) {
      bestWeight = w
      bestSlot = slot
    }
  }
  return bestSlot
}

export function export3mf(meshes: Export3mfMeshItem[]): Blob {
  const materialColors = new Map<string, number>()
  const objects: string[] = []
  const buildItems: string[] = []
  let nextObjectId = 2

  interface ExportedEntry {
    objectId: number
    groupId?: string
    groupName?: string
  }
  const exported: ExportedEntry[] = []

  for (const { mesh, name, groupId, groupName } of meshes) {
    mesh.updateWorldMatrix(true, false)
    const geometry = mesh.geometry
    const position = geometry.getAttribute("position")
    if (!position || position.count === 0) continue

    const index = geometry.getIndex()
    const vertexColor = geometry.getAttribute("color")
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    const triangleCount = Math.floor((index ? index.count : position.count) / 3)
    if (triangleCount === 0) continue

    const flipWinding = mesh.matrixWorld.determinant() < 0
    const weldedIndexByKey = new Map<string, number>()
    const rawToWelded = new Int32Array(position.count)
    const vertices: string[] = []
    const vertex = new THREE.Vector3()
    const color = new THREE.Color()

    for (let i = 0; i < position.count; i++) {
      vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
      const vx = Number.isFinite(vertex.x) ? vertex.x : 0
      const vy = Number.isFinite(vertex.y) ? vertex.y : 0
      const vz = Number.isFinite(vertex.z) ? vertex.z : 0
      const key = `${Math.round(vx * 1e4)},${Math.round(vy * 1e4)},${Math.round(vz * 1e4)}`
      let weldedIdx = weldedIndexByKey.get(key)
      if (weldedIdx === undefined) {
        weldedIdx = vertices.length
        weldedIndexByKey.set(key, weldedIdx)
        vertices.push(
          `<vertex x="${format3mfCoord(vx)}" y="${format3mfCoord(vy)}" z="${format3mfCoord(vz)}"/>`
        )
      }
      rawToWelded[i] = weldedIdx
    }

    const seenTris = new Set<string>()
    const meshTris: Array<{ a: number; b: number; c: number; colorIndex: number }> = []
    const colorCounts = new Map<number, number>()

    for (let triangle = 0; triangle < triangleCount; triangle++) {
      const start = triangle * 3
      const origA = index ? index.getX(start) : start
      const origB = index ? index.getX(start + 1) : start + 1
      const origC = index ? index.getX(start + 2) : start + 2

      const wA = rawToWelded[origA]
      let wB = rawToWelded[origB]
      let wC = rawToWelded[origC]
      if (flipWinding) {
        const tmp = wB
        wB = wC
        wC = tmp
      }
      if (wA === wB || wB === wC || wC === wA) continue

      const triKey = canonicalTriKey(wA, wB, wC)
      if (seenTris.has(triKey)) continue
      seenTris.add(triKey)

      const group = geometry.groups.find(
        (item) => start >= item.start && start < item.start + item.count
      )
      const material = materials[group?.materialIndex ?? 0] ?? materials[0]
      const materialColor = getMaterialColor(material)

      if (vertexColor) {
        color.setRGB(
          (vertexColor.getX(origA) + vertexColor.getX(origB) + vertexColor.getX(origC)) / 3,
          (vertexColor.getY(origA) + vertexColor.getY(origB) + vertexColor.getY(origC)) / 3,
          (vertexColor.getZ(origA) + vertexColor.getZ(origB) + vertexColor.getZ(origC)) / 3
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
      meshTris.push({ a: wA, b: wB, c: wC, colorIndex })
      colorCounts.set(colorIndex, (colorCounts.get(colorIndex) ?? 0) + 1)
    }

    if (meshTris.length === 0) continue

    let dominantColorIndex = meshTris[0].colorIndex
    let dominantCount = -1
    for (const [idx, count] of colorCounts.entries()) {
      if (count > dominantCount) {
        dominantCount = count
        dominantColorIndex = idx
      }
    }
    const isUniformColor = colorCounts.size === 1

    const triangles: string[] = []
    for (const tri of meshTris) {
      if (isUniformColor || tri.colorIndex === dominantColorIndex) {
        triangles.push(`<triangle v1="${tri.a}" v2="${tri.b}" v3="${tri.c}"/>`)
      } else {
        triangles.push(
          `<triangle v1="${tri.a}" v2="${tri.b}" v3="${tri.c}" pid="1" p1="${tri.colorIndex}" p2="${tri.colorIndex}" p3="${tri.colorIndex}"/>`
        )
      }
    }

    const safeName = escapeXml(name)
    const objectId = nextObjectId++
    objects.push(
      `<object id="${objectId}" type="model" name="${safeName}" pid="1" pindex="${dominantColorIndex}"><mesh><vertices>${vertices.join("")}</vertices><triangles>${triangles.join("")}</triangles></mesh></object>`
    )
    exported.push({ objectId, groupId, groupName })
  }

  // Group assemblies with 2+ exported parts into composite <object><components>...</components></object>
  const groupMembers = new Map<string, { name: string; ids: number[] }>()
  for (const entry of exported) {
    if (!entry.groupId) continue
    let g = groupMembers.get(entry.groupId)
    if (!g) {
      g = { name: entry.groupName || "Group", ids: [] }
      groupMembers.set(entry.groupId, g)
    }
    g.ids.push(entry.objectId)
  }

  const emittedGroups = new Set<string>()
  for (const entry of exported) {
    if (entry.groupId) {
      const g = groupMembers.get(entry.groupId)!
      if (g.ids.length >= 2) {
        if (emittedGroups.has(entry.groupId)) continue
        emittedGroups.add(entry.groupId)
        const compId = nextObjectId++
        const comps = g.ids.map((oid) => `<component objectid="${oid}"/>`).join("")
        objects.push(
          `<object id="${compId}" type="model" name="${escapeXml(g.name)}"><components>${comps}</components></object>`
        )
        buildItems.push(`<item objectid="${compId}"/>`)
        continue
      }
    }
    buildItems.push(`<item objectid="${entry.objectId}"/>`)
  }

  const materialBases = Array.from(materialColors.entries())
    .sort((a, b) => a[1] - b[1])
    .map(([hex]) => `<base name="${hex}" displaycolor="${hex}"/>`)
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

// ============================================================================
// Streaming Pure-TS 3MF Parser (Standard + Production Extension + Bambu/Orca/Prusa)
// ============================================================================

interface Parsed3mfTriangle {
  v1: number
  v2: number
  v3: number
  pid?: string
  p1?: number
  p2?: number
  p3?: number
  paintExtruder: number
}

interface Parsed3mfMesh {
  vertices: Float32Array
  triangles: Parsed3mfTriangle[]
}

interface Parsed3mfComponent {
  objectId: string
  path?: string
  transform: THREE.Matrix4
}

interface Parsed3mfObject {
  id: string
  name?: string
  pid?: string
  pindex?: number
  mesh?: Parsed3mfMesh
  components: Parsed3mfComponent[]
}

interface Parsed3mfBuildItem {
  objectId: string
  path?: string
  transform: THREE.Matrix4
}

interface Parsed3mfModel {
  path: string
  unitScale: number
  colorGroups: Map<string, string[]>
  objects: Map<string, Parsed3mfObject>
  buildItems: Parsed3mfBuildItem[]
}

interface SlicerPartMeta {
  name?: string
  extruder?: number
  subtype?: string
  volumes?: Array<{ firstid: number; lastid: number; extruder?: number; name?: string }>
}

interface SlicerObjectMeta {
  name?: string
  extruder?: number
  parts: Map<string, SlicerPartMeta>
}

interface SlicerMetadata {
  filamentColors: string[]
  objects: Map<string, SlicerObjectMeta>
}

function parseModelXml(xml: string, path: string): Parsed3mfModel {
  const modelTagMatch = /<(?:\w+:)?model\b([^>]*)>/i.exec(xml)
  const modelAttrs = modelTagMatch ? parseXmlAttrs(modelTagMatch[1]) : {}
  const unitScale = UNIT_TO_MM[(modelAttrs.unit || "millimeter").toLowerCase()] ?? 1

  const colorGroups = new Map<string, string[]>()

  const bmRe = /<(?:\w+:)?basematerials\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?basematerials>/gi
  let m: RegExpExecArray | null
  while ((m = bmRe.exec(xml)) !== null) {
    const attrs = parseXmlAttrs(m[1])
    if (!attrs.id) continue
    const colors: string[] = []
    const baseRe = /<(?:\w+:)?base\b([^>]*)\/?>/gi
    let bm: RegExpExecArray | null
    while ((bm = baseRe.exec(m[2])) !== null) {
      const bAttrs = parseXmlAttrs(bm[1])
      colors.push(normalizeHexColor(bAttrs.displaycolor) ?? "#FFFFFF")
    }
    colorGroups.set(attrs.id, colors)
  }

  const cgRe = /<(?:\w+:)?colorgroup\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?colorgroup>/gi
  while ((m = cgRe.exec(xml)) !== null) {
    const attrs = parseXmlAttrs(m[1])
    if (!attrs.id) continue
    const colors: string[] = []
    const cRe = /<(?:\w+:)?color\b([^>]*)\/?>/gi
    let cm: RegExpExecArray | null
    while ((cm = cRe.exec(m[2])) !== null) {
      const cAttrs = parseXmlAttrs(cm[1])
      colors.push(normalizeHexColor(cAttrs.color) ?? "#FFFFFF")
    }
    colorGroups.set(attrs.id, colors)
  }

  const objects = new Map<string, Parsed3mfObject>()
  const objRe = /<(?:\w+:)?object\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?object>)/gi
  while ((m = objRe.exec(xml)) !== null) {
    const oAttrs = parseXmlAttrs(m[1])
    const body = m[2] ?? ""
    if (!oAttrs.id) continue

    const obj: Parsed3mfObject = {
      id: oAttrs.id,
      name: oAttrs.name || undefined,
      pid: oAttrs.pid || undefined,
      pindex:
        oAttrs.pindex !== undefined && oAttrs.pindex !== ""
          ? Number(oAttrs.pindex)
          : undefined,
      components: [],
    }

    const meshMatch = /<(?:\w+:)?mesh\b[^>]*>([\s\S]*?)<\/(?:\w+:)?mesh>/i.exec(body)
    if (meshMatch) {
      const meshBody = meshMatch[1]
      const verts: number[] = []
      const vertsMatch = /<(?:\w+:)?vertices\b[^>]*>([\s\S]*?)<\/(?:\w+:)?vertices>/i.exec(meshBody)
      if (vertsMatch) {
        const vRe = /<(?:\w+:)?vertex\b([^>]*)\/?>/gi
        let vm: RegExpExecArray | null
        while ((vm = vRe.exec(vertsMatch[1])) !== null) {
          const va = parseXmlAttrs(vm[1])
          const x = Number(va.x)
          const y = Number(va.y)
          const z = Number(va.z)
          verts.push(
            Number.isFinite(x) ? x : 0,
            Number.isFinite(y) ? y : 0,
            Number.isFinite(z) ? z : 0
          )
        }
      }

      const tris: Parsed3mfTriangle[] = []
      const trisMatch = /<(?:\w+:)?triangles\b[^>]*>([\s\S]*?)<\/(?:\w+:)?triangles>/i.exec(meshBody)
      if (trisMatch) {
        const tRe = /<(?:\w+:)?triangle\b([^>]*)\/?>/gi
        let tm: RegExpExecArray | null
        while ((tm = tRe.exec(trisMatch[1])) !== null) {
          const ta = parseXmlAttrs(tm[1])
          const v1 = Number(ta.v1)
          const v2 = Number(ta.v2)
          const v3 = Number(ta.v3)
          if (!Number.isInteger(v1) || !Number.isInteger(v2) || !Number.isInteger(v3)) {
            continue
          }
          const paintRaw = ta.paint_color || ta["slic3rpe:mmu_segmentation"] || ta.mmu_segmentation
          const paintExtruder = paintRaw ? decodeTrianglePaintExtruder(paintRaw) : 0
          const p1 = ta.p1 !== undefined && ta.p1 !== "" ? Number(ta.p1) : undefined
          const p2 = ta.p2 !== undefined && ta.p2 !== "" ? Number(ta.p2) : undefined
          const p3 = ta.p3 !== undefined && ta.p3 !== "" ? Number(ta.p3) : undefined
          tris.push({
            v1,
            v2,
            v3,
            pid: ta.pid || undefined,
            p1: Number.isFinite(p1) ? p1 : undefined,
            p2: Number.isFinite(p2) ? p2 : undefined,
            p3: Number.isFinite(p3) ? p3 : undefined,
            paintExtruder,
          })
        }
      }

      obj.mesh = {
        vertices: Float32Array.from(verts),
        triangles: tris,
      }
    }

    const compsMatch = /<(?:\w+:)?components\b[^>]*>([\s\S]*?)<\/(?:\w+:)?components>/i.exec(body)
    if (compsMatch) {
      const cRe = /<(?:\w+:)?component\b([^>]*)\/?>/gi
      let cm: RegExpExecArray | null
      while ((cm = cRe.exec(compsMatch[1])) !== null) {
        const ca = parseXmlAttrs(cm[1])
        if (!ca.objectid) continue
        const compPath = ca["p:path"] || ca.path
        obj.components.push({
          objectId: ca.objectid,
          path: compPath ? normalizeZipPath(compPath) : undefined,
          transform: parse3mfTransform(ca.transform),
        })
      }
    }

    objects.set(obj.id, obj)
  }

  const buildItems: Parsed3mfBuildItem[] = []
  const buildMatch = /<(?:\w+:)?build\b[^>]*>([\s\S]*?)<\/(?:\w+:)?build>/i.exec(xml)
  if (buildMatch) {
    const iRe = /<(?:\w+:)?item\b([^>]*)\/?>/gi
    let im: RegExpExecArray | null
    while ((im = iRe.exec(buildMatch[1])) !== null) {
      const ia = parseXmlAttrs(im[1])
      if (!ia.objectid) continue
      const itemPath = ia["p:path"] || ia.path
      buildItems.push({
        objectId: ia.objectid,
        path: itemPath ? normalizeZipPath(itemPath) : undefined,
        transform: parse3mfTransform(ia.transform),
      })
    }
  }

  return { path, unitScale, colorGroups, objects, buildItems }
}

function parseMetadataEntries(body: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /<metadata\b([^>]*)\/?>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(body)) !== null) {
    const a = parseXmlAttrs(m[1])
    if (a.key && a.value !== undefined) {
      out[a.key] = a.value
    }
  }
  return out
}

function parseSlicerMetadata(zipByLower: Map<string, Uint8Array>): SlicerMetadata {
  const decoder = new TextDecoder()
  const filamentColors: string[] = []
  const objects = new Map<string, SlicerObjectMeta>()

  // Bambu Studio / OrcaSlicer project_settings.config (JSON)
  const projBytes = zipByLower.get("metadata/project_settings.config")
  if (projBytes) {
    try {
      const parsed = JSON.parse(decoder.decode(projBytes)) as { filament_colour?: unknown }
      if (Array.isArray(parsed.filament_colour)) {
        for (const entry of parsed.filament_colour) {
          if (typeof entry === "string") {
            filamentColors.push(normalizeHexColor(entry) ?? DEFAULT_IMPORT_COLOR)
          }
        }
      }
    } catch {
      // Ignore malformed slicer config JSON
    }
  }

  // PrusaSlicer Slic3r_PE.config (INI-style)
  if (filamentColors.length === 0) {
    const prusaBytes = zipByLower.get("metadata/slic3r_pe.config")
    if (prusaBytes) {
      const text = decoder.decode(prusaBytes)
      const match = /^extruder_colour\s*=\s*(.+)$/m.exec(text)
      if (match) {
        const list = match[1].split(/[;,]/).map((s) => normalizeHexColor(s))
        for (const col of list) {
          if (col) filamentColors.push(col)
        }
      }
    }
  }

  // Bambu Studio / OrcaSlicer model_settings.config (XML)
  const modelSettingsBytes = zipByLower.get("metadata/model_settings.config")
  if (modelSettingsBytes) {
    const xml = decoder.decode(modelSettingsBytes)
    const objRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi
    let m: RegExpExecArray | null
    while ((m = objRe.exec(xml)) !== null) {
      const oa = parseXmlAttrs(m[1])
      if (!oa.id) continue
      const body = m[2]
      const bodyWithoutParts = body.replace(/<part\b[\s\S]*?<\/part>/gi, "")
      const objMetaMap = parseMetadataEntries(bodyWithoutParts)
      const objExtruder = objMetaMap.extruder ? Number(objMetaMap.extruder) : undefined
      const objMeta: SlicerObjectMeta = {
        name: objMetaMap.name || undefined,
        extruder: Number.isInteger(objExtruder) && (objExtruder as number) > 0 ? objExtruder : undefined,
        parts: new Map(),
      }
      const partRe = /<part\b([^>]*)>([\s\S]*?)<\/part>/gi
      let pm: RegExpExecArray | null
      while ((pm = partRe.exec(body)) !== null) {
        const pa = parseXmlAttrs(pm[1])
        if (!pa.id) continue
        const pMeta = parseMetadataEntries(pm[2])
        const pExt = pMeta.extruder ? Number(pMeta.extruder) : undefined
        objMeta.parts.set(pa.id, {
          name: pMeta.name || undefined,
          extruder: Number.isInteger(pExt) && (pExt as number) > 0 ? pExt : undefined,
          subtype: pa.subtype || undefined,
        })
      }
      objects.set(oa.id, objMeta)
    }
  }

  // PrusaSlicer Slic3r_PE_model.config (XML)
  const prusaModelBytes = zipByLower.get("metadata/slic3r_pe_model.config")
  if (prusaModelBytes) {
    const xml = decoder.decode(prusaModelBytes)
    const objRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/gi
    let m: RegExpExecArray | null
    while ((m = objRe.exec(xml)) !== null) {
      const oa = parseXmlAttrs(m[1])
      if (!oa.id) continue
      const body = m[2]
      const objMeta = objects.get(oa.id) ?? { parts: new Map<string, SlicerPartMeta>() }
      const objWithoutVols = body.replace(/<volume\b[\s\S]*?<\/volume>/gi, "")
      const oMeta = parseMetadataEntries(objWithoutVols)
      if (!objMeta.name && oMeta.name) objMeta.name = oMeta.name
      if (!objMeta.extruder && oMeta.extruder) {
        const e = Number(oMeta.extruder)
        if (Number.isInteger(e) && e > 0) objMeta.extruder = e
      }
      const volRe = /<volume\b([^>]*)>([\s\S]*?)<\/volume>/gi
      let vm: RegExpExecArray | null
      const volumes: Array<{ firstid: number; lastid: number; extruder?: number; name?: string }> = []
      while ((vm = volRe.exec(body)) !== null) {
        const va = parseXmlAttrs(vm[1])
        const vMeta = parseMetadataEntries(vm[2])
        const firstid = Number(va.firstid)
        const lastid = Number(va.lastid)
        const ext = vMeta.extruder ? Number(vMeta.extruder) : undefined
        if (Number.isFinite(firstid) && Number.isFinite(lastid)) {
          volumes.push({
            firstid,
            lastid,
            extruder: Number.isInteger(ext) && (ext as number) > 0 ? ext : undefined,
            name: vMeta.name || undefined,
          })
        }
      }
      if (volumes.length > 0) {
        const existingPart = objMeta.parts.get(oa.id) ?? {}
        existingPart.volumes = volumes
        objMeta.parts.set(oa.id, existingPart)
      }
      objects.set(oa.id, objMeta)
    }
  }

  return { filamentColors, objects }
}

const SKIP_SUBTYPES = new Set(["modifier_part", "support_enforcer", "support_blocker"])

export async function parse3mfToParts(
  buffer: ArrayBuffer,
  options?: ImportProgressOptions
): Promise<{ parts: ImportedMeshPart[]; rootName?: string }> {
  const { onProgress, signal } = options ?? {}
  throwIfAborted(signal)
  assert3mfBufferSize(buffer)

  onProgress?.(5, "Unzipping 3MF archive...")
  await yieldToMain()
  throwIfAborted(signal)

  const zip = unzip3mfSafe(buffer)
  throwIfAborted(signal)

  const zipByLower = new Map<string, Uint8Array>()
  for (const [k, v] of Object.entries(zip)) {
    zipByLower.set(normalizeZipPath(k), v)
  }

  const decoder = new TextDecoder()
  let rootModelPath: string | undefined
  const relsBytes = zipByLower.get("_rels/.rels")
  if (relsBytes) {
    const relsXml = decoder.decode(relsBytes)
    const relRe = /<Relationship\b([^>]*)\/?>/gi
    let rm: RegExpExecArray | null
    while ((rm = relRe.exec(relsXml)) !== null) {
      const ra = parseXmlAttrs(rm[1])
      if (
        ra.Type ===
          "http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" &&
        ra.Target
      ) {
        const normalized = normalizeZipPath(ra.Target)
        if (zipByLower.has(normalized)) {
          rootModelPath = normalized
          break
        }
      }
    }
  }
  if (!rootModelPath && zipByLower.has("3d/3dmodel.model")) {
    rootModelPath = "3d/3dmodel.model"
  }
  if (!rootModelPath) {
    rootModelPath = Array.from(zipByLower.keys()).find((p) =>
      /^3d\/.*\.model$/i.test(p)
    )
  }
  if (!rootModelPath) {
    throw new Error("No 3D model found in 3MF")
  }

  onProgress?.(18, "Parsing 3MF model...")
  await yieldToMain()
  throwIfAborted(signal)

  const models = new Map<string, Parsed3mfModel>()
  const modelPaths = Array.from(zipByLower.keys()).filter((p) =>
    /^3d\/.*\.model$/i.test(p)
  )
  for (const p of modelPaths) {
    const bytes = zipByLower.get(p)
    if (!bytes) continue
    models.set(p, parseModelXml(decoder.decode(bytes), p))
  }

  const slicerMeta = parseSlicerMetadata(zipByLower)
  const rootModel = models.get(rootModelPath)
  if (!rootModel) {
    throw new Error("Invalid 3MF model XML")
  }

  onProgress?.(45, "Processing 3MF meshes...")
  await yieldToMain()
  throwIfAborted(signal)

  const parts: ImportedMeshPart[] = []
  let rootName: string | undefined

  const getExtruderHex = (extruder1Based: number | undefined): string | null => {
    if (!extruder1Based || extruder1Based < 1) return null
    return slicerMeta.filamentColors[extruder1Based - 1] ?? null
  }

  const emitMesh = (
    model: Parsed3mfModel,
    obj: Parsed3mfObject,
    transform: THREE.Matrix4,
    ctx: {
      name?: string
      extruder?: number
      pid?: string
      pindex?: number
      subtype?: string
      volumes?: SlicerPartMeta["volumes"]
      colorGroups: Map<string, string[]>
    }
  ): void => {
    if (!obj.mesh || obj.mesh.triangles.length === 0) return
    const subtype = (ctx.subtype || "").toLowerCase()
    if (SKIP_SUBTYPES.has(subtype)) return
    const isHole = subtype === "negative_part"

    const scale = model.unitScale
    const rawVerts = obj.mesh.vertices
    const vertCount = Math.floor(rawVerts.length / 3)
    const tris = obj.mesh.triangles
    const triCount = tris.length

    const flipWinding = transform.determinant() < 0
    const positions = new Float32Array(triCount * 9)
    const linearColors = new Float32Array(triCount * 9)
    const vTmp = new THREE.Vector3()
    const cTmp = new THREE.Color()

    const fallbackHex =
      getExtruderHex(ctx.extruder) ??
      (ctx.pid && ctx.pindex !== undefined
        ? ctx.colorGroups.get(ctx.pid)?.[ctx.pindex] ??
          model.colorGroups.get(ctx.pid)?.[ctx.pindex]
        : undefined) ??
      DEFAULT_IMPORT_COLOR

    let uniformHex: string | null = null
    let isUniform = true
    let writePos = 0

    // Pre-resolve volume lookup if PrusaSlicer ranges exist
    const volumes = ctx.volumes
    const resolveVolumeExtruder = (triIdx: number): number | undefined => {
      if (!volumes) return undefined
      for (let i = 0; i < volumes.length; i++) {
        const vol = volumes[i]
        if (triIdx >= vol.firstid && triIdx <= vol.lastid) {
          return vol.extruder
        }
      }
      return undefined
    }

    const resolveGroupHex = (pid: string | undefined, idx: number | undefined): string | null => {
      if (!pid || idx === undefined || idx < 0) return null
      const list = model.colorGroups.get(pid) ?? ctx.colorGroups.get(pid)
      return list?.[idx] ?? null
    }

    for (let ti = 0; ti < triCount; ti++) {
      const tri = tris[ti]
      if (
        tri.v1 < 0 || tri.v1 >= vertCount ||
        tri.v2 < 0 || tri.v2 >= vertCount ||
        tri.v3 < 0 || tri.v3 >= vertCount
      ) {
        continue
      }
      const idxs = flipWinding ? [tri.v1, tri.v3, tri.v2] : [tri.v1, tri.v2, tri.v3]

      const volExt = resolveVolumeExtruder(ti)
      const paintHex = tri.paintExtruder > 0 ? getExtruderHex(tri.paintExtruder) : null
      const triPid = tri.pid || ctx.pid || obj.pid
      const p1Idx = tri.p1 ?? ctx.pindex ?? obj.pindex
      const p2Idx = tri.p2 ?? p1Idx
      const p3Idx = tri.p3 ?? p1Idx
      const pIdxs = flipWinding ? [p1Idx, p3Idx, p2Idx] : [p1Idx, p2Idx, p3Idx]

      for (let k = 0; k < 3; k++) {
        const vi = idxs[k] * 3
        vTmp
          .set(rawVerts[vi], rawVerts[vi + 1], rawVerts[vi + 2])
          .applyMatrix4(transform)
          .multiplyScalar(scale)
        positions[writePos] = vTmp.x
        positions[writePos + 1] = vTmp.y
        positions[writePos + 2] = vTmp.z

        const hex =
          paintHex ??
          resolveGroupHex(triPid, pIdxs[k]) ??
          getExtruderHex(volExt) ??
          getExtruderHex(ctx.extruder) ??
          fallbackHex

        if (uniformHex === null) {
          uniformHex = hex
        } else if (uniformHex !== hex) {
          isUniform = false
        }

        parseHexToLinearColor(hex, cTmp)
        linearColors[writePos] = cTmp.r
        linearColors[writePos + 1] = cTmp.g
        linearColors[writePos + 2] = cTmp.b
        writePos += 3
      }
    }

    if (writePos === 0) return

    const finalPos = writePos === positions.length ? positions : positions.slice(0, writePos)
    const geom = new THREE.BufferGeometry()
    geom.setAttribute("position", new THREE.BufferAttribute(finalPos, 3))
    if (!isUniform) {
      const finalCol = writePos === linearColors.length ? linearColors : linearColors.slice(0, writePos)
      geom.setAttribute("color", new THREE.BufferAttribute(finalCol, 3))
    }
    geom.computeVertexNormals()
    const compacted = compactIndexedGeometry(geom, true)

    parts.push({
      geometry: compacted,
      name: ctx.name || obj.name || `Part ${parts.length + 1}`,
      color: uniformHex ?? fallbackHex,
      ...(isHole ? { isHole: true } : {}),
    })
  }

  const walkObject = (
    modelPath: string,
    objectId: string,
    worldTransform: THREE.Matrix4,
    inherited: {
      rootObjMeta?: SlicerObjectMeta
      name?: string
      extruder?: number
      pid?: string
      pindex?: number
      subtype?: string
      colorGroups: Map<string, string[]>
    },
    ancestors: Set<string>
  ): void => {
    const visitKey = `${modelPath}#${objectId}`
    if (ancestors.has(visitKey)) return
    const model = models.get(modelPath)
    if (!model) return
    const obj = model.objects.get(objectId)
    if (!obj) return

    const nextAncestors = new Set(ancestors).add(visitKey)
    const slicerObjMeta = inherited.rootObjMeta ?? slicerMeta.objects.get(objectId)
    const partMeta = slicerObjMeta?.parts.get(objectId)

    const mergedGroups = new Map(inherited.colorGroups)
    for (const [gid, cols] of model.colorGroups.entries()) {
      if (!mergedGroups.has(gid)) mergedGroups.set(gid, cols)
    }

    const nextCtx = {
      rootObjMeta: slicerObjMeta,
      name: partMeta?.name || slicerObjMeta?.name || obj.name || inherited.name,
      extruder: partMeta?.extruder ?? slicerObjMeta?.extruder ?? inherited.extruder,
      pid: obj.pid ?? inherited.pid,
      pindex: obj.pindex ?? inherited.pindex,
      subtype: partMeta?.subtype ?? inherited.subtype,
      volumes: partMeta?.volumes,
      colorGroups: mergedGroups,
    }

    if (obj.mesh) {
      emitMesh(model, obj, worldTransform, nextCtx)
    }
    for (const comp of obj.components) {
      const targetModelPath = comp.path || modelPath
      const childTransform = worldTransform.clone().multiply(comp.transform)
      walkObject(targetModelPath, comp.objectId, childTransform, nextCtx, nextAncestors)
    }
  }

  if (rootModel.buildItems.length > 0) {
    if (rootModel.buildItems.length === 1) {
      const item = rootModel.buildItems[0]
      const meta = slicerMeta.objects.get(item.objectId)
      const obj = rootModel.objects.get(item.objectId)
      rootName = meta?.name || obj?.name || undefined
    }
    for (const item of rootModel.buildItems) {
      const targetPath = item.path || rootModelPath
      walkObject(
        targetPath,
        item.objectId,
        item.transform,
        { colorGroups: rootModel.colorGroups },
        new Set()
      )
    }
  } else {
    for (const objId of rootModel.objects.keys()) {
      walkObject(
        rootModelPath,
        objId,
        new THREE.Matrix4(),
        { colorGroups: rootModel.colorGroups },
        new Set()
      )
    }
  }

  if (parts.length === 0) {
    throw new Error("No mesh found in 3MF")
  }

  onProgress?.(100, "Done")
  return { parts, rootName }
}

export async function parse3mfToGeometry(
  buffer: ArrayBuffer,
  options?: ImportProgressOptions
): Promise<THREE.BufferGeometry> {
  const { parts } = await parse3mfToParts(buffer, options)
  if (parts.length === 1) {
    return parts[0].geometry
  }
  const solids = parts.filter((p) => !p.isHole)
  const chosen = solids.length > 0 ? solids : parts
  try {
    return mergeColoredGeometries(
      chosen.map((p) => ({
        geometry: p.geometry,
        color: p.color,
        preserveVertexColors: Boolean(p.geometry.attributes?.color),
      }))
    )
  } finally {
    for (const p of parts) {
      p.geometry.dispose()
    }
  }
}
