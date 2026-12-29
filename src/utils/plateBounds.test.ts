import * as THREE from "three"
import { describe, expect, it } from "vitest"
import { SceneObject } from "../types/editor"
import {
  isObjectOutsidePlate,
  partitionObjectsByPlate,
} from "./plateBounds"

function makeBoxObj(
  id: string,
  pos: { x: number; y: number; z: number },
  size = 10,
  parentId?: string
): SceneObject {
  return {
    id,
    name: id,
    type: "mesh",
    parentId,
    color: "#ffffff",
    isHole: false,
    visible: true,
    partCount: 1,
    geometry: new THREE.BoxGeometry(size, size, size),
    baseDim: { x: size, y: size, z: size },
    scale: { sx: 1, sy: 1, sz: 1 },
    pos,
    rot: { x: 0, y: 0, z: 0 },
  }
}

describe("plateBounds", () => {
  it("treats objects centered on or overlapping the plate as on plate", () => {
    // 20 cm x 20 cm plate -> X/Y in [-100, 100] mm (pos is in cm)
    const center = makeBoxObj("center", { x: 0, y: 0, z: 1 }, 20)
    const edgeOverlap = makeBoxObj("edge", { x: 10.4, y: 0, z: 0.5 }, 10)
    const all = [center, edgeOverlap]
    expect(isObjectOutsidePlate(all, center, 20, 20)).toBe(false)
    expect(isObjectOutsidePlate(all, edgeOverlap, 20, 20)).toBe(false)
  })

  it("treats objects completely beyond plate edges as outside", () => {
    const outsideX = makeBoxObj("outX", { x: 12, y: 0, z: 0.5 }, 10)
    const outsideNegY = makeBoxObj("outNegY", { x: 0, y: -11.5, z: 0.5 }, 10)
    const all = [outsideX, outsideNegY]
    expect(isObjectOutsidePlate(all, outsideX, 20, 20)).toBe(true)
    expect(isObjectOutsidePlate(all, outsideNegY, 20, 20)).toBe(true)
  })

  it("handles rectangular plates accurately", () => {
    // 20 cm x 10 cm plate -> X in [-100, 100] mm, Y in [-50, 50] mm
    const objX = makeBoxObj("objX", { x: 8, y: 0, z: 0.5 }, 10)
    const objY = makeBoxObj("objY", { x: 0, y: 8, z: 0.5 }, 10)
    const all = [objX, objY]
    expect(isObjectOutsidePlate(all, objX, 20, 10)).toBe(false)
    expect(isObjectOutsidePlate(all, objY, 20, 10)).toBe(true)
  })

  it("uses descendant meshes for assemblies and keeps empty assemblies on plate", () => {
    const emptyAsm: SceneObject = {
      ...makeBoxObj("emptyAsm", { x: 50, y: 50, z: 0 }, 0.01),
      isAssembly: true,
    }
    const asm: SceneObject = {
      ...makeBoxObj("asm", { x: 0, y: 0, z: 0 }, 0.01),
      isAssembly: true,
    }
    const child = makeBoxObj("child", { x: 15, y: 0, z: 0.5 }, 10, "asm")
    const all = [emptyAsm, asm, child]
    expect(isObjectOutsidePlate(all, emptyAsm, 20, 20)).toBe(false)
    expect(isObjectOutsidePlate(all, asm, 20, 20)).toBe(true)
  })

  it("partitions visible objects preserving order", () => {
    const a = makeBoxObj("a", { x: 0, y: 0, z: 0.5 })
    const b = makeBoxObj("b", { x: 15, y: 0, z: 0.5 })
    const c = makeBoxObj("c", { x: -2, y: 1, z: 0.5 })
    const d = makeBoxObj("d", { x: -15, y: 0, z: 0.5 })
    const result = partitionObjectsByPlate([a, b, c, d], [a, b, c, d], 20, 20)
    expect(result.onPlate.map((o) => o.id)).toEqual(["a", "c"])
    expect(result.outside.map((o) => o.id)).toEqual(["b", "d"])
  })
})
