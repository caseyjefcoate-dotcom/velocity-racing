import * as THREE from 'three';

/**
 * Final-image "broadcast camera" pass (High / Ultra), applied after tone
 * mapping: speed-dependent radial blur and lens fringing, sun shafts (Ultra),
 * lens-flare ghosts when the sun is in view and unobstructed, plus the colour
 * grade, vignette and fine film grain. One full-screen pass.
 */
export const CinematicShader = {
  name: 'CinematicShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSpeed: { value: 0 },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
    uSunVis: { value: 0 },
    uSunColor: { value: new THREE.Color(1, 0.95, 0.85) },
    uShafts: { value: 0 },
    uTime: { value: 0 },
    uAspect: { value: 1.6 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeed, uSunVis, uShafts, uTime, uAspect;
    uniform vec2 uSun;
    uniform vec3 uSunColor;
    varying vec2 vUv;
    float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r = length(c * vec2(uAspect, 1.0)) / uAspect * 1.6;

      // speed blur: radial smear toward the edges only, centre stays sharp
      vec3 col = vec3(0.0);
      float amt = uSpeed * smoothstep(0.25, 0.85, r) * 0.03;
      for (int i = 0; i < 8; i++) col += texture2D(tDiffuse, uv - c * amt * float(i) / 7.0).rgb;
      col /= 8.0;

      // lens fringing grows toward the edges and with speed
      float ca = (0.0004 + uSpeed * 0.0014) * r;
      col.r = mix(col.r, texture2D(tDiffuse, uv + c * ca).r, 0.8);
      col.b = mix(col.b, texture2D(tDiffuse, uv - c * ca).b, 0.8);

      if (uSunVis > 0.001) {
        // is the sun disc itself visible (not behind a stand, tree or cloud)?
        float occ = smoothstep(0.72, 0.93, lum(texture2D(tDiffuse, uSun).rgb));
        float vis = uSunVis * occ;
        if (uShafts > 0.5) {
          // god rays: march toward the sun gathering only very bright (sky) pixels
          vec2 d = (uSun - uv) / 24.0;
          vec2 p = uv;
          float acc = 0.0;
          float w = 1.0;
          for (int i = 0; i < 24; i++) {
            p += d;
            acc += max(0.0, lum(texture2D(tDiffuse, p).rgb) - 0.8) * w;
            w *= 0.94;
          }
          col += uSunColor * acc * 0.11 * uSunVis;
        }
        // lens-flare ghosts along the line through the centre
        vec2 axis = vec2(0.5) - uSun;
        vec3 flare = vec3(0.0);
        for (int k = 0; k < 5; k++) {
          float f = 0.35 + float(k) * 0.42;
          vec2 g = uSun + axis * f * 1.4;
          float size = 0.02 + float(k) * 0.012;
          float dist = length((uv - g) * vec2(uAspect, 1.0));
          float ring = smoothstep(size, size * 0.55, dist) * (0.35 + 0.65 * smoothstep(size * 0.4, size, dist));
          vec3 tint = k == 1 ? vec3(0.4, 0.7, 1.0) : k == 3 ? vec3(1.0, 0.55, 0.3) : vec3(0.85, 0.9, 1.0);
          flare += tint * ring * 0.05;
        }
        float halo = smoothstep(0.32, 0.26, abs(length((uv - vec2(0.5)) * vec2(uAspect, 1.0)) - length(axis * vec2(uAspect, 1.0)) * 0.9));
        flare += uSunColor * halo * 0.015;
        col += flare * vis;
      }

      // grade: gentle S-curve and saturation, vignette, film grain
      col = clamp(col, 0.0, 1.0);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.3);
      float l = lum(col);
      col = mix(vec3(l), col, 1.07);
      col *= 1.0 - dot(c, c) * 0.48;
      col += (hash(uv * 811.0 + fract(uTime) * 97.0) - 0.5) * 0.018;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
};
