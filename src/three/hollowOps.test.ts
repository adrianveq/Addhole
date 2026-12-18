import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { SceneObject } from "../types/editor"
import { applyHollowModifier, bakeHollowModifier } from "./hollowOps"

function makeBoxObject(overrides: Partial<SceneObject> = {}): SceneObject {
  const geometry = new THREE.BoxGeometry(20, 20, 20)
  geometry.computeBoundingBox()
  return {
    id: "box-1",
    name: "Box",
    color: "#38bdf8",
    opacity: 1,
    isHole: false,
    type: "mesh",
    parentId: null,
    partCount: 1,
    visible: true,
    geometry,
    baseDim: { x: 2, y: 2, z: 2 },
    scale: { sx: 1, sy: 1, sz: 1 },
    pos: { x: 0, y: 0, z: 0 },
    rot: { x: 0, y: 0, z: 0 },
    ...overrides,
  }
}

describe("hollowOps smoke tests", () => {
  it("refuses to hollow an assembly", () => {
    const obj = makeBoxObject({ isAssembly: true })
    const res = applyHollowModifier(obj, 2, false, false)
    expect(res.wallThicknessMm).toBe(0)
    expect(res.error).toBeTruthy()
    obj.geometry.dispose()
  })

  it("clears hollow modifier when wall thickness is near zero", () => {
    const base = new THREE.BoxGeometry(20, 20, 20)
    const obj = makeBoxObject({
      hollowBaseGeometry: base,
      hollowMm: 2,
      hollowOpenTop: true,
    })
    const res = applyHollowModifier(obj, 0, true, false)
    expect(res.wallThicknessMm).toBe(0)
    expect(res.object.hollowMm).toBeUndefined()
    expect(res.object.hollowBaseGeometry).toBeUndefined()
    expect(res.object.geometry).toBe(base)
    base.dispose()
  })

  it("bakes hollow modifier fields while keeping geometry intact", () => {
    const base = new THREE.BoxGeometry(20, 20, 20)
    const obj = makeBoxObject({
      hollowBaseGeometry: base,
      hollowMm: 2,
      hollowOpenTop: true,
    })
    const baked = bakeHollowModifier(obj)
    expect(baked.hollowMm).toBeUndefined()
    expect(baked.hollowBaseGeometry).toBeUndefined()
    expect(baked.geometry).toBe(obj.geometry)
    expect(baked.baseDim.x).toBeGreaterThan(0)
    base.dispose()
    obj.geometry.dispose()
  })
})
