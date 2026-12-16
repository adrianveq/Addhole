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
  mirrorSceneObjectsLocally,
  symmetrizeSceneObjectsLocally,
  ungroupAssembly,
  worldMatrixOf,
} from "./objectGroups"
import { evaluateAssemblyCsg } from "../three/geometryOps"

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

    const csgGeom = evaluateAssemblyCsg(grouped, grp)
    expect(csgGeom).not.toBeNull()
    expect(csgGeom!.getAttribute("position").count).toBeGreaterThan(36)
  })

  it("mirrors a rotated mesh locally without changing its world position or rotation", () => {
    // Asymmetric triangle-prism/wedge-like box: shift one side along +X
    const wedge = makeBoxObj(
      "w",
      { x: 4, y: -2, z: 1 },
      { rot: { x: 0, y: 0, z: 90 } }
    )
    const posAttr = wedge.geometry.attributes.position
    for (let i = 0; i < posAttr.count; i++) {
      if (posAttr.getX(i) > 0 && posAttr.getZ(i) > 10) {
        posAttr.setX(i, 5)
      }
    }
    posAttr.needsUpdate = true
    wedge.geometry.computeBoundingBox()

    const mirrored = mirrorSceneObjectsLocally([wedge], ["w"], "x")
    const out = mirrored[0]
    expect(out.pos).toEqual({ x: 4, y: -2, z: 1 })
    expect(out.rot).toEqual({ x: 0, y: 0, z: 90 })

    // Verify top vertices flipped from +X side (smaller +X) to -X side
    const outPos = out.geometry.attributes.position
    let maxTopX = -Infinity
    let minTopX = Infinity
    for (let i = 0; i < outPos.count; i++) {
      if (outPos.getZ(i) > 10) {
        maxTopX = Math.max(maxTopX, outPos.getX(i))
        minTopX = Math.min(minTopX, outPos.getX(i))
      }
    }
    expect(minTopX).toBeCloseTo(-5, 4)
    expect(maxTopX).toBeCloseTo(10, 4)
  })

  it("mirrors an assembly locally around its local bounding center", () => {
    const a = makeBoxObj("a", { x: -2, y: 0, z: 0 }, { rot: { x: 0, y: 0, z: 30 } })
    const b = makeBoxObj("b", { x: 6, y: 0, z: 0 }, { rot: { x: 0, y: 0, z: 30 } })
    const grouped = groupSelectionAtCenter(
      [a, b],
      ["a", "b"],
      null,
      "grp-m",
      "Group M",
      new THREE.Vector3(0, 0, 0)
    )
    const rotated = grouped.map((o) =>
      o.id === "grp-m" ? { ...o, rot: { x: 0, y: 0, z: 90 } } : o
    )

    const mirrored = mirrorSceneObjectsLocally(rotated, ["grp-m"], "x")
    const grpAfter = mirrored.find((o) => o.id === "grp-m")!
    const aAfter = mirrored.find((o) => o.id === "a")!
    const bAfter = mirrored.find((o) => o.id === "b")!

    // Assembly itself stays in place with its own rotation
    expect(grpAfter.rot).toEqual({ x: 0, y: 0, z: 90 })
    // Children swap X positions around the assembly's local X center (2)
    expect(aAfter.pos.x).toBeCloseTo(6, 4)
    expect(bAfter.pos.x).toBeCloseTo(-2, 4)
    // Child rotation Z flips sign across local X mirror
    expect(aAfter.rot.z).toBeCloseTo(-30, 4)
    expect(bAfter.rot.z).toBeCloseTo(-30, 4)
  })

  it("preserves bounding box when mirroring a non-bottom-centered mesh", () => {
    const obj = makeBoxObj("off", { x: 0, y: 0, z: 0 })
    obj.geometry.translate(3, -4, 15)
    obj.geometry.computeBoundingBox()
    const before = obj.geometry.boundingBox!.clone()

    for (const axis of ["x", "y", "z"] as const) {
      const mirrored = mirrorSceneObjectsLocally([obj], ["off"], axis)[0]
      mirrored.geometry.computeBoundingBox()
      const after = mirrored.geometry.boundingBox!
      expect(after.min.x).toBeCloseTo(before.min.x, 4)
      expect(after.max.x).toBeCloseTo(before.max.x, 4)
      expect(after.min.y).toBeCloseTo(before.min.y, 4)
      expect(after.max.y).toBeCloseTo(before.max.y, 4)
      expect(after.min.z).toBeCloseTo(before.min.z, 4)
      expect(after.max.z).toBeCloseTo(before.max.z, 4)
      expect(mirrored.pos).toEqual({ x: 0, y: 0, z: 0 })
    }
  })

  it("symmetrizes a mesh along X by cutting at center and mirroring the positive half", () => {
    const obj = makeBoxObj("sym", { x: 0, y: 0, z: 0 })
    const out = symmetrizeSceneObjectsLocally([obj], ["sym"], "x")[0]
    out.geometry.computeBoundingBox()
    const bb = out.geometry.boundingBox!
    expect(bb.min.x).toBeCloseTo(-10, 3)
    expect(bb.max.x).toBeCloseTo(10, 3)
    expect(bb.min.y).toBeCloseTo(-10, 3)
    expect(bb.max.y).toBeCloseTo(10, 3)
    expect(bb.min.z).toBeCloseTo(0, 3)
    expect(bb.max.z).toBeCloseTo(20, 3)
  })
})
