import assert from "node:assert/strict"
import { test } from "vitest"
import { BufferGeometry, Float32BufferAttribute } from "three"
import { unshrinkWeldedVertices } from "../src/three/hardEdgeUnshrink.ts"

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} != ${expected}`)

test("performs two simultaneous inverse-Laplacian passes without changing indices", () => {
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new Float32BufferAttribute([
    0, 0, 0, 1, 0, 0, 0, 1, 0, 7, 7, 7,
  ], 3))
  geometry.setIndex([0, 1, 2])
  const indices = Array.from(geometry.index.array)
  unshrinkWeldedVertices(geometry, 10)
  const position = geometry.getAttribute("position")
  close(position.getX(0), -0.52)
  close(position.getY(0), -0.52)
  close(position.getX(1), 2.04)
  close(position.getY(1), -0.52)
  close(position.getX(3), 7)
  assert.deepEqual(Array.from(geometry.index.array), indices)
})

test("welds duplicate non-indexed vertices, deduplicates neighbors and clamps each pass", () => {
  const geometry = new BufferGeometry()
  geometry.setAttribute("position", new Float32BufferAttribute([
    0, 0, 0, 1, 0, 0, 0, 1, 0,
    0.000001, 0, 0, 0, 1, 0, 1, 0, 0,
  ], 3))
  unshrinkWeldedVertices(geometry, 1)
  const position = geometry.getAttribute("position")
  close(position.getX(0), -0.28 / Math.SQRT2)
  close(position.getY(0), -0.28 / Math.SQRT2)
  for (const [a, b] of [[0, 3], [1, 5], [2, 4]]) {
    assert.deepEqual(
      [position.getX(a), position.getY(a), position.getZ(a)],
      [position.getX(b), position.getY(b), position.getZ(b)]
    )
  }
})
