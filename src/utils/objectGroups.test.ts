import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { SceneObject } from "../types/editor"
import {
  assemblyCsgSignature,
  assemblyHasVisibleHole,
  assemblyShowsUnifiedPreview,
  childrenOf,
  computeToolFocusDimmedIds,
  computeViewportGhostIds,
  descendantsOf,
  groupSelectionAtCenter,
  isHoleWithinAssembly,
  isVisibleWithinAssembly,
  mirrorSceneObjectsLocally,
  resolveEnterGroupForSingleMesh,
  resolveOutsideGroupClickTarget,
  symmetrizeSceneObjectsLocally,
  ungroupAssembly,
  worldMatrixOf,
} from "./objectGroups"
import {
  createPrimitiveGeometry,
  createRoundedBoxGeometry,
  createVectorShapeGeometry,
  evaluateAssemblyCsg,
} from "../three/geometryOps"
import { projectClippedSegmentToScreen } from "../components/viewport/useViewportBevel"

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

  it("ignores built-in Three.js geometry.groups on non-assembly children in evaluateAssemblyCsg", () => {
    const shape = new THREE.Shape()
    shape.moveTo(-5, -5)
    shape.lineTo(5, -5)
    shape.lineTo(5, 5)
    shape.lineTo(-5, 5)
    shape.closePath()
    const extruded = new THREE.ExtrudeGeometry(shape, { depth: 4, bevelEnabled: false })
    expect(extruded.groups.length).toBeGreaterThan(0)

    const rawBox = new THREE.BoxGeometry(10, 10, 10)
    rawBox.clearGroups()
    rawBox.addGroup(0, 6, 0)
    rawBox.addGroup(6, 6, 1)
    rawBox.addGroup(12, 6, 2)
    rawBox.addGroup(18, 6, 3)
    rawBox.addGroup(24, 6, 4)
    rawBox.addGroup(30, 6, 5)

    const rawCyl = new THREE.CylinderGeometry(5, 5, 10, 12)
    rawCyl.clearGroups()
    const cylIdxCount = rawCyl.index!.count
    rawCyl.addGroup(0, Math.floor(cylIdxCount / 3), 0)
    rawCyl.addGroup(Math.floor(cylIdxCount / 3), Math.floor(cylIdxCount / 3), 1)
    rawCyl.addGroup(
      Math.floor(cylIdxCount / 3) * 2,
      cylIdxCount - Math.floor(cylIdxCount / 3) * 2,
      2
    )

    const baseSolid = makeBoxObj("base", { x: 0, y: 0, z: 0 })
    const baseHole = makeBoxObj("hole", { x: 0.5, y: 0, z: 0 }, { isHole: true })
    const innerGrouped = groupSelectionAtCenter(
      [baseSolid, baseHole],
      ["base", "hole"],
      null,
      "grp-inner",
      "Group",
      new THREE.Vector3(0, 0, 0)
    )

    const textObj = makeBoxObj("text", { x: 0, y: 0, z: 0 }, { geometry: extruded })
    const boxObj = makeBoxObj("box", { x: 3, y: 0, z: 0 }, { geometry: rawBox })
    const cylObj = makeBoxObj("cyl", { x: 6, y: 0, z: 0 }, { geometry: rawCyl })

    const outerGrouped = groupSelectionAtCenter(
      [...innerGrouped, textObj, boxObj, cylObj],
      ["grp-inner", "text", "box", "cyl"],
      null,
      "grp-outer",
      "Group 2",
      new THREE.Vector3(0, 0, 0)
    )
    const outer = outerGrouped.find((o) => o.id === "grp-outer")!
    const evalGeom = evaluateAssemblyCsg(outerGrouped, outer)
    expect(evalGeom).not.toBeNull()
    expect(evalGeom!.groups).toHaveLength(0)
  })

  it("uses explicit materialType for non-assembly ExtrudeGeometry instead of its built-in groups", () => {
    const shape = new THREE.Shape()
    shape.moveTo(-4, -4)
    shape.lineTo(4, -4)
    shape.lineTo(4, 4)
    shape.lineTo(-4, 4)
    shape.closePath()
    const extruded = new THREE.ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false })
    expect(extruded.groups.length).toBeGreaterThan(0)

    const metalText = makeBoxObj(
      "metal-text",
      { x: 0, y: 0, z: 0 },
      { geometry: extruded, materialType: "metal" }
    )
    const grouped = groupSelectionAtCenter(
      [metalText],
      ["metal-text"],
      null,
      "grp-metal",
      "Group Metal",
      new THREE.Vector3(0, 0, 0)
    )
    const grp = grouped.find((o) => o.id === "grp-metal")!
    const evalGeom = evaluateAssemblyCsg(grouped, grp)
    expect(evalGeom).not.toBeNull()
    expect(evalGeom!.groups).toHaveLength(1)
    expect(evalGeom!.groups[0].materialIndex).toBe(2)
    expect(evalGeom!.groups[0].count).toBe(evalGeom!.getAttribute("position").count)
  })

  it("preserves intentional per-child materials across flat and nested assemblies", () => {
    const plasticPart = makeBoxObj("p", { x: 0, y: 0, z: 0 }, { materialType: "plastic" })
    const woodPart = makeBoxObj("w", { x: 3, y: 0, z: 0 }, { materialType: "wood" })

    const innerGrouped = groupSelectionAtCenter(
      [plasticPart, woodPart],
      ["p", "w"],
      null,
      "grp-mixed",
      "Mixed",
      new THREE.Vector3(0, 0, 0)
    )
    const inner = innerGrouped.find((o) => o.id === "grp-mixed")!
    const innerGeom = evaluateAssemblyCsg(innerGrouped, inner)!
    expect(innerGeom.groups.map((g) => g.materialIndex).sort()).toEqual([0, 1])

    const extraPlastic = makeBoxObj("p2", { x: 6, y: 0, z: 0 }, { materialType: "plastic" })
    const outerGrouped = groupSelectionAtCenter(
      [...innerGrouped, extraPlastic],
      ["grp-mixed", "p2"],
      null,
      "grp-outer-mixed",
      "Outer Mixed",
      new THREE.Vector3(0, 0, 0)
    )
    const outer = outerGrouped.find((o) => o.id === "grp-outer-mixed")!
    const outerGeom = evaluateAssemblyCsg(outerGrouped, outer)!
    expect(outerGeom.groups.map((g) => g.materialIndex).sort()).toEqual([0, 1])

    const overriddenObjects = outerGrouped.map((o) =>
      o.id === "grp-mixed" ? { ...o, materialType: "metal" as const } : o
    )
    const overriddenOuter = overriddenObjects.find((o) => o.id === "grp-outer-mixed")!
    const overriddenGeom = evaluateAssemblyCsg(overriddenObjects, overriddenOuter)!
    expect(overriddenGeom.groups.map((g) => g.materialIndex).sort()).toEqual([0, 2])
  })

  it("preserves per-child materials inside a nested assembly cut by an outer hole", () => {
    const plasticPart = makeBoxObj("p", { x: 0, y: 0, z: 0 }, { materialType: "plastic" })
    const woodPart = makeBoxObj("w", { x: 3, y: 0, z: 0 }, { materialType: "wood" })
    const innerGrouped = groupSelectionAtCenter(
      [plasticPart, woodPart],
      ["p", "w"],
      null,
      "grp-mixed-hole",
      "Mixed",
      new THREE.Vector3(0, 0, 0)
    )
    const outerHole = makeBoxObj("oh", { x: 0.5, y: 0, z: 0 }, { isHole: true })
    const outerGrouped = groupSelectionAtCenter(
      [...innerGrouped, outerHole],
      ["grp-mixed-hole", "oh"],
      null,
      "grp-outer-hole",
      "Outer With Hole",
      new THREE.Vector3(0, 0, 0)
    )
    const outer = outerGrouped.find((o) => o.id === "grp-outer-hole")!
    const evalGeom = evaluateAssemblyCsg(outerGrouped, outer)!
    expect(evalGeom.groups.map((g) => g.materialIndex).sort()).toEqual([0, 1])
  })

  it("strips built-in groups from created primitives", () => {
    expect(createPrimitiveGeometry("box").groups).toHaveLength(0)
    expect(createPrimitiveGeometry("cylinder").groups).toHaveLength(0)
    expect(
      createRoundedBoxGeometry({ x: 20, y: 20, z: 10 }, 2, "fillet").groups
    ).toHaveLength(0)
    expect(
      createVectorShapeGeometry({
        points: [
          { x: 0, y: 0, z: 0 },
          { x: 10, y: 0, z: 0 },
          { x: 10, y: 10, z: 0 },
          { x: 0, y: 10, z: 0 },
        ],
        style: "fill",
        borderWidthMm: 1,
        borderAlignment: "center",
        heightMm: 4,
        widthMm: 10,
        height2dMm: 10,
      }).groups
    ).toHaveLength(0)
  })
})

describe("viewport ghost and bevel group navigation helpers", () => {
  function makeHierarchy() {
    const base = makeBoxObj("base", { x: 0, y: 0, z: 0 })
    const hole = makeBoxObj("hole", { x: 1, y: 0, z: 0 }, { isHole: true })
    const inner = groupSelectionAtCenter(
      [base, hole],
      ["base", "hole"],
      null,
      "grp-inner",
      "Group",
      new THREE.Vector3(0, 0, 0)
    )
    const tekst = makeBoxObj("tekst", { x: 4, y: 0, z: 0 })
    const outer = groupSelectionAtCenter(
      [...inner, tekst],
      ["grp-inner", "tekst"],
      null,
      "grp-outer",
      "Group 2",
      new THREE.Vector3(0, 0, 0)
    )
    const otherA = makeBoxObj("otherA", { x: -5, y: 0, z: 0 })
    const otherB = makeBoxObj("otherB", { x: -7, y: 0, z: 0 })
    const siblingGroup = groupSelectionAtCenter(
      [otherA, otherB],
      ["otherA", "otherB"],
      null,
      "grp-sibling",
      "Group 3",
      new THREE.Vector3(0, 0, 0)
    )
    const loose = makeBoxObj("loose", { x: 10, y: 0, z: 0 })
    return [...outer, ...siblingGroup, loose]
  }

  it("computeViewportGhostIds handles root, single folder, nested folder, vector edit, and legacy ghost flag", () => {
    const objs = makeHierarchy().map((o) =>
      o.id === "loose" ? { ...o, isGhostContext: true } : o
    )

    // Root keeps only legacy ghost flag
    expect(Array.from(computeViewportGhostIds(objs, null))).toEqual(["loose"])

    // Single folder ghosts everything outside grp-outer
    const outerGhosts = computeViewportGhostIds(objs, "grp-outer")
    expect(outerGhosts.has("grp-outer")).toBe(false)
    expect(outerGhosts.has("grp-inner")).toBe(false)
    expect(outerGhosts.has("base")).toBe(false)
    expect(outerGhosts.has("hole")).toBe(false)
    expect(outerGhosts.has("tekst")).toBe(false)
    expect(outerGhosts.has("grp-sibling")).toBe(true)
    expect(outerGhosts.has("otherA")).toBe(true)
    expect(outerGhosts.has("loose")).toBe(true)

    // Nested folder ghosts parent siblings and root objects
    const innerGhosts = computeViewportGhostIds(objs, "grp-inner")
    expect(innerGhosts.has("grp-inner")).toBe(false)
    expect(innerGhosts.has("base")).toBe(false)
    expect(innerGhosts.has("hole")).toBe(false)
    expect(innerGhosts.has("tekst")).toBe(true)
    expect(innerGhosts.has("grp-outer")).toBe(true)
    expect(innerGhosts.has("loose")).toBe(true)

    // Vector edit mode ghosts everything except edited vector
    const vectorGhosts = computeViewportGhostIds(objs, "grp-inner", "tekst")
    expect(vectorGhosts.has("tekst")).toBe(false)
    expect(vectorGhosts.has("base")).toBe(true)
    expect(vectorGhosts.has("grp-outer")).toBe(true)
    expect(vectorGhosts.size).toBe(objs.length - 1)
  })

  it("resolveEnterGroupForSingleMesh prefers visible non-hole solid, skips nested assemblies when direct solid exists, drills down otherwise, and handles empty groups", () => {
    // Non-assembly returns null
    const objs = makeHierarchy()
    expect(resolveEnterGroupForSingleMesh(objs, "base")).toBeNull()

    // Hole first in child order should still prefer visible non-hole solid
    const holeFirst = [
      makeBoxObj("h1", { x: 0, y: 0, z: 0 }, { isHole: true }),
      makeBoxObj("s1", { x: 1, y: 0, z: 0 }),
    ]
    const holeFirstGrouped = groupSelectionAtCenter(
      holeFirst,
      ["h1", "s1"],
      null,
      "grp-hf",
      "HF",
      new THREE.Vector3(0, 0, 0)
    )
    expect(resolveEnterGroupForSingleMesh(holeFirstGrouped, "grp-hf")).toEqual({
      folderId: "grp-hf",
      selectedId: "s1",
    })

    // Outer group has nested assembly grp-inner AND direct solid tekst -> picks direct solid tekst
    expect(resolveEnterGroupForSingleMesh(objs, "grp-outer")).toEqual({
      folderId: "grp-outer",
      selectedId: "tekst",
    })

    // Hidden solid skipped in favor of visible hole if no visible non-hole exists
    const hiddenSolidGroup = groupSelectionAtCenter(
      [
        makeBoxObj("hs", { x: 0, y: 0, z: 0 }, { visible: false }),
        makeBoxObj("vh", { x: 1, y: 0, z: 0 }, { isHole: true, visible: true }),
      ],
      ["hs", "vh"],
      null,
      "grp-hs",
      "HS",
      new THREE.Vector3(0, 0, 0)
    )
    expect(resolveEnterGroupForSingleMesh(hiddenSolidGroup, "grp-hs")).toEqual({
      folderId: "grp-hs",
      selectedId: "vh",
    })

    // All direct children are assemblies -> drills down into child assembly
    const onlyNested = objs.map((o) =>
      o.id === "tekst" ? { ...o, parentId: "grp-inner" } : o
    )
    expect(resolveEnterGroupForSingleMesh(onlyNested, "grp-outer")).toEqual({
      folderId: "grp-inner",
      selectedId: "base",
    })

    // Empty assembly fallback
    const emptyAsm: SceneObject = {
      ...makeBoxObj("empty", { x: 0, y: 0, z: 0 }),
      isAssembly: true,
    }
    expect(resolveEnterGroupForSingleMesh([emptyAsm], "empty")).toEqual({
      folderId: "empty",
      selectedId: null,
    })
  })

  it("resolveOutsideGroupClickTarget exits to lowest common ancestor folder and selects appropriate target", () => {
    const objs = makeHierarchy()

    // Clicking sibling tekst in parent group (Group -> Group 2, selects tekst)
    expect(resolveOutsideGroupClickTarget(objs, "grp-inner", "tekst")).toEqual({
      folderId: "grp-outer",
      selectedId: "tekst",
    })

    // Clicking root object from nested group (Group -> null, selects loose)
    expect(resolveOutsideGroupClickTarget(objs, "grp-inner", "loose")).toEqual({
      folderId: null,
      selectedId: "loose",
    })

    // Clicking mesh inside sibling root group (Group 2 -> null, selects Group 3)
    expect(resolveOutsideGroupClickTarget(objs, "grp-outer", "otherA")).toEqual({
      folderId: null,
      selectedId: "grp-sibling",
    })

    // Clicking sibling group's own assembly ID (Group 2 -> null, selects Group 3)
    expect(resolveOutsideGroupClickTarget(objs, "grp-outer", "grp-sibling")).toEqual({
      folderId: null,
      selectedId: "grp-sibling",
    })
  })

  it("computeToolFocusDimmedIds dims non-selected models only in bevel/cut for a single non-assembly non-ghost solid", () => {
    const objs = makeHierarchy()
    const baseGhosts = computeViewportGhostIds(objs, "grp-outer")

    // Bevel on a single solid inside a group dims all other objects (including sibling tekst)
    const bevelDimmed = computeToolFocusDimmedIds(objs, ["base"], "bevel", baseGhosts)
    expect(bevelDimmed.has("base")).toBe(false)
    expect(bevelDimmed.has("tekst")).toBe(true)
    expect(bevelDimmed.has("hole")).toBe(true)
    expect(bevelDimmed.has("grp-inner")).toBe(true)

    // Switching selection switches which object is not dimmed
    const switchedDimmed = computeToolFocusDimmedIds(objs, ["tekst"], "bevel", baseGhosts)
    expect(switchedDimmed.has("tekst")).toBe(false)
    expect(switchedDimmed.has("base")).toBe(true)

    // Cut behaves the same
    const cutDimmed = computeToolFocusDimmedIds(objs, ["tekst"], "cut", baseGhosts)
    expect(cutDimmed.has("tekst")).toBe(false)
    expect(cutDimmed.has("base")).toBe(true)

    // Empty when selecting an assembly
    expect(computeToolFocusDimmedIds(objs, ["grp-inner"], "bevel", baseGhosts).size).toBe(0)

    // Empty when multiple objects are selected
    expect(computeToolFocusDimmedIds(objs, ["base", "tekst"], "bevel", baseGhosts).size).toBe(0)

    // Empty when selected object is ghosted
    expect(computeToolFocusDimmedIds(objs, ["loose"], "bevel", baseGhosts).size).toBe(0)

    // Empty in transform / move modes
    expect(computeToolFocusDimmedIds(objs, ["base"], "transform", baseGhosts).size).toBe(0)
    expect(computeToolFocusDimmedIds(objs, ["base"], "move", baseGhosts).size).toBe(0)
  })

  it("projectClippedSegmentToScreen clips segments crossing the near plane and drops fully behind segments", () => {
    // Simple identity-like projection where clip.x = x, clip.y = y, clip.w = z
    const m = [
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 0, 1,
      0, 0, 0, 0,
    ]
    const halfW = 500
    const halfH = 400

    // Both behind camera (w <= 1e-4) -> null
    expect(projectClippedSegmentToScreen(0, 0, -5, 1, 1, -2, m, halfW, halfH)).toBeNull()

    // One endpoint behind camera (z = -1) and one in front (z = 1) -> clipped near w = 1e-4
    const clippedA = projectClippedSegmentToScreen(0, 0, -1, 0, 0, 1, m, halfW, halfH)
    expect(clippedA).not.toBeNull()
    expect(clippedA!.sax).toBeCloseTo(halfW, 2)
    expect(clippedA!.say).toBeCloseTo(halfH, 2)
    expect(clippedA!.sbx).toBeCloseTo(halfW, 2)
    expect(clippedA!.sby).toBeCloseTo(halfH, 2)

    // Symmetric case: second endpoint behind camera
    const clippedB = projectClippedSegmentToScreen(0.5, 0, 2, 0.5, 0, -2, m, halfW, halfH)
    expect(clippedB).not.toBeNull()
    expect(Number.isFinite(clippedB!.sbx)).toBe(true)
    expect(Number.isFinite(clippedB!.sby)).toBe(true)
  })
})
