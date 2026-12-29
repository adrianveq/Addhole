import { describe, it, expect } from "vitest"
import * as THREE from "three"
import {
  BVH_MIN_TRIANGLES,
  computeMinWorldZForGeometry,
  ensureMeshBvh,
  installMeshBvhRaycast,
  withFirstHitOnly,
} from "./meshBvh"
import {
  compactIndexedGeometry,
  fastConnectedComponentCount,
  fastExtractCoplanarPatchGeometry,
  fastFindConnectedComponents,
} from "./meshTopology"
import { splitGeometryIntoParts } from "./geometryOps"
import { buildBottomContactGeometry } from "./sceneHelpers"
import {
  buildIncrementalAutosaveManifest,
  deserializeProjectPayload,
  serializeProjectPayload,
  type StoredGeometryBlob,
} from "../utils/projectStorage"
import type { SceneObject } from "../types/editor"

function bruteForceMinWorldZ(
  geometry: THREE.BufferGeometry,
  matrixWorld: THREE.Matrix4
): number {
  const pos = geometry.getAttribute("position")
  const pt = new THREE.Vector3()
  let minZ = Infinity
  for (let i = 0; i < pos.count; i++) {
    pt.fromBufferAttribute(pos, i).applyMatrix4(matrixWorld)
    if (pt.z < minZ) minZ = pt.z
  }
  return minZ
}

describe("dense mesh performance optimizations (lossless)", () => {
  it("accelerates raycasting via indirect MeshBVH with identical hits and cleans up on dispose", () => {
    installMeshBvhRaycast()
    const sphere = new THREE.SphereGeometry(25, 40, 32).toNonIndexed()
    const compact = compactIndexedGeometry(sphere, true)
    expect(compact.index).not.toBeNull()
    const originalIndexArray = compact.index!.array.slice()

    const mesh = new THREE.Mesh(
      compact,
      new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, flatShading: true })
    )
    mesh.position.set(12, -8, 30)
    mesh.rotation.set(0.4, -0.25, 0.8)
    mesh.updateMatrixWorld(true)

    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(12, -8, 120),
      new THREE.Vector3(0, 0, -1)
    )
    const hits = withFirstHitOnly(raycaster, () =>
      raycaster.intersectObject(mesh, false)
    )
    expect(hits.length).toBe(1)
    expect(compact.boundsTree).toBeDefined()
    // Indirect BVH must not mutate geometry.index in place
    expect(Array.from(compact.index!.array)).toEqual(
      Array.from(originalIndexArray)
    )
    expect(hits[0].point.z).toBeCloseTo(55, 1)

    compact.dispose()
    expect(compact.boundsTree).toBeFalsy()
  })

  it("computes exact minWorldZ via O(1) upright and O(log N) BVH tilted paths", () => {
    const raw = new THREE.TorusKnotGeometry(18, 5, 120, 20).toNonIndexed()
    const geom = compactIndexedGeometry(raw, true)
    expect(ensureMeshBvh(geom)).not.toBeNull()
    expect(
      (geom.index ? geom.index.count : geom.attributes.position.count) / 3
    ).toBeGreaterThanOrEqual(BVH_MIN_TRIANGLES)

    // 1. Upright transform (O(1) bounding-box fast path)
    const upright = new THREE.Matrix4().compose(
      new THREE.Vector3(15, -22, 7.5),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, 1.23, "ZYX")),
      new THREE.Vector3(1.2, 0.9, 1.4)
    )
    expect(computeMinWorldZForGeometry(geom, upright)).toBeCloseTo(
      bruteForceMinWorldZ(geom, upright),
      5
    )

    // 2. Arbitrary 3D tilted transform (O(log N) MeshBVH branch-and-bound path)
    const tilted = new THREE.Matrix4().compose(
      new THREE.Vector3(-4, 19, 33.2),
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler(0.73, -1.11, 0.44, "ZYX")
      ),
      new THREE.Vector3(0.85, 1.35, 1.15)
    )
    expect(computeMinWorldZForGeometry(geom, tilted)).toBeCloseTo(
      bruteForceMinWorldZ(geom, tilted),
      5
    )

    geom.dispose()
  })

  it("losslessly compacts non-indexed meshes while preserving exact triangles and vertex colors", () => {
    const a = new THREE.BoxGeometry(10, 10, 10).toNonIndexed()
    const pos = a.getAttribute("position")
    const colors = new Float32Array(pos.count * 3)
    for (let i = 0; i < pos.count; i++) {
      const topHalf = i < pos.count / 2
      colors[i * 3] = topHalf ? 1 : 0.2
      colors[i * 3 + 1] = topHalf ? 0.5 : 0.8
      colors[i * 3 + 2] = 0.25
    }
    a.setAttribute("color", new THREE.BufferAttribute(colors, 3))
    const origPositions = Float32Array.from(pos.array as Float32Array)
    const origColors = Float32Array.from(colors)

    const compacted = compactIndexedGeometry(a, false)
    expect(compacted.index).not.toBeNull()
    expect(compacted.getAttribute("position").count).toBeLessThan(pos.count)

    const expanded = compacted.toNonIndexed()
    expect(
      Array.from(expanded.getAttribute("position").array as Float32Array)
    ).toEqual(Array.from(origPositions))
    expect(
      Array.from(expanded.getAttribute("color").array as Float32Array)
    ).toEqual(Array.from(origColors))

    a.dispose()
    compacted.dispose()
    expanded.dispose()
  })

  it("finds connected components, splits parts, extracts coplanar patches, and builds bottom contact on indexed meshes", () => {
    const box1 = new THREE.BoxGeometry(10, 10, 10)
    box1.translate(-20, 0, 5)
    const box2 = new THREE.BoxGeometry(10, 10, 10)
    box2.translate(20, 0, 5)

    const n1 = box1.toNonIndexed()
    const n2 = box2.toNonIndexed()
    const mergedPos = new Float32Array(
      n1.attributes.position.array.length + n2.attributes.position.array.length
    )
    mergedPos.set(n1.attributes.position.array as Float32Array, 0)
    mergedPos.set(
      n2.attributes.position.array as Float32Array,
      n1.attributes.position.array.length
    )
    const raw = new THREE.BufferGeometry()
    raw.setAttribute("position", new THREE.BufferAttribute(mergedPos, 3))
    const indexed = compactIndexedGeometry(raw, true)

    expect(fastConnectedComponentCount(indexed)).toBe(2)
    expect(fastFindConnectedComponents(indexed)).toHaveLength(2)

    const parts = splitGeometryIntoParts(indexed)
    expect(parts).toHaveLength(2)

    // Coplanar patch on one face of a box should have 2 triangles (6 vertices)
    const patch = fastExtractCoplanarPatchGeometry(parts[0], 0)
    expect(patch.getAttribute("position").count).toBe(6)

    // Bottom contact should extract bottom 2 triangles (6 vertices)
    const contact = buildBottomContactGeometry(parts[0])
    expect(contact.getAttribute("position").count).toBe(6)

    // When rotated 90° around X, the contact face should switch to the side now facing world -Z
    const rot90X = new THREE.Matrix4().makeRotationX(Math.PI / 2)
    const rotatedContact = buildBottomContactGeometry(parts[0], rot90X)
    expect(rotatedContact.getAttribute("position").count).toBe(6)
    const rp = rotatedContact.getAttribute("position")
    const tmp = new THREE.Vector3()
    for (let i = 0; i < rp.count; i++) {
      tmp.set(rp.getX(i), rp.getY(i), rp.getZ(i)).applyMatrix4(rot90X)
      // Box half-height after 90° X rotation is 5 (original depth/2) -> minZ = -5, offset -0.06
      expect(tmp.z).toBeCloseTo(-5.06, 2)
    }

    // When rotated 45° around X (only an edge touches the bottom), no face should be highlighted
    const rot45X = new THREE.Matrix4().makeRotationX(Math.PI / 4)
    const edgeContact = buildBottomContactGeometry(parts[0], rot45X)
    expect(edgeContact.getAttribute("position").count).toBe(0)

    box1.dispose()
    box2.dispose()
    n1.dispose()
    n2.dispose()
    indexed.dispose()
    parts.forEach((p) => p.dispose())
    patch.dispose()
    contact.dispose()
    rotatedContact.dispose()
    edgeContact.dispose()
  })

  it("round-trips both incremental geomRef manifests and legacy v2 project payloads", () => {
    const geom = compactIndexedGeometry(
      new THREE.BoxGeometry(12, 14, 16).toNonIndexed(),
      true
    )
    const obj: SceneObject = {
      id: "part_1",
      name: "Test Cube",
      color: "#38BDF8",
      opacity: 0.9,
      isHole: false,
      partCount: 1,
      visible: true,
      geometry: geom,
      baseDim: { x: 1.2, y: 1.4, z: 1.6 },
      scale: { sx: 1, sy: 1, sz: 1 },
      pos: { x: 1, y: 2, z: 0 },
      rot: { x: 0, y: 0, z: 45 },
    }

    // 1. Incremental manifest round-trip
    const { manifest, geometriesByUuid } = buildIncrementalAutosaveManifest(
      [obj],
      20,
      5,
      "Plate"
    )
    expect(manifest.objects[0].coords).toBeUndefined()
    expect(manifest.objects[0].geomRef).toBe(geom.uuid)

    const geomBlobs = new Map<string, StoredGeometryBlob>()
    for (const [uuid, g] of geometriesByUuid) {
      geomBlobs.set(uuid, {
        position: Float32Array.from(
          g.getAttribute("position").array as Float32Array
        ),
        index: g.index
          ? (g.index.array.slice() as Uint16Array | Uint32Array)
          : undefined,
      })
    }
    const restoredIncremental = deserializeProjectPayload({
      ...manifest,
      __geomBlobs: geomBlobs,
    })
    expect(restoredIncremental.objects).toHaveLength(1)
    expect(restoredIncremental.objects[0].geometry.uuid).toBe(geom.uuid)
    expect(restoredIncremental.objects[0].geometry.index).not.toBeNull()

    // 2. Legacy v2 JSON (.aho) payload round-trip
    const legacyJson = serializeProjectPayload([obj], 20, 5, "Plate")
    const restoredLegacy = deserializeProjectPayload(legacyJson)
    expect(restoredLegacy.objects).toHaveLength(1)
    expect(restoredLegacy.objects[0].name).toBe("Test Cube")
    expect(restoredLegacy.objects[0].geometry.index).not.toBeNull()

    geom.dispose()
    restoredIncremental.objects[0].geometry.dispose()
    restoredLegacy.objects[0].geometry.dispose()
  })
})
