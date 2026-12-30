import * as THREE from "three"
import { mergeColoredGeometries } from "../three/geometryOps"
import { compactIndexedGeometry } from "../three/meshTopology"
import type { ImportedMeshPart } from "./threemfFormat"

const DEFAULT_OBJ_COLOR = "#CBD5E1"

function sanitizeObjName(rawName: string): string {
  const stripped = (rawName || "part").replace(/\.[^/.]+$/, "").trim()
  const cleaned = stripped.replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_").replace(/\s+/g, "_")
  return cleaned || "part"
}

function formatObjCoord(value: number): string {
  if (!Number.isFinite(value)) return "0"
  const cleaned = Math.abs(value) < 1e-6 ? 0 : value
  const rounded = Number(cleaned.toFixed(5))
  return (rounded === 0 ? 0 : rounded).toString()
}

function formatObjColorComponent(value: number): string {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
  return clamped.toFixed(4)
}

function canonicalTriKey(a: number, b: number, c: number): string {
  if (a <= b && a <= c) return `${a},${b},${c}`
  if (b <= a && b <= c) return `${b},${c},${a}`
  return `${c},${a},${b}`
}

export function exportObj(
  parts: Array<{ geometry: THREE.BufferGeometry; name: string; color: string }>
): Blob {
  const lines: string[] = ["# Exported by AddHole"]
  let vertexOffset = 0
  const tmpColor = new THREE.Color()
  const srgbObj = { r: 0, g: 0, b: 0 }

  for (const part of parts) {
    const geom = part.geometry
    const pos = geom.getAttribute("position")
    if (!pos || pos.count === 0) continue

    const index = geom.getIndex()
    const vColor = geom.getAttribute("color")
    const hasVertexColor = Boolean(vColor && vColor.count >= pos.count)
    const triCount = Math.floor((index ? index.count : pos.count) / 3)
    if (triCount === 0) continue

    const partBaseColor = new THREE.Color(part.color || DEFAULT_OBJ_COLOR)
    partBaseColor.getRGB(srgbObj, THREE.SRGBColorSpace)
    const fixedColorSuffix = `${formatObjColorComponent(srgbObj.r)} ${formatObjColorComponent(srgbObj.g)} ${formatObjColorComponent(srgbObj.b)}`
    const weldedByKey = new Map<string, number>()
    const rawToWelded = new Int32Array(pos.count)
    const vertexLines: string[] = []

    for (let i = 0; i < pos.count; i++) {
      const vx = Number.isFinite(pos.getX(i)) ? pos.getX(i) : 0
      const vy = Number.isFinite(pos.getY(i)) ? pos.getY(i) : 0
      const vz = Number.isFinite(pos.getZ(i)) ? pos.getZ(i) : 0

      let key = `${Math.round(vx * 1e4)},${Math.round(vy * 1e4)},${Math.round(vz * 1e4)}`
      let colorSuffix = fixedColorSuffix
      if (hasVertexColor && vColor) {
        tmpColor.setRGB(vColor.getX(i), vColor.getY(i), vColor.getZ(i))
        key = `${key}|${tmpColor.getHexString(THREE.SRGBColorSpace).toUpperCase()}`
      }

      let weldedIdx = weldedByKey.get(key)
      if (weldedIdx === undefined) {
        weldedIdx = vertexLines.length
        weldedByKey.set(key, weldedIdx)
        if (hasVertexColor && vColor) {
          tmpColor.getRGB(srgbObj, THREE.SRGBColorSpace)
          colorSuffix = `${formatObjColorComponent(srgbObj.r)} ${formatObjColorComponent(srgbObj.g)} ${formatObjColorComponent(srgbObj.b)}`
        }
        vertexLines.push(
          `v ${formatObjCoord(vx)} ${formatObjCoord(vy)} ${formatObjCoord(vz)} ${colorSuffix}`
        )
      }
      rawToWelded[i] = weldedIdx
    }

    const seenTris = new Set<string>()
    const faceLines: string[] = []
    for (let t = 0; t < triCount; t++) {
      const start = t * 3
      const a = rawToWelded[index ? index.getX(start) : start]
      const b = rawToWelded[index ? index.getX(start + 1) : start + 1]
      const c = rawToWelded[index ? index.getX(start + 2) : start + 2]
      if (a === b || b === c || c === a) continue
      const triKey = canonicalTriKey(a, b, c)
      if (seenTris.has(triKey)) continue
      seenTris.add(triKey)
      faceLines.push(`f ${vertexOffset + a + 1} ${vertexOffset + b + 1} ${vertexOffset + c + 1}`)
    }

    if (faceLines.length === 0) continue

    lines.push(`o ${sanitizeObjName(part.name)}`)
    lines.push(...vertexLines)
    lines.push(...faceLines)
    vertexOffset += vertexLines.length
  }

  return new Blob([`${lines.join("\n")}\n`], { type: "text/plain;charset=utf-8" })
}

export function parseObjToParts(
  text: string,
  fallbackName: string,
  defaultColor = DEFAULT_OBJ_COLOR
): ImportedMeshPart[] {
  const vertices: Array<[number, number, number]> = []
  const vertexColors: Array<[number, number, number] | null> = []

  interface ObjGroupBucket {
    name: string
    positions: number[]
    linearColors: number[]
    hasAnyColor: boolean
    uniformHex: string | null
    isUniform: boolean
  }

  const buckets: ObjGroupBucket[] = []
  let current: ObjGroupBucket = {
    name: fallbackName,
    positions: [],
    linearColors: [],
    hasAnyColor: false,
    uniformHex: null,
    isUniform: true,
  }

  const flushCurrent = () => {
    if (current.positions.length > 0) {
      buckets.push(current)
    }
  }

  const defaultLinear = new THREE.Color().setStyle(defaultColor, THREE.SRGBColorSpace)
  const defaultHex = `#${defaultLinear.getHexString(THREE.SRGBColorSpace).toUpperCase()}`
  const tmpColor = new THREE.Color()

  const lines = text.split(/\r?\n/)
  for (let li = 0; li < lines.length; li++) {
    const trimmed = lines[li].trim()
    if (!trimmed || trimmed.startsWith("#")) continue

    const parts = trimmed.split(/\s+/)
    const cmd = parts[0]

    if (cmd === "o" || cmd === "g") {
      const nextName = parts.slice(1).join(" ").trim() || fallbackName
      if (current.positions.length > 0) {
        flushCurrent()
        current = {
          name: nextName,
          positions: [],
          linearColors: [],
          hasAnyColor: false,
          uniformHex: null,
          isUniform: true,
        }
      } else {
        current.name = nextName
      }
      continue
    }

    if (cmd === "v" && parts.length >= 4) {
      const x = Number(parts[1])
      const y = Number(parts[2])
      const z = Number(parts[3])
      vertices.push([
        Number.isFinite(x) ? x : 0,
        Number.isFinite(y) ? y : 0,
        Number.isFinite(z) ? z : 0,
      ])
      if (parts.length >= 7) {
        const r = Number(parts[4])
        const g = Number(parts[5])
        const b = Number(parts[6])
        if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
          vertexColors.push([
            Math.max(0, Math.min(1, r)),
            Math.max(0, Math.min(1, g)),
            Math.max(0, Math.min(1, b)),
          ])
        } else {
          vertexColors.push(null)
        }
      } else {
        vertexColors.push(null)
      }
      continue
    }

    if (cmd === "f" && parts.length >= 4) {
      const faceIndices: number[] = []
      const vLen = vertices.length
      for (let i = 1; i < parts.length; i++) {
        const vToken = parts[i].split("/")[0]
        const rawIdx = parseInt(vToken, 10)
        if (!Number.isInteger(rawIdx) || rawIdx === 0) continue
        const resolved = rawIdx < 0 ? vLen + rawIdx : rawIdx - 1
        if (resolved >= 0 && resolved < vLen) {
          faceIndices.push(resolved)
        }
      }
      if (faceIndices.length < 3) continue

      // Fan-triangulate triangles, quads, and n-gons
      for (let i = 1; i < faceIndices.length - 1; i++) {
        const tri = [faceIndices[0], faceIndices[i], faceIndices[i + 1]]
        for (let k = 0; k < 3; k++) {
          const vi = tri[k]
          const v = vertices[vi]
          current.positions.push(v[0], v[1], v[2])

          const vc = vertexColors[vi]
          if (!vc && !current.hasAnyColor) {
            continue
          }

          if (vc && !current.hasAnyColor) {
            current.hasAnyColor = true
            const priorVerts = current.positions.length / 3 - 1
            for (let p = 0; p < priorVerts; p++) {
              current.linearColors.push(defaultLinear.r, defaultLinear.g, defaultLinear.b)
            }
            if (priorVerts > 0) {
              current.uniformHex = defaultHex
            }
          }

          let hex = defaultHex
          if (vc) {
            tmpColor.setRGB(vc[0], vc[1], vc[2]).convertSRGBToLinear()
            hex = `#${tmpColor.getHexString(THREE.SRGBColorSpace).toUpperCase()}`
          } else {
            tmpColor.copy(defaultLinear)
          }

          if (current.uniformHex === null) {
            current.uniformHex = hex
          } else if (current.uniformHex !== hex) {
            current.isUniform = false
          }

          current.linearColors.push(tmpColor.r, tmpColor.g, tmpColor.b)
        }
      }
    }
  }

  flushCurrent()

  if (buckets.length === 0) {
    throw new Error("No mesh found in OBJ")
  }

  return buckets.map((bucket, idx) => {
    const geom = new THREE.BufferGeometry()
    geom.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(bucket.positions, 3)
    )
    const keepVertexColors = bucket.hasAnyColor && !bucket.isUniform
    if (keepVertexColors) {
      geom.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(bucket.linearColors, 3)
      )
    }
    geom.computeVertexNormals()
    const compacted = compactIndexedGeometry(geom, true)
    return {
      geometry: compacted,
      name: bucket.name || `${fallbackName} ${idx + 1}`,
      color: bucket.uniformHex ?? defaultHex,
    }
  })
}

export function parseObjToGeometry(
  text: string,
  fallbackName: string,
  defaultColor = DEFAULT_OBJ_COLOR
): THREE.BufferGeometry {
  const parts = parseObjToParts(text, fallbackName, defaultColor)
  if (parts.length === 1) {
    return parts[0].geometry
  }
  try {
    return mergeColoredGeometries(
      parts.map((p) => ({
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
