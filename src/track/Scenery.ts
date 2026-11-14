import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PIT, type Track } from './Track';
import { BRANDS } from '../models/Brands';
import { THEMES, type FloraKind, type Theme } from './Themes';
import type { TextureFactory } from '../graphics/Textures';
import type { GraphicsConfig } from '../graphics/GraphicsSettings';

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

  constructor(private track: Track, private tex: TextureFactory, private cfg: GraphicsConfig) {
    this.group.name = 'scenery';
    this.theme = THEMES[track.layout.theme];
    let seed = 1337;
    this.rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.buildPitComplex();
    this.buildGrandstands();
    this.buildBridge();
    this.buildAdverts();
    if (cfg.sceneryDensity >= 0.5) this.buildTyreWalls();
    this.buildTrees();
    if (cfg.distantHills) this.buildHills();
    this.buildSea();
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
        c.castShadow = cast && this.cfg.shadows;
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
    const garageFront = new THREE.Mesh(this.own(new THREE.PlaneGeometry(length, 6)), this.std({ map: garageTex, roughness: 0.6 }));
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
      mesh.castShadow = this.cfg.shadows;
      this.group.add(mesh);
    });
    if (postMats.length) {
      const posts = new THREE.InstancedMesh(postGeo, this.std({ color: '#3a3d44', metalness: 0.6, roughness: 0.4 }), postMats.length);
      postMats.forEach((m, n) => posts.setMatrixAt(n, m));
      posts.computeBoundingSphere();
      this.group.add(posts);
    }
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
    mesh.castShadow = this.cfg.shadows && this.cfg.shadowMapSize >= 2048;
    mesh.receiveShadow = this.cfg.shadows;
    this.group.add(mesh);
  }

  /** Flora geometry per kind (high / low detail), built once per Scenery. */
  private floraGeometry(kind: FloraKind, hi: boolean): THREE.BufferGeometry[] {
    // returns [trunk-ish part, foliage-ish part] (either may be empty)
    switch (kind) {
      case 'broadleaf':
        return [new THREE.CylinderGeometry(0.25, 0.4, 4, 6).translate(0, 2, 0), new THREE.IcosahedronGeometry(3.4, hi ? 1 : 0).scale(1, 1.15, 1).translate(0, 6.5, 0)];
      case 'conifer':
        return [new THREE.CylinderGeometry(0.22, 0.35, 3, 6).translate(0, 1.5, 0), new THREE.ConeGeometry(2.8, 10, hi ? 9 : 5).translate(0, 7, 0)];
      case 'palm': {
        const trunk = new THREE.CylinderGeometry(0.18, 0.32, 9, 6).translate(0, 4.5, 0);
        trunk.rotateZ(0.08);
        const fronds = new THREE.ConeGeometry(3.6, 1.6, hi ? 9 : 6, 1, true).rotateX(Math.PI).translate(0.7, 9.2, 0);
        return [trunk, fronds];
      }
      case 'cactus': {
        const parts = [
          new THREE.CylinderGeometry(0.42, 0.48, 5, hi ? 8 : 5).translate(0, 2.5, 0),
          new THREE.CylinderGeometry(0.28, 0.3, 1.8, hi ? 6 : 4).translate(0.95, 2.6, 0),
          new THREE.CylinderGeometry(0.28, 0.3, 2.2, hi ? 6 : 4).translate(1.25, 3.4, 0),
          new THREE.CylinderGeometry(0.26, 0.28, 1.4, hi ? 6 : 4).translate(-0.85, 3.2, 0),
          new THREE.CylinderGeometry(0.26, 0.28, 1.8, hi ? 6 : 4).translate(-1.1, 3.9, 0),
        ];
        const m = mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
        parts.forEach((p) => p.dispose());
        return [new THREE.BufferGeometry(), m];
      }
      case 'rock':
        return [new THREE.BufferGeometry(), new THREE.DodecahedronGeometry(2.2, hi ? 1 : 0).scale(1.4, 0.7, 1.1).translate(0, 0.6, 0)];
      case 'shrub':
        return [new THREE.BufferGeometry(), new THREE.IcosahedronGeometry(1.4, hi ? 1 : 0).scale(1.3, 0.75, 1.3).translate(0, 0.8, 0)];
    }
  }

  private floraColor(kind: FloraKind): THREE.Color {
    const th = this.theme;
    const r = this.rng;
    switch (kind) {
      case 'cactus':
        return new THREE.Color().setHSL(0.3 + r() * 0.04, 0.38, 0.28 + r() * 0.06);
      case 'rock':
        return new THREE.Color().setHSL(th.id === 'desert' ? 0.06 + r() * 0.03 : 0.08, th.id === 'desert' ? 0.35 : 0.06, 0.38 + r() * 0.14);
      case 'shrub':
        return new THREE.Color().setHSL(th.id === 'desert' ? 0.15 + r() * 0.05 : 0.25, th.id === 'desert' ? 0.3 : 0.45, 0.3 + r() * 0.08);
      default:
        return new THREE.Color().setHSL(
          th.leafHue[0] + r() * (th.leafHue[1] - th.leafHue[0]),
          0.45 + r() * 0.2,
          th.leafLight[0] + r() * (th.leafLight[1] - th.leafLight[0]),
        );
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
    const CELL = 300;
    type Item = { m: THREE.Matrix4; c: THREE.Color; kind: FloraKind };
    const cells = new Map<string, Item[]>();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    let placed = 0;
    let attempts = 0;
    while (placed < count && attempts < count * 4) {
      attempts++;
      // cluster scenery into woods / outcrops for a natural look
      const x = minX + this.rng() * (maxX - minX);
      const z = minZ + this.rng() * (maxZ - minZ);
      const woods = Math.sin(x * 0.006) * Math.cos(z * 0.0075) + Math.sin((x + z) * 0.003);
      if (woods < -0.2 && this.rng() < 0.75) continue;
      if (!this.clear(x, z, 7)) continue;
      const kind = pickKind();
      const s = (kind === 'rock' ? 0.5 + this.rng() * 1.6 : 0.7 + this.rng() * 0.8);
      q.setFromAxisAngle(up, this.rng() * Math.PI * 2);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), q, new THREE.Vector3(s, s * (0.85 + this.rng() * 0.4), s));
      const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key)!.push({ m, c: this.floraColor(kind), kind });
      placed++;
    }

    const geos = new Map<string, THREE.BufferGeometry>();
    const geo = (kind: FloraKind, hi: boolean, part: 0 | 1) => {
      const key = `${kind}|${hi}|${part}`;
      if (!geos.has(key)) {
        const [a, b] = this.floraGeometry(kind, hi);
        geos.set(`${kind}|${hi}|0`, this.own(a));
        geos.set(`${kind}|${hi}|1`, this.own(b));
      }
      return geos.get(key)!;
    };
    const trunkMat = this.std({ color: '#4a3526', roughness: 1 });
    const palmTrunkMat = this.std({ color: '#8a6a45', roughness: 1 });
    const leafMat = this.std({ roughness: 0.9, flatShading: true, side: THREE.DoubleSide });
    const castTrees = this.cfg.shadows && this.cfg.shadowMapSize >= 2048;

    const makeInst = (g: THREE.BufferGeometry, mat: THREE.Material, items: Item[], colored: boolean) => {
      const mesh = new THREE.InstancedMesh(g, mat, items.length);
      items.forEach((it, n) => {
        mesh.setMatrixAt(n, it.m);
        if (colored) mesh.setColorAt(n, it.c);
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = castTrees;
      mesh.receiveShadow = false;
      return mesh;
    };

    for (const [key, items] of cells) {
      const [cx, cz] = key.split(',').map(Number);
      const lod = new THREE.LOD();
      const center = new THREE.Vector3((cx + 0.5) * CELL, 0, (cz + 0.5) * CELL);
      const build = (hi: boolean) => {
        const g = new THREE.Group();
        for (const [kind] of kinds) {
          const list = items.filter((i) => i.kind === kind);
          if (!list.length) continue;
          const trunk = geo(kind, hi, 0);
          if (trunk.attributes.position) g.add(makeInst(trunk, kind === 'palm' ? palmTrunkMat : trunkMat, list, false));
          g.add(makeInst(geo(kind, hi, 1), leafMat, list, true));
        }
        g.position.copy(center).negate();
        const holder = new THREE.Group();
        holder.add(g);
        return holder;
      };
      lod.addLevel(build(true), 0);
      lod.addLevel(build(false), 260 + this.cfg.sceneryDensity * 200);
      lod.position.copy(center);
      this.group.add(lod);
    }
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
    const hills = new THREE.Mesh(g, this.std({ vertexColors: true, roughness: 1, flatShading: true, side: THREE.DoubleSide }));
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
      this.std({ color: '#0f5675', roughness: 0.18, metalness: 0.0, envMapIntensity: 0.55 }),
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
      im.castShadow = this.cfg.shadows && this.cfg.shadowMapSize >= 2048;
      this.group.add(im);
    }
  }

  dispose() {
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose();
    });
    for (const d of this.disposables) d.dispose();
  }
}
