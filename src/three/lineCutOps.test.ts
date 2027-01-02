import { describe, expect, it } from "vitest"
import * as THREE from "three"
import {
  buildLineCutterGeometry,
  classifyLineCutPieces,
  computeCameraBladeEndpoints,
  refitLineBladeDepth,
  splitObjectByLineAsync,
} from "./lineCutOps"
import { signedMeshVolume } from "./organicCutOps"
import type { SceneObject } from "../types/editor"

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

  it("allows mode 'both' when a single cut does not separate parts, while deleteSmallest returns not_split", async () => {
    const geom = new THREE.BoxGeometry(20, 20, 20)
    const obj = {
      id: "obj-1",
      name: "box",
      geometry: geom,
      partCount: 1,
      isAssembly: false,
    } as unknown as SceneObject
    const bladeState = {
      frontA: { x: -12, y: 0, z: 12 },
      frontB: { x: 0, y: 0, z: 12 },
      backA: { x: -12, y: 0, z: -12 },
      backB: { x: 0, y: 0, z: -12 },
      marginMm: 0,
      kerfMm: 0.04,
      invertDeleteSide: false,
    }

    const fakeSubtract = async (solid: THREE.BufferGeometry) => solid.clone()

    const kept = await splitObjectByLineAsync(obj, bladeState, fakeSubtract, "both")
    expect("pieces" in kept).toBe(true)
    if ("pieces" in kept) {
      expect(kept.pieces).toHaveLength(1)
      expect(kept.pieces[0].suffix).toBe("")
      kept.pieces[0].geometry.dispose()
    }

    const del = await splitObjectByLineAsync(obj, bladeState, fakeSubtract, "deleteSmallest")
    expect(del).toEqual({ status: "not_split" })

    geom.dispose()
  })

  it("builds a closed watertight positive-volume blade for a 3-point curved line", () => {
    const blade = buildLineCutterGeometry({
      frontA: { x: -25, y: 0, z: 25 },
      frontB: { x: 25, y: 0, z: 25 },
      backA: { x: -25, y: 0, z: -25 },
      backB: { x: 25, y: 0, z: -25 },
      points: [
        { front: { x: -25, y: 0, z: 25 }, back: { x: -25, y: 0, z: -25 } },
        { front: { x: 0, y: 10, z: 25 }, back: { x: 0, y: 10, z: -25 } },
        { front: { x: 25, y: 0, z: 25 }, back: { x: 25, y: 0, z: -25 } },
      ],
      marginMm: 5,
      kerfMm: 0.04,
    })
    expect(blade).not.toBeNull()
    expect(signedMeshVolume(blade!)).toBeGreaterThan(0)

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
  })

  it("actually splits a box into 2 pieces in Manifold CSG with a 3-point curved blade", async () => {
    const path = await import("node:path")
    const { default: Module } = await import("manifold-3d")
    const wasmPath = path.resolve(process.cwd(), "node_modules/manifold-3d/manifold.wasm")
    const api = await Module({ locateFile: () => wasmPath })
    api.setup()
    const { Manifold, Mesh } = api

    const box = Manifold.cube([40, 40, 40], true)
    const blade = buildLineCutterGeometry({
      frontA: { x: -25, y: 0, z: 25 },
      frontB: { x: 25, y: 0, z: 25 },
      backA: { x: -25, y: 0, z: -25 },
      backB: { x: 25, y: 0, z: -25 },
      points: [
        { front: { x: -25, y: 0, z: 25 }, back: { x: -25, y: 0, z: -25 } },
        { front: { x: 0, y: 10, z: 25 }, back: { x: 0, y: 10, z: -25 } },
        { front: { x: 25, y: 0, z: 25 }, back: { x: 25, y: 0, z: -25 } },
      ],
      marginMm: 5,
      kerfMm: 0.04,
    })!
    const pos = blade.getAttribute("position").array as Float32Array
    const idx = blade.index!.array as Uint16Array | Uint32Array
    const triVerts = Uint32Array.from(idx)
    const bladeManifold = new Manifold(new Mesh({ numProp: 3, vertProperties: pos, triVerts }))
    const status = bladeManifold.status()
    const diff = box.subtract(bladeManifold)
    const parts = diff.decompose()
    expect(status).toBe("NoError")
    expect(parts.length).toBe(2)
    // Also verify with a curve turning >90 deg (U-shape) where nm.dot(planeNormal) flips sign
    const uBlade = buildLineCutterGeometry({
      frontA: { x: -10, y: -20, z: 25 },
      frontB: { x: 10, y: -20, z: 25 },
      backA: { x: -10, y: -20, z: -25 },
      backB: { x: 10, y: -20, z: -25 },
      points: [
        { front: { x: -10, y: -25, z: 25 }, back: { x: -10, y: -25, z: -25 } },
        { front: { x: -10, y: 5, z: 25 }, back: { x: -10, y: 5, z: -25 } },
        { front: { x: 0, y: 12, z: 25 }, back: { x: 0, y: 12, z: -25 } },
        { front: { x: 10, y: 5, z: 25 }, back: { x: 10, y: 5, z: -25 } },
        { front: { x: 10, y: -25, z: 25 }, back: { x: 10, y: -25, z: -25 } },
      ],
      marginMm: 5,
      kerfMm: 0.04,
    })!
    const uPos = uBlade.getAttribute("position").array as Float32Array
    const uIdx = Uint32Array.from(uBlade.index!.array as Uint16Array | Uint32Array)
    const uManifold = new Manifold(new Mesh({ numProp: 3, vertProperties: uPos, triVerts: uIdx }))
    const uStatus = uManifold.status()
    const uDiff = box.subtract(uManifold)
    const uParts = uDiff.decompose()
    expect(uStatus).toBe("NoError")
    expect(uParts.length).toBe(2)

    // Reproduce Screenshot 1: truncated cone from angled PerspectiveCamera,
    // draw straight line, insert midpoint, drag midpoint down in view plane.
    const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 1000)
    cam.position.set(25, -75, 45)
    cam.up.set(0, 0, 1)
    cam.lookAt(0, 0, 20)
    cam.updateMatrixWorld(true)

    const coneGeom = new THREE.CylinderGeometry(8, 16, 40, 16)
    coneGeom.rotateX(Math.PI / 2)
    coneGeom.translate(0, 0, 20)
    const coneMesh = new THREE.Mesh(coneGeom)
    coneMesh.updateMatrixWorld(true)
    const rect = { left: 0, top: 0, width: 800, height: 800 } as DOMRect

    const ep = computeCameraBladeEndpoints(
      { x: 220, y: 400 },
      { x: 580, y: 400 },
      rect,
      cam,
      coneMesh
    )!
    expect(ep).not.toBeNull()

    const midF = new THREE.Vector3().addVectors(
      new THREE.Vector3(ep.frontA.x, ep.frontA.y, ep.frontA.z),
      new THREE.Vector3(ep.frontB.x, ep.frontB.y, ep.frontB.z)
    ).multiplyScalar(0.5)
    const midB = new THREE.Vector3().addVectors(
      new THREE.Vector3(ep.backA.x, ep.backA.y, ep.backA.z),
      new THREE.Vector3(ep.backB.x, ep.backB.y, ep.backB.z)
    ).multiplyScalar(0.5)
    // Shift midpoint down along camera down vector (simulating dragging point down)
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion)
    midF.addScaledVector(camUp, -4)
    midB.addScaledVector(camUp, -4)

    const coneState = {
      ...ep,
      points: [
        { front: ep.frontA, back: ep.backA },
        {
          front: { x: midF.x, y: midF.y, z: midF.z },
          back: { x: midB.x, y: midB.y, z: midB.z },
        },
        { front: ep.frontB, back: ep.backB },
      ],
      marginMm: 1.1,
      kerfMm: 0.04,
    }
    const refittedConeState = refitLineBladeDepth(coneState, coneMesh)
    const coneBlade = buildLineCutterGeometry(refittedConeState, 1)!
    const coneBladePos = coneBlade.getAttribute("position").array as Float32Array
    const coneBladeIdx = Uint32Array.from(coneBlade.index!.array as Uint16Array | Uint32Array)
    const coneBladeM = new Manifold(new Mesh({ numProp: 3, vertProperties: coneBladePos, triVerts: coneBladeIdx }))

    const coneIdx = coneGeom.index!.array as Uint16Array | Uint32Array
    const coneRawMesh = new Mesh({
      numProp: 3,
      vertProperties: Float32Array.from(coneGeom.getAttribute("position").array as ArrayLike<number>),
      triVerts: Uint32Array.from(coneIdx),
    })
    coneRawMesh.merge()
    const coneM = new Manifold(coneRawMesh)
    const coneDiff = coneM.subtract(coneBladeM)
    const coneParts = coneDiff.decompose()
    coneGeom.computeBoundingBox()
    coneBlade.computeBoundingBox()
    console.log("CONE TEST:", {
      bladeStatus: coneBladeM.status(),
      bladeVol: signedMeshVolume(coneBlade),
      coneStatus: coneM.status(),
      coneParts: coneParts.length,
      coneBox: coneGeom.boundingBox,
      bladeBox: coneBlade.boundingBox,
    })
    expect(coneBladeM.status()).toBe("NoError")
    expect(coneParts.length).toBe(2)

    coneBlade.dispose()
    coneGeom.dispose()
    for (const p of coneParts) p.delete()
    coneDiff.delete()
    coneBladeM.delete()
    coneM.delete()

    // Regression: sharply bent diagonal V/U cut on a box must always keep the
    // lower half blue (false) and upper half gray (true) without flipping colors.
    const bentState = {
      frontA: { x: -14, y: -15, z: -2 },
      frontB: { x: 14, y: -15, z: 6 },
      backA: { x: -14, y: 15, z: -2 },
      backB: { x: 14, y: 15, z: 6 },
      points: [
        { front: { x: -14, y: -15, z: -2 }, back: { x: -14, y: 15, z: -2 } },
        { front: { x: 0, y: -15, z: -9 }, back: { x: 0, y: 15, z: -9 } },
        { front: { x: 14, y: -15, z: 6 }, back: { x: 14, y: 15, z: 6 } },
      ],
      marginMm: 2.5,
      kerfMm: 0.04,
      invertDeleteSide: false,
    }
    const bentBox = Manifold.cube([20, 20, 20], true)
    const bentBlade = buildLineCutterGeometry(bentState, 1)!
    const bentBladeM = new Manifold(new Mesh({
      numProp: 3,
      vertProperties: bentBlade.getAttribute("position").array as Float32Array,
      triVerts: Uint32Array.from(bentBlade.index!.array as Uint16Array | Uint32Array),
    }))
    const bentPartsM = bentBox.subtract(bentBladeM).decompose()
    expect(bentPartsM.length).toBe(2)
    const bentGeoms = bentPartsM.map((m: any) => {
      const raw = m.getMesh()
      const g = new THREE.BufferGeometry()
      g.setAttribute("position", new THREE.BufferAttribute(Float32Array.from(raw.vertProperties), 3))
      g.setIndex(new THREE.BufferAttribute(Uint32Array.from(raw.triVerts), 1))
      g.computeBoundingBox()
      return g
    })
    // Order by bbox center Z ascending so index 0 = lower half, index 1 = upper half
    bentGeoms.sort((a: THREE.BufferGeometry, b: THREE.BufferGeometry) => {
      const ca = a.boundingBox!.getCenter(new THREE.Vector3()).z
      const cb = b.boundingBox!.getCenter(new THREE.Vector3()).z
      return ca - cb
    })
    const bentMask = classifyLineCutPieces(bentGeoms, bentState)
    expect(bentMask).toEqual([false, true]) // lower = blue (kept), upper = gray (discarded)

    for (const g of bentGeoms) g.dispose()
    for (const m of bentPartsM) m.delete()
    bentBlade.dispose()
    bentBladeM.delete()
    bentBox.delete()

    uBlade.dispose()
    for (const p of uParts) p.delete()
    uDiff.delete()
    uManifold.delete()
    blade.dispose()
    for (const p of parts) p.delete()
    diff.delete()
    bladeManifold.delete()
    box.delete()
  })
})
