import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { strFromU8, strToU8, zipSync } from "fflate"
import { export3mf, parse3mfToParts, unzip3mfSafe } from "./threemfFormat"
import { checkMeshWatertight } from "../three/meshWatertight"

function buildBoxXml(id: string, name: string, dx = 10, dy = 10, dz = 10) {
  const g = new THREE.BoxGeometry(dx, dy, dz)
  const pos = g.getAttribute("position")
  const idx = g.getIndex()!
  const verts: string[] = []
  for (let i = 0; i < pos.count; i++) {
    verts.push(`<vertex x="${pos.getX(i)}" y="${pos.getY(i)}" z="${pos.getZ(i)}"/>`)
  }
  const tris: string[] = []
  for (let t = 0; t < idx.count; t += 3) {
    tris.push(`<triangle v1="${idx.getX(t)}" v2="${idx.getX(t + 1)}" v3="${idx.getX(t + 2)}"/>`)
  }
  g.dispose()
  return `<object id="${id}" type="model" name="${name}"><mesh><vertices>${verts.join("")}</vertices><triangles>${tris.join("")}</triangles></mesh></object>`
}

describe("threemfFormat round-trip & Bambu/Orca compatibility", () => {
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
    expect(kostka.geometry.getAttribute("color")).toBeUndefined()
    expect(tekst.geometry.getAttribute("color")).toBeUndefined()

    kostka.geometry.computeBoundingBox()
    tekst.geometry.computeBoundingBox()
    expect(kostka.geometry.boundingBox!.min.z).toBeCloseTo(0, 4)
    expect(tekst.geometry.boundingBox!.min.z).toBeCloseTo(3.2, 4)

    expect(checkMeshWatertight(kostka.geometry).isWatertight).toBe(true)
    expect(checkMeshWatertight(tekst.geometry).isWatertight).toBe(true)

    baseGeo.dispose()
    textGeo.dispose()
    ;(baseMesh.material as THREE.Material).dispose()
    ;(textMesh.material as THREE.Material).dispose()
    for (const p of parts) p.geometry.dispose()
  })

  it("round-trips multi-color per-triangle (p1/p2/p3) 3MF meshes with vertex colors preserved", async () => {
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

    const buf = await export3mf([{ mesh, name: "Multi" }]).arrayBuffer()
    const { parts } = await parse3mfToParts(buf)
    expect(parts).toHaveLength(1)

    const colorAttr = parts[0].geometry.getAttribute("color")
    expect(colorAttr).toBeDefined()
    const uniqueHex = new Set<string>()
    const tmp = new THREE.Color()
    for (let i = 0; i < colorAttr.count; i++) {
      tmp.setRGB(colorAttr.getX(i), colorAttr.getY(i), colorAttr.getZ(i))
      uniqueHex.add(`#${tmp.getHexString(THREE.SRGBColorSpace).toUpperCase()}`)
    }
    expect(uniqueHex.has("#BFC5CE")).toBe(true)
    expect(uniqueHex.has("#2E8BC0")).toBe(true)
    expect(checkMeshWatertight(parts[0].geometry).isWatertight).toBe(true)

    geom.dispose()
    ;(mesh.material as THREE.Material).dispose()
    for (const p of parts) p.geometry.dispose()
  })

  it("imports Bambu Studio / OrcaSlicer Production Extension 3MF with model_settings, filament_colour, and negative_part", async () => {
    const subModelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    ${buildBoxXml("1", "Body")}
    ${buildBoxXml("2", "Label", 6, 6, 2)}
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
      <metadata key="extruder" value="3"/>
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
    expect(parts).toHaveLength(3)

    const base = parts.find((p) => p.name === "Base Plate")!
    const logo = parts.find((p) => p.name === "Logo")!
    const hole = parts.find((p) => p.name === "Ring Hole")!

    expect(base.color).toBe("#E63946")
    expect(logo.color).toBe("#2E8BC0")
    expect(hole.isHole).toBe(true)

    base.geometry.computeBoundingBox()
    const center = base.geometry.boundingBox!.getCenter(new THREE.Vector3())
    expect(center.x).toBeCloseTo(10, 3)
    expect(center.y).toBeCloseTo(20, 3)
    expect(center.z).toBeCloseTo(5, 3)

    for (const p of parts) p.geometry.dispose()
  })

  it("does not leak assembly partMeta into siblings and preserves child names when IDs collide", async () => {
    const subModelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    ${buildBoxXml("1", "BaseMesh", 12, 12, 4)}
    ${buildBoxXml("2", "HoleMesh", 4, 4, 8)}
  </resources>
</model>`

    const rootModelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06">
  <resources>
    <object id="2" type="model" name="RootObj">
      <components>
        <component p:path="/3D/Objects/object_1.model" objectid="1"/>
        <component p:path="/3D/Objects/object_1.model" objectid="2"/>
      </components>
    </object>
  </resources>
  <build><item objectid="2"/></build>
</model>`

    const projectSettings = JSON.stringify({
      filament_colour: ["#10B981", "#EF4444"],
    })

    const modelSettings = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="2">
    <metadata key="name" value="AssemblyRoot"/>
    <part id="1" subtype="normal_part">
      <metadata key="extruder" value="1"/>
    </part>
    <part id="2" subtype="negative_part">
      <metadata key="extruder" value="2"/>
    </part>
  </object>
</config>`

    const archive = zipSync({
      "3D/3dmodel.model": strToU8(rootModelXml),
      "3D/Objects/object_1.model": strToU8(subModelXml),
      "Metadata/project_settings.config": strToU8(projectSettings),
      "Metadata/model_settings.config": strToU8(modelSettings),
    })
    const ab = archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength) as ArrayBuffer
    const { parts, rootName } = await parse3mfToParts(ab)
    expect(rootName).toBe("AssemblyRoot")
    expect(parts).toHaveLength(2)

    const base = parts.find((p) => p.name === "BaseMesh")
    const hole = parts.find((p) => p.name === "HoleMesh")
    expect(base).toBeDefined()
    expect(hole).toBeDefined()
    expect(base!.isHole).toBeFalsy()
    expect(base!.color).toBe("#10B981")
    expect(hole!.isHole).toBe(true)
    expect(hole!.color).toBe("#EF4444")

    for (const p of parts) p.geometry.dispose()
  })

  it("prioritizes Bambu extruder recolor over stale basematerials and falls back to filament 1", async () => {
    const rootModelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    <basematerials id="1">
      <base name="StaleGray" displaycolor="#CCCCCC"/>
    </basematerials>
    ${buildBoxXml("2", "RecoloredPart", 10, 10, 10).replace('name="RecoloredPart"', 'name="RecoloredPart" pid="1" pindex="0"')}
    ${buildBoxXml("3", "DefaultSlotPart", 8, 8, 8)}
  </resources>
  <build>
    <item objectid="2"/>
    <item objectid="3" transform="1 0 0 0 1 0 0 0 1 20 0 0"/>
  </build>
</model>`

    const projectSettings = JSON.stringify({
      filament_colour: ["#112233", "#FF00AA"],
    })

    const modelSettings = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="2">
    <metadata key="extruder" value="2"/>
  </object>
  <object id="3">
    <metadata key="name" value="DefaultSlotPart"/>
  </object>
</config>`

    const archive = zipSync({
      "3D/3dmodel.model": strToU8(rootModelXml),
      "Metadata/project_settings.config": strToU8(projectSettings),
      "Metadata/model_settings.config": strToU8(modelSettings),
    })
    const ab = archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength) as ArrayBuffer
    const { parts } = await parse3mfToParts(ab)
    expect(parts).toHaveLength(2)

    const recolored = parts.find((p) => p.name === "RecoloredPart")!
    const fallback = parts.find((p) => p.name === "DefaultSlotPart")!
    expect(recolored.color).toBe("#FF00AA")
    expect(fallback.color).toBe("#112233")
    expect(recolored.geometry.getAttribute("color")).toBeUndefined()
    expect(fallback.geometry.getAttribute("color")).toBeUndefined()

    for (const p of parts) p.geometry.dispose()
  })

  it("parses a 3MF whose _rels/.rels root model lives outside the 3D/ directory", async () => {
    const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <resources>
    ${buildBoxXml("1", "OutsideBox", 10, 10, 10)}
  </resources>
  <build>
    <item objectid="1"/>
  </build>
</model>`
    const archive = zipSync({
      "_rels/.rels": strToU8(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Target="/models/custom.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`
      ),
      "models/custom.model": strToU8(modelXml),
    })
    const ab = archive.buffer.slice(archive.byteOffset, archive.byteOffset + archive.byteLength) as ArrayBuffer
    const { parts } = await parse3mfToParts(ab)
    expect(parts).toHaveLength(1)
    expect(parts[0].name).toBe("OutsideBox")
    parts[0].geometry.dispose()
  })
})
