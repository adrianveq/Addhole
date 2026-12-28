import * as THREE from "three"
import { describe, expect, it } from "vitest"
import { checkMeshWatertight, cleanAndWeldGeometry, tryFastWatertightRepair } from "./meshWatertight"

function makeBoxNonIndexed(): THREE.BufferGeometry {
  const b = new THREE.BoxGeometry(10, 10, 10)
  const out = b.toNonIndexed()
  b.dispose()
  return out
}

describe("meshWatertight", () => {
  it("detects a closed box as watertight", () => {
    const geom = makeBoxNonIndexed()
    const report = checkMeshWatertight(geom)
    expect(report.isWatertight).toBe(true)
    expect(report.openEdgeCount).toBe(0)
    expect(report.nonManifoldEdgeCount).toBe(0)
    expect(report.windingMismatchCount).toBe(0)
    expect(report.invertedVolume).toBe(false)
    geom.dispose()
  })

  it("detects and caps a box with one missing triangle", () => {
    const full = makeBoxNonIndexed()
    const pos = full.getAttribute("position") as THREE.BufferAttribute
    const trimmed = new THREE.BufferGeometry()
    trimmed.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(Array.from(pos.array).slice(0, pos.array.length - 9), 3)
    )
    full.dispose()

    const before = checkMeshWatertight(trimmed)
    expect(before.isWatertight).toBe(false)
    expect(before.openEdgeCount).toBe(3)

    const result = tryFastWatertightRepair(trimmed)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.openEdgeCount).toBe(0)
    result.geometry.dispose()
    trimmed.dispose()
  })

  it("detects and caps a box with one missing quad face (2 triangles)", () => {
    const full = makeBoxNonIndexed()
    const pos = full.getAttribute("position") as THREE.BufferAttribute
    const trimmed = new THREE.BufferGeometry()
    trimmed.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(Array.from(pos.array).slice(0, pos.array.length - 18), 3)
    )
    full.dispose()

    const before = checkMeshWatertight(trimmed)
    expect(before.isWatertight).toBe(false)
    expect(before.openEdgeCount).toBe(4)

    const result = tryFastWatertightRepair(trimmed)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.openEdgeCount).toBe(0)
    result.geometry.dispose()
    trimmed.dispose()
  })

  it("fixes inverted winding on a closed mesh", () => {
    const full = makeBoxNonIndexed()
    const arr = Array.from((full.getAttribute("position") as THREE.BufferAttribute).array)
    for (let i = 0; i < arr.length; i += 9) {
      const tx = arr[i + 3], ty = arr[i + 4], tz = arr[i + 5]
      arr[i + 3] = arr[i + 6]; arr[i + 4] = arr[i + 7]; arr[i + 5] = arr[i + 8]
      arr[i + 6] = tx; arr[i + 7] = ty; arr[i + 8] = tz
    }
    const inverted = new THREE.BufferGeometry()
    inverted.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3))
    full.dispose()

    const before = checkMeshWatertight(inverted)
    expect(before.isWatertight).toBe(true)
    expect(before.invertedVolume).toBe(true)

    const result = tryFastWatertightRepair(inverted)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.invertedVolume).toBe(false)
    result.geometry.dispose()
    inverted.dispose()
  })

  it("removes duplicate triangles cleanly", () => {
    const full = makeBoxNonIndexed()
    const arr = Array.from((full.getAttribute("position") as THREE.BufferAttribute).array)
    // Duplicate the first triangle
    const withDup = new THREE.BufferGeometry()
    withDup.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([...arr, ...arr.slice(0, 9)], 3)
    )
    full.dispose()

    const before = checkMeshWatertight(withDup)
    expect(before.isWatertight).toBe(false)
    expect(before.duplicateTriCount).toBe(1)

    const result = tryFastWatertightRepair(withDup)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.duplicateTriCount).toBe(0)
    result.geometry.dispose()
    withDup.dispose()
  })

  it("fixes locally flipped triangle winding via BFS without changing geometry", () => {
    const full = makeBoxNonIndexed()
    const arr = Array.from((full.getAttribute("position") as THREE.BufferAttribute).array)
    // Flip ONLY the first triangle
    const tx = arr[3], ty = arr[4], tz = arr[5]
    arr[3] = arr[6]; arr[4] = arr[7]; arr[5] = arr[8]
    arr[6] = tx; arr[7] = ty; arr[8] = tz
    const badWinding = new THREE.BufferGeometry()
    badWinding.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3))
    full.dispose()

    const before = checkMeshWatertight(badWinding)
    expect(before.isWatertight).toBe(false)
    expect(before.windingMismatchCount).toBeGreaterThan(0)

    const result = tryFastWatertightRepair(badWinding)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.windingMismatchCount).toBe(0)
    expect(result.report.triCount).toBe(12) // exact original triangle count
    result.geometry.dispose()
    badWinding.dispose()
  })

  it("removes dangling non-manifold fin triangles while keeping original box intact", () => {
    const full = makeBoxNonIndexed()
    const arr = Array.from((full.getAttribute("position") as THREE.BufferAttribute).array)
    // Attach a dangling fin triangle sharing the first edge (v0, v1) and sticking out to (20, 20, 20)
    const fin = [
      arr[0], arr[1], arr[2],
      arr[3], arr[4], arr[5],
      20, 20, 20,
    ]
    const withFin = new THREE.BufferGeometry()
    withFin.setAttribute("position", new THREE.Float32BufferAttribute([...arr, ...fin], 3))
    full.dispose()

    const before = checkMeshWatertight(withFin)
    expect(before.isWatertight).toBe(false)
    expect(before.nonManifoldEdgeCount).toBe(1)

    const result = tryFastWatertightRepair(withFin)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.nonManifoldEdgeCount).toBe(0)
    expect(result.report.triCount).toBe(12) // exact original box
    result.geometry.dispose()
    withFin.dispose()
  })

  it("splits collinear T-junctions to seal open seams without altering shape", () => {
    const full = makeBoxNonIndexed()
    const arr = Array.from((full.getAttribute("position") as THREE.BufferAttribute).array)
    // Take first triangle (v0, v1, v2) and split edge (v0, v1) by replacing it with two tris through midpoint m
    const mx = (arr[0] + arr[3]) / 2
    const my = (arr[1] + arr[4]) / 2
    const mz = (arr[2] + arr[5]) / 2
    const rest = arr.slice(9)
    const t0 = [arr[0], arr[1], arr[2], mx, my, mz, arr[6], arr[7], arr[8]]
    const t1 = [mx, my, mz, arr[3], arr[4], arr[5], arr[6], arr[7], arr[8]]
    const withTJunction = new THREE.BufferGeometry()
    withTJunction.setAttribute(
      "position",
      new THREE.Float32BufferAttribute([...rest, ...t0, ...t1], 3)
    )
    full.dispose()

    const before = checkMeshWatertight(withTJunction)
    expect(before.isWatertight).toBe(false)
    expect(before.openEdgeCount).toBe(3)

    const result = tryFastWatertightRepair(withTJunction)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.openEdgeCount).toBe(0)
    expect(result.report.triCount).toBe(14) // 11 untouched + 2 split + 2 split on neighbor edge
    result.geometry.dispose()
    withTJunction.dispose()
  })

  it("caps missing quad face using exact shortest diagonal (no extra centroid vertex)", () => {
    const full = makeBoxNonIndexed()
    const pos = full.getAttribute("position") as THREE.BufferAttribute
    const trimmed = new THREE.BufferGeometry()
    trimmed.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(Array.from(pos.array).slice(0, pos.array.length - 18), 3)
    )
    full.dispose()

    const result = tryFastWatertightRepair(trimmed)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.triCount).toBe(12) // exact original box triangle count!
    result.geometry.dispose()
    trimmed.dispose()
  })

  it("splits pinched non-manifold edge between two kissing boxes with zero lost triangles", () => {
    const b1 = new THREE.BoxGeometry(10, 10, 10)
    b1.translate(-5, -5, 0)
    const b2 = new THREE.BoxGeometry(10, 10, 10)
    b2.translate(5, 5, 0)
    // Now b1 and b2 kiss strictly along the vertical edge (0, 0, z) for z in [-5, 5]
    const n1 = b1.toNonIndexed()
    const n2 = b2.toNonIndexed()
    b1.dispose()
    b2.dispose()
    const a1 = Array.from((n1.getAttribute("position") as THREE.BufferAttribute).array)
    const a2 = Array.from((n2.getAttribute("position") as THREE.BufferAttribute).array)
    n1.dispose()
    n2.dispose()

    const pinched = new THREE.BufferGeometry()
    pinched.setAttribute("position", new THREE.Float32BufferAttribute([...a1, ...a2], 3))

    const before = checkMeshWatertight(pinched)
    expect(before.isWatertight).toBe(false)
    expect(before.openEdgeCount).toBe(0)
    expect(before.nonManifoldEdgeCount).toBe(1)

    const result = tryFastWatertightRepair(pinched)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.openEdgeCount).toBe(0)
    expect(result.report.nonManifoldEdgeCount).toBe(0)
    expect(result.report.triCount).toBe(24) // all 24 triangles preserved!
    result.geometry.dispose()
    pinched.dispose()
  })

  it("preserves sliver triangles during cleanAndWeldGeometry instead of opening holes", () => {
    const box = new THREE.BoxGeometry(10, 10, 10)
    const ni = box.toNonIndexed()
    box.dispose()
    const pos = ni.getAttribute("position") as THREE.BufferAttribute
    const arr = Array.from(pos.array)
    ni.dispose()

    const filtered: number[] = []
    for (let i = 0; i < arr.length; i += 9) {
      const az = arr[i + 2], bz = arr[i + 5], cz = arr[i + 8]
      if (Math.abs(az - 5) < 1e-4 && Math.abs(bz - 5) < 1e-4 && Math.abs(cz - 5) < 1e-4) continue
      filtered.push(
        arr[i], arr[i + 1], arr[i + 2],
        arr[i + 3], arr[i + 4], arr[i + 5],
        arr[i + 6], arr[i + 7], arr[i + 8]
      )
    }
    const A = [-5, -5, 5], B = [5, -5, 5], C = [5, 5, 5], D = [-5, 5, 5]
    // M sits 1e-10 away from edge CD, creating a watertight sliver triangle with |cross|^2 = 1e-18
    const M = [0, 5 - 1e-10, 5]
    filtered.push(...A, ...B, ...M, ...B, ...C, ...M, ...C, ...D, ...M, ...D, ...A, ...M)

    const geom = new THREE.BufferGeometry()
    geom.setAttribute("position", new THREE.Float32BufferAttribute(filtered, 3))

    expect(checkMeshWatertight(geom).isWatertight).toBe(true)

    const cleaned = cleanAndWeldGeometry(geom, 1e-6, 1e-16)
    const report = checkMeshWatertight(cleaned)
    expect(report.isWatertight).toBe(true)
    expect(report.openEdgeCount).toBe(0)
    expect(report.triCount).toBe(14)

    cleaned.dispose()
    geom.dispose()
  })

  it("removes an internal non-manifold triangle whose 3 edges are all shared without opening holes", () => {
    const box = new THREE.BoxGeometry(10, 10, 10)
    const ni = box.toNonIndexed()
    box.dispose()
    const pos = ni.getAttribute("position") as THREE.BufferAttribute
    const arr = Array.from(pos.array)
    ni.dispose()

    // On top face z=5, existing tris are (A,B,C) and (A,C,D).
    // Adding overlapping (A,B,D) and (B,C,D) makes edges AB, BC, CD, DA non-manifold (count === 3)
    // with zero open edges and no exact duplicate faces.
    const A = [-5, -5, 5], B = [5, -5, 5], C = [5, 5, 5], D = [-5, 5, 5]
    arr.push(...A, ...B, ...D, ...B, ...C, ...D)

    const geom = new THREE.BufferGeometry()
    geom.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3))

    const before = checkMeshWatertight(geom)
    expect(before.isWatertight).toBe(false)
    expect(before.nonManifoldEdgeCount).toBeGreaterThan(0)

    const result = tryFastWatertightRepair(geom)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.openEdgeCount).toBe(0)
    expect(result.report.nonManifoldEdgeCount).toBe(0)
    result.geometry.dispose()
    geom.dispose()
  })

  it("repairs an odd non-manifold edge (count === 3) via local strip-and-cap", () => {
    const box = new THREE.BoxGeometry(10, 10, 10)
    const ni = box.toNonIndexed()
    box.dispose()
    const pos = ni.getAttribute("position") as THREE.BufferAttribute
    const arr = Array.from(pos.array)
    ni.dispose()

    // Connect two existing edge endpoints (-5,-5,5)-(5,-5,5) to a third existing vertex (5,5,-5)
    // creating an internal triangle with 1 edge of count === 3 and 2 interior edges (count === 1),
    // PLUS a second triangle sharing those interior edges so removeDanglingFins cannot drop it.
    const p0 = [-5, -5, 5]
    const p1 = [5, -5, 5]
    const p2 = [5, 5, -5]
    const p3 = [-5, 5, -5]
    arr.push(...p0, ...p1, ...p2, ...p0, ...p2, ...p3)

    const geom = new THREE.BufferGeometry()
    geom.setAttribute("position", new THREE.Float32BufferAttribute(arr, 3))

    const before = checkMeshWatertight(geom)
    expect(before.isWatertight).toBe(false)
    expect(before.nonManifoldEdgeCount).toBeGreaterThan(0)

    const result = tryFastWatertightRepair(geom)
    expect(result.repaired).toBe(true)
    expect(result.report.isWatertight).toBe(true)
    expect(result.report.openEdgeCount).toBe(0)
    expect(result.report.nonManifoldEdgeCount).toBe(0)
    result.geometry.dispose()
    geom.dispose()
  })

  it("preserves inverted winding of an inner hollow cavity during watertight repair", () => {
    const outer = new THREE.BoxGeometry(20, 20, 20).toNonIndexed()
    const inner = new THREE.BoxGeometry(12, 12, 12).toNonIndexed()
    // Invert inner box triangles so it represents a hollow void
    const iPos = inner.getAttribute("position") as THREE.BufferAttribute
    for (let i = 0; i < iPos.count; i += 3) {
      const bx = iPos.getX(i + 1), by = iPos.getY(i + 1), bz = iPos.getZ(i + 1)
      const cx = iPos.getX(i + 2), cy = iPos.getY(i + 2), cz = iPos.getZ(i + 2)
      iPos.setXYZ(i + 1, cx, cy, cz)
      iPos.setXYZ(i + 2, bx, by, bz)
    }
    const oPos = outer.getAttribute("position") as THREE.BufferAttribute
    const merged = new Float32Array((oPos.count + iPos.count) * 3)
    merged.set(oPos.array as Float32Array, 0)
    merged.set(iPos.array as Float32Array, oPos.count * 3)
    const hollow = new THREE.BufferGeometry()
    hollow.setAttribute("position", new THREE.BufferAttribute(merged, 3))
    outer.dispose()
    inner.dispose()

    expect(checkMeshWatertight(hollow).isWatertight).toBe(true)

    const result = tryFastWatertightRepair(hollow)
    expect(result.report.isWatertight).toBe(true)

    // Compute signed volume of repaired geometry (should stay 20^3 - 12^3 = 6272, not 9728)
    const p = result.geometry.getAttribute("position") as THREE.BufferAttribute
    let vol6 = 0
    for (let i = 0; i < p.count; i += 3) {
      const ax = p.getX(i), ay = p.getY(i), az = p.getZ(i)
      const bx = p.getX(i + 1), by = p.getY(i + 1), bz = p.getZ(i + 1)
      const cx = p.getX(i + 2), cy = p.getY(i + 2), cz = p.getZ(i + 2)
      vol6 +=
        ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx)
    }
    expect(vol6 / 6).toBeCloseTo(20 ** 3 - 12 ** 3, 1)

    result.geometry.dispose()
    hollow.dispose()
  })
})
