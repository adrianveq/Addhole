import * as THREE from "three"
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js"
import { mergeColoredGeometries } from "../three/geometryOps"
import { compactIndexedGeometry } from "../three/meshTopology"
import type { ImportedMeshPart } from "./threemfFormat"

const DEFAULT_GLB_COLOR = "#CBD5E1"

function sanitizeGlbName(rawName: string): string {
  const stripped = (rawName || "part").replace(/\.[^/.]+$/, "").trim()
  const cleaned = stripped.replace(/[<>:"/\\|?*\x00-\x1f]+/g, "_").replace(/\s+/g, "_")
  return cleaned || "part"
}

export function buildGlbExportScene(
  parts: Array<{ geometry: THREE.BufferGeometry; name: string; color: string }>
): { group: THREE.Group; materials: THREE.MeshStandardMaterial[] } {
  const group = new THREE.Group()
  const materials: THREE.MeshStandardMaterial[] = []

  for (const part of parts) {
    const hasVertexColors = Boolean(part.geometry.attributes?.color)
    const mat = new THREE.MeshStandardMaterial({
      color: hasVertexColors ? "#FFFFFF" : part.color || DEFAULT_GLB_COLOR,
      vertexColors: hasVertexColors,
      roughness: 0.6,
      metalness: 0.05,
    })
    materials.push(mat)
    const mesh = new THREE.Mesh(part.geometry, mat)
    mesh.name = sanitizeGlbName(part.name)
    group.add(mesh)
  }

  return { group, materials }
}

export async function parseGlbToParts(
  buffer: ArrayBuffer,
  fallbackName: string,
  defaultColor = DEFAULT_GLB_COLOR
): Promise<ImportedMeshPart[]> {
  const loader = new GLTFLoader()
  const gltf = await loader.parseAsync(buffer, "")
  const root = gltf.scene || gltf.scenes?.[0]
  if (!root) {
    throw new Error("No scene found in GLB/GLTF")
  }
  root.updateMatrixWorld(true)

  const parts: ImportedMeshPart[] = []
  const defaultLinColor = new THREE.Color().setStyle(defaultColor, THREE.SRGBColorSpace)
  const vTmp = new THREE.Vector3()
  const matColor = new THREE.Color()
  const outColor = new THREE.Color()

  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return
    const srcGeom = node.geometry
    const srcPos = srcGeom?.getAttribute("position")
    if (!srcPos || srcPos.count === 0) return

    const index = srcGeom.getIndex()
    const vColor = srcGeom.getAttribute("color")
    const matList = Array.isArray(node.material) ? node.material : [node.material]
    const firstMat = matList[0]
    if (firstMat && "color" in firstMat && firstMat.color instanceof THREE.Color) {
      matColor.copy(firstMat.color)
    } else {
      matColor.copy(defaultLinColor)
    }

    const triCount = Math.floor((index ? index.count : srcPos.count) / 3)
    if (triCount === 0) return

    const flipWinding = node.matrixWorld.determinant() < 0
    const positions = new Float32Array(triCount * 9)
    const hasMultiMaterial = matList.length > 1 && srcGeom.groups.length > 0
    const firstMatHex = `#${matColor.getHexString(THREE.SRGBColorSpace).toUpperCase()}`
    const linearColors = vColor || hasMultiMaterial ? new Float32Array(triCount * 9) : null

    let uniformHex: string | null = null
    let isUniform = true
    let write = 0

    for (let t = 0; t < triCount; t++) {
      const start = t * 3
      const a = index ? index.getX(start) : start
      const b = index ? index.getX(start + 1) : start + 1
      const c = index ? index.getX(start + 2) : start + 2
      const idxs = flipWinding ? [a, c, b] : [a, b, c]

      if (hasMultiMaterial) {
        const grp = srcGeom.groups.find(
          (g: { start: number; count: number; materialIndex?: number }) =>
            start >= g.start && start < g.start + g.count
        )
        const activeMat = grp ? matList[grp.materialIndex ?? 0] ?? firstMat : firstMat
        if (activeMat && "color" in activeMat && activeMat.color instanceof THREE.Color) {
          matColor.copy(activeMat.color)
        } else {
          matColor.copy(defaultLinColor)
        }
      }

      for (let k = 0; k < 3; k++) {
        const vi = idxs[k]
        vTmp.fromBufferAttribute(srcPos, vi).applyMatrix4(node.matrixWorld)
        positions[write] = vTmp.x
        positions[write + 1] = vTmp.y
        positions[write + 2] = vTmp.z

        if (linearColors) {
          // Per glTF 2.0 spec, COLOR_0 multiplies baseColorFactor
          if (vColor) {
            outColor.setRGB(
              matColor.r * vColor.getX(vi),
              matColor.g * vColor.getY(vi),
              matColor.b * vColor.getZ(vi)
            )
          } else {
            outColor.copy(matColor)
          }

          const hex = `#${outColor.getHexString(THREE.SRGBColorSpace).toUpperCase()}`
          if (uniformHex === null) uniformHex = hex
          else if (uniformHex !== hex) isUniform = false

          linearColors[write] = outColor.r
          linearColors[write + 1] = outColor.g
          linearColors[write + 2] = outColor.b
        }
        write += 3
      }
    }

    if (write === 0) return

    const geom = new THREE.BufferGeometry()
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3))
    if (linearColors && !isUniform) {
      geom.setAttribute("color", new THREE.BufferAttribute(linearColors, 3))
    }
    geom.computeVertexNormals()
    const compacted = compactIndexedGeometry(geom, true)

    parts.push({
      geometry: compacted,
      name: node.name || `${fallbackName} ${parts.length + 1}`,
      color: uniformHex ?? firstMatHex,
    })
  })

  if (parts.length === 0) {
    throw new Error("No mesh found in GLB/GLTF")
  }

  return parts
}

export async function parseGlbToGeometry(
  buffer: ArrayBuffer,
  fallbackName: string,
  defaultColor = DEFAULT_GLB_COLOR
): Promise<THREE.BufferGeometry> {
  const parts = await parseGlbToParts(buffer, fallbackName, defaultColor)
  if (parts.length === 1) {
    return parts[0].geometry
  }
  try {
    return mergeColoredGeometries(
      parts.map((p) => ({
        geometry: p.geometry,
        color: p.color,
        preserveVertexColors: Boolean(p.geometry.attributes?.color),
      }))
    )
  } finally {
    for (const p of parts) {
      p.geometry.dispose()
    }
  }
}
