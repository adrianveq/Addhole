import * as React from "react"
import { SceneObject } from "../../types/editor"
import {
  clayPolishObject,
  estimateMinWallThicknessMm,
  getEffectiveRemeshVoxelSizeMm,
  remeshObject,
} from "../../three/geometryOps"
import { inp } from "../../styles/uiStyles"
import { Icon } from "../Icon"
import {
  MeshOpRestore,
  captureMeshOpRestore,
  disposeMeshOpRestore,
  restoreFromMeshOp,
} from "./meshOpRestore"
import {
  RESET_ORANGE,
  miniChip,
  sectionHead,
  sectionTitle,
} from "./shared"
import { useT } from "../../i18n/LanguageContext"

const REMESH_PRESETS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const
const POLISH_PRESETS = [1, 2, 3, 4, 5] as const

function getNextRemeshPreset(current: number, direction: "up" | "down"): number {
  const idx = REMESH_PRESETS.indexOf(current as (typeof REMESH_PRESETS)[number])
  if (idx >= 0) {
    const nextIdx =
      direction === "up"
        ? Math.min(idx + 1, REMESH_PRESETS.length - 1)
        : Math.max(idx - 1, 0)
    return REMESH_PRESETS[nextIdx]
  }
  if (current < REMESH_PRESETS[0]) return REMESH_PRESETS[0]
  for (let i = 0; i < REMESH_PRESETS.length - 1; i++) {
    if (current > REMESH_PRESETS[i] && current < REMESH_PRESETS[i + 1]) {
      return direction === "up" ? REMESH_PRESETS[i + 1] : REMESH_PRESETS[i]
    }
  }
  return REMESH_PRESETS[REMESH_PRESETS.length - 1]
}

function getNextPolishPreset(current: number, direction: "up" | "down"): number {
  const idx = POLISH_PRESETS.indexOf(current as (typeof POLISH_PRESETS)[number])
  if (idx >= 0) {
    const nextIdx =
      direction === "up"
        ? Math.min(idx + 1, POLISH_PRESETS.length - 1)
        : Math.max(idx - 1, 0)
    return POLISH_PRESETS[nextIdx]
  }
  if (current < POLISH_PRESETS[0]) return POLISH_PRESETS[0]
  for (let i = 0; i < POLISH_PRESETS.length - 1; i++) {
    if (current > POLISH_PRESETS[i] && current < POLISH_PRESETS[i + 1]) {
      return direction === "up" ? POLISH_PRESETS[i + 1] : POLISH_PRESETS[i]
    }
  }
  return POLISH_PRESETS[POLISH_PRESETS.length - 1]
}

export interface RemeshAndMeshSectionProps {
  selectedObj: SceneObject
  isSingleMeshSelected: boolean
  selectedTriCount: number
  rSm: number
  glass: React.CSSProperties
  accent: string
  accentBorder: string
  remeshValue: number
  remeshInput: string
  setRemeshInput: React.Dispatch<React.SetStateAction<string>>
  canRemesh: boolean
  showRemeshReset: boolean
  setShowRemeshReset: React.Dispatch<React.SetStateAction<boolean>>
  remeshRestoreRef: React.MutableRefObject<MeshOpRestore | null>
  polishValue: number
  polishInput: string
  setPolishInput: React.Dispatch<React.SetStateAction<string>>
  canPolish: boolean
  showPolishReset: boolean
  setShowPolishReset: React.Dispatch<React.SetStateAction<boolean>>
  polishRestoreRef: React.MutableRefObject<MeshOpRestore | null>
  inflateEditSessionRef: React.MutableRefObject<string | null>
  showWireframe: boolean
  setShowWireframe: React.Dispatch<React.SetStateAction<boolean>>
  setShowQuads: React.Dispatch<React.SetStateAction<boolean>>
  simplifyOpen: boolean
  setSimplifyOpen: React.Dispatch<React.SetStateAction<boolean>>
  simplifyPercent: number
  setSimplifyPercent: React.Dispatch<React.SetStateAction<number>>
  handleSimplifySelected: () => void
  handleRemeshSelected?: (obj: SceneObject, targetTriangleLevel: number) => Promise<boolean>
  handleClayPolishSelected?: (obj: SceneObject, strength: number) => Promise<boolean>
  patchObject: (
    id: string,
    fn: (o: SceneObject) => SceneObject,
    recordHistory?: boolean
  ) => void
}

export function RemeshAndMeshSection({
  selectedObj,
  isSingleMeshSelected,
  selectedTriCount,
  rSm,
  glass,
  accent,
  accentBorder,
  remeshValue,
  remeshInput,
  setRemeshInput,
  canRemesh,
  showRemeshReset,
  setShowRemeshReset,
  remeshRestoreRef,
  polishValue,
  polishInput,
  setPolishInput,
  canPolish,
  showPolishReset,
  setShowPolishReset,
  polishRestoreRef,
  inflateEditSessionRef,
  showWireframe,
  setShowWireframe,
  setShowQuads,
  simplifyOpen,
  setSimplifyOpen,
  simplifyPercent,
  setSimplifyPercent,
  handleSimplifySelected,
  handleRemeshSelected,
  handleClayPolishSelected,
  patchObject,
}: RemeshAndMeshSectionProps) {
  const t = useT()
  const estimatedMinWallMm = React.useMemo(() => {
    if (!isSingleMeshSelected) return null
    return estimateMinWallThicknessMm(selectedObj.geometry, selectedObj.scale)
  }, [
    isSingleMeshSelected,
    selectedObj.geometry,
    selectedObj.scale.sx,
    selectedObj.scale.sy,
    selectedObj.scale.sz,
  ])
  const effectiveVoxelMm = React.useMemo(() => {
    if (!isSingleMeshSelected) return null
    return getEffectiveRemeshVoxelSizeMm(
      selectedObj.geometry,
      selectedObj.scale,
      remeshValue
    )
  }, [
    isSingleMeshSelected,
    selectedObj.geometry,
    selectedObj.scale.sx,
    selectedObj.scale.sy,
    selectedObj.scale.sz,
    remeshValue,
  ])
  const showThinWallWarning =
    estimatedMinWallMm !== null &&
    effectiveVoxelMm !== null &&
    estimatedMinWallMm < effectiveVoxelMm * 0.9
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 6,
        paddingTop: 10,
        borderTop: "1px solid rgba(255,255,255,0.12)",
      }}
    >
      {isSingleMeshSelected && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            paddingBottom: 10,
            borderBottom: "1px solid rgba(255,255,255,0.12)",
          }}
        >
          <div style={sectionHead}>
            <span style={sectionTitle}>{t("inspector.remesh.title")}</span>
            {showRemeshReset && (
              <button
                type="button"
                title={t("inspector.remesh.reset")}
                aria-label={t("inspector.remesh.reset")}
                onClick={() => {
                  const snap = remeshRestoreRef.current
                  if (!snap || snap.objectId !== selectedObj.id) return
                  inflateEditSessionRef.current = null
                  patchObject(
                    selectedObj.id,
                    (object) => restoreFromMeshOp(object, snap),
                    true
                  )
                  disposeMeshOpRestore(snap)
                  remeshRestoreRef.current = null
                  setShowRemeshReset(false)
                }}
                style={{
                  ...miniChip(false),
                  color: RESET_ORANGE,
                }}
              >
                <Icon name="reset" size={10} />
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", flex: 1 }}>
              <button
                type="button"
                title={t("inspector.remesh.dec")}
                onClick={() =>
                  setRemeshInput(String(getNextRemeshPreset(remeshValue, "down")))
                }
                style={{
                  ...inp,
                  width: 32,
                  height: 28,
                  padding: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  cursor: "pointer",
                  fontSize: 16,
                  fontWeight: 400,
                }}
              >
                −
              </button>
              <input
                className="adivi-num-input"
                type="number"
                aria-label="Remesh resolution"
                min={1}
                max={10}
                value={remeshInput}
                onChange={(event) => {
                  const parsed = parseInt(event.currentTarget.value, 10)
                  if (Number.isFinite(parsed)) {
                    setRemeshInput(String(Math.max(1, Math.min(10, parsed))))
                  }
                }}
                onBlur={() => {
                  const parsed = parseInt(remeshInput, 10)
                  setRemeshInput(
                    Number.isFinite(parsed)
                      ? String(Math.max(1, Math.min(10, parsed)))
                      : "1"
                  )
                }}
                style={{
                  ...inp,
                  flex: 1,
                  minWidth: 0,
                  textAlign: "center",
                  margin: "0 4px",
                }}
              />
              <button
                type="button"
                title={t("inspector.remesh.inc")}
                onClick={() =>
                  setRemeshInput(String(getNextRemeshPreset(remeshValue, "up")))
                }
                style={{
                  ...inp,
                  width: 32,
                  height: 28,
                  padding: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  cursor: "pointer",
                  fontSize: 16,
                  fontWeight: 400,
                }}
              >
                +
              </button>
            </div>
            <button
              type="button"
              title={t("inspector.remesh.apply")}
              disabled={!canRemesh}
              onClick={async () => {
                if (handleRemeshSelected) {
                  const candidateRestore = captureMeshOpRestore(selectedObj)
                  const ok = await handleRemeshSelected(selectedObj, remeshValue)
                  if (!ok) {
                    disposeMeshOpRestore(candidateRestore)
                    return
                  }
                  inflateEditSessionRef.current = null
                  if (remeshRestoreRef.current) {
                    disposeMeshOpRestore(remeshRestoreRef.current)
                  }
                  remeshRestoreRef.current = candidateRestore
                  setShowRemeshReset(true)
                  return
                }
                inflateEditSessionRef.current = null
                if (remeshRestoreRef.current) {
                  disposeMeshOpRestore(remeshRestoreRef.current)
                }
                remeshRestoreRef.current = captureMeshOpRestore(selectedObj)
                setShowRemeshReset(true)
                patchObject(
                  selectedObj.id,
                  (o) => remeshObject(o, remeshValue, false),
                  true
                )
              }}
              style={{
                ...glass,
                height: 32,
                width: 74,
                padding: 0,
                borderRadius: rSm,
                backgroundColor: canRemesh ? accent : glass.backgroundColor,
                border: `1px solid ${canRemesh ? accentBorder : "rgba(255,255,255,0.12)"}`,
                fontWeight: 700,
                fontSize: 12.5,
                cursor: canRemesh ? "pointer" : "not-allowed",
                opacity: canRemesh ? 1 : 0.45,
                flexShrink: 0,
              }}
            >
              {t("inspector.remesh.btn")}
            </button>
          </div>
          <div style={{ fontSize: 10.5, color: "#94A3B8", lineHeight: 1.35 }}>
            {t("inspector.remesh.hint")}
          </div>
          {remeshValue >= 8 && (
            <div
              style={{
                fontSize: 10.5,
                lineHeight: 1.35,
                color: "#FDBA74",
                borderRadius: 4,
                border: "1px solid rgba(251,146,60,0.35)",
                backgroundColor: "rgba(251,146,60,0.08)",
                padding: "6px 7px",
              }}
            >
              {t("inspector.remesh.highMem")}
            </div>
          )}
          {showThinWallWarning && estimatedMinWallMm !== null && effectiveVoxelMm !== null && (
            <div
              style={{
                fontSize: 10.5,
                lineHeight: 1.35,
                color: "#FDBA74",
                borderRadius: 4,
                border: "1px solid rgba(251,146,60,0.35)",
                backgroundColor: "rgba(251,146,60,0.08)",
                padding: "6px 7px",
              }}
            >
              {t("inspector.remesh.thinWalls", {
                thickness: estimatedMinWallMm.toFixed(2),
                voxel: effectiveVoxelMm.toFixed(2),
              })}
            </div>
          )}
        </div>
      )}
      {isSingleMeshSelected && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 6,
            paddingBottom: 10,
            borderBottom: "1px solid rgba(255,255,255,0.12)",
          }}
        >
          <div style={sectionHead}>
            <span style={sectionTitle}>{t("inspector.polish.title")}</span>
            {showPolishReset && (
              <button
                type="button"
                title={t("inspector.polish.reset")}
                aria-label={t("inspector.polish.reset")}
                onClick={() => {
                  const snap = polishRestoreRef.current
                  if (!snap || snap.objectId !== selectedObj.id) return
                  inflateEditSessionRef.current = null
                  patchObject(
                    selectedObj.id,
                    (object) => restoreFromMeshOp(object, snap),
                    true
                  )
                  disposeMeshOpRestore(snap)
                  polishRestoreRef.current = null
                  setShowPolishReset(false)
                }}
                style={{
                  ...miniChip(false),
                  color: RESET_ORANGE,
                }}
              >
                <Icon name="reset" size={10} />
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", flex: 1 }}>
              <button
                type="button"
                title={t("inspector.polish.dec")}
                onClick={() =>
                  setPolishInput(String(getNextPolishPreset(polishValue, "down")))
                }
                style={{
                  ...inp,
                  width: 32,
                  height: 28,
                  padding: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  cursor: "pointer",
                  fontSize: 16,
                  fontWeight: 400,
                }}
              >
                −
              </button>
              <input
                className="adivi-num-input"
                type="number"
                aria-label="Clay Polish level"
                min={1}
                max={5}
                value={polishInput}
                onChange={(event) => {
                  const parsed = parseInt(event.currentTarget.value, 10)
                  if (Number.isFinite(parsed)) {
                    setPolishInput(String(Math.max(1, Math.min(5, parsed))))
                  }
                }}
                onBlur={() => {
                  const parsed = parseInt(polishInput, 10)
                  setPolishInput(
                    Number.isFinite(parsed)
                      ? String(Math.max(1, Math.min(5, parsed)))
                      : "1"
                  )
                }}
                style={{
                  ...inp,
                  flex: 1,
                  minWidth: 0,
                  textAlign: "center",
                  margin: "0 4px",
                }}
              />
              <button
                type="button"
                title={t("inspector.polish.inc")}
                onClick={() =>
                  setPolishInput(String(getNextPolishPreset(polishValue, "up")))
                }
                style={{
                  ...inp,
                  width: 32,
                  height: 28,
                  padding: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  flexShrink: 0,
                  cursor: "pointer",
                  fontSize: 16,
                  fontWeight: 400,
                }}
              >
                +
              </button>
            </div>
            <button
              type="button"
              title={t("inspector.polish.apply")}
              disabled={!canPolish}
              onClick={async () => {
                if (handleClayPolishSelected) {
                  const candidateRestore = captureMeshOpRestore(selectedObj)
                  const ok = await handleClayPolishSelected(selectedObj, polishValue)
                  if (!ok) {
                    disposeMeshOpRestore(candidateRestore)
                    return
                  }
                  inflateEditSessionRef.current = null
                  if (polishRestoreRef.current) {
                    disposeMeshOpRestore(polishRestoreRef.current)
                  }
                  polishRestoreRef.current = candidateRestore
                  setShowPolishReset(true)
                  return
                }
                inflateEditSessionRef.current = null
                if (polishRestoreRef.current) {
                  disposeMeshOpRestore(polishRestoreRef.current)
                }
                polishRestoreRef.current = captureMeshOpRestore(selectedObj)
                setShowPolishReset(true)
                patchObject(
                  selectedObj.id,
                  (o) => clayPolishObject(o, polishValue),
                  true
                )
              }}
              style={{
                ...glass,
                height: 32,
                width: 74,
                padding: 0,
                borderRadius: rSm,
                backgroundColor: canPolish ? accent : glass.backgroundColor,
                border: `1px solid ${canPolish ? accentBorder : "rgba(255,255,255,0.12)"}`,
                fontWeight: 700,
                fontSize: 12.5,
                cursor: canPolish ? "pointer" : "not-allowed",
                opacity: canPolish ? 1 : 0.45,
                flexShrink: 0,
              }}
            >
              {t("inspector.polish.btn")}
            </button>
          </div>
          <div style={{ fontSize: 10.5, color: "#94A3B8", lineHeight: 1.35 }}>
            {t("inspector.polish.hint")}
          </div>
        </div>
      )}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "88px 26px 1fr",
          gap: 6,
          alignItems: "stretch",
        }}
      >
        <span
          title={`${selectedTriCount.toLocaleString()} triangles`}
          style={{
            height: 26,
            minWidth: 0,
            borderRadius: Math.min(5, rSm),
            border: "1px solid rgba(255,255,255,0.14)",
            backgroundColor: "rgba(255,255,255,0.04)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "0 4px",
            fontSize: 11.5,
            fontWeight: 700,
            fontVariantNumeric: "tabular-nums",
            color: accentBorder,
            whiteSpace: "nowrap",
            cursor: "help",
          }}
        >
          {selectedTriCount.toLocaleString()}
        </span>
        <div
          style={{
            height: 26,
            display: "grid",
            gridTemplateColumns: "1fr",
          }}
        >
          <button
            type="button"
            title={t("bottom.wireframe")}
            aria-label={t("bottom.wireframe")}
            onClick={() => {
              setShowQuads(false)
              setShowWireframe((value) => !value)
            }}
            style={{
              height: 26,
              minWidth: 0,
              padding: 0,
              borderRadius: Math.min(5, rSm),
              border: `1px solid ${showWireframe ? accentBorder : "rgba(255,255,255,0.14)"}`,
              backgroundColor: showWireframe
                ? accent
                : "rgba(255,255,255,0.06)",
              color: "#FFF",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <Icon name="tris" size={12} />
          </button>
        </div>
        <button
          type="button"
          onClick={() => setSimplifyOpen((v) => !v)}
          style={{
            height: 26,
            width: "100%",
            minWidth: 0,
            boxSizing: "border-box",
            borderRadius: Math.min(5, rSm),
            border: `1px solid ${simplifyOpen ? accentBorder : "rgba(255,255,255,0.14)"}`,
            backgroundColor: simplifyOpen
              ? accent
              : "rgba(255,255,255,0.06)",
            color: "#FFF",
            fontSize: 11.5,
            fontWeight: 700,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 5,
            cursor: "pointer",
          }}
        >
          <Icon name="simplify" size={13} />
          <span>{t("inspector.simplify.title")}</span>
        </button>
      </div>

      {simplifyOpen && (
        <div
          style={{
            padding: 8,
            borderRadius: Math.min(5, rSm),
            backgroundColor: "rgba(0, 0, 0, 0.55)",
            border: "1px solid rgba(255,255,255,0.1)",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontSize: 11.5,
              color: "#CBD5E1",
            }}
          >
            <span>{t("inspector.simplify.reduce")}</span>
            <strong style={{ color: accentBorder }}>{simplifyPercent}%</strong>
          </div>
          <input
            type="range"
            min={10}
            max={90}
            step={5}
            value={simplifyPercent}
            onChange={(e) => setSimplifyPercent(Number(e.target.value))}
            style={{ width: "100%", accentColor: accent, cursor: "pointer" }}
          />
          <button
            type="button"
            onClick={handleSimplifySelected}
            style={{
              height: 26,
              borderRadius: 4,
              border: "none",
              backgroundColor: accent,
              color: "#FFF",
              fontSize: 11.5,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Apply Decimation
          </button>
        </div>
      )}
    </div>
  )
}
