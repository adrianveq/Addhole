import * as THREE from "three"
import { getCachedMeasureMeshBox } from "./viewportSceneHelpers"

export interface AlignPreviewState {
  axis: "x" | "y" | "z"
  mode: "min" | "center" | "max" | "distribute"
}

export interface UpdateAlignRigParams {
  alignPrev: AlignPreviewState | null | undefined
  currentSelectedIds: string[]
  objectMap: Map<string, THREE.Object3D>
  meshMap: Map<string, THREE.Mesh>
  alignGhostGroup: THREE.Group
  alignGuideGroup: THREE.Group
  alignRigGroup: THREE.Group
  alignDotMeshes: THREE.Mesh[]
  alignGhostMaterial: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial
  alignGuideMat: THREE.LineDashedMaterial
  alignDotGeo: THREE.BufferGeometry
  alignDotMats: Record<"x" | "y" | "z", THREE.MeshBasicMaterial>
  alignRigAxisMats: Record<"x" | "y" | "z", THREE.LineBasicMaterial>
  clearAlignGuides: () => void
  clearAlignRig: () => void
  activeCam: THREE.Camera
  orthoCam: THREE.OrthographicCamera
  lastAlignGhostKey: string
  lastAlignRigKey: string
}

export function updateViewportAlignRig(p: UpdateAlignRigParams): {
  lastAlignGhostKey: string
  lastAlignRigKey: string
} {
  let { lastAlignGhostKey, lastAlignRigKey } = p
  const {
    currentSelectedIds,
    objectMap,
    meshMap,
    alignGhostGroup,
    alignGuideGroup,
    alignRigGroup,
    alignDotMeshes,
    alignGhostMaterial,
    alignGuideMat,
    alignDotGeo,
    alignDotMats,
    alignRigAxisMats,
    clearAlignGuides,
    clearAlignRig,
    activeCam,
    orthoCam,
  } = p
  const alignPreviewRef = { current: p.alignPrev }
      const alignPrev = alignPreviewRef.current
      const alignGhostKey =
        alignPrev && currentSelectedIds.length >= 2
          ? `${alignPrev.axis}:${alignPrev.mode}:${currentSelectedIds.join(",")}`
          : ""
      if (alignGhostKey !== lastAlignGhostKey) {
        lastAlignGhostKey = alignGhostKey
        alignGhostGroup.clear()
        clearAlignGuides()
        if (alignPrev && currentSelectedIds.length >= 2) {
          const entries: Array<{ obj: THREE.Object3D; box: THREE.Box3 }> = []
          const globalBox = new THREE.Box3()
          for (const id of currentSelectedIds) {
            const srcObj = objectMap.get(id) || meshMap.get(id)
            if (!srcObj) continue
            srcObj.updateMatrixWorld(true)
            const box = getCachedMeasureMeshBox(srcObj, new THREE.Box3())
            if (box.isEmpty()) continue
            entries.push({ obj: srcObj, box })
            globalBox.union(box)
          }
          if (entries.length >= 2) {
            const { axis, mode } = alignPrev
            const guideVerts: number[] = []
            const addGhostForObj = (obj: THREE.Object3D, deltaMm: number) => {
              obj.traverse((child) => {
                if (child instanceof THREE.Mesh && child.geometry) {
                  const ghostMesh = new THREE.Mesh(
                    child.geometry,
                    alignGhostMaterial
                  )
                  ghostMesh.position.setFromMatrixPosition(child.matrixWorld)
                  ghostMesh.quaternion.setFromRotationMatrix(child.matrixWorld)
                  ghostMesh.scale.setFromMatrixScale(child.matrixWorld)
                  ghostMesh.position[axis] += deltaMm
                  ghostMesh.renderOrder = 20
                  alignGhostGroup.add(ghostMesh)
                }
              })
            }

            if (mode === "distribute") {
              if (entries.length >= 3) {
                const distEntries = entries
                  .map(({ obj, box }) => ({
                    obj,
                    box,
                    center: (box.min[axis] + box.max[axis]) / 2,
                    size: box.max[axis] - box.min[axis],
                  }))
                  .sort((a, b) => a.center - b.center)
                const firstMin = distEntries[0].box.min[axis]
                const lastMax = distEntries[distEntries.length - 1].box.max[axis]
                const sumSizes = distEntries.reduce((acc, e) => acc + e.size, 0)
                const gap = (lastMax - firstMin - sumSizes) / (distEntries.length - 1)
                let cursor = firstMin + distEntries[0].size + gap
                const centerPt = new THREE.Vector3()
                for (let i = 1; i < distEntries.length - 1; i++) {
                  const e = distEntries[i]
                  const deltaMm = cursor - e.box.min[axis]
                  cursor += e.size + gap
                  if (Math.abs(deltaMm) < 0.01) continue
                  addGhostForObj(e.obj, deltaMm)
                  e.box.getCenter(centerPt)
                  const startPt = centerPt.clone()
                  const endPt = centerPt.clone()
                  endPt[axis] += deltaMm
                  guideVerts.push(
                    startPt.x, startPt.y, startPt.z,
                    endPt.x, endPt.y, endPt.z
                  )
                }
              }
            } else {
              const targetVal =
                mode === "min"
                  ? globalBox.min[axis]
                  : mode === "max"
                    ? globalBox.max[axis]
                    : (globalBox.min[axis] + globalBox.max[axis]) / 2
              const pad = 8
              const guideZ = globalBox.min.z <= 0.2 ? 0.25 : globalBox.min.z
              if (axis === "x") {
                guideVerts.push(
                  targetVal, globalBox.min.y - pad, guideZ,
                  targetVal, globalBox.max.y + pad, guideZ
                )
              } else if (axis === "y") {
                guideVerts.push(
                  globalBox.min.x - pad, targetVal, guideZ,
                  globalBox.max.x + pad, targetVal, guideZ
                )
              } else {
                guideVerts.push(
                  globalBox.min.x - pad, globalBox.min.y, targetVal,
                  globalBox.max.x + pad, globalBox.min.y, targetVal
                )
              }
              for (const { obj, box } of entries) {
                const curVal =
                  mode === "min"
                    ? box.min[axis]
                    : mode === "max"
                      ? box.max[axis]
                      : (box.min[axis] + box.max[axis]) / 2
                const deltaMm = targetVal - curVal
                if (Math.abs(deltaMm) < 0.01) continue
                addGhostForObj(obj, deltaMm)
              }
            }
            if (guideVerts.length > 0) {
              const guideGeo = new THREE.BufferGeometry()
              guideGeo.setAttribute(
                "position",
                new THREE.Float32BufferAttribute(guideVerts, 3)
              )
              alignGuideMat.color.setHex(
                axis === "x" ? 0xeb9090 : axis === "y" ? 0x78d896 : 0x55b3f5
              )
              const guideLines = new THREE.LineSegments(guideGeo, alignGuideMat)
              guideLines.computeLineDistances()
              guideLines.renderOrder = 21
              alignGuideGroup.add(guideLines)
            }
          }
        }
      }
      if (currentSelectedIds.length >= 2) {
        const boxes: THREE.Box3[] = []
        const globalBox = new THREE.Box3()
        for (const id of currentSelectedIds) {
          const srcObj = objectMap.get(id) || meshMap.get(id)
          if (!srcObj) continue
          srcObj.updateMatrixWorld(true)
          const box = getCachedMeasureMeshBox(srcObj, new THREE.Box3())
          if (box.isEmpty()) continue
          boxes.push(box)
          globalBox.union(box)
        }
        if (boxes.length >= 2) {
          const tick = 10
          const baseZ = globalBox.min.z <= 0.2 ? 0.25 : globalBox.min.z
          const xEdgeY = globalBox.min.y
          const yEdgeX = globalBox.max.x
          const zPoleX = globalBox.min.x
          const zPoleY = globalBox.min.y
          const zTickX = zPoleX - tick

          const axes: Array<"x" | "y" | "z"> = ["x", "y", "z"]
          const modes: Array<"min" | "center" | "max"> = ["min", "center", "max"]
          const alignedMap: Record<"x" | "y" | "z", Record<"min" | "center" | "max", boolean>> = {
            x: { min: false, center: false, max: false },
            y: { min: false, center: false, max: false },
            z: { min: false, center: false, max: false },
          }
          const targetMap: Record<"x" | "y" | "z", Record<"min" | "center" | "max", number>> = {
            x: { min: 0, center: 0, max: 0 },
            y: { min: 0, center: 0, max: 0 },
            z: { min: 0, center: 0, max: 0 },
          }
          let alignMask = 0
          let bit = 1
          for (const ax of axes) {
            for (const md of modes) {
              const tv =
                md === "min"
                  ? globalBox.min[ax]
                  : md === "max"
                    ? globalBox.max[ax]
                    : (globalBox.min[ax] + globalBox.max[ax]) / 2
              targetMap[ax][md] = tv
              const isAl = boxes.every((b) => {
                const v =
                  md === "min"
                    ? b.min[ax]
                    : md === "max"
                      ? b.max[ax]
                      : (b.min[ax] + b.max[ax]) / 2
                return Math.abs(v - tv) < 0.05
              })
              alignedMap[ax][md] = isAl
              if (isAl) alignMask |= bit
              bit <<= 1
            }
          }

          const rigKey = `${currentSelectedIds.join(",")}:${alignMask}:${globalBox.min.x.toFixed(2)},${globalBox.min.y.toFixed(2)},${globalBox.min.z.toFixed(2)},${globalBox.max.x.toFixed(2)},${globalBox.max.y.toFixed(2)},${globalBox.max.z.toFixed(2)}`
          if (rigKey !== lastAlignRigKey) {
            lastAlignRigKey = rigKey
            clearAlignRig()
            const { min, max } = globalBox

            const addDot = (
              ax: "x" | "y" | "z",
              md: "min" | "center" | "max",
              x: number,
              y: number,
              z: number
            ) => {
              const dot = new THREE.Mesh(alignDotGeo, alignDotMats[ax])
              dot.position.set(x, y, z)
              dot.renderOrder = 22
              dot.userData = { alignAxis: ax, alignMode: md }
              alignRigGroup.add(dot)
              alignDotMeshes.push(dot)
            }

            if (!alignedMap.x.min || !alignedMap.x.center || !alignedMap.x.max) {
              const xTickEndY = xEdgeY - tick
              const verts: number[] = [min.x, xEdgeY, baseZ, max.x, xEdgeY, baseZ]
              for (const md of modes) {
                if (alignedMap.x[md]) continue
                const vx = targetMap.x[md]
                verts.push(vx, xEdgeY, baseZ, vx, xTickEndY, baseZ)
                addDot("x", md, vx, xTickEndY, baseZ)
              }
              const xTickGeo = new THREE.BufferGeometry()
              xTickGeo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3))
              const xTicks = new THREE.LineSegments(xTickGeo, alignRigAxisMats.x)
              xTicks.renderOrder = 22
              alignRigGroup.add(xTicks)
            }

            if (!alignedMap.y.min || !alignedMap.y.center || !alignedMap.y.max) {
              const yTickEndX = yEdgeX + tick
              const verts: number[] = [yEdgeX, min.y, baseZ, yEdgeX, max.y, baseZ]
              for (const md of modes) {
                if (alignedMap.y[md]) continue
                const vy = targetMap.y[md]
                verts.push(yEdgeX, vy, baseZ, yTickEndX, vy, baseZ)
                addDot("y", md, yTickEndX, vy, baseZ)
              }
              const yTickGeo = new THREE.BufferGeometry()
              yTickGeo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3))
              const yTicks = new THREE.LineSegments(yTickGeo, alignRigAxisMats.y)
              yTicks.renderOrder = 22
              alignRigGroup.add(yTicks)
            }

            if (!alignedMap.z.min || !alignedMap.z.center || !alignedMap.z.max) {
              const verts: number[] = [zPoleX, zPoleY, min.z, zPoleX, zPoleY, max.z]
              for (const md of modes) {
                if (alignedMap.z[md]) continue
                const vz = targetMap.z[md]
                verts.push(zPoleX, zPoleY, vz, zTickX, zPoleY, vz)
                addDot("z", md, zTickX, zPoleY, vz)
              }
              const zTickGeo = new THREE.BufferGeometry()
              zTickGeo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3))
              const zTicks = new THREE.LineSegments(zTickGeo, alignRigAxisMats.z)
              zTicks.renderOrder = 22
              alignRigGroup.add(zTicks)
            }
          }

          const activePrev = alignPreviewRef.current
          for (const dot of alignDotMeshes) {
            const baseScale =
              activeCam instanceof THREE.PerspectiveCamera
                ? activeCam.position.distanceTo(dot.position) * 0.0045
                : ((orthoCam.top - orthoCam.bottom) / orthoCam.zoom) * 0.0045
            const isHovered =
              activePrev?.axis === dot.userData.alignAxis &&
              activePrev?.mode === dot.userData.alignMode
            dot.scale.setScalar(isHovered ? baseScale * 1.35 : baseScale)
          }
        } else if (lastAlignRigKey) {
          lastAlignRigKey = ""
          clearAlignRig()
        }
      } else if (lastAlignRigKey) {
        lastAlignRigKey = ""
        clearAlignRig()
      }
  return { lastAlignGhostKey, lastAlignRigKey }
}
