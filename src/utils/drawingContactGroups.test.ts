import * as THREE from "three"
import { describe, expect, it } from "vitest"
import type { SceneObject } from "../types/editor"
import { groupTouchingDrawingRoots } from "./drawingContactGroups"

function makeBoxObj(
  id: string,
  posCm: { x: number; y: number; z: number },
  sizeMm: { x: number; y: number; z: number },
  rotDeg = { x: 0, y: 0, z: 0 }
): SceneObject {
  return {
    id,
    name: id,
    type: "mesh",
    color: "#ffffff",
    isHole: false,
    visible: true,
    partCount: 1,
    geometry: new THREE.BoxGeometry(sizeMm.x, sizeMm.y, sizeMm.z),
    baseDim: sizeMm,
    scale: { sx: 1, sy: 1, sz: 1 },
    pos: posCm,
    rot: rotDeg,
  }
}

describe("groupTouchingDrawingRoots", () => {
  it("groups transitively touching ungrouped keychain parts into one cluster", () => {
    // tag: 40 x 20 x 3 mm centered at (0, 0, 1.5 mm) -> z in [0, 3], x in [-20, 20]
    const tag = makeBoxObj("tag", { x: 0, y: 0, z: 0.15 }, { x: 40, y: 20, z: 3 })
    // ring: overlapping left edge of tag (x = -22 mm, width 8 mm -> x in [-26, -18])
    const ring = makeBoxObj("ring", { x: -2.2, y: 0, z: 0.15 }, { x: 8, y: 10, z: 3 })
    // text: sitting flush on top of tag (z = 3..5 mm, x in [-5, 5], does NOT touch ring)
    const text = makeBoxObj("text", { x: 0.5, y: 0, z: 0.4 }, { x: 10, y: 6, z: 2 })
    // separate cube far away
    const cube = makeBoxObj("cube", { x: 6, y: 0, z: 0.5 }, { x: 10, y: 10, z: 10 })

    const all = [tag, ring, text, cube]
    const clusters = groupTouchingDrawingRoots(all, all)

    expect(clusters.map((c) => c.map((r) => r.id))).toEqual([
      ["tag", "ring", "text"],
      ["cube"],
    ])
  })

  it("keeps separated objects in separate clusters", () => {
    const a = makeBoxObj("a", { x: 0, y: 0, z: 0.5 }, { x: 10, y: 10, z: 10 })
    // gap of 2 mm (a ends at x=5 mm, b starts at x=7 mm)
    const b = makeBoxObj("b", { x: 1.2, y: 0, z: 0.5 }, { x: 10, y: 10, z: 10 })
    const all = [a, b]
    const clusters = groupTouchingDrawingRoots(all, all)
    expect(clusters.map((c) => c.map((r) => r.id))).toEqual([["a"], ["b"]])
  })

  it("does not merge diagonal objects whose AABBs overlap without touching", () => {
    // Long bar rotated 45 deg around Z
    const bar = makeBoxObj(
      "bar",
      { x: 0, y: 0, z: 0.5 },
      { x: 40, y: 4, z: 4 },
      { x: 0, y: 0, z: 45 }
    )
    // Small cube in the empty corner inside bar's AABB
    const corner = makeBoxObj(
      "corner",
      { x: -1.1, y: 1.1, z: 0.5 },
      { x: 4, y: 4, z: 4 }
    )
    const all = [bar, corner]
    const clusters = groupTouchingDrawingRoots(all, all)
    expect(clusters.map((c) => c.map((r) => r.id))).toEqual([["bar"], ["corner"]])
  })

  it("returns single cluster when given one root", () => {
    const a = makeBoxObj("a", { x: 0, y: 0, z: 0.5 }, { x: 10, y: 10, z: 10 })
    expect(groupTouchingDrawingRoots([a], [a])).toEqual([[a]])
  })

  it("ignores hole descendants when testing contact", () => {
    const asm: SceneObject = {
      id: "asm",
      name: "asm",
      type: "mesh",
      isAssembly: true,
      color: "#ffffff",
      isHole: false,
      visible: true,
      partCount: 2,
      geometry: new THREE.BufferGeometry(),
      baseDim: { x: 1, y: 1, z: 1 },
      scale: { sx: 1, sy: 1, sz: 1 },
      pos: { x: 0, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
    }
    const solid = {
      ...makeBoxObj("solid", { x: 0, y: 0, z: 0.5 }, { x: 10, y: 10, z: 10 }),
      parentId: "asm",
    }
    const hole = {
      ...makeBoxObj("hole", { x: 1.0, y: 0, z: 0.5 }, { x: 20, y: 10, z: 10 }),
      parentId: "asm",
      isHole: true,
    }
    const other = makeBoxObj("other", { x: 1.5, y: 0, z: 0.5 }, { x: 6, y: 6, z: 6 })
    const all = [asm, solid, hole, other]
    const clusters = groupTouchingDrawingRoots([asm, other], all)
    expect(clusters.map((c) => c.map((r) => r.id))).toEqual([["asm"], ["other"]])
  })
})
