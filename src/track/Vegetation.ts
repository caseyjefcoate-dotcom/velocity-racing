import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FloraKind, Theme } from './Themes';
import type { GraphicsConfig } from '../graphics/GraphicsSettings';
import { fbm } from './Terrain';

type Item = { m: THREE.Matrix4; c: THREE.Color; kind: FloraKind };

const CELL = 300;

/** Deterministic pseudo-random for geometry building. */
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

/** Converts to non-indexed with position/normal/color only, so parts can merge. */
function finalize(g: THREE.BufferGeometry, shade: (x: number, y: number, z: number) => number): THREE.BufferGeometry {
  let out = g.index ? g.toNonIndexed() : g;
  if (!out.attributes.normal) out.computeVertexNormals();
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
  const p = out.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = shade(p.getX(i), p.getY(i), p.getZ(i));
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
  }
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (out !== g) g.dispose();
  return out;
}

function merge(parts: THREE.BufferGeometry[]) {
  if (!parts.length) return new THREE.BufferGeometry();
  const m = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  return m;
}

/** Smooth, noise-displaced blob (leaf clump / rock). */
function blob(radius: number, detail: number, cx: number, cy: number, cz: number, rough: number, seed: number) {
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * 0.9 + seed, v.y * 0.9 + v.z * 0.7 - seed, 3);
    v.multiplyScalar(1 + (n - 0.5) * rough);
    p.setXYZ(i, v.x + cx, v.y + cy, v.z + cz);
  }
  g.computeVertexNormals();
  return g;
}

/**
 * Builds and instances the trees, rocks, shrubs and grass tufts around a
 * circuit. Geometry is authored once per kind (detailed + far LOD) with baked
 * ambient occlusion in vertex colours; instances are chunked into 300 m cells
 * so each cell is frustum-culled and swaps to the cheap LOD in the distance.
 */
export class Vegetation {
  private items: Item[] = [];
  private tufts: THREE.Matrix4[] = [];
  private disposables: { dispose: () => void }[] = [];
  /** Shared clock for the wind-sway shaders (advanced by Scenery.update). */
  readonly windTime = { value: 0 };
  private geos = new Map<string, [THREE.BufferGeometry, THREE.BufferGeometry]>();

  constructor(private cfg: GraphicsConfig, private theme: Theme) {}

  add(kind: FloraKind, m: THREE.Matrix4, c: THREE.Color) {
    this.items.push({ m, c, kind });
  }

  addTuft(m: THREE.Matrix4) {
    this.tufts.push(m);
  }

  /** [trunk-ish, foliage-ish] for a kind at a detail level. */
  private geometry(kind: FloraKind, hi: boolean): [THREE.BufferGeometry, THREE.BufferGeometry] {
    const key = `${kind}|${hi}`;
    const hit = this.geos.get(key);
    if (hit) return hit;
    const r = rng(kind.length * 977 + (hi ? 1 : 2));
    const bark = (_x: number, y: number) => 0.45 + Math.min(0.4, y * 0.06);
    let out: [THREE.BufferGeometry, THREE.BufferGeometry];
    switch (kind) {
      case 'conifer': {
        const trunk = finalize(new THREE.CylinderGeometry(0.16, 0.34, 4.5, hi ? 7 : 5).translate(0, 2.25, 0), bark);
        const tiers = hi ? 6 : 3;
        const parts: THREE.BufferGeometry[] = [];
        for (let k = 0; k < tiers; k++) {
          const f = k / (tiers - 1);
          const rad = 2.9 * (1 - f * 0.86) + 0.25;
          const h = 3.6 * (1 - f * 0.4);
          const y0 = 1.9 + k * (8.2 / tiers);
          const cone = new THREE.ConeGeometry(rad, h, hi ? 10 : 6, 1, false);
          const p = cone.attributes.position;
          for (let i = 0; i < p.count; i++) {
            if (p.getY(i) < -h / 2 + 0.01) {
              // ragged, drooping branch tips
              const s = 0.82 + r() * 0.36;
              p.setXYZ(i, p.getX(i) * s, p.getY(i) - r() * 0.45, p.getZ(i) * s);
            }
          }
          cone.translate(0, y0 + h / 2, 0);
          parts.push(
            finalize(cone, (_x, y) => {
              const t = (y - y0) / h; // 0 at the underside of the tier, 1 at its top
              return 0.38 + 0.62 * Math.min(1, Math.max(0, t)) * (0.72 + 0.28 * f);
            }),
          );
        }
        out = [trunk, merge(parts)];
        break;
      }
      case 'broadleaf': {
        const trunkParts = [
          finalize(new THREE.CylinderGeometry(0.2, 0.4, 5, hi ? 7 : 5).translate(0, 2.5, 0), bark),
          finalize(new THREE.CylinderGeometry(0.08, 0.16, 2.6, 5).rotateZ(0.7).translate(0.8, 4.6, 0), bark),
          finalize(new THREE.CylinderGeometry(0.08, 0.15, 2.4, 5).rotateZ(-0.6).rotateY(2).translate(-0.5, 4.5, 0.6), bark),
        ];
        const blobs = hi ? 6 : 3;
        const parts: THREE.BufferGeometry[] = [];
        const cy = 6.6;
        for (let k = 0; k < blobs; k++) {
          const a = (k / blobs) * Math.PI * 2 + r();
          const d = k === 0 ? 0 : 1.2 + r() * 1.3;
          const rad = k === 0 ? 2.7 : 1.6 + r() * 0.9;
          const y = cy + (k === 0 ? 0.6 : (r() - 0.35) * 2.2);
          const g = blob(rad, hi ? 1 : 0, Math.cos(a) * d, y, Math.sin(a) * d, 0.45, k * 3.7);
          parts.push(
            finalize(g, (x, yy, z) => {
              const up = Math.min(1, Math.max(0, (yy - (cy - 3)) / 6.5));
              const out = Math.min(1, Math.hypot(x, z) / 3.5);
              return 0.32 + 0.68 * up * (0.75 + 0.25 * out);
            }),
          );
        }
        out = [merge(trunkParts), merge(parts)];
        break;
      }
      case 'palm': {
        const segs = 6;
        const trunkParts: THREE.BufferGeometry[] = [];
        for (let k = 0; k < segs; k++) {
          const y = k * 1.55;
          const lean = (k * k) * 0.035;
          trunkParts.push(finalize(new THREE.CylinderGeometry(0.2 - k * 0.012, 0.26 - k * 0.012, 1.6, hi ? 7 : 5).translate(lean, y + 0.8, 0), (_x, yy) => 0.55 + ((yy % 1.55) / 1.55) * 0.35));
        }
        const top = new THREE.Vector3(((segs - 1) ** 2) * 0.035, segs * 1.55, 0);
        const fronds: THREE.BufferGeometry[] = [];
        const n = hi ? 9 : 6;
        for (let k = 0; k < n; k++) {
          const g = new THREE.PlaneGeometry(0.9, 4.2, 1, hi ? 6 : 3);
          const p = g.attributes.position;
          for (let i = 0; i < p.count; i++) {
            const t = (p.getY(i) + 2.1) / 4.2; // 0 at the crown, 1 at the tip
            const w = Math.sin(Math.PI * Math.min(1, t * 1.1)) * (0.4 + 0.6 * (1 - t));
            p.setXYZ(i, p.getX(i) * w, t * 4.2, -t * t * 2.2);
          }
          g.rotateX(-Math.PI / 2 + 0.6);
          g.rotateY((k / n) * Math.PI * 2 + r() * 0.3);
          g.translate(top.x, top.y, top.z);
          fronds.push(finalize(g, (_x, y) => 0.55 + Math.min(0.45, (y - top.y + 2) * 0.15)));
        }
        out = [merge(trunkParts), merge(fronds)];
        break;
      }
      case 'cactus': {
        const s = hi ? 8 : 5;
        const parts = [
          new THREE.CylinderGeometry(0.42, 0.48, 5, s).translate(0, 2.5, 0),
          new THREE.CylinderGeometry(0.28, 0.3, 1.8, s - 2).translate(0.95, 2.6, 0),
          new THREE.CylinderGeometry(0.28, 0.3, 2.2, s - 2).translate(1.25, 3.4, 0),
          new THREE.CylinderGeometry(0.26, 0.28, 1.4, s - 2).translate(-0.85, 3.2, 0),
          new THREE.CylinderGeometry(0.26, 0.28, 1.8, s - 2).translate(-1.1, 3.9, 0),
        ].map((g) => finalize(g, (_x, y) => 0.55 + Math.min(0.45, y * 0.08)));
        out = [new THREE.BufferGeometry(), merge(parts)];
        break;
      }
      case 'rock': {
        const g = blob(2.2, 1, 0, 0.5, 0, 0.6, 2.3);
        g.scale(1.4, 0.75, 1.1);
        out = [new THREE.BufferGeometry(), finalize(g, (_x, y) => 0.5 + Math.min(0.5, Math.max(0, y) * 0.35))];
        break;
      }
      case 'shrub': {
        const parts: THREE.BufferGeometry[] = [];
        for (let k = 0; k < (hi ? 3 : 1); k++) {
          parts.push(finalize(blob(1.1 + r() * 0.4, hi ? 1 : 0, (r() - 0.5) * 1.4, 0.75, (r() - 0.5) * 1.4, 0.5, k * 5.1), (_x, y) => 0.4 + Math.min(0.6, y * 0.35)));
        }
        out = [new THREE.BufferGeometry(), merge(parts)];
        break;
      }
    }
    this.disposables.push(out[0], out[1]);
    this.geos.set(key, out);
    return out;
  }

  private tuftGeometry() {
    const key = 'tuft';
    const hit = this.geos.get(key);
    if (hit) return hit[1];
    const a = new THREE.PlaneGeometry(1.1, 0.55).translate(0, 0.27, 0);
    const b = a.clone().rotateY(Math.PI / 2);
    const g = mergeGeometries([a, b])!;
    a.dispose();
    b.dispose();
    this.geos.set(key, [g, g]);
    this.disposables.push(g);
    return g;
  }

  private tuftTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const r = rng(42);
    for (let i = 0; i < 70; i++) {
      const x = 4 + r() * 120;
      const h = 22 + r() * 40;
      const lean = (r() - 0.5) * 16;
      const g = 70 + r() * 70;
      ctx.strokeStyle = `rgb(${110 + g * 0.5},${160 + g * 0.5},${70 + g * 0.3})`;
      ctx.lineWidth = 1.5 + r() * 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 64);
      ctx.quadraticCurveTo(x + lean * 0.3, 64 - h * 0.6, x + lean, 64 - h);
      ctx.stroke();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    this.disposables.push(t);
    return t;
  }

  /** Creates the instanced, cell-chunked, LOD'd scene graph. */
  build(): THREE.Group {
    const root = new THREE.Group();
    root.name = 'vegetation';
    const flat = this.cfg.name === 'LOW';
    const own = <T extends { dispose: () => void }>(o: T) => {
      this.disposables.push(o);
      return o;
    };
    const trunkMat = own(new THREE.MeshStandardMaterial({ color: '#5a4332', roughness: 1, vertexColors: true }));
    const palmTrunkMat = own(new THREE.MeshStandardMaterial({ color: '#8a6d4a', roughness: 1, vertexColors: true }));
    const leafMat = own(new THREE.MeshStandardMaterial({ roughness: 0.82, vertexColors: true, flatShading: flat, side: THREE.DoubleSide }));
    const castTrees = this.cfg.shadows && this.cfg.shadowMapSize >= 2048;
    const tuftMat = this.tufts.length
      ? own(new THREE.MeshStandardMaterial({ map: this.tuftTexture(), alphaTest: 0.45, side: THREE.DoubleSide, color: new THREE.Color(this.theme.groundColor).lerp(new THREE.Color('#d8dcc8'), 0.12), roughness: 1 }))
      : null;
    if (this.cfg.windSway) {
      applyWind(leafMat, this.windTime, 0.09, 2.5);
      if (tuftMat) applyWind(tuftMat, this.windTime, 0.12, 0);
    }

    const kinds = [...new Set(this.items.map((i) => i.kind))];
    const cells = new Map<string, { items: Item[]; tufts: THREE.Matrix4[] }>();
    const cellOf = (m: THREE.Matrix4) => {
      const e = m.elements;
      const key = `${Math.floor(e[12] / CELL)},${Math.floor(e[14] / CELL)}`;
      let c = cells.get(key);
      if (!c) cells.set(key, (c = { items: [], tufts: [] }));
      return c;
    };
    for (const it of this.items) cellOf(it.m).items.push(it);
    for (const m of this.tufts) cellOf(m).tufts.push(m);

    const inst = (g: THREE.BufferGeometry, mat: THREE.Material, mats: THREE.Matrix4[], colors: THREE.Color[] | null, offset: THREE.Vector3, shadow: boolean) => {
      const mesh = new THREE.InstancedMesh(g, mat, mats.length);
      const tmp = new THREE.Matrix4();
      mats.forEach((m, n) => {
        tmp.copy(m);
        tmp.elements[12] -= offset.x;
        tmp.elements[13] -= offset.y;
        tmp.elements[14] -= offset.z;
        mesh.setMatrixAt(n, tmp);
        if (colors) mesh.setColorAt(n, colors[n]);
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = shadow;
      mesh.receiveShadow = false;
      return mesh;
    };
    const tint = new THREE.Color('#ffffff');
    for (const [key, cell] of cells) {
      const [cx, cz] = key.split(',').map(Number);
      const center = new THREE.Vector3((cx + 0.5) * CELL, 0, (cz + 0.5) * CELL);
      const level = (hi: boolean) => {
        const g = new THREE.Group();
        for (const kind of kinds) {
          const list = cell.items.filter((i) => i.kind === kind);
          if (!list.length) continue;
          const [trunk, foliage] = this.geometry(kind, hi);
          const mats = list.map((i) => i.m);
          if (trunk.attributes.position) g.add(inst(trunk, kind === 'palm' ? palmTrunkMat : trunkMat, mats, null, center, castTrees && hi));
          g.add(inst(foliage, leafMat, mats, list.map((i) => i.c), center, castTrees));
        }
        if (hi && tuftMat && cell.tufts.length) {
          const cols = cell.tufts.map((_, n) => tint.clone().setHSL(0.22 + (n % 7) * 0.01, 0.35, 0.75 + (n % 5) * 0.06));
          const t = inst(this.tuftGeometry(), tuftMat, cell.tufts, cols, center, false);
          g.add(t);
        }
        return g;
      };
      const lod = new THREE.LOD();
      if (flat) lod.addLevel(level(false), 0);
      else {
        lod.addLevel(level(true), 0);
        lod.addLevel(level(false), 240 + this.cfg.sceneryDensity * 220);
      }
      lod.position.copy(center);
      root.add(lod);
    }
    return root;
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.geos.clear();
  }
}

/**
 * Wind sway for instanced foliage: each instance bends with a slow gust plus a
 * faster flutter, phase-shifted by its world position, growing with height
 * above `rootHeight` (trunks stay planted). Pure vertex shader work.
 */
function applyWind(mat: THREE.MeshStandardMaterial, time: { value: number }, strength: number, rootHeight: number) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec3 ip = vec3(0.0);
          #ifdef USE_INSTANCING
            ip = instanceMatrix[3].xyz;
          #endif
          float phase = dot(ip.xz, vec2(0.031, 0.027));
          float bend = max(0.0, position.y - ${rootHeight.toFixed(2)});
          float gust = sin(uWindTime * 0.9 + phase) * 0.6 + sin(uWindTime * 0.37 + phase * 1.7) * 0.4;
          float flutter = sin(uWindTime * 4.3 + phase * 3.0 + position.x * 2.0 + position.z * 1.7) * 0.25;
          float k = ${strength.toFixed(3)} * bend * bend * 0.08;
          transformed.x += (gust + flutter) * k;
          transformed.z += (gust * 0.6 - flutter) * k * 0.7;
        }`,
      );
  };
  mat.customProgramCacheKey = () => `wind-${strength}-${rootHeight}`;
  mat.needsUpdate = true;
}
