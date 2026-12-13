import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { simplifyMeshQEM } from "./meshSimplify"

describe("simplifyMeshQEM", () => {
  it("reduces triangle count on a dense sphere quickly and produces valid geometry", () => {
    const sphere = new THREE.SphereGeometry(10, 48, 32)
    const origTris = sphere.index ? sphere.index.count / 3 : sphere.attributes.position.count / 3

    const t0 = performance.now()
    const simplified = simplifyMeshQEM(sphere, 0.5)
    const elapsed = performance.now() - t0

    const pos = simplified.getAttribute("position")
    const newTris = pos.count / 3

    expect(newTris).toBeLessThan(origTris * 0.65)
    expect(newTris).toBeGreaterThan(12)
    expect(elapsed).toBeLessThan(1000)

    for (let i = 0; i < pos.array.length; i++) {
      expect(Number.isFinite(pos.array[i])).toBe(true)
    }

    sphere.dispose()
    simplified.dispose()
  })

  it("returns a clone when mesh has <= 12 triangles", () => {
    const box = new THREE.BoxGeometry(2, 2, 2)
    const simplified = simplifyMeshQEM(box, 0.5)
    const triCount = simplified.index
      ? simplified.index.count / 3
      : simplified.attributes.position.count / 3
    expect(triCount).toBe(12)
    box.dispose()
    simplified.dispose()
  })
})
