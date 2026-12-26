import { describe, expect, it } from "vitest"
import * as THREE from "three"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import {
  applyDeformModifier,
  bakeDeformModifier,
  deformGeometry,
  sanitizeDeformParams,
} from "./deformOps"
import { DEFAULT_DEFORM_PARAMS, SceneObject } from "../types/editor"

function countBoundaryEdges(geometry: THREE.BufferGeometry): number {
  const stripped = geometry.clone()
  stripped.deleteAttribute("normal")
  stripped.deleteAttribute("color")
  const welded = mergeVertices(stripped, 1e-4)
  stripped.dispose()
  const index = welded.index!
  const edgeCounts = new Map<string, number>()
  for (let i = 0; i < index.count; i += 3) {
    const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]
    for (let e = 0; e < 3; e++) {
      const a = tri[e]
      const b = tri[(e + 1) % 3]
      const key = a < b ? `${a}_${b}` : `${b}_${a}`
      edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1)
    }
  }
  welded.dispose()
  let boundary = 0
  for (const c of edgeCounts.values()) {
    if (c !== 2) boundary++
  }
  return boundary
}

function getTriangleCount(geometry: THREE.BufferGeometry): number {
  const idx = geometry.index
  const pos = geometry.getAttribute("position")
  return idx ? idx.count / 3 : pos.count / 3
}

function expectNoDegenerateTriangles(geometry: THREE.BufferGeometry): void {
  const pos = geometry.getAttribute("position")
  const idx = geometry.index
  const triCount = getTriangleCount(geometry)
  expect(triCount).toBeGreaterThan(0)

  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
    a.fromBufferAttribute(pos, i0)
    b.fromBufferAttribute(pos, i1)
    c.fromBufferAttribute(pos, i2)
    ab.subVectors(b, a)
    ac.subVectors(c, a)
    expect(ab.cross(ac).lengthSq()).toBeGreaterThan(1e-12)
  }
}

function expectAllFinitePositions(geometry: THREE.BufferGeometry): void {
  const pos = geometry.getAttribute("position")
  for (let i = 0; i < pos.count * 3; i++) {
    expect(Number.isFinite(pos.array[i])).toBe(true)
  }
}

describe("deformOps", () => {
  it("subdivides and deforms a box while keeping the mesh watertight", () => {
    const box = new THREE.BoxGeometry(20, 20, 40)
    const deformed = deformGeometry(box, {
      axis: "z",
      taper: -0.4,
      twistDeg: 90,
      rangeMin: 0.25,
      rangeMax: 0.75,
    })

    const pos = deformed.getAttribute("position")
    expect(pos.count).toBeGreaterThan(24)
    for (let i = 0; i < pos.count * 3; i++) {
      expect(Number.isFinite(pos.array[i])).toBe(true)
    }
    expect(countBoundaryEdges(deformed)).toBe(0)

    box.dispose()
    deformed.dispose()
  })

  it("handles exact vertex plane hits without degenerate zero-area triangles", () => {
    const box = new THREE.BoxGeometry(20, 20, 20, 1, 1, 2)
    const deformed = deformGeometry(box, {
      axis: "z",
      taper: 0.5,
      twistDeg: 45,
      rangeMin: 0.5,
      rangeMax: 1,
    })

    const pos = deformed.getAttribute("position")
    const idx = deformed.index
    const triCount = idx ? idx.count / 3 : pos.count / 3
    expect(triCount).toBeGreaterThan(0)

    const a = new THREE.Vector3()
    const b = new THREE.Vector3()
    const c = new THREE.Vector3()
    const ab = new THREE.Vector3()
    const ac = new THREE.Vector3()
    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
      a.fromBufferAttribute(pos, i0)
      b.fromBufferAttribute(pos, i1)
      c.fromBufferAttribute(pos, i2)
      ab.subVectors(b, a)
      ac.subVectors(c, a)
      expect(ab.cross(ac).lengthSq()).toBeGreaterThan(1e-12)
    }

    box.dispose()
    deformed.dispose()
  })

  it("sanitizes inverted or zero-span ranges and applies/resets/bakes non-destructively", () => {
    const sanitized = sanitizeDeformParams({
      axis: "y",
      taper: 0.3,
      twistDeg: 60,
      rangeMin: 0.8,
      rangeMax: 0.2,
    })
    expect(sanitized.rangeMin).toBe(0.2)
    expect(sanitized.rangeMax).toBe(0.8)

    const zeroSpan = sanitizeDeformParams({
      axis: "z",
      taper: 0.2,
      twistDeg: 30,
      rangeMin: 0.5,
      rangeMax: 0.5,
    })
    const box = new THREE.BoxGeometry(10, 10, 10)
    const obj: SceneObject = {
      id: "obj-1",
      name: "Box",
      color: "#ffffff",
      isHole: false,
      partCount: 1,
      visible: true,
      geometry: box,
      primitiveKind: "box",
      baseDim: { x: 1, y: 1, z: 1 },
      scale: { sx: 1, sy: 1, sz: 1 },
      pos: { x: 0, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
    }

    const deformedObj = applyDeformModifier(obj, zeroSpan)
    expect(deformedObj.deformBaseGeometry).toBe(box)
    expect(deformedObj.deform).toEqual(zeroSpan)

    const resetObj = applyDeformModifier(deformedObj, DEFAULT_DEFORM_PARAMS)
    expect(resetObj.deform).toBeUndefined()
    expect(resetObj.deformBaseGeometry).toBeUndefined()

    const bakedObj = bakeDeformModifier(deformedObj)
    expect(bakedObj.deform).toBeUndefined()
    expect(bakedObj.deformBaseGeometry).toBeUndefined()
    expect(bakedObj.primitiveKind).toBeUndefined()

    box.dispose()
    deformedObj.geometry.dispose()
    resetObj.geometry.dispose()
  })

  it("bends a mesh watertightly along a full or partial zone", () => {
    const box = new THREE.BoxGeometry(6, 6, 40)
    const bent = deformGeometry(box, {
      axis: "y",
      taper: 0,
      twistDeg: 0,
      bendDeg: 90,
      rangeMin: 0.4,
      rangeMax: 0.6,
    })

    const pos = bent.getAttribute("position")
    expect(pos.count).toBeGreaterThan(24)
    for (let i = 0; i < pos.count * 3; i++) {
      expect(Number.isFinite(pos.array[i])).toBe(true)
    }
    expect(countBoundaryEdges(bent)).toBe(0)

    // Bending around Y curves Z-height symmetrically toward +X
    bent.computeBoundingBox()
    expect(bent.boundingBox!.max.x).toBeGreaterThan(5)
    expect(bent.boundingBox!.min.z).toBeCloseTo(-bent.boundingBox!.max.z, 3)

    box.dispose()
    bent.dispose()
  })

  it("defaults bendDeg and bendDir for legacy params without bend fields", () => {
    const legacy = sanitizeDeformParams({
      axis: "z",
      taper: 0.1,
      twistDeg: 0,
      rangeMin: 0,
      rangeMax: 1,
    })
    expect(legacy.bendDeg).toBe(0)
    expect(legacy.bendDir).toBe(0)
  })

  it("produces clean linear O(N) quad bands on a twisted box (360 deg)", () => {
    const box = new THREE.BoxGeometry(20, 20, 40)
    const deformed = deformGeometry(box, {
      axis: "z",
      taper: 0,
      twistDeg: 360,
      rangeMin: 0,
      rangeMax: 1,
    })

    // 24 segments: 4 side walls * 24 bands * 2 tris + 4 cap tris = 196 triangles
    expect(getTriangleCount(deformed)).toBe(196)
    expectAllFinitePositions(deformed)
    expectNoDegenerateTriangles(deformed)
    expect(countBoundaryEdges(deformed)).toBe(0)

    box.dispose()
    deformed.dispose()
  })

  it("produces clean linear O(N) quad bands on a twisted cylinder (180 deg)", () => {
    const cyl = new THREE.CylinderGeometry(10, 10, 40, 24)
    const deformed = deformGeometry(cyl, {
      axis: "y",
      taper: 0,
      twistDeg: 180,
      rangeMin: 0,
      rangeMax: 1,
    })

    // 16 segments: 24 side faces * 16 bands * 2 tris + 24 * 2 cap tris = 816 triangles
    expect(getTriangleCount(deformed)).toBeLessThanOrEqual(860)
    expect(getTriangleCount(deformed)).toBe(816)
    expectAllFinitePositions(deformed)
    expectNoDegenerateTriangles(deformed)
    expect(countBoundaryEdges(deformed)).toBe(0)

    cyl.dispose()
    deformed.dispose()
  })

  it("preserves collinear vertical edges on a multi-column box under twist", () => {
    const box = new THREE.BoxGeometry(20, 20, 40, 3, 1, 1)
    const deformed = deformGeometry(box, {
      axis: "z",
      taper: 0,
      twistDeg: 180,
      rangeMin: 0,
      rangeMax: 1,
    })

    // 16 bands along Z:
    // +X/-X faces (1 col each): 2 * 16 * 2 = 64
    // +Y/-Y faces (3 cols each): 2 * 3 * 16 * 2 = 192
    // +Z/-Z caps (3 cols each): 2 * 3 * 2 = 12
    // Total = 268 triangles
    expect(getTriangleCount(deformed)).toBe(268)
    expectAllFinitePositions(deformed)
    expectNoDegenerateTriangles(deformed)
    expect(countBoundaryEdges(deformed)).toBe(0)

    box.dispose()
    deformed.dispose()
  })

  it("keeps curved sphere meshes watertight under combined twist and bend", () => {
    const sphere = new THREE.SphereGeometry(15, 16, 12)
    const deformed = deformGeometry(sphere, {
      axis: "y",
      taper: 0,
      twistDeg: 180,
      bendDeg: 90,
      rangeMin: 0,
      rangeMax: 1,
    })

    expectAllFinitePositions(deformed)
    expectNoDegenerateTriangles(deformed)
    expect(countBoundaryEdges(deformed)).toBe(0)

    sphere.dispose()
    deformed.dispose()
  })

  it("handles rotated diamond exact-vertex plane hits watertightly", () => {
    const box = new THREE.BoxGeometry(20, 20, 20)
    box.rotateX(Math.PI / 4)
    box.rotateY(Math.PI / 4)
    const deformed = deformGeometry(box, {
      axis: "z",
      taper: -0.25,
      twistDeg: 90,
      rangeMin: 0,
      rangeMax: 1,
    })

    expectAllFinitePositions(deformed)
    expectNoDegenerateTriangles(deformed)
    expect(countBoundaryEdges(deformed)).toBe(0)

    box.dispose()
    deformed.dispose()
  })

  it("preserves vertex color seams without merging across differing colors", () => {
    const box = new THREE.BoxGeometry(20, 20, 40)
    const nonIdx = box.toNonIndexed()
    box.dispose()
    const pos = nonIdx.getAttribute("position")
    const colors = new Float32Array(pos.count * 3)
    // Paint every alternating triangle on the same face with distinct red vs blue.
    for (let t = 0; t < pos.count / 3; t++) {
      const isEven = t % 2 === 0
      for (let v = 0; v < 3; v++) {
        const base = (t * 3 + v) * 3
        colors[base] = isEven ? 1 : 0
        colors[base + 1] = 0
        colors[base + 2] = isEven ? 0 : 1
      }
    }
    nonIdx.setAttribute("color", new THREE.BufferAttribute(colors, 3))

    const deformed = deformGeometry(nonIdx, {
      axis: "z",
      taper: 0,
      twistDeg: 180,
      rangeMin: 0,
      rangeMax: 1,
    })

    const colorOut = deformed.getAttribute("color")
    expect(colorOut).toBeDefined()
    for (let i = 0; i < colorOut.count * 3; i++) {
      expect(Number.isFinite(colorOut.array[i])).toBe(true)
    }
    const idxOut = deformed.index
    const triCountOut = getTriangleCount(deformed)
    let redTris = 0
    let blueTris = 0
    for (let t = 0; t < triCountOut; t++) {
      const i0 = idxOut ? idxOut.getX(t * 3) : t * 3
      const i1 = idxOut ? idxOut.getX(t * 3 + 1) : t * 3 + 1
      const i2 = idxOut ? idxOut.getX(t * 3 + 2) : t * 3 + 2
      const r0 = colorOut.getX(i0)
      const r1 = colorOut.getX(i1)
      const r2 = colorOut.getX(i2)
      const b0 = colorOut.getZ(i0)
      const b1 = colorOut.getZ(i1)
      const b2 = colorOut.getZ(i2)
      if (r0 > 0.99 && r1 > 0.99 && r2 > 0.99 && b0 < 0.01 && b1 < 0.01 && b2 < 0.01) {
        redTris++
      } else if (b0 > 0.99 && b1 > 0.99 && b2 > 0.99 && r0 < 0.01 && r1 < 0.01 && r2 < 0.01) {
        blueTris++
      }
    }
    expect(redTris).toBeGreaterThan(0)
    expect(blueTris).toBeGreaterThan(0)
    expect(redTris + blueTris).toBe(triCountOut)
    expectAllFinitePositions(deformed)
    expectNoDegenerateTriangles(deformed)
    expect(countBoundaryEdges(deformed)).toBe(0)

    nonIdx.dispose()
    deformed.dispose()
  })

  it("skips slicing entirely on dense organic indexed meshes", () => {
    const sphere = new THREE.SphereGeometry(50, 64, 48)
    const baseTriCount = getTriangleCount(sphere)
    const deformed = deformGeometry(sphere, {
      axis: "y",
      taper: 0,
      twistDeg: 180,
      bendDeg: 90,
      rangeMin: 0,
      rangeMax: 1,
    })

    expect(getTriangleCount(deformed)).toBe(baseTriCount)
    expectAllFinitePositions(deformed)
    expectNoDegenerateTriangles(deformed)
    expect(countBoundaryEdges(deformed)).toBe(0)

    sphere.dispose()
    deformed.dispose()
  })

  it("skips slicing and mergeVertices on dense organic non-indexed meshes", () => {
    const sphere = new THREE.SphereGeometry(50, 64, 48).toNonIndexed()
    const baseTriCount = getTriangleCount(sphere)
    const deformed = deformGeometry(sphere, {
      axis: "y",
      taper: 0,
      twistDeg: 180,
      rangeMin: 0,
      rangeMax: 1,
    })

    expect(getTriangleCount(deformed)).toBe(baseTriCount)
    expectAllFinitePositions(deformed)
    expect(countBoundaryEdges(deformed)).toBe(0)

    sphere.dispose()
    deformed.dispose()
  })

  it("skips slicing on a pre-subdivided box with sufficient density", () => {
    const box = new THREE.BoxGeometry(20, 20, 40, 1, 1, 24)
    const baseTriCount = getTriangleCount(box)
    const deformed = deformGeometry(box, {
      axis: "z",
      taper: 0,
      twistDeg: 360,
      rangeMin: 0,
      rangeMax: 1,
    })

    expect(getTriangleCount(deformed)).toBe(baseTriCount)
    expectAllFinitePositions(deformed)
    expectNoDegenerateTriangles(deformed)
    expect(countBoundaryEdges(deformed)).toBe(0)

    box.dispose()
    deformed.dispose()
  })

  it("keeps coarse pedestal planes while pruning dense sphere planes on hybrid meshes", () => {
    const pedestal = new THREE.BoxGeometry(30, 30, 20)
    pedestal.translate(0, 0, 10)
    const sphere = new THREE.SphereGeometry(40, 48, 36)
    sphere.translate(0, 0, 60)

    const pNon = pedestal.toNonIndexed()
    const sNon = sphere.toNonIndexed()
    const pArr = pNon.getAttribute("position").array as Float32Array
    const sArr = sNon.getAttribute("position").array as Float32Array
    const combinedPos = new Float32Array(pArr.length + sArr.length)
    combinedPos.set(pArr, 0)
    combinedPos.set(sArr, pArr.length)

    const hybrid = new THREE.BufferGeometry()
    hybrid.setAttribute("position", new THREE.BufferAttribute(combinedPos, 3))
    const baseTriCount = getTriangleCount(hybrid)

    const deformed = deformGeometry(hybrid, {
      axis: "z",
      taper: 0,
      twistDeg: 180,
      rangeMin: 0,
      rangeMax: 1,
    })

    const outTriCount = getTriangleCount(deformed)
    expect(outTriCount).toBeGreaterThan(baseTriCount)
    expect(outTriCount).toBeLessThan(baseTriCount + 200)
    expectAllFinitePositions(deformed)
    expect(countBoundaryEdges(deformed)).toBe(0)

    pedestal.dispose()
    sphere.dispose()
    pNon.dispose()
    sNon.dispose()
    hybrid.dispose()
    deformed.dispose()
  })

  it("bends a bar into a full 360 degree circle watertightly", () => {
    const barLen = 40
    const box = new THREE.BoxGeometry(6, 6, barLen)
    const params = {
      axis: "y" as const,
      taper: 0,
      twistDeg: 0,
      bendDeg: 360,
      rangeMin: 0,
      rangeMax: 1,
    }
    const bentPreview = deformGeometry(box, params, undefined, { preview: true })
    const idx = bentPreview.index!
    const edgeCounts = new Map<string, number>()
    for (let i = 0; i < idx.count; i += 3) {
      const tri = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)]
      for (let e = 0; e < 3; e++) {
        const a = tri[e]
        const b = tri[(e + 1) % 3]
        const key = a < b ? `${a}_${b}` : `${b}_${a}`
        edgeCounts.set(key, (edgeCounts.get(key) ?? 0) + 1)
      }
    }
    let badEdges = 0
    for (const c of edgeCounts.values()) {
      if (c !== 2) badEdges++
    }
    expect(badEdges).toBe(0)
    bentPreview.dispose()

    const bent = deformGeometry(box, params)
    expectAllFinitePositions(bent)
    expectNoDegenerateTriangles(bent)
    // At exactly 360° the two end caps coincide along the 4 outer seam edges, so
    // post-hoc position welding joins those 4 edges into 4-triangle creases.
    expect(countBoundaryEdges(bent)).toBe(4)

    // With full 360° bend around Y, centerline radius = barLen / (2π),
    // outer radius = R + 3 -> diameter in X and Z ≈ 2 * (R + 3).
    bent.computeBoundingBox()
    const bb = bent.boundingBox!
    const expectedR = barLen / (2 * Math.PI)
    const expectedOuter = expectedR + 3
    expect(bb.max.z).toBeCloseTo(expectedOuter, 0)
    expect(bb.min.z).toBeCloseTo(-expectedOuter, 0)
    expect(bb.min.x).toBeCloseTo(-3, 0)
    expect(bb.max.x).toBeCloseTo(2 * expectedR + 3, 0)

    box.dispose()
    bent.dispose()
  })
})
