import * as THREE from "three"
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js"
import { parse3mfToGeometry, parseStepToGeometry } from "../../utils/fileLoaders"
import { compactIndexedGeometry } from "../../three/meshTopology"

export function disposeRefGroupChildren(
  refGroup: THREE.Group,
  disposeGeometry = true
): void {
  refGroup.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return
    if (disposeGeometry) child.geometry?.dispose()
    if (Array.isArray(child.material)) {
      for (const m of child.material) m?.dispose()
    } else {
      child.material?.dispose()
    }
  })
  refGroup.clear()
}

export async function loadScaleRefGeometry(
  url: string,
  fallbackName?: string
): Promise<THREE.BufferGeometry | null> {
  const res = await fetch(url)
  if (!res.ok) return null
  const buf = await res.arrayBuffer()
  const name = fallbackName || url.split("?")[0].split("/").pop() || "ref.stl"
  const ext = name.split(".").pop()?.toLowerCase()
  const geom =
    ext === "step" || ext === "stp"
      ? await parseStepToGeometry(buf)
      : ext === "3mf"
        ? await parse3mfToGeometry(buf)
        : compactIndexedGeometry(new STLLoader().parse(buf), true)
  geom.computeBoundingBox()
  const bb = geom.boundingBox
  if (bb) {
    geom.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -bb.min.z)
  }
  return geom
}
