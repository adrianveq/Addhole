import * as THREE from "three"
import { WOOD_NOISE_GLSL } from "../three/woodShader"
import { despeckleRgba } from "./drawingDespeckle"
import {
  type BoundaryEdge,
  filterDrawingBoundaryEdges,
} from "./drawingSeamFilter"
import {
  computeSilhouetteConfig,
  createSilhouettePass,
} from "./drawingSilhouettePass"
import { extractPartIntersectionSegments } from "./meshIntersectionEdges"
import type { ExportPartItem } from "./projectFileActions"
import {
  type DrawingBoundsMm,
  type DrawingLayout,
  type DrawingRectMm,
  type RenderedDrawingView,
  pickIsoScale,
} from "./technicalDrawingSheet"

const EDGE_THRESHOLD_DEG = 22
const EDGE_COS_THRESHOLD = Math.cos((EDGE_THRESHOLD_DEG * Math.PI) / 180)
const WELD_MAX_TRIANGLES = 180_000
const WELD_QUANTIZE = 200 // 0.005 mm precision
const PX_PER_MM_300DPI = 300 / 25.4
const MAX_RENDER_PX = 2048
const MIN_RENDER_PX = 64

interface SoftEdge {
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
  n1x: number
  n1y: number
  n1z: number
  n2x: number
  n2y: number
  n2z: number
}

interface ExtractedEdges {
  hardSegments: Float32Array
  softEdges: SoftEdge[]
}

export function computePartsBoundsMm(parts: ExportPartItem[]): DrawingBoundsMm {
  const box = new THREE.Box3()
  const v = new THREE.Vector3()
  let hasAny = false

  for (const part of parts) {
    const pos = part.geometry.getAttribute("position")
    if (!pos || pos.count === 0) continue
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i)
      box.expandByPoint(v)
      hasAny = true
    }
  }

  if (!hasAny || box.isEmpty()) {
    return {
      minX: -5,
      maxX: 5,
      minY: -5,
      maxY: 5,
      minZ: 0,
      maxZ: 10,
      sizeX: 10,
      sizeY: 10,
      sizeZ: 10,
      cx: 0,
      cy: 0,
      cz: 5,
    }
  }

  const size = new THREE.Vector3()
  const center = new THREE.Vector3()
  box.getSize(size)
  box.getCenter(center)

  return {
    minX: box.min.x,
    maxX: box.max.x,
    minY: box.min.y,
    maxY: box.max.y,
    minZ: box.min.z,
    maxZ: box.max.z,
    sizeX: Math.max(0, size.x),
    sizeY: Math.max(0, size.y),
    sizeZ: Math.max(0, size.z),
    cx: center.x,
    cy: center.y,
    cz: center.z,
  }
}

function quantizeVertexKey(x: number, y: number, z: number): string {
  return `${Math.round(x * WELD_QUANTIZE)},${Math.round(y * WELD_QUANTIZE)},${Math.round(z * WELD_QUANTIZE)}`
}

interface WeldedEdgeEntry {
  ax: number
  ay: number
  az: number
  bx: number
  by: number
  bz: number
  n1x: number
  n1y: number
  n1z: number
  n2x: number
  n2y: number
  n2z: number
  allSmooth: boolean
  count: number
}

function extractWeldedEdges(parts: ExportPartItem[]): ExtractedEdges {
  let totalTriangles = 0
  for (const part of parts) {
    const pos = part.geometry.getAttribute("position")
    if (!pos) continue
    totalTriangles += part.geometry.index
      ? Math.floor(part.geometry.index.count / 3)
      : Math.floor(pos.count / 3)
  }

  const hardList: number[] = []
  const softEdges: SoftEdge[] = []

  if (totalTriangles > WELD_MAX_TRIANGLES) {
    for (const part of parts) {
      const edgesGeo = new THREE.EdgesGeometry(part.geometry, EDGE_THRESHOLD_DEG)
      const pos = edgesGeo.getAttribute("position")
      if (pos) {
        for (let i = 0; i < pos.count; i++) {
          hardList.push(pos.getX(i), pos.getY(i), pos.getZ(i))
        }
      }
      edgesGeo.dispose()
    }
    return {
      hardSegments: new Float32Array(hardList),
      softEdges,
    }
  }

  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const nrm = new THREE.Vector3()

  for (const part of parts) {
    const pos = part.geometry.getAttribute("position")
    if (!pos || pos.count < 3) continue
    const idx = part.geometry.index
    const triCount = idx ? Math.floor(idx.count / 3) : Math.floor(pos.count / 3)
    const edgeMap = new Map<string, WeldedEdgeEntry>()

    const recordEdge = (
      p1: THREE.Vector3,
      p2: THREE.Vector3,
      k1: string,
      k2: string,
      nx: number,
      ny: number,
      nz: number
    ) => {
      if (k1 === k2) return
      const key = k1 < k2 ? `${k1}|${k2}` : `${k2}|${k1}`
      const existing = edgeMap.get(key)
      if (!existing) {
        edgeMap.set(key, {
          ax: p1.x,
          ay: p1.y,
          az: p1.z,
          bx: p2.x,
          by: p2.y,
          bz: p2.z,
          n1x: nx,
          n1y: ny,
          n1z: nz,
          n2x: 0,
          n2y: 0,
          n2z: 0,
          allSmooth: true,
          count: 1,
        })
      } else {
        const dot =
          existing.n1x * nx + existing.n1y * ny + existing.n1z * nz
        if (dot < EDGE_COS_THRESHOLD) {
          existing.allSmooth = false
        }
        if (existing.count === 1) {
          existing.n2x = nx
          existing.n2y = ny
          existing.n2z = nz
        }
        existing.count += 1
      }
    }

    for (let t = 0; t < triCount; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3
      const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1
      const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2
      a.fromBufferAttribute(pos, i0)
      b.fromBufferAttribute(pos, i1)
      c.fromBufferAttribute(pos, i2)

      // Skip triangles that collapse under vertex welding or have sub-micron
      // altitude; their noisy normals would turn flat coplanar edges into hard lines.
      const k0 = quantizeVertexKey(a.x, a.y, a.z)
      const k1 = quantizeVertexKey(b.x, b.y, b.z)
      const k2 = quantizeVertexKey(c.x, c.y, c.z)
      if (k0 === k1 || k1 === k2 || k2 === k0) continue

      ab.subVectors(b, a)
      ac.subVectors(c, a)
      nrm.crossVectors(ab, ac)
      const lenSq = nrm.lengthSq()
      if (lenSq < 1e-12) continue
      const maxEdgeSq = Math.max(
        ab.lengthSq(),
        ac.lengthSq(),
        b.distanceToSquared(c)
      )
      if (lenSq < maxEdgeSq * 1e-6) continue
      nrm.divideScalar(Math.sqrt(lenSq))

      recordEdge(a, b, k0, k1, nrm.x, nrm.y, nrm.z)
      recordEdge(b, c, k1, k2, nrm.x, nrm.y, nrm.z)
      recordEdge(c, a, k2, k0, nrm.x, nrm.y, nrm.z)
    }

    const boundaryEdges: BoundaryEdge[] = []
    for (const edge of edgeMap.values()) {
      if (edge.count === 1) {
        boundaryEdges.push({
          ax: edge.ax,
          ay: edge.ay,
          az: edge.az,
          bx: edge.bx,
          by: edge.by,
          bz: edge.bz,
          n1x: edge.n1x,
          n1y: edge.n1y,
          n1z: edge.n1z,
          minX: Math.min(edge.ax, edge.bx),
          maxX: Math.max(edge.ax, edge.bx),
          minY: Math.min(edge.ay, edge.by),
          maxY: Math.max(edge.ay, edge.by),
          minZ: Math.min(edge.az, edge.bz),
          maxZ: Math.max(edge.az, edge.bz),
        })
        continue
      }
      if (!edge.allSmooth) {
        hardList.push(edge.ax, edge.ay, edge.az, edge.bx, edge.by, edge.bz)
      } else {
        softEdges.push({
          ax: edge.ax,
          ay: edge.ay,
          az: edge.az,
          bx: edge.bx,
          by: edge.by,
          bz: edge.bz,
          n1x: edge.n1x,
          n1y: edge.n1y,
          n1z: edge.n1z,
          n2x: edge.n2x,
          n2y: edge.n2y,
          n2z: edge.n2z,
        })
      }
    }

    if (boundaryEdges.length > 0) {
      const { hard, smoothPairs } = filterDrawingBoundaryEdges(
        boundaryEdges,
        EDGE_COS_THRESHOLD
      )
      for (const edge of hard) {
        hardList.push(edge.ax, edge.ay, edge.az, edge.bx, edge.by, edge.bz)
      }
      for (const [a, b] of smoothPairs) {
        const lenASq =
          (a.bx - a.ax) ** 2 + (a.by - a.ay) ** 2 + (a.bz - a.az) ** 2
        const lenBSq =
          (b.bx - b.ax) ** 2 + (b.by - b.ay) ** 2 + (b.bz - b.az) ** 2
        const s = lenASq <= lenBSq ? a : b
        softEdges.push({
          ax: s.ax,
          ay: s.ay,
          az: s.az,
          bx: s.bx,
          by: s.by,
          bz: s.bz,
          n1x: a.n1x,
          n1y: a.n1y,
          n1z: a.n1z,
          n2x: b.n1x,
          n2y: b.n1y,
          n2z: b.n1z,
        })
      }
    }
  }

  const intersectionSegments = extractPartIntersectionSegments(
    parts.map((p) => p.geometry)
  )
  const hardSegments = new Float32Array(
    hardList.length + intersectionSegments.length
  )
  hardSegments.set(hardList, 0)
  if (intersectionSegments.length > 0) {
    hardSegments.set(intersectionSegments, hardList.length)
  }

  return {
    hardSegments,
    softEdges,
  }
}

function buildViewEdgesGeometry(
  extracted: ExtractedEdges,
  viewDir: THREE.Vector3
): THREE.BufferGeometry {
  const silList: number[] = []
  const vx = viewDir.x
  const vy = viewDir.y
  const vz = viewDir.z

  for (let i = 0; i < extracted.softEdges.length; i++) {
    const e = extracted.softEdges[i]
    const d1 = e.n1x * vx + e.n1y * vy + e.n1z * vz
    const d2 = e.n2x * vx + e.n2y * vy + e.n2z * vz
    if (d1 > 1e-5 !== d2 > 1e-5) {
      silList.push(e.ax, e.ay, e.az, e.bx, e.by, e.bz)
    }
  }

  const combined = new Float32Array(extracted.hardSegments.length + silList.length)
  combined.set(extracted.hardSegments, 0)
  if (silList.length > 0) {
    combined.set(silList, extracted.hardSegments.length)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute("position", new THREE.BufferAttribute(combined, 3))
  return geo
}

function computeIsoProjection(
  parts: ExportPartItem[],
  bounds: DrawingBoundsMm,
  viewDir: THREE.Vector3,
  up: THREE.Vector3,
  layout: DrawingLayout
): {
  target: THREE.Vector3
  projW: number
  projH: number
  scale: number
  scaleLabel: string
  paperRect: DrawingRectMm
} {
  const isoBox = layout.iso
  const isoRight = new THREE.Vector3().crossVectors(up, viewDir).normalize()
  const isoUp = new THREE.Vector3().crossVectors(viewDir, isoRight).normalize()
  const center = new THREE.Vector3(bounds.cx, bounds.cy, bounds.cz)
  const rel = new THREE.Vector3()

  let minU = Infinity
  let maxU = -Infinity
  let minV = Infinity
  let maxV = -Infinity

  for (const part of parts) {
    const pos = part.geometry.getAttribute("position")
    if (!pos) continue
    for (let i = 0; i < pos.count; i++) {
      rel.set(
        pos.getX(i) - center.x,
        pos.getY(i) - center.y,
        pos.getZ(i) - center.z
      )
      const u = rel.dot(isoRight)
      const v = rel.dot(isoUp)
      if (u < minU) minU = u
      if (u > maxU) maxU = u
      if (v < minV) minV = v
      if (v > maxV) maxV = v
    }
  }

  if (!Number.isFinite(minU)) {
    minU = -5
    maxU = 5
    minV = -5
    maxV = 5
  }

  const projW = Math.max(maxU - minU, 0.1)
  const projH = Math.max(maxV - minV, 0.1)
  const target = center
    .clone()
    .addScaledVector(isoRight, (minU + maxU) / 2)
    .addScaledVector(isoUp, (minV + maxV) / 2)

  const chosenIso = pickIsoScale(
    projW,
    projH,
    Math.max(10, isoBox.width - 4),
    Math.max(10, isoBox.height - 4),
    layout.scale
  )
  const drawW = projW * chosenIso.scale
  const drawH = projH * chosenIso.scale

  const drawX = isoBox.x + (isoBox.width - drawW) / 2
  const drawY = isoBox.y + (isoBox.height - drawH) / 2

  return {
    target,
    projW,
    projH,
    scale: chosenIso.scale,
    scaleLabel: chosenIso.label,
    paperRect: {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    },
  }
}

function createDrawingMaterialFill(
  kind: "wood" | "metal"
): THREE.ShaderMaterial {
  const isWood = kind === "wood"
  const expr = isWood
    ? "addholeWoodGrain(vWoodPos)"
    : "addholeBrushedMetal(vWoodPos)"
  const shadeExpr = isWood
    ? "smoothstep(0.84, 0.66, factor) * 0.14"
    : "smoothstep(0.76, 0.48, factor) * 0.12"

  return new THREE.ShaderMaterial({
    vertexShader: `
      varying vec3 vWoodPos;
      varying vec3 vWoodNormal;
      void main() {
        vWoodPos = position;
        vWoodNormal = normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      ${WOOD_NOISE_GLSL}
      void main() {
        float factor = ${expr};
        float shade = ${shadeExpr};
        gl_FragColor = vec4(0.059, 0.090, 0.165, shade);
      }
    `,
    transparent: true,
    depthTest: true,
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    side: THREE.FrontSide,
  })
}

export function renderTechnicalDrawingViews(
  parts: ExportPartItem[],
  bounds: DrawingBoundsMm,
  layout: DrawingLayout,
  options: { showHiddenLines: boolean }
): {
  front: RenderedDrawingView
  side: RenderedDrawingView
  top: RenderedDrawingView
  iso: RenderedDrawingView
  isoScaleLabel: string
} {
  const extracted = extractWeldedEdges(parts)

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
  })
  renderer.setPixelRatio(1)
  renderer.setClearColor(0x000000, 0)
  renderer.autoClear = false

  const occluderMat = new THREE.MeshBasicMaterial({
    colorWrite: false,
    depthWrite: true,
    depthTest: true,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
    side: THREE.DoubleSide,
  })

  const occluderScene = new THREE.Scene()
  const texturedScene = new THREE.Scene()
  const woodFillMat = parts.some((p) => p.materialType === "wood")
    ? createDrawingMaterialFill("wood")
    : null
  const metalFillMat = parts.some((p) => p.materialType === "metal")
    ? createDrawingMaterialFill("metal")
    : null

  for (const part of parts) {
    const mesh = new THREE.Mesh(part.geometry, occluderMat)
    occluderScene.add(mesh)
    if (part.materialType === "wood" && woodFillMat) {
      texturedScene.add(new THREE.Mesh(part.geometry, woodFillMat))
    } else if (part.materialType === "metal" && metalFillMat) {
      texturedScene.add(new THREE.Mesh(part.geometry, metalFillMat))
    }
  }
  const hasTexturedParts = texturedScene.children.length > 0
  const silhouettePass = createSilhouettePass()
  const maxModelDimMm = Math.max(bounds.sizeX, bounds.sizeY, bounds.sizeZ, 1)
  const despeckleCanvas = !options.showHiddenLines
    ? document.createElement("canvas")
    : null
  const despeckleCtx = despeckleCanvas?.getContext("2d", {
    willReadFrequently: true,
  })

  try {
    const renderSingleView = (cfg: {
      viewDir: THREE.Vector3
      up: THREE.Vector3
      target: THREE.Vector3
      projW: number
      projH: number
      viewScale: number
      paperRect: DrawingRectMm
    }): RenderedDrawingView => {
      const padPaperMm = 1.5
      const padWorld = padPaperMm / Math.max(cfg.viewScale, 1e-6)
      const halfW = Math.max(cfg.projW, 0.1) / 2 + padWorld
      const halfH = Math.max(cfg.projH, 0.1) / 2 + padWorld
      const imgW = cfg.paperRect.width + 2 * padPaperMm
      const imgH = cfg.paperRect.height + 2 * padPaperMm

      let rawW = imgW * PX_PER_MM_300DPI
      let rawH = imgH * PX_PER_MM_300DPI
      const maxDim = Math.max(rawW, rawH)
      if (maxDim > MAX_RENDER_PX) {
        const factor = MAX_RENDER_PX / maxDim
        rawW *= factor
        rawH *= factor
      }
      const pxW = Math.max(MIN_RENDER_PX, Math.round(rawW))
      const pxH = Math.max(MIN_RENDER_PX, Math.round(rawH))

      renderer.setSize(pxW, pxH, false)

      const dist = Math.max(bounds.sizeX, bounds.sizeY, bounds.sizeZ, 10) * 4
      const cam = new THREE.OrthographicCamera(
        -halfW,
        halfW,
        halfH,
        -halfH,
        0.1,
        dist * 4
      )
      const basePos = cfg.target.clone().addScaledVector(cfg.viewDir, dist)
      cam.up.copy(cfg.up)
      cam.position.copy(basePos)
      cam.lookAt(cfg.target)
      cam.updateMatrixWorld()

      const camRight = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0)
      const camUp = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1)

      const edgeGeo = buildViewEdgesGeometry(extracted, cfg.viewDir)
      const hasEdges = (edgeGeo.getAttribute("position")?.count ?? 0) > 0

      renderer.clear(true, true, false)

      // Pass 1: depth-only occluder mask for hidden-line removal
      renderer.render(occluderScene, cam)

      // Pass 1b: subtle material texture fill (wood grain / brushed metal)
      if (hasTexturedParts) {
        renderer.render(texturedScene, cam)
      }

      if (hasEdges) {
        // Pass 2: optional hidden dashed lines behind faces
        if (options.showHiddenLines) {
          const hiddenMat = new THREE.LineDashedMaterial({
            color: 0x94a3b8,
            dashSize: 1.5 / Math.max(cfg.viewScale, 1e-6),
            gapSize: 1.0 / Math.max(cfg.viewScale, 1e-6),
            depthTest: true,
            depthFunc: THREE.GreaterDepth,
            depthWrite: false,
            transparent: true,
            opacity: 0.75,
          })
          const hiddenLines = new THREE.LineSegments(edgeGeo, hiddenMat)
          hiddenLines.computeLineDistances()
          const hiddenScene = new THREE.Scene()
          hiddenScene.add(hiddenLines)
          renderer.render(hiddenScene, cam)
          hiddenMat.dispose()
        }

        // Pass 3: crisp visible edges (~0.35 mm ISO stroke weight via 5-tap cross stamp)
        const visibleMat = new THREE.LineBasicMaterial({
          color: 0x0f172a,
          depthTest: true,
          depthFunc: THREE.LessEqualDepth,
          depthWrite: false,
        })
        const visibleLines = new THREE.LineSegments(edgeGeo, visibleMat)
        const visibleScene = new THREE.Scene()
        visibleScene.add(visibleLines)

        const eps = 0.11 / Math.max(cfg.viewScale, 1e-6)
        const offsets: Array<[number, number]> = [
          [0, 0],
          [eps, 0],
          [-eps, 0],
          [0, eps],
          [0, -eps],
        ]
        for (const [ox, oy] of offsets) {
          cam.position
            .copy(basePos)
            .addScaledVector(camRight, ox)
            .addScaledVector(camUp, oy)
          cam.updateMatrixWorld()
          renderer.render(visibleScene, cam)
        }
        visibleMat.dispose()
      }

      edgeGeo.dispose()

      // Pass 4: screen-space silhouette & occlusion contours (handles high-poly
      // organic figurines, smooth curved surfaces, and non-manifold seams)
      const silhouetteCfg = computeSilhouetteConfig({
        maxModelDimMm,
        worldPerPx: (halfW * 2) / pxW,
        pxPerMm: pxW / imgW,
      })
      silhouettePass.render(renderer, occluderScene, cam, pxW, pxH, silhouetteCfg)

      let dataUrl: string
      if (despeckleCanvas && despeckleCtx) {
        if (despeckleCanvas.width !== pxW || despeckleCanvas.height !== pxH) {
          despeckleCanvas.width = pxW
          despeckleCanvas.height = pxH
        } else {
          despeckleCtx.clearRect(0, 0, pxW, pxH)
        }
        despeckleCtx.drawImage(renderer.domElement, 0, 0)
        const imageData = despeckleCtx.getImageData(0, 0, pxW, pxH)
        const pxPerMm = pxW / imgW
        const maxSpanPx = Math.round(Math.min(14, Math.max(5, pxPerMm * 1.05)))
        const maxPixels = Math.round(Math.min(72, Math.max(18, maxSpanPx * 4.5)))
        despeckleRgba(imageData.data, pxW, pxH, { maxPixels, maxSpanPx })
        despeckleCtx.putImageData(imageData, 0, 0)
        dataUrl = despeckleCanvas.toDataURL("image/png")
      } else {
        dataUrl = renderer.domElement.toDataURL("image/png")
      }

      return {
        dataUrl,
        imgX: cfg.paperRect.x - padPaperMm,
        imgY: cfg.paperRect.y - padPaperMm,
        imgW,
        imgH,
      }
    }

    const center = new THREE.Vector3(bounds.cx, bounds.cy, bounds.cz)
    const front = renderSingleView({
      viewDir: new THREE.Vector3(0, -1, 0),
      up: new THREE.Vector3(0, 0, 1),
      target: center,
      projW: bounds.sizeX,
      projH: bounds.sizeZ,
      viewScale: layout.scale,
      paperRect: layout.front,
    })

    // ISO Method E: Left view placed to the right of Front
    const side = renderSingleView({
      viewDir: new THREE.Vector3(-1, 0, 0),
      up: new THREE.Vector3(0, 0, 1),
      target: center,
      projW: bounds.sizeY,
      projH: bounds.sizeZ,
      viewScale: layout.scale,
      paperRect: layout.side,
    })

    // ISO Method E: Top view placed below Front
    const top = renderSingleView({
      viewDir: new THREE.Vector3(0, 0, 1),
      up: new THREE.Vector3(0, 1, 0),
      target: center,
      projW: bounds.sizeX,
      projH: bounds.sizeY,
      viewScale: layout.scale,
      paperRect: layout.top,
    })

    const isoDir = new THREE.Vector3(1, -1, 1).normalize()
    const isoUp = new THREE.Vector3(0, 0, 1)
    const isoProj = computeIsoProjection(parts, bounds, isoDir, isoUp, layout)
    const isoView = renderSingleView({
      viewDir: isoDir,
      up: isoUp,
      target: isoProj.target,
      projW: isoProj.projW,
      projH: isoProj.projH,
      viewScale: isoProj.scale,
      paperRect: isoProj.paperRect,
    })

    return {
      front,
      side,
      top,
      iso: { ...isoView, paperRect: isoProj.paperRect },
      isoScaleLabel: isoProj.scaleLabel,
    }
  } finally {
    silhouettePass.dispose()
    woodFillMat?.dispose()
    metalFillMat?.dispose()
    occluderMat.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
  }
}
