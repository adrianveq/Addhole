import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { strFromU8, strToU8, zipSync } from "fflate"
import { export3mf, unzip3mfSafe } from "./fileLoaders"
import { buildExportFilename } from "./projectFileActions"
import type { SceneObject } from "../types/editor"

function parseObjectMeshStats(xml: string, objectName: string) {
  const objRe = new RegExp(
    `<object id="(\\d+)" type="model" name="${objectName}"([^>]*)><mesh><vertices>([\\s\\S]*?)</vertices><triangles>([\\s\\S]*?)</triangles></mesh></object>`
  )
  const match = objRe.exec(xml)
  if (!match) return null
  const attrs = match[2]
  const verticesXml = match[3]
  const trianglesXml = match[4]
  const vertexMatches = [...verticesXml.matchAll(/<vertex x="[^"]+" y="[^"]+" z="[^"]+"\/>/g)]
  const triMatches = [...trianglesXml.matchAll(/<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"([^>]*)\/>/g)]

  const directed = new Map<string, number>()
  const addEdge = (u: number, v: number) => {
    const key = `${u}->${v}`
    directed.set(key, (directed.get(key) ?? 0) + 1)
  }
  for (const t of triMatches) {
    const a = Number(t[1])
    const b = Number(t[2])
    const c = Number(t[3])
    addEdge(a, b)
    addEdge(b, c)
    addEdge(c, a)
  }
  let openEdgeCount = 0
  for (const [key, count] of directed.entries()) {
    const [u, v] = key.split("->")
    const opp = directed.get(`${v}->${u}`) ?? 0
    if (opp !== count) openEdgeCount += Math.abs(count - opp)
  }
  return {
    attrs,
    vertexCount: vertexMatches.length,
    triCount: triMatches.length,
    triAttrs: triMatches.map((t) => t[4]),
    openEdgeCount,
  }
}

describe("fileLoaders & projectFileActions safety", () => {
  it("unzip3mfSafe extracts a valid small zip archive", () => {
    const zipped = zipSync({ "3D/3dmodel.model": strToU8("<model/>") })
    const out = unzip3mfSafe(zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer)
    expect(strFromU8(out["3D/3dmodel.model"])).toBe("<model/>")
  })

  it("unzip3mfSafe rejects archives exceeding 128 MB compressed cap", () => {
    const fakeLarge = { byteLength: 129 * 1024 * 1024 } as ArrayBuffer
    expect(() => unzip3mfSafe(fakeLarge)).toThrow(/too large/i)
  })

  it("unzip3mfSafe rejects archives with too many entries", () => {
    const entries: Record<string, Uint8Array> = {}
    for (let i = 0; i < 2005; i++) {
      entries[`f${i}.txt`] = new Uint8Array([65])
    }
    const zipped = zipSync(entries)
    const ab = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer
    expect(() => unzip3mfSafe(ab)).toThrow(/too many files/i)
  })

  it("buildExportFilename uses addhole_plate_all for full-plate export", () => {
    expect(buildExportFilename([], false, "stl")).toBe("addhole_plate_all.stl")
    expect(buildExportFilename([], false, "3mf")).toBe("addhole_plate_all.3mf")
    const obj = { name: "part.stl" } as SceneObject
    expect(buildExportFilename([obj], true, "stl")).toBe("part.stl")
    expect(buildExportFilename([obj, obj], true, "3mf")).toBe("part_selected.3mf")
  })

  it("export3mf welds vertices watertightly and assigns uniform object-level pid/pindex", async () => {
    const boxGeo = new THREE.BoxGeometry(20, 10, 5)
    const boxMesh = new THREE.Mesh(
      boxGeo,
      new THREE.MeshStandardMaterial({ color: "#BFC5CE" })
    )

    const outer = new THREE.Shape()
    outer.absarc(0, 0, 10, 0, Math.PI * 2, false)
    const hole = new THREE.Path()
    hole.absarc(0, 0, 5, 0, Math.PI * 2, true)
    outer.holes.push(hole)
    const ringGeo = new THREE.ExtrudeGeometry(outer, {
      depth: 2.5,
      bevelEnabled: false,
      curveSegments: 12,
    })
    const ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshStandardMaterial({ color: "#2E8BC0" })
    )

    const blob = export3mf([
      { mesh: boxMesh, name: "Kostka" },
      { mesh: ringMesh, name: "Tekst" },
    ])
    const ab = await blob.arrayBuffer()
    const files = unzip3mfSafe(ab)
    const xml = strFromU8(files["3D/3dmodel.model"])

    expect(xml).toContain('<base name="#BFC5CE" displaycolor="#BFC5CE"/>')
    expect(xml).toContain('<base name="#2E8BC0" displaycolor="#2E8BC0"/>')

    const kostka = parseObjectMeshStats(xml, "Kostka")
    const tekst = parseObjectMeshStats(xml, "Tekst")
    expect(kostka).not.toBeNull()
    expect(tekst).not.toBeNull()

    expect(kostka!.attrs).toContain('pid="1" pindex="0"')
    expect(tekst!.attrs).toContain('pid="1" pindex="1"')

    // Zero per-triangle painting attributes on uniform-color parts
    expect(kostka!.triAttrs.every((a) => !a.includes("pid=") && !a.includes("p1="))).toBe(true)
    expect(tekst!.triAttrs.every((a) => !a.includes("pid=") && !a.includes("p1="))).toBe(true)

    // Welded and watertight (0 open edges)
    expect(kostka!.vertexCount).toBeLessThan(kostka!.triCount * 3)
    expect(kostka!.openEdgeCount).toBe(0)
    expect(tekst!.vertexCount).toBeLessThan(tekst!.triCount * 3)
    expect(tekst!.openEdgeCount).toBe(0)

    boxGeo.dispose()
    ringGeo.dispose()
    ;(boxMesh.material as THREE.Material).dispose()
    ;(ringMesh.material as THREE.Material).dispose()
  })

  it("export3mf writes dominant color on object and explicit p1/p2/p3 only on non-dominant triangles", async () => {
    const geom = new THREE.BoxGeometry(10, 10, 10).toNonIndexed()
    const count = geom.getAttribute("position").count
    const colors = new Float32Array(count * 3)
    const dominantCol = new THREE.Color("#BFC5CE")
    const accentCol = new THREE.Color("#2E8BC0")
    for (let i = 0; i < count; i++) {
      const col = i < 6 ? accentCol : dominantCol
      colors[i * 3] = col.r
      colors[i * 3 + 1] = col.g
      colors[i * 3 + 2] = col.b
    }
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3))
    const mesh = new THREE.Mesh(geom, new THREE.MeshStandardMaterial({ color: "#FFFFFF" }))

    const blob = export3mf([{ mesh, name: "Multi" }])
    const files = unzip3mfSafe(await blob.arrayBuffer())
    const xml = strFromU8(files["3D/3dmodel.model"])

    const stats = parseObjectMeshStats(xml, "Multi")
    expect(stats).not.toBeNull()
    expect(stats!.openEdgeCount).toBe(0)
    // Accent is encountered first (index 0), dominant second (index 1)
    expect(stats!.attrs).toContain('pid="1" pindex="1"')

    const paintedTris = stats!.triAttrs.filter((a) => a.includes("pid="))
    const plainTris = stats!.triAttrs.filter((a) => !a.includes("pid="))
    expect(paintedTris.length).toBe(2)
    expect(plainTris.length).toBe(10)
    expect(paintedTris.every((a) => a.includes('pid="1" p1="0" p2="0" p3="0"'))).toBe(true)

    geom.dispose()
    ;(mesh.material as THREE.Material).dispose()
  })
})
