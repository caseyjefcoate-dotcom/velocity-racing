import * as THREE from 'three';
import type { LightingProfile } from './Weather';

/**
 * Procedural sky: zenith → horizon gradient, sun disc with Mie glow and a
 * drifting fbm cloud layer whose cover follows the weather. One draw call;
 * the octave count scales with the graphics preset.
 */
export class SkyDome {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;

  constructor(profile: LightingProfile, sunDir: THREE.Vector3, octaves: number, radius = 1000) {
    this.material = new THREE.ShaderMaterial({
      name: 'SkyDome',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      defines: { OCTAVES: Math.max(1, Math.min(6, octaves)) },
      uniforms: {
        uSunDir: { value: sunDir.clone().normalize() },
        uZenith: { value: new THREE.Color(profile.zenith) },
        uHorizon: { value: new THREE.Color(profile.horizon) },
        uGround: { value: new THREE.Color(profile.fog).multiplyScalar(0.8) },
        uSun: { value: new THREE.Color(profile.sunColor).multiplyScalar(Math.max(0.35, profile.sunIntensity / 3.2)) },
        uCover: { value: profile.cloudCover },
        uCloudBright: { value: new THREE.Color(profile.cloudBright) },
        uCloudDark: { value: new THREE.Color(profile.cloudDark) },
        uSunVis: { value: THREE.MathUtils.clamp(1.15 - profile.cloudCover, 0, 1) },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
          vec4 p = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
          gl_Position = vec4(p.xy, p.w * 0.99999, p.w); // always at the far plane
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uSunDir, uZenith, uHorizon, uGround, uSun, uCloudBright, uCloudDark;
        uniform float uCover, uTime, uSunVis;
        varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
        }
        float fbm(vec2 p) {
          float s = 0.0; float a = 0.5;
          for (int i = 0; i < OCTAVES; i++) { s += a * noise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
          return s / (1.0 - pow(0.5, float(OCTAVES)));
        }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.42));
          // below the horizon fade into the haze colour (hidden by terrain anyway)
          col = mix(col, uGround, smoothstep(0.0, -0.08, h));
          float mu = max(dot(d, uSunDir), 0.0);
          // Mie glow around the sun and a warm horizon band toward it
          vec3 glow = uSun * (pow(mu, 8.0) * 0.32 + pow(mu, 64.0) * 0.6) * uSunVis;
          col += glow;
          col += uSun * pow(1.0 - abs(h), 6.0) * pow(mu, 3.0) * 0.18 * uSunVis;
          // clouds on a plane above the camera
          if (h > 0.0) {
            vec2 uv = d.xz / (h + 0.12) * 1.35 + vec2(uTime * 0.004, uTime * 0.0015);
            float n = fbm(uv);
            float c = smoothstep(1.0 - uCover - 0.12, 1.0 - uCover + 0.32, n);
            c *= smoothstep(0.0, 0.18, h) * (0.55 + 0.45 * smoothstep(0.0, 0.6, h)) + (1.0 - smoothstep(0.0, 0.18, h)) * uCover * 0.85;
            float shade = clamp(fbm(uv * 1.7 + 4.0) * 1.2 - 0.1, 0.0, 1.0);
            vec3 cloud = mix(uCloudDark, uCloudBright, shade);
            cloud += uSun * pow(mu, 6.0) * 0.35 * uSunVis; // silver lining toward the sun
            col = mix(col, cloud, clamp(c, 0.0, 1.0));
          }
          // sun disc (behind clouds when covered)
          float disc = smoothstep(0.99994, 0.99998, mu) * uSunVis;
          col += uSun * disc * 12.0;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), this.material);
    this.mesh.name = 'sky';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
  }

  update(time: number, center: THREE.Vector3) {
    this.material.uniforms.uTime.value = time;
    this.mesh.position.copy(center);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
