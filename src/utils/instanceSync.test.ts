import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { SceneObject } from "../types/editor"
import {
  syncAssemblySubtreesFromMaster,
  syncInstancesInObjects,
} from "./instanceSync"
import { applyCutPiecesToInstances } from "../three/cutPlaneOps"

function makeMesh(
  id: string,
  overrides: Partial<SceneObject> = {}
): SceneObject {
  const geom = new THREE.BoxGeometry(10, 10, 10)
  return {
    id,
    name: id,
    color: "#3b82f6",
    opacity: 1,
    isHole: false,
    partCount: 1,
    visible: true,
    parentId: null,
    geometry: geom,
    baseDim: { x: 1, y: 1, z: 1 },
    scale: { sx: 1, sy: 1, sz: 1 },
    pos: { x: 0, y: 0, z: 0 },
    rot: { x: 0, y: 0, z: 0 },
    ...overrides,
  }
}

function makeAssembly(
  id: string,
  overrides: Partial<SceneObject> = {}
): SceneObject {
  return makeMesh(id, {
    isAssembly: true,
    ...overrides,
  })
}

let seq = 0
const makeId = (prefix: string) => `${prefix}_${++seq}`

describe("instanceSync", () => {
  it("syncs shared properties on leaf instances while keeping each instance's pos and rot", () => {
    const g1 = new THREE.BoxGeometry(10, 10, 10)
    const g2 = new THREE.BoxGeometry(20, 10, 10)
    const a = makeMesh("a", {
      instanceGroupId: "inst-1",
      geometry: g1,
      pos: { x: 1, y: 2, z: 0 },
      rot: { x: 0, y: 0, z: 45 },
    })
    const b = makeMesh("b", {
      instanceGroupId: "inst-1",
      geometry: g1,
      pos: { x: 5, y: 6, z: 0 },
      rot: { x: 0, y: 0, z: 90 },
    })

    const next = syncInstancesInObjects(
      [a, b],
      [{ ...a, geometry: g2, color: "#ef4444" }, b],
      makeId
    )
    expect(next[1].geometry).toBe(g2)
    expect(next[1].color).toBe("#ef4444")
    expect(next[1].pos).toEqual({ x: 5, y: 6, z: 0 })
    expect(next[1].rot).toEqual({ x: 0, y: 0, z: 90 })
  })

  it("syncs child pos, rot, scale, and geometry inside linked assembly groups", () => {
    const grpA = makeAssembly("grpA", {
      instanceGroupId: "inst-g",
      pos: { x: 0, y: 0, z: 0 },
    })
    const childA = makeMesh("childA", {
      parentId: "grpA",
      pos: { x: 1, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
    })
    const grpB = makeAssembly("grpB", {
      instanceGroupId: "inst-g",
      pos: { x: 10, y: 0, z: 0 },
    })
    const childB = makeMesh("childB", {
      parentId: "grpB",
      pos: { x: 1, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
    })

    const prev = [grpA, childA, grpB, childB]
    const updatedChildA: SceneObject = {
      ...childA,
      pos: { x: 3, y: 4, z: 1 },
      rot: { x: 0, y: 0, z: 30 },
      color: "#10b981",
    }
    const next = syncInstancesInObjects(
      prev,
      [grpA, updatedChildA, grpB, childB],
      makeId
    )

    const syncedChildB = next.find((o) => o.parentId === "grpB")!
    expect(syncedChildB.id).toBe("childB")
    expect(syncedChildB.pos).toEqual({ x: 3, y: 4, z: 1 })
    expect(syncedChildB.rot).toEqual({ x: 0, y: 0, z: 30 })
    expect(syncedChildB.color).toBe("#10b981")
    expect(next.find((o) => o.id === "grpB")!.pos).toEqual({ x: 10, y: 0, z: 0 })
  })

  it("syncs added and deleted children inside linked assembly groups", () => {
    const grpA = makeAssembly("grpA", { instanceGroupId: "inst-g" })
    const childA1 = makeMesh("childA1", { parentId: "grpA" })
    const grpB = makeAssembly("grpB", { instanceGroupId: "inst-g" })
    const childB1 = makeMesh("childB1", { parentId: "grpB" })

    const prev = [grpA, childA1, grpB, childB1]
    const childA2 = makeMesh("childA2", {
      parentId: "grpA",
      pos: { x: 2, y: 2, z: 0 },
    })

    const afterAdd = syncInstancesInObjects(
      prev,
      [grpA, childA1, childA2, grpB, childB1],
      makeId
    )
    const bChildrenAfterAdd = afterAdd.filter((o) => o.parentId === "grpB")
    expect(bChildrenAfterAdd).toHaveLength(2)
    expect(bChildrenAfterAdd[1].pos).toEqual({ x: 2, y: 2, z: 0 })

    const afterDelete = syncInstancesInObjects(
      afterAdd,
      afterAdd.filter((o) => o.id !== "childA2"),
      makeId
    )
    expect(afterDelete.filter((o) => o.parentId === "grpB")).toHaveLength(1)
  })

  it("syncAssemblySubtreesFromMaster clones master subtree onto target assemblies", () => {
    const grpA = makeAssembly("grpA", { instanceGroupId: "inst-g" })
    const childA = makeMesh("childA", {
      parentId: "grpA",
      pos: { x: 2, y: 3, z: 0 },
    })
    const grpB = makeAssembly("grpB", { instanceGroupId: "inst-g" })

    const linked = syncAssemblySubtreesFromMaster(
      [grpA, childA, grpB],
      "grpA",
      ["grpB"],
      makeId
    )
    const bKids = linked.filter((o) => o.parentId === "grpB")
    expect(bKids).toHaveLength(1)
    expect(bKids[0].pos).toEqual({ x: 2, y: 3, z: 0 })
  })

  it("applyCutPiecesToInstances updates all sibling instances for single and two-piece cuts", () => {
    const a = makeMesh("a", {
      instanceGroupId: "inst-cut",
      pos: { x: 0, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
    })
    const b = makeMesh("b", {
      instanceGroupId: "inst-cut",
      pos: { x: 10, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 90 },
    })
    const cutGeom = new THREE.BoxGeometry(5, 5, 5)

    // Single-piece cut (delete one side)
    const single = applyCutPiecesToInstances(
      [a, b],
      a,
      [{ geometry: cutGeom, localOffsetMm: new THREE.Vector3(10, 0, 0), suffix: "" }],
      makeId
    )
    expect(single.nextObjects).toHaveLength(2)
    expect(single.nextObjects[0].id).toBe("a")
    expect(single.nextObjects[0].instanceGroupId).toBe("inst-cut")
    expect(single.nextObjects[0].pos).toEqual({ x: 1, y: 0, z: 0 })
    // Rotated 90 deg around Z: local +X (1 cm) becomes parent +Y (1 cm)
    expect(single.nextObjects[1].pos.x).toBeCloseTo(10, 2)
    expect(single.nextObjects[1].pos.y).toBeCloseTo(1, 2)
    expect(single.nextObjects[1].instanceGroupId).toBe("inst-cut")

    // Two-piece cut (keep both sides)
    const geomA = new THREE.BoxGeometry(5, 5, 5)
    const geomB = new THREE.BoxGeometry(5, 5, 5)
    const both = applyCutPiecesToInstances(
      [a, b],
      a,
      [
        { geometry: geomA, localOffsetMm: new THREE.Vector3(-10, 0, 0), suffix: "(A)" },
        { geometry: geomB, localOffsetMm: new THREE.Vector3(10, 0, 0), suffix: "(B)" },
      ],
      makeId
    )
    expect(both.nextObjects).toHaveLength(4)
    expect(both.nextObjects[0].instanceGroupId).toBe("inst-cut")
    expect(both.nextObjects[2].instanceGroupId).toBe("inst-cut")
    expect(both.nextObjects[1].instanceGroupId).toBe(both.nextObjects[3].instanceGroupId)
    expect(both.nextObjects[1].instanceGroupId).toBeTruthy()
    expect(both.nextObjects[1].instanceGroupId).not.toBe("inst-cut")

    // Unlinked single object cut must NOT assign instanceGroupId to resulting pieces
    const solo = makeMesh("solo", { instanceGroupId: undefined })
    const soloCut = applyCutPiecesToInstances(
      [solo],
      solo,
      [
        { geometry: new THREE.BoxGeometry(5, 5, 5), localOffsetMm: new THREE.Vector3(-5, 0, 0), suffix: "" },
        { geometry: new THREE.BoxGeometry(5, 5, 5), localOffsetMm: new THREE.Vector3(5, 0, 0), suffix: "2" },
      ],
      makeId
    )
    expect(soloCut.nextObjects).toHaveLength(2)
    expect(soloCut.nextObjects[0].instanceGroupId).toBeUndefined()
    expect(soloCut.nextObjects[1].instanceGroupId).toBeUndefined()
  })
})
