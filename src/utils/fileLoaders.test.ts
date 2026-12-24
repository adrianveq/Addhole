import { describe, expect, it } from "vitest"
import { strFromU8, strToU8, zipSync } from "fflate"
import { unzip3mfSafe } from "./fileLoaders"
import { buildExportFilename } from "./projectFileActions"
import type { SceneObject } from "../types/editor"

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
})
