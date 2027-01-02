import { describe, expect, it } from "vitest"
import {
  type BoundaryEdge,
  filterDrawingBoundaryEdges,
  filterSmoothBoundarySeams,
} from "./drawingSeamFilter"

const COS_22 = Math.cos((22 * Math.PI) / 180)

function makeEdge(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  nx: number,
  ny: number,
  nz: number
): BoundaryEdge {
  const len = Math.hypot(nx, ny, nz) || 1
  return {
    ax,
    ay,
    az,
    bx,
    by,
    bz,
    n1x: nx / len,
    n1y: ny / len,
    n1z: nz / len,
    minX: Math.min(ax, bx),
    maxX: Math.max(ax, bx),
    minY: Math.min(ay, by),
    maxY: Math.max(ay, by),
    minZ: Math.min(az, bz),
    maxZ: Math.max(az, bz),
  }
}

describe("filterSmoothBoundarySeams", () => {
  it("suppresses CSG T-junction seams on smooth chamfer/cone surfaces", () => {
    const longEdge = makeEdge(0, 0, 0, 10, 0, 0, 0, -0.2, 0.98)
    const sub1 = makeEdge(0, 0.005, 0, 5, 0.005, 0, 0, 0.0, 1.0)
    const sub2 = makeEdge(5, 0.005, 0, 10, 0.005, 0, 0, 0.0, 1.0)

    const { hard, smoothPairs } = filterSmoothBoundarySeams(
      [longEdge, sub1, sub2],
      COS_22
    )
    expect(hard).toHaveLength(0)
    expect(smoothPairs).toHaveLength(2)
  })

  it("keeps sharp creases even when overlapping", () => {
    const a = makeEdge(0, 0, 0, 10, 0, 0, 0, 0, 1)
    const b = makeEdge(0, 0.002, 0, 10, 0.002, 0, 0, 1, 0)

    const { hard, smoothPairs } = filterSmoothBoundarySeams([a, b], COS_22)
    expect(hard).toHaveLength(2)
    expect(smoothPairs).toHaveLength(0)
  })
})

describe("filterDrawingBoundaryEdges", () => {
  it("drops isolated unpaired boundary/T-junction edges on flat planes", () => {
    const stray = makeEdge(0, 0, 0, 10, 10, 0, 0, 0, 1)
    const { hard, smoothPairs } = filterDrawingBoundaryEdges([stray], COS_22)
    expect(hard).toHaveLength(0)
    expect(smoothPairs).toHaveLength(0)
  })

  it("keeps sharp overlapping boundary pairs and suppresses smooth ones", () => {
    const sharpA = makeEdge(0, 0, 0, 10, 0, 0, 0, 0, 1)
    const sharpB = makeEdge(0, 0.002, 0, 10, 0.002, 0, 0, 1, 0)
    const smoothA = makeEdge(0, 20, 0, 10, 20, 0, 0, 0, 1)
    const smoothB = makeEdge(0, 20.002, 0, 5, 20.002, 0, 0, 0, 1)

    const { hard, smoothPairs } = filterDrawingBoundaryEdges(
      [sharpA, sharpB, smoothA, smoothB],
      COS_22
    )
    expect(hard).toHaveLength(2)
    expect(smoothPairs).toHaveLength(1)
  })
})
