import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { exportObj, parseObjToParts } from "./objFormat"
import { checkMeshWatertight } from "../three/meshWatertight"

describe("objFormat round-trip & color support", () => {
  it("exports welded watertight multi-part OBJ with sRGB vertex colors and round-trips cleanly", async () => {
    const boxGeo = new THREE.BoxGeometry(20, 10, 4)
    const ringOuter = new THREE.Shape()
    ringOuter.absarc(0, 0, 6, 0, Math.PI * 2, false)
    const ringHole = new THREE.Path()
    ringHole.absarc(0, 0, 3, 0, Math.PI * 2, true)
    ringOuter.holes.push(ringHole)
    const ringGeo = new THREE.ExtrudeGeometry(ringOuter, {
      depth: 2,
      bevelEnabled: false,
      curveSegments: 10,
    })

    const blob = exportObj([
      { geometry: boxGeo, name: "Kostka", color: "#BFC5CE" },
      { geometry: ringGeo, name: "Tekst", color: "#2E8BC0" },
    ])
    const text = await blob.text()
    expect(text).toContain("o Kostka")
    expect(text).toContain("o Tekst")
    // Verify extended OBJ vertex color line format (v x y z r g b)
    expect(text).toMatch(/^v\s+[-0-9.]+\s+[-0-9.]+\s+[-0-9.]+\s+[0-9.]+\s+[0-9.]+\s+[0-9.]+$/m)

    const parts = parseObjToParts(text, "Fallback")
    expect(parts).toHaveLength(2)

    const kostka = parts.find((p) => p.name === "Kostka")!
    const tekst = parts.find((p) => p.name === "Tekst")!
    expect(kostka.color).toBe("#BFC5CE")
    expect(tekst.color).toBe("#2E8BC0")
    expect(kostka.geometry.getAttribute("color")).toBeUndefined()
    expect(tekst.geometry.getAttribute("color")).toBeUndefined()
    expect(checkMeshWatertight(kostka.geometry).isWatertight).toBe(true)
    expect(checkMeshWatertight(tekst.geometry).isWatertight).toBe(true)

    boxGeo.dispose()
    ringGeo.dispose()
    for (const p of parts) p.geometry.dispose()
  })

  it("preserves per-vertex colors on a multi-color single mesh across sRGB <-> linear", async () => {
    const geom = new THREE.BoxGeometry(10, 10, 10).toNonIndexed()
    const count = geom.getAttribute("position").count
    const colors = new Float32Array(count * 3)
    const colA = new THREE.Color("#E63946")
    const colB = new THREE.Color("#2E8BC0")
    for (let i = 0; i < count; i++) {
      const c = i < 6 ? colA : colB
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
    }
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3))

    const blob = exportObj([{ geometry: geom, name: "Multi", color: "#FFFFFF" }])
    const text = await blob.text()
    const parts = parseObjToParts(text, "Multi")
    expect(parts).toHaveLength(1)
    const colAttr = parts[0].geometry.getAttribute("color")
    expect(colAttr).toBeDefined()

    const seenHex = new Set<string>()
    const tmp = new THREE.Color()
    for (let i = 0; i < colAttr.count; i++) {
      tmp.setRGB(colAttr.getX(i), colAttr.getY(i), colAttr.getZ(i))
      seenHex.add(`#${tmp.getHexString(THREE.SRGBColorSpace).toUpperCase()}`)
    }
    expect(seenHex.has("#E63946")).toBe(true)
    expect(seenHex.has("#2E8BC0")).toBe(true)

    geom.dispose()
    parts[0].geometry.dispose()
  })

  it("parses quads, n-gons, negative indices, and v/vt/vn syntax", () => {
    const obj = [
      "o QuadShape",
      "v 0 0 0 1 0 0",
      "v 10 0 0 1 0 0",
      "v 10 10 0 1 0 0",
      "v 0 10 0 1 0 0",
      "v 5 5 5 1 0 0",
      "f 1/1/1 2/2/1 3/3/1 4/4/1",
      "f -5 -4 -1",
      "f 1 2 3 4 5",
    ].join("\n")
    const parts = parseObjToParts(obj, "QuadShape")
    expect(parts).toHaveLength(1)
    expect(parts[0].color).toBe("#FF0000")
    expect(parts[0].geometry.getAttribute("color")).toBeUndefined()
    // quad=2 tris + tri=1 + 5-gon=3 -> 6 tris total
    const triCount = parts[0].geometry.index
      ? parts[0].geometry.index.count / 3
      : parts[0].geometry.getAttribute("position").count / 3
    expect(triCount).toBe(6)
    parts[0].geometry.dispose()
  })
})
