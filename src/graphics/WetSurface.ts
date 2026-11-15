import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

/** Value-noise fbm shared by the wet asphalt and the reflection overlay (world xz → 0..1). */
const NOISE_GLSL = /* glsl */ `
  float wHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
  float wNoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(wHash(i), wHash(i + vec2(1, 0)), u.x), mix(wHash(i + vec2(0, 1)), wHash(i + vec2(1, 1)), u.x), u.y);
  }
  float puddleMask(vec2 xz) {
    float n = wNoise(xz * 0.09) * 0.6 + wNoise(xz * 0.31) * 0.3 + wNoise(xz * 1.3) * 0.1;
    return smoothstep(0.52, 0.7, n);
  }`;

/**
 * Makes a road material read as wet: darker albedo, low roughness and
 * standing-water patches (near-mirror roughness) from world-space noise.
 * wetness 0 leaves the material untouched (no shader patch at all).
 */
export function applyWetness(mat: THREE.MeshStandardMaterial, wetness: number, puddles = true) {
  if (wetness <= 0) return mat;
  mat.envMapIntensity = Math.max(mat.envMapIntensity, 0.9);
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWet = { value: wetness };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWetWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWetWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWetWorld;\nuniform float uWet;\n${NOISE_GLSL}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        {
          float pm = ${puddles ? 'puddleMask(vWetWorld.xz)' : '0.0'};
          roughnessFactor = mix(roughnessFactor, mix(0.34, 0.05, pm), uWet);
          diffuseColor.rgb *= mix(1.0, mix(0.6, 0.42, pm), uWet);
        }`,
      );
  };
  mat.customProgramCacheKey = () => `wet-${puddles}`;
  mat.needsUpdate = true;
  return mat;
}

/**
 * Planar reflection of the whole scene on a wet track surface (the circuit
 * is flat, so a single mirror plane is exact). Rendered once per frame at a
 * fraction of screen resolution and blended over the asphalt with Fresnel,
 * puddle masking and a little ripple distortion.
 */
export class WetReflection {
  readonly mesh: Reflector;
  private armed = false;

  constructor(trackGeometry: THREE.BufferGeometry, width: number, height: number, wetness: number) {
    // the reflector's mirror normal is its local +z, so lay the track geometry into local xy
    const g = trackGeometry.clone();
    g.rotateX(Math.PI / 2);
    // flatten onto the mirror plane itself; the mesh is lifted just above the asphalt
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, 0);
    g.computeBoundingSphere();
    this.mesh = new Reflector(g, {
      textureWidth: Math.max(64, Math.round(width)),
      textureHeight: Math.max(64, Math.round(height)),
      clipBias: 0.003,
      multisample: 0,
      shader: {
        name: 'WetReflection',
        uniforms: {
          color: { value: null },
          tDiffuse: { value: null },
          textureMatrix: { value: null },
          uWet: { value: wetness },
        },
        vertexShader: /* glsl */ `
          uniform mat4 textureMatrix;
          varying vec4 vUv;
          varying vec3 vWorld;
          void main() {
            vUv = textureMatrix * vec4(position, 1.0);
            vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D tDiffuse;
          uniform float uWet;
          varying vec4 vUv;
          varying vec3 vWorld;
          ${NOISE_GLSL}
          void main() {
            float pm = puddleMask(vWorld.xz);
            vec2 ripple = (vec2(wNoise(vWorld.xz * 2.1), wNoise(vWorld.zx * 2.3)) - 0.5) * mix(0.014, 0.004, pm);
            vec4 uv = vUv;
            uv.xy += ripple * uv.w;
            vec3 refl = texture2DProj(tDiffuse, uv).rgb;
            vec3 v = normalize(cameraPosition - vWorld);
            float fres = 0.04 + 0.96 * pow(1.0 - clamp(v.y, 0.0, 1.0), 5.0);
            float dist = length(cameraPosition - vWorld);
            float a = uWet * mix(0.2, 0.9, pm) * mix(0.3, 1.0, fres) * exp(-dist * 0.0035);
            gl_FragColor = vec4(refl * 0.9, clamp(a, 0.0, 0.92));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      },
    });
    const m = this.mesh.material as THREE.ShaderMaterial;
    m.transparent = true;
    m.depthWrite = false;
    m.polygonOffset = true;
    m.polygonOffsetFactor = -2;
    m.polygonOffsetUnits = -2;
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.034;
    this.mesh.renderOrder = 1;
    this.mesh.name = 'wet-reflection';
    this.mesh.frustumCulled = false;
    // render the mirror view at most once per displayed frame (post passes re-render the scene)
    const render = this.mesh.onBeforeRender;
    this.mesh.onBeforeRender = (...args) => {
      if (!this.armed) return;
      this.armed = false;
      render.apply(this.mesh, args);
    };
  }

  /** Call once per frame before rendering. */
  arm() {
    this.armed = true;
  }

  setSize(width: number, height: number) {
    this.mesh.getRenderTarget().setSize(Math.max(64, Math.round(width)), Math.max(64, Math.round(height)));
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}
