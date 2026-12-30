import * as THREE from "three"
import { SceneObject } from "../types/editor"
import { sealCoincidentVertices } from "./geometryUtils"

const MAX_PREVIEW_TRIANGLES = 250_000
const POSITIVE_MIN_COS = 0.58
const NEGATIVE_MIN_COS = 0.85

export interface InflatePreviewSession {
  update: (offsetMm: number) => void
  dispose: () => void
}

/**
 * Ghost preview for Inflate slider drags, styled identically to the flip/mirror ghost:
 * translucent `accentBorder` MeshStandardMaterial (`opacity: 0.42`, `depthTest: false`),
 * with the original mesh dimmed to `0.3` opacity while active.
 */
export function createInflatePreviewSession(
  scene: THREE.Scene,
  targetMesh: THREE.Mesh,
  obj: SceneObject,
  ghostColor: string,
  requestRender?: () => void
): InflatePreviewSession | null {
  const base = obj.inflateBaseGeometry ?? obj.geometry
  const rawPos = base.getAttribute("position")
  const rawIndex = base.getIndex()
  const rawTriCount = Math.floor((rawIndex ? rawIndex.count : rawPos?.count ?? 0) / 3)
  if (!rawPos || rawTriCount < 1 || rawTriCount > MAX_PREVIEW_TRIANGLES) {
    return null
  }

  const { sx, sy, sz } = obj.scale
  const hasScale =
    Math.abs(sx) > 1e-6 &&
    Math.abs(sy) > 1e-6 &&
    Math.abs(sz) > 1e-6 &&
    (Math.abs(sx - 1) > 1e-6 ||
      Math.abs(sy - 1) > 1e-6 ||
      Math.abs(sz - 1) > 1e-6)

  const workingBase = hasScale ? base.clone() : base
  if (hasScale) workingBase.scale(sx, sy, sz)
  const sealed = sealCoincidentVertices(workingBase)
  if (workingBase !== base) workingBase.dispose()

  const pos = sealed.getAttribute("position")
  const index = sealed.getIndex()
  const triVertCount = index ? index.count : pos ? pos.count : 0
  if (!pos || triVertCount < 3) {
    sealed.dispose()
    return null
  }

  const vertCount = pos.count
  const vecSumX = new Float64Array(vertCount)
  const vecSumY = new Float64Array(vertCount)
  const vecSumZ = new Float64Array(vertCount)
  const angleSum = new Float64Array(vertCount)

  const p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  const faceNormal = new THREE.Vector3()
  const eCorner1 = new THREE.Vector3()
  const eCorner2 = new THREE.Vector3()
  const vertIdx = [0, 0, 0]

  for (let t = 0; t + 2 < triVertCount; t += 3) {
    for (let c = 0; c < 3; c++) {
      const vi = index ? index.getX(t + c) : t + c
      vertIdx[c] = vi
      p[c].fromBufferAttribute(pos, vi)
    }
    e1.subVectors(p[1], p[0])
    e2.subVectors(p[2], p[0])
    faceNormal.crossVectors(e1, e2)
    if (e1.lengthSq() === 0 || e2.lengthSq() === 0 || faceNormal.lengthSq() <= 1e-10) {
      continue
    }
    faceNormal.normalize()
    for (let c = 0; c < 3; c++) {
      const vi = vertIdx[c]
      const pNext = p[(c + 1) % 3]
      const pPrev = p[(c + 2) % 3]
      eCorner1.subVectors(pNext, p[c])
      eCorner2.subVectors(pPrev, p[c])
      if (eCorner1.lengthSq() === 0 || eCorner2.lengthSq() === 0) continue
      const angle = eCorner1.angleTo(eCorner2)
      vecSumX[vi] += faceNormal.x * angle
      vecSumY[vi] += faceNormal.y * angle
      vecSumZ[vi] += faceNormal.z * angle
      angleSum[vi] += angle
    }
  }

  const basePos = new Float32Array(vertCount * 3)
  const outPos = new Float32Array(vertCount * 3)
  const dirPos = new Float32Array(vertCount * 3)
  const dirNeg = new Float32Array(vertCount * 3)
  const invSx = hasScale ? 1 / sx : 1
  const invSy = hasScale ? 1 / sy : 1
  const invSz = hasScale ? 1 / sz : 1

  for (let v = 0; v < vertCount; v++) {
    const o = v * 3
    const bx = pos.getX(v) * invSx
    const by = pos.getY(v) * invSy
    const bz = pos.getZ(v) * invSz
    basePos[o] = bx
    basePos[o + 1] = by
    basePos[o + 2] = bz
    outPos[o] = bx
    outPos[o + 1] = by
    outPos[o + 2] = bz

    const nx = vecSumX[v]
    const ny = vecSumY[v]
    const nz = vecSumZ[v]
    const len = Math.hypot(nx, ny, nz)
    const aSum = angleSum[v]
    if (len > 1e-6 && aSum > 1e-12) {
      const cosFactor = len / aSum
      const sPos = 1 / Math.max(cosFactor, POSITIVE_MIN_COS) / len
      const sNeg = 1 / Math.max(cosFactor, NEGATIVE_MIN_COS) / len
      dirPos[o] = nx * sPos * invSx
      dirPos[o + 1] = ny * sPos * invSy
      dirPos[o + 2] = nz * sPos * invSz
      dirNeg[o] = nx * sNeg * invSx
      dirNeg[o + 1] = ny * sNeg * invSy
      dirNeg[o + 2] = nz * sNeg * invSz
    }
  }

  const geo = new THREE.BufferGeometry()
  const posAttr = new THREE.BufferAttribute(outPos, 3)
  posAttr.setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute("position", posAttr)
  if (index) geo.setIndex(index.clone())
  geo.computeVertexNormals()
  sealed.dispose()

  const mat = new THREE.MeshStandardMaterial({
    color: ghostColor,
    transparent: true,
    opacity: 0.42,
    roughness: 0.65,
    metalness: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    depthTest: false,
    emissive: ghostColor,
    emissiveIntensity: 0.2,
  })

  const ghost = new THREE.Mesh(geo, mat)
  ghost.name = "__inflatePreviewGhost"
  ghost.raycast = () => {}
  ghost.frustumCulled = false
  ghost.renderOrder = 20
  ghost.matrixAutoUpdate = false
  targetMesh.updateWorldMatrix(true, false)
  ghost.matrix.copy(targetMesh.matrixWorld)
  ghost.visible = false
  scene.add(ghost)

  const srcMat =
    !Array.isArray(targetMesh.material) &&
    typeof (targetMesh.material as THREE.Material & { opacity?: number }).opacity ===
      "number"
      ? (targetMesh.material as THREE.Material & {
          transparent: boolean
          opacity: number
          depthWrite: boolean
        })
      : null
  const savedMat = srcMat
    ? {
        transparent: srcMat.transparent,
        opacity: srcMat.opacity,
        depthWrite: srcMat.depthWrite,
      }
    : null
  let isDimmed = false
  let disposed = false

  const setDimmed = (dim: boolean) => {
    if (!srcMat || !savedMat || isDimmed === dim) return
    isDimmed = dim
    if (dim) {
      srcMat.transparent = true
      srcMat.opacity = Math.min(savedMat.opacity, 0.3)
      srcMat.depthWrite = false
    } else {
      srcMat.transparent = savedMat.transparent
      srcMat.opacity = savedMat.opacity
      srcMat.depthWrite = savedMat.depthWrite
    }
    srcMat.needsUpdate = true
  }

  return {
    update(offsetMm: number) {
      if (disposed) return
      const valid = Number.isFinite(offsetMm) ? offsetMm : 0
      const active = Math.abs(valid) > 1e-4
      ghost.visible = active
      setDimmed(active)
      if (active) {
        const dir = valid >= 0 ? dirPos : dirNeg
        for (let i = 0; i < outPos.length; i++) {
          outPos[i] = basePos[i] + dir[i] * valid
        }
        posAttr.needsUpdate = true
        targetMesh.updateWorldMatrix(true, false)
        ghost.matrix.copy(targetMesh.matrixWorld)
      }
      requestRender?.()
    },
    dispose() {
      if (disposed) return
      disposed = true
      setDimmed(false)
      scene.remove(ghost)
      geo.dispose()
      mat.dispose()
      requestRender?.()
    },
  }
}
