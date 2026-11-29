import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PIT, type Track } from './Track';
import { BRANDS } from '../models/Brands';
import { TEAM_LIVERIES } from '../models/Liveries';
import { THEMES, type FloraKind, type Theme } from './Themes';
import type { TextureFactory } from '../graphics/Textures';
import type { GraphicsConfig } from '../graphics/GraphicsSettings';
import { fbm, type Terrain } from './Terrain';
import { Vegetation } from './Vegetation';
import type { TrackProps } from '../models/Loaders';

interface Exclusion {
  x: number;
  z: number;
  r: number;
}

/** Trackside advertisers: every fictional brand gets boards. */
const ADS: string[] = BRANDS.map((b) => b.id);

/**
 * Everything around the circuit: pit complex, grandstands, bridge, advertising,
 * tyre walls, instanced trees (cell-chunked with LOD) and distant hills.
 * Density scales with the graphics preset.
 */
export class Scenery {
  readonly group = new THREE.Group();
  private disposables: { dispose: () => void }[] = [];
  private exclusions: Exclusion[] = [];
  private rng: () => number;
  private theme: Theme;

  constructor(private track: Track, private tex: TextureFactory, private cfg: GraphicsConfig, private terrain: Terrain | null = null, private floodlights = 0, private props: TrackProps | null = null) {
    this.group.name = 'scenery';
    this.theme = THEMES[track.layout.theme];
    let seed = 1337;
    this.rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.buildPitComplex();
    this.buildGrandstands();
    this.buildBridge();
    this.buildAdverts();
    if (cfg.sceneryDensity >= 0.5 && !this.buildTyreBlocks()) this.buildTyreWalls();
    this.buildPaddock();
    this.buildFloodlights();
    this.buildTrackside();
    this.buildLandmarks();
    this.buildTrees();
    if (cfg.distantHills) this.buildHills();
    this.buildSea();
  }

  /** Ground height under a world point (terrain, or flat). */
  private groundY(x: number, z: number) {
    return this.terrain ? this.terrain.heightAt(x, z) : 0;
  }

  private own<T extends { dispose: () => void }>(o: T): T {
    this.disposables.push(o);
    return o;
  }

  private std(params: THREE.MeshStandardMaterialParameters) {
    return this.own(new THREE.MeshStandardMaterial(params));
  }

  /** Places a local-frame object (x = away from the track, z = along it) beside sample i on a side. */
  private place(obj: THREE.Object3D, i: number, side: 1 | -1, lateral: number) {
    const t = this.track;
    obj.position.set(t.x[i] + t.nx[i] * lateral * side, 0, t.z[i] + t.nz[i] * lateral * side);
    obj.rotation.y = t.heading(i) + (side === 1 ? 0 : Math.PI);
    this.group.add(obj);
  }

  /** True when a world point is clear of every part of the circuit and of placed buildings. */
  private clear(x: number, z: number, margin: number) {
    const sea = this.track.layout.seaZ;
    if (sea !== undefined && z < sea + 12) return false;
    const q = this.track.query(x, z, -1);
    const wall = q.lateral > 0 ? this.track.wallL[q.index] : this.track.wallR[q.index];
    if (Math.abs(q.lateral) < wall + margin) return false;
    for (const e of this.exclusions) if ((x - e.x) ** 2 + (z - e.z) ** 2 < e.r * e.r) return false;
    return true;
  }

  private shadow(o: THREE.Object3D, cast = true) {
    o.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) {
        c.castShadow = cast && this.cfg.shadows && this.cfg.sceneryShadows;
        c.receiveShadow = this.cfg.shadows;
      }
    });
    return o;
  }

  private buildPitComplex() {
    const t = this.track;
    const side = t.layout.pitSide;
    const hw = t.halfWidth;
    const sStart = -400;
    const sEnd = 100;
    const length = sEnd - sStart;
    const iMid = t.wrap(Math.round((sStart + sEnd) / 2 / t.step));
    this.buildPitLane();

    // garage building
    const building = new THREE.Group();
    const depth = 18;
    const garageTex = this.tex.garageDoors().clone();
    garageTex.repeat.set(length / 48, 1);
    garageTex.needsUpdate = true;
    this.own(garageTex);
    const glassTex = this.tex.glassFacade().clone();
    glassTex.repeat.set(length / 16, 1);
    glassTex.needsUpdate = true;
    this.own(glassTex);
    const white = this.std({ color: '#e9e9ea', roughness: 0.6 });
    const dark = this.std({ color: '#16171b', roughness: 0.5, metalness: 0.3 });
    const ground = new THREE.Mesh(this.own(new THREE.BoxGeometry(depth, 6, length)), [
      white, white, white, white, white, white,
    ]);
    ground.position.set(depth / 2, 3, 0);
    const garageGlow = this.tex.garageGlow().clone();
    garageGlow.repeat.copy(garageTex.repeat);
    garageGlow.needsUpdate = true;
    this.own(garageGlow);
    const garageFront = new THREE.Mesh(
      this.own(new THREE.PlaneGeometry(length, 6)),
      this.std({ map: garageTex, roughness: 0.6, emissive: '#fff2d8', emissiveMap: garageGlow, emissiveIntensity: 0.9 }),
    );
    garageFront.rotation.y = -Math.PI / 2;
    garageFront.position.set(-0.02, 3, 0);
    const upper = new THREE.Mesh(this.own(new THREE.BoxGeometry(depth + 2, 5, length)), dark);
    upper.position.set(depth / 2 - 1, 8.5, 0);
    const glass = new THREE.Mesh(
      this.own(new THREE.PlaneGeometry(length, 4.2)),
      this.std({ map: glassTex, roughness: 0.08, metalness: 0.6, envMapIntensity: 1.4 }),
    );
    glass.rotation.y = -Math.PI / 2;
    glass.position.set(-2.03, 8.5, 0);
    const roof = new THREE.Mesh(this.own(new THREE.BoxGeometry(depth + 6, 0.5, length + 4)), white);
    roof.position.set(depth / 2 - 3, 11.25, 0);
    const stripe = new THREE.Mesh(this.own(new THREE.BoxGeometry(0.3, 0.5, length)), this.std({ color: '#d1121b', roughness: 0.4 }));
    stripe.position.set(-6.05, 11.25, 0);
    building.add(ground, garageFront, upper, glass, roof, stripe);
    // roof signage
    const signTex = this.tex.advert('velocity');
    for (const z of [-length / 3, 0, length / 3]) {
      const sign = new THREE.Mesh(this.own(new THREE.PlaneGeometry(36, 6.75)), this.std({ map: signTex, roughness: 0.5, emissive: '#ffffff', emissiveMap: signTex, emissiveIntensity: 0.25 }));
      sign.rotation.y = -Math.PI / 2;
      sign.position.set(2, 15, z);
      const back = new THREE.Mesh(this.own(new THREE.BoxGeometry(0.4, 6.75, 36)), dark);
      back.position.set(2.25, 15, z);
      building.add(sign, back);
    }
    if (this.cfg.sceneryDensity >= 0.5) {
      // brise-soleil fins along the glass level and a control tower at the pit exit end
      const finGeo = this.own(new THREE.BoxGeometry(1.2, 4.6, 0.18));
      const fins = Math.floor(length / 4);
      const finMesh = new THREE.InstancedMesh(finGeo, white, fins);
      const fm = new THREE.Matrix4();
      for (let k = 0; k < fins; k++) {
        fm.makeTranslation(-2.6, 8.5, -length / 2 + 2 + k * 4);
        finMesh.setMatrixAt(k, fm);
      }
      finMesh.computeBoundingSphere();
      building.add(finMesh);
      const tower = new THREE.Group();
      const tBase = new THREE.Mesh(this.own(new THREE.BoxGeometry(12, 22, 12)), white);
      tBase.position.y = 11;
      const tGlass = new THREE.Mesh(this.own(new THREE.BoxGeometry(14, 5, 14)), this.std({ color: '#2a3a4a', roughness: 0.06, metalness: 0.8, envMapIntensity: 1.5 }));
      tGlass.position.y = 24.5;
      const tRoof = new THREE.Mesh(this.own(new THREE.BoxGeometry(16, 0.8, 16)), dark);
      tRoof.position.y = 27.4;
      const tSign = new THREE.Mesh(this.own(new THREE.PlaneGeometry(11, 2.1)), this.std({ map: signTex, roughness: 0.5, emissive: '#ffffff', emissiveMap: signTex, emissiveIntensity: 0.3 }));
      tSign.rotation.y = -Math.PI / 2;
      tSign.position.set(-6.02, 19, 0);
      tower.add(tBase, tGlass, tRoof, tSign);
      tower.position.set(depth / 2 + 2, 0, length / 2 + 12);
      building.add(tower);
    }
    this.shadow(building);
    this.place(building, iMid, side, hw + 22);
    const c = building.position;
    this.exclusions.push({ x: c.x, z: c.z, r: length / 2 + 40 });
  }

  /**
   * Flat strip on the pit side between two lateral offsets (measured outward
   * from the centreline, pit side positive), from rel0 to rel1 metres.
   */
  private pitStrip(rel0: number, rel1: number, inner: (rel: number) => number, outer: (rel: number) => number, y: number, vScale: number) {
    const t = this.track;
    const side = t.layout.pitSide;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const steps = Math.max(1, Math.round((rel1 - rel0) / t.step));
    for (let k = 0; k <= steps; k++) {
      const rel = rel0 + ((rel1 - rel0) * k) / steps;
      const i = t.wrap(Math.round(rel / t.step));
      const a = inner(rel) * side;
      const b = outer(rel) * side;
      // left-most first so the strip faces up
      const [l0, l1] = a > b ? [a, b] : [b, a];
      for (const l of [l0, l1]) pos.push(t.x[i] + t.nx[i] * l, y, t.z[i] + t.nz[i] * l);
      uv.push(0, rel * vScale, 1, rel * vScale);
      if (k > 0) {
        const v = k * 2;
        idx.push(v - 2, v - 1, v, v - 1, v + 1, v);
      }
    }
    const g = this.own(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /** Pit lane: asphalt, entry/exit blend lines, limiter lines, lane divider and garage boxes. */
  private buildPitLane() {
    const t = this.track;
    const hw = t.halfWidth;
    const P = PIT;
    const surface = new THREE.Mesh(
      this.pitStrip(P.entryStart - 20, P.exitEnd + 20, () => hw + t.shoulder, () => hw + P.laneOuter, 0.028, 1 / 14),
      this.std({ map: this.tex.asphalt(), color: '#a2a2a8', roughness: 0.95 }),
    );
    surface.receiveShadow = this.cfg.shadows;
    this.group.add(surface);

    const white = this.std({ color: '#f2f2f2', roughness: 0.6 });
    const yellow = this.std({ color: '#ffd60a', roughness: 0.6 });
    const line = (rel0: number, rel1: number, lat: (r: number) => number, w: number, mat: THREE.Material) => {
      const m = new THREE.Mesh(this.pitStrip(rel0, rel1, (r) => lat(r) - w / 2, (r) => lat(r) + w / 2, 0.04, 1), mat);
      m.receiveShadow = this.cfg.shadows;
      this.group.add(m);
    };
    const ramp = (r: number, r0: number, r1: number, a: number, b: number) => {
      const f = Math.max(0, Math.min(1, (r - r0) / (r1 - r0)));
      return a + (b - a) * f * f * (3 - 2 * f);
    };
    // entry and exit blend lines: solid line separating the track from the pit lane
    line(P.entryStart, P.wallStart, (r) => ramp(r, P.entryStart, P.wallStart, hw + 0.3, hw + P.wallInner), 0.3, white);
    line(P.wallEnd, P.exitEnd, (r) => ramp(r, P.wallEnd, P.exitEnd, hw + P.wallInner, hw + 0.3), 0.3, white);
    // pit lane speed-limit lines across the lane
    for (const rel of [P.wallStart, P.wallEnd]) {
      const m = new THREE.Mesh(this.pitStrip(rel - 0.4, rel + 0.4, () => hw + P.laneInner, () => hw + P.laneOuter, 0.042, 1), yellow);
      this.group.add(m);
    }
    // dashed divider between the fast lane and the working lane
    for (let r = P.wallStart + 10; r < P.wallEnd - 10; r += 8) line(r, r + 4, () => hw + 13.5, 0.15, white);
    // garage boxes: painted outlines in front of each garage
    const box = (rel: number) => {
      const lat = hw + P.boxLane;
      line(rel - 3.2, rel + 3.2, () => lat - 1.6, 0.12, white);
      line(rel - 3.2, rel + 3.2, () => lat + 1.6, 0.12, white);
      line(rel - 3.3, rel - 3.1, () => lat, 3.3, white);
      line(rel + 3.1, rel + 3.3, () => lat, 3.3, yellow);
    };
    for (let k = 0; k < P.boxCount; k++) box(P.boxFirst + k * P.boxSpacing);
    // painted words at the entry and on the limiter line
    const word = (text: string, rel: number, lat: number, len: number) => {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 512;
      const ctx = c.getContext('2d')!;
      // canvas x runs across the lane (driver's left → right), canvas up runs forward,
      // so the stretched letters read correctly from the cockpit
      ctx.fillStyle = '#f2f2f2';
      ctx.font = 'bold 170px "Barlow Condensed", Arial Narrow, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 128, 256, 240);
      const tex = this.own(new THREE.CanvasTexture(c));
      tex.colorSpace = THREE.SRGBColorSpace;
      const mat = this.std({ map: tex, transparent: true, depthWrite: false, roughness: 0.6 });
      const m = new THREE.Mesh(this.pitStrip(rel - len / 2, rel + len / 2, () => lat - 1.6, () => lat + 1.6, 0.045, 1 / len), mat);
      this.group.add(m);
    };
    word('PIT', P.entryStart + 30, hw + 3.4, 8);
    word('80', P.wallStart + 8, hw + P.fastLane, 6);
  }

  private grandstandCache = new Map<number, THREE.Group>();

  private makeGrandstand(length: number): THREE.Group {
    const cached = this.grandstandCache.get(length);
    if (cached) return cached.clone();
    const rows = 12;
    const stepD = 0.9;
    const stepH = 0.55;
    const parts: THREE.BufferGeometry[] = [];
    for (let r = 0; r < rows; r++) {
      const g = new THREE.BoxGeometry(stepD, 1.2 + r * stepH, length);
      g.translate(r * stepD + stepD / 2, (1.2 + r * stepH) / 2, 0);
      parts.push(g);
    }
    const stepsGeo = this.own(mergeGeometries(parts)!);
    parts.forEach((p) => p.dispose());
    const group = new THREE.Group();
    group.add(new THREE.Mesh(stepsGeo, this.std({ map: this.tex.concrete(), roughness: 0.9 })));
    const crowdTex = this.tex.crowd().clone();
    crowdTex.repeat.set(length / 30, 1);
    crowdTex.needsUpdate = true;
    this.own(crowdTex);
    const slope = Math.hypot(rows * stepD, rows * stepH);
    const crowd = new THREE.Mesh(this.own(new THREE.PlaneGeometry(length, slope)), this.std({ map: crowdTex, roughness: 0.95 }));
    crowd.rotation.order = 'YXZ';
    crowd.rotation.y = -Math.PI / 2;
    crowd.rotation.x = -(Math.PI / 2 - Math.atan2(rows * stepH, rows * stepD));
    crowd.position.set((rows * stepD) / 2, 1.2 + (rows * stepH) / 2 + 0.25, 0);
    group.add(crowd);
    const roofMat = this.std({ color: '#f1f1f1', roughness: 0.5, metalness: 0.2 });
    const roof = new THREE.Mesh(this.own(new THREE.BoxGeometry(rows * stepD + 4, 0.35, length + 2)), roofMat);
    roof.position.set((rows * stepD) / 2 - 1, 1.2 + rows * stepH + 4.2, 0);
    roof.rotation.z = 0.06;
    group.add(roof);
    const steel = this.std({ color: '#2a2c31', metalness: 0.7, roughness: 0.4 });
    const colGeo = this.own(new THREE.BoxGeometry(0.4, 1, 0.4));
    const colCount = Math.max(2, Math.round(length / 20));
    for (let k = 0; k <= colCount; k++) {
      const z = -length / 2 + (k * length) / colCount;
      const h = 1.2 + rows * stepH + 4.4;
      const col = new THREE.Mesh(colGeo, steel);
      col.scale.y = h;
      col.position.set(rows * stepD + 0.2, h / 2, z);
      group.add(col);
    }
    const backWall = new THREE.Mesh(this.own(new THREE.BoxGeometry(0.3, 1.2 + rows * stepH, length)), steel);
    backWall.position.set(rows * stepD + 0.15, (1.2 + rows * stepH) / 2, 0);
    group.add(backWall);
    // front advertising hoarding
    const ad = ADS[Math.floor(this.rng() * ADS.length)];
    const adTex = this.tex.advert(ad).clone();
    adTex.repeat.set(Math.max(1, Math.round(length / 12)), 1);
    adTex.needsUpdate = true;
    this.own(adTex);
    const front = new THREE.Mesh(this.own(new THREE.PlaneGeometry(length, 1.2)), this.std({ map: adTex, roughness: 0.6 }));
    front.rotation.y = -Math.PI / 2;
    front.position.set(-0.01, 0.6, 0);
    group.add(front);
    this.shadow(group);
    // crowd receives shadows but does not cast (thousands of instances)
    if (this.cfg.crowd3d) {
      const crowd = this.makeCrowd(rows, stepD, stepH, length);
      crowd.traverse((c) => {
        c.receiveShadow = this.cfg.shadows;
      });
      group.add(crowd);
    }
    this.grandstandCache.set(length, group);
    return group.clone();
  }

  private buildGrandstands() {
    const t = this.track;
    const placed: number[] = [];
    // main grandstand opposite the pits
    const mainSide = (-t.layout.pitSide) as 1 | -1;
    for (const s of [-260, -120, 20]) {
      const i = t.wrap(Math.round(s / t.step));
      const wall = mainSide === 1 ? t.wallL[i] : t.wallR[i];
      const g = this.makeGrandstand(130);
      this.place(g, i, mainSide, wall + 8);
      this.exclusions.push({ x: g.position.x, z: g.position.z, r: 80 });
      placed.push(i);
    }
    // corner grandstands at the widest run-off areas
    const max = Math.round(2 + this.cfg.sceneryDensity * 4);
    const candidates: { i: number; side: 1 | -1; w: number }[] = [];
    for (let i = 0; i < t.n; i += 10) {
      if (t.wallL[i] > t.halfWidth + 22) candidates.push({ i, side: 1, w: t.wallL[i] });
      if (t.wallR[i] > t.halfWidth + 22) candidates.push({ i, side: -1, w: t.wallR[i] });
    }
    candidates.sort((a, b) => b.w - a.w);
    let count = 0;
    for (const c of candidates) {
      if (count >= max) break;
      if (placed.some((p) => Math.abs(t.wrap(p - c.i + t.n / 2) - t.n / 2) * t.step < 450)) continue;
      const lat = c.w + 8;
      const len = 90;
      // check footprint corners
      const hx = t.x[c.i] + t.nx[c.i] * lat * c.side;
      const hz = t.z[c.i] + t.nz[c.i] * lat * c.side;
      const ok = [-len / 2, 0, len / 2].every((d) => {
        const px = hx + t.tx[c.i] * d + t.nx[c.i] * c.side * 12;
        const pz = hz + t.tz[c.i] * d + t.nz[c.i] * c.side * 12;
        return this.clear(px, pz, 3) && this.clear(hx + t.tx[c.i] * d, hz + t.tz[c.i] * d, 3);
      });
      if (!ok) continue;
      const g = this.makeGrandstand(len);
      this.place(g, c.i, c.side, lat);
      this.exclusions.push({ x: g.position.x, z: g.position.z, r: 60 });
      placed.push(c.i);
      count++;
    }
  }

  private buildBridge() {
    const t = this.track;
    // choose the longest low-curvature stretch away from the start (the back straight)
    let best = 0;
    let bestScore = -1;
    for (let i = Math.round(800 / t.step); i < t.n - Math.round(800 / t.step); i += 5) {
      let ok = true;
      for (let j = -40; j <= 40 && ok; j += 4) if (Math.abs(t.curvature[t.wrap(i + j)]) > 0.0015) ok = false;
      if (!ok) continue;
      const score = Math.min(t.wallL[i], t.wallR[i]);
      if (score > bestScore) {
        bestScore = score;
        best = i;
      }
    }
    if (bestScore < 0) return;
    const span = t.wallL[best] + t.wallR[best] + 4;
    const bridge = new THREE.Group();
    const steel = this.std({ color: '#1b1c20', metalness: 0.6, roughness: 0.45 });
    const deck = new THREE.Mesh(this.own(new THREE.BoxGeometry(span, 2.2, 3)), steel);
    deck.position.y = 7.6;
    const adTex = this.tex.advert('velocity').clone();
    adTex.repeat.set(Math.round(span / 14), 1);
    adTex.needsUpdate = true;
    this.own(adTex);
    const adMat = this.std({ map: adTex, roughness: 0.5, emissive: '#ffffff', emissiveMap: adTex, emissiveIntensity: 0.2 });
    for (const z of [-1.52, 1.52]) {
      const ad = new THREE.Mesh(this.own(new THREE.PlaneGeometry(span, 2)), adMat);
      ad.position.set(0, 7.6, z);
      if (z < 0) ad.rotation.y = Math.PI;
      bridge.add(ad);
    }
    const legGeo = this.own(new THREE.BoxGeometry(1.2, 8.7, 3));
    const offsetCenter = (t.wallL[best] - t.wallR[best]) / 2;
    for (const x of [-span / 2 + 0.6, span / 2 - 0.6]) {
      const leg = new THREE.Mesh(legGeo, steel);
      leg.position.set(x, 4.35, 0);
      bridge.add(leg);
    }
    bridge.add(deck);
    this.shadow(bridge);
    bridge.position.set(t.x[best] + t.nx[best] * offsetCenter, 0, t.z[best] + t.nz[best] * offsetCenter);
    bridge.rotation.y = t.heading(best);
    this.group.add(bridge);
  }

  private buildAdverts() {
    const t = this.track;
    const spacing = Math.round((this.cfg.sceneryDensity >= 0.5 ? 70 : 140) / t.step);
    const boardGeo = this.own(new THREE.PlaneGeometry(12, 2.25));
    const postGeo = this.own(new THREE.BoxGeometry(0.15, 3.6, 0.15));
    const byBrand: THREE.Matrix4[][] = ADS.map(() => []);
    const postMats: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    let k = 0;
    for (let i = 0; i < t.n; i += spacing) {
      const side: 1 | -1 = k % 2 === 0 ? 1 : -1;
      const wall = side === 1 ? t.wallL[i] : t.wallR[i];
      const lat = (wall + 2.5) * side;
      const x = t.x[i] + t.nx[i] * lat;
      const z = t.z[i] + t.nz[i] * lat;
      k++;
      if (!this.clear(x, z, 1.5)) continue;
      // face the track: plane normal (+z) must point toward -side*left
      const yaw = t.heading(i) + (side === 1 ? -Math.PI / 2 : Math.PI / 2);
      q.setFromAxisAngle(up, yaw);
      byBrand[k % ADS.length].push(new THREE.Matrix4().compose(new THREE.Vector3(x, 2.6, z), q, new THREE.Vector3(1, 1, 1)));
      for (const d of [-5, 5]) {
        postMats.push(new THREE.Matrix4().makeTranslation(x + t.tx[i] * d, 1.8, z + t.tz[i] * d));
      }
    }
    byBrand.forEach((mats, b) => {
      if (!mats.length) return;
      const mesh = new THREE.InstancedMesh(boardGeo, this.std({ map: this.tex.advert(ADS[b]), roughness: 0.55, side: THREE.DoubleSide }), mats.length);
      mats.forEach((m, n) => mesh.setMatrixAt(n, m));
      mesh.computeBoundingSphere();
      mesh.castShadow = this.cfg.shadows && this.cfg.sceneryShadows;
      this.group.add(mesh);
    });
    if (postMats.length) {
      const posts = new THREE.InstancedMesh(postGeo, this.std({ color: '#3a3d44', metalness: 0.6, roughness: 0.4 }), postMats.length);
      postMats.forEach((m, n) => posts.setMatrixAt(n, m));
      posts.computeBoundingSphere();
      this.group.add(posts);
    }
  }

  /**
   * Ultra: detailed tyre-barrier blocks (props pack, ~9.5k triangles each)
   * along the gravel traps, chunked every 200 m with LOD: the detailed blocks
   * within ~110 m, the cheap instanced cylinders beyond. Returns false when the
   * prop is unavailable so the standard tyre walls are built instead.
   */
  private buildTyreBlocks(): boolean {
    const prop = this.props?.tyreBarrier;
    if (!prop || this.cfg.name !== 'ULTRA') return false;
    const t = this.track;
    const len = Math.max(0.6, prop.size.x);
    const every = Math.max(1, Math.round(len / t.step));
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    type Chunk = { blocks: THREE.Matrix4[]; centre: THREE.Vector3; count: number };
    const chunks = new Map<number, Chunk>();
    for (let i = 0; i < t.n; i += every) {
      for (const side of [1, -1] as const) {
        const zone = side === 1 ? t.zoneL[i] : t.zoneR[i];
        if (zone !== 'gravel') continue;
        const wall = side === 1 ? t.wallL[i] : t.wallR[i];
        const lat = (wall - prop.size.z / 2 - 0.1) * side;
        const x = t.x[i] + t.nx[i] * lat;
        const z = t.z[i] + t.nz[i] * lat;
        // local +x along the track; flip so the belted face (+z) looks at the track
        let yaw = Math.atan2(-t.tz[i], t.tx[i]);
        const faceX = Math.sin(yaw);
        const faceZ = Math.cos(yaw);
        if (faceX * t.nx[i] * side + faceZ * t.nz[i] * side > 0) yaw += Math.PI;
        q.setFromAxisAngle(up, yaw);
        const c = Math.floor(i / 100);
        let ch = chunks.get(c);
        if (!ch) chunks.set(c, (ch = { blocks: [], centre: new THREE.Vector3(), count: 0 }));
        ch.blocks.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, 1, 1)));
        ch.centre.add(new THREE.Vector3(x, 0, z));
        ch.count++;
      }
    }
    const cylGeo = this.own(new THREE.CylinderGeometry(0.33, 0.33, 0.8, 8).translate(0, 0.4, 0));
    const cylMat = this.std({ color: '#1c1c1e', roughness: 0.9 });
    for (const ch of chunks.values()) {
      ch.centre.divideScalar(ch.count);
      const near = new THREE.Group();
      for (const p of prop.parts) {
        const mesh = new THREE.InstancedMesh(p.geometry, p.material, ch.blocks.length);
        ch.blocks.forEach((m, n) => {
          const mm = m.clone();
          mm.elements[12] -= ch.centre.x;
          mm.elements[14] -= ch.centre.z;
          mesh.setMatrixAt(n, mm);
        });
        mesh.computeBoundingSphere();
        mesh.castShadow = this.cfg.shadows && this.cfg.sceneryShadows;
        mesh.receiveShadow = this.cfg.shadows;
        near.add(mesh);
      }
      // far: two rows of plain cylinders per block
      const far = new THREE.InstancedMesh(cylGeo, cylMat, ch.blocks.length * 2);
      const off = new THREE.Matrix4();
      ch.blocks.forEach((m, n) => {
        for (const d of [-0.45, 0.45]) {
          off.makeTranslation(d, 0, 0).premultiply(m);
          off.elements[12] -= ch.centre.x;
          off.elements[14] -= ch.centre.z;
          far.setMatrixAt(n * 2 + (d < 0 ? 0 : 1), off);
        }
      });
      far.computeBoundingSphere();
      const lod = new THREE.LOD();
      lod.name = 'tyre-blocks';
      lod.addLevel(near, 0);
      lod.addLevel(far, 110);
      lod.position.copy(ch.centre);
      this.group.add(lod);
    }
    return true;
  }

  private buildTyreWalls() {
    const t = this.track;
    const geo = this.own(new THREE.CylinderGeometry(0.33, 0.33, 1.0, 10));
    const mats: THREE.Matrix4[] = [];
    const colors: THREE.Color[] = [];
    const red = new THREE.Color('#c81e1e');
    const white = new THREE.Color('#e8e8e8');
    const black = new THREE.Color('#141414');
    const every = 1; // 2 m along
    for (let i = 0; i < t.n; i += every) {
      for (const side of [1, -1] as const) {
        const zone = side === 1 ? t.zoneL[i] : t.zoneR[i];
        if (zone !== 'gravel') continue;
        const wall = side === 1 ? t.wallL[i] : t.wallR[i];
        for (const extra of [0.4, 1.05]) {
          const lat = (wall - extra) * side;
          const tx = t.tx[i];
          const tz = t.tz[i];
          for (const d of [0, 0.7, 1.4]) {
            mats.push(new THREE.Matrix4().makeTranslation(t.x[i] + t.nx[i] * lat + tx * d, 0.5, t.z[i] + t.nz[i] * lat + tz * d));
            colors.push(extra < 1 ? (i % 4 < 2 ? red : white) : black);
          }
        }
      }
    }
    if (!mats.length) return;
    const mesh = new THREE.InstancedMesh(geo, this.std({ roughness: 0.85 }), mats.length);
    mats.forEach((m, n) => {
      mesh.setMatrixAt(n, m);
      mesh.setColorAt(n, colors[n]);
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = this.cfg.shadows && this.cfg.sceneryShadows && this.cfg.shadowMapSize >= 2048;
    mesh.receiveShadow = this.cfg.shadows;
    this.group.add(mesh);
  }

  private floraColor(kind: FloraKind): THREE.Color {
    const th = this.theme;
    const r = this.rng;
    switch (kind) {
      case 'cactus':
        return new THREE.Color().setHSL(0.29 + r() * 0.04, 0.32, 0.2 + r() * 0.05);
      case 'rock':
        return new THREE.Color().setHSL(th.id === 'desert' ? 0.06 + r() * 0.03 : 0.08, th.id === 'desert' ? 0.32 : 0.05, 0.32 + r() * 0.12);
      case 'shrub':
        return new THREE.Color().setHSL(th.id === 'desert' ? 0.14 + r() * 0.05 : 0.24 + r() * 0.04, th.id === 'desert' ? 0.25 : 0.38, 0.17 + r() * 0.06);
      default: {
        // natural foliage: darker and less saturated than the theme's base range
        const l = th.leafLight[0] + r() * (th.leafLight[1] - th.leafLight[0]);
        return new THREE.Color().setHSL(th.leafHue[0] + r() * (th.leafHue[1] - th.leafHue[0]), 0.36 + r() * 0.16, l * 0.62);
      }
    }
  }

  private buildTrees() {
    const th = this.theme;
    const count = Math.round(4200 * this.cfg.sceneryDensity * th.floraDensity);
    if (count <= 0) return;
    const t = this.track;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < t.n; i++) {
      minX = Math.min(minX, t.x[i]);
      maxX = Math.max(maxX, t.x[i]);
      minZ = Math.min(minZ, t.z[i]);
      maxZ = Math.max(maxZ, t.z[i]);
    }
    const pad = 450;
    minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
    const kinds = (Object.entries(th.flora) as [FloraKind, number][]).filter(([, w]) => w > 0);
    const totalW = kinds.reduce((s, [, w]) => s + w, 0);
    const pickKind = () => {
      let x = this.rng() * totalW;
      for (const [k, w] of kinds) if ((x -= w) <= 0) return k;
      return kinds[0][0];
    };
    const veg = new Vegetation(this.cfg, th);
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < count * 5) {
      attempts++;
      // cluster scenery into woods / outcrops for a natural look
      const x = minX + this.rng() * (maxX - minX);
      const z = minZ + this.rng() * (maxZ - minZ);
      const woods = fbm(x * 0.004 + 11, z * 0.004 - 5, 3);
      if (woods < 0.42 && this.rng() < 0.85) continue;
      if (!this.clear(x, z, 7)) continue;
      const kind = pickKind();
      const s = kind === 'rock' ? 0.5 + this.rng() * 1.6 : 0.65 + this.rng() * 0.75 + (woods - 0.4) * 0.6;
      q.setFromAxisAngle(up, this.rng() * Math.PI * 2);
      const y = this.groundY(x, z) - 0.15;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s * (0.85 + this.rng() * 0.4), s));
      veg.add(kind, m, this.floraColor(kind));
      placed++;
      // undergrowth around the trees in dense woods
      if (this.cfg.sceneryDensity >= 0.8 && kind !== 'rock' && kind !== 'cactus' && woods > 0.5 && this.rng() < 0.5) {
        const bx = x + (this.rng() - 0.5) * 9;
        const bz = z + (this.rng() - 0.5) * 9;
        if (this.clear(bx, bz, 5)) {
          const bs = 0.5 + this.rng() * 0.6;
          q.setFromAxisAngle(up, this.rng() * Math.PI * 2);
          veg.add('shrub', new THREE.Matrix4().compose(new THREE.Vector3(bx, this.groundY(bx, bz) - 0.1, bz), q, new THREE.Vector3(bs, bs, bs)), this.floraColor('shrub'));
        }
      }
    }
    // grass tufts / ground cover beyond the barriers (high presets)
    if (this.cfg.sceneryDensity >= 0.8 && th.ground === 'grass') {
      const tufts = Math.round((this.cfg.name === 'ULTRA' ? 16000 : 7000) * th.floraDensity);
      let n = 0;
      for (let k = 0; k < tufts * 3 && n < tufts; k++) {
        const i = Math.floor(this.rng() * t.n);
        const side = this.rng() < 0.5 ? 1 : -1;
        const wall = side > 0 ? t.wallL[i] : t.wallR[i];
        const lat = (wall + 1.5 + Math.pow(this.rng(), 1.6) * 40) * side;
        const x = t.x[i] + t.nx[i] * lat + (this.rng() - 0.5) * 4;
        const z = t.z[i] + t.nz[i] * lat + (this.rng() - 0.5) * 4;
        if (!this.clear(x, z, 1)) continue;
        const sc = 0.6 + this.rng() * 0.9;
        q.setFromAxisAngle(up, this.rng() * Math.PI);
        veg.addTuft(new THREE.Matrix4().compose(new THREE.Vector3(x, this.groundY(x, z), z), q, new THREE.Vector3(sc, sc * (0.7 + this.rng() * 0.6), sc)));
        n++;
      }
    }
    const group = veg.build();
    this.own(veg);
    this.windTime = veg.windTime;
    this.group.add(group);
  }

  /** Instanced mesh from a list of matrices (optionally per-instance colours). */
  private instances(g: THREE.BufferGeometry, m: THREE.Material, mats: THREE.Matrix4[], cols?: THREE.Color[], cast = true) {
    const mesh = new THREE.InstancedMesh(g, m, mats.length);
    mats.forEach((mm, n) => {
      mesh.setMatrixAt(n, mm);
      if (cols) mesh.setColorAt(n, cols[n]);
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = cast && this.cfg.shadows && this.cfg.sceneryShadows;
    mesh.receiveShadow = this.cfg.shadows;
    this.group.add(mesh);
    return mesh;
  }

  /**
   * Floodlight towers around the lap: lattice-look poles with lamp banks that
   * face the track. The lamps are dim panels by day and glow at evening (the
   * matching overhead fill light lives in Environment).
   */
  private buildFloodlights() {
    const t = this.track;
    const spacing = Math.round((this.cfg.sceneryDensity >= 0.5 ? 260 : 520) / t.step);
    const poles: THREE.Matrix4[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    let k = 0;
    for (let i = Math.round(60 / t.step); i < t.n; i += spacing) {
      const side: 1 | -1 = k++ % 2 === 0 ? 1 : -1;
      const wall = side > 0 ? t.wallL[i] : t.wallR[i];
      const lat = (wall + 7) * side;
      const x = t.x[i] + t.nx[i] * lat;
      const z = t.z[i] + t.nz[i] * lat;
      if (!this.clear(x, z, 2)) continue;
      // lamp head faces the centre of the track
      q.setFromAxisAngle(up, Math.atan2(t.x[i] - x, t.z[i] - z));
      poles.push(new THREE.Matrix4().compose(new THREE.Vector3(x, this.groundY(x, z), z), q, new THREE.Vector3(1, 1, 1)));
      this.exclusions.push({ x, z, r: 3 });
    }
    if (!poles.length) return;
    const H = 20;
    const pole = this.own(new THREE.CylinderGeometry(0.22, 0.38, H, 8).translate(0, H / 2, 0));
    const frameParts = [
      new THREE.BoxGeometry(4.2, 2.2, 0.35).translate(0, H + 0.6, 0.3),
      new THREE.BoxGeometry(0.15, 1.2, 0.15).translate(0, H - 0.2, 0.1),
    ];
    const frame = this.own(mergeGeometries(frameParts)!);
    frameParts.forEach((g) => g.dispose());
    // 3 x 2 lamp faces on the front of the frame
    const lampParts: THREE.BufferGeometry[] = [];
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) lampParts.push(new THREE.CircleGeometry(0.48, 14).translate(-1.35 + c * 1.35, H + 0.05 + r * 1.1, 0.49));
    const lamps = this.own(mergeGeometries(lampParts)!);
    lampParts.forEach((g) => g.dispose());
    const steel = this.std({ color: '#8c929b', metalness: 0.8, roughness: 0.38 });
    const lampMat = this.std({ color: '#e9eef6', emissive: '#fff4e0', emissiveIntensity: this.floodlights > 0 ? 3.2 * this.floodlights : 0.08, roughness: 0.2 });
    this.instances(pole, steel, poles);
    this.instances(frame, steel, poles);
    this.instances(lamps, lampMat, poles, undefined, false);
  }

  /**
   * Paddock behind the pit building: team transporters and motorhomes in each
   * team's colours, hospitality units and a staff car park. All instanced.
   */
  private buildPaddock() {
    if (this.cfg.sceneryDensity < 0.5) return;
    const t = this.track;
    const side = t.layout.pitSide;
    const sStart = -400;
    const sEnd = 100;
    const teams = TEAM_LIVERIES;
    const trucks: THREE.Matrix4[] = [];
    const cabs: THREE.Matrix4[] = [];
    const homes: THREE.Matrix4[] = [];
    const truckCols: THREE.Color[] = [];
    const homeCols: THREE.Color[] = [];
    const tents: THREE.Matrix4[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const place = (rel: number, lateral: number, sx: number, sy: number, sz: number, list: THREE.Matrix4[], yawOff = 0) => {
      const i = t.wrap(Math.round(rel / t.step));
      const lat = lateral * side;
      const x = t.x[i] + t.nx[i] * lat;
      const z = t.z[i] + t.nz[i] * lat;
      q.setFromAxisAngle(up, t.heading(i) + yawOff);
      list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(sx, sy, sz)));
      return { x, z };
    };
    const hw = t.halfWidth;
    const rowA = hw + 22 + 18 + 14; // just behind the garages
    const rowB = rowA + 16;
    const n = Math.min(teams.length, 10);
    for (let k = 0; k < n; k++) {
      const rel = sStart + 30 + k * ((sEnd - sStart - 60) / n);
      const col = new THREE.Color(teams[k % teams.length].primary);
      // transporter (trailer + cab) parked parallel to the garages
      place(rel, rowA, 2.6, 4.1, 13.6, trucks);
      truckCols.push(col);
      place(rel + 8.4, rowA, 2.5, 3.2, 2.4, cabs);
      // motorhome / hospitality unit behind it
      place(rel, rowB, 6, 6.5, 14, homes);
      homeCols.push(col.clone().lerp(new THREE.Color('#e9e9ea'), 0.55));
    }
    // hospitality tents along the back
    for (let rel = sStart + 20; rel < sEnd - 20; rel += 34) place(rel, rowB + 16, 9, 4, 9, tents);
    if (!trucks.length) return;
    const box = this.own(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    const tentGeo = this.own(new THREE.ConeGeometry(0.72, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0));
    const paint = this.std({ roughness: 0.35, metalness: 0.3 });
    this.instances(box, paint, trucks, truckCols);
    this.instances(box, this.std({ color: '#d7d9dd', roughness: 0.4, metalness: 0.4 }), cabs);
    const homeMat = this.std({ roughness: 0.25, metalness: 0.5, envMapIntensity: 1.2 });
    this.instances(box, homeMat, homes, homeCols);
    if (tents.length) this.instances(tentGeo, this.std({ color: '#f4f4f2', roughness: 0.8, side: THREE.DoubleSide }), tents);
    // the paddock is busy ground: keep trees and houses away from it
    const mid = t.wrap(Math.round((sStart + sEnd) / 2 / t.step));
    const lat = (rowB + 8) * side;
    this.exclusions.push({ x: t.x[mid] + t.nx[mid] * lat, z: t.z[mid] + t.nz[mid] * lat, r: (sEnd - sStart) / 2 + 40 });
  }

  private crowdGeo: [THREE.BufferGeometry, THREE.BufferGeometry] | null = null;

  /** Seated spectator (body + head), facing -x (toward the track). */
  private spectatorGeometry(): [THREE.BufferGeometry, THREE.BufferGeometry] {
    if (this.crowdGeo) return this.crowdGeo;
    const shade = (g: THREE.BufferGeometry, v: number) => {
      const c = new Float32Array(g.attributes.position.count * 3).fill(v);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.deleteAttribute('uv');
      return g;
    };
    const torso = shade(new THREE.BoxGeometry(0.3, 0.52, 0.42).translate(0.08, 0.34, 0), 1);
    const thighs = shade(new THREE.BoxGeometry(0.42, 0.15, 0.36).translate(-0.12, 0.08, 0), 0.32);
    const shins = shade(new THREE.BoxGeometry(0.13, 0.46, 0.32).translate(-0.33, -0.16, 0), 0.28);
    const body = this.own(mergeGeometries([torso, thighs, shins])!);
    const head = this.own(new THREE.IcosahedronGeometry(0.11, 0).translate(0.06, 0.74, 0));
    torso.dispose();
    thighs.dispose();
    shins.dispose();
    this.crowdGeo = [body, head];
    return this.crowdGeo;
  }

  /** Instanced 3D crowd for a grandstand; swapped out (LOD) beyond ~250 m. */
  private makeCrowd(rows: number, stepD: number, stepH: number, length: number): THREE.Object3D {
    const [bodyGeo, headGeo] = this.spectatorGeometry();
    const seat = 0.62;
    const perRow = Math.floor(length / seat);
    const mats: THREE.Matrix4[] = [];
    const shirts: THREE.Color[] = [];
    const skins: THREE.Color[] = [];
    const palette = ['#d1121b', '#f2f2f2', '#1d4ed8', '#f59e0b', '#16a34a', '#18181b', '#e5e7eb', '#9333ea', '#facc15', '#0ea5e9', '#f97316', '#be123c'];
    const skinTones = ['#f1c7a5', '#e0ac87', '#c68a63', '#a8694a', '#7a4a32', '#5c3a28'];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < perRow; k++) {
        if (this.rng() > 0.82) continue; // empty seats
        const x = r * stepD + 0.55;
        const y = 1.2 + r * stepH;
        const z = -length / 2 + seat / 2 + k * seat + (this.rng() - 0.5) * 0.08;
        q.setFromAxisAngle(up, (this.rng() - 0.5) * 0.5);
        const sc = 0.9 + this.rng() * 0.2;
        mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sc, sc, sc)));
        shirts.push(new THREE.Color(palette[Math.floor(this.rng() * palette.length)]));
        skins.push(new THREE.Color(skinTones[Math.floor(this.rng() * skinTones.length)]));
      }
    }
    const bodyMat = this.std({ vertexColors: true, roughness: 0.9 });
    const headMat = this.std({ roughness: 0.75 });
    const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, mats.length);
    const heads = new THREE.InstancedMesh(headGeo, headMat, mats.length);
    mats.forEach((m, n) => {
      bodies.setMatrixAt(n, m);
      heads.setMatrixAt(n, m);
      bodies.setColorAt(n, shirts[n]);
      heads.setColorAt(n, skins[n]);
    });
    bodies.computeBoundingSphere();
    heads.computeBoundingSphere();
    const near = new THREE.Group();
    near.add(bodies, heads);
    const lod = new THREE.LOD();
    lod.name = 'crowd';
    lod.addLevel(near, 0);
    lod.addLevel(new THREE.Object3D(), 200);
    return lod;
  }

  /** Braking distance boards, marshal posts and TV camera towers. */
  private buildTrackside() {
    const t = this.track;
    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    // ---- braking boards: 300 / 200 / 100 m before every heavy-braking corner ----
    const boardMats: THREE.Matrix4[][] = [[], [], []];
    const lookAhead = Math.round(60 / t.step);
    const runUp = Math.round(250 / t.step);
    let last = -1e9;
    for (let i = 0; i < t.n; i++) {
      let turn = 0;
      for (let k = 0; k < lookAhead; k++) turn += Math.abs(t.curvature[t.wrap(i + k)]) * t.step;
      if (turn < 0.9 || i * t.step - last < 400) continue;
      let before = 0;
      for (let k = 1; k <= runUp; k++) before += Math.abs(t.curvature[t.wrap(i - k)]) * t.step;
      if (before > 0.35) continue;
      last = i * t.step;
      for (let b = 0; b < 3; b++) {
        const j = t.wrap(i - Math.round(((b + 1) * 100) / t.step));
        for (const side of [1, -1] as const) {
          const wall = side > 0 ? t.wallL[j] : t.wallR[j];
          const lat = (wall + 1.6) * side;
          const x = t.x[j] + t.nx[j] * lat;
          const z = t.z[j] + t.nz[j] * lat;
          if (!this.clear(x, z, 0.5)) continue;
          q.setFromAxisAngle(up, t.heading(j) + Math.PI);
          boardMats[b].push(new THREE.Matrix4().compose(new THREE.Vector3(x, 1.5, z), q, new THREE.Vector3(1, 1, 1)));
        }
      }
    }
    const boardGeo = this.own(new THREE.BoxGeometry(1.4, 1.4, 0.12));
    boardMats.forEach((list, b) => {
      if (!list.length) return;
      const mat = this.std({ map: this.tex.distanceBoard(b + 1), roughness: 0.5 });
      const mesh = new THREE.InstancedMesh(boardGeo, mat, list.length);
      list.forEach((m, n) => mesh.setMatrixAt(n, m));
      mesh.computeBoundingSphere();
      mesh.castShadow = this.cfg.shadows && this.cfg.sceneryShadows;
      this.group.add(mesh);
    });
    // ---- marshal posts every ~350 m, alternating sides ----
    const postMats: THREE.Matrix4[] = [];
    const every = Math.round(350 / t.step);
    let side: 1 | -1 = 1;
    for (let i = Math.round(150 / t.step); i < t.n; i += every) {
      side = side === 1 ? -1 : 1;
      const wall = side > 0 ? t.wallL[i] : t.wallR[i];
      const lat = (wall + 3.2) * side;
      const x = t.x[i] + t.nx[i] * lat;
      const z = t.z[i] + t.nz[i] * lat;
      if (!this.clear(x, z, 1.5)) continue;
      q.setFromAxisAngle(up, t.heading(i) + (side > 0 ? -Math.PI / 2 : Math.PI / 2));
      postMats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, 1, 1)));
      this.exclusions.push({ x, z, r: 3 });
    }
    if (postMats.length) {
      const hut = this.own(mergeGeometries([
        new THREE.BoxGeometry(2.2, 2.3, 2.0).translate(0, 1.15, 0),
        new THREE.BoxGeometry(2.6, 0.18, 2.4).translate(0, 2.4, 0),
      ])!);
      const flagPole = this.own(new THREE.CylinderGeometry(0.04, 0.04, 3.4, 5).translate(-0.9, 2.2, -0.9));
      const flag = this.own(new THREE.PlaneGeometry(0.8, 0.55).translate(-0.5, 3.55, -0.9));
      const parts: [THREE.BufferGeometry, THREE.Material][] = [
        [hut, this.std({ color: '#f0eee8', roughness: 0.7 })],
        [flagPole, this.std({ color: '#9aa0a8', metalness: 0.7, roughness: 0.35 })],
        [flag, this.std({ color: '#ff8a00', roughness: 0.8, side: THREE.DoubleSide })],
      ];
      for (const [g, m] of parts) {
        const mesh = new THREE.InstancedMesh(g, m, postMats.length);
        postMats.forEach((pm, n) => mesh.setMatrixAt(n, pm));
        mesh.computeBoundingSphere();
        mesh.castShadow = this.cfg.shadows && this.cfg.sceneryShadows;
        this.group.add(mesh);
      }
    }
    // ---- TV camera towers on the outside of the biggest corners ----
    if (this.cfg.sceneryDensity >= 0.5) {
      const towerMats: THREE.Matrix4[] = [];
      let lastT = -1e9;
      for (let i = 0; i < t.n; i += 5) {
        if (Math.abs(t.curvature[i]) < 0.012 || i * t.step - lastT < 900) continue;
        const sideT: 1 | -1 = t.curvature[i] > 0 ? -1 : 1;
        const wall = sideT > 0 ? t.wallL[i] : t.wallR[i];
        const lat = (wall + 9) * sideT;
        const x = t.x[i] + t.nx[i] * lat;
        const z = t.z[i] + t.nz[i] * lat;
        if (!this.clear(x, z, 3)) continue;
        lastT = i * t.step;
        q.setFromAxisAngle(up, Math.atan2(t.x[i] - x, t.z[i] - z));
        towerMats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, 1, 1)));
        this.exclusions.push({ x, z, r: 5 });
      }
      if (towerMats.length) {
        const legs: THREE.BufferGeometry[] = [];
        for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) legs.push(new THREE.BoxGeometry(0.12, 7, 0.12).translate(lx, 3.5, lz));
        for (let y = 1.2; y < 7; y += 1.8) {
          legs.push(new THREE.BoxGeometry(2.1, 0.07, 0.07).translate(0, y, -1), new THREE.BoxGeometry(2.1, 0.07, 0.07).translate(0, y, 1));
          legs.push(new THREE.BoxGeometry(0.07, 0.07, 2.1).translate(-1, y, 0), new THREE.BoxGeometry(0.07, 0.07, 2.1).translate(1, y, 0));
        }
        const scaffold = this.own(mergeGeometries(legs)!);
        legs.forEach((g) => g.dispose());
        const deckParts = [
          new THREE.BoxGeometry(2.6, 0.15, 2.6).translate(0, 7.05, 0),
          new THREE.BoxGeometry(0.5, 0.45, 0.9).translate(0, 7.5, 0.4),
          new THREE.BoxGeometry(1.8, 0.1, 2.0).translate(0, 9.2, 0),
        ];
        const deck = this.own(mergeGeometries(deckParts)!);
        deckParts.forEach((g) => g.dispose());
        const steel = this.std({ color: '#8a9099', metalness: 0.75, roughness: 0.4 });
        const deckMat = this.std({ color: '#2a2c31', roughness: 0.6 });
        for (const [g, m] of [[scaffold, steel], [deck, deckMat]] as [THREE.BufferGeometry, THREE.Material][]) {
          const mesh = new THREE.InstancedMesh(g, m, towerMats.length);
          towerMats.forEach((tm, n) => mesh.setMatrixAt(n, tm));
          mesh.computeBoundingSphere();
          mesh.castShadow = this.cfg.shadows && this.cfg.sceneryShadows;
          this.group.add(mesh);
        }
      }
    }
  }

  /** Local buildings beyond the circuit, styled per landscape (farmhouses, chalets, villas, desert blocks). */
  private buildLandmarks() {
    const t = this.track;
    const th = this.theme;
    const count = Math.round((th.id === 'coastal' ? 90 : 60) * this.cfg.sceneryDensity);
    if (count < 6 || this.cfg.sceneryDensity < 0.5) return; // Low keeps its draw-call budget
    const styles: Record<string, { wall: string[]; roof: string[]; flat: boolean; h: [number, number] }> = {
      parkland: { wall: ['#b8664a', '#c9b79a', '#e8e2d4', '#9c5a40'], roof: ['#3d3a3a', '#5a4a44', '#6b3a2a'], flat: false, h: [5, 8] },
      desert: { wall: ['#e2c8a0', '#d8b48a', '#efe0c4', '#c9a27a'], roof: ['#cdb08a'], flat: true, h: [4, 9] },
      alpine: { wall: ['#7a5236', '#8a6040', '#f0ece4'], roof: ['#3a3634', '#4a3a30', '#5a5a5e'], flat: false, h: [6, 10] },
      coastal: { wall: ['#f4f1ea', '#f1e6d2', '#e9eef2', '#f6dcc4'], roof: ['#b5552e', '#c4643a', '#a34a2a'], flat: false, h: [5, 14] },
    };
    const st = styles[th.id];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < t.n; i++) {
      minX = Math.min(minX, t.x[i]);
      maxX = Math.max(maxX, t.x[i]);
      minZ = Math.min(minZ, t.z[i]);
      maxZ = Math.max(maxZ, t.z[i]);
    }
    const walls: THREE.Matrix4[] = [];
    const roofs: THREE.Matrix4[] = [];
    const wallCols: THREE.Color[] = [];
    const roofCols: THREE.Color[] = [];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    // villages: a few cluster centres, houses scattered around each
    const centres: [number, number][] = [];
    for (let k = 0; k < 60 && centres.length < 5; k++) {
      const x = minX - 300 + this.rng() * (maxX - minX + 600);
      const z = minZ - 300 + this.rng() * (maxZ - minZ + 600);
      if (this.clear(x, z, 90)) centres.push([x, z]);
    }
    if (!centres.length) return;
    for (let k = 0; k < count * 4 && walls.length < count; k++) {
      const [cx, cz] = centres[k % centres.length];
      const x = cx + (this.rng() - 0.5) * 220;
      const z = cz + (this.rng() - 0.5) * 220;
      if (!this.clear(x, z, 40)) continue;
      const w = 7 + this.rng() * 6;
      const d = 6 + this.rng() * 5;
      const h = st.h[0] + this.rng() * (st.h[1] - st.h[0]);
      const y = this.groundY(x, z) - 0.3;
      q.setFromAxisAngle(up, this.rng() * Math.PI);
      walls.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, h, d)));
      wallCols.push(new THREE.Color(st.wall[Math.floor(this.rng() * st.wall.length)]));
      const roofH = st.flat ? 0.4 : th.id === 'alpine' ? d * 0.55 : d * 0.38;
      roofs.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y + h, z), q, new THREE.Vector3(w * 1.08, roofH, d * 1.12)));
      roofCols.push(new THREE.Color(st.roof[Math.floor(this.rng() * st.roof.length)]));
      this.exclusions.push({ x, z, r: Math.max(w, d) });
    }
    if (!walls.length) return;
    const wallGeo = this.own(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    let roofGeo: THREE.BufferGeometry;
    if (st.flat) roofGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    else {
      // triangular prism (gable roof), ridge along x
      const shape = new THREE.Shape([new THREE.Vector2(-0.5, 0), new THREE.Vector2(0.5, 0), new THREE.Vector2(0, 1)]);
      roofGeo = new THREE.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false });
      roofGeo.translate(0, 0, -0.5);
      roofGeo.rotateY(Math.PI / 2);
    }
    this.own(roofGeo);
    const make = (g: THREE.BufferGeometry, mats: THREE.Matrix4[], cols: THREE.Color[], rough: number) => {
      const mesh = new THREE.InstancedMesh(g, this.std({ roughness: rough }), mats.length);
      mats.forEach((m, n) => {
        mesh.setMatrixAt(n, m);
        mesh.setColorAt(n, cols[n]);
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = this.cfg.shadows && this.cfg.sceneryShadows && this.cfg.shadowMapSize >= 2048;
      mesh.receiveShadow = this.cfg.shadows;
      this.group.add(mesh);
    };
    make(wallGeo, walls, wallCols, 0.85);
    make(roofGeo, roofs, roofCols, 0.7);
  }

  private buildHills() {
    const t = this.track;
    const th = this.theme;
    let cx = 0, cz = 0;
    for (let i = 0; i < t.n; i++) {
      cx += t.x[i];
      cz += t.z[i];
    }
    cx /= t.n;
    cz /= t.n;
    const r0 = 1500;
    const r1 = Math.min(3200, this.cfg.drawDistance * 0.92);
    const seg = this.cfg.sceneryDensity >= 0.8 ? 160 : 96;
    const rings = 8;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const lowC = new THREE.Color(th.hillLow);
    const highC = new THREE.Color(th.hillHigh);
    const snowC = th.snow ? new THREE.Color(th.snow) : null;
    const seaC = new THREE.Color('#1d5d7a');
    const tmp = new THREE.Color();
    const seed = (t.layout.id.length * 13) % 7;
    const maxH = 75 * 3.2 * th.hillHeight;
    for (let r = 0; r <= rings; r++) {
      const f = r / rings;
      const rad = r0 + (r1 - r0) * f;
      for (let s = 0; s <= seg; s++) {
        const a = (s / seg) * Math.PI * 2;
        const n = Math.sin(a * 3 + seed) + 0.6 * Math.sin(a * 7 + 1.3 + seed) + 0.35 * Math.sin(a * 17 + 2.1) + 0.2 * Math.sin(a * 31 + f * 4);
        let h = Math.max(0, (n + 1.6) * 75 * th.hillHeight * Math.min(1, f * 1.8) * (0.7 + 0.3 * Math.sin(f * Math.PI)));
        const px = cx + Math.cos(a) * rad;
        const pz = cz + Math.sin(a) * rad;
        const sea = t.layout.seaZ !== undefined && pz < t.layout.seaZ - 200;
        if (sea) h = -2; // the ring dips under the sea on the coast
        pos.push(px, h - 2, pz);
        if (sea) tmp.copy(seaC);
        else {
          tmp.copy(lowC).lerp(highC, Math.min(1, h / (maxH * 0.6)));
          if (snowC && h > maxH * 0.42) tmp.lerp(snowC, Math.min(1, (h - maxH * 0.42) / (maxH * 0.12)));
        }
        col.push(tmp.r, tmp.g, tmp.b);
        if (r > 0 && s > 0) {
          const a0 = (r - 1) * (seg + 1) + s - 1;
          const b0 = a0 + 1;
          const c0 = r * (seg + 1) + s - 1;
          const d0 = c0 + 1;
          idx.push(a0, b0, c0, b0, d0, c0);
        }
      }
    }
    const g = this.own(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const hills = new THREE.Mesh(g, this.std({ vertexColors: true, roughness: 1, flatShading: this.cfg.sceneryDensity < 0.8, side: THREE.DoubleSide }));
    hills.name = 'hills';
    this.group.add(hills);
  }

  /** Coastal circuits: open sea beyond the marina, a quay wall and moored boats. */
  private buildSea() {
    const t = this.track;
    const seaZ = t.layout.seaZ;
    if (seaZ === undefined) return;
    let cx = 0;
    for (let i = 0; i < t.n; i++) cx += t.x[i];
    cx /= t.n;
    const water = new THREE.Mesh(
      this.own(new THREE.PlaneGeometry(9000, 4000, 1, 1)),
      this.waterMaterial(),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.set(cx, 0.06, seaZ - 2000);
    water.receiveShadow = this.cfg.shadows;
    water.name = 'sea';
    this.group.add(water);
    // quay wall along the shoreline
    const quay = new THREE.Mesh(this.own(new THREE.BoxGeometry(9000, 1.4, 4)), this.std({ map: this.tex.concrete(), roughness: 0.9 }));
    quay.position.set(cx, 0.2, seaZ + 1);
    this.group.add(quay);
    // moored boats: white hulls with masts, instanced
    const n = Math.round(8 + this.cfg.sceneryDensity * 22);
    const hull = this.own(new THREE.BoxGeometry(3.2, 1.4, 11).translate(0, 0.6, 0));
    const cabin = this.own(new THREE.BoxGeometry(2.2, 1.2, 4).translate(0, 1.8, -1));
    const mast = this.own(new THREE.CylinderGeometry(0.08, 0.08, 12, 4).translate(0, 7.3, 0.5));
    const hullM = new THREE.InstancedMesh(hull, this.std({ color: '#f4f4f2', roughness: 0.4 }), n);
    const cabinM = new THREE.InstancedMesh(cabin, this.std({ color: '#d9dde2', roughness: 0.4 }), n);
    const mastM = new THREE.InstancedMesh(mast, this.std({ color: '#c9ccd1', metalness: 0.7, roughness: 0.3 }), n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let k = 0; k < n; k++) {
      const x = cx - 700 + k * (1400 / n) + this.rng() * 18;
      const z = seaZ - 14 - (k % 2) * 16 - this.rng() * 6;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2 + (this.rng() - 0.5) * 0.2);
      m.compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(1, 1, 0.8 + this.rng() * 0.5));
      hullM.setMatrixAt(k, m);
      cabinM.setMatrixAt(k, m);
      mastM.setMatrixAt(k, m);
    }
    for (const im of [hullM, cabinM, mastM]) {
      im.computeBoundingSphere();
      im.castShadow = this.cfg.shadows && this.cfg.sceneryShadows && this.cfg.shadowMapSize >= 2048;
      this.group.add(im);
    }
  }

  private waterTime: { value: number } | null = null;

  /** Sea surface: glossy, with animated wave normals on medium+ (reflects the sky through IBL). */
  private waterMaterial() {
    const m = this.std({ color: '#0d4a66', roughness: 0.08, metalness: 0.0, envMapIntensity: 1.1 });
    if (this.cfg.name === 'LOW') {
      m.roughness = 0.2;
      return m;
    }
    const time = { value: 0 };
    this.waterTime = time;
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSeaWorld;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvSeaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSeaWorld;\nuniform float uTime;')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            vec2 p = vSeaWorld.xz;
            float t = uTime;
            vec2 d = vec2(0.0);
            d += vec2(0.6, 0.8) * cos(dot(p, vec2(0.6, 0.8)) * 0.35 + t * 1.3) * 0.5;
            d += vec2(-0.7, 0.4) * cos(dot(p, vec2(-0.7, 0.4)) * 0.9 + t * 2.1) * 0.3;
            d += vec2(0.2, -0.9) * cos(dot(p, vec2(0.2, -0.9)) * 2.3 + t * 3.0) * 0.18;
            float fade = exp(-length(vSeaWorld - cameraPosition) * 0.002);
            vec3 wn = normalize(vec3(-d.x * 0.18 * fade, 1.0, -d.y * 0.18 * fade));
            normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
          }`,
        );
    };
    m.customProgramCacheKey = () => 'sea-waves';
    return m;
  }

  /** Per-frame animation (sea waves). */
  private windTime: { value: number } | null = null;

  update(time: number) {
    if (this.waterTime) this.waterTime.value = time;
    if (this.windTime) this.windTime.value = time;
  }

  dispose() {
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !(o as THREE.Mesh).geometry.userData.shared) (o as THREE.Mesh).geometry.dispose();
    });
    for (const d of this.disposables) d.dispose();
  }
}
