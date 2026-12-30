import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { buildGlbExportScene, parseGlbToParts } from "./glbFormat"

function buildMinimalGlb(): ArrayBuffer {
  // Single triangle in object space for two meshes:
  // Mesh 0: uniform blue via pbrMetallicRoughness.baseColorFactor
  // Mesh 1: multi-color via COLOR_0 translated to (10, 20, 30)
  const positions = new Float32Array([
    0, 0, 0,
    10, 0, 0,
    0, 10, 0,
  ])
  const colors = new Float32Array([
    1, 0, 0,
    0, 1, 0,
    0, 0, 1,
  ])
  const posBytes = new Uint8Array(positions.buffer)
  const colBytes = new Uint8Array(colors.buffer)
  const binLen = posBytes.byteLength + colBytes.byteLength
  const binBuf = new Uint8Array(binLen)
  binBuf.set(posBytes, 0)
  binBuf.set(colBytes, posBytes.byteLength)

  const blue = new THREE.Color().setStyle("#2E8BC0", THREE.SRGBColorSpace)

  const gltfJson = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [
      { name: "SolidBlue", mesh: 0 },
      { name: "MultiColor", mesh: 1, translation: [10, 20, 30] },
    ],
    materials: [
      {
        name: "BlueMat",
        pbrMetallicRoughness: {
          baseColorFactor: [blue.r, blue.g, blue.b, 1],
          metallicFactor: 0,
          roughnessFactor: 0.6,
        },
      },
      {
        name: "WhiteMat",
        pbrMetallicRoughness: {
          baseColorFactor: [1, 1, 1, 1],
          metallicFactor: 0,
          roughnessFactor: 0.6,
        },
      },
    ],
    meshes: [
      {
        name: "SolidBlue",
        primitives: [{ attributes: { POSITION: 0 }, material: 0 }],
      },
      {
        name: "MultiColor",
        primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, material: 1 }],
      },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [10, 10, 0],
      },
      {
        bufferView: 1,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 1],
      },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: posBytes.byteLength },
      { buffer: 0, byteOffset: posBytes.byteLength, byteLength: colBytes.byteLength },
    ],
    buffers: [{ byteLength: binLen }],
  }

  const encoder = new TextEncoder()
  const jsonRaw = encoder.encode(JSON.stringify(gltfJson))
  const jsonPad = (4 - (jsonRaw.byteLength % 4)) % 4
  const jsonChunkLen = jsonRaw.byteLength + jsonPad
  const binPad = (4 - (binBuf.byteLength % 4)) % 4
  const binChunkLen = binBuf.byteLength + binPad

  const totalLen = 12 + 8 + jsonChunkLen + 8 + binChunkLen
  const out = new ArrayBuffer(totalLen)
  const view = new DataView(out)
  const bytes = new Uint8Array(out)

  // Header
  view.setUint32(0, 0x46546c67, true) // "glTF"
  view.setUint32(4, 2, true)
  view.setUint32(8, totalLen, true)

  // JSON chunk
  let off = 12
  view.setUint32(off, jsonChunkLen, true)
  view.setUint32(off + 4, 0x4e4f534a, true) // "JSON"
  bytes.set(jsonRaw, off + 8)
  for (let i = 0; i < jsonPad; i++) bytes[off + 8 + jsonRaw.byteLength + i] = 0x20
  off += 8 + jsonChunkLen

  // BIN chunk
  view.setUint32(off, binChunkLen, true)
  view.setUint32(off + 4, 0x004e4942, true) // "BIN\0"
  bytes.set(binBuf, off + 8)

  return out
}

describe("glbFormat", () => {
  it("buildGlbExportScene disables tinting on vertex-colored meshes and keeps base color on uniform meshes", () => {
    const gUniform = new THREE.BoxGeometry(2, 2, 2)
    const gMulti = new THREE.BoxGeometry(2, 2, 2)
    const count = gMulti.getAttribute("position").count
    gMulti.setAttribute("color", new THREE.BufferAttribute(new Float32Array(count * 3).fill(0.5), 3))

    const { group, materials } = buildGlbExportScene([
      { geometry: gUniform, name: "Uniform", color: "#2E8BC0" },
      { geometry: gMulti, name: "Multi", color: "#2E8BC0" },
    ])

    expect(group.children).toHaveLength(2)
    expect(materials[0].vertexColors).toBe(false)
    expect(`#${materials[0].color.getHexString(THREE.SRGBColorSpace).toUpperCase()}`).toBe("#2E8BC0")
    expect(materials[1].vertexColors).toBe(true)
    expect(`#${materials[1].color.getHexString(THREE.SRGBColorSpace).toUpperCase()}`).toBe("#FFFFFF")

    gUniform.dispose()
    gMulti.dispose()
    for (const m of materials) m.dispose()
  })

  it("parseGlbToParts extracts uniform baseColorFactor without redundant color attr and preserves COLOR_0 multi-color meshes", async () => {
    const glb = buildMinimalGlb()
    const parts = await parseGlbToParts(glb, "Model")
    expect(parts).toHaveLength(2)

    const blue = parts.find((p) => p.name === "SolidBlue")!
    const multi = parts.find((p) => p.name === "MultiColor")!
    expect(blue).toBeDefined()
    expect(multi).toBeDefined()

    expect(blue.color).toBe("#2E8BC0")
    expect(blue.geometry.getAttribute("color")).toBeUndefined()

    expect(multi.geometry.getAttribute("color")).toBeDefined()
    multi.geometry.computeBoundingBox()
    expect(multi.geometry.boundingBox!.min.x).toBeCloseTo(10, 3)
    expect(multi.geometry.boundingBox!.min.y).toBeCloseTo(20, 3)
    expect(multi.geometry.boundingBox!.min.z).toBeCloseTo(30, 3)

    for (const p of parts) p.geometry.dispose()
  })
})
