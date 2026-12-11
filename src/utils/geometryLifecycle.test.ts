import { describe, it, expect, vi } from "vitest"
import * as THREE from "three"
import { retainGeometry, releaseGeometry } from "./geometryLifecycle"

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
})
