import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { SceneObject } from "../types/editor"
import { computeExportVolumeStats } from "./exportVolume"

function makeBoxObj(
  id: string,
  sizeMm: number,
  opts: Partial<SceneObject> = {}
): SceneObject {
  const geom = new THREE.BoxGeometry(sizeMm, sizeMm, sizeMm)
  return {
    id,
    name: id,
    color: "#E2E8F0",
    opacity: 1,
    isHole: false,
    parentId: null,
    partCount: 1,
    visible: true,
    geometry: geom,
    baseDim: { x: sizeMm / 10, y: sizeMm / 10, z: sizeMm / 10 },
    scale: { sx: 1, sy: 1, sz: 1 },
    pos: { x: 0, y: 0, z: 0 },
    rot: { x: 0, y: 0, z: 0 },
    ...opts,
  }
}

describe("computeExportVolumeStats", () => {
  it("computes exact volume and triangle count for a 20mm cube", () => {
    const box = makeBoxObj("b1", 20)
    const stats = computeExportVolumeStats([box], [box])
    expect(stats.volumeCm3).toBeCloseTo(8, 3)
    expect(stats.triangleCount).toBe(12)
    expect(stats.partCount).toBe(1)
    expect(stats.hasNonWatertight).toBe(false)
    box.geometry.dispose()
  })

  it("applies object scale to volume calculation", () => {
    const box = makeBoxObj("b1", 20, { scale: { sx: 2, sy: 1.5, sz: 1 } })
    const stats = computeExportVolumeStats([box], [box])
    expect(stats.volumeCm3).toBeCloseTo(24, 3)
    box.geometry.dispose()
  })

  it("subtracts hole volume inside an assembly fallback walk", () => {
    const grp = makeBoxObj("grp", 0, { isAssembly: true })
    const solid = makeBoxObj("solid", 20, { parentId: "grp" })
    const hole = makeBoxObj("hole", 10, { parentId: "grp", isHole: true })
    const stats = computeExportVolumeStats([grp, solid, hole], [grp])
    expect(stats.volumeCm3).toBeCloseTo(7, 3)
    expect(stats.partCount).toBe(1)
    grp.geometry.dispose()
    solid.geometry.dispose()
    hole.geometry.dispose()
  })
})
