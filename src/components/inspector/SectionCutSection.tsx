import * as React from "react"
import * as THREE from "three"
import type { SceneObject } from "../../types/editor"
import { bakeHollowModifier } from "../../three/geometryOps"
import { bakeClipPlane } from "../../three/clipBake"
import { hasActiveHollow } from "../../three/modifierStack"
import { ACCENT_GRADIENT, rangePctStyle } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import { useT } from "../../i18n/LanguageContext"
import { ACCEPT_GREEN, RESET_ORANGE, miniChip } from "./shared"

export interface SectionCutSectionProps {
  selectedObj: SceneObject
  rSm: number
  accent: string
  accentBorder: string
  onConfirmBakeModifiers?: (targets: SceneObject[]) => Promise<boolean>
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function SectionCutSection({
  selectedObj,
  rSm,
  accent,
  accentBorder,
  onConfirmBakeModifiers,
  patchObject,
}: SectionCutSectionProps) {
  const t = useT()
  const hollowActive = hasActiveHollow(selectedObj)
  const initializedForIdRef = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (initializedForIdRef.current === selectedObj.id) return
    initializedForIdRef.current = selectedObj.id
    if (selectedObj.clipSection === undefined) {
      patchObject(
        selectedObj.id,
        (o) =>
          o.clipSection === undefined
            ? { ...o, clipSection: { x: 0, y: 0, z: 50 } }
            : o,
        false
      )
    }
  }, [selectedObj.id, selectedObj.clipSection, patchObject])

  const clip = selectedObj.clipSection ?? { x: 0, y: 0, z: 0 }
  const activeAxes = (["x", "y", "z"] as const).filter(
    (axis) => Math.abs(clip[axis]) > 0.01
  )
  const hasAnyClip = activeAxes.length > 0

  const setClipAxis = (axis: "x" | "y" | "z", value: number) => {
    patchObject(
      selectedObj.id,
      (o) => {
        const cur = o.clipSection ?? { x: 0, y: 0, z: 0 }
        const next = { ...cur, [axis]: value }
        return {
          ...o,
          clipSection: next,
        }
      },
      false
    )
  }

  const resetAll = () => {
    patchObject(
      selectedObj.id,
      (o) => ({ ...o, clipSection: { x: 0, y: 0, z: 0 } }),
      false
    )
  }

  const handleApplyAll = async () => {
    if (!hasAnyClip) return
    if (
      onConfirmBakeModifiers &&
      !(await onConfirmBakeModifiers([selectedObj]))
    ) {
      return
    }
    const snapshot = { x: clip.x, y: clip.y, z: clip.z }
    const axesToBake = [...activeAxes]
    const id = selectedObj.id
    const hadHollow = hollowActive
    patchObject(
      id,
      (o) => {
        let next = hadHollow ? bakeHollowModifier(o) : o
        let refBox: THREE.Box3 | undefined
        if (next.geometry && axesToBake.length > 1) {
          next.geometry.computeBoundingBox()
          const local = next.geometry.boundingBox
          if (local && !local.isEmpty()) {
            const matrix = new THREE.Matrix4().compose(
              new THREE.Vector3(next.pos.x * 10, next.pos.y * 10, next.pos.z * 10),
              new THREE.Quaternion().setFromEuler(
                new THREE.Euler(
                  THREE.MathUtils.degToRad(next.rot.x),
                  THREE.MathUtils.degToRad(next.rot.y),
                  THREE.MathUtils.degToRad(next.rot.z),
                  "ZYX"
                )
              ),
              new THREE.Vector3(next.scale.sx, next.scale.sy, next.scale.sz)
            )
            refBox = local.clone().applyMatrix4(matrix)
          }
        }
        for (const axis of axesToBake) {
          next = bakeClipPlane(next, axis, snapshot[axis], refBox)
        }
        return { ...next, clipSection: { x: 0, y: 0, z: 0 } }
      },
      true
    )
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {(["x", "y", "z"] as const).map((axis) => {
        const clipIdle = Math.abs(clip[axis]) <= 0.01
        return (
          <div
            key={axis}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: 11,
                color: "#94A3B8",
                fontWeight: 600,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span>{t("inspector.hollow.clipPlane", { axis: axis.toUpperCase() })}</span>
                <div style={{ display: "flex", gap: 3, alignItems: "center" }}>
                  <button
                    type="button"
                    title={t(
                      hollowActive
                        ? "inspector.hollow.clipApplyHollow"
                        : "inspector.hollow.clipApply",
                      { axis: axis.toUpperCase() }
                    )}
                    aria-label={t("inspector.hollow.clipApply", { axis: axis.toUpperCase() })}
                    disabled={clipIdle}
                    onClick={async () => {
                      if (
                        onConfirmBakeModifiers &&
                        !(await onConfirmBakeModifiers([selectedObj]))
                      ) {
                        return
                      }
                      const pct = clip[axis]
                      const id = selectedObj.id
                      const hadHollow = hollowActive
                      patchObject(
                        id,
                        (o) => {
                          const baked = bakeClipPlane(
                            hadHollow ? bakeHollowModifier(o) : o,
                            axis,
                            pct
                          )
                          const cur = o.clipSection ?? { x: 0, y: 0, z: 0 }
                          const nextClip = { ...cur, [axis]: 0 }
                          return {
                            ...baked,
                            clipSection: nextClip,
                          }
                        },
                        true
                      )
                    }}
                    style={{
                      ...miniChip(false),
                      color: ACCEPT_GREEN,
                      opacity: clipIdle ? 0.4 : 1,
                      cursor: clipIdle ? "default" : "pointer",
                    }}
                  >
                    <Icon name="check" size={10} />
                  </button>
                  <button
                    type="button"
                    title={t("inspector.hollow.clipReset", { axis: axis.toUpperCase() })}
                    aria-label={t("inspector.hollow.clipReset", { axis: axis.toUpperCase() })}
                    disabled={clipIdle}
                    onClick={() => setClipAxis(axis, 0)}
                    style={{
                      ...miniChip(false),
                      color: RESET_ORANGE,
                      opacity: clipIdle ? 0.4 : 1,
                      cursor: clipIdle ? "default" : "pointer",
                    }}
                  >
                    <Icon name="reset" size={10} />
                  </button>
                </div>
              </div>
              <span>{`${Math.round(clip[axis])}%`}</span>
            </div>
            <input
              type="range"
              aria-label={`${axis.toUpperCase()} clip plane`}
              min={-100}
              max={100}
              step={1}
              value={clip[axis]}
              onChange={(event) => {
                setClipAxis(axis, Number(event.currentTarget.value))
              }}
              style={{
                width: "100%",
                accentColor: accent,
                ...rangePctStyle(clip[axis], -100, 100),
                cursor: "pointer",
                margin: 0,
              }}
            />
          </div>
        )
      })}
      <div style={{ fontSize: 10.5, color: "#64748B", lineHeight: 1.35 }}>
        {t("inspector.hollow.clipHint")}
      </div>
      <div
        style={{
          display: "flex",
          gap: 6,
          alignItems: "center",
          paddingTop: 8,
          borderTop: "1px solid rgba(255,255,255,0.12)",
        }}
      >
        <button
          type="button"
          disabled={!hasAnyClip}
          title={t("inspector.hollow.applyAll")}
          onClick={handleApplyAll}
          style={{
            height: 32,
            flex: 1,
            padding: "0 10px",
            borderRadius: rSm,
            backgroundColor: !hasAnyClip
              ? "rgba(255,255,255,0.06)"
              : accent,
            backgroundImage: !hasAnyClip ? undefined : ACCENT_GRADIENT,
            border: !hasAnyClip
              ? "1px solid rgba(255,255,255,0.12)"
              : `1px solid ${accentBorder}`,
            color: !hasAnyClip ? "#94A3B8" : "#FFFFFF",
            fontWeight: 700,
            fontSize: 12.5,
            cursor: !hasAnyClip ? "default" : "pointer",
            opacity: !hasAnyClip ? 0.55 : 1,
            whiteSpace: "nowrap",
          }}
        >
          {t("inspector.hollow.applyAll")}
        </button>
        <button
          type="button"
          title={t("inspector.cut.resetParam")}
          aria-label={t("inspector.cut.resetParam")}
          disabled={!hasAnyClip}
          onClick={resetAll}
          style={{
            ...miniChip(false),
            width: 32,
            height: 32,
            borderRadius: rSm,
            color: RESET_ORANGE,
            opacity: hasAnyClip ? 1 : 0.4,
            cursor: hasAnyClip ? "pointer" : "default",
            flexShrink: 0,
          }}
        >
          <Icon name="reset" size={14} />
        </button>
      </div>
    </div>
  )
}
