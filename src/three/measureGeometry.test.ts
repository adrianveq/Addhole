import * as THREE from "three"
import { describe, expect, it } from "vitest"
import { computeTouchAutoOffset, fitCircle3D, pickMeasureFeature } from "./measureGeometry"
import { applySubtleMeasureAngleSnap, formatMeasurePrefix, type MeasurePoint } from "./measureTool"

describe("measureGeometry", () => {
  it("formats prefixes for circle and arc kinds", () => {
    expect(formatMeasurePrefix("circle")).toBe("Ø ")
    expect(formatMeasurePrefix("arc")).toBe("R ")
    expect(formatMeasurePrefix("edge")).toBe("")
    expect(formatMeasurePrefix("distance")).toBe("")
    expect(formatMeasurePrefix(undefined)).toBe("")
  })

  it("fits a closed circle in 3D and rejects a non-uniform ellipse", () => {
    const circlePts: THREE.Vector3[] = []
    const ellipsePts: THREE.Vector3[] = []
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2
      circlePts.push(new THREE.Vector3(Math.cos(a) * 10, Math.sin(a) * 10, 5))
      ellipsePts.push(new THREE.Vector3(Math.cos(a) * 10, Math.sin(a) * 16, 5))
    }

    const fit = fitCircle3D(circlePts, true)
    expect(fit).not.toBeNull()
    expect(fit!.isClosedCircle).toBe(true)
    expect(fit!.radius).toBeCloseTo(10, 3)
    expect(fit!.center.z).toBeCloseTo(5, 3)

    expect(fitCircle3D(ellipsePts, true)).toBeNull()
  })

  it("fits an open circular arc and rejects a straight line", () => {
    const arcPts: THREE.Vector3[] = []
    const linePts: THREE.Vector3[] = []
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI * 0.75
      arcPts.push(new THREE.Vector3(Math.cos(a) * 12, Math.sin(a) * 12, 0))
      linePts.push(new THREE.Vector3(i * 2, 0, 0))
    }

    const arcFit = fitCircle3D(arcPts, false)
    expect(arcFit).not.toBeNull()
    expect(arcFit!.isClosedCircle).toBe(false)
    expect(arcFit!.radius).toBeCloseTo(12, 2)

    expect(fitCircle3D(linePts, false)).toBeNull()
  })

  it("picks a box edge and reports its exact length", () => {
    const geom = new THREE.BoxGeometry(20, 10, 15)
    const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial())
    mesh.userData.objId = "box-1"
    mesh.updateMatrixWorld(true)

    const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 1000)
    cam.position.set(0, -30, 30)
    cam.lookAt(0, 0, 0)
    cam.updateMatrixWorld(true)
    cam.updateProjectionMatrix()

    // Project midpoint of the front-top edge (y = -5, z = 7.5)
    const target = new THREE.Vector3(0, -5, 7.5).project(cam)
    const cx = (target.x + 1) * 0.5 * 400
    const cy = (-target.y + 1) * 0.5 * 400

    const pick = pickMeasureFeature({
      meshes: [mesh],
      mode: "edge",
      cursorX: cx,
      cursorY: cy,
      rectWidth: 400,
      rectHeight: 400,
      camera: cam,
      thresholdPx: 20,
    })

    expect(pick).not.toBeNull()
    expect(pick!.kind).toBe("edge")
    expect(pick!.objectId).toBe("box-1")
    expect(pick!.valueMm).toBeCloseTo(20, 2)
    geom.dispose()
  })

  it("picks a cylinder rim as a circle and reports its diameter", () => {
    const geom = new THREE.CylinderGeometry(8, 8, 20, 32)
    geom.rotateX(Math.PI / 2)
    const mesh = new THREE.Mesh(geom, new THREE.MeshBasicMaterial())
    mesh.userData.objId = "cyl-1"
    mesh.updateMatrixWorld(true)

    const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 1000)
    cam.position.set(0, -30, 30)
    cam.lookAt(0, 0, 0)
    cam.updateMatrixWorld(true)
    cam.updateProjectionMatrix()

    const target = new THREE.Vector3(0, -8, 10).project(cam)
    const cx = (target.x + 1) * 0.5 * 400
    const cy = (-target.y + 1) * 0.5 * 400

    const pick = pickMeasureFeature({
      meshes: [mesh],
      mode: "circle",
      cursorX: cx,
      cursorY: cy,
      rectWidth: 400,
      rectHeight: 400,
      camera: cam,
      thresholdPx: 24,
    })

    expect(pick).not.toBeNull()
    expect(pick!.kind).toBe("circle")
    expect(pick!.objectId).toBe("cyl-1")
    expect(pick!.valueMm).toBeCloseTo(16, 1)
    expect(pick!.pointA.distanceTo(pick!.pointB)).toBeCloseTo(16, 1)

    // Diameter direction and auto-offset must align cleanly with world axes (not tilted by camera)
    const diamDir = pick!.pointB.clone().sub(pick!.pointA).normalize()
    const maxDiamAxis = Math.max(Math.abs(diamDir.x), Math.abs(diamDir.y), Math.abs(diamDir.z))
    expect(maxDiamAxis).toBeCloseTo(1, 3)
    const offDir = pick!.autoOffset.clone().normalize()
    const maxOffAxis = Math.max(Math.abs(offDir.x), Math.abs(offDir.y), Math.abs(offDir.z))
    expect(maxOffAxis).toBeCloseTo(1, 3)

    // Edge mode picks a circular/curved rim as a curved edge with exact perimeter length
    const edgePickOnCircle = pickMeasureFeature({
      meshes: [mesh],
      mode: "edge",
      cursorX: cx,
      cursorY: cy,
      rectWidth: 400,
      rectHeight: 400,
      camera: cam,
      thresholdPx: 24,
    })
    expect(edgePickOnCircle).not.toBeNull()
    expect(edgePickOnCircle!.kind).toBe("edge")
    expect(edgePickOnCircle!.isCurvedEdge).toBe(true)
    expect(edgePickOnCircle!.valueMm).toBeCloseTo(Math.PI * 16, 0)

    // Edge mode also picks vertical cylinder facet edges (dihedral ~10°, below 20° bevel threshold)
    const sidePt = new THREE.Vector3(0, -8, 0).project(cam)
    const sideX = (sidePt.x + 1) * 0.5 * 400
    const sideY = (-sidePt.y + 1) * 0.5 * 400
    const rc = new THREE.Raycaster()
    rc.setFromCamera(new THREE.Vector2(sidePt.x, sidePt.y), cam)
    const sideHits = rc.intersectObject(mesh, false)
    expect(sideHits.length).toBeGreaterThan(0)
    const sideEdge = pickMeasureFeature({
      meshes: [mesh],
      mode: "edge",
      cursorX: sideX,
      cursorY: sideY,
      rectWidth: 400,
      rectHeight: 400,
      camera: cam,
      thresholdPx: 24,
      rayHitDist: sideHits[0].distance,
      rayHit: sideHits[0],
    })
    expect(sideEdge).not.toBeNull()
    expect(sideEdge!.kind).toBe("edge")
    expect(sideEdge!.isCurvedEdge).toBe(false)
    expect(sideEdge!.valueMm).toBeCloseTo(20, 1)
    geom.dispose()
  })

  it("computes a non-zero perpendicular touch auto-offset", () => {
    const cam = new THREE.PerspectiveCamera(45, 1, 0.1, 1000)
    cam.position.set(0, -40, 40)
    cam.lookAt(0, 0, 0)
    cam.updateMatrixWorld(true)

    const a = new THREE.Vector3(-10, 0, 0)
    const b = new THREE.Vector3(10, 0, 0)
    const off = computeTouchAutoOffset(
      a,
      b,
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(0, 0, 1),
      cam
    )
    expect(off.length()).toBeGreaterThan(2)
    expect(Math.abs(off.x)).toBeLessThan(1e-4)
  })

  it("subtly snaps surface hits between parallel faces to exact perpendicular distance", () => {
    const anchor: MeasurePoint = {
      point: new THREE.Vector3(10, 2, 5),
      objectId: "a",
      snapKind: "surface",
      normal: new THREE.Vector3(1, 0, 0),
    }
    const slightlySlanted: MeasurePoint = {
      point: new THREE.Vector3(25, 3.1, 5.4),
      objectId: "b",
      snapKind: "surface",
      normal: new THREE.Vector3(-1, 0, 0),
    }
    const snapped = applySubtleMeasureAngleSnap(anchor, slightlySlanted)
    expect(snapped.point.x).toBeCloseTo(25, 4)
    expect(snapped.point.y).toBeCloseTo(2, 4)
    expect(snapped.point.z).toBeCloseTo(5, 4)
  })

  it("subtly snaps edge hits to exact parallel edge alignment and preserves true vertices", () => {
    const anchor: MeasurePoint = {
      point: new THREE.Vector3(0, 0, 0),
      objectId: "a",
      snapKind: "edge",
    }
    const edgeHit: MeasurePoint = {
      point: new THREE.Vector3(20, 1.2, 0),
      objectId: "b",
      snapKind: "edge",
      edgePoints: [new THREE.Vector3(20, -10, 0), new THREE.Vector3(20, 10, 0)],
    }
    const snappedEdge = applySubtleMeasureAngleSnap(anchor, edgeHit)
    expect(snappedEdge.point.x).toBeCloseTo(20, 4)
    expect(snappedEdge.point.y).toBeCloseTo(0, 4)
    expect(snappedEdge.point.z).toBeCloseTo(0, 4)

    // Exact vertex must never be shifted away from the true corner
    const vertexHit: MeasurePoint = {
      point: new THREE.Vector3(20, 1.2, 0),
      objectId: "b",
      snapKind: "vertex",
    }
    expect(applySubtleMeasureAngleSnap(anchor, vertexHit).point.y).toBeCloseTo(1.2, 4)
  })

  it("subtly snaps near-45° surface hits onto the exact 45° diagonal on the face plane", () => {
    const anchor: MeasurePoint = {
      point: new THREE.Vector3(0, 0, 0),
      objectId: "a",
      snapKind: "surface",
    }
    // ~43° in XY on face plane y = 10 -> should snap cleanly to (10, 10, 0)
    const hit: MeasurePoint = {
      point: new THREE.Vector3(10.7, 10, 0),
      objectId: "b",
      snapKind: "surface",
      normal: new THREE.Vector3(0, -1, 0),
    }
    const snapped = applySubtleMeasureAngleSnap(anchor, hit)
    expect(snapped.point.x).toBeCloseTo(10, 4)
    expect(snapped.point.y).toBeCloseTo(10, 4)
    expect(snapped.point.z).toBeCloseTo(0, 4)
  })

  it("leaves genuinely angled measurements untouched", () => {
    const anchor: MeasurePoint = {
      point: new THREE.Vector3(0, 0, 0),
      objectId: "a",
      snapKind: "surface",
    }
    const angled: MeasurePoint = {
      point: new THREE.Vector3(20, 6, 0), // ~16.7°
      objectId: "b",
      snapKind: "surface",
      normal: new THREE.Vector3(-1, 0, 0),
    }
    const res = applySubtleMeasureAngleSnap(anchor, angled)
    expect(res.point.y).toBeCloseTo(6, 4)
  })
})
