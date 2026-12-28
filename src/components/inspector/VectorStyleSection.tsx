import * as React from "react"
import { SceneObject } from "../../types/editor"
import {
  createVectorShapeGeometry,
  findConnectedComponents,
} from "../../three/geometryOps"
import { fmt } from "../../utils/format"
import { rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { sectionHead, sectionTitle } from "./shared"
import { useT } from "../../i18n/LanguageContext"

export interface VectorStyleSectionProps {
  selectedObj: SceneObject
  rSm: number
  accent: string
  accentBorder: string
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

function rebuildVectorObject(
  object: SceneObject,
  patch: Partial<NonNullable<SceneObject["vectorData"]>>
): SceneObject {
  if (!object.vectorData) return object
  const vectorData = { ...object.vectorData, ...patch }
  const geometry = createVectorShapeGeometry(vectorData)
  geometry.computeBoundingBox()
  const bounds = geometry.boundingBox!
  return {
    ...object,
    vectorData,
    geometry,
    baseDim: {
      x: Math.max(0.01, (bounds.max.x - bounds.min.x) / 10),
      y: Math.max(0.01, (bounds.max.y - bounds.min.y) / 10),
      z: Math.max(0.01, (bounds.max.z - bounds.min.z) / 10),
    },
    scale: { sx: 1, sy: 1, sz: 1 },
    partCount: findConnectedComponents(geometry).length,
  }
}

export const VectorStyleSection = React.memo(function VectorStyleSection({
  selectedObj,
  rSm,
  accent,
  accentBorder,
  patchObject,
}: VectorStyleSectionProps) {
  const t = useT()
  const vectorData = selectedObj.vectorData
  if (!vectorData) return null

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 8,
        paddingBottom: 2,
      }}
    >
      <div style={sectionHead}>
        <span style={sectionTitle}>{t("inspector.vector.title")}</span>
        <Icon name="vector" size={14} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
        {(["fill", "outline"] as const).map((styleMode) => (
          <button
            key={styleMode}
            type="button"
            onClick={() =>
              patchObject(selectedObj.id, (object) =>
                rebuildVectorObject(object, { style: styleMode })
              )
            }
            style={{
              height: 30,
              borderRadius: rSm,
              border:
                vectorData.style === styleMode
                  ? `1px solid ${accentBorder}`
                  : "1px solid rgba(255,255,255,0.12)",
              background:
                vectorData.style === styleMode
                  ? "rgba(13,148,136,0.18)"
                  : "rgba(255,255,255,0.04)",
              color: "#F8FAFC",
              fontSize: 11.5,
              cursor: "pointer",
            }}
          >
            {styleMode === "fill"
              ? t("inspector.vector.shape")
              : t("inspector.vector.border")}
          </button>
        ))}
      </div>
      <label style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: 11.5,
            color: "#CBD5E1",
          }}
        >
          <span>{t("inspector.vector.borderWidth")}</span>
          <strong style={{ color: accentBorder }}>
            {fmt(vectorData.borderWidthMm)} mm
          </strong>
        </span>
        <input
          type="range"
          min={0.2}
          max={10}
          step={0.2}
          value={vectorData.borderWidthMm}
          disabled={vectorData.style !== "outline"}
          onChange={(event) =>
            patchObject(selectedObj.id, (object) =>
              rebuildVectorObject(object, {
                borderWidthMm: Number(event.currentTarget.value),
              })
            )
          }
          style={{
            width: "100%",
            accentColor: accent,
            ...rangePctStyle(vectorData.borderWidthMm, 0.2, 10),
          }}
        />
      </label>
      {vectorData.style === "outline" && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, 1fr)",
            gap: 5,
          }}
        >
          {(["inside", "center", "outside"] as const).map((alignment) => (
            <button
              key={alignment}
              type="button"
              onClick={() =>
                patchObject(selectedObj.id, (object) =>
                  rebuildVectorObject(object, { borderAlignment: alignment })
                )
              }
              style={{
                height: 28,
                borderRadius: rSm,
                border:
                  vectorData.borderAlignment === alignment
                    ? `1px solid ${accentBorder}`
                    : "1px solid rgba(255,255,255,0.12)",
                background:
                  vectorData.borderAlignment === alignment
                    ? "rgba(13,148,136,0.18)"
                    : "rgba(255,255,255,0.04)",
                color: "#F8FAFC",
                fontSize: 10.5,
                cursor: "pointer",
              }}
            >
              {alignment === "inside"
                ? t("inspector.vector.inside")
                : alignment === "center"
                  ? t("inspector.vector.center")
                  : t("inspector.vector.outside")}
            </button>
          ))}
        </div>
      )}
    </div>
  )
})
