// Prints the parts of a GLB car (world-space bounds, material, colour, triangles).
// Usage: node tools/inspect-model.mjs path/to/model.glb
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { readFileSync } from 'node:fs';

const file = process.argv[2];
const buf = readFileSync(file);
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
const scene = gltf.scene;
scene.updateMatrixWorld(true);
const all = new THREE.Box3().setFromObject(scene);
console.log('scene bounds', all.min.toArray().map((v) => v.toFixed(2)), all.max.toArray().map((v) => v.toFixed(2)));
const rows = [];
scene.traverse((o) => {
  if (!o.isMesh) return;
  const b = new THREE.Box3().setFromObject(o);
  const c = b.getCenter(new THREE.Vector3());
  const s = b.getSize(new THREE.Vector3());
  const tris = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
  const m = o.material;
  rows.push({
    name: `${o.parent?.name}/${o.name}`,
    mat: m.name,
    color: '#' + m.color.getHexString(),
    metal: m.metalness.toFixed(2),
    rough: m.roughness.toFixed(2),
    uv: !!o.geometry.attributes.uv,
    tris: Math.round(tris),
    center: c.toArray().map((v) => v.toFixed(2)).join(','),
    size: s.toArray().map((v) => v.toFixed(2)).join(','),
  });
});
rows.sort((a, b) => b.tris - a.tris);
for (const r of rows) console.log(JSON.stringify(r));
