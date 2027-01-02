import { describe, it, expect, vi } from "vitest"
import * as THREE from "three"
import type { SceneObject } from "../types/editor"
import {
  cloneSceneObject,
  createEditorSnapshot,
  disposeEditorSnapshot,
  reconcileLiveGeometries,
  releaseSceneObjectGeometrySlots,
  retainGeometry,
  releaseGeometry,
} from "./geometryLifecycle"
import { duplicateSelectionTree } from "./objectGroups"
import { applyHollowModifier } from "../three/hollowOps"

function makeTestObject(id: string, geometry: THREE.BufferGeometry): SceneObject {
  return {
    id,
    name: id,
    color: "#E2E8F0",
    opacity: 1,
    isHole: false,
    partCount: 1,
    visible: true,
    geometry,
    baseDim: { x: 2, y: 2, z: 2 },
    scale: { sx: 1, sy: 1, sz: 1 },
    pos: { x: 0, y: 0, z: 0 },
    rot: { x: 0, y: 0, z: 0 },
  }
}

describe("geometryLifecycle", () => {
  it("disposes untracked geometry immediately on release", () => {
    const geom = new THREE.BoxGeometry(1, 1, 1)
    const disposeSpy = vi.spyOn(geom, "dispose")

    releaseGeometry(geom)

    expect(disposeSpy).toHaveBeenCalledTimes(1)
  })

  it("keeps retained geometry alive until all holds are released", () => {
    const geom = new THREE.BoxGeometry(1, 1, 1)
    const disposeSpy = vi.spyOn(geom, "dispose")

    retainGeometry(geom)
    retainGeometry(geom)

    releaseGeometry(geom)
    expect(disposeSpy).not.toHaveBeenCalled()

    releaseGeometry(geom)
    expect(disposeSpy).toHaveBeenCalledTimes(1)
  })

  it("ignores null and undefined safely", () => {
    expect(() => releaseGeometry(null)).not.toThrow()
    expect(() => releaseGeometry(undefined)).not.toThrow()
  })

  it("shares BufferGeometry across snapshots without cloning buffers and disposes only after all owners release", () => {
    const g1 = new THREE.BoxGeometry(10, 10, 10)
    const g2 = new THREE.SphereGeometry(5, 12, 8)
    const spy1 = vi.spyOn(g1, "dispose")
    const spy2 = vi.spyOn(g2, "dispose")

    let liveHeld = new Set<THREE.BufferGeometry>()
    const obj1 = makeTestObject("obj1", g1)
    liveHeld = reconcileLiveGeometries(liveHeld, [obj1], null)

    // Snapshot shares exact BufferGeometry pointer (zero vertex cloning)
    const snap1 = createEditorSnapshot([obj1], null, ["obj1"], null)
    expect(snap1.objects[0].geometry).toBe(g1)

    // Replace g1 with g2 in live scene while snap1 still holds g1
    const obj1Replaced = makeTestObject("obj1", g2)
    liveHeld = reconcileLiveGeometries(liveHeld, [obj1Replaced], null)
    expect(spy1).not.toHaveBeenCalled()
    expect(spy2).not.toHaveBeenCalled()

    // Evicting/disposing snap1 now disposes g1, while g2 stays alive in live scene
    disposeEditorSnapshot(snap1)
    expect(spy1).toHaveBeenCalledTimes(1)
    expect(spy2).not.toHaveBeenCalled()

    // Clearing live scene disposes g2
    liveHeld = reconcileLiveGeometries(liveHeld, [], null)
    expect(spy2).toHaveBeenCalledTimes(1)
  })

  it("deep-copies torusDimensions in cloneSceneObject", () => {
    const geom = new THREE.BoxGeometry(1, 1, 1)
    const obj = makeTestObject("torus", geom)
    obj.torusDimensions = { outerDiameterMm: 40, holeDiameterMm: 20 }

    const cloned = cloneSceneObject(obj, false)
    expect(cloned.torusDimensions).toEqual({
      outerDiameterMm: 40,
      holeDiameterMm: 20,
    })
    expect(cloned.torusDimensions).not.toBe(obj.torusDimensions)
  })

  it("clones modifier base geometries independently in duplicateSelectionTree so releasing clone never disposes live source", () => {
    const main = new THREE.BoxGeometry(10, 10, 10)
    const inflateBase = new THREE.BoxGeometry(9, 9, 9)
    const deformBase = new THREE.BoxGeometry(8, 8, 8)
    const hollowBase = new THREE.BoxGeometry(7, 7, 7)
    const bevelBase = new THREE.BoxGeometry(6, 6, 6)

    const spies = [main, inflateBase, deformBase, hollowBase, bevelBase].map((g) =>
      vi.spyOn(g, "dispose")
    )

    const src = makeTestObject("src", main)
    src.inflateBaseGeometry = inflateBase
    src.deformBaseGeometry = deformBase
    src.hollowBaseGeometry = hollowBase
    src.bevelBaseGeometry = bevelBase

    const liveHeld = reconcileLiveGeometries(new Set(), [src], null)
    const { clones } = duplicateSelectionTree(
      [src],
      ["src"],
      null,
      (prefix) => `${prefix}_1`
    )
    expect(clones).toHaveLength(1)
    const dup = clones[0]

    expect(dup.geometry).not.toBe(main)
    expect(dup.inflateBaseGeometry).not.toBe(inflateBase)
    expect(dup.deformBaseGeometry).not.toBe(deformBase)
    expect(dup.hollowBaseGeometry).not.toBe(hollowBase)
    expect(dup.bevelBaseGeometry).not.toBe(bevelBase)

    releaseSceneObjectGeometrySlots(dup)
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled()
    }

    reconcileLiveGeometries(liveHeld, [], null)
    for (const spy of spies) {
      expect(spy).toHaveBeenCalledTimes(1)
    }
  })

  it("does not prematurely dispose refcounted geometry when applyHollowModifier resets hollow", () => {
    const base = new THREE.BoxGeometry(20, 20, 20)
    const active = new THREE.BoxGeometry(20, 20, 20)
    const activeDispose = vi.spyOn(active, "dispose")

    const obj = makeTestObject("hollowed", active)
    obj.hollowBaseGeometry = base
    obj.hollowMm = 2

    const snap = createEditorSnapshot([obj], null, ["hollowed"], null)
    const res = applyHollowModifier(obj, 0, false, false)

    expect(res.object.geometry).toBe(base)
    expect(activeDispose).not.toHaveBeenCalled()

    disposeEditorSnapshot(snap)
    expect(activeDispose).toHaveBeenCalledTimes(1)
    base.dispose()
  })
})
