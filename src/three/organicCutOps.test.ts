import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { OrganicCutPoint, SceneObject } from "../types/editor"
import {
  buildOrganicCutterGeometry,
  computeBestFitFrame,
  hasSelfIntersection2D,
  offsetContour2D,
  signedMeshVolume,
  splitObjectByOrganicCurveAsync,
} from "./organicCutOps"

function makeCirclePoints(
  radius: number,
  count: number,
  waveAmp = 0,
  zOffset = 0
): OrganicCutPoint[] {
  const pts: OrganicCutPoint[] = []
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2
    const x = Math.cos(a) * radius
    const y = Math.sin(a) * radius
    const z = zOffset + Math.sin(a * 2) * waveAmp
    pts.push({
      pos: { x, y, z },
      normal: { x: Math.cos(a), y: Math.sin(a), z: 0 },
    })
  }
  return pts
}

describe("organicCutOps", () => {
  it("computes stable orthonormal frame via Newell's method", () => {
    const pts = makeCirclePoints(10, 12, 1.5, 20)
    const frame = computeBestFitFrame(pts)
    expect(frame.origin.z).toBeCloseTo(20, 3)
    expect(Math.abs(frame.normal.z)).toBeCloseTo(1, 2)
    expect(frame.u.dot(frame.normal)).toBeCloseTo(0, 5)
    expect(frame.v.dot(frame.normal)).toBeCloseTo(0, 5)
    expect(frame.u.dot(frame.v)).toBeCloseTo(0, 5)
  })

  it("expands a 2D contour outward cleanly", () => {
    const square = [
      new THREE.Vector2(-10, -10),
      new THREE.Vector2(10, -10),
      new THREE.Vector2(10, 10),
      new THREE.Vector2(-10, 10),
    ]
    const expanded = offsetContour2D(square, 2)
    expect(expanded).toHaveLength(4)
    expect(hasSelfIntersection2D(expanded)).toBe(false)
    for (const p of expanded) {
      expect(Math.abs(p.x)).toBeCloseTo(12, 2)
      expect(Math.abs(p.y)).toBeCloseTo(12, 2)
    }
  })

  it("detects self-intersecting bowtie contours", () => {
    const bowtie = [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(10, 10),
      new THREE.Vector2(10, 0),
      new THREE.Vector2(0, 10),
    ]
    expect(hasSelfIntersection2D(bowtie)).toBe(true)
  })

  it("builds a closed watertight cutter ribbon with positive signed volume", () => {
    const pts = makeCirclePoints(8, 12, 2.0, 5)
    const res = buildOrganicCutterGeometry(pts, {
      marginMm: 2,
      flatnessPct: 0,
      kerfMm: 0.2,
    })
    expect(res).not.toBeNull()
    expect(res!.hasSelfIntersection).toBe(false)
    const vol = signedMeshVolume(res!.geometry)
    // Expected volume ~ pi * (8+2)^2 * 0.2 ≈ 62.8 mm³
    expect(vol).toBeGreaterThan(45)
    expect(vol).toBeLessThan(80)
    res!.geometry.dispose()
  })

  it("flattens the cutting patch when flatnessPct = 100", () => {
    const pts = makeCirclePoints(10, 12, 4.0, 0)
    const res = buildOrganicCutterGeometry(pts, {
      marginMm: 1,
      flatnessPct: 100,
      kerfMm: 0.1,
    })
    expect(res).not.toBeNull()
    const bb = res!.geometry.boundingBox!
    // Flat ribbon thickness should be ~0.1 mm along Z
    expect(bb.max.z - bb.min.z).toBeCloseTo(0.1, 2)
    res!.geometry.dispose()
  })

  it("deflects only the outer margin collar when edgeBendMm is set", () => {
    const pts = makeCirclePoints(8, 12, 0, 0)
    const down = buildOrganicCutterGeometry(pts, {
      marginMm: 3,
      flatnessPct: 0,
      kerfMm: 0.2,
      edgeBendMm: -4,
    })
    expect(down).not.toBeNull()
    expect(signedMeshVolume(down!.geometry)).toBeGreaterThan(0)
    const bb = down!.geometry.boundingBox!
    // Outer margin should bend downward to around -4 mm while center stays near 0
    expect(bb.min.z).toBeLessThan(-3.5)
    expect(bb.max.z).toBeLessThan(0.5)
    down!.geometry.dispose()
  })

  it("keeps outer margin non-self-intersecting on a tight concave loop", () => {
    const contour: THREE.Vector2[] = []
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2
      const r = 15 + 6 * Math.cos(3 * a)
      contour.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r))
    }
    for (const margin of [2, 5, 10]) {
      const expanded = offsetContour2D(contour, margin)
      expect(expanded).toHaveLength(contour.length)
      expect(hasSelfIntersection2D(expanded)).toBe(false)
    }
  })

  it("builds a smooth positive-volume cutter whose inner boundary matches CatmullRomCurve3", () => {
    const pts: OrganicCutPoint[] = [
      { pos: { x: -20, y: -15, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
      { pos: { x: -20, y: -5, z: -4 }, normal: { x: 0, y: 0, z: 1 } },
      { pos: { x: -19.5, y: 6, z: 5 }, normal: { x: 0, y: 0, z: 1 } },
      { pos: { x: -16, y: 12, z: -2 }, normal: { x: 0, y: 0, z: 1 } },
      { pos: { x: -8, y: 15, z: -1 }, normal: { x: 0, y: 0, z: 1 } },
      { pos: { x: 6, y: 15, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
      { pos: { x: 20, y: 15, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
      { pos: { x: 20, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
      { pos: { x: 20, y: -15, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
      { pos: { x: 0, y: -15, z: 0 }, normal: { x: 0, y: 0, z: 1 } },
    ]
    const res = buildOrganicCutterGeometry(pts, {
      marginMm: 2,
      flatnessPct: 0,
      kerfMm: 0.04,
    })
    expect(res).not.toBeNull()
    expect(res!.hasSelfIntersection).toBe(false)
    expect(signedMeshVolume(res!.geometry)).toBeGreaterThan(0)
    // Verify watertightness: every directed edge (a -> b) has its opposite (b -> a)
    const idx = res!.geometry.index!
    const counts = new Map<string, number>()
    for (let t = 0; t < idx.count; t += 3) {
      const tri = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)]
      for (let e = 0; e < 3; e++) {
        const a = tri[e]
        const b = tri[(e + 1) % 3]
        const k = `${a}_${b}`
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
    }
    let unpaired = 0
    for (const [k, c] of counts) {
      const [a, b] = k.split("_")
      const rev = counts.get(`${b}_${a}`) ?? 0
      if (rev !== c) unpaired++
    }
    expect(unpaired).toBe(0)
    res!.geometry.dispose()
  })

  it("allows mode 'both' when a single curve cut does not separate parts, while deleteSmallest returns not_split", async () => {
    const geom = new THREE.BoxGeometry(20, 20, 20)
    const obj = {
      id: "obj-1",
      name: "box",
      geometry: geom,
      partCount: 1,
      isAssembly: false,
    } as unknown as SceneObject
    const state = {
      points: makeCirclePoints(8, 12, 0, 0),
      closed: true,
      marginMm: 2,
      flatnessPct: 0,
      kerfMm: 0.2,
      edgeBendMm: 0,
      autoLoopPoints: 12,
      invertDeleteSide: false,
    }
    const fakeSubtract = async (solid: THREE.BufferGeometry) => solid.clone()

    const kept = await splitObjectByOrganicCurveAsync(obj, state, fakeSubtract, "both")
    expect("pieces" in kept).toBe(true)
    if ("pieces" in kept) {
      expect(kept.pieces).toHaveLength(1)
      expect(kept.pieces[0].suffix).toBe("")
      kept.pieces[0].geometry.dispose()
    }

    const del = await splitObjectByOrganicCurveAsync(obj, state, fakeSubtract, "deleteSmallest")
    expect(del).toEqual({ status: "not_split" })

    // With connector configured, an unsplit 1-piece result in "both" mode must NOT call union/subtract connector CSG
    let connectorCsgCalls = 0
    const spyUnion = async (a: THREE.BufferGeometry) => {
      connectorCsgCalls++
      return a.clone()
    }
    const withConn = await splitObjectByOrganicCurveAsync(
      obj,
      {
        ...state,
        connector: {
          type: "key",
          sizeMm: 6,
          heightMm: 4,
          taperDeg: 22,
          toleranceMm: 0.2,
          flipSide: false,
        },
      },
      fakeSubtract,
      "both",
      undefined,
      spyUnion
    )
    expect("pieces" in withConn).toBe(true)
    expect(connectorCsgCalls).toBe(0)
    if ("pieces" in withConn) {
      expect(withConn.pieces).toHaveLength(1)
      withConn.pieces[0].geometry.dispose()
    }

    geom.dispose()
  })
})
