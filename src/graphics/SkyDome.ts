import * as THREE from 'three';
import type { LightingProfile } from './Weather';

/**
 * Procedural sky with layered clouds, in one draw call:
 *  - atmosphere: zenith → horizon gradient, Mie glow and a warm horizon band toward the sun
 *  - cumulus: domain-warped fbm on a plane, self-shadowed by sampling toward the sun,
 *    so clouds get dark bases, bright sunlit tops and silver edges
 *  - cirrus: thin, stretched high streaks (clear / cloudy skies)
 *  - overcast: the cumulus layer closes into a textured stratus deck
 * QUALITY scales octaves and lighting samples with the graphics preset.
 */
export class SkyDome {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;

  constructor(profile: LightingProfile, sunDir: THREE.Vector3, quality: number, radius = 1000) {
    const q = Math.max(1, Math.min(6, quality));
    this.material = new THREE.ShaderMaterial({
      name: 'SkyDome',
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      defines: { OCTAVES: q, LIGHT_STEPS: q >= 5 ? 3 : q >= 4 ? 2 : 1 },
      uniforms: {
        uSunDir: { value: sunDir.clone().normalize() },
        uZenith: { value: new THREE.Color(profile.zenith) },
        uHorizon: { value: new THREE.Color(profile.horizon) },
        uGround: { value: new THREE.Color(profile.fog).multiplyScalar(0.8) },
        uSun: { value: new THREE.Color(profile.sunColor).multiplyScalar(Math.max(profile.floodlights ? 0.12 : 0.3, profile.sunIntensity / 3.2)) },
        uCover: { value: profile.cloudCover },
        uCloudBright: { value: new THREE.Color(profile.cloudBright) },
        uCloudDark: { value: new THREE.Color(profile.cloudDark) },
        uSunVis: { value: THREE.MathUtils.clamp(1.15 - profile.cloudCover, 0, 1) },
        uCirrus: { value: profile.cloudCover < 0.8 ? (profile.floodlights ? 0.35 : 1) : 0 },
        // how quickly the horizon colour gives way to the zenith (dusk skies deepen fast)
        uHorizonPow: { value: profile.floodlights ? 0.22 : 0.42 },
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
        uniform float uCover, uTime, uSunVis, uCirrus, uHorizonPow;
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
        // cumulus density at a cloud-plane coordinate (0 = clear sky, 1 = thick)
        float gThick = 0.0; // raw noise of the last density() call, used to texture overcast decks
        float density(vec2 uv) {
          #if OCTAVES > 2
            vec2 w = vec2(fbm(uv * 0.5 + 3.1), fbm(uv * 0.5 - 7.4)) - 0.5;
            float n = fbm(uv + w * 0.9);
          #else
            float n = fbm(uv); // Low: no domain warp
          #endif
          gThick = n;
          float lo = 1.0 - uCover - 0.1;
          return smoothstep(lo, lo + 0.38, n);
        }
        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          float mu = max(dot(d, uSunDir), 0.0);

          // ---- atmosphere ----
          vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), uHorizonPow));
          col = mix(col, uGround, smoothstep(0.0, -0.08, h));
          col += uSun * (pow(mu, 8.0) * 0.3 + pow(mu, 64.0) * 0.55) * uSunVis;
          col += uSun * pow(1.0 - abs(h), 6.0) * pow(mu, 3.0) * 0.18 * uSunVis;

          if (h > 0.0) {
            float horizonFade = smoothstep(0.0, 0.16, h);
            // ---- cirrus: high, thin, stretched streaks ----
            vec2 cuv = d.xz / (h + 0.25) * 0.9 + vec2(uTime * 0.002, 0.0);
            float ci = fbm(vec2(cuv.x * 0.45, cuv.y * 2.4) + 11.0);
            ci = smoothstep(0.58, 0.82, ci) * uCirrus * horizonFade * 0.45;
            col = mix(col, mix(uCloudBright, uSun * 1.4 + uCloudBright * 0.4, pow(mu, 4.0) * 0.6), ci);

            // ---- cumulus / stratus layer ----
            vec2 uv = d.xz / (h + 0.1) * 1.25 + vec2(uTime * 0.0045, uTime * 0.0016);
            float dens = density(uv);
            float thick = gThick;
            if (dens > 0.001) {
              // light march toward the sun: thicker cloud in that direction = darker here
              #if OCTAVES > 2
                vec2 toSun = normalize(uSunDir.xz + 1e-4) * 0.09;
                float occl = 0.0;
                for (int i = 1; i <= LIGHT_STEPS; i++) occl += density(uv + toSun * float(i));
                occl /= float(LIGHT_STEPS);
                float lit = exp(-occl * 2.2);
              #else
                float lit = 1.0 - dens * 0.45; // Low: cheap thickness shading
              #endif
              // dark, flat-ish bases where the cloud is thick
              float base = smoothstep(0.35, 1.0, dens);
              vec3 cloud = mix(uCloudBright, uCloudDark, base * 0.75);
              cloud = mix(cloud * 0.72, cloud, lit);
              // overcast decks: billows and thinner bright patches from the raw noise,
              // so a full cloud cover still has depth instead of a flat grey sheet
              float deck = smoothstep(0.7, 1.0, uCover);
              float billow = smoothstep(0.25, 0.85, thick);
              vec3 deckCol = mix(uCloudBright * 1.08, uCloudDark * 0.85, billow);
              deckCol += uSun * pow(mu, 3.0) * (1.0 - billow) * 0.25;
              cloud = mix(cloud, deckCol, deck);
              cloud += uSun * pow(mu, 5.0) * (1.0 - dens) * 0.9 * uSunVis; // silver lining
              cloud += uSun * lit * 0.12 * uSunVis;
              float alpha = clamp(dens * 1.25, 0.0, 1.0) * mix(uCover * 0.9, 1.0, horizonFade);
              // distant clouds melt into the haze
              cloud = mix(uHorizon, cloud, smoothstep(0.0, 0.25, h) * 0.75 + 0.25);
              col = mix(col, cloud, alpha);
            }
          }
          // sun disc (hidden by thick cloud via uSunVis)
          col += uSun * smoothstep(0.99994, 0.99998, mu) * uSunVis * 12.0;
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
