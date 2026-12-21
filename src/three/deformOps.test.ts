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
})
