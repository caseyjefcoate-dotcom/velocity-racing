import * as THREE from 'three';
import type { Track } from './Track';
import type { Theme } from './Themes';
import type { GraphicsConfig } from '../graphics/GraphicsSettings';

/** Deterministic 2D value noise + fbm (CPU side, for terrain and placement). */
function hash(x: number, z: number) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise(x: number, z: number) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz);
  const b = hash(ix + 1, iz);
  const c = hash(ix, iz + 1);
  const d = hash(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}
export function fbm(x: number, z: number, octaves = 4) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    s += a * noise(x * f, z * f);
    norm += a;
    a *= 0.5;
    f *= 2.03;
  }
  return s / norm;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Rolling landscape around the circuit. Flat inside the barriers and around
 * the paddock, rising into banks, dunes or mountain slopes beyond (style from
 * the circuit's theme). Built as frustum-cullable tiles; exposes heightAt()
 * so trees and props sit on the ground.
 */
export class Terrain {
  readonly group = new THREE.Group();
  private heights: Float32Array;
  private cols: number;
  private rows: number;
  private x0: number;
  private z0: number;
  private cell: number;
  private materials: THREE.Material[] = [];

  /** Distance beyond the barriers that stays perfectly flat (paddock, grandstands, run-off). */
  static readonly FLAT = 48;

  constructor(track: Track, theme: Theme, cfg: GraphicsConfig, groundMap: THREE.Texture, groundNormal: THREE.Texture | null = null) {
    this.group.name = 'terrain';
    const t = track;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < t.n; i++) {
      minX = Math.min(minX, t.x[i]);
      maxX = Math.max(maxX, t.x[i]);
      minZ = Math.min(minZ, t.z[i]);
      maxZ = Math.max(maxZ, t.z[i]);
    }
    const pad = 650;
    this.cell = cfg.terrainCell;
    this.x0 = minX - pad;
    this.z0 = minZ - pad;
    this.cols = Math.ceil((maxX - minX + pad * 2) / this.cell) + 1;
    this.rows = Math.ceil((maxZ - minZ + pad * 2) / this.cell) + 1;
    const cols = this.cols;
    const rows = this.rows;
    const cell = this.cell;

    // ---- distance (beyond the barrier) field, stamped from the centreline ----
    const R = 320;
    const far = R;
    const dist = new Float32Array(cols * rows).fill(far);
    const stride = Math.max(1, Math.floor(cell / 2 / t.step));
    const rc = Math.ceil(R / cell);
    for (let i = 0; i < t.n; i += stride) {
      const wall = Math.max(t.wallL[i], t.wallR[i]);
      const ci = Math.round((t.x[i] - this.x0) / cell);
      const cj = Math.round((t.z[i] - this.z0) / cell);
      for (let dj = -rc; dj <= rc; dj++) {
        const j = cj + dj;
        if (j < 0 || j >= rows) continue;
        for (let di = -rc; di <= rc; di++) {
          const k = ci + di;
          if (k < 0 || k >= cols) continue;
          const px = this.x0 + k * cell;
          const pz = this.z0 + j * cell;
          const d = Math.hypot(px - t.x[i], pz - t.z[i]) - wall;
          const idx = j * cols + k;
          if (d < dist[idx]) dist[idx] = d;
        }
      }
    }

    // ---- heights ----
    const amp = 13 * theme.hillHeight;
    const seaZ = t.layout.seaZ;
    const dunes = theme.id === 'desert';
    const heights = new Float32Array(cols * rows);
    const edge = pad * 0.45;
    let maxH = 1;
    for (let j = 0; j < rows; j++) {
      for (let k = 0; k < cols; k++) {
        const px = this.x0 + k * cell;
        const pz = this.z0 + j * cell;
        const d = dist[j * cols + k];
        const rise = smooth(Terrain.FLAT, Terrain.FLAT + 110, d);
        let n = fbm(px * 0.0042 + 3.1, pz * 0.0042 - 7.7, 5);
        if (dunes) n = 0.55 * n + 0.45 * Math.abs(Math.sin(px * 0.011 + fbm(px * 0.003, pz * 0.003, 2) * 6));
        let h = rise * amp * (0.25 + n * 1.25) + Math.max(0, d - 160) * 0.07 * theme.hillHeight * n;
        // taper to zero at the edge of the tiles so the flat far ground meets it
        const ex = Math.min(k * cell, (cols - 1 - k) * cell);
        const ez = Math.min(j * cell, (rows - 1 - j) * cell);
        h *= smooth(0, edge, Math.min(ex, ez));
        if (seaZ !== undefined && pz < seaZ + 6) h = pz < seaZ - 6 ? -3 : 0;
        heights[j * cols + k] = h;
        if (h > maxH) maxH = h;
      }
    }
    this.heights = heights;

    // ---- tiles ----
    const low = new THREE.Color(theme.groundColor);
    const rock = new THREE.Color(theme.hillHigh);
    const snow = theme.snow ? new THREE.Color(theme.snow) : null;
    const tmp = new THREE.Color();
    const mat = applyGroundVariation(new THREE.MeshStandardMaterial({ map: groundMap, color: theme.groundColor, vertexColors: true, roughness: 1, metalness: 0, normalMap: groundNormal }));
    this.materials.push(mat);
    const TILE = 40;
    for (let tj = 0; tj < rows - 1; tj += TILE) {
      for (let ti = 0; ti < cols - 1; ti += TILE) {
        const tc = Math.min(TILE, cols - 1 - ti);
        const tr = Math.min(TILE, rows - 1 - tj);
        const pos = new Float32Array((tc + 1) * (tr + 1) * 3);
        const col = new Float32Array((tc + 1) * (tr + 1) * 3);
        const uv = new Float32Array((tc + 1) * (tr + 1) * 2);
        let v = 0;
        let anyRaised = false;
        for (let j = 0; j <= tr; j++) {
          for (let k = 0; k <= tc; k++) {
            const gi = (tj + j) * cols + (ti + k);
            const px = this.x0 + (ti + k) * cell;
            const pz = this.z0 + (tj + j) * cell;
            const h = heights[gi];
            if (Math.abs(h) > 0.05) anyRaised = true;
            pos[v * 3] = px;
            pos[v * 3 + 1] = h - 0.02;
            pos[v * 3 + 2] = pz;
            uv[v * 2] = px / 7;
            uv[v * 2 + 1] = pz / 7;
            // colour: lush/dry patches, rock on steep or high ground, snow caps
            const hx = heights[Math.min(gi + 1, heights.length - 1)] - heights[Math.max(gi - 1, 0)];
            const hz = heights[Math.min(gi + cols, heights.length - 1)] - heights[Math.max(gi - cols, 0)];
            const slope = Math.hypot(hx, hz) / (2 * cell);
            tmp.copy(low).lerp(rock, Math.min(1, smooth(0.35, 0.8, slope) * 0.85 + smooth(0.55, 0.95, h / maxH) * 0.5));
            if (snow) tmp.lerp(snow, smooth(0.62, 0.8, h / maxH));
            // the material is tinted with the ground colour; vertex colours are a ratio to it,
            // so flat low ground matches the ground plane exactly (no seams)
            col[v * 3] = Math.min(4, tmp.r / Math.max(0.02, low.r));
            col[v * 3 + 1] = Math.min(4, tmp.g / Math.max(0.02, low.g));
            col[v * 3 + 2] = Math.min(4, tmp.b / Math.max(0.02, low.b));
            v++;
          }
        }
        if (!anyRaised) continue; // flat tiles are covered by the ground plane
        const idx: number[] = [];
        for (let j = 0; j < tr; j++) {
          for (let k = 0; k < tc; k++) {
            const a = j * (tc + 1) + k;
            const b = a + 1;
            const c = a + tc + 1;
            const d = c + 1;
            idx.push(a, c, b, b, c, d);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        g.setIndex(idx);
        g.computeVertexNormals();
        g.computeBoundingSphere();
        const m = new THREE.Mesh(g, mat);
        m.receiveShadow = cfg.shadows;
        m.matrixAutoUpdate = false;
        m.name = 'terrain-tile';
        this.group.add(m);
      }
    }
  }

  /** Ground height at a world point (bilinear), 0 outside the terrain. */
  heightAt(x: number, z: number): number {
    const fx = (x - this.x0) / this.cell;
    const fz = (z - this.z0) / this.cell;
    const k = Math.floor(fx);
    const j = Math.floor(fz);
    if (k < 0 || j < 0 || k >= this.cols - 1 || j >= this.rows - 1) return 0;
    const ux = fx - k;
    const uz = fz - j;
    const h = this.heights;
    const c = this.cols;
    const a = h[j * c + k];
    const b = h[j * c + k + 1];
    const d = h[(j + 1) * c + k];
    const e = h[(j + 1) * c + k + 1];
    return (a * (1 - ux) + b * ux) * (1 - uz) + (d * (1 - ux) + e * ux) * uz;
  }

  dispose() {
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
    });
    this.materials.forEach((m) => m.dispose());
  }
}

/**
 * Breaks up large ground areas: low-frequency world-space patches of lusher /
 * drier ground plus fine mottling, so grass never reads as one flat colour.
 */
export function applyGroundVariation<T extends THREE.MeshStandardMaterial>(mat: T): T {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorld;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vGroundWorld;
        float gHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float gNoise(vec2 p) {
          vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(mix(gHash(i), gHash(i + vec2(1, 0)), u.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), u.x), u.y);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          vec2 w = vGroundWorld.xz;
          float big = gNoise(w * 0.006) * 0.6 + gNoise(w * 0.021) * 0.4;
          float fine = gNoise(w * 0.35);
          vec3 drier = diffuseColor.rgb * vec3(1.18, 1.1, 0.82);
          vec3 lusher = diffuseColor.rgb * vec3(0.78, 0.9, 0.8);
          diffuseColor.rgb = mix(lusher, drier, smoothstep(0.3, 0.75, big));
          diffuseColor.rgb *= 0.9 + fine * 0.2;
        }`,
      );
  };
  mat.customProgramCacheKey = () => 'ground-variation';
  mat.needsUpdate = true;
  return mat;
}
