import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { checkMeshWatertight } from "./meshWatertight"
import { applyTextArcAndOffset } from "./textShape"

function makeExtrudedLetterRing(): THREE.BufferGeometry {
  const outer = new THREE.Shape()
  outer.absarc(0, 0, 12, 0, Math.PI * 2, false)

  const hole = new THREE.Path()
  hole.absarc(0, 0, 6.5, 0, Math.PI * 2, true)
  outer.holes.push(hole)

  const geom = new THREE.ExtrudeGeometry(outer, {
    depth: 4,
    bevelEnabled: false,
    curveSegments: 16,
  })
  geom.computeBoundingBox()
  const bb = geom.boundingBox!
  geom.translate(
    -(bb.min.x + bb.max.x) / 2,
    -(bb.min.y + bb.max.y) / 2,
    -bb.min.z
  )
  return geom
}

describe("textShape bending watertightness", () => {
  it("keeps extruded ring with hole watertight across positive and negative bend radii", () => {
    const radii = [0, 25, -25, 10, -10]
    for (const r of radii) {
      const base = makeExtrudedLetterRing()
      const bent = applyTextArcAndOffset(base, r, 0, 24)
      const report = checkMeshWatertight(bent)
      expect(report.openEdgeCount, `bendRadius=${r} open edges`).toBe(0)
      expect(report.isWatertight, `bendRadius=${r} watertight`).toBe(true)
      bent.dispose()
      if (bent !== base) base.dispose()
    }
  })
})
