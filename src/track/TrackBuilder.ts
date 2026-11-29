import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PIT, type Track, type Surface } from './Track';
import { THEMES } from './Themes';
import type { TextureFactory } from '../graphics/Textures';
import type { GraphicsConfig } from '../graphics/GraphicsSettings';
import { applyWetness } from '../graphics/WetSurface';
import type { TrackProps } from '../models/Loaders';
import { applyGroundVariation } from './Terrain';

const CHUNK = 100; // samples per chunk (200 m) so each piece can be frustum-culled

type RibbonFn = (i: number) => [number, number, number, number] | null; // latA, yA, latB, yB

/**
 * Builds the drivable surface and its immediate surroundings: asphalt,
 * kerbs, shoulders, gravel/run-off, barriers, catch fences, grid and gantry.
 * All long strips are split into chunks for frustum culling.
 */
export class TrackBuilder {
  readonly group = new THREE.Group();
  private lights: THREE.MeshStandardMaterial[] = [];
  private materials: THREE.Material[] = [];

  constructor(private track: Track, private tex: TextureFactory, private cfg: GraphicsConfig, private wetness = 0, private props: TrackProps | null = null) {
    this.group.name = 'track';
    this.buildSurfaces();
    this.buildWalls();
    this.buildStartArea();
    this.buildFinishFlags();
    this.buildOuterKerbs();
  }

  private mat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  /** Quad strip along samples [i0, i1). */
  private ribbon(i0: number, i1: number, fn: RibbonFn, vScale: number, alongIsU = false, uScale = 1): THREE.BufferGeometry | null {
    const t = this.track;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let prevValid = false;
    for (let k = i0; k <= i1; k++) {
      const i = t.wrap(k);
      const r = fn(i);
      if (!r) {
        prevValid = false;
        continue;
      }
      let [la, ya, lb, yb] = r;
      // flat strips must run left→right so they face up
      if (la < lb) [la, ya, lb, yb] = [lb, yb, la, ya];
      const along = k * t.step * vScale;
      pos.push(t.x[i] + t.nx[i] * la, ya, t.z[i] + t.nz[i] * la);
      pos.push(t.x[i] + t.nx[i] * lb, yb, t.z[i] + t.nz[i] * lb);
      if (alongIsU) uv.push(along, 0, along, uScale);
      else uv.push(0, along, uScale, along);
      const v = pos.length / 3 - 2;
      if (prevValid) idx.push(v - 2, v - 1, v, v - 1, v + 1, v);
      prevValid = true;
    }
    if (idx.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  private addChunks(fn: RibbonFn, material: THREE.Material, opts: { vScale: number; alongIsU?: boolean; uScale?: number; shadows?: boolean; name: string }) {
    const t = this.track;
    for (let c = 0; c < t.n; c += CHUNK) {
      const g = this.ribbon(c, Math.min(c + CHUNK, t.n), fn, opts.vScale, opts.alongIsU, opts.uScale ?? 1);
      if (!g) continue;
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, material);
      m.name = opts.name;
      m.receiveShadow = this.cfg.shadows;
      m.castShadow = !!opts.shadows && this.cfg.shadows && this.cfg.sceneryShadows;
      m.matrixAutoUpdate = false;
      this.group.add(m);
    }
  }

  private buildSurfaces() {
    const t = this.track;
    const hw = t.halfWidth;
    const asphalt = this.mat(
      new THREE.MeshStandardMaterial({
        map: this.tex.asphalt(),
        roughnessMap: this.cfg.textureSize >= 512 ? this.tex.asphaltRoughness() : null,
        roughness: 0.92,
        metalness: 0,
        envMapIntensity: 0.35,
      }),
    );
    if (this.cfg.surfaceDetail) {
      asphalt.normalMap = this.tex.asphaltNormal();
      asphalt.normalScale.set(0.16, 0.16);
    }
    applyWetness(asphalt, this.wetness);
    this.addChunks((_i) => [hw, 0.03, -hw, 0.03], asphalt, { vScale: 1 / 14, name: 'asphalt' });

    const shoulder = this.mat(new THREE.MeshStandardMaterial({ map: this.tex.asphalt(), color: '#8a8a90', roughness: 0.95 }));
    applyWetness(shoulder, this.wetness);
    const sw = t.shoulder;
    this.addChunks((i) => (t.kerbL[i] ? [hw + t.kerbWidth, 0.02, hw + sw, 0.02] : [hw, 0.02, hw + sw, 0.02]), shoulder, { vScale: 1 / 14, uScale: 0.1, name: 'shoulder' });
    this.addChunks((i) => (t.kerbR[i] ? [-hw - sw, 0.02, -hw - t.kerbWidth, 0.02] : [-hw - sw, 0.02, -hw, 0.02]), shoulder, { vScale: 1 / 14, uScale: 0.1, name: 'shoulder' });

    // Kerbs: raised, slightly angled strips
    const kerb = this.mat(new THREE.MeshStandardMaterial({ map: this.tex.kerb(), roughness: 0.6 }));
    if (this.cfg.surfaceDetail) {
      kerb.normalMap = this.tex.kerbNormal();
      kerb.normalScale.set(0.9, 0.9);
    }
    applyWetness(kerb, this.wetness * 0.8, false);
    const kw = t.kerbWidth;
    this.addChunks((i) => (t.kerbL[i] ? [hw + kw, 0.08, hw - 0.05, 0.035] : null), kerb, { vScale: 1 / 6, name: 'kerb' });
    this.addChunks((i) => (t.kerbR[i] ? [-hw + 0.05, 0.035, -hw - kw, 0.08] : null), kerb, { vScale: 1 / 6, name: 'kerb' });

    // Run-off zones beyond the shoulder
    const zoneMat: Partial<Record<Surface, THREE.Material>> = {
      gravel: this.mat(new THREE.MeshStandardMaterial({ map: this.tex.gravel(), roughness: 1 })),
      runoff: this.mat(applyWetness(new THREE.MeshStandardMaterial({ map: this.tex.runoff(), roughness: 0.9 }), this.wetness)),
    };
    for (const z of ['gravel', 'runoff'] as const) {
      this.addChunks((i) => (t.zoneL[i] === z ? [t.wallL[i] - 0.3, 0.015, hw + sw, 0.015] : null), zoneMat[z]!, { vScale: 1 / 10, uScale: 3, name: z });
      this.addChunks((i) => (t.zoneR[i] === z ? [-hw - sw, 0.015, -t.wallR[i] + 0.3, 0.015] : null), zoneMat[z]!, { vScale: 1 / 10, uScale: 3, name: z });
    }

    // Ground plane, centred on the circuit, textured for the theme
    const theme = THEMES[t.layout.theme];
    const groundTex = (theme.ground === 'sand' ? this.tex.sand() : this.tex.grass()).clone();
    groundTex.repeat.set(500, 500);
    groundTex.needsUpdate = true;
    this.mat(groundTex as unknown as THREE.Material); // tracked for disposal via dispose()
    let cx = 0;
    let cz = 0;
    for (let i = 0; i < t.n; i++) {
      cx += t.x[i];
      cz += t.z[i];
    }
    cx /= t.n;
    cz /= t.n;
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(6000, 6000),
      this.mat(applyGroundVariation(new THREE.MeshStandardMaterial({ map: groundTex, color: theme.groundColor, roughness: 1, normalMap: this.groundNormal(theme.ground === 'sand', groundTex.repeat) }))),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(cx, 0, cz);
    ground.receiveShadow = this.cfg.shadows;
    ground.name = 'ground';
    this.group.add(ground);
  }

  private buildWalls() {
    const t = this.track;
    const wall = this.mat(new THREE.MeshStandardMaterial({ map: this.tex.barrier(), roughness: 0.7, side: THREE.DoubleSide }));
    const h = 1.1;
    // no outer barrier in front of the pit garages (the building is the boundary there)
    const pitSide = t.layout.pitSide;
    const garage = (i: number, sideSign: number) => {
      if (sideSign !== pitSide || !t.pitZone[i]) return false;
      const rel = t.relS(i * t.step);
      return rel > -405 && rel < 105;
    };
    const L = (i: number) => !garage(i, 1);
    const R = (i: number) => !garage(i, -1);
    this.addChunks((i) => (L(i) ? [t.wallL[i], 0, t.wallL[i], h] : null), wall, { vScale: 1 / 8.8, alongIsU: true, shadows: true, name: 'barrier' });
    this.addChunks((i) => (R(i) ? [-t.wallR[i], 0, -t.wallR[i], h] : null), wall, { vScale: 1 / 8.8, alongIsU: true, shadows: true, name: 'barrier' });
    // top cap (concrete) gives the barrier visual thickness
    const cap = this.mat(new THREE.MeshStandardMaterial({ color: '#c9c9c9', roughness: 0.8 }));
    this.addChunks((i) => (L(i) ? [t.wallL[i] + 0.35, h, t.wallL[i], h] : null), cap, { vScale: 1, name: 'barrier-cap' });
    this.addChunks((i) => (R(i) ? [-t.wallR[i], h, -t.wallR[i] - 0.35, h] : null), cap, { vScale: 1, name: 'barrier-cap' });

    // pit wall: concrete divider between the track and the pit lane, with a cap and fence
    const pw = (t.halfWidth + PIT.wallInner + 0.3) * pitSide;
    const pitWallMat = this.mat(new THREE.MeshStandardMaterial({ color: '#d4d4d6', roughness: 0.75, side: THREE.DoubleSide }));
    this.addChunks((i) => (t.pitWall[i] ? [pw, 0, pw, 1.0] : null), pitWallMat, { vScale: 1, alongIsU: true, shadows: true, name: 'pit-wall' });
    this.addChunks((i) => (t.pitWall[i] ? [pw + 0.3, 1.0, pw - 0.3, 1.0] : null), cap, { vScale: 1, name: 'pit-wall-cap' });

    if (this.cfg.catchFences) {
      const fenceTex = this.tex.fence();
      const fence = this.mat(
        new THREE.MeshStandardMaterial({ map: fenceTex, transparent: false, alphaTest: 0.4, side: THREE.DoubleSide, metalness: 0.6, roughness: 0.4 }),
      );
      this.addChunks((i) => (t.pitWall[i] ? [pw, 1.0, pw, 3.2] : null), fence, { vScale: 1 / 1.6, alongIsU: true, uScale: 1.4, name: 'pit-fence' });
      this.addChunks((i) => (L(i) ? [t.wallL[i] + 0.2, h, t.wallL[i] + 0.2, 4.2] : null), fence, { vScale: 1 / 1.6, alongIsU: true, uScale: 2, name: 'fence' });
      this.addChunks((i) => (R(i) ? [-t.wallR[i] - 0.2, h, -t.wallR[i] - 0.2, 4.2] : null), fence, { vScale: 1 / 1.6, alongIsU: true, uScale: 2, name: 'fence' });
      // posts: one instanced mesh for the whole lap
      const every = Math.round(8 / t.step);
      const count = Math.floor(t.n / every) * 2;
      const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 4.3, 0.12), this.mat(new THREE.MeshStandardMaterial({ color: '#6b7078', metalness: 0.7, roughness: 0.4 })), count);
      const m = new THREE.Matrix4();
      let k = 0;
      for (let i = 0; i < t.n && k < count; i += every) {
        for (const side of [1, -1]) {
          if (garage(i, side)) continue;
          const off = side > 0 ? t.wallL[i] + 0.25 : -t.wallR[i] - 0.25;
          m.makeTranslation(t.x[i] + t.nx[i] * off, 2.15, t.z[i] + t.nz[i] * off);
          posts.setMatrixAt(k++, m);
        }
      }
      posts.count = k;
      posts.computeBoundingSphere();
      posts.name = 'fence-posts';
      this.group.add(posts);
    }
  }

  private buildStartArea() {
    const t = this.track;
    const hw = t.halfWidth;
    // start/finish checker line
    const checker = this.tex.checker().clone();
    checker.repeat.set(10, 1);
    checker.needsUpdate = true;
    const line = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, 1.6), this.mat(new THREE.MeshStandardMaterial({ map: checker, roughness: 0.7 })));
    line.position.set(t.x[0], 0.045, t.z[0]);
    line.rotation.set(-Math.PI / 2, t.heading(0), 0, 'YXZ');
    this.group.add(line);

    // grid slots (instanced white markings)
    const slots = 24;
    const markGeo = mergeGeometries([
      new THREE.PlaneGeometry(2.6, 0.25).rotateX(-Math.PI / 2),
      new THREE.PlaneGeometry(0.2, 2).rotateX(-Math.PI / 2).translate(-1.2, 0, 1),
      new THREE.PlaneGeometry(0.2, 2).rotateX(-Math.PI / 2).translate(1.2, 0, 1),
    ])!;
    const marks = new THREE.InstancedMesh(markGeo, this.mat(new THREE.MeshStandardMaterial({ color: '#f0f0f0', roughness: 0.6 })), slots);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (let k = 0; k < slots; k++) {
      const p = this.gridSlot(k);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.heading + Math.PI);
      const fx = Math.sin(p.heading) * 3.1;
      const fz = Math.cos(p.heading) * 3.1;
      m.compose(new THREE.Vector3(p.x + fx, 0.04, p.z + fz), q, new THREE.Vector3(1, 1, 1));
      marks.setMatrixAt(k, m);
    }
    marks.computeBoundingSphere();
    marks.receiveShadow = this.cfg.shadows;
    this.group.add(marks);

    // start light gantry: the detailed prop when loaded, else the built-in one below
    const gi0 = t.wrap(Math.round(10 / t.step));
    if (this.buildPropGantry(gi0, hw * 2 + 6)) return;
    const gantry = new THREE.Group();
    const steel = this.mat(new THREE.MeshStandardMaterial({ color: '#202226', metalness: 0.6, roughness: 0.4 }));
    const span = hw * 2 + 6;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span, 1.2, 1.0), steel);
    beam.position.y = 7.2;
    const brand = new THREE.Mesh(new THREE.PlaneGeometry(span * 0.6, 0.9), this.mat(new THREE.MeshStandardMaterial({ map: this.tex.advert('velocity'), roughness: 0.5 })));
    brand.position.set(0, 7.2, -0.52);
    brand.rotation.y = Math.PI;
    const brand2 = brand.clone();
    brand2.position.z = 0.52;
    brand2.rotation.y = 0;
    for (const x of [-span / 2 + 0.4, span / 2 - 0.4]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 7.8, 0.6), steel);
      post.position.set(x, 3.9, 0);
      post.castShadow = this.cfg.shadows && this.cfg.sceneryShadows;
      gantry.add(post);
    }
    // 5 light pods x 2 lamps
    for (let p = 0; p < 5; p++) {
      const lampMat = this.mat(new THREE.MeshStandardMaterial({ color: '#220404', emissive: '#ff1010', emissiveIntensity: 0, roughness: 0.3 }));
      this.lights.push(lampMat);
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.7, 1.5, 0.3), steel);
      const px = (p - 2) * 1.1;
      pod.position.set(px, 6.0, -0.4);
      gantry.add(pod);
      for (const ly of [5.65, 6.3]) {
        const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), lampMat);
        lamp.position.set(px, ly, -0.56);
        lamp.rotation.y = Math.PI;
        gantry.add(lamp);
      }
    }
    beam.castShadow = this.cfg.shadows && this.cfg.sceneryShadows;
    gantry.add(beam, brand, brand2);
    const gi = t.wrap(Math.round(10 / t.step));
    gantry.position.set(t.x[gi], 0, t.z[gi]);
    gantry.rotation.y = t.heading(gi);
    this.group.add(gantry);
  }

  private groundNormal(sand: boolean, repeat: THREE.Vector2): THREE.Texture | null {
    if (!this.cfg.surfaceDetail) return null;
    const n = this.tex.groundNormal(sand).clone();
    n.repeat.copy(repeat);
    n.needsUpdate = true;
    this.mat(n as unknown as THREE.Material); // tracked for disposal
    return n;
  }

  /** All drivable asphalt merged into one geometry (used for wet-track reflections). */
  roadGeometry(): THREE.BufferGeometry | null {
    const parts: THREE.BufferGeometry[] = [];
    this.group.traverse((o) => {
      if (o.name === 'asphalt' && (o as THREE.Mesh).isMesh) parts.push((o as THREE.Mesh).geometry);
    });
    if (!parts.length) return null;
    return mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g), false);
  }

  /** Yaw that lays a prop's local +x along the track at sample i. */
  private alongYaw(i: number) {
    return Math.atan2(-this.track.tz[i], this.track.tx[i]);
  }

  /**
   * Start-light gantry from the props pack: spans the track, its five lamps
   * become the start lights (each gets its own material so it can light up).
   * Returns false when the prop isn't available (the built-in gantry is used).
   */
  private buildPropGantry(gi: number, span: number): boolean {
    const src = this.props?.startLights;
    if (!src) return false;
    const t = this.track;
    const gantry = src.clone(true);
    const size = new THREE.Box3().setFromObject(src).getSize(new THREE.Vector3());
    gantry.scale.setScalar(span / Math.max(1, size.x));
    const lamps: THREE.Mesh[] = [];
    gantry.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = this.cfg.shadows && this.cfg.sceneryShadows;
      m.receiveShadow = this.cfg.shadows;
      if (/^Light_\d/.test(m.name)) lamps.push(m);
    });
    lamps.sort((a, b) => a.name.localeCompare(b.name));
    for (const lamp of lamps) {
      const mat = this.mat((lamp.material as THREE.MeshStandardMaterial).clone());
      mat.color.set('#2a0505');
      mat.emissive = new THREE.Color('#ff1414');
      mat.emissiveIntensity = 0;
      lamp.material = mat;
      this.lights.push(mat);
    }
    gantry.position.set(t.x[gi], 0, t.z[gi]);
    // lamps face the grid (approaching cars)
    gantry.rotation.y = t.heading(gi) + Math.PI;
    this.group.add(gantry);
    // chequered flags on top of both gantry posts
    const flag = this.props?.flag;
    if (flag) {
      for (const side of [-1, 1]) {
        const g = new THREE.Group();
        for (const p of flag.parts) g.add(new THREE.Mesh(p.geometry, p.material));
        // gantry-local units (the gantry is scaled to the track width)
        g.position.set(side * (size.x / 2 - 0.25), size.y - 0.05, 0);
        g.rotation.y = side > 0 ? Math.PI : 0;
        gantry.add(g);
      }
    }
    return true;
  }

  /** Chequered flags on the barriers either side of the finish line. */
  private buildFinishFlags() {
    const flag = this.props?.flag;
    if (!flag) return;
    const t = this.track;
    const i = 0;
    for (const side of [1, -1] as const) {
      const wall = side > 0 ? t.wallL[i] : t.wallR[i];
      const lat = (wall - 0.3) * side;
      const g = new THREE.Group();
      for (const p of flag.parts) {
        const m = new THREE.Mesh(p.geometry, p.material);
        m.castShadow = this.cfg.shadows && this.cfg.sceneryShadows;
        g.add(m);
      }
      g.scale.setScalar(1.4);
      g.position.set(t.x[i] + t.nx[i] * lat, 1.1, t.z[i] + t.nz[i] * lat);
      // the cloth points along the track, toward oncoming cars
      g.rotation.y = this.alongYaw(i) + Math.PI;
      this.group.add(g);
    }
  }

  /**
   * Flat outer kerbs (props pack) laid edge to edge beyond the main kerbs on
   * the tightest corners, instanced per 200 m chunk so each chunk is culled.
   */
  private buildOuterKerbs() {
    const kerb = this.props?.kerb;
    if (!kerb || this.cfg.sceneryDensity < 0.8) return; // High and Ultra only
    const t = this.track;
    const len = Math.max(0.5, kerb.size.x);
    const every = Math.max(1, Math.round(len / t.step));
    const chunks = new Map<number, THREE.Matrix4[]>();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < t.n; i += every) {
      if (Math.abs(t.curvature[i]) < 0.009) continue;
      for (const side of [1, -1] as const) {
        const has = side > 0 ? t.kerbL[i] : t.kerbR[i];
        if (!has) continue;
        const lat = (t.halfWidth + t.kerbWidth + kerb.size.z / 2 + 0.05) * side;
        q.setFromAxisAngle(up, this.alongYaw(i));
        const m = new THREE.Matrix4().compose(new THREE.Vector3(t.x[i] + t.nx[i] * lat, 0.012, t.z[i] + t.nz[i] * lat), q, new THREE.Vector3(1, 1, 1));
        const c = Math.floor(i / 100);
        if (!chunks.has(c)) chunks.set(c, []);
        chunks.get(c)!.push(m);
      }
    }
    for (const mats of chunks.values()) {
      for (const p of kerb.parts) {
        const mesh = new THREE.InstancedMesh(p.geometry, p.material, mats.length);
        mats.forEach((m, n) => mesh.setMatrixAt(n, m));
        mesh.computeBoundingSphere();
        mesh.receiveShadow = this.cfg.shadows;
        mesh.name = 'outer-kerb';
        this.group.add(mesh);
      }
    }
  }

  /** World pose for starting grid slot k (0 = pole). Staggered 2-wide grid behind the line. */
  gridSlot(k: number) {
    const t = this.track;
    const back = 12 + k * 8;
    const i = t.wrap(-Math.round(back / t.step));
    const lat = k % 2 === 0 ? 3 : -3;
    return { index: i, lateral: lat, x: t.x[i] + t.nx[i] * lat, z: t.z[i] + t.nz[i] * lat, heading: t.heading(i) };
  }

  /** Lights 0..5 lit; -1 turns all off. */
  setStartLights(n: number) {
    this.lights.forEach((m, i) => {
      m.emissiveIntensity = i < n ? 6 : 0;
    });
  }

  dispose() {
    this.group.traverse((o) => {
      // prop geometry is shared between worlds (and owned by the props loader)
      if ((o as THREE.Mesh).isMesh && !(o as THREE.Mesh).geometry.userData.shared) (o as THREE.Mesh).geometry.dispose();
    });
    for (const m of this.materials) (m as { dispose?: () => void }).dispose?.();
  }
}
