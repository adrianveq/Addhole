import { describe, expect, it } from "vitest"
import * as THREE from "three"
import {
  buildLineCutterGeometry,
  classifyLineCutPieces,
  computeCameraBladeEndpoints,
} from "./lineCutOps"
import { signedMeshVolume } from "./organicCutOps"

describe("lineCutOps", () => {
  it("builds a closed 8-vertex watertight positive-volume blade for PerspectiveCamera", () => {
    const cam = new THREE.PerspectiveCamera(45, 1, 1, 1000)
    cam.position.set(0, 0, 100)
    cam.lookAt(0, 0, 0)
    cam.updateMatrixWorld(true)

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(40, 40, 40))
    mesh.updateMatrixWorld(true)
    const rect = { left: 0, top: 0, width: 800, height: 800 } as DOMRect

    // Draw a horizontal line strictly on the left half of the screen
    const endpoints = computeCameraBladeEndpoints(
      { x: 100, y: 400 },
      { x: 350, y: 400 },
      rect,
      cam,
      mesh
    )
    expect(endpoints).not.toBeNull()
    expect(endpoints!.frontB.x).toBeLessThan(0) // stays on the left side!

    const blade = buildLineCutterGeometry({
      ...endpoints!,
      marginMm: 0,
      kerfMm: 0.04,
    })
    expect(blade).not.toBeNull()
    expect(blade!.getAttribute("position").count).toBe(8)
    expect(blade!.index!.count).toBe(36) // 12 triangles
    expect(signedMeshVolume(blade!)).toBeGreaterThan(0)

    // Verify watertightness: every directed edge has its opposite
    const idx = blade!.index!
    const counts = new Map<string, number>()
    for (let t = 0; t < idx.count; t += 3) {
      const tri = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)]
      for (let e = 0; e < 3; e++) {
        const k = `${tri[e]}_${tri[(e + 1) % 3]}`
        counts.set(k, (counts.get(k) ?? 0) + 1)
      }
    }
    let unpaired = 0
    for (const [k, c] of counts) {
      const [a, b] = k.split("_")
      if ((counts.get(`${b}_${a}`) ?? 0) !== c) unpaired++
    }
    expect(unpaired).toBe(0)

    blade!.dispose()
    mesh.geometry.dispose()
  })

  it("works cleanly with OrthographicCamera", () => {
    const cam = new THREE.OrthographicCamera(-50, 50, 50, -50, 1, 500)
    cam.position.set(0, 0, 100)
    cam.lookAt(0, 0, 0)
    cam.updateMatrixWorld(true)

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(40, 40, 40))
    mesh.updateMatrixWorld(true)
    const rect = { left: 0, top: 0, width: 800, height: 800 } as DOMRect

    const endpoints = computeCameraBladeEndpoints(
      { x: 200, y: 300 },
      { x: 500, y: 500 },
      rect,
      cam,
      mesh
    )
    expect(endpoints).not.toBeNull()
    expect(endpoints!.frontA.x).toBeCloseTo(endpoints!.backA.x, 3)
    expect(endpoints!.frontB.y).toBeCloseTo(endpoints!.backB.y, 3)
    mesh.geometry.dispose()
  })

  it("classifies BOTH cut legs on the same side of the blade together", () => {
    const torso = new THREE.BoxGeometry(30, 40, 20)
    torso.translate(0, 20, 0)
    const leftLeg = new THREE.BoxGeometry(8, 20, 8)
    leftLeg.translate(-8, -10, 0)
    const rightLeg = new THREE.BoxGeometry(8, 20, 8)
    rightLeg.translate(8, -10, 0)

    const bladeState = {
      frontA: { x: -20, y: 0, z: 15 },
      frontB: { x: 20, y: 0, z: 15 },
      backA: { x: -20, y: 0, z: -15 },
      backB: { x: 20, y: 0, z: -15 },
      marginMm: 0,
      kerfMm: 0.04,
      invertDeleteSide: false,
    }

    const mask = classifyLineCutPieces([torso, leftLeg, rightLeg], bladeState)
    expect(mask).toEqual([true, false, false])

    const inverted = classifyLineCutPieces([torso, leftLeg, rightLeg], {
      ...bladeState,
      invertDeleteSide: true,
    })
    expect(inverted).toEqual([false, true, true])

    torso.dispose()
    leftLeg.dispose()
    rightLeg.dispose()
  })
})
