import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { strFromU8, strToU8, zipSync } from "fflate"
import {
  decodeTrianglePaintExtruder,
  export3mf,
  parse3mfToParts,
  unzip3mfSafe,
} from "./threemfFormat"
import { checkMeshWatertight } from "../three/meshWatertight"

function buildBoxXml(id: string, name: string, dx = 10, dy = 10, dz = 10, triExtra = "") {
  const g = new THREE.BoxGeometry(dx, dy, dz)
  const pos = g.getAttribute("position")
  const idx = g.getIndex()!
  const verts: string[] = []
  for (let i = 0; i < pos.count; i++) {
    verts.push(`<vertex x="${pos.getX(i)}" y="${pos.getY(i)}" z="${pos.getZ(i)}"/>`)
  }
  const tris: string[] = []
  for (let t = 0; t < idx.count; t += 3) {
    const extra = typeof triExtra === "string" ? triExtra : ""
    tris.push(`<triangle v1="${idx.getX(t)}" v2="${idx.getX(t + 1)}" v3="${idx.getX(t + 2)}"${extra}/>`)
  }
  g.dispose()
  return `<object id="${id}" type="model" name="${name}"><mesh><vertices>${verts.join("")}</vertices><triangles>${tris.join("")}</triangles></mesh></object>`
}

describe("threemfFormat round-trip & slicer compatibility", () => {
  it("decodeTrianglePaintExtruder handles unpainted, direct, escaped, subdivided, and malformed inputs", () => {
    expect(decodeTrianglePaintExtruder("")).toBe(0)
    expect(decodeTrianglePaintExtruder(null)).toBe(0)
    expect(decodeTrianglePaintExtruder("not-hex")).toBe(0)
    expect(decodeTrianglePaintExtruder("0")).toBe(0)
    expect(decodeTrianglePaintExtruder("4")).toBe(1)
    expect(decodeTrianglePaintExtruder("8")).toBe(2)
    expect(decodeTrianglePaintExtruder("0C")).toBe(3)
    expect(decodeTrianglePaintExtruder("1C")).toBe(4)
    expect(decodeTrianglePaintExtruder("2C")).toBe(5)
    expect(decodeTrianglePaintExtruder("7C")).toBe(10)
    // Split 1 side -> 2 children: both slot 1
    expect(decodeTrianglePaintExtruder("441")).toBe(1)
    // Split 1 side -> 2 children: slot 1 & slot 2 (returns a non-zero slot)
    expect([1, 2]).toContain(decodeTrianglePaintExtruder("841"))
    // Truncated escape code must fail safely to 0
    expect(decodeTrianglePaintExtruder("C")).toBe(0)
  })

  it("round-trips AddHole grouped assembly with components, watertight meshes, and uniform object colors", async () => {
    const baseGeo = new THREE.BoxGeometry(40, 20, 4)
    const baseMesh = new THREE.Mesh(
      baseGeo,
      new THREE.MeshStandardMaterial({ color: "#BFC5CE" })
    )
    baseMesh.position.set(0, 0, 2)

    const outer = new THREE.Shape()
    outer.absarc(0, 0, 8, 0, Math.PI * 2, false)
    const hole = new THREE.Path()
    hole.absarc(0, 0, 4, 0, Math.PI * 2, true)
    outer.holes.push(hole)
    const textGeo = new THREE.ExtrudeGeometry(outer, {
      depth: 2.5,
      bevelEnabled: false,
      curveSegments: 12,
    })
    const textMesh = new THREE.Mesh(
      textGeo,
      new THREE.MeshStandardMaterial({ color: "#2E8BC0" })
    )
    textMesh.position.set(0, 0, 3.2)

    const blob = export3mf([
      { mesh: baseMesh, name: "Kostka", groupId: "grp1", groupName: "Group 2" },
      { mesh: textMesh, name: "Tekst", groupId: "grp1", groupName: "Group 2" },
    ])
    const buf = await blob.arrayBuffer()
    const zip = unzip3mfSafe(buf)
    const xml = strFromU8(zip["3D/3dmodel.model"])

    // Verify composite assembly <components> wrapper and single build item
    expect(xml).toContain('<object id="4" type="model" name="Group 2"><components><component objectid="2"/><component objectid="3"/></components></object>')
    expect(xml).toContain('<build><item objectid="4"/></build>')
    expect(xml).toContain('pid="1" pindex="0"')
    expect(xml).toContain('pid="1" pindex="1"')
    expect(xml).not.toMatch(/<triangle[^>]*\bpid=/)

    const { parts, rootName } = await parse3mfToParts(buf)
    expect(rootName).toBe("Group 2")
    expect(parts).toHaveLength(2)

    const kostka = parts.find((p) => p.name === "Kostka")!
    const tekst = parts.find((p) => p.name === "Tekst")!
    expect(kostka.color).toBe("#BFC5CE")
    expect(tekst.color).toBe("#2E8BC0")
    // Uniform-color parts must NOT carry a redundant vertex color attribute
    expect(kostka.geometry.getAttribute("color")).toBeUndefined()
    expect(tekst.geometry.getAttribute("color")).toBeUndefined()

    // Exact relative Z offset preserved
    kostka.geometry.computeBoundingBox()
    tekst.geometry.computeBoundingBox()
    expect(kostka.geometry.boundingBox!.min.z).toBeCloseTo(0, 4)
    expect(tekst.geometry.boundingBox!.min.z).toBeCloseTo(3.2, 4)

    // Both imported meshes are watertight
    expect(checkMeshWatertight(kostka.geometry).isWatertight).toBe(true)
    expect(checkMeshWatertight(tekst.geometry).isWatertight).toBe(true)

    baseGeo.dispose()
    textGeo.dispose()
    ;(baseMesh.material as THREE.Material).dispose()
    ;(textMesh.material as THREE.Material).dispose()
    for (const p of parts) p.geometry.dispose()
  })

  it("imports Bambu Studio / OrcaSlicer Production Extension 3MF with model_settings, filament_colour, negative_part, and paint_color", async () => {
    const subModelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    ${buildBoxXml("1", "Body")}
    ${buildBoxXml("2", "PaintedLabel", 6, 6, 2, ' paint_color="0C"')}
    ${buildBoxXml("3", "CutoutHole", 4, 4, 12)}
    ${buildBoxXml("4", "SupportBlocker", 2, 2, 2)}
  </resources>
</model>`

    const rootModelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
  <resources>
    <object id="10" type="model" name="Keychain">
      <components>
        <component p:path="/3D/Objects/object_1.model" objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 5"/>
        <component p:path="/3D/Objects/object_1.model" objectid="2" transform="1 0 0 0 1 0 0 0 1 0 0 11"/>
        <component p:path="/3D/Objects/object_1.model" objectid="3" transform="1 0 0 0 1 0 0 0 1 8 0 5"/>
        <component p:path="/3D/Objects/object_1.model" objectid="4" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
      </components>
    </object>
  </resources>
  <build>
    <item objectid="10" transform="1 0 0 0 1 0 0 0 1 10 20 0"/>
  </build>
</model>`

    const projectSettings = JSON.stringify({
      filament_colour: ["#111111", "#E63946", "#2E8BC0"],
    })

    const modelSettings = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="10">
    <metadata key="name" value="Keychain Assembly"/>
    <metadata key="extruder" value="2"/>
    <part id="1" subtype="normal_part">
      <metadata key="name" value="Base Plate"/>
      <metadata key="extruder" value="2"/>
    </part>
    <part id="2" subtype="normal_part">
      <metadata key="name" value="Logo"/>
      <metadata key="extruder" value="2"/>
    </part>
    <part id="3" subtype="negative_part">
      <metadata key="name" value="Ring Hole"/>
    </part>
    <part id="4" subtype="support_blocker">
      <metadata key="name" value="Blocker"/>
    </part>
  </object>
</config>`

    const archive = zipSync({
      "_rels/.rels": strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`
      ),
      "3D/3dmodel.model": strToU8(rootModelXml),
      "3D/Objects/object_1.model": strToU8(subModelXml),
      "Metadata/project_settings.config": strToU8(projectSettings),
      "Metadata/model_settings.config": strToU8(modelSettings),
    })

    const ab = archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength) as ArrayBuffer
    const { parts, rootName } = await parse3mfToParts(ab)
    expect(rootName).toBe("Keychain Assembly")
    // Support blocker skipped -> 3 parts (Base Plate, Logo, Ring Hole)
    expect(parts).toHaveLength(3)

    const base = parts.find((p) => p.name === "Base Plate")!
    const logo = parts.find((p) => p.name === "Logo")!
    const hole = parts.find((p) => p.name === "Ring Hole")!

    expect(base.color).toBe("#E63946") // extruder 2
    expect(logo.color).toBe("#2E8BC0") // paint_color="0C" -> slot 3 overrides extruder 2
    expect(hole.isHole).toBe(true)

    // Verify combined item + component transform (10, 20, 5)
    base.geometry.computeBoundingBox()
    const center = base.geometry.boundingBox!.getCenter(new THREE.Vector3())
    expect(center.x).toBeCloseTo(10, 3)
    expect(center.y).toBeCloseTo(20, 3)
    expect(center.z).toBeCloseTo(5, 3)

    for (const p of parts) p.geometry.dispose()
  })

  it("imports PrusaSlicer 3MF with Slic3r_PE.config, volume ranges, and mmu_segmentation", async () => {
    const g = new THREE.BoxGeometry(10, 10, 10)
    const pos = g.getAttribute("position")
    const idx = g.getIndex()!
    const verts: string[] = []
    for (let i = 0; i < pos.count; i++) {
      verts.push(`<vertex x="${pos.getX(i)}" y="${pos.getY(i)}" z="${pos.getZ(i)}"/>`)
    }
    const tris: string[] = []
    for (let t = 0; t < idx.count; t += 3) {
      const ti = t / 3
      const attr = ti === 0 ? ' slic3rpe:mmu_segmentation="8"' : ""
      tris.push(`<triangle v1="${idx.getX(t)}" v2="${idx.getX(t + 1)}" v3="${idx.getX(t + 2)}"${attr}/>`)
    }
    g.dispose()

    const rootXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06">
  <resources>
    <object id="1" type="model" name="PrusaPart">
      <mesh><vertices>${verts.join("")}</vertices><triangles>${tris.join("")}</triangles></mesh>
    </object>
  </resources>
  <build><item objectid="1"/></build>
</model>`

    const prusaCfg = `extruder_colour = #FF5500;#00AAFF;#33CC33\n`
    const prusaModelCfg = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="1">
    <metadata key="name" value="PrusaBox"/>
    <volume firstid="0" lastid="11">
      <metadata key="extruder" value="3"/>
    </volume>
  </object>
</config>`

    const archive = zipSync({
      "3D/3dmodel.model": strToU8(rootXml),
      "Metadata/Slic3r_PE.config": strToU8(prusaCfg),
      "Metadata/Slic3r_PE_model.config": strToU8(prusaModelCfg),
    })
    const ab = archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength) as ArrayBuffer
    const { parts } = await parse3mfToParts(ab)
    expect(parts).toHaveLength(1)
    expect(parts[0].name).toBe("PrusaBox")
    // Triangle 0 uses mmu_segmentation="8" (slot 2 -> #00AAFF), rest use volume extruder 3 (#33CC33)
    const colorAttr = parts[0].geometry.getAttribute("color")
    expect(colorAttr).toBeDefined()
    for (const p of parts) p.geometry.dispose()
  })
})
