import * as THREE from "three"
import { describe, expect, it } from "vitest"
import { SceneObject } from "../types/editor"
import { computePlateArrangement } from "./plateArrange"

function makeBox(
  id: string,
  widthMm: number,
  depthMm: number,
  posCm: { x: number; y: number; z?: number },
  extra: Partial<SceneObject> = {}
): SceneObject {
  const geometry = new THREE.BoxGeometry(widthMm, depthMm, 10)
  return {
    id,
    name: id,
    type: "mesh",
    geometry,
    pos: { x: posCm.x, y: posCm.y, z: posCm.z ?? 0.5 },
    rot: { x: 0, y: 0, z: 0 },
    scale: { sx: 1, sy: 1, sz: 1 },
    color: "#38BDF8",
    isHole: false,
    visible: true,
    partCount: 1,
    ...extra,
  } as SceneObject
}

function getWorldBoxXY(obj: SceneObject, dxMm: number, dyMm: number) {
  obj.geometry.computeBoundingBox()
  const bb = obj.geometry.boundingBox!
  const cx = obj.pos.x * 10 + dxMm
  const cy = obj.pos.y * 10 + dyMm
  return {
    minX: cx + bb.min.x,
    maxX: cx + bb.max.x,
    minY: cy + bb.min.y,
    maxY: cy + bb.max.y,
  }
}

describe("computePlateArrangement", () => {
  it("returns empty map when no roots are given", () => {
    expect(computePlateArrangement([], [], 20, 20).size).toBe(0)
  })

  it("centers a single object at the plate origin", () => {
    const obj = makeBox("a", 20, 30, { x: 5, y: -4 })
    const deltas = computePlateArrangement([obj], [obj], 20, 20, 5)
    const d = deltas.get("a")!
    expect(d.dxMm).toBeCloseTo(-50, 4)
    expect(d.dyMm).toBeCloseTo(40, 4)
  })

  it("packs multiple objects without overlap and preserves minimum gap", () => {
    const gap = 5
    const objs = [
      makeBox("a", 40, 40, { x: 0, y: 0 }),
      makeBox("b", 40, 40, { x: 0.5, y: 0.2 }),
      makeBox("c", 30, 50, { x: -0.3, y: 0.1 }),
      makeBox("d", 25, 25, { x: 0.1, y: -0.4 }),
    ]
    const deltas = computePlateArrangement(objs, objs, 20, 20, gap)
    expect(deltas.size).toBe(4)

    const boxes = objs.map((o) => {
      const d = deltas.get(o.id)!
      return getWorldBoxXY(o, d.dxMm, d.dyMm)
    })

    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        const separatedX = a.maxX + gap <= b.minX + 1e-4 || b.maxX + gap <= a.minX + 1e-4
        const separatedY = a.maxY + gap <= b.minY + 1e-4 || b.maxY + gap <= a.minY + 1e-4
        expect(separatedX || separatedY).toBe(true)
      }
    }

    const minX = Math.min(...boxes.map((b) => b.minX))
    const maxX = Math.max(...boxes.map((b) => b.maxX))
    const minY = Math.min(...boxes.map((b) => b.minY))
    const maxY = Math.max(...boxes.map((b) => b.maxY))
    expect((minX + maxX) / 2).toBeCloseTo(0, 4)
    expect((minY + maxY) / 2).toBeCloseTo(0, 4)
    expect(objs.every((o) => !deltas.get(o.id)?.rotateZDeg)).toBe(true)
  })

  it("rotates wide objects by 90° when needed to fit on the plate", () => {
    const objs = [
      makeBox("a", 90, 20, { x: 0, y: 0 }),
      makeBox("b", 90, 20, { x: 0, y: 3 }),
    ]
    // Plate is 80mm wide x 120mm deep -> 90mm wide bars overflow X unless rotated 90°.
    const deltas = computePlateArrangement(objs, objs, 8, 12, 5)
    expect(deltas.get("a")?.rotateZDeg).toBe(90)
    expect(deltas.get("b")?.rotateZDeg).toBe(90)
  })

  it("rotates long slender objects by 45° when neither 0° nor 90° fits on the plate", () => {
    // 240x20 mm bar does not fit horizontally or vertically on a 200x200 mm plate,
    // but diagonally at 45° its bbox is ~183.8x183.8 mm, which fits inside 190x190 mm.
    const bar = makeBox("bar", 240, 20, { x: 1, y: -1 })
    const deltas = computePlateArrangement([bar], [bar], 20, 20, 5)
    expect(deltas.get("bar")?.rotateZDeg).toBe(45)
  })

  it("places overflowing models in front of the plate (-Y) with a visible gap", () => {
    // Plate is 100x100 mm ([-50, 50] x [-50, 50]), gap 5 mm -> usable 90x90 mm.
    // Four 40x40 mm boxes fit cleanly on the plate; the 5th overflows to the front.
    const objs = [
      makeBox("b1", 40, 40, { x: 0, y: 0 }),
      makeBox("b2", 40, 40, { x: 0, y: 0 }),
      makeBox("b3", 40, 40, { x: 0, y: 0 }),
      makeBox("b4", 40, 40, { x: 0, y: 0 }),
      makeBox("b5", 40, 40, { x: 0, y: 0 }),
    ]
    const deltas = computePlateArrangement(objs, objs, 10, 10, 5)
    const boxes = objs.map((o) => {
      const d = deltas.get(o.id)!
      return getWorldBoxXY(o, d.dxMm, d.dyMm)
    })

    const onPlate = boxes.filter(
      (b) => b.minX >= -50 && b.maxX <= 50 && b.minY >= -50 && b.maxY <= 50
    )
    const inFront = boxes.filter((b) => b.maxY < -50)

    expect(onPlate.length).toBe(4)
    expect(inFront.length).toBe(1)
    expect(inFront[0].maxY).toBeLessThanOrEqual(-50 - 15)
  })

  it("centers an off-origin mesh accurately when rotating 45°", () => {
    const geom = new THREE.BoxGeometry(240, 20, 10)
    // Shift geometry off its local origin so pivot != bbox center.
    geom.translate(30, 0, 0)
    const bar = makeBox("off", 240, 20, { x: 0, y: 0 }, { geometry: geom })
    const deltas = computePlateArrangement([bar], [bar], 20, 20, 5)
    const d = deltas.get("off")!
    expect(d.rotateZDeg).toBe(45)

    // Apply exact transform (rotate +45° about origin, then translate dx/dy).
    const m = new THREE.Matrix4()
      .makeRotationZ(THREE.MathUtils.degToRad(45))
      .setPosition(d.dxMm, d.dyMm, 0)
    geom.applyMatrix4(m)
    geom.computeBoundingBox()
    const bb = geom.boundingBox!
    expect((bb.min.x + bb.max.x) / 2).toBeCloseTo(0, 3)
    expect((bb.min.y + bb.max.y) / 2).toBeCloseTo(0, 3)
  })
})
