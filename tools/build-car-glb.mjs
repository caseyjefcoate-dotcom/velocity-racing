// Authors the original VELOCITY VF-26 Formula car and writes it as a GLB file.
// The car is modelled in code (lofted monocoque, airfoil wing elements, lathed
// tyres, tubular halo and suspension) and exported to public/models/vf26.glb with
// two levels of detail. Run with: node tools/build-car-glb.mjs
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { writeGLB } from './glb-writer.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outFile = resolve(here, '../public/models/vf26.glb');

// ---------- materials (named so the game can apply liveries) ----------
const MATERIALS = {
  livery_primary: { color: [0.8, 0.8, 0.8], metallic: 0.25, roughness: 0.32 },
  livery_secondary: { color: [0.1, 0.1, 0.1], metallic: 0.25, roughness: 0.35 },
  livery_accent: { color: [0.8, 0.05, 0.05], metallic: 0.25, roughness: 0.3 },
  carbon: { color: [0.035, 0.036, 0.04], metallic: 0.15, roughness: 0.42 },
  dark: { color: [0.008, 0.008, 0.01], metallic: 0.0, roughness: 0.85 },
  tyre: { color: [0.035, 0.035, 0.037], metallic: 0.0, roughness: 0.88 },
  tyre_band: { color: [0.85, 0.08, 0.08], metallic: 0.0, roughness: 0.7 },
  rim: { color: [0.06, 0.06, 0.065], metallic: 0.85, roughness: 0.32 },
  metal: { color: [0.6, 0.6, 0.62], metallic: 1.0, roughness: 0.28 },
  halo: { color: [0.05, 0.05, 0.055], metallic: 0.5, roughness: 0.35 },
  helmet: { color: [0.9, 0.9, 0.9], metallic: 0.2, roughness: 0.25 },
  visor: { color: [0.02, 0.02, 0.03], metallic: 0.9, roughness: 0.08 },
  rain_light: { color: [0.4, 0.0, 0.0], metallic: 0.0, roughness: 0.4, emissive: [1.0, 0.05, 0.05] },
  // detail materials (the game swaps in textured / procedural versions)
  tyre_wall: { color: [0.9, 0.9, 0.9], metallic: 0.0, roughness: 0.8 },
  brake_disc: { color: [0.16, 0.16, 0.17], metallic: 0.7, roughness: 0.55 },
  caliper: { color: [0.85, 0.62, 0.12], metallic: 0.4, roughness: 0.35 },
  mirror: { color: [0.9, 0.9, 0.92], metallic: 1.0, roughness: 0.03 },
  suit: { color: [0.1, 0.1, 0.12], metallic: 0.0, roughness: 0.7 },
  display: { color: [0.02, 0.05, 0.08], metallic: 0.0, roughness: 0.2, emissive: [0.1, 0.45, 0.7] },
  exhaust: { color: [0.32, 0.3, 0.28], metallic: 1.0, roughness: 0.38 },
};

// ---------- geometry helpers ----------
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** Smooth loft through superellipse cross-sections ordered front (+z) to back. */
function loft(sections, { radial = 24, subdiv = 4, capFront = true, capBack = true } = {}) {
  const keys = ['z', 'cx', 'cy', 'hw', 'hh', 'n', 'bottom'];
  const secs = sections.map((s) => ({ cx: 0, n: 2.6, bottom: 1, ...s }));
  const rings = [];
  for (let i = 0; i < secs.length - 1; i++) {
    const p0 = secs[Math.max(0, i - 1)];
    const p1 = secs[i];
    const p2 = secs[i + 1];
    const p3 = secs[Math.min(secs.length - 1, i + 2)];
    const steps = i === secs.length - 2 ? subdiv + 1 : subdiv;
    for (let s = 0; s < steps; s++) {
      const t = s / subdiv;
      const r = {};
      for (const k of keys) r[k] = catmull(p0[k], p1[k], p2[k], p3[k], t);
      rings.push(r);
    }
  }
  const pos = [];
  const uv = [];
  const idx = [];
  const ringPoint = (r, k) => {
    const t = (k / radial) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    const e = 2 / Math.max(1.2, r.n);
    const x = r.cx + r.hw * Math.sign(c) * Math.pow(Math.abs(c), e);
    let y = r.hh * Math.sign(s) * Math.pow(Math.abs(s), e);
    if (y < 0) y *= r.bottom;
    return [x, r.cy + y, r.z];
  };
  rings.forEach((r, i) => {
    for (let k = 0; k < radial; k++) {
      pos.push(...ringPoint(r, k));
      uv.push(k / radial, i / (rings.length - 1));
    }
  });
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < radial; k++) {
      const a = i * radial + k;
      const b = i * radial + ((k + 1) % radial);
      const c = (i + 1) * radial + k;
      const d = (i + 1) * radial + ((k + 1) % radial);
      idx.push(a, c, b, b, c, d);
    }
  }
  const body = new THREE.BufferGeometry();
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  body.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  body.setIndex(idx);
  body.computeVertexNormals();
  const parts = [body];
  const cap = (r, front) => {
    const p = [r.cx, r.cy, r.z];
    const verts = [...p];
    const uvs = [0.5, 0.5];
    const ix = [];
    for (let k = 0; k < radial; k++) {
      verts.push(...ringPoint(r, k));
      uvs.push(0.5 + 0.5 * Math.cos((k / radial) * Math.PI * 2), 0.5 + 0.5 * Math.sin((k / radial) * Math.PI * 2));
    }
    for (let k = 0; k < radial; k++) {
      const a = 1 + k;
      const b = 1 + ((k + 1) % radial);
      if (front) ix.push(0, a, b);
      else ix.push(0, b, a);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(ix);
    g.computeVertexNormals();
    return g;
  };
  return {
    body,
    front: capFront ? cap(rings[0], true) : null,
    back: capBack ? cap(rings[rings.length - 1], false) : null,
    parts,
  };
}

// Maps a 2D shape drawn in the (z, y) side-view plane, extruded across x.
const SIDE_TO_CAR = new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1);
// Maps a 2D shape drawn in the (x, -z) top-view plane, extruded up along y.
const TOP_TO_CAR = new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1);

function sidePlate(pointsZY, thickness, xCenter, curveSegments = 6) {
  const shape = new THREE.Shape(pointsZY.map(([z, y]) => new THREE.Vector2(-z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments });
  g.applyMatrix4(SIDE_TO_CAR);
  g.translate(xCenter - thickness / 2, 0, 0);
  return g;
}

function topPlate(pointsXZ, thickness, y) {
  const shape = new THREE.Shape(pointsXZ.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  g.applyMatrix4(TOP_TO_CAR);
  g.translate(0, y, 0);
  return g;
}

/** Inverted (downforce) airfoil wing element. */
function wingElement({ chord, thickness, span, leZ, y, angleDeg, xCenter = 0, pts = 14 }) {
  const upper = [];
  const lower = [];
  for (let i = 0; i <= pts; i++) {
    const x = (1 - Math.cos((i / pts) * Math.PI)) / 2; // cosine spacing
    const t = 5 * thickness * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
    const camber = -0.06 * 4 * x * (1 - x);
    upper.push(new THREE.Vector2(x * chord, (camber + t) * chord));
    lower.push(new THREE.Vector2(x * chord, (camber - t) * chord));
  }
  const shape = new THREE.Shape([...upper, ...lower.reverse().slice(1)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false });
  g.applyMatrix4(SIDE_TO_CAR); // chord runs to -z, span along +x
  g.rotateX((angleDeg * Math.PI) / 180);
  g.translate(xCenter - span / 2, y, leZ);
  return g;
}

function rod(a, b, radius, radial = 6) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const dir = vb.clone().sub(va);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(radius, radius, len, radial, 1, false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  const mid = va.add(vb).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function tube(points, radius, segs, radial) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  return new THREE.TubeGeometry(curve, segs, radius, radial, false);
}

function mirrorX(g) {
  const m = g.clone();
  m.scale(-1, 1, 1);
  // flip winding to keep outward normals after mirroring
  if (m.index) {
    const a = m.index.array;
    for (let i = 0; i < a.length; i += 3) {
      const t = a[i + 1];
      a[i + 1] = a[i + 2];
      a[i + 2] = t;
    }
  } else {
    const flipAttr = (attr) => {
      const n = attr.itemSize;
      for (let i = 0; i < attr.count; i += 3) {
        for (let k = 0; k < n; k++) {
          const t = attr.array[(i + 1) * n + k];
          attr.array[(i + 1) * n + k] = attr.array[(i + 2) * n + k];
          attr.array[(i + 2) * n + k] = t;
        }
      }
    };
    for (const name of Object.keys(m.attributes)) flipAttr(m.attributes[name]);
  }
  m.computeVertexNormals();
  return m;
}

function normalise(g) {
  let out = g.index ? g.toNonIndexed() : g.clone();
  if (!out.attributes.uv) {
    out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  }
  if (!out.attributes.normal) out.computeVertexNormals();
  for (const k of Object.keys(out.attributes)) {
    if (!['position', 'normal', 'uv'].includes(k)) out.deleteAttribute(k);
  }
  return out;
}

function mergeByMaterial(list) {
  const groups = new Map();
  for (const { m, g } of list) {
    if (!g) continue;
    if (!groups.has(m)) groups.set(m, []);
    groups.get(m).push(normalise(g));
  }
  const prims = [];
  for (const [material, geos] of groups) {
    const merged = mergeVertices(mergeGeometries(geos, false), 1e-5);
    // livery panels: side-projected UVs (u = nose → tail, v = ground → top) so a
    // single side-view livery design paints every car the same way
    if (material === 'livery_primary') {
      const pos = merged.attributes.position;
      const uv = merged.attributes.uv;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, (2.95 - pos.getZ(i)) / 5.45, pos.getY(i) / 1.15);
    }
    prims.push({ material, geometry: merged });
  }
  return prims;
}

// ---------- car definition ----------
const FRONT_AXLE_Z = 1.8;
const REAR_AXLE_Z = -1.6;
const WHEEL_R = 0.36;

function buildBody(detail) {
  const hi = detail === 0;
  const radial = hi ? 28 : 12;
  const subdiv = hi ? 6 : 2;
  const parts = [];
  const add = (m, g) => parts.push({ m, g });
  const both = (m, g) => {
    add(m, g);
    add(m, mirrorX(g));
  };

  // Monocoque + engine cover (one continuous loft)
  const chassis = [
    { z: 2.9, cy: 0.215, hw: 0.075, hh: 0.045, n: 2.4 },
    { z: 2.5, cy: 0.25, hw: 0.13, hh: 0.075, n: 2.6 },
    { z: 2.0, cy: 0.31, hw: 0.18, hh: 0.115, n: 2.8 },
    { z: 1.4, cy: 0.38, hw: 0.245, hh: 0.165, n: 3.0, bottom: 0.9 },
    { z: 0.85, cy: 0.45, hw: 0.31, hh: 0.22, n: 3.2, bottom: 0.85 },
    { z: 0.3, cy: 0.48, hw: 0.37, hh: 0.25, n: 3.4, bottom: 0.85 },
    { z: -0.3, cy: 0.5, hw: 0.39, hh: 0.26, n: 3.4, bottom: 0.85 },
    { z: -0.9, cy: 0.52, hw: 0.33, hh: 0.27, n: 3.0, bottom: 0.85 },
    { z: -1.45, cy: 0.47, hw: 0.22, hh: 0.2, n: 2.8 },
    { z: -1.95, cy: 0.4, hw: 0.12, hh: 0.13, n: 2.6 },
    { z: -2.15, cy: 0.38, hw: 0.08, hh: 0.08, n: 2.4 },
  ];
  const tip = loft(chassis.slice(0, 3), { radial, subdiv, capBack: false });
  add('livery_accent', tip.body);
  add('livery_accent', tip.front);
  const main = loft(chassis.slice(2), { radial, subdiv, capFront: false });
  add('livery_primary', main.body);
  add('carbon', main.back);

  // Nose stripe (accent) riding along the top of the nose
  const stripe = chassis.slice(2, 5).map((s) => ({ z: s.z, cy: s.cy + s.hh - 0.006, hw: 0.045, hh: 0.012, n: 2 }));
  add('livery_accent', loft(stripe, { radial: hi ? 12 : 6, subdiv }).body);

  // Sidepods
  const pod = [
    { z: 0.55, cx: 0.52, cy: 0.37, hw: 0.17, hh: 0.16, n: 3.2 },
    { z: 0.1, cx: 0.55, cy: 0.37, hw: 0.2, hh: 0.17, n: 3.4 },
    { z: -0.55, cx: 0.5, cy: 0.33, hw: 0.17, hh: 0.14, n: 3.0 },
    { z: -1.15, cx: 0.36, cy: 0.27, hw: 0.08, hh: 0.08, n: 2.6 },
  ];
  const sp = loft(pod, { radial, subdiv, capBack: false });
  both('livery_primary', sp.body);
  both('dark', sp.front);
  // Sidepod inlet surround (accent lip)
  both('livery_accent', loft([
    { z: 0.58, cx: 0.52, cy: 0.37, hw: 0.178, hh: 0.168, n: 3.2 },
    { z: 0.5, cx: 0.525, cy: 0.37, hw: 0.183, hh: 0.17, n: 3.2 },
  ], { radial, subdiv: 1, capFront: false, capBack: false }).body);

  // Airbox / roll hoop
  const airbox = loft([
    { z: -0.2, cy: 0.87, hw: 0.1, hh: 0.12, n: 2.6 },
    { z: -0.5, cy: 0.84, hw: 0.115, hh: 0.14, n: 2.8 },
    { z: -0.95, cy: 0.74, hw: 0.09, hh: 0.13, n: 2.6 },
    { z: -1.45, cy: 0.6, hw: 0.05, hh: 0.09, n: 2.4 },
    { z: -1.9, cy: 0.48, hw: 0.03, hh: 0.05, n: 2.2 },
  ], { radial, subdiv, capBack: false });
  add('livery_primary', airbox.body);
  add('dark', airbox.front);

  // Shark fin
  add('livery_accent', sidePlate([[-0.55, 0.96], [-1.9, 0.8], [-1.98, 0.62], [-0.75, 0.76]], 0.012, 0));

  // Cockpit opening + headrest
  const opening = [];
  for (let i = 0; i < 24; i++) {
    const t = (i / 24) * Math.PI * 2;
    opening.push([Math.cos(t) * 0.23, -0.12 + Math.sin(t) * 0.42]);
  }
  add('dark', topPlate(opening, 0.012, 0.725));
  add('livery_primary', loft([
    { z: -0.05, cx: 0.17, cy: 0.76, hw: 0.05, hh: 0.05 },
    { z: -0.35, cx: 0.15, cy: 0.77, hw: 0.06, hh: 0.06 },
  ], { radial: hi ? 10 : 6, subdiv: 2 }).body);
  add('livery_primary', mirrorX(loft([
    { z: -0.05, cx: 0.17, cy: 0.76, hw: 0.05, hh: 0.05 },
    { z: -0.35, cx: 0.15, cy: 0.77, hw: 0.06, hh: 0.06 },
  ], { radial: hi ? 10 : 6, subdiv: 2 }).body));

  // Driver helmet + visor
  const helmet = new THREE.SphereGeometry(0.125, hi ? 24 : 10, hi ? 16 : 8);
  helmet.translate(0, 0.83, -0.14);
  add('helmet', helmet);
  const visor = new THREE.SphereGeometry(0.128, hi ? 24 : 10, 6, Math.PI / 2 - 0.95, 1.9, 1.2, 0.42);
  visor.translate(0, 0.83, -0.14);
  add('visor', visor);

  // Halo
  const tubeSegs = hi ? 24 : 8;
  const tubeRad = hi ? 8 : 4;
  add('halo', tube([[0, 0.7, 0.66], [0, 0.82, 0.52], [0, 0.865, 0.4]], 0.024, tubeSegs / 2, tubeRad));
  const haloSide = tube([[0, 0.865, 0.4], [0.2, 0.865, 0.29], [0.275, 0.855, 0.05], [0.265, 0.81, -0.2], [0.25, 0.73, -0.33]], 0.024, tubeSegs, tubeRad);
  both('halo', haloSide);

  // Mirrors
  const mirror = new THREE.BoxGeometry(0.13, 0.055, 0.04);
  mirror.translate(0.47, 0.76, 0.42);
  both('livery_secondary', mirror);
  both('carbon', rod([0.3, 0.68, 0.45], [0.42, 0.76, 0.42], 0.008, 4));

  // Floor, edge wings, plank, diffuser
  add('carbon', topPlate([
    [0.22, 1.45], [0.5, 0.95], [0.8, 0.62], [0.84, -0.95], [0.6, -1.2], [0.56, -1.75],
    [-0.56, -1.75], [-0.6, -1.2], [-0.84, -0.95], [-0.8, 0.62], [-0.5, 0.95], [-0.22, 1.45],
  ], 0.025, 0.055));
  const ramp = new THREE.BoxGeometry(1.08, 0.015, 0.55);
  ramp.rotateX(-0.36);
  ramp.translate(0, 0.17, -1.98);
  add('carbon', ramp);
  for (const x of [-0.5, -0.25, 0, 0.25, 0.5]) {
    add('carbon', sidePlate([[-1.7, 0.07], [-2.25, 0.07], [-2.25, 0.29], [-1.75, 0.09]], 0.01, x));
  }
  add('carbon', sidePlate([[0.6, 0.07], [-0.9, 0.07], [-0.9, 0.2], [0.4, 0.2]], 0.012, 0.8));
  add('carbon', sidePlate([[0.6, 0.07], [-0.9, 0.07], [-0.9, 0.2], [0.4, 0.2]], 0.012, -0.8));

  // Front wing
  const fw = (o) => add(o.m, wingElement(o));
  fw({ m: 'livery_secondary', chord: 0.3, thickness: 0.1, span: 1.86, leZ: 3.0, y: 0.1, angleDeg: 3 });
  fw({ m: 'livery_secondary', chord: 0.2, thickness: 0.09, span: 1.8, leZ: 2.82, y: 0.165, angleDeg: 16 });
  fw({ m: 'livery_accent', chord: 0.15, thickness: 0.09, span: 1.76, leZ: 2.68, y: 0.235, angleDeg: 30 });
  both('livery_secondary', sidePlate([[3.02, 0.07], [2.52, 0.07], [2.45, 0.34], [2.72, 0.35], [3.02, 0.2]], 0.014, 0.94));
  both('carbon', sidePlate([[2.85, 0.12], [2.62, 0.12], [2.6, 0.24], [2.85, 0.22]], 0.012, 0.08));

  // Rear wing + beam wing + pylon
  add('livery_secondary', wingElement({ chord: 0.32, thickness: 0.11, span: 1.0, leZ: -2.02, y: 0.84, angleDeg: 7 }));
  add('livery_accent', wingElement({ chord: 0.21, thickness: 0.09, span: 1.0, leZ: -2.24, y: 0.95, angleDeg: 32 }));
  add('carbon', wingElement({ chord: 0.18, thickness: 0.1, span: 0.72, leZ: -2.05, y: 0.42, angleDeg: 10 }));
  both('livery_secondary', sidePlate([[-1.98, 1.06], [-2.48, 1.06], [-2.48, 0.52], [-2.18, 0.4], [-1.98, 0.62]], 0.016, 0.515));
  add('carbon', sidePlate([[-2.1, 0.84], [-2.25, 0.84], [-2.2, 0.42], [-2.0, 0.42]], 0.03, 0));

  // Rain light
  const light = new THREE.BoxGeometry(0.12, 0.05, 0.03);
  light.translate(0, 0.35, -2.34);
  add('rain_light', light);

  // Suspension (carbon wishbones, track rods, pushrods)
  const r = 0.013;
  const susp = [
    [[0.16, 0.43, 2.05], [0.66, 0.5, 1.8]], [[0.2, 0.44, 1.55], [0.66, 0.5, 1.8]],
    [[0.14, 0.22, 2.1], [0.68, 0.2, 1.8]], [[0.19, 0.25, 1.5], [0.68, 0.2, 1.8]],
    [[0.16, 0.3, 1.95], [0.66, 0.33, 1.95]], [[0.2, 0.27, 1.72], [0.62, 0.46, 1.82]],
    [[0.16, 0.48, -1.35], [0.6, 0.52, -1.6]], [[0.12, 0.46, -1.85], [0.6, 0.52, -1.6]],
    [[0.17, 0.22, -1.3], [0.62, 0.2, -1.6]], [[0.13, 0.22, -1.9], [0.62, 0.2, -1.6]],
    [[0.15, 0.32, -1.75], [0.6, 0.3, -1.75]],
  ];
  for (const [a, b] of susp) both('carbon', rod(a, b, r, hi ? 6 : 4));

  // ---------- detail pass (aero furniture, cockpit, mechanical parts) ----------
  // Nose pillars joining the nose to the front wing mainplane
  both('carbon', sidePlate([[2.62, 0.13], [2.38, 0.13], [2.3, 0.26], [2.55, 0.26]], 0.014, 0.07));
  // Front wing footplates under each endplate, and a fourth (top) flap element
  both('carbon', topPlate([[0.88, 3.02], [1.0, 3.02], [1.0, 2.5], [0.88, 2.5]], 0.012, 0.065));
  fw({ m: 'livery_secondary', chord: 0.12, thickness: 0.08, span: 1.7, leZ: 2.56, y: 0.3, angleDeg: 42 });
  // Endplate canards
  both('livery_accent', topPlate([[0.95, 2.86], [1.07, 2.8], [1.07, 2.68], [0.95, 2.66]], 0.01, 0.27));

  // Bargeboards / sidepod undercut vanes (carbon) and floor-edge fences
  for (const [z0, h, x] of [[1.12, 0.3, 0.42], [1.02, 0.26, 0.5], [0.92, 0.22, 0.58]]) {
    both('carbon', sidePlate([[z0, 0.07], [z0 - 0.42, 0.07], [z0 - 0.42, h * 0.55], [z0 - 0.05, h]], 0.01, x));
  }
  if (hi) {
    for (const x of [0.62, 0.68, 0.74]) both('carbon', sidePlate([[0.62, 0.07], [0.3, 0.07], [0.32, 0.13], [0.6, 0.11]], 0.008, x));
  }
  // Floor edge wing + strakes along the floor perimeter
  both('carbon', topPlate([[0.8, 0.5], [0.9, 0.42], [0.9, -0.9], [0.84, -0.95]], 0.012, 0.13));

  // Sidepod cooling louvres (dark slats on the top of each sidepod)
  if (hi) {
    for (let k = 0; k < 6; k++) {
      const z = -0.25 - k * 0.09;
      const slat = new THREE.BoxGeometry(0.18, 0.008, 0.035);
      slat.rotateX(-0.5);
      slat.translate(0.5, 0.505 - k * 0.012, z);
      both('dark', slat);
    }
  }

  // Engine cover spine bulge + exhaust
  add('exhaust', new THREE.CylinderGeometry(0.05, 0.055, 0.2, hi ? 16 : 8).rotateX(Math.PI / 2).translate(0, 0.33, -2.24));
  add('dark', new THREE.CylinderGeometry(0.035, 0.035, 0.205, hi ? 12 : 6).rotateX(Math.PI / 2).translate(0, 0.33, -2.245));

  // T-cam pod on top of the airbox, and pitot sensors on the nose
  add('livery_secondary', loft([
    { z: -0.15, cy: 1.0, hw: 0.03, hh: 0.025 },
    { z: -0.32, cy: 1.0, hw: 0.04, hh: 0.035 },
    { z: -0.45, cy: 0.99, hw: 0.03, hh: 0.025 },
  ], { radial: hi ? 12 : 6, subdiv: 2 }).body);
  add('carbon', rod([0, 0.97, -0.3], [0, 1.0, -0.3], 0.008, 4));
  if (hi) add('metal', rod([0, 0.27, 2.9], [0, 0.27, 3.08], 0.006, 5));

  // Rear wing: DRS actuator, swan-neck pylon, endplate louvres
  add('carbon', new THREE.BoxGeometry(0.06, 0.12, 0.08).translate(0, 0.92, -2.2));
  add('carbon', sidePlate([[-2.0, 0.86], [-2.12, 0.9], [-2.18, 0.98], [-2.25, 0.98], [-2.18, 0.86], [-2.06, 0.8]], 0.02, 0.08));
  add('carbon', sidePlate([[-2.0, 0.86], [-2.12, 0.9], [-2.18, 0.98], [-2.25, 0.98], [-2.18, 0.86], [-2.06, 0.8]], 0.02, -0.08));
  if (hi) {
    for (let k = 0; k < 5; k++) {
      const y = 0.58 + k * 0.07;
      const l = new THREE.BoxGeometry(0.02, 0.012, 0.2);
      l.translate(0.53, y, -2.3);
      both('dark', l);
    }
  }

  // Halo fairing (wider aero cover on the central pillar)
  add('halo', loft([
    { z: 0.62, cy: 0.71, hw: 0.03, hh: 0.02 },
    { z: 0.52, cy: 0.81, hw: 0.04, hh: 0.025 },
    { z: 0.42, cy: 0.86, hw: 0.035, hh: 0.02 },
  ], { radial: hi ? 10 : 6, subdiv: 2 }).body);

  // Mirror housings with reflective glass
  if (hi) {
    const glass = new THREE.PlaneGeometry(0.115, 0.04);
    glass.rotateY(Math.PI);
    glass.translate(0.47, 0.76, 0.399);
    both('mirror', glass);
  }

  // Cockpit: steering wheel with display, driver's shoulders and HANS collar
  const wheelRim = new THREE.BoxGeometry(0.26, 0.11, 0.035);
  wheelRim.rotateX(-0.35);
  wheelRim.translate(0, 0.69, 0.28);
  add('carbon', wheelRim);
  if (hi) {
    const screen = new THREE.PlaneGeometry(0.1, 0.045);
    screen.rotateX(-0.35);
    screen.rotateY(Math.PI);
    screen.translate(0, 0.7, 0.26);
    add('display', screen);
    for (const x of [-0.13, 0.13]) add('carbon', new THREE.CylinderGeometry(0.022, 0.022, 0.1, 8).rotateX(-0.35).translate(x, 0.68, 0.285));
  }
  add('suit', loft([
    { z: 0.05, cy: 0.69, hw: 0.17, hh: 0.06 },
    { z: -0.1, cy: 0.71, hw: 0.2, hh: 0.07 },
    { z: -0.22, cy: 0.7, hw: 0.17, hh: 0.06 },
  ], { radial: hi ? 16 : 8, subdiv: 2 }).body);
  add('carbon', new THREE.TorusGeometry(0.11, 0.025, hi ? 8 : 4, hi ? 20 : 8, Math.PI).rotateX(Math.PI / 2).translate(0, 0.76, -0.13));

  return mergeByMaterial(parts);
}

function buildWheel(detail, width) {
  const hi = detail === 0;
  const segs = hi ? 48 : 14;
  const R = WHEEL_R;
  const rimR = 0.235;
  const w = width;
  const c = 0.045;
  // tyre carcass: tread + rounded shoulders + sidewalls down to the bead
  const prof = [new THREE.Vector2(rimR, -w / 2), new THREE.Vector2(R - c, -w / 2)];
  const arc = (cx, cy, a0, a1) => {
    const n = hi ? 6 : 2;
    for (let i = 1; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      prof.push(new THREE.Vector2(cx + Math.cos(a) * c, cy + Math.sin(a) * c));
    }
  };
  arc(R - c, -w / 2 + c, -Math.PI / 2, 0);
  prof.push(new THREE.Vector2(R, w / 2 - c));
  arc(R - c, w / 2 - c, 0, Math.PI / 2);
  prof.push(new THREE.Vector2(rimR, w / 2));
  const tyre = new THREE.LatheGeometry(prof, segs);

  const parts = [{ m: 'tyre', g: tyre }];
  // compound band on both sidewalls
  const ring = (r0, r1, y, outwardPositive) => {
    const pts = outwardPositive ? [new THREE.Vector2(r1, y), new THREE.Vector2(r0, y)] : [new THREE.Vector2(r0, y), new THREE.Vector2(r1, y)];
    return new THREE.LatheGeometry(pts, segs);
  };
  parts.push({ m: 'tyre_band', g: ring(0.272, 0.3, w / 2 + 0.002, true) });
  parts.push({ m: 'tyre_band', g: ring(0.272, 0.3, -w / 2 - 0.002, false) });
  if (hi) {
    // sidewall lettering ring (u = around the tyre, v = radial) — textured in game
    parts.push({ m: 'tyre_wall', g: ring(0.238, 0.27, w / 2 + 0.003, true) });
    parts.push({ m: 'tyre_wall', g: ring(0.238, 0.27, -w / 2 - 0.003, false) });
  }

  // rim barrel (visible through the spokes) and outer lip
  const barrel = new THREE.LatheGeometry(
    [new THREE.Vector2(rimR - 0.004, w / 2 - 0.01), new THREE.Vector2(rimR - 0.012, w / 2 - 0.05), new THREE.Vector2(rimR - 0.012, -w / 2 + 0.05), new THREE.Vector2(rimR - 0.004, -w / 2 + 0.01)].reverse(),
    segs,
  );
  parts.push({ m: 'rim', g: barrel });
  for (const s of [1, -1]) {
    const lipPts = [new THREE.Vector2(rimR + 0.006, s * (w / 2 - 0.002)), new THREE.Vector2(rimR - 0.014, s * (w / 2 - 0.012))];
    if (s < 0) lipPts.reverse();
    parts.push({ m: 'metal', g: new THREE.LatheGeometry(lipPts, segs) });
  }
  // spokes on both faces (10-spoke forged wheel), hub and centre-lock nut
  const spokes = hi ? 10 : 6;
  for (const s of [1, -1]) {
    const face = s * (w / 2 - 0.045);
    for (let k = 0; k < spokes; k++) {
      const a = (k / spokes) * Math.PI * 2;
      // built in the lathe frame (axle = y): radial along x, then spun about the axle
      const sp = new THREE.BoxGeometry(0.17, 0.018, hi ? 0.026 : 0.032);
      sp.translate(0.055 + 0.085, face, 0);
      sp.rotateY(a);
      parts.push({ m: 'rim', g: sp });
    }
    const hub = new THREE.CylinderGeometry(0.065, 0.075, 0.03, hi ? 20 : 8);
    hub.translate(0, face, 0);
    parts.push({ m: 'rim', g: hub });
  }
  const nut = new THREE.CylinderGeometry(0.032, 0.032, w - 0.04, hi ? 6 : 6);
  parts.push({ m: 'metal', g: nut });
  // brake disc spins with the wheel (ventilated carbon-ceramic look)
  const disc = new THREE.CylinderGeometry(0.165, 0.165, 0.032, hi ? 32 : 12, 1, false);
  parts.push({ m: 'brake_disc', g: disc });
  const discHub = new THREE.CylinderGeometry(0.09, 0.09, 0.04, hi ? 16 : 8);
  parts.push({ m: 'dark', g: discHub });

  for (const p of parts) p.g.rotateZ(-Math.PI / 2);
  const out = parts;
  return mergeByMaterial(out);
}

/** Non-spinning parts at each corner: brake caliper and the brake-duct drum. They steer with the front wheels. */
function buildBrake(detail, width, side) {
  const hi = detail === 0;
  const parts = [];
  // caliper wraps the disc at the trailing top edge
  const cal = new THREE.BoxGeometry(0.06, 0.13, 0.07);
  cal.translate(0, 0.0, 0);
  cal.rotateX(-0.6);
  cal.translate(0, 0.13, -0.08);
  parts.push({ m: 'caliper', g: cal });
  // brake duct drum on the inboard side (carbon), open toward the wheel
  const inboard = -side * (width / 2 - 0.02);
  const drum = new THREE.CylinderGeometry(0.2, 0.2, 0.09, hi ? 28 : 10, 1, true);
  drum.rotateZ(Math.PI / 2);
  drum.translate(inboard - side * 0.07, 0, 0);
  parts.push({ m: 'carbon', g: drum });
  const back = new THREE.CircleGeometry(0.2, hi ? 28 : 10);
  back.rotateY((side * Math.PI) / 2);
  back.translate(inboard - side * 0.115, 0, 0);
  parts.push({ m: 'carbon', g: back });
  // the duct scoop at the front of the drum
  const scoop = new THREE.BoxGeometry(0.08, 0.12, 0.12);
  scoop.translate(inboard - side * 0.09, -0.05, 0.2);
  parts.push({ m: 'carbon', g: scoop });
  return mergeByMaterial(parts);
}

function buildCar(detail) {
  const front = buildWheel(detail, 0.3);
  const rear = buildWheel(detail, 0.4);
  const wheel = (name, x, z, prims) => ({ name, translation: [x, WHEEL_R, z], primitives: prims });
  return {
    name: `VF26_LOD${detail}`,
    children: [
      { name: 'body', primitives: buildBody(detail) },
      wheel('wheel_FL', 0.8, FRONT_AXLE_Z, front),
      wheel('wheel_FR', -0.8, FRONT_AXLE_Z, front),
      wheel('wheel_RL', 0.78, REAR_AXLE_Z, rear),
      wheel('wheel_RR', -0.78, REAR_AXLE_Z, rear),
      wheel('brake_FL', 0.8, FRONT_AXLE_Z, buildBrake(detail, 0.3, 1)),
      wheel('brake_FR', -0.8, FRONT_AXLE_Z, buildBrake(detail, 0.3, -1)),
      wheel('brake_RL', 0.78, REAR_AXLE_Z, buildBrake(detail, 0.4, 1)),
      wheel('brake_RR', -0.78, REAR_AXLE_Z, buildBrake(detail, 0.4, -1)),
    ],
  };
}

const glb = writeGLB({ scenes: [buildCar(0), buildCar(1)], materials: MATERIALS });
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, glb);
console.log(`VF-26 car model written: ${outFile} (${(glb.byteLength / 1024).toFixed(0)} KB)`);
