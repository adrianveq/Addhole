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

  it("refuses to hollow a non-manifold mesh instead of producing a broken shell", () => {
    const box = new THREE.BoxGeometry(20, 20, 20).toNonIndexed()
    const pos = box.getAttribute("position") as THREE.BufferAttribute
    // Attach a non-manifold fin triangle connected along an existing box edge
    const arr = new Float32Array((pos.count + 3) * 3)
    arr.set(pos.array as Float32Array, 0)
    const ax = pos.getX(0), ay = pos.getY(0), az = pos.getZ(0)
    const bx = pos.getX(1), by = pos.getY(1), bz = pos.getZ(1)
    const cx = pos.getX(12), cy = pos.getY(12), cz = pos.getZ(12)
    // Shared edge + third vertex creating a non-manifold 3-face edge
    arr.set([ax, ay, az, bx, by, bz, cx, cy, cz], pos.count * 3)
    const broken = new THREE.BufferGeometry()
    broken.setAttribute("position", new THREE.BufferAttribute(arr, 3))
    box.dispose()

    const obj = makeBoxObject({ geometry: broken })
    const res = applyHollowModifier(obj, 2, false, false)
    // Either safely repaired & hollowed, or refused cleanly with an error — never silently corrupted
    if (res.error) {
      expect(res.object.geometry).toBe(broken)
    } else {
      expect(res.object.hollowMm).toBeGreaterThan(0)
      res.object.geometry.dispose()
    }
    broken.dispose()
  })

  it("honors allowFastCore: false on small meshes (<= 2000 tris)", () => {
    const obj = makeBoxObject()
    const res = applyHollowModifier(obj, 2, false, false, undefined, undefined, {
      allowFastCore: false,
    })
    expect(res.error).toBeUndefined()
    expect(res.object.hollowMm).toBe(2)
    expect(res.object.geometry).not.toBe(obj.geometry)
    res.object.geometry.dispose()
    obj.geometry.dispose()
  })
})
