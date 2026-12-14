import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { SceneObject } from "../types/editor"
import {
  assemblyCsgSignature,
  assemblyHasVisibleHole,
  assemblyShowsUnifiedPreview,
  childrenOf,
  descendantsOf,
  groupSelectionAtCenter,
  isHoleWithinAssembly,
  isVisibleWithinAssembly,
  ungroupAssembly,
  worldMatrixOf,
} from "./objectGroups"

function makeBoxObj(
  id: string,
  pos: { x: number; y: number; z: number },
  opts: Partial<SceneObject> = {}
): SceneObject {
  const geom = new THREE.BoxGeometry(20, 20, 20)
  geom.translate(0, 0, 10)
  geom.computeBoundingBox()
  return {
    id,
    name: id,
    color: "#cbd5e1",
    opacity: 1,
    isHole: false,
    type: "mesh",
    parentId: null,
    partCount: 1,
    visible: true,
    geometry: geom,
    baseDim: { x: 2, y: 2, z: 2 },
    scale: { sx: 1, sy: 1, sz: 1 },
    pos,
    rot: { x: 0, y: 0, z: 0 },
    ...opts,
  }
}

describe("objectGroups invariants (protective suite)", () => {
  it("preserves exact world transforms across groupSelectionAtCenter and ungroupAssembly", () => {
    const a = makeBoxObj("a", { x: -3, y: 2, z: 0 }, { rot: { x: 0, y: 0, z: 45 } })
    const b = makeBoxObj("b", { x: 5, y: -1, z: 1.5 }, { isHole: true })
    const initial = [a, b]

    const origWorldA = worldMatrixOf(initial, a).clone()
    const origWorldB = worldMatrixOf(initial, b).clone()

    const grouped = groupSelectionAtCenter(
      initial,
      ["a", "b"],
      null,
      "grp-1",
      "Group 1",
      new THREE.Vector3(10, 5, 0)
    )

    const grp = grouped.find((o) => o.id === "grp-1")!
    expect(grp).toBeDefined()
    expect(grp.isAssembly).toBe(true)
    expect(childrenOf(grouped, "grp-1").map((c) => c.id)).toEqual(["a", "b"])
    expect(descendantsOf(grouped, "grp-1").map((c) => c.id)).toEqual(["a", "b"])

    const groupedA = grouped.find((o) => o.id === "a")!
    const groupedB = grouped.find((o) => o.id === "b")!
    const afterGroupWorldA = worldMatrixOf(grouped, groupedA)
    const afterGroupWorldB = worldMatrixOf(grouped, groupedB)

    for (let i = 0; i < 16; i++) {
      expect(afterGroupWorldA.elements[i]).toBeCloseTo(origWorldA.elements[i], 3)
      expect(afterGroupWorldB.elements[i]).toBeCloseTo(origWorldB.elements[i], 3)
    }

    // Move and rotate the parent assembly, then ungroup and verify children inherit moved world transforms
    const movedGroupList = grouped.map((o) =>
      o.id === "grp-1"
        ? { ...o, pos: { x: 4, y: -2, z: 1 }, rot: { x: 0, y: 0, z: 90 } }
        : o
    )
    const movedWorldA = worldMatrixOf(
      movedGroupList,
      movedGroupList.find((o) => o.id === "a")!
    ).clone()
    const movedWorldB = worldMatrixOf(
      movedGroupList,
      movedGroupList.find((o) => o.id === "b")!
    ).clone()

    const ungrouped = ungroupAssembly(movedGroupList, "grp-1")
    expect(ungrouped.find((o) => o.id === "grp-1")).toBeUndefined()
    const finalA = ungrouped.find((o) => o.id === "a")!
    const finalB = ungrouped.find((o) => o.id === "b")!
    expect(finalA.parentId).toBeNull()
    expect(finalB.parentId).toBeNull()

    const ungroupedWorldA = worldMatrixOf(ungrouped, finalA)
    const ungroupedWorldB = worldMatrixOf(ungrouped, finalB)
    for (let i = 0; i < 16; i++) {
      expect(ungroupedWorldA.elements[i]).toBeCloseTo(movedWorldA.elements[i], 3)
      expect(ungroupedWorldB.elements[i]).toBeCloseTo(movedWorldB.elements[i], 3)
    }
  })

  it("correctly evaluates hole/visibility inheritance and CSG preview eligibility", () => {
    const solid = makeBoxObj("s", { x: 0, y: 0, z: 0 })
    const hole = makeBoxObj("h", { x: 0.5, y: 0, z: 0 }, { isHole: true })
    const grouped = groupSelectionAtCenter(
      [solid, hole],
      ["s", "h"],
      null,
      "grp-csg",
      "Group CSG",
      new THREE.Vector3(0, 0, 0)
    )
    const grp = grouped.find((o) => o.id === "grp-csg")!
    const s = grouped.find((o) => o.id === "s")!
    const h = grouped.find((o) => o.id === "h")!

    expect(assemblyHasVisibleHole(grouped, grp.id)).toBe(true)
    expect(assemblyShowsUnifiedPreview(grouped, grp)).toBe(true)
    expect(isHoleWithinAssembly(grouped, h, "grp-csg")).toBe(true)
    expect(isHoleWithinAssembly(grouped, s, "grp-csg")).toBe(false)
    expect(isVisibleWithinAssembly(grouped, h, "grp-csg")).toBe(true)

    const sig1 = assemblyCsgSignature(grouped, grp)
    const movedHole = grouped.map((o) =>
      o.id === "h" ? { ...o, pos: { ...o.pos, x: o.pos.x + 1 } } : o
    )
    const sig2 = assemblyCsgSignature(movedHole, grp)
    expect(sig2).not.toBe(sig1)
  })
})
