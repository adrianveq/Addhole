import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { SceneObject } from "../types/editor"
import {
  computeSoloOtherIds,
  resolveAutoIncludedSoloIds,
  resolveSoloVisibility,
} from "./useSoloMode"

function makeObj(id: string, overrides?: Partial<SceneObject>): SceneObject {
  return {
    id,
    name: id,
    type: "mesh",
    geometry: new THREE.BoxGeometry(10, 10, 10),
    color: "#E2E8F0",
    visible: true,
    isHole: false,
    pos: { x: 0, y: 0, z: 0 },
    rot: { x: 0, y: 0, z: 0 },
    scale: { sx: 1, sy: 1, sz: 1 },
    baseDim: { x: 1, y: 1, z: 1 },
    partCount: 1,
    parentId: null,
    ...overrides,
  }
}

describe("computeSoloOtherIds", () => {
  it("returns empty set when soloIds is null or empty", () => {
    const objs = [makeObj("a"), makeObj("b")]
    expect(computeSoloOtherIds(objs, null).size).toBe(0)
    expect(computeSoloOtherIds(objs, []).size).toBe(0)
  })

  it("excludes soloed object and marks others", () => {
    const others = computeSoloOtherIds([makeObj("a"), makeObj("b")], ["a"])
    expect(others.has("a")).toBe(false)
    expect(others.has("b")).toBe(true)
  })

  it("keeps descendants of a soloed group and hides unrelated groups", () => {
    const g1 = makeObj("g1", { isAssembly: true })
    const c1 = makeObj("c1", { parentId: "g1" })
    const g2 = makeObj("g2", { isAssembly: true })
    const c2 = makeObj("c2", { parentId: "g2" })
    const objs = [g1, c1, g2, c2]

    const others = computeSoloOtherIds(objs, ["g1"])
    expect(others.has("g1")).toBe(false)
    expect(others.has("c1")).toBe(false)
    expect(others.has("g2")).toBe(true)
    expect(others.has("c2")).toBe(true)
  })

  it("keeps ancestor container assembly when soloing a child", () => {
    const g = makeObj("g", { isAssembly: true })
    const c1 = makeObj("c1", { parentId: "g" })
    const c2 = makeObj("c2", { parentId: "g" })
    const others = computeSoloOtherIds([g, c1, c2], ["c1"])
    expect(others.has("g")).toBe(false)
    expect(others.has("c1")).toBe(false)
    expect(others.has("c2")).toBe(true)
  })
})

describe("resolveAutoIncludedSoloIds", () => {
  it("auto-includes newly created objects while in Solo Mode", () => {
    const res = resolveAutoIncludedSoloIds(
      new Set(["a", "b"]),
      [makeObj("a"), makeObj("b"), makeObj("c")],
      ["a"]
    )
    expect(res.autoExit).toBe(false)
    expect(res.nextSoloIds).toEqual(["a", "c"])
  })

  it("auto-exits when the last soloed object is deleted", () => {
    const res = resolveAutoIncludedSoloIds(
      new Set(["a", "b"]),
      [makeObj("b")],
      ["a"]
    )
    expect(res.autoExit).toBe(true)
    expect(res.nextSoloIds).toBeNull()
  })

  it("auto-exits when most soloed objects disappear at once", () => {
    const res = resolveAutoIncludedSoloIds(
      new Set(["a", "b", "c", "d"]),
      [makeObj("a"), makeObj("x")],
      ["a", "b", "c"]
    )
    expect(res.autoExit).toBe(true)
    expect(res.nextSoloIds).toBeNull()
  })
})

describe("resolveSoloVisibility", () => {
  it("returns null sets when off and routes ghost/hide cleanly", () => {
    const objs = [makeObj("a"), makeObj("b")]
    expect(resolveSoloVisibility(objs, ["a"], "off")).toEqual({
      ghostIds: null,
      hiddenIds: null,
    })
    const ghost = resolveSoloVisibility(objs, ["a"], "ghost")
    expect(ghost.ghostIds?.has("b")).toBe(true)
    expect(ghost.hiddenIds).toBeNull()
    const hide = resolveSoloVisibility(objs, ["a"], "hide")
    expect(hide.hiddenIds?.has("b")).toBe(true)
    expect(hide.ghostIds).toBeNull()
  })
})
