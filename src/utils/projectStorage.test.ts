import { describe, expect, it } from "vitest"
import * as THREE from "three"
import type { SavedMeasurement, SceneObject } from "../types/editor"
import {
  decodeProjectFileBytes,
  deserializeProjectPayload,
  encodeProjectFileBytes,
  serializeProjectPayload,
} from "./projectStorage"

describe("projectStorage round-trip", () => {
  it("preserves objects, assembly hierarchy, instanceGroupId, and saved measurements", () => {
    const geom = new THREE.BoxGeometry(10, 20, 30)
    geom.computeBoundingBox()

    const groupObj: SceneObject = {
      id: "grp-1",
      name: "Assembly 1",
      color: "transparent",
      opacity: 1,
      isHole: false,
      isAssembly: true,
      type: "group",
      parentId: null,
      partCount: 0,
      visible: true,
      geometry: new THREE.BufferGeometry(),
      baseDim: { x: 1, y: 2, z: 3 },
      scale: { sx: 1, sy: 1, sz: 1 },
      pos: { x: 2, y: -1, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
    }

    const childObj: SceneObject = {
      id: "part-1",
      name: "Part 1",
      color: "#38bdf8",
      opacity: 0.9,
      materialType: "metal",
      instanceGroupId: "inst-abc",
      isHole: false,
      type: "mesh",
      parentId: "grp-1",
      partCount: 1,
      visible: true,
      geometry: geom,
      baseDim: { x: 1, y: 2, z: 3 },
      scale: { sx: 1.5, sy: 1, sz: 1 },
      pos: { x: 0, y: 0, z: 1.5 },
      rot: { x: 0, y: 0, z: 30 },
    }

    const measurements: SavedMeasurement[] = [
      {
        id: "m-1",
        pointA: [0, 0, 0],
        pointB: [20, 0, 15],
        objectIdA: "grp-1",
        localPointA: [0, 0, 0],
        objectIdB: "part-1",
        localPointB: [5, 0, 0],
        offset: [0, 10, 0],
        axis: "x",
        distanceCm: 20,
        visible: true,
        label: "20 mm",
      },
    ]

    const payload = serializeProjectPayload(
      [groupObj, childObj],
      22,
      1,
      "CustomPlate",
      { x: true, y: false, z: true },
      false,
      measurements
    )
    const json = JSON.parse(JSON.stringify(payload))
    const restored = deserializeProjectPayload(json)

    expect(restored.gridSizeCm).toBe(22)
    expect(restored.plateName).toBe("CustomPlate")
    expect(restored.plateAxes).toEqual({ x: true, y: false, z: true })
    expect(restored.objects).toHaveLength(2)

    const rGroup = restored.objects.find((o) => o.id === "grp-1")!
    const rChild = restored.objects.find((o) => o.id === "part-1")!
    expect(rGroup.isAssembly).toBe(true)
    expect(rChild.parentId).toBe("grp-1")
    expect(rChild.instanceGroupId).toBe("inst-abc")
    expect(rChild.materialType).toBe("metal")

    expect(restored.measurements).toHaveLength(1)
    expect(restored.measurements[0].objectIdA).toBe("grp-1")
    expect(restored.measurements[0].localPointA).toEqual([0, 0, 0])
    expect(restored.measurements[0].axis).toBe("x")
    expect(restored.measurements[0].label).toBe("20 mm")
  })

  it("rejects empty or invalid project payloads", () => {
    expect(() => deserializeProjectPayload(null)).toThrow()
    expect(() => deserializeProjectPayload({})).toThrow()
    expect(() => deserializeProjectPayload({ objects: "not-an-array" })).toThrow()
  })

  it("sanitizes NaN, Infinity, and zero scale values on deserialize", () => {
    const restored = deserializeProjectPayload({
      objects: [
        {
          id: "bad-1",
          name: "Bad",
          type: "mesh",
          pos: { x: NaN, y: Infinity, z: -Infinity },
          rot: { x: "oops", y: null, z: 45 },
          scale: { sx: 0, sy: NaN, sz: Infinity },
          baseDim: { x: 1, y: 1, z: 1 },
          coords: [],
        },
      ],
    })
    expect(restored.objects).toHaveLength(1)
    const obj = restored.objects[0]
    expect(obj.pos).toEqual({ x: 0, y: 0, z: 0 })
    expect(obj.rot).toEqual({ x: 0, y: 0, z: 45 })
    expect(obj.scale).toEqual({ sx: 1, sy: 1, sz: 1 })
  })

  it("encodes .aho project payloads as gzip and decodes both gzip and legacy JSON", () => {
    const geom = new THREE.BoxGeometry(10, 20, 30)
    const obj: SceneObject = {
      id: "gzip-1",
      name: "Gzip Box",
      color: "#38bdf8",
      opacity: 1,
      isHole: false,
      type: "mesh",
      parentId: null,
      partCount: 1,
      visible: true,
      geometry: geom,
      baseDim: { x: 1, y: 2, z: 3 },
      scale: { sx: 1, sy: 1, sz: 1 },
      pos: { x: 0, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
    }
    const payload = serializeProjectPayload([obj], 20, 1, "Plate")
    const plainBytes = new TextEncoder().encode(JSON.stringify(payload))
    const gzipBytes = encodeProjectFileBytes(payload)

    expect(gzipBytes[0]).toBe(0x1f)
    expect(gzipBytes[1]).toBe(0x8b)
    expect(gzipBytes.length).toBeLessThan(plainBytes.length)

    const fromGzip = deserializeProjectPayload(decodeProjectFileBytes(gzipBytes))
    expect(fromGzip.objects).toHaveLength(1)
    expect(fromGzip.objects[0].name).toBe("Gzip Box")

    const fromLegacyJson = deserializeProjectPayload(
      decodeProjectFileBytes(plainBytes.buffer)
    )
    expect(fromLegacyJson.objects).toHaveLength(1)
    expect(fromLegacyJson.objects[0].id).toBe("gzip-1")
  })

  it("preserves textData.chamferMm, custom fontId, bevelModifier name/colorIndex, and primitive applied flags", () => {
    const geom = new THREE.BoxGeometry(10, 10, 10)
    const obj: SceneObject = {
      id: "meta-1",
      name: "Meta Box",
      color: "#E2E8F0",
      opacity: 1,
      isHole: false,
      type: "mesh",
      parentId: null,
      partCount: 1,
      visible: true,
      geometry: geom,
      baseDim: { x: 1, y: 1, z: 1 },
      scale: { sx: 1, sy: 1, sz: 1 },
      pos: { x: 0, y: 0, z: 0 },
      rot: { x: 0, y: 0, z: 0 },
      primitiveKind: "cylinder",
      primitiveShapeApplied: true,
      primitiveAppliedParams: { sides: true },
      primitiveEdgesApplied: true,
      textData: {
        content: "Hi",
        fontId: "custom:my_font",
        sizeMm: 20,
        heightMm: 5,
        chamferMm: 0.6,
      },
      bevelModifiers: [
        {
          id: "bev-1",
          name: "Top Edge",
          colorIndex: 3,
          enabled: true,
          profile: "fillet",
          sizeMm: 1.5,
          edges: [],
        },
      ],
    }

    const payload = serializeProjectPayload([obj], 20, 1, "Plate")
    const restored = deserializeProjectPayload(JSON.parse(JSON.stringify(payload)))
    const r = restored.objects[0]

    expect(r.primitiveShapeApplied).toBe(true)
    expect(r.primitiveAppliedParams).toEqual({ sides: true })
    expect(r.primitiveEdgesApplied).toBe(true)
    expect(r.textData?.fontId).toBe("custom:my_font")
    expect(r.textData?.chamferMm).toBe(0.6)
    expect(r.bevelModifiers?.[0].name).toBe("Top Edge")
    expect(r.bevelModifiers?.[0].colorIndex).toBe(3)
    geom.dispose()
    r.geometry.dispose()
  })
})
