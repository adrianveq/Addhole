import * as THREE from "three"
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js"
import { signedMeshVolume, type CutFrame } from "./organicCutOps"

export interface SnapDims {
  halfW: number
  neckHalf: number
  barb: number
  slotHalf: number
  tipHalf: number
  depth: number
  embedMm: number
  barbBaseZ: number
  barbPeakZ: number
  barbCrestZ: number
  slotBottom: number
  slotArcR: number
  entryCh: number
  height: number
}

function computeSnapDims(effectiveSizeMm: number, effectiveHeightMm: number): SnapDims {
  const halfW = Math.max(1, effectiveSizeMm * 0.5)
  const height = Math.max(0.5, effectiveHeightMm)
  const depth = THREE.MathUtils.clamp(effectiveSizeMm * 0.6, 1.6, 18)
  const embedMm = THREE.MathUtils.clamp(Math.min(height * 0.4, 2.0), 0.8, 2.0)

  const barb = Math.min(THREE.MathUtils.clamp(effectiveSizeMm * 0.085, 0.32, 0.9), halfW * 0.26)
  const neckHalf = halfW - barb
  const slotHalf = Math.min(THREE.MathUtils.clamp(effectiveSizeMm * 0.13, 0.22, 2.0), neckHalf * 0.42)
  const armMinTip = Math.max(0.28, (neckHalf - slotHalf) * 0.52)
  const tipHalf = Math.min(neckHalf, Math.max(slotHalf + armMinTip, neckHalf - barb * 0.45))

  const barbBaseZ = height * 0.32
  const retRise = Math.min(barb * 0.9, height * 0.18)
  const barbPeakZ = barbBaseZ + retRise
  const crestH = Math.min(THREE.MathUtils.clamp(barb * 0.35, 0.12, 0.38), height * 0.12)
  const barbCrestZ = Math.min(height * 0.74, barbPeakZ + crestH)

  const slotBottom = Math.min(height * 0.16, Math.max(0.1, slotHalf * 0.4))
  const slotArcR = Math.min(slotHalf, Math.max(0.06, barbPeakZ * 0.32))
  const entryCh = Math.min(THREE.MathUtils.clamp(0.42, 0.2, 0.65), barbBaseZ * 0.65)

  return {
    halfW,
    neckHalf,
    barb,
    slotHalf,
    tipHalf,
    depth,
    embedMm,
    barbBaseZ,
    barbPeakZ,
    barbCrestZ,
    slotBottom,
    slotArcR,
    entryCh,
    height,
  }
}

function buildSnapPegShape(d: SnapDims, embedBottom: number): THREE.Shape {
  const s = new THREE.Shape()
  s.moveTo(-d.neckHalf, embedBottom)
  s.lineTo(d.neckHalf, embedBottom)
  s.lineTo(d.neckHalf, d.barbBaseZ)
  s.lineTo(d.halfW, d.barbPeakZ)
  s.lineTo(d.halfW, d.barbCrestZ)
  s.lineTo(d.tipHalf, d.height)
  s.lineTo(d.slotHalf, d.height)
  s.lineTo(d.slotHalf, d.slotBottom + d.slotArcR)

  // Semicircular stress-relief slot root (reduces cracking in FDM & SLA)
  const arcSegs = 8
  for (let i = 1; i < arcSegs; i++) {
    const a = (i / arcSegs) * Math.PI
    const x = Math.cos(a) * d.slotHalf
    const y = d.slotBottom + d.slotArcR - Math.sin(a) * d.slotArcR
    s.lineTo(x, y)
  }
  s.lineTo(-d.slotHalf, d.slotBottom + d.slotArcR)
  s.lineTo(-d.slotHalf, d.height)
  s.lineTo(-d.tipHalf, d.height)
  s.lineTo(-d.halfW, d.barbCrestZ)
  s.lineTo(-d.halfW, d.barbPeakZ)
  s.lineTo(-d.neckHalf, d.barbBaseZ)
  s.closePath()
  return s
}

function buildSnapSocketShape(d: SnapDims, tol: number, embedBottom: number): THREE.Shape {
  const sNeck = d.neckHalf + tol
  const sHalfW = d.halfW + tol
  const sTop = d.height + tol + 0.4
  const sCrestTop = Math.min(sTop - 0.15, d.barbCrestZ + tol * 0.5)
  const sTipHalf = Math.max(sNeck * 0.6, d.tipHalf + tol)
  const ch = d.entryCh

  const s = new THREE.Shape()
  s.moveTo(-sNeck - ch, embedBottom)
  s.lineTo(sNeck + ch, embedBottom)
  s.lineTo(sNeck + ch, 0)
  s.lineTo(sNeck, ch)
  s.lineTo(sNeck, d.barbBaseZ)
  s.lineTo(sHalfW, d.barbPeakZ)
  s.lineTo(sHalfW, sCrestTop)
  s.lineTo(sTipHalf, sTop)
  s.lineTo(-sTipHalf, sTop)
  s.lineTo(-sHalfW, sCrestTop)
  s.lineTo(-sHalfW, d.barbPeakZ)
  s.lineTo(-sNeck, d.barbBaseZ)
  s.lineTo(-sNeck, ch)
  s.lineTo(-sNeck - ch, 0)
  s.closePath()
  return s
}

function extrudeToFrame(
  shape: THREE.Shape,
  extrudeDepth: number,
  frame: CutFrame,
  pegDir: 1 | -1
): THREE.BufferGeometry {
  const raw = new THREE.ExtrudeGeometry(shape, {
    depth: extrudeDepth,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1,
  })
  raw.translate(0, 0, -extrudeDepth * 0.5)
  raw.deleteAttribute("uv")
  raw.deleteAttribute("normal")

  const welded = mergeVertices(raw, 1e-4)
  raw.dispose()

  // Map local (x, y, z) -> (u, normal * pegDir, v) centered at frame.origin
  const basis = new THREE.Matrix4().makeBasis(
    frame.u,
    frame.normal.clone().multiplyScalar(pegDir),
    frame.v
  )
  basis.setPosition(frame.origin)
  welded.applyMatrix4(basis)

  if (signedMeshVolume(welded) < 0 && welded.index) {
    const arr = welded.index.array as Uint16Array | Uint32Array
    for (let i = 0; i < arr.length; i += 3) {
      const swap = arr[i + 1]
      arr[i + 1] = arr[i + 2]
      arr[i + 2] = swap
    }
  }

  welded.computeVertexNormals()
  welded.computeBoundingBox()
  welded.computeBoundingSphere()
  return welded
}

export function buildSnapConnectorGeometries(
  frame: CutFrame,
  effectiveSizeMm: number,
  effectiveHeightMm: number,
  tol: number,
  pegDir: 1 | -1
) {
  const d = computeSnapDims(effectiveSizeMm, effectiveHeightMm)
  return {
    addToPegSide: extrudeToFrame(buildSnapPegShape(d, -d.embedMm), d.depth, frame, pegDir),
    cutFromSocketSide: extrudeToFrame(
      buildSnapSocketShape(d, tol, -d.embedMm),
      d.depth + tol * 2,
      frame,
      pegDir
    ),
    previewGeometry: extrudeToFrame(buildSnapPegShape(d, 0), d.depth, frame, pegDir),
  }
}

export function buildSnapConnectorPreviewGeometries(
  frame: CutFrame,
  effectiveSizeMm: number,
  effectiveHeightMm: number,
  tol: number,
  pegDir: 1 | -1,
  showTol: boolean
) {
  const d = computeSnapDims(effectiveSizeMm, effectiveHeightMm)
  return {
    previewGeometries: [extrudeToFrame(buildSnapPegShape(d, 0), d.depth, frame, pegDir)],
    toleranceGeometries:
      showTol && tol > 0.01
        ? [extrudeToFrame(buildSnapSocketShape(d, tol, 0), d.depth + tol * 2, frame, pegDir)]
        : [],
  }
}
