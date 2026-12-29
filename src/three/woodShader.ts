import * as THREE from "three"

const WOOD_CACHE_KEY = "addhole-wood-v3"
const METAL_CACHE_KEY = "addhole-metal-v3"
const STD_CACHE_KEY = "addhole-std-v3"

export type SurfaceShaderMode = "none" | "wood" | "metal"

const overhangUniforms = {
  uOverhangEnabled: { value: 1 },
  uOverhangThreshold: { value: Math.sin((45 * Math.PI) / 180) },
}
let globalOverhangEnabled = true

export function setGlobalOverhangOverlay(enabled: boolean, angleDeg = 45): void {
  globalOverhangEnabled = enabled
  overhangUniforms.uOverhangEnabled.value = enabled ? 1 : 0
  const clamped = THREE.MathUtils.clamp(angleDeg, 15, 80)
  overhangUniforms.uOverhangThreshold.value = Math.sin((clamped * Math.PI) / 180)
}

export function isGlobalOverhangEnabled(): boolean {
  return globalOverhangEnabled
}

const WOOD_NOISE_GLSL = /* glsl */ `
varying vec3 vWoodPos;
varying vec3 vWoodNormal;

float addholeHash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float addholeNoise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float a = addholeHash21(i);
  float b = addholeHash21(i + vec2(1.0, 0.0));
  float c = addholeHash21(i + vec2(0.0, 1.0));
  float d = addholeHash21(i + vec2(1.0, 1.0));

  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float addholeWoodPlane(vec2 uv) {
  // Elongated 2D wood grain (u = across grain, v = along grain)
  vec2 p = uv * vec2(0.55, 0.08);
  float warp = addholeNoise2(p * 1.6) * 1.4 + addholeNoise2(p * 3.8) * 0.45;
  float rings = sin((p.x + warp) * 9.0) * 0.5 + 0.5;
  rings = smoothstep(0.28, 0.72, rings);

  float fibers = addholeNoise2(uv * vec2(3.8, 0.35));
  float grain = mix(rings, fibers, 0.32);
  return mix(0.66, 1.04, grain);
}

float addholeWoodGrain(vec3 pos) {
  vec3 faceNrm = normalize(cross(dFdx(pos), dFdy(pos)));
  vec3 w = pow(abs(faceNrm), vec3(8.0));
  w /= max(w.x + w.y + w.z, 0.0001);

  float gx = addholeWoodPlane(pos.yz);
  float gy = addholeWoodPlane(pos.xz);
  float gz = addholeWoodPlane(pos.xy);
  return gx * w.x + gy * w.y + gz * w.z;
}

float addholeMetalPlane(vec2 uv) {
  // Fine brushed-metal streaks along one axis
  float streaks = addholeNoise2(uv * vec2(0.45, 7.5));
  float micro = addholeNoise2(uv * vec2(2.2, 16.0));
  float brushed = mix(streaks, micro, 0.35);
  return mix(0.48, 1.04, brushed);
}

float addholeBrushedMetal(vec3 pos) {
  vec3 faceNrm = normalize(cross(dFdx(pos), dFdy(pos)));
  vec3 w = pow(abs(faceNrm), vec3(8.0));
  w /= max(w.x + w.y + w.z, 0.0001);

  float gx = addholeMetalPlane(pos.yz);
  float gy = addholeMetalPlane(pos.xz);
  float gz = addholeMetalPlane(pos.xy);
  return gx * w.x + gy * w.y + gz * w.z;
}
`

function getSelfOverhangUniform(material: THREE.MeshStandardMaterial): { value: number } {
  let u = material.userData.overhangSelfUniform as { value: number } | undefined
  if (!u) {
    u = { value: material.userData.overhangEligible === false ? 0 : 1 }
    material.userData.overhangSelfUniform = u
  }
  return u
}

function ensureWoodShaderHook(material: THREE.MeshStandardMaterial): void {
  if (material.userData.woodHookInstalled) return
  material.userData.woodHookInstalled = true

  const selfUniform = getSelfOverhangUniform(material)

  material.customProgramCacheKey = () => {
    const mode = material.userData.surfaceMode as SurfaceShaderMode | undefined
    if (mode === "wood") return WOOD_CACHE_KEY
    if (mode === "metal") return METAL_CACHE_KEY
    return STD_CACHE_KEY
  }

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOverhangEnabled = overhangUniforms.uOverhangEnabled
    shader.uniforms.uOverhangThreshold = overhangUniforms.uOverhangThreshold
    shader.uniforms.uOverhangSelf = selfUniform

    const mode = material.userData.surfaceMode as SurfaceShaderMode | undefined
    const hasSurface = mode === "wood" || mode === "metal"

    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        hasSurface
          ? "#include <common>\nvarying vec3 vWoodPos;\nvarying vec3 vWoodNormal;\nvarying float vOverhangWorldZ;"
          : "#include <common>\nvarying float vOverhangWorldZ;"
      )
      .replace(
        "#include <begin_vertex>",
        hasSurface
          ? "#include <begin_vertex>\nvec3 addholeObjScale = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));\nvWoodPos = position * addholeObjScale;\nvWoodNormal = normal;\nvOverhangWorldZ = (modelMatrix * vec4(transformed, 1.0)).z;"
          : "#include <begin_vertex>\nvOverhangWorldZ = (modelMatrix * vec4(transformed, 1.0)).z;"
      )

    const overhangFragDecls =
      "varying float vOverhangWorldZ;\nuniform float uOverhangEnabled;\nuniform float uOverhangThreshold;\nuniform float uOverhangSelf;"
    const overhangFragCode = `
        if (uOverhangEnabled > 0.5 && uOverhangSelf > 0.5) {
          float ohZMask = smoothstep(0.15, 0.35, vOverhangWorldZ);
          if (ohZMask > 0.0) {
            float ohWorldNrmZ = dot(viewMatrix[2].xyz, nonPerturbedNormal);
            float ohDown = -ohWorldNrmZ;
            float ohMask = smoothstep(uOverhangThreshold - 0.025, uOverhangThreshold + 0.025, ohDown) * ohZMask;
            if (ohMask > 0.001) {
              float tOh = clamp((ohDown - uOverhangThreshold) / max(0.05, 1.0 - uOverhangThreshold), 0.0, 1.0);
              vec3 ohCol = mix(vec3(0.95, 0.34, 0.04), vec3(0.86, 0.05, 0.04), tOh);
              float ohLuma = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
              vec3 ohTint = ohCol * mix(0.62, 1.02, clamp(ohLuma * 1.4, 0.0, 1.0));
              float ohStrength = mix(0.56, 0.78, tOh) * ohMask;
              outgoingLight = mix(outgoingLight, ohTint, ohStrength);
            }
          }
        }`

    if (hasSurface) {
      const factorExpr =
        mode === "wood"
          ? "addholeWoodGrain(vWoodPos)"
          : "addholeBrushedMetal(vWoodPos)"
      const roughBoost = mode === "wood" ? "0.25" : "0.18"

      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>\n${overhangFragDecls}\n${WOOD_NOISE_GLSL}`
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        float addholeSurfaceFactor = ${factorExpr};
        diffuseColor.rgb *= addholeSurfaceFactor;`
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (1.0 - addholeSurfaceFactor) * ${roughBoost}, 0.05, 1.0);`
        )
        .replace(
          "#include <opaque_fragment>",
          `${overhangFragCode}\n#include <opaque_fragment>`
        )
    } else {
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\n${overhangFragDecls}`)
        .replace(
          "#include <opaque_fragment>",
          `${overhangFragCode}\n#include <opaque_fragment>`
        )
    }
  }
}

export function setSurfaceShaderMode(
  material: THREE.MeshStandardMaterial,
  mode: SurfaceShaderMode
): void {
  const prevMode = (material.userData.surfaceMode as SurfaceShaderMode | undefined) ?? "none"
  if (mode !== "none") {
    ensureWoodShaderHook(material)
  }
  if (prevMode !== mode) {
    material.userData.surfaceMode = mode
    material.needsUpdate = true
  }
}

export function setMaterialOverhangEligible(
  material: THREE.MeshStandardMaterial,
  eligible: boolean
): void {
  material.userData.overhangEligible = eligible
  const selfUniform = getSelfOverhangUniform(material)
  selfUniform.value = eligible ? 1 : 0
  if (eligible && globalOverhangEnabled && !material.userData.woodHookInstalled) {
    ensureWoodShaderHook(material)
    material.needsUpdate = true
  }
}
