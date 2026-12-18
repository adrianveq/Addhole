import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { SceneObject } from "../types/editor"
import { splitObjectByPlane } from "./cutPlaneOps"
import { parentWorldMatrix, worldMatrixOf } from "../utils/objectGroups"

function makeBox(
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
    visible: true,
    parentId: null,
    partCount: 1,
    geometry: geom,
    baseDim: { x: 2, y: 2, z: 2 },
    scale: { sx: 1, sy: 1, sz: 1 },
    pos,
    rot: { x: 0, y: 0, z: 0 },
    ...opts,
  }
}

function makeGroup(
  id: string,
  pos: { x: number; y: number; z: number },
  rot: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 }
): SceneObject {
  return {
    id,
    name: id,
    color: "#cbd5e1",
    opacity: 1,
    isHole: false,
    isAssembly: true,
    visible: true,
    parentId: null,
    partCount: 0,
    geometry: new THREE.BufferGeometry(),
    baseDim: { x: 1, y: 1, z: 1 },
    scale: { sx: 1, sy: 1, sz: 1 },
    pos,
    rot,
  }
}

function worldBoxOf(objects: SceneObject[], obj: SceneObject): THREE.Box3 {
  obj.geometry.computeBoundingBox()
  return obj.geometry.boundingBox!.clone().applyMatrix4(worldMatrixOf(objects, obj))
}

describe("splitObjectByPlane", () => {
  it("splits an ungrouped model along a world plane", () => {
    const box = makeBox("box", { x: 0, y: 0, z: 0 })
    let nextId = 1
    const res = splitObjectByPlane(
      box,
      { pos: { x: 0, y: 0, z: 1 }, rot: { x: 0, y: 0, z: 0 } },
      (p) => `${p}_${nextId++}`
    )
    expect(res).not.toBeNull()
    expect(res).toHaveLength(2)
    const [partA, partB] = res!
    const bbA = worldBoxOf([partA], partA)
    const bbB = worldBoxOf([partB], partB)
    expect(bbA.min.z).toBeCloseTo(10, 1)
    expect(bbA.max.z).toBeCloseTo(20, 1)
    expect(bbB.min.z).toBeCloseTo(0, 1)
    expect(bbB.max.z).toBeCloseTo(10, 1)
  })

  it("splits a model inside a translated and rotated group identically to an ungrouped model", () => {
    const group = makeGroup("grp", { x: 5, y: -3, z: 2 }, { x: 0, y: 0, z: 90 })
    const child = makeBox("child", { x: 1, y: 0, z: 0 }, { parentId: "grp" })
    const objects = [group, child]

    const childWorldBb = worldBoxOf(objects, child)
    const centerWorld = childWorldBb.getCenter(new THREE.Vector3())

    let nextId = 1
    const res = splitObjectByPlane(
      child,
      {
        pos: {
          x: centerWorld.x / 10,
          y: centerWorld.y / 10,
          z: centerWorld.z / 10,
        },
        rot: { x: 0, y: 90, z: 0 },
      },
      (p) => `${p}_${nextId++}`,
      "both",
      parentWorldMatrix(objects, child.parentId ?? null)
    )

    expect(res).not.toBeNull()
    expect(res).toHaveLength(2)
    const [partA, partB] = res!
    expect(partA.parentId).toBe("grp")
    expect(partB.parentId).toBe("grp")

    const afterObjects = [group, partA, partB]
    const bbA = worldBoxOf(afterObjects, partA)
    const bbB = worldBoxOf(afterObjects, partB)

    // Plane normal is +X in world space (rot.y = 90 deg), passing through centerWorld.x
    expect(bbA.min.x).toBeCloseTo(centerWorld.x, 1)
    expect(bbA.max.x).toBeCloseTo(childWorldBb.max.x, 1)
    expect(bbB.min.x).toBeCloseTo(childWorldBb.min.x, 1)
    expect(bbB.max.x).toBeCloseTo(centerWorld.x, 1)

    // Y and Z extents remain unchanged in world space
    expect(bbA.min.y).toBeCloseTo(childWorldBb.min.y, 1)
    expect(bbA.max.y).toBeCloseTo(childWorldBb.max.y, 1)
    expect(bbB.min.z).toBeCloseTo(childWorldBb.min.z, 1)
    expect(bbB.max.z).toBeCloseTo(childWorldBb.max.z, 1)
  })
})
