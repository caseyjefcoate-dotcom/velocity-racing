import * as THREE from 'three';
import { gltfLoader } from './Loaders';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GraphicsConfig } from '../graphics/GraphicsSettings';
import type { Livery } from './Liveries';
import type { CarPhysics } from '../vehicle/CarPhysics';
import { getCar, type CarDef, type LiverySlot } from '../vehicle/CarCatalog';
import { decalTexture, liveryTexture, type DecalKind } from './LiveryPainter';
import { applyCarbonWeave, tyreWallTexture } from '../graphics/CarMaterials';

const BASE = import.meta.env.BASE_URL;
const VF26_URL = `${BASE}models/vf26.glb`;

const fileCache = new Map<string, Promise<THREE.Group>>();

function loadGlb(url: string): Promise<THREE.Group> {
  let p = fileCache.get(url);
  if (!p) {
    p = gltfLoader().loadAsync(url).then((g) => g.scene);
    fileCache.set(url, p);
  }
  return p;
}

/** Loads (once) and caches the procedural VF-26 GLB. */
export function loadCarAsset(): Promise<THREE.Group> {
  return loadGlb(VF26_URL);
}

function findNode(root: THREE.Object3D, base: string): THREE.Object3D {
  const re = new RegExp(`^${base}(_\\d+)?$`);
  for (const child of root.children) if (re.test(child.name)) return child;
  throw new Error(`Car asset node not found: ${base}`);
}

function findOptional(root: THREE.Object3D, base: string): THREE.Object3D | null {
  const re = new RegExp(`^${base}(_\\d+)?$`);
  for (const child of root.children) if (re.test(child.name)) return child;
  return null;
}

interface WheelSet {
  fl: THREE.Object3D;
  fr: THREE.Object3D;
  rl: THREE.Object3D;
  rr: THREE.Object3D;
  body: THREE.Object3D;
  /** Optional non-spinning brake assemblies (caliper + duct) that steer with the wheel. */
  brakes: (THREE.Object3D | null)[];
  /** Corrects spin speed for wheels that aren't the physics radius. */
  spinScale: number;
}

/** A normalised, ready-to-clone imported car. Shared by every instance. */
interface Template {
  root: THREE.Group;
  radius: number;
}

const templates = new Map<string, Template>();
const templateLoads = new Map<string, Promise<void>>();

const WHEEL_RE = /wheel|tyre|tire|rim|hub/i;

function nameChain(o: THREE.Object3D, stop: THREE.Object3D) {
  let s = '';
  for (let n: THREE.Object3D | null = o; n && n !== stop; n = n.parent) s += ' ' + n.name;
  return s;
}

/**
 * Turns an arbitrary imported car into the layout the game expects:
 * facing +Z, scaled to real length, sitting on y = 0, with a 'body' group and
 * four wheel pivots (wheel_FL / FR / RL / RR) that can spin and steer.
 */
function buildTemplate(scene: THREE.Group, def: CarDef): Template {
  if (def.model.kind !== 'glb') throw new Error('not an imported car');
  const src = def.model.node ? scene.getObjectByName(def.model.node) : scene;
  if (!src) throw new Error(`Node ${def.model.node} not found in ${def.model.url}`);
  const model = src.clone(true);
  model.position.set(0, 0, 0);

  const holder = new THREE.Group();
  holder.add(model);
  holder.updateMatrixWorld(true);

  // forward direction: from parts named "rear" toward parts named "front"
  const centerOf = (re: RegExp) => {
    const box = new THREE.Box3();
    let found = false;
    model.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && re.test(nameChain(o, holder))) {
        box.expandByObject(o);
        found = true;
      }
    });
    return found ? box.getCenter(new THREE.Vector3()) : null;
  };
  const front = centerOf(/front/i);
  const rear = centerOf(/rear/i);
  let yaw = 0;
  if (front && rear) yaw = Math.atan2(front.x - rear.x, front.z - rear.z);
  else {
    const b = new THREE.Box3().setFromObject(holder);
    if (b.max.x - b.min.x > b.max.z - b.min.z) yaw = Math.PI / 2;
  }
  holder.rotation.y = -yaw;
  holder.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(holder);
  const scale = def.model.length / Math.max(0.1, box.max.z - box.min.z);
  holder.scale.setScalar(scale);
  holder.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(holder);
  const c = box.getCenter(new THREE.Vector3());
  holder.position.set(-c.x, -box.min.y, -c.z);

  const body = new THREE.Group();
  body.name = 'body';
  body.add(holder);
  const root = new THREE.Group();
  root.add(body);
  root.updateMatrixWorld(true);

  // wheels: collect wheel meshes and group them by corner under fresh pivots
  const corners: Record<string, THREE.Mesh[]> = { FL: [], FR: [], RL: [], RR: [] };
  const wheelMeshes: THREE.Mesh[] = [];
  holder.traverse((o) => {
    const m = o as THREE.Mesh;
    const chain = nameChain(m, holder);
    // "steering wheel" is part of the body, not a road wheel
    if (m.isMesh && WHEEL_RE.test(chain) && !/steer/i.test(chain)) wheelMeshes.push(m);
  });
  for (const m of wheelMeshes) {
    const p = new THREE.Box3().setFromObject(m).getCenter(new THREE.Vector3());
    const key = (p.z > 0 ? 'F' : 'R') + (p.x > 0 ? 'L' : 'R');
    corners[key].push(m);
  }
  let radius = 0.33;
  const radii: number[] = [];
  for (const key of ['FL', 'FR', 'RL', 'RR']) {
    const pivot = new THREE.Group();
    pivot.name = `wheel_${key}`;
    const meshes = corners[key];
    if (meshes.length) {
      const wb = new THREE.Box3();
      for (const m of meshes) wb.expandByObject(m);
      wb.getCenter(pivot.position);
      radii.push((wb.max.y - wb.min.y) / 2);
      root.add(pivot);
      pivot.updateMatrixWorld(true);
      for (const m of meshes) pivot.attach(m);
    } else {
      pivot.position.set(key[1] === 'L' ? 0.7 : -0.7, 0.33, key[0] === 'F' ? 1.6 : -1.6);
      root.add(pivot);
    }
  }
  if (radii.length) radius = radii.reduce((a, b) => a + b, 0) / radii.length;

  // tag each mesh with the livery slot its paint belongs to
  const rules = def.model.paint.map((r) => ({ re: new RegExp(r.match, 'i'), slot: r.slot }));
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const matName = (Array.isArray(m.material) ? m.material[0] : m.material).name ?? '';
    const chain = nameChain(m, root);
    const rule = rules.find((r) => r.re.test(matName)) ?? rules.find((r) => r.re.test(chain));
    m.userData.slot = rule ? rule.slot : null;
  });
  return { root, radius };
}

/** Loaded rigged car files, by car id. */
const riggedAssets = new Map<string, THREE.Group>();

/** Makes sure the models for these cars are loaded and prepared. */
export function prepareCars(carIds: string[]): Promise<void> {
  const jobs = [...new Set(carIds)].map((id) => {
    const def = getCar(id);
    if (def.model.kind === 'rigged') {
      if (riggedAssets.has(def.id)) return Promise.resolve();
      const url = def.id === 'vf26' ? VF26_URL : `${BASE}${def.model.url}`;
      return loadGlb(url).then((scene) => {
        riggedAssets.set(def.id, scene);
      });
    }
    if (templates.has(def.id)) return Promise.resolve();
    let job = templateLoads.get(def.id);
    if (!job) {
      const model = def.model;
      job = loadGlb(`${BASE}${model.url}`).then((scene) => {
        templates.set(def.id, buildTemplate(scene, def));
      });
      templateLoads.set(def.id, job);
    }
    return job;
  });
  return Promise.all(jobs).then(() => undefined);
}

function slotColor(l: Livery, slot: LiverySlot | null | undefined) {
  if (!slot) return null;
  return slot === 'primary' ? l.primary : slot === 'secondary' ? l.secondary : slot === 'accent' ? l.accent : l.helmet;
}

/**
 * Builds car visuals. Geometry is shared between every car; materials are
 * cached per car + livery. Material quality follows the graphics preset.
 */
export class CarFactory {
  private materialCache = new Map<string, Map<string, THREE.Material>>();
  private importedMats = new Map<string, THREE.Material>();
  private decalMats = new Map<string, THREE.MeshStandardMaterial>();
  private decalGeo = new THREE.PlaneGeometry(1, 0.25);
  private numberGeo = new THREE.PlaneGeometry(1, 0.5);
  private blobGeo = new THREE.PlaneGeometry(2.3, 5.6).rotateX(-Math.PI / 2);
  private blobMat: THREE.MeshBasicMaterial;

  constructor(vf26: THREE.Group, private cfg: GraphicsConfig, blobTexture: THREE.Texture, private envMap: THREE.Texture | null = null) {
    riggedAssets.set('vf26', vf26);
    const contactOnly = cfg.blobShadows || !cfg.shadows;
    this.blobMat = new THREE.MeshBasicMaterial({ map: blobTexture, transparent: true, depthWrite: false, opacity: contactOnly ? 0.8 : 0.55 });
  }

  private paintMaterial(src: THREE.MeshStandardMaterial, color: string | null, painted: boolean, map: THREE.Texture | null = null, detail = true) {
    let m: THREE.MeshStandardMaterial;
    if (this.cfg.physicalCarPaint && painted) {
      // automotive paint: tinted base under a glossy clear lacquer
      m = new THREE.MeshPhysicalMaterial({
        color: src.color,
        metalness: Math.min(0.45, src.metalness + 0.1),
        roughness: 0.42,
        clearcoat: 1,
        clearcoatRoughness: this.cfg.name === 'ULTRA' ? 0.025 : 0.05,
        envMapIntensity: 1.15,
      });
    } else {
      m = src.clone();
    }
    if (color) m.color.set(color);
    if (map) {
      // the livery texture carries the colours; keep the material white so it isn't tinted
      m.map = map;
      m.color.set('#ffffff');
    }
    if (!this.cfg.envReflections) m.envMapIntensity = 0;
    else if (this.envMap) m.envMap = this.envMap; // live reflection probe around the player
    m.name = src.name;
    if (detail) this.detailMaterial(m);
    return m;
  }

  /** Physically plausible settings for the non-painted car parts, by material role. */
  private detailMaterial(m: THREE.MeshStandardMaterial) {
    const hq = this.cfg.physicalCarPaint;
    switch (m.name) {
      case 'carbon':
        m.color.set('#17181b');
        m.metalness = 0.25;
        m.roughness = hq ? 0.32 : 0.45;
        if (hq) applyCarbonWeave(m);
        break;
      case 'tyre':
        m.color.set('#1b1b1d');
        m.metalness = 0;
        m.roughness = 0.9;
        if (this.cfg.envReflections) m.envMapIntensity = 0.35;
        break;
      case 'tyre_wall':
        m.map = tyreWallTexture();
        m.color.set('#e9e9e9');
        m.alphaTest = 0.45;
        m.transparent = false;
        m.roughness = 0.85;
        break;
      case 'rim':
        m.color.set('#26282d');
        m.metalness = 0.92;
        m.roughness = 0.3;
        break;
      case 'metal':
        m.metalness = 1;
        m.roughness = 0.22;
        break;
      case 'brake_disc':
        m.emissive = new THREE.Color('#ff4a0a');
        m.emissiveIntensity = 0;
        break;
      case 'mirror':
        m.metalness = 1;
        m.roughness = 0.02;
        if (this.cfg.envReflections) m.envMapIntensity = 1.4;
        break;
    }
  }

  /** Materials for a rigged car in a livery: livery roles recoloured, primary panels textured. */
  private riggedMaterials(carId: string, asset: THREE.Group, livery: Livery): Map<string, THREE.Material> {
    const key = `${carId}|${livery.id}`;
    const cached = this.materialCache.get(key);
    if (cached) return cached;
    const map = new Map<string, THREE.Material>();
    const colors: Record<string, string> = {
      livery_primary: livery.primary,
      livery_secondary: livery.secondary,
      livery_accent: livery.accent,
      helmet: livery.helmet,
      tyre_band: livery.tyreBand,
      halo: livery.halo,
    };
    const paint = ['livery_primary', 'livery_secondary', 'livery_accent', 'helmet'];
    const tex = liveryTexture(livery, Math.min(8, this.cfg.anisotropy), this.cfg.textureSize >= 1024 ? 2 : 1);
    asset.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = mesh.material as THREE.MeshStandardMaterial;
      if (map.has(src.name)) return;
      const m = this.paintMaterial(src, colors[src.name] ?? null, paint.includes(src.name), src.name === 'livery_primary' ? tex : null);
      if (src.name === 'carbon' && this.cfg.envReflections) m.envMapIntensity = 0.6;
      map.set(src.name, m);
    });
    this.materialCache.set(key, map);
    return map;
  }

  private decalMaterial(livery: Livery, kind: DecalKind, panel: string) {
    const key = `${livery.id}|${kind}|${panel}`;
    let m = this.decalMats.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        map: decalTexture(livery, kind, panel),
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        roughness: 0.4,
        envMapIntensity: this.cfg.envReflections ? 0.5 : 0,
      });
      this.decalMats.set(key, m);
    }
    return m;
  }

  /** Sponsor logos and race numbers at the car's decal anchors (both sides). */
  private addDecals(def: CarDef, body: THREE.Object3D, livery: Livery) {
    for (const a of def.decals) {
      const panel = a.panel === 'primary' ? livery.primary : livery.secondary;
      const mat = this.decalMaterial(livery, a.kind, panel);
      const geo = a.kind === 'number' ? this.numberGeo : this.decalGeo;
      if (a.facing === 'top') {
        const d = new THREE.Mesh(geo, mat);
        d.scale.set(a.width * 4, a.width * 4, 1);
        d.position.set(a.pos[0], a.pos[1], a.pos[2]);
        // lie flat, text reading toward the nose for the chase camera
        d.rotation.set(-Math.PI / 2 - (a.tilt ?? 0), Math.PI, 0, 'YXZ');
        d.renderOrder = 2;
        body.add(d);
        continue;
      }
      for (const side of [1, -1] as const) {
        const d = new THREE.Mesh(geo, mat);
        d.scale.set(a.width, a.width, 1);
        d.position.set(a.pos[0] * side, a.pos[1], a.pos[2]);
        d.rotation.y = (side * Math.PI) / 2;
        d.renderOrder = 2;
        body.add(d);
      }
    }
  }

  create(carId: string, livery: Livery, isPlayer: boolean): CarVisual {
    const def = getCar(carId);
    if (def.model.kind === 'glb') {
      const tpl = templates.get(def.id);
      if (tpl) return this.createImported(def, tpl, livery, isPlayer);
    } else if (riggedAssets.has(def.id)) {
      return this.createRigged(def, riggedAssets.get(def.id)!, livery, isPlayer);
    }
    // not prepared yet: fall back to the VF-26 so the race can still run
    const vf = getCar('vf26');
    return this.createRigged(vf, riggedAssets.get('vf26')!, livery, isPlayer);
  }

  private createRigged(def: CarDef, asset: THREE.Group, livery: Livery, isPlayer: boolean): CarVisual {
    if (def.model.kind !== 'rigged') throw new Error('not a rigged car');
    const mats = this.riggedMaterials(def.id, asset, livery);
    const root = new THREE.Group();
    const lod = new THREE.LOD();
    const sets: WheelSet[] = [];
    // each car gets its own brake-disc material so its discs can glow under braking
    const srcDisc = mats.get('brake_disc') as THREE.MeshStandardMaterial | undefined;
    const disc = srcDisc && this.cfg.physicalCarPaint ? srcDisc.clone() : null;
    let lodNames = def.model.lods;
    // on LOW the most detailed level of a high-poly car is skipped entirely
    if (lodNames.length > 2 && this.cfg.name === 'LOW') lodNames = lodNames.slice(1);
    const base = isPlayer ? this.cfg.carLodDistance * 3 : this.cfg.carLodDistance;
    lodNames.forEach((lodName, level) => {
      const src = asset.getObjectByName(lodName);
      if (!src) throw new Error(`Car asset missing ${lodName}`);
      const clone = src.clone(true); // geometry is shared, not copied
      clone.position.set(0, 0, 0);
      const hi = level === 0;
      clone.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const name = (mesh.material as THREE.Material).name;
        mesh.material = (name === 'brake_disc' && disc) || mats.get(name) || mesh.material;
        // cars-only shadow budgets (Chromebook tuning) use a one-draw proxy instead (below)
        mesh.castShadow = this.cfg.shadows && this.cfg.sceneryShadows && (hi || isPlayer);
        mesh.receiveShadow = this.cfg.shadows && hi;
      });
      // GLTFLoader de-duplicates node names (body, body_1, ...), so match by base name
      const set: WheelSet = {
        body: findNode(clone, 'body'),
        fl: findNode(clone, 'wheel_FL'),
        fr: findNode(clone, 'wheel_FR'),
        rl: findNode(clone, 'wheel_RL'),
        rr: findNode(clone, 'wheel_RR'),
        brakes: ['FL', 'FR', 'RL', 'RR'].map((k) => findOptional(clone, `brake_${k}`)),
        spinScale: 1,
      };
      if (level < 2) this.addDecals(def, set.body, livery);
      sets.push(set);
      // three-level cars: your own car keeps full detail; rivals only use it right up close
      let dist = level === 0 ? 0 : base;
      if (lodNames.length > 2 && level > 0) dist = level === 1 ? (isPlayer ? base * 0.45 : 12) : isPlayer ? base * 1.3 : base;
      lod.addLevel(clone, dist);
    });
    root.add(lod);
    this.addBlob(root);
    if (this.cfg.shadows && !this.cfg.sceneryShadows && isPlayer) {
      const src = asset.getObjectByName(lodNames[lodNames.length - 1]);
      if (src) root.add(this.shadowProxy(def.id, src));
    }
    return new CarVisual(root, lod, sets, disc);
  }

  private createImported(def: CarDef, tpl: Template, livery: Livery, isPlayer: boolean): CarVisual {
    const clone = tpl.root.clone(true);
    clone.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const src = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
      const slot = mesh.userData.slot as LiverySlot | null;
      const key = `${def.id}|${livery.id}|${src.uuid}|${slot}`;
      let m = this.importedMats.get(key);
      if (!m) {
        // imported cars keep their own authored materials (textures, clearcoat); only paint is recoloured
        m = this.paintMaterial(src, slotColor(livery, slot), slot === 'primary' || slot === 'secondary' || slot === 'accent', null, false);
        this.importedMats.set(key, m);
      }
      mesh.material = m;
      mesh.castShadow = this.cfg.shadows && this.cfg.sceneryShadows && isPlayer;
      mesh.receiveShadow = this.cfg.shadows;
    });
    const lod = new THREE.LOD();
    lod.addLevel(clone, 0);
    // distant cars: the whole car merged into one vertex-coloured mesh (1 draw call instead of ~40)
    const base = isPlayer ? this.cfg.carLodDistance * 3 : this.cfg.carLodDistance;
    lod.addLevel(this.farProxy(def.id, livery, tpl.root), base);
    const root = new THREE.Group();
    root.add(lod);
    this.addBlob(root);
    // cars-only shadow budgets: one-draw proxy for your car (rivals use contact shadows)
    if (this.cfg.shadows && !this.cfg.sceneryShadows && isPlayer) root.add(this.shadowProxy(def.id, tpl.root));
    const set: WheelSet = {
      body: findNode(clone, 'body'),
      fl: findNode(clone, 'wheel_FL'),
      fr: findNode(clone, 'wheel_FR'),
      rl: findNode(clone, 'wheel_RL'),
      rr: findNode(clone, 'wheel_RR'),
      brakes: [],
      spinScale: 0.36 / Math.max(0.15, tpl.radius),
    };
    return new CarVisual(root, lod, [set], null);
  }

  private addBlob(root: THREE.Group) {
    {
      // contact shadow: always present; softer when real shadow maps are on
      const blob = new THREE.Mesh(this.blobGeo, this.blobMat);
      blob.position.y = 0.05;
      blob.renderOrder = 1;
      root.add(blob);
    }
  }

  private proxyGeo = new Map<string, THREE.BufferGeometry>();
  private proxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

  /**
   * One merged, invisible mesh that casts the car's shadow in a single draw
   * call (the real car has ~50 parts). Built from the lightest LOD; wheels
   * don't steer in the shadow, which is invisible at this resolution.
   */
  private shadowProxy(carId: string, src: THREE.Object3D): THREE.Mesh {
    let g = this.proxyGeo.get(carId);
    if (!g) {
      const parts: THREE.BufferGeometry[] = [];
      src.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
      src.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // copy to float first: compressed models store quantised (normalised int) positions
        const srcPos = m.geometry.attributes.position;
        const fp = new Float32Array(srcPos.count * 3);
        const tmp = new THREE.Vector3();
        for (let k = 0; k < srcPos.count; k++) tmp.fromBufferAttribute(srcPos, k).toArray(fp, k * 3);
        const part = new THREE.BufferGeometry();
        part.setAttribute('position', new THREE.BufferAttribute(fp, 3));
        if (m.geometry.index) part.setIndex(m.geometry.index.clone());
        part.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
        parts.push(part.index ? part.toNonIndexed() : part);
      });
      g = mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
      parts.forEach((p) => p.dispose());
      this.proxyGeo.set(carId, g);
    }
    const mesh = new THREE.Mesh(g, this.proxyMat);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.renderOrder = -2;
    mesh.name = 'shadow-proxy';
    return mesh;
  }

  private farGeo = new Map<string, THREE.BufferGeometry>();
  private farMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 });

  /**
   * Far LOD for an imported car: every part merged into a single mesh with
   * its (livery) colour baked into vertex colours. Same silhouette, one draw call.
   */
  private farProxy(carId: string, livery: Livery, src: THREE.Object3D): THREE.Mesh {
    const key = `${carId}|${livery.id}`;
    let g = this.farGeo.get(key);
    if (!g) {
      src.updateMatrixWorld(true);
      const inv = new THREE.Matrix4().copy(src.matrixWorld).invert();
      const pos: number[] = [];
      const nrm: number[] = [];
      const col: number[] = [];
      const v = new THREE.Vector3();
      const n = new THREE.Vector3();
      const c = new THREE.Color();
      const nm = new THREE.Matrix3();
      const box = new THREE.Box3();
      const wheelPivots: THREE.Object3D[] = [];
      src.traverse((o) => {
        if (/^wheel_(FL|FR|RL|RR)$/.test(o.name)) wheelPivots.push(o);
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        // detailed wheels are replaced by simple cylinders below; tiny parts vanish at distance
        let inWheel = false;
        for (let a: THREE.Object3D | null = m.parent; a && a !== src; a = a.parent) if (/^wheel_(FL|FR|RL|RR)$/.test(a.name)) inWheel = true;
        if (inWheel) return;
        if (box.setFromObject(m).getSize(v).length() < 0.18) return;
        const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
        const slotCol = slotColor(livery, m.userData.slot as LiverySlot | null);
        c.set(slotCol ?? mat.color ?? '#808080');
        if (!slotCol && mat.map) c.multiplyScalar(0.5); // textured parts (carbon, tyres) read darker than their tint
        const mw = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
        nm.getNormalMatrix(mw);
        const geo = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry;
        const p = geo.attributes.position;
        const nn = geo.attributes.normal;
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i).applyMatrix4(mw); // handles quantized (normalised) attributes
          pos.push(v.x, v.y, v.z);
          if (nn) n.fromBufferAttribute(nn, i).applyMatrix3(nm).normalize();
          else n.set(0, 1, 0);
          nrm.push(n.x, n.y, n.z);
          col.push(c.r, c.g, c.b);
        }
        if (geo !== m.geometry) geo.dispose();
      });
      // low-poly wheels at the pivot positions
      const tyre = new THREE.CylinderGeometry(0.34, 0.34, 0.34, 14).rotateZ(Math.PI / 2).toNonIndexed();
      for (const w of wheelPivots) {
        const mw = new THREE.Matrix4().multiplyMatrices(inv, w.matrixWorld);
        nm.getNormalMatrix(mw);
        const tp = tyre.attributes.position;
        const tn = tyre.attributes.normal;
        for (let i = 0; i < tp.count; i++) {
          v.fromBufferAttribute(tp, i).applyMatrix4(mw);
          pos.push(v.x, v.y, v.z);
          n.fromBufferAttribute(tn, i).applyMatrix3(nm).normalize();
          nrm.push(n.x, n.y, n.z);
          col.push(0.04, 0.04, 0.045);
        }
      }
      tyre.dispose();
      g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeBoundingSphere();
      this.farGeo.set(key, g);
    }
    const mesh = new THREE.Mesh(g, this.farMat);
    mesh.receiveShadow = this.cfg.shadows;
    mesh.name = 'far-proxy';
    return mesh;
  }

  /** Sets the emissive intensity of every car's rear rain light. */
  setRainLight(intensity: number) {
    this.materialCache.forEach((m) => {
      const mat = m.get('rain_light') as THREE.MeshStandardMaterial | undefined;
      if (mat) mat.emissiveIntensity = intensity;
    });
  }

  dispose() {
    this.materialCache.forEach((m) => m.forEach((mat) => mat.dispose()));
    this.materialCache.clear();
    this.importedMats.forEach((m) => m.dispose());
    this.importedMats.clear();
    this.decalMats.forEach((m) => {
      m.map?.dispose();
      m.dispose();
    });
    this.decalMats.clear();
    this.decalGeo.dispose();
    this.numberGeo.dispose();
    this.blobGeo.dispose();
    this.blobMat.dispose();
    this.proxyGeo.forEach((g) => g.dispose());
    this.proxyGeo.clear();
    this.farGeo.forEach((g) => g.dispose());
    this.farGeo.clear();
    this.farMat.dispose();
    this.proxyMat.dispose();
  }
}

/** Per-car visual state: wheel spin/steer, suspension pitch/roll, kerb vibration. */
export class CarVisual {
  private pitch = 0;
  private roll = 0;
  private heave = 0;
  private baseWheelY: number[][];

  /** 0..1 brake temperature driving the disc glow. */
  private heat = 0;

  constructor(readonly root: THREE.Group, readonly lod: THREE.LOD, private sets: WheelSet[], private disc: THREE.MeshStandardMaterial | null) {
    this.baseWheelY = sets.map((s) => [s.fl.position.y, s.fr.position.y, s.rl.position.y, s.rr.position.y]);
  }

  sync(p: CarPhysics, dt: number) {
    this.root.position.set(p.x, 0, p.z);
    this.root.rotation.y = p.heading;
    const k = Math.min(1, dt * 7);
    this.pitch += (THREE.MathUtils.clamp(-p.longAccel * 0.0022, -0.035, 0.035) - this.pitch) * k;
    this.roll += (THREE.MathUtils.clamp(p.latAccel * 0.0016, -0.04, 0.04) - this.roll) * k;
    const kerbShake = p.onKerb ? (Math.random() - 0.5) * 0.02 * Math.min(1, p.speed / 20) : 0;
    const offroad = p.surface === 'grass' || p.surface === 'gravel' ? (Math.random() - 0.5) * 0.03 * Math.min(1, p.speed / 15) : 0;
    this.heave += (-Math.min(0.025, p.u * p.u * 0.0000045) - this.heave) * k; // downforce squat
    const steer = p.steerAngle;
    if (this.disc && dt > 0) {
      // discs heat with braking effort at speed and cool slowly; glow above ~40%
      this.heat += (p.brake * Math.min(1, p.speed / 45) * 0.9 - this.heat * 0.22) * dt;
      this.heat = THREE.MathUtils.clamp(this.heat, 0, 1);
      this.disc.emissiveIntensity = Math.max(0, this.heat - 0.4) * 6;
    }
    this.sets.forEach((s, i) => {
      const spin = p.wheelSpin * s.spinScale;
      const base = this.baseWheelY[i];
      s.body.rotation.set(this.pitch, 0, this.roll);
      s.body.position.y = this.heave + kerbShake + offroad;
      s.fl.rotation.set(spin, steer, 0, 'YXZ');
      s.fr.rotation.set(spin, steer, 0, 'YXZ');
      s.rl.rotation.x = spin;
      s.rr.rotation.x = spin;
      s.fl.position.y = base[0] + kerbShake * 0.5;
      s.fr.position.y = base[1] + kerbShake * 0.5;
      s.rl.position.y = base[2] + offroad * 0.5;
      s.rr.position.y = base[3] + offroad * 0.5;
      const [bfl, bfr, brl, brr] = s.brakes;
      if (bfl) {
        bfl.rotation.y = steer;
        bfl.position.y = s.fl.position.y;
      }
      if (bfr) {
        bfr.rotation.y = steer;
        bfr.position.y = s.fr.position.y;
      }
      if (brl) brl.position.y = s.rl.position.y;
      if (brr) brr.position.y = s.rr.position.y;
    });
  }
}
