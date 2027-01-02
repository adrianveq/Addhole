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

const SKIP_SUBTYPES = new Set(["modifier_part", "support_enforcer", "support_blocker"])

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
      case "&": return "&amp;"
      case "<": return "&lt;"
      case ">": return "&gt;"
      case '"': return "&quot;"
      case "'": return "&apos;"
      default: return char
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

function readAttr(attrText: string, name: string): string | undefined {
  const needle = `${name}=`
  let from = 0
  while (from < attrText.length) {
    const idx = attrText.indexOf(needle, from)
    if (idx === -1) return undefined
    if (idx > 0 && attrText.charCodeAt(idx - 1) > 32) {
      from = idx + needle.length
      continue
    }
    const q = attrText[idx + needle.length]
    if (q === '"' || q === "'") {
      const end = attrText.indexOf(q, idx + needle.length + 1)
      return end === -1 ? undefined : attrText.slice(idx + needle.length + 1, end)
    }
    from = idx + needle.length
  }
  return undefined
}

function sliceTagContent(xml: string, tag: string): string | null {
  const openRe = new RegExp(`<(?:\\w+:)?${tag}(?=[\\s>/])[^>]*>`, "i")
  const openMatch = openRe.exec(xml)
  if (!openMatch || openMatch[0].endsWith("/>")) return null
  const contentStart = openMatch.index + openMatch[0].length
  const closeRe = new RegExp(`</(?:\\w+:)?${tag}\\s*>`, "gi")
  closeRe.lastIndex = contentStart
  const closeMatch = closeRe.exec(xml)
  return closeMatch ? xml.slice(contentStart, closeMatch.index) : null
}

function forEachTagBlock(
  xml: string,
  tag: string,
  cb: (attrs: string, body: string) => void
): void {
  const openRe = new RegExp(`<(?:\\w+:)?${tag}(?=[\\s>/])([^>]*)>`, "gi")
  const closeRe = new RegExp(`</(?:\\w+:)?${tag}\\s*>`, "gi")
  let openMatch: RegExpExecArray | null
  while ((openMatch = openRe.exec(xml)) !== null) {
    const attrs = openMatch[1] ?? ""
    if (openMatch[0].endsWith("/>")) {
      cb(attrs.slice(0, -1), "")
      continue
    }
    const contentStart = openRe.lastIndex
    closeRe.lastIndex = contentStart
    const closeMatch = closeRe.exec(xml)
    if (!closeMatch) break
    cb(attrs, xml.slice(contentStart, closeMatch.index))
    openRe.lastIndex = closeRe.lastIndex
  }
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
  if (/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(trimmed)) return trimmed.slice(0, 7).toUpperCase()
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toUpperCase()
  }
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(trimmed)) return `#${trimmed.slice(0, 6)}`.toUpperCase()
  return null
}

function parse3mfTransform(value: string | undefined | null): THREE.Matrix4 {
  if (!value) return new THREE.Matrix4()
  const p = value.trim().split(/[\s,]+/).map(Number)
  if (p.length !== 12 || p.some((n) => !Number.isFinite(n))) return new THREE.Matrix4()
  return new THREE.Matrix4().set(
    p[0], p[3], p[6], p[9],
    p[1], p[4], p[7], p[10],
    p[2], p[5], p[8], p[11],
    0, 0, 0, 1
  )
}

export function export3mf(meshes: Export3mfMeshItem[]): Blob {
  const materialColors = new Map<string, number>()
  const objects: string[] = []
  const buildItems: string[] = []
  const exported: Array<{ objectId: number; groupId?: string; groupName?: string }> = []
  let nextObjectId = 2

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
    const hasMultiMaterial = materials.length > 1 && geometry.groups.length > 0
    const defaultMaterialColor = getMaterialColor(materials[0])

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

      if (vertexColor) {
        color.setRGB(
          (vertexColor.getX(origA) + vertexColor.getX(origB) + vertexColor.getX(origC)) / 3,
          (vertexColor.getY(origA) + vertexColor.getY(origB) + vertexColor.getY(origC)) / 3,
          (vertexColor.getZ(origA) + vertexColor.getZ(origB) + vertexColor.getZ(origC)) / 3
        )
      } else if (hasMultiMaterial) {
        const group = geometry.groups.find(
          (item) => start >= item.start && start < item.start + item.count
        )
        color.copy(getMaterialColor(materials[group?.materialIndex ?? 0] ?? materials[0]))
      } else {
        color.copy(defaultMaterialColor)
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

    const triangles = meshTris.map((tri) =>
      isUniformColor || tri.colorIndex === dominantColorIndex
        ? `<triangle v1="${tri.a}" v2="${tri.b}" v3="${tri.c}"/>`
        : `<triangle v1="${tri.a}" v2="${tri.b}" v3="${tri.c}" pid="1" p1="${tri.colorIndex}" p2="${tri.colorIndex}" p3="${tri.colorIndex}"/>`
    )

    const objectId = nextObjectId++
    objects.push(
      `<object id="${objectId}" type="model" name="${escapeXml(name)}" pid="1" pindex="${dominantColorIndex}"><mesh><vertices>${vertices.join("")}</vertices><triangles>${triangles.join("")}</triangles></mesh></object>`
    )
    exported.push({ objectId, groupId, groupName })
  }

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
    const g = entry.groupId ? groupMembers.get(entry.groupId) : undefined
    if (entry.groupId && g && g.ids.length >= 2) {
      if (emittedGroups.has(entry.groupId)) continue
      emittedGroups.add(entry.groupId)
      const compId = nextObjectId++
      const comps = g.ids.map((oid) => `<component objectid="${oid}"/>`).join("")
      objects.push(
        `<object id="${compId}" type="model" name="${escapeXml(g.name)}"><components>${comps}</components></object>`
      )
      buildItems.push(`<item objectid="${compId}"/>`)
    } else {
      buildItems.push(`<item objectid="${entry.objectId}"/>`)
    }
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
// Pure-TS 3MF Parser (Standard + Production Extension p:path + Bambu / Orca)
// ============================================================================

interface TriangleColorOverride {
  pid?: string
  p1?: number
  p2?: number
  p3?: number
}

interface Parsed3mfMesh {
  vertices: Float32Array
  indices: Int32Array
  triColors?: Map<number, TriangleColorOverride>
}

interface Parsed3mfObject {
  id: string
  name?: string
  pid?: string
  pindex?: number
  mesh?: Parsed3mfMesh
  components: Array<{ objectId: string; path?: string; transform: THREE.Matrix4 }>
}

interface Parsed3mfModel {
  unitScale: number
  colorGroups: Map<string, string[]>
  objects: Map<string, Parsed3mfObject>
  buildItems: Array<{ objectId: string; path?: string; transform: THREE.Matrix4 }>
}

interface BambuPartMeta {
  name?: string
  extruder?: number
  subtype?: string
}

interface BambuObjectMeta {
  name?: string
  extruder?: number
  parts: Map<string, BambuPartMeta>
}

interface BambuMetadata {
  filamentColors: string[]
  objects: Map<string, BambuObjectMeta>
}

function parseColorGroup(xml: string, groupTag: string, entryTag: string, colorAttr: string, target: Map<string, string[]>): void {
  forEachTagBlock(xml, groupTag, (attrs, body) => {
    const id = parseXmlAttrs(attrs).id
    if (!id) return
    const colors: string[] = []
    const re = new RegExp(`<(?:\\w+:)?${entryTag}\\b([^>]*)\\/?>`, "gi")
    let m: RegExpExecArray | null
    while ((m = re.exec(body)) !== null) {
      colors.push(normalizeHexColor(readAttr(m[1], colorAttr)) ?? "#FFFFFF")
    }
    target.set(id, colors)
  })
}

function parseModelXml(xml: string): Parsed3mfModel {
  const modelTag = /<(?:\w+:)?model\b([^>]*)>/i.exec(xml)
  const unit = modelTag ? parseXmlAttrs(modelTag[1]).unit || "millimeter" : "millimeter"
  const unitScale = UNIT_TO_MM[unit.toLowerCase()] ?? 1

  const colorGroups = new Map<string, string[]>()
  parseColorGroup(xml, "basematerials", "base", "displaycolor", colorGroups)
  parseColorGroup(xml, "colorgroup", "color", "color", colorGroups)

  const objects = new Map<string, Parsed3mfObject>()
  forEachTagBlock(xml, "object", (rawAttrs, body) => {
    const attrs = parseXmlAttrs(rawAttrs)
    if (!attrs.id) return
    const pindexNum = attrs.pindex !== undefined && attrs.pindex !== "" ? Number(attrs.pindex) : undefined
    const obj: Parsed3mfObject = {
      id: attrs.id,
      name: attrs.name || undefined,
      pid: attrs.pid || undefined,
      pindex: Number.isFinite(pindexNum) ? pindexNum : undefined,
      components: [],
    }

    const meshBody = sliceTagContent(body, "mesh")
    if (meshBody !== null) {
      const verts: number[] = []
      const vertsBody = sliceTagContent(meshBody, "vertices")
      if (vertsBody !== null) {
        const vRe = /<(?:\w+:)?vertex\b([^>]*)\/?>/gi
        let vm: RegExpExecArray | null
        while ((vm = vRe.exec(vertsBody)) !== null) {
          const x = Number(readAttr(vm[1], "x"))
          const y = Number(readAttr(vm[1], "y"))
          const z = Number(readAttr(vm[1], "z"))
          verts.push(Number.isFinite(x) ? x : 0, Number.isFinite(y) ? y : 0, Number.isFinite(z) ? z : 0)
        }
      }

      const triIdx: number[] = []
      let triColors: Map<number, TriangleColorOverride> | undefined
      const trisBody = sliceTagContent(meshBody, "triangles")
      if (trisBody !== null) {
        const tRe = /<(?:\w+:)?triangle\b([^>]*)\/?>/gi
        let tm: RegExpExecArray | null
        let ti = 0
        while ((tm = tRe.exec(trisBody)) !== null) {
          const ta = tm[1]
          const v1 = Number(readAttr(ta, "v1"))
          const v2 = Number(readAttr(ta, "v2"))
          const v3 = Number(readAttr(ta, "v3"))
          if (!Number.isInteger(v1) || !Number.isInteger(v2) || !Number.isInteger(v3)) continue
          triIdx.push(v1, v2, v3)
          if (ta.includes("p")) {
            const pid = readAttr(ta, "pid")
            const p1Raw = readAttr(ta, "p1")
            const p2Raw = readAttr(ta, "p2")
            const p3Raw = readAttr(ta, "p3")
            if (pid || p1Raw !== undefined || p2Raw !== undefined || p3Raw !== undefined) {
              const p1 = p1Raw !== undefined && p1Raw !== "" ? Number(p1Raw) : undefined
              const p2 = p2Raw !== undefined && p2Raw !== "" ? Number(p2Raw) : undefined
              const p3 = p3Raw !== undefined && p3Raw !== "" ? Number(p3Raw) : undefined
              if (!triColors) triColors = new Map()
              triColors.set(ti, {
                pid: pid ? decodeXmlEntities(pid) : undefined,
                p1: Number.isFinite(p1) ? p1 : undefined,
                p2: Number.isFinite(p2) ? p2 : undefined,
                p3: Number.isFinite(p3) ? p3 : undefined,
              })
            }
          }
          ti++
        }
      }

      obj.mesh = {
        vertices: Float32Array.from(verts),
        indices: Int32Array.from(triIdx),
        triColors,
      }
    }

    const compsBody = sliceTagContent(body, "components")
    if (compsBody !== null) {
      const cRe = /<(?:\w+:)?component\b([^>]*)\/?>/gi
      let cm: RegExpExecArray | null
      while ((cm = cRe.exec(compsBody)) !== null) {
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
  })

  const buildItems: Parsed3mfModel["buildItems"] = []
  const buildBody = sliceTagContent(xml, "build")
  if (buildBody !== null) {
    const iRe = /<(?:\w+:)?item\b([^>]*)\/?>/gi
    let im: RegExpExecArray | null
    while ((im = iRe.exec(buildBody)) !== null) {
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

  return { unitScale, colorGroups, objects, buildItems }
}

function parseMetadataEntries(xml: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /<metadata\b([^>]*)\/?>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(xml)) !== null) {
    const a = parseXmlAttrs(m[1])
    if (a.key && a.value !== undefined) out[a.key] = a.value
  }
  return out
}

function parseExtruderIndex(raw: string | undefined): number | undefined {
  const n = raw ? Number(raw) : NaN
  return Number.isInteger(n) && n > 0 ? n : undefined
}

function parseBambuMetadata(zipByLower: Map<string, Uint8Array>): BambuMetadata {
  const decoder = new TextDecoder()
  const filamentColors: string[] = []
  const objects = new Map<string, BambuObjectMeta>()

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

  const modelSettingsBytes = zipByLower.get("metadata/model_settings.config")
  if (modelSettingsBytes) {
    const xml = decoder.decode(modelSettingsBytes)
    forEachTagBlock(xml, "object", (rawObjAttrs, body) => {
      const oa = parseXmlAttrs(rawObjAttrs)
      if (!oa.id) return
      const objMetaMap = parseMetadataEntries(body.replace(/<part\b[\s\S]*?<\/part>/gi, ""))
      const objMeta: BambuObjectMeta = {
        name: objMetaMap.name || undefined,
        extruder: parseExtruderIndex(objMetaMap.extruder),
        parts: new Map(),
      }
      forEachTagBlock(body, "part", (rawPartAttrs, partBody) => {
        const pa = parseXmlAttrs(rawPartAttrs)
        if (!pa.id) return
        const pMeta = parseMetadataEntries(partBody)
        objMeta.parts.set(pa.id, {
          name: pMeta.name || undefined,
          extruder: parseExtruderIndex(pMeta.extruder),
          subtype: pa.subtype || undefined,
        })
      })
      objects.set(oa.id, objMeta)
    })
  }

  return { filamentColors, objects }
}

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
    const relRe = /<Relationship\b([^>]*)\/?>/gi
    const relsXml = decoder.decode(relsBytes)
    let rm: RegExpExecArray | null
    while ((rm = relRe.exec(relsXml)) !== null) {
      const ra = parseXmlAttrs(rm[1])
      if (ra.Type === "http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" && ra.Target) {
        const normalized = normalizeZipPath(ra.Target)
        if (zipByLower.has(normalized)) {
          rootModelPath = normalized
          break
        }
      }
    }
  }
  if (!rootModelPath && zipByLower.has("3d/3dmodel.model")) rootModelPath = "3d/3dmodel.model"
  if (!rootModelPath) rootModelPath = Array.from(zipByLower.keys()).find((p) => /^3d\/.*\.model$/i.test(p))
  if (!rootModelPath) throw new Error("No 3D model found in 3MF")

  onProgress?.(18, "Parsing 3MF model...")
  await yieldToMain()

  const models = new Map<string, Parsed3mfModel>()
  const modelPathSet = new Set<string>(
    Array.from(zipByLower.keys()).filter((p) => /^3d\/.*\.model$/i.test(p))
  )
  if (zipByLower.has(rootModelPath)) modelPathSet.add(rootModelPath)
  const queue = Array.from(modelPathSet)
  for (let mi = 0; mi < queue.length; mi++) {
    throwIfAborted(signal)
    const p = queue[mi]
    if (models.has(p)) continue
    const bytes = zipByLower.get(p)
    if (!bytes) continue
    const parsed = parseModelXml(decoder.decode(bytes))
    models.set(p, parsed)
    for (const obj of parsed.objects.values()) {
      for (const comp of obj.components) {
        if (comp.path && zipByLower.has(comp.path) && !modelPathSet.has(comp.path)) {
          modelPathSet.add(comp.path)
          queue.push(comp.path)
        }
      }
    }
    for (const item of parsed.buildItems) {
      if (item.path && zipByLower.has(item.path) && !modelPathSet.has(item.path)) {
        modelPathSet.add(item.path)
        queue.push(item.path)
      }
    }
    onProgress?.(18 + Math.round(((mi + 1) / Math.max(1, queue.length)) * 27), "Parsing 3MF model...")
    if (queue.length > 1 && mi + 1 < queue.length) await yieldToMain()
  }

  const bambuMeta = parseBambuMetadata(zipByLower)
  const rootModel = models.get(rootModelPath)
  if (!rootModel) throw new Error("Invalid 3MF model XML")

  const getExtruderHex = (extruder1Based: number | undefined): string | null =>
    extruder1Based && extruder1Based >= 1 ? bambuMeta.filamentColors[extruder1Based - 1] ?? null : null

  interface MeshCtx {
    name?: string
    extruder?: number
    pid?: string
    pindex?: number
    subtype?: string
    colorGroups: Map<string, string[]>
  }
  const tasks: Array<{ model: Parsed3mfModel; obj: Parsed3mfObject; transform: THREE.Matrix4; ctx: MeshCtx }> = []

  const walkObject = (
    modelPath: string,
    objectId: string,
    worldTransform: THREE.Matrix4,
    inherited: MeshCtx & { rootObjMeta?: BambuObjectMeta },
    ancestors: Set<string>
  ): void => {
    const visitKey = `${modelPath}#${objectId}`
    if (ancestors.has(visitKey)) return
    const model = models.get(modelPath)
    const obj = model?.objects.get(objectId)
    if (!model || !obj) return

    const nextAncestors = new Set(ancestors).add(visitKey)
    const isComponentChild = Boolean(inherited.rootObjMeta)
    const slicerObjMeta = inherited.rootObjMeta ?? bambuMeta.objects.get(objectId)
    const mergedGroups = new Map(inherited.colorGroups)
    for (const [gid, cols] of model.colorGroups.entries()) {
      if (!mergedGroups.has(gid)) mergedGroups.set(gid, cols)
    }

    if (obj.mesh) {
      const partMeta = slicerObjMeta?.parts.get(objectId)
      tasks.push({
        model,
        obj,
        transform: worldTransform,
        ctx: {
          name: partMeta?.name || (isComponentChild ? obj.name : slicerObjMeta?.name || obj.name) || inherited.name,
          extruder: partMeta?.extruder ?? (!isComponentChild ? slicerObjMeta?.extruder : undefined) ?? inherited.extruder,
          pid: obj.pid ?? inherited.pid,
          pindex: obj.pindex ?? inherited.pindex,
          subtype: partMeta?.subtype ?? inherited.subtype,
          colorGroups: mergedGroups,
        },
      })
    }

    if (obj.components.length > 0) {
      const childCtx = {
        rootObjMeta: slicerObjMeta,
        name: (!isComponentChild ? slicerObjMeta?.name : undefined) || obj.name || inherited.name,
        extruder: (!isComponentChild ? slicerObjMeta?.extruder : undefined) ?? inherited.extruder,
        pid: obj.pid ?? inherited.pid,
        pindex: obj.pindex ?? inherited.pindex,
        subtype: inherited.subtype,
        colorGroups: mergedGroups,
      }
      for (const comp of obj.components) {
        walkObject(comp.path || modelPath, comp.objectId, worldTransform.clone().multiply(comp.transform), childCtx, nextAncestors)
      }
    }
  }

  let rootName: string | undefined
  if (rootModel.buildItems.length > 0) {
    if (rootModel.buildItems.length === 1) {
      const item = rootModel.buildItems[0]
      rootName = bambuMeta.objects.get(item.objectId)?.name || rootModel.objects.get(item.objectId)?.name || undefined
    }
    for (const item of rootModel.buildItems) {
      walkObject(item.path || rootModelPath, item.objectId, item.transform, { colorGroups: rootModel.colorGroups }, new Set())
    }
  } else {
    for (const objId of rootModel.objects.keys()) {
      walkObject(rootModelPath, objId, new THREE.Matrix4(), { colorGroups: rootModel.colorGroups }, new Set())
    }
  }

  const parts: ImportedMeshPart[] = []
  const vTmp = new THREE.Vector3()
  const cTmp = new THREE.Color()

  try {
    for (let ti = 0; ti < tasks.length; ti++) {
      throwIfAborted(signal)
      const { model, obj, transform, ctx } = tasks[ti]
      const mesh = obj.mesh
      const subtype = (ctx.subtype || "").toLowerCase()
      if (mesh && mesh.indices.length >= 3 && !SKIP_SUBTYPES.has(subtype)) {
        const resolveGroupHex = (pid: string | undefined, idx: number | undefined): string | null =>
          pid && idx !== undefined && idx >= 0 ? (model.colorGroups.get(pid) ?? ctx.colorGroups.get(pid))?.[idx] ?? null : null

        const objectLevelHex =
          getExtruderHex(ctx.extruder) ??
          resolveGroupHex(ctx.pid, ctx.pindex) ??
          bambuMeta.filamentColors[0] ??
          DEFAULT_IMPORT_COLOR

        const rawVerts = mesh.vertices
        const vertCount = Math.floor(rawVerts.length / 3)
        const indices = mesh.indices
        const triCount = Math.floor(indices.length / 3)
        const flipWinding = transform.determinant() < 0
        const triColors = mesh.triColors
        const positions = new Float32Array(triCount * 9)
        const linearColors = triColors ? new Float32Array(triCount * 9) : null
        let uniformHex: string | null = null
        let isUniform = true
        let writePos = 0

        for (let t = 0; t < triCount; t++) {
          const b = t * 3
          const i1 = indices[b]
          const i2 = indices[b + 1]
          const i3 = indices[b + 2]
          if (i1 < 0 || i1 >= vertCount || i2 < 0 || i2 >= vertCount || i3 < 0 || i3 >= vertCount) continue
          const idxs = flipWinding ? [i1, i3, i2] : [i1, i2, i3]
          const tc = triColors?.get(t)
          const p1 = tc?.p1
          const p2 = tc?.p2 ?? p1
          const p3 = tc?.p3 ?? p1
          const pIdxs = flipWinding ? [p1, p3, p2] : [p1, p2, p3]
          const triPid = tc?.pid || ctx.pid

          for (let k = 0; k < 3; k++) {
            const vi = idxs[k] * 3
            vTmp.set(rawVerts[vi], rawVerts[vi + 1], rawVerts[vi + 2]).applyMatrix4(transform).multiplyScalar(model.unitScale)
            positions[writePos] = vTmp.x
            positions[writePos + 1] = vTmp.y
            positions[writePos + 2] = vTmp.z

            if (linearColors) {
              const hex = resolveGroupHex(triPid, pIdxs[k]) ?? objectLevelHex
              if (uniformHex === null) uniformHex = hex
              else if (uniformHex !== hex) isUniform = false
              cTmp.setStyle(hex, THREE.SRGBColorSpace)
              linearColors[writePos] = cTmp.r
              linearColors[writePos + 1] = cTmp.g
              linearColors[writePos + 2] = cTmp.b
            }
            writePos += 3
          }
        }

        if (writePos > 0) {
          const geom = new THREE.BufferGeometry()
          geom.setAttribute("position", new THREE.BufferAttribute(writePos === positions.length ? positions : positions.slice(0, writePos), 3))
          if (linearColors && !isUniform) {
            geom.setAttribute("color", new THREE.BufferAttribute(writePos === linearColors.length ? linearColors : linearColors.slice(0, writePos), 3))
          }
          geom.computeVertexNormals()
          parts.push({
            geometry: compactIndexedGeometry(geom, true),
            name: ctx.name || obj.name || `Part ${parts.length + 1}`,
            color: uniformHex ?? objectLevelHex,
            ...(subtype === "negative_part" ? { isHole: true } : {}),
          })
        }
      }

      onProgress?.(45 + Math.round(((ti + 1) / Math.max(1, tasks.length)) * 50), "Processing 3MF meshes...")
      if (tasks.length > 1 && ti + 1 < tasks.length) await yieldToMain()
    }
  } catch (err) {
    for (const p of parts) p.geometry.dispose()
    throw err
  }

  if (parts.length === 0) throw new Error("No mesh found in 3MF")
  onProgress?.(100, "Done")
  return { parts, rootName }
}

export async function parse3mfToGeometry(
  buffer: ArrayBuffer,
  options?: ImportProgressOptions
): Promise<THREE.BufferGeometry> {
  const { parts } = await parse3mfToParts(buffer, options)
  if (parts.length === 1) return parts[0].geometry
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
    for (const p of parts) p.geometry.dispose()
  }
}
