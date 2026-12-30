import * as THREE from "three"

export interface SilhouetteThresholdParams {
  maxModelDimMm: number
  worldPerPx: number
  pxPerMm: number
}

export interface SilhouetteUniformConfig {
  depthStepThresholdMm: number
  strokeRadiusPx: number
}

/**
 * Computes view-scaled silhouette contour shader parameters so strokes match
 * the ISO ~0.35 mm ink weight while ignoring smooth surface curvature.
 */
export function computeSilhouetteConfig(
  params: SilhouetteThresholdParams
): SilhouetteUniformConfig {
  const depthStepThresholdMm = Math.max(
    0.25,
    params.worldPerPx * 3.0,
    params.maxModelDimMm * 0.004
  )
  const strokeRadiusPx = Math.min(2.2, Math.max(1.0, 0.11 * params.pxPerMm))
  return { depthStepThresholdMm, strokeRadiusPx }
}

const DEPTH_PACK_VERT = /* glsl */ `
  varying float vViewDepth;
  void main() {
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewDepth = -mvPos.z;
    gl_Position = projectionMatrix * mvPos;
  }
`

const DEPTH_PACK_FRAG = /* glsl */ `
  uniform float uNear;
  uniform float uFar;
  varying float vViewDepth;

  vec3 packDepth24(float d) {
    float c = clamp(d, 0.0, 0.999999);
    float r = floor(c * 255.0);
    float rem1 = c * 255.0 - r;
    float g = floor(rem1 * 255.0);
    float b = floor((rem1 * 255.0 - g) * 255.0);
    return vec3(r, g, b) / 255.0;
  }

  void main() {
    float normD = (vViewDepth - uNear) / max(uFar - uNear, 1e-6);
    gl_FragColor = vec4(packDepth24(normD), 1.0);
  }
`

const CONTOUR_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`

const CONTOUR_FRAG = /* glsl */ `
  uniform sampler2D tDepth;
  uniform vec2 uTexel;
  uniform float uDepthRange;
  uniform float uDepthThreshold;
  uniform float uStrokeRadius;
  varying vec2 vUv;

  float unpackDepth(vec3 rgb) {
    return (rgb.r + rgb.g / 255.0 + rgb.b / 65025.0) * uDepthRange;
  }

  void main() {
    vec4 c = texture2D(tDepth, vUv);
    float centerOcc = c.a > 0.5 ? 1.0 : 0.0;
    float edge = 0.0;

    // 1. Outer silhouette (object vs background) across a small ring matching stroke weight
    float r1 = max(1.0, uStrokeRadius * 0.55);
    float r2 = uStrokeRadius;
    vec2 dirs[8];
    dirs[0] = vec2( 1.0,  0.0);
    dirs[1] = vec2(-1.0,  0.0);
    dirs[2] = vec2( 0.0,  1.0);
    dirs[3] = vec2( 0.0, -1.0);
    dirs[4] = vec2( 0.7071,  0.7071);
    dirs[5] = vec2(-0.7071,  0.7071);
    dirs[6] = vec2( 0.7071, -0.7071);
    dirs[7] = vec2(-0.7071, -0.7071);

    float silOuter = 0.0;
    float silInner = 0.0;
    for (int i = 0; i < 8; i++) {
      float a1 = texture2D(tDepth, vUv + dirs[i] * uTexel * r1).a > 0.5 ? 1.0 : 0.0;
      float a2 = texture2D(tDepth, vUv + dirs[i] * uTexel * r2).a > 0.5 ? 1.0 : 0.0;
      if (abs(centerOcc - a1) > 0.5) silInner = 1.0;
      if (abs(centerOcc - a2) > 0.5) silOuter = 1.0;
    }
    edge = max(edge, max(silInner, silOuter * 0.88));

    // 2. Internal occluding contour (depth Laplacian cancels smooth curves & tilted planes)
    if (centerOcc > 0.5) {
      float dC = unpackDepth(c.rgb);
      float maxLap = 0.0;
      vec2 stepPx = uTexel * max(1.0, uStrokeRadius * 0.75);
      vec2 axes[4];
      axes[0] = vec2(1.0, 0.0);
      axes[1] = vec2(0.0, 1.0);
      axes[2] = vec2(0.7071, 0.7071);
      axes[3] = vec2(-0.7071, 0.7071);

      for (int i = 0; i < 4; i++) {
        vec4 p = texture2D(tDepth, vUv + axes[i] * stepPx);
        vec4 n = texture2D(tDepth, vUv - axes[i] * stepPx);
        if (p.a > 0.5 && n.a > 0.5) {
          float dP = unpackDepth(p.rgb);
          float dN = unpackDepth(n.rgb);
          float lap = abs(dP + dN - 2.0 * dC);
          if (lap > maxLap) maxLap = lap;
        }
      }

      float depthEdge = smoothstep(
        uDepthThreshold * 0.7,
        uDepthThreshold * 1.4,
        maxLap
      );
      edge = max(edge, depthEdge);
    }

    if (edge <= 0.01) discard;
    // Match visibleMat ink color 0x0f172a
    gl_FragColor = vec4(0.059, 0.090, 0.165, edge);
  }
`

export interface SilhouettePass {
  render: (
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    cam: THREE.OrthographicCamera,
    pxW: number,
    pxH: number,
    config: SilhouetteUniformConfig
  ) => void
  dispose: () => void
}

export function createSilhouettePass(): SilhouettePass {
  let target: THREE.WebGLRenderTarget | null = null
  let targetW = 0
  let targetH = 0

  const depthMat = new THREE.ShaderMaterial({
    vertexShader: DEPTH_PACK_VERT,
    fragmentShader: DEPTH_PACK_FRAG,
    uniforms: {
      uNear: { value: 0.1 },
      uFar: { value: 1000 },
    },
    side: THREE.DoubleSide,
    depthTest: true,
    depthWrite: true,
  })

  const contourMat = new THREE.ShaderMaterial({
    vertexShader: CONTOUR_VERT,
    fragmentShader: CONTOUR_FRAG,
    uniforms: {
      tDepth: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 256, 1 / 256) },
      uDepthRange: { value: 1000 },
      uDepthThreshold: { value: 0.6 },
      uStrokeRadius: { value: 1.2 },
    },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  })

  const quadGeo = new THREE.PlaneGeometry(2, 2)
  const quadScene = new THREE.Scene()
  quadScene.add(new THREE.Mesh(quadGeo, contourMat))
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)

  const ensureTarget = (w: number, h: number): THREE.WebGLRenderTarget => {
    if (target && targetW === w && targetH === h) return target
    target?.dispose()
    target = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: THREE.UnsignedByteType,
      wrapS: THREE.ClampToEdgeWrapping,
      wrapT: THREE.ClampToEdgeWrapping,
      depthBuffer: true,
      stencilBuffer: false,
    })
    targetW = w
    targetH = h
    return target
  }

  return {
    render(renderer, scene, cam, pxW, pxH, config) {
      const rt = ensureTarget(pxW, pxH)
      depthMat.uniforms.uNear.value = cam.near
      depthMat.uniforms.uFar.value = cam.far

      const prevOverride = scene.overrideMaterial
      const prevTarget = renderer.getRenderTarget()
      try {
        scene.overrideMaterial = depthMat
        renderer.setRenderTarget(rt)
        renderer.clear(true, true, false)
        renderer.render(scene, cam)
      } finally {
        scene.overrideMaterial = prevOverride
        renderer.setRenderTarget(prevTarget)
      }

      contourMat.uniforms.tDepth.value = rt.texture
      contourMat.uniforms.uTexel.value.set(1 / pxW, 1 / pxH)
      contourMat.uniforms.uDepthRange.value = Math.max(cam.far - cam.near, 1e-6)
      contourMat.uniforms.uDepthThreshold.value = config.depthStepThresholdMm
      contourMat.uniforms.uStrokeRadius.value = config.strokeRadiusPx

      renderer.render(quadScene, quadCam)
    },

    dispose() {
      target?.dispose()
      target = null
      depthMat.dispose()
      contourMat.dispose()
      quadGeo.dispose()
    },
  }
}
