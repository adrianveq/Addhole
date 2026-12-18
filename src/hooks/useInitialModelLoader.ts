import * as React from "react"
import * as THREE from "three"
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js"
import {
  analyzeSvg,
  buildGeometryFromContourGroups,
  parse3mfToGeometry,
  parseStepToGeometry,
} from "../utils/fileLoaders"
import { compactIndexedGeometry } from "../three/meshTopology"

interface InitialModelRef {
  file?: string
  name?: string
}

export function useInitialModelLoader({
  initialModel,
  svgLongCm,
  svgHeightCm,
  addSceneObject,
}: {
  initialModel?: InitialModelRef
  svgLongCm: number
  svgHeightCm: number
  addSceneObject: (geom: THREE.BufferGeometry, name: string) => void
}) {
  React.useEffect(() => {
    const url = initialModel?.file
    if (!url) return
    let dead = false
    ;(async () => {
      try {
        const res = await fetch(url)
        if (!res.ok || dead) return
        const buf = await res.arrayBuffer()
        const name =
          initialModel?.name ||
          url.split("?")[0].split("/").pop() ||
          "model.stl"
        const ext = name.split(".").pop()?.toLowerCase()
        if (ext === "svg") {
          const an = analyzeSvg(new TextDecoder().decode(buf), name)
          const active = an.layers.filter((l) => l.included)
          if (active.length === 0) return
          const b = an.getBounds(active)
          const width = b.maxX - b.minX
          const height = b.maxY - b.minY
          if (
            !Number.isFinite(an.spanX) ||
            an.spanX <= 0 ||
            !Number.isFinite(an.spanY) ||
            an.spanY <= 0 ||
            !Number.isFinite(width) ||
            width <= 0 ||
            !Number.isFinite(height) ||
            height <= 0
          ) {
            return
          }
          const asp = an.spanY / an.spanX
          const geom = buildGeometryFromContourGroups(
            active.flatMap((l) => l.contourGroups),
            b.minX,
            b.minY,
            ((asp <= 1 ? svgLongCm : svgLongCm / asp) * 10) / width,
            ((asp <= 1 ? svgLongCm * asp : svgLongCm) * 10) / height,
            svgHeightCm * 10
          )
          if (!dead) addSceneObject(geom, name)
        } else {
          const geom =
            ext === "step" || ext === "stp"
              ? await parseStepToGeometry(buf)
              : ext === "3mf"
                ? await parse3mfToGeometry(buf)
                : compactIndexedGeometry(new STLLoader().parse(buf), true)
          if (!dead) addSceneObject(geom, name)
        }
      } catch {
        // Ignore invalid initialModel URL
      }
    })()
    return () => {
      dead = true
    }
  }, [initialModel?.file, initialModel?.name, svgLongCm, svgHeightCm, addSceneObject])
}
