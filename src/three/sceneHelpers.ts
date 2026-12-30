import * as THREE from "three"
import { applyMaterialType } from "./materialCache"
import { setMaterialOverhangEligible } from "./woodShader"
import { ensureBoundingBox } from "./meshBvh"
import { AXIS_COLORS } from "./transformBoxRig"
import { PlateAxisVisibility, SceneObject } from "../types/editor"
import { isGroupColorTransparent } from "../constants/editorConfig"
import { MATERIAL_TYPES, indexToMaterialType } from "./materialTypes"
import {
  assemblySolidDisplayColor,
  resolveEffectiveMaterialType,
} from "../utils/objectGroups"

export function buildCornerBracketsGeometry(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  minZ: number,
  maxZ: number,
  scaleX = 1,
  scaleY = 1,
  scaleZ = 1
): THREE.BufferGeometry {
  const sx = Math.max(Math.abs(scaleX), 1e-4)
  const sy = Math.max(Math.abs(scaleY), 1e-4)
  const sz = Math.max(Math.abs(scaleZ), 1e-4)
  const lx = Math.min(Math.max(2, (maxX - minX) * sx) * 0.24, 14) / sx
  const ly = Math.min(Math.max(2, (maxY - minY) * sy) * 0.24, 14) / sy
  const lz = Math.min(Math.max(2, (maxZ - minZ) * sz) * 0.24, 14) / sz
  const xPad = 0.8 / sx
  const yPad = 0.8 / sy
  const zPad = 0.8 / sz
  const x0 = minX - xPad
  const x1 = maxX + xPad
  const y0 = minY - yPad
  const y1 = maxY + yPad
  const z0 = minZ - zPad
  const z1 = maxZ + zPad

  const pts: number[] = []
  for (const [cx, cy, cz, dx, dy, dz] of [
    [x0, y0, z0, 1, 1, 1],
    [x1, y0, z0, -1, 1, 1],
    [x0, y1, z0, 1, -1, 1],
    [x1, y1, z0, -1, -1, 1],
    [x0, y0, z1, 1, 1, -1],
    [x1, y0, z1, -1, 1, -1],
    [x0, y1, z1, 1, -1, -1],
    [x1, y1, z1, -1, -1, -1],
  ]) {
    pts.push(
      cx,
      cy,
      cz,
      cx + dx * lx,
      cy,
      cz,
      cx,
      cy,
      cz,
      cx,
      cy + dy * ly,
      cz,
      cx,
      cy,
      cz,
      cx,
      cy,
      cz + dz * lz
    )
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3))
  return g
}

export function buildBottomContactGeometry(
  rawGeom: THREE.BufferGeometry,
  matrixWorld?: THREE.Matrix4,
  minWorldZOverride?: number
): THREE.BufferGeometry {
  const pos = rawGeom.getAttribute("position")
  if (!pos) return new THREE.BufferGeometry()

  let gx = 0
  let gy = 0
  let gz = 1
  let tz = 0
  let ox = 0
  let oy = 0
  let oz = -0.06
  let hasMatrix = false

  if (matrixWorld) {
    const e = matrixWorld.elements
    const isAffine =
      e[3] === 0 && e[7] === 0 && e[11] === 0 && e[15] === 1
    if (isAffine) {
      gx = e[2]
      gy = e[6]
      gz = e[10]
      tz = e[14]
      hasMatrix = true
      const det = matrixWorld.determinant()
      if (Math.abs(det) > 1e-12) {
        const inv = new THREE.Matrix4().copy(matrixWorld).invert().elements
        ox = inv[8] * -0.06
        oy = inv[9] * -0.06
        oz = inv[10] * -0.06
      } else {
        const gLenSq = gx * gx + gy * gy + gz * gz
        if (gLenSq > 1e-12) {
          const s = -0.06 / gLenSq
          ox = gx * s
          oy = gy * s
          oz = gz * s
        }
      }
    }
  }

  let minZ = 0
  if (typeof minWorldZOverride === "number" && Number.isFinite(minWorldZOverride)) {
    minZ = minWorldZOverride
  } else if (!hasMatrix) {
    const bb = ensureBoundingBox(rawGeom)
    minZ = bb?.min.z ?? 0
  } else if (Math.abs(gx) <= 1e-12 && Math.abs(gy) <= 1e-12) {
    const bb = ensureBoundingBox(rawGeom)
    minZ = bb ? (gz >= 0 ? gz * bb.min.z : gz * bb.max.z) + tz : tz
  } else {
    minZ = Infinity
    for (let i = 0; i < pos.count; i++) {
      const wz = gx * pos.getX(i) + gy * pos.getY(i) + gz * pos.getZ(i) + tz
      if (wz < minZ) minZ = wz
    }
    if (!Number.isFinite(minZ)) minZ = 0
  }

  const index = rawGeom.index
  const triCount = index
    ? Math.floor(index.count / 3)
    : Math.floor(pos.count / 3)

  const getWorldZ = (idx: number) =>
    hasMatrix
      ? gx * pos.getX(idx) + gy * pos.getY(idx) + gz * pos.getZ(idx) + tz
      : pos.getZ(idx)

  let hitCount = 0
  for (let t = 0; t < triCount; t++) {
    const t3 = t * 3
    const ia = index ? index.getX(t3) : t3
    const ib = index ? index.getX(t3 + 1) : t3 + 1
    const ic = index ? index.getX(t3 + 2) : t3 + 2
    if (
      Math.abs(getWorldZ(ia) - minZ) <= 0.18 &&
      Math.abs(getWorldZ(ib) - minZ) <= 0.18 &&
      Math.abs(getWorldZ(ic) - minZ) <= 0.18
    ) {
      hitCount++
    }
  }

  const coords = new Float32Array(hitCount * 9)
  let off = 0
  for (let t = 0; t < triCount && off < coords.length; t++) {
    const t3 = t * 3
    const ia = index ? index.getX(t3) : t3
    const ib = index ? index.getX(t3 + 1) : t3 + 1
    const ic = index ? index.getX(t3 + 2) : t3 + 2
    if (
      Math.abs(getWorldZ(ia) - minZ) <= 0.18 &&
      Math.abs(getWorldZ(ib) - minZ) <= 0.18 &&
      Math.abs(getWorldZ(ic) - minZ) <= 0.18
    ) {
      coords[off++] = pos.getX(ia) + ox
      coords[off++] = pos.getY(ia) + oy
      coords[off++] = pos.getZ(ia) + oz
      coords[off++] = pos.getX(ib) + ox
      coords[off++] = pos.getY(ib) + oy
      coords[off++] = pos.getZ(ib) + oz
      coords[off++] = pos.getX(ic) + ox
      coords[off++] = pos.getY(ic) + oy
      coords[off++] = pos.getZ(ic) + oz
    }
  }

  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.BufferAttribute(coords, 3))
  return g
}

function configurePlateCanvasTexture(
  canvas: HTMLCanvasElement
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas)
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.wrapS = THREE.ClampToEdgeWrapping
  texture.wrapT = THREE.ClampToEdgeWrapping
  texture.anisotropy = 1
  texture.needsUpdate = true
  return texture
}

function createPlateGearTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas")
  c.width = 128
  c.height = 128
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "rgba(9, 16, 29, 0.56)"
  ctx.strokeStyle = "rgba(148, 163, 184, 0.35)"
  ctx.lineWidth = 3
  ctx.beginPath()
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(14, 14, 100, 100, 16)
  } else {
    ctx.rect(14, 14, 100, 100)
  }
  ctx.fill()
  ctx.stroke()

  ctx.translate(64, 64)
  ctx.strokeStyle = "rgba(148, 163, 184, 0.72)"
  ctx.lineWidth = 5
  ctx.beginPath()
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3
    if (i === 0) ctx.moveTo(Math.cos(a) * 28, Math.sin(a) * 28)
    else ctx.lineTo(Math.cos(a) * 28, Math.sin(a) * 28)
  }
  ctx.closePath()
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(0, 0, 10, 0, Math.PI * 2)
  ctx.stroke()

  return configurePlateCanvasTexture(c)
}

function createPlateArrangeTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas")
  c.width = 128
  c.height = 128
  const ctx = c.getContext("2d")!
  ctx.fillStyle = "rgba(9, 16, 29, 0.56)"
  ctx.strokeStyle = "rgba(148, 163, 184, 0.35)"
  ctx.lineWidth = 3
  ctx.beginPath()
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(14, 14, 100, 100, 16)
  } else {
    ctx.rect(14, 14, 100, 100)
  }
  ctx.fill()
  ctx.stroke()

  ctx.strokeStyle = "rgba(148, 163, 184, 0.72)"
  ctx.lineWidth = 4.5
  const drawBlock = (x: number, y: number, w: number, h: number) => {
    ctx.beginPath()
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(x, y, w, h, 5)
    } else {
      ctx.rect(x, y, w, h)
    }
    ctx.stroke()
  }
  drawBlock(34, 34, 25, 34)
  drawBlock(69, 34, 25, 22)
  drawBlock(34, 77, 25, 17)
  drawBlock(69, 65, 25, 29)

  return configurePlateCanvasTexture(c)
}

function buildPlateGeometries(
  gridSizeCm: number,
  majorStepCm: number,
  gridDepthCm: number = gridSizeCm
) {
  const totalXMm = gridSizeCm * 10
  const totalYMm = gridDepthCm * 10
  const halfX = totalXMm / 2
  const halfY = totalYMm / 2
  const cornerR = Math.min(4.5, Math.min(totalXMm, totalYMm) * 0.022)
  const minorPts: number[] = []
  const majorPts: number[] = []

  const getChordHalf = (p: number, pHalf: number, otherHalf: number) => {
    const d = pHalf - Math.abs(p)
    return d >= cornerR
      ? otherHalf
      : otherHalf - cornerR + Math.sqrt(Math.max(0, cornerR * cornerR - (cornerR - d) ** 2))
  }

  const isHugePlate = Math.max(gridSizeCm, gridDepthCm) > 120
  const minorStepCm = isHugePlate ? 10 : 1
  const minorStepMm = minorStepCm * 10
  const effectiveMajorCm = isHugePlate
    ? Math.max(majorStepCm, 100)
    : majorStepCm

  const maxStepX = Math.floor(halfX / minorStepMm)
  for (let i = -maxStepX; i <= maxStepX; i++) {
    const p = i * minorStepMm
    if (Math.abs(p) >= halfX - 0.5) continue
    const lim = getChordHalf(p, halfX, halfY)
    const coordCm = Math.abs(i * minorStepCm)
    const dst =
      effectiveMajorCm > 0 && coordCm % effectiveMajorCm === 0
        ? majorPts
        : minorPts
    dst.push(p, -lim, 0, p, lim, 0)
  }

  const maxStepY = Math.floor(halfY / minorStepMm)
  for (let i = -maxStepY; i <= maxStepY; i++) {
    const p = i * minorStepMm
    if (Math.abs(p) >= halfY - 0.5) continue
    const lim = getChordHalf(p, halfY, halfX)
    const coordCm = Math.abs(i * minorStepCm)
    const dst =
      effectiveMajorCm > 0 && coordCm % effectiveMajorCm === 0
        ? majorPts
        : minorPts
    dst.push(-lim, p, 0, lim, p, 0)
  }

  const outline = new THREE.Shape()
  const ihx = halfX - cornerR
  const ihy = halfY - cornerR
  outline.moveTo(-ihx, -halfY)
  outline.lineTo(ihx, -halfY)
  outline.quadraticCurveTo(halfX, -halfY, halfX, -ihy)
  outline.lineTo(halfX, ihy)
  outline.quadraticCurveTo(halfX, halfY, ihx, halfY)
  outline.lineTo(-ihx, halfY)
  outline.quadraticCurveTo(-halfX, halfY, -halfX, ihy)
  outline.lineTo(-halfX, -ihy)
  outline.quadraticCurveTo(-halfX, -halfY, -ihx, -halfY)

  const borderPts: number[] = []
  const pts2D = outline.getPoints(8)
  for (let i = 0; i < pts2D.length - 1; i++) {
    borderPts.push(pts2D[i].x, pts2D[i].y, 0, pts2D[i + 1].x, pts2D[i + 1].y, 0)
  }

  const minorG = new THREE.BufferGeometry()
  minorG.setAttribute("position", new THREE.Float32BufferAttribute(minorPts, 3))
  const majorG = new THREE.BufferGeometry()
  majorG.setAttribute("position", new THREE.Float32BufferAttribute(majorPts, 3))
  const borderG = new THREE.BufferGeometry()
  borderG.setAttribute("position", new THREE.Float32BufferAttribute(borderPts, 3))

  return {
    minorG,
    majorG,
    borderG,
    planeG: new THREE.ShapeGeometry(outline, 8),
    half: Math.max(halfX, halfY),
    halfX,
    halfY,
  }
}

function createPlateNameTexture(name: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas")
  canvas.width = 512
  canvas.height = 112
  const context = canvas.getContext("2d")!
  context.fillStyle = "rgba(148, 163, 184, 0.72)"
  context.font = "600 60px Inter, system-ui, sans-serif"
  context.textAlign = "left"
  context.textBaseline = "middle"
  context.fillText(name, 24, canvas.height / 2, canvas.width - 48)

  return configurePlateCanvasTexture(canvas)
}

function createPrinterLabelTexture(label: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas")
  canvas.width = 1024
  canvas.height = 96
  const context = canvas.getContext("2d")!
  context.clearRect(0, 0, canvas.width, canvas.height)
  if (label.trim()) {
    context.fillStyle = "rgba(148, 163, 184, 0.30)"
    context.font = "500 44px Inter, system-ui, sans-serif"
    context.textAlign = "right"
    context.textBaseline = "middle"
    context.fillText(label.trim(), canvas.width - 16, canvas.height / 2, canvas.width - 32)
  }

  return configurePlateCanvasTexture(canvas)
}

export function createBuildPlate(
  gridSizeCm: number,
  majorStepCm: number,
  name = "Plate",
  axisVisibility: PlateAxisVisibility = { x: true, y: true, z: true },
  gridDepthCm: number = gridSizeCm,
  printerLabel = ""
) {
  const group = new THREE.Group()
  const { minorG, majorG, borderG, planeG, half, halfX, halfY } = buildPlateGeometries(
    gridSizeCm,
    majorStepCm,
    gridDepthCm
  )
  let currentHalf = half
  let currentHalfX = halfX
  let currentHalfY = halfY
  let currentName = name
  let currentPrinterLabel = printerLabel

  const minorLines = new THREE.LineSegments(
    minorG,
    new THREE.LineBasicMaterial({
      color: 0x475569,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    })
  )
  const majorLines = new THREE.LineSegments(
    majorG,
    new THREE.LineBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    })
  )
  const borderLines = new THREE.LineSegments(
    borderG,
    new THREE.LineBasicMaterial({
      color: 0x94a3b8,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    })
  )
  const xAxisGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(-halfX, 0, 0),
    new THREE.Vector3(halfX, 0, 0),
  ])
  const yAxisGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, -halfY, 0),
    new THREE.Vector3(0, halfY, 0),
  ])
  const xAxisLine = new THREE.Line(
    xAxisGeometry,
    new THREE.LineBasicMaterial({
      color: 0x9f6565,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    })
  )
  const yAxisLine = new THREE.Line(
    yAxisGeometry,
    new THREE.LineBasicMaterial({
      color: 0x5b9873,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    })
  )
  const zAxisGeometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(0, 0, currentHalf * 2),
  ])
  const zAxisLine = new THREE.Line(
    zAxisGeometry,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        axisColor: { value: new THREE.Color(AXIS_COLORS.z) },
        startZ: { value: 0 },
        endZ: { value: currentHalf * 2 },
      },
      vertexShader: `
        varying float vFade;
        uniform float startZ;
        uniform float endZ;
        void main() {
          float distanceFromStart = max(position.z - startZ, 0.0);
          float axisLength = max(endZ - startZ, 0.0001);
          vFade = 0.325 * (1.0 - clamp(distanceFromStart / axisLength, 0.0, 1.0));
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying float vFade;
        uniform vec3 axisColor;
        void main() {
          gl_FragColor = vec4(axisColor, vFade);
        }
      `,
    })
  )
  xAxisLine.renderOrder = 3
  yAxisLine.renderOrder = 3
  zAxisLine.renderOrder = 3
  xAxisLine.visible = axisVisibility.x
  yAxisLine.visible = axisVisibility.y
  zAxisLine.visible = axisVisibility.z
  const plateMesh = new THREE.Mesh(
    planeG,
    new THREE.MeshBasicMaterial({
      color: 0x151e2c,
      transparent: true,
      opacity: 0.5,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    })
  )

  // Plate is transparent without depth writes, so it is sorted by distance and
  // from low camera angles got drawn over translucent models. Draw it first.
  plateMesh.renderOrder = -10
  minorLines.renderOrder = -9
  majorLines.renderOrder = -9
  borderLines.renderOrder = -9

  const axisGroup = new THREE.Group()
  const SHOW_CORNER_AXIS = false
  axisGroup.visible = SHOW_CORNER_AXIS
  const axisLines = [
    { direction: new THREE.Vector3(1, 0, 0), color: AXIS_COLORS.x },
    { direction: new THREE.Vector3(0, 1, 0), color: AXIS_COLORS.y },
    { direction: new THREE.Vector3(0, 0, 1), color: AXIS_COLORS.z },
  ].map(({ direction, color }) => {
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    })
    const line = new THREE.Line(new THREE.BufferGeometry(), material)
    line.renderOrder = 2
    axisGroup.add(line)
    return { line, direction }
  })
  const updateAxes = () => {
    const offset = Math.min(3, currentHalf * 0.025)
    axisGroup.position.set(-currentHalfX - offset, -currentHalfY - offset, 0.18)
    const length = Math.min(9, currentHalf * 0.075)
    for (const { line, direction } of axisLines) {
      line.geometry.dispose()
      line.geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        direction.clone().multiplyScalar(length),
      ])
    }
  }
  updateAxes()

  const tabSize = 14
  const gearMaterial = new THREE.MeshBasicMaterial({
    map: createPlateGearTexture(),
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  const gearTab = new THREE.Mesh(
    new THREE.PlaneGeometry(tabSize, tabSize),
    gearMaterial
  )
  gearTab.renderOrder = -8
  const arrangeMaterial = new THREE.MeshBasicMaterial({
    map: createPlateArrangeTexture(),
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  })
  const arrangeTab = new THREE.Mesh(
    new THREE.PlaneGeometry(tabSize, tabSize),
    arrangeMaterial
  )
  arrangeTab.renderOrder = -8
  const positionGearTab = () => {
    const scale = THREE.MathUtils.clamp(currentHalf / 100, 0.75, 60)
    const effectiveTab = tabSize * scale
    const gap = effectiveTab * 0.16
    gearTab.scale.set(scale, scale, 1)
    gearTab.position.set(
      currentHalfX + effectiveTab * 0.65,
      currentHalfY - effectiveTab * 0.5,
      0.05
    )
    arrangeTab.scale.set(scale, scale, 1)
    arrangeTab.position.set(
      currentHalfX + effectiveTab * 0.65,
      currentHalfY - effectiveTab * 0.5 - effectiveTab - gap,
      0.05
    )
  }
  positionGearTab()
  const nameMaterial = new THREE.MeshBasicMaterial({
    map: createPlateNameTexture(name),
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  const nameLabel = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    nameMaterial
  )
  nameLabel.renderOrder = -8
  const positionName = () => {
    const width = Math.max(40, currentHalfX * 0.6)
    const height = width * (112 / 512)
    nameLabel.scale.set(width, height, 1)
    nameLabel.position.set(
      -currentHalfX + width / 2 + currentHalfX * 0.05,
      currentHalfY + height * 0.76,
      0.12
    )
  }
  const updateName = (nextName: string) => {
    currentName = nextName
    const texture = createPlateNameTexture(nextName)
    nameMaterial.map?.dispose()
    nameMaterial.map = texture
    nameMaterial.needsUpdate = true
    positionName()
  }
  positionName()

  const printerLabelMaterial = new THREE.MeshBasicMaterial({
    map: createPrinterLabelTexture(printerLabel),
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  const printerLabelMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    printerLabelMaterial
  )
  printerLabelMesh.renderOrder = -8
  printerLabelMesh.rotation.z = Math.PI / 2
  const positionPrinterLabel = () => {
    const length = Math.min(currentHalfY * 1.55, 190)
    const height = length * (96 / 1024)
    printerLabelMesh.scale.set(length, height, 1)
    const inset = Math.max(6.5, height * 0.62)
    const topMargin = 8
    printerLabelMesh.position.set(
      -currentHalfX + inset,
      currentHalfY - length / 2 - topMargin,
      0.06
    )
    printerLabelMesh.visible = currentPrinterLabel.trim().length > 0
  }
  const updatePrinterLabel = (nextLabel: string) => {
    currentPrinterLabel = nextLabel
    const texture = createPrinterLabelTexture(nextLabel)
    printerLabelMaterial.map?.dispose()
    printerLabelMaterial.map = texture
    printerLabelMaterial.needsUpdate = true
    positionPrinterLabel()
  }
  positionPrinterLabel()

  group.add(
    minorLines,
    majorLines,
    borderLines,
    plateMesh,
    xAxisLine,
    yAxisLine,
    zAxisLine,
    axisGroup,
    gearTab,
    arrangeTab,
    nameLabel,
    printerLabelMesh
  )

  return {
    group,
    gearTab,
    arrangeTab,
    nameLabel,
    updateDimensions: (
      newGridCm: number,
      newStepCm: number,
      newDepthCm: number = newGridCm
    ) => {
      const next = buildPlateGeometries(newGridCm, newStepCm, newDepthCm)
      minorLines.geometry.dispose()
      minorLines.geometry = next.minorG
      majorLines.geometry.dispose()
      majorLines.geometry = next.majorG
      borderLines.geometry.dispose()
      borderLines.geometry = next.borderG
      plateMesh.geometry.dispose()
      plateMesh.geometry = next.planeG
      xAxisLine.geometry.dispose()
      xAxisLine.geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-next.halfX, 0, 0),
        new THREE.Vector3(next.halfX, 0, 0),
      ])
      yAxisLine.geometry.dispose()
      yAxisLine.geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, -next.halfY, 0),
        new THREE.Vector3(0, next.halfY, 0),
      ])
      const zLen = Math.max(newGridCm, newDepthCm) * 10
      zAxisLine.geometry.dispose()
      zAxisLine.geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 0, zLen),
      ])
      const zMaterial = zAxisLine.material as THREE.ShaderMaterial
      zMaterial.uniforms.endZ.value = zLen
      currentHalf = next.half
      currentHalfX = next.halfX
      currentHalfY = next.halfY
      updateAxes()
      positionGearTab()
      positionName()
      positionPrinterLabel()
    },
    setAxisVisibility: (visibility: PlateAxisVisibility) => {
      xAxisLine.visible = visibility.x
      yAxisLine.visible = visibility.y
      zAxisLine.visible = visibility.z
    },
    updateName,
    updatePrinterLabel,
    refreshTextures: () => {
      const nextGearTex = createPlateGearTexture()
      gearMaterial.map?.dispose()
      gearMaterial.map = nextGearTex
      gearMaterial.needsUpdate = true

      const nextArrangeTex = createPlateArrangeTexture()
      arrangeMaterial.map?.dispose()
      arrangeMaterial.map = nextArrangeTex
      arrangeMaterial.needsUpdate = true

      const nextNameTex = createPlateNameTexture(currentName)
      nameMaterial.map?.dispose()
      nameMaterial.map = nextNameTex
      nameMaterial.needsUpdate = true

      const nextPrinterTex = createPrinterLabelTexture(currentPrinterLabel)
      printerLabelMaterial.map?.dispose()
      printerLabelMaterial.map = nextPrinterTex
      printerLabelMaterial.needsUpdate = true
    },
  }
}

export function createBananaMesh(lengthCm: number): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-88, -16, 4),
    new THREE.Vector3(-82, -6, 6),
    new THREE.Vector3(-72, 10, 11),
    new THREE.Vector3(-36, 28, 17),
    new THREE.Vector3(6, 30, 18),
    new THREE.Vector3(48, 18, 15),
    new THREE.Vector3(82, -2, 9),
    new THREE.Vector3(92, -10, 6),
  ])

  const tubularSegments = 22
  const radialSegments = 6
  const raw = new THREE.TubeGeometry(curve, tubularSegments, 17.5, radialSegments, false)
  const pos = raw.attributes.position
  const v = new THREE.Vector3()

  for (let i = 0; i < pos.count; i++) {
    const ringIdx = Math.floor(i / (radialSegments + 1))
    const segIdx = i % (radialSegments + 1)
    const t = THREE.MathUtils.clamp(ringIdx / tubularSegments, 0, 1)
    const center = curve.getPointAt(t)
    v.fromBufferAttribute(pos, i).sub(center)

    let rFactor = 1
    if (t < 0.08) rFactor = 0.24 + (t / 0.08) * 0.06
    else if (t < 0.18) rFactor = 0.3 + ((t - 0.08) / 0.1) * 0.68
    else if (t > 0.9) rFactor = 0.35 + ((1 - t) / 0.1) * 0.6
    else rFactor = 0.96 + 0.08 * Math.sin(((t - 0.18) / 0.72) * Math.PI)

    const ridge = 1 + 0.055 * Math.cos((segIdx / radialSegments) * Math.PI * 2 * 5)
    v.multiplyScalar(rFactor * ridge)
    v.z *= 0.88
    pos.setXYZ(i, center.x + v.x, center.y + v.y, center.z + v.z)
  }

  const geom = raw.toNonIndexed()
  geom.deleteAttribute("uv")
  geom.deleteAttribute("normal")

  // Close both ends of the open TubeGeometry with outward-facing cap triangles
  const ringStride = radialSegments + 1
  const readRing = (ringIdx: number) => {
    const pts: THREE.Vector3[] = []
    const center = new THREE.Vector3()
    for (let j = 0; j < radialSegments; j++) {
      const idx = ringIdx * ringStride + j
      const p = new THREE.Vector3(pos.getX(idx), pos.getY(idx), pos.getZ(idx))
      pts.push(p)
      center.add(p)
    }
    center.divideScalar(radialSegments)
    return { pts, center }
  }

  const startRing = readRing(0)
  const secondRing = readRing(1)
  const endRing = readRing(tubularSegments)
  const prevRing = readRing(tubularSegments - 1)

  const capPositions: number[] = []
  const pushCap = (
    ring: { pts: THREE.Vector3[]; center: THREE.Vector3 },
    outwardDir: THREE.Vector3
  ) => {
    const e1 = new THREE.Vector3()
    const e2 = new THREE.Vector3()
    const n = new THREE.Vector3()
    for (let j = 0; j < radialSegments; j++) {
      const pA = ring.pts[j]
      const pB = ring.pts[(j + 1) % radialSegments]
      e1.subVectors(pA, ring.center)
      e2.subVectors(pB, ring.center)
      n.crossVectors(e1, e2)
      const flip = n.dot(outwardDir) < 0
      const a = flip ? pB : pA
      const b = flip ? pA : pB
      capPositions.push(
        ring.center.x, ring.center.y, ring.center.z,
        a.x, a.y, a.z,
        b.x, b.y, b.z
      )
    }
  }

  pushCap(startRing, startRing.center.clone().sub(secondRing.center))
  pushCap(endRing, endRing.center.clone().sub(prevRing.center))

  const basePos = geom.attributes.position.array as Float32Array
  const mergedPos = new Float32Array(basePos.length + capPositions.length)
  mergedPos.set(basePos, 0)
  mergedPos.set(capPositions, basePos.length)
  geom.setAttribute("position", new THREE.BufferAttribute(mergedPos, 3))

  geom.computeBoundingBox()
  const bb = geom.boundingBox!
  const currentSpan = Math.max(1e-3, Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y))
  const targetMm = lengthCm * 10
  const s = targetMm / currentSpan
  geom.scale(s, s, s)
  geom.computeBoundingBox()
  const b2 = geom.boundingBox!
  geom.translate(-(b2.min.x + b2.max.x) / 2, -(b2.min.y + b2.max.y) / 2, -b2.min.z)

  const baseVertexCount = basePos.length / 3
  const p2 = geom.attributes.position
  const colors = new Float32Array(p2.count * 3)
  const minX = b2.min.x
  const spanX = Math.max(1e-3, b2.max.x - b2.min.x)
  const capColor = new THREE.Color("#2b1c10")

  for (let i = 0; i < p2.count; i++) {
    if (i >= baseVertexCount) {
      colors[i * 3] = capColor.r
      colors[i * 3 + 1] = capColor.g
      colors[i * 3 + 2] = capColor.b
      continue
    }
    const tx = THREE.MathUtils.clamp((p2.getX(i) - minX) / spanX, 0, 1)
    const isStemOrTip = tx < 0.055 || tx > 0.955
    colors[i * 3] = isStemOrTip ? 0.56 : 0.93
    colors[i * 3 + 1] = isStemOrTip ? 0.49 : 0.82
    colors[i * 3 + 2] = isStemOrTip ? 0.16 : 0.09
  }

  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3))
  geom.computeVertexNormals()

  return new THREE.Mesh(
    geom,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.48,
      metalness: 0.04,
      flatShading: true,
    })
  )
}

export function resolveSceneObjectOpacity(
  objects: SceneObject[],
  obj: SceneObject
): number {
  let userOpacity = obj.opacity ?? 1
  let opacityParentId = obj.parentId
  const visitedOpacityParents = new Set<string>()
  while (opacityParentId && !visitedOpacityParents.has(opacityParentId)) {
    visitedOpacityParents.add(opacityParentId)
    const opacityParent = objects.find(
      (candidate) => candidate.id === opacityParentId
    )
    if (!opacityParent) break
    if (opacityParent.isAssembly) {
      userOpacity *= opacityParent.opacity ?? 1
    }
    opacityParentId = opacityParent.parentId
  }
  return THREE.MathUtils.clamp(userOpacity, 0.1, 1)
}

/** Ids rendered as x-ray (semi-transparent, double-sided), e.g. in Hollow tool. */
export const xrayObjectIds = new Set<string>()
export const XRAY_OPACITY = 0.82

export function applySceneObjectMeshAppearance(
  mat: THREE.MeshStandardMaterial,
  geometry: THREE.BufferGeometry,
  obj: SceneObject,
  objects: SceneObject[],
  selectedIds: string[]
) {
  const bakedVertexColors = Boolean(geometry.attributes?.color)
  const isSel = !obj.isGhostContext && selectedIds.includes(obj.id)
  const userOpacity = resolveSceneObjectOpacity(objects, obj)

  if (obj.isGhostContext) {
    mat.color.set("#64748B")
    mat.vertexColors = false
    mat.transparent = true
    mat.opacity = 0.22
    mat.depthWrite = false
    applyMaterialType(mat, "plastic")
  } else if (obj.isHole) {
    mat.vertexColors = false
    mat.color.set("#F87171")
    mat.transparent = true
    mat.opacity = 0.44
    mat.depthWrite = false
    applyMaterialType(mat, "plastic")
  } else if (obj.isAssembly) {
    const useVertexColors =
      isGroupColorTransparent(obj.color) && bakedVertexColors
    if (mat.vertexColors !== useVertexColors) {
      mat.vertexColors = useVertexColors
      mat.needsUpdate = true
    }
    mat.color.set(
      useVertexColors ? "#FFFFFF" : assemblySolidDisplayColor(objects, obj)
    )
    mat.transparent = userOpacity < 0.99
    mat.opacity = userOpacity
    mat.depthWrite = userOpacity >= 0.99
    applyMaterialType(mat, resolveEffectiveMaterialType(objects, obj))
  } else {
    if (mat.vertexColors !== bakedVertexColors) {
      mat.vertexColors = bakedVertexColors
      mat.needsUpdate = true
    }
    mat.color.set(bakedVertexColors ? "#FFFFFF" : obj.color)
    mat.transparent = userOpacity < 0.99
    mat.opacity = userOpacity
    mat.depthWrite = userOpacity >= 0.99
    applyMaterialType(mat, resolveEffectiveMaterialType(objects, obj))
  }

  const xray =
    xrayObjectIds.has(obj.id) &&
    !obj.isGhostContext &&
    !obj.isAssembly &&
    !obj.isHole
  if (xray) {
    if (!mat.transparent || mat.depthWrite) mat.needsUpdate = true
    mat.transparent = true
    mat.opacity = Math.min(mat.opacity, XRAY_OPACITY)
    mat.depthWrite = false
  }

  const resolveInstanceGroupId = (item: SceneObject): string | undefined => {
    let cur: SceneObject | undefined = item
    while (cur) {
      if (cur.instanceGroupId) return cur.instanceGroupId
      cur = cur.parentId
        ? objects.find((p) => p.id === cur!.parentId)
        : undefined
    }
    return undefined
  }
  const isSelfOrAncestorSelected = (item: SceneObject): boolean => {
    let cur: SceneObject | undefined = item
    while (cur) {
      if (selectedIds.includes(cur.id)) return true
      cur = cur.parentId
        ? objects.find((p) => p.id === cur!.parentId)
        : undefined
    }
    return false
  }
  const objGroupId = resolveInstanceGroupId(obj)
  const isLinkedSibling =
    !isSelfOrAncestorSelected(obj) &&
    !obj.isGhostContext &&
    Boolean(objGroupId) &&
    objects.some(
      (o) =>
        selectedIds.includes(o.id) && resolveInstanceGroupId(o) === objGroupId
    )

  mat.emissive.set(
    obj.isHole
      ? isSel
        ? "#EF4444"
        : "#7F1D1D"
      : isLinkedSibling
        ? "#38BDF8"
        : "#000000"
  )
  mat.emissiveIntensity = obj.isHole
    ? isSel
      ? 0.16
      : 0.12
    : isLinkedSibling
      ? 0.65
      : 0
  if (xray) {
    // Lift the pale skin slightly so it stays readable without washing out shading.
    mat.emissive.set("#CBD5E1")
    mat.emissiveIntensity = 0.1
  }
  setMaterialOverhangEligible(mat, !obj.isHole && !obj.isGhostContext)
}

function createAssemblyPreviewMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color("#FFFFFF"),
    vertexColors: false,
    roughness: 0.52,
    metalness: 0.04,
    side: THREE.DoubleSide,
    flatShading: true,
  })
}

/**
 * Configure an assembly CSG preview mesh's material(s).
 * When the assembly has no explicit materialType override and its geometry
 * contains per-material groups, uses 3 materials ([plastic, wood, metal])
 * so every child renders with its own material + vertex color.
 */
export function applyAssemblyCsgMeshAppearance(
  mesh: THREE.Mesh,
  assembly: SceneObject,
  objects: SceneObject[],
  selectedIds: string[]
) {
  const effectiveMatOverride = resolveEffectiveMaterialType(objects, assembly)
  const needsMultiMaterial =
    !effectiveMatOverride && mesh.geometry.groups.length > 0

  if (needsMultiMaterial) {
    let mats: THREE.MeshStandardMaterial[]
    if (Array.isArray(mesh.material) && mesh.material.length === MATERIAL_TYPES.length) {
      mats = mesh.material as THREE.MeshStandardMaterial[]
    } else {
      const prevSingle = Array.isArray(mesh.material)
        ? (mesh.material[0] as THREE.MeshStandardMaterial | undefined)
        : (mesh.material as THREE.MeshStandardMaterial | undefined)
      if (Array.isArray(mesh.material)) {
        for (let i = 1; i < mesh.material.length; i++) {
          mesh.material[i]?.dispose()
        }
      }
      mats = [
        prevSingle ?? createAssemblyPreviewMaterial(),
        createAssemblyPreviewMaterial(),
        createAssemblyPreviewMaterial(),
      ]
      mesh.material = mats
    }
    for (let i = 0; i < mats.length; i++) {
      const mat = mats[i]
      applySceneObjectMeshAppearance(
        mat,
        mesh.geometry,
        { ...assembly, materialType: indexToMaterialType(i) },
        objects,
        selectedIds
      )
    }
  } else {
    let mat: THREE.MeshStandardMaterial
    if (Array.isArray(mesh.material)) {
      mat = (mesh.material[0] as THREE.MeshStandardMaterial) ?? createAssemblyPreviewMaterial()
      for (let i = 1; i < mesh.material.length; i++) {
        mesh.material[i]?.dispose()
      }
      mesh.material = mat
    } else if (mesh.material instanceof THREE.MeshStandardMaterial) {
      mat = mesh.material
    } else {
      mat = createAssemblyPreviewMaterial()
      mesh.material = mat
    }
    applySceneObjectMeshAppearance(
      mat,
      mesh.geometry,
      assembly,
      objects,
      selectedIds
    )
  }
}
