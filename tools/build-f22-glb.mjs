// Converts "F1 2022 (free)" by 3dblenderlol (Sketchfab, CC-BY-4.0) into the
// game's rigged car layout: three LODs (F22_LOD0..2), each with a 'body' and
// four wheel pivots (wheel_FL/FR/RL/RR), materials renamed to livery roles,
// side-projected UVs on the livery panels, normalised to face +Z on y = 0.
//
// Usage: node tools/build-f22-glb.mjs path/to/f1_2022_free.glb
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SimplifyModifier } from 'three/examples/jsm/modifiers/SimplifyModifier.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeGLB } from './glb-writer.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const src = process.argv[2];
if (!src) throw new Error('usage: node tools/build-f22-glb.mjs <source.glb>');
const OUT = resolve(here, '../public/models/cars/f22.glb');
const TARGET_LENGTH = 5.3;

// ---- role mapping (decided by colour-coding the parts in the viewer) ----
const BODY_ROLE = {
  Cube_3: 'livery_primary', // monocoque + nose
  Cube009_12: 'livery_primary', // sidepods
  Cube008_13: 'livery_primary', // engine cover + fin
  Cube015_26: 'livery_secondary', // rear wing
  Cube006_10: 'livery_secondary', // front wing
  Cube007_11: 'livery_secondary', // front wing upper elements
  Cube017_28: 'livery_accent', // rear fin / light housing
  Cube005_9: 'halo',
};
// materials that should become accents wherever they appear (yellow trims in the source)
const ACCENT_MATERIALS = new Set(['Material.010', 'Material.013']);
const WHEEL_MATERIAL_ROLE = {
  Material: 'tyre',
  'Material.001': 'tyre_band',
  'Material.002': 'rim',
  'Material.003': 'rim',
  'Material.004': 'metal',
};

const MATERIALS = {
  livery_primary: { color: [0.8, 0.8, 0.8], metallic: 0.25, roughness: 0.32 },
  livery_secondary: { color: [0.1, 0.1, 0.1], metallic: 0.25, roughness: 0.35 },
  livery_accent: { color: [0.8, 0.05, 0.05], metallic: 0.25, roughness: 0.3 },
  halo: { color: [0.05, 0.05, 0.055], metallic: 0.5, roughness: 0.35 },
  carbon: { color: [0.035, 0.036, 0.04], metallic: 0.15, roughness: 0.42 },
  tyre: { color: [0.035, 0.035, 0.037], metallic: 0.0, roughness: 0.88 },
  tyre_band: { color: [0.85, 0.08, 0.08], metallic: 0.0, roughness: 0.7 },
  rim: { color: [0.08, 0.08, 0.085], metallic: 0.85, roughness: 0.3 },
  metal: { color: [0.6, 0.6, 0.62], metallic: 1.0, roughness: 0.28 },
};

// ---- load ----
const buf = readFileSync(src);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
const scene = gltf.scene;
scene.updateMatrixWorld(true);

const WHEEL_PARENTS = new Set(['Cylinder_4', 'Cylinder001_14', 'Cylinder006_35', 'Cylinder007_36']);
const parts = []; // { role, corner|null, geometry (world space) }
scene.traverse((o) => {
  if (!o.isMesh) return;
  const g = o.geometry.clone();
  g.applyMatrix4(o.matrixWorld);
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  const parent = o.parent?.name ?? '';
  const mat = o.material;
  if (WHEEL_PARENTS.has(parent)) {
    parts.push({ role: WHEEL_MATERIAL_ROLE[mat.name] ?? 'rim', wheel: true, geometry: g });
    return;
  }
  let role = BODY_ROLE[parent] ?? null;
  if (ACCENT_MATERIALS.has(mat.name)) role = 'livery_accent';
  if (!role) {
    // keep the original look for everything else (carbon parts, cockpit details)
    const hex = mat.color.getHexString();
    role = hex === '000000' ? 'carbon' : `orig_${hex}`;
    if (!MATERIALS[role]) MATERIALS[role] = { color: mat.color.toArray(), metallic: mat.metalness, roughness: mat.roughness };
  }
  parts.push({ role, wheel: false, geometry: g });
});

// ---- normalise: wheels define the ground, length from the whole car ----
const wheelBox = new THREE.Box3();
for (const p of parts) if (p.wheel) wheelBox.union(new THREE.Box3().setFromBufferAttribute(p.geometry.attributes.position));
const bodyBox = new THREE.Box3();
for (const p of parts) if (!p.wheel && p.role !== 'livery_primary') bodyBox.union(new THREE.Box3().setFromBufferAttribute(p.geometry.attributes.position));
const fullBox = wheelBox.clone().union(bodyBox);
const length = fullBox.max.z - fullBox.min.z;
const scale = TARGET_LENGTH / length;
const cx = (fullBox.min.x + fullBox.max.x) / 2;
const cz = (fullBox.min.z + fullBox.max.z) / 2;
const xf = new THREE.Matrix4().makeScale(scale, scale, scale).multiply(new THREE.Matrix4().makeTranslation(-cx, -wheelBox.min.y, -cz));
for (const p of parts) {
  p.geometry.applyMatrix4(xf);
  p.geometry.computeBoundingBox();
}
const zFront = (fullBox.max.z - cz) * scale;

// Livery panels get side-projected UVs: u = nose → tail, v = ground → top.
function sideUV(g) {
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (zFront - pos.getZ(i)) / TARGET_LENGTH;
    uv[i * 2 + 1] = pos.getY(i) / 1.15;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
for (const p of parts) if (p.role === 'livery_primary') sideUV(p.geometry);

// wheel corners from part centres
for (const p of parts) {
  if (!p.wheel) continue;
  const c = p.geometry.boundingBox.getCenter(new THREE.Vector3());
  p.corner = (c.z > 0 ? 'F' : 'R') + (c.x > 0 ? 'L' : 'R');
}
const cornerCentre = {};
for (const key of ['FL', 'FR', 'RL', 'RR']) {
  const b = new THREE.Box3();
  for (const p of parts) if (p.corner === key) b.union(p.geometry.boundingBox);
  cornerCentre[key] = b.getCenter(new THREE.Vector3());
}

// ---- simplification ----
const simplifier = new SimplifyModifier();
function triCount(g) {
  return (g.index ? g.index.count : g.attributes.position.count) / 3;
}
function simplify(g, ratio, minTris = 16) {
  const tris = triCount(g);
  if (ratio >= 0.999 || tris <= minTris * 2) return g;
  const welded = mergeVertices(g.index ? g : g, 1e-5);
  const verts = welded.attributes.position.count;
  const remove = Math.floor(verts * (1 - ratio));
  if (remove < 4) return welded;
  try {
    const out = simplifier.modify(welded, remove);
    return triCount(out) >= 4 ? out : welded;
  } catch {
    return welded;
  }
}
function prep(g, role) {
  let out = g.index ? g.toNonIndexed() : g.clone();
  for (const k of Object.keys(out.attributes)) if (!['position', 'normal', 'uv'].includes(k)) out.deleteAttribute(k);
  if (role === 'livery_primary') sideUV(out);
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  // keep the source's own (smooth) normals so shared vertices can be welded again
  if (!out.attributes.normal) out.computeVertexNormals();
  return out;
}
function merge(list) {
  const groups = new Map();
  for (const { role, g } of list) {
    if (!groups.has(role)) groups.set(role, []);
    groups.get(role).push(prep(g, role));
  }
  return [...groups].map(([material, geos]) => ({ material, geometry: mergeVertices(mergeGeometries(geos, false), 1e-5) }));
}

// ratios per LOD: [body, tyre, other wheel parts]
const LODS = [
  { name: 'F22_LOD0', body: 0.55, tyre: 0.5, wheelParts: 0.8 },
  { name: 'F22_LOD1', body: 0.32, tyre: 0.15, wheelParts: 0.3 },
  { name: 'F22_LOD2', body: 0.09, tyre: 0.03, wheelParts: 0.06 },
];

const roots = [];
let total = [];
for (const lod of LODS) {
  const t0 = Date.now();
  const body = [];
  const wheels = { FL: [], FR: [], RL: [], RR: [] };
  for (const p of parts) {
    if (p.wheel) {
      const ratio = p.role === 'tyre' ? lod.tyre : lod.wheelParts;
      const g = simplify(p.geometry, ratio).clone();
      const c = cornerCentre[p.corner];
      g.translate(-c.x, -c.y, -c.z);
      wheels[p.corner].push({ role: p.role, g });
    } else {
      body.push({ role: p.role, g: simplify(p.geometry, lod.body) });
    }
  }
  const bodyPrims = merge(body);
  const tris = bodyPrims.reduce((s, p) => s + triCount(p.geometry), 0);
  const node = {
    name: lod.name,
    children: [
      { name: 'body', primitives: bodyPrims },
      ...['FL', 'FR', 'RL', 'RR'].map((k) => ({ name: `wheel_${k}`, translation: cornerCentre[k].toArray(), primitives: merge(wheels[k]) })),
    ],
  };
  const wheelTris = node.children.slice(1).reduce((s, c) => s + c.primitives.reduce((a, p) => a + triCount(p.geometry), 0), 0);
  total.push(`${lod.name}: ${Math.round(tris + wheelTris)} tris (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  roots.push(node);
}

const glb = writeGLB({ scenes: roots, materials: MATERIALS });
writeFileSync(OUT, glb);
console.log(total.join('\n'));
console.log(`length ${TARGET_LENGTH} m, wheel centres`, Object.fromEntries(Object.entries(cornerCentre).map(([k, v]) => [k, v.toArray().map((n) => +n.toFixed(3))])));
console.log(`wrote ${OUT} (${(glb.byteLength / 1024 / 1024).toFixed(2)} MB)`);
