import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { sliceMeshLoopClosestToPoint } from "./autoLoopCut"
import { resampleAndSnapClosedLoop, snapPointToMeshSurface } from "./curveSurfaceSnap"

function makeBeveledBlock(): THREE.BufferGeometry {
  const w = 40
  const h = 30
  const r = 12
  const shape = new THREE.Shape()
  shape.moveTo(-w / 2, -h / 2)
  shape.lineTo(w / 2, -h / 2)
  shape.lineTo(w / 2, h / 2)
  shape.lineTo(-w / 2 + r, h / 2)
  shape.absarc(-w / 2 + r, h / 2 - r, r, Math.PI / 2, Math.PI, false)
  shape.lineTo(-w / 2, -h / 2)

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 40,
    bevelEnabled: false,
    curveSegments: 8,
  })
  geom.center()
  return geom
}

describe("curveSurfaceSnap", () => {
  it("resampleAndSnapClosedLoop keeps all points on the surface", () => {
    const geom = makeBeveledBlock()
    const slice = sliceMeshLoopClosestToPoint(geom, new THREE.Vector3(0, 15, 0), new THREE.Vector3(0, 0, 1))
    expect(slice).not.toBeNull()
    const initial = slice!.points.slice(0, 6).map((p) => ({
      pos: { x: p.x, y: p.y, z: p.z },
      normal: { x: 0, y: 0, z: 1 },
    }))
    const resampled = resampleAndSnapClosedLoop(initial, 24, geom)
    expect(resampled).toHaveLength(24)
    for (const p of resampled) {
      const v = new THREE.Vector3(p.pos.x, p.pos.y, p.pos.z)
      const snapped = snapPointToMeshSurface(geom, v)
      expect(v.distanceTo(snapped)).toBeLessThan(1e-4)
    }
    geom.dispose()
  })
})
