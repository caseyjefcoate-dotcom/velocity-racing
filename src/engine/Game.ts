import * as THREE from 'three';
import { RenderPipeline } from './RenderPipeline';
import { PerfMonitor } from './PerfMonitor';
import { Input } from './Input';
import { detectDevice } from './DeviceProfile';
import { PRESETS, type ConcretePreset, type GraphicsConfig, type PresetName } from '../graphics/GraphicsSettings';
import { TextureFactory } from '../graphics/Textures';
import { Environment } from '../graphics/Environment';
import type { Weather } from '../graphics/Weather';
import { WetReflection } from '../graphics/WetSurface';
import { Spray } from '../graphics/Spray';
import { Track } from '../track/Track';
import { getLayout, type TimeOfDay } from '../track/TrackDefinition';
import { TrackBuilder } from '../track/TrackBuilder';
import { Scenery } from '../track/Scenery';
import { Terrain } from '../track/Terrain';
import { THEMES } from '../track/Themes';
import { CarFactory, CarVisual, loadCarAsset, prepareCars } from '../models/CarModel';
import { profileStore } from '../state/profile';
import { getLivery } from '../models/Liveries';
import { ChaseCamera } from '../camera/ChaseCamera';
import { EngineAudio } from '../audio/EngineAudio';
import { RaceSession } from '../modes/RaceSession';
import type { RaceConfig, RaceResult } from '../modes/RaceTypes';
import { CAMERA_MODES, settingsStore, submitLap, type Settings } from '../state/settings';
import { CarPhysics } from '../vehicle/CarPhysics';
import type { PoseTuple } from '../modes/RaceSession';
import type { Compound } from '../vehicle/Tyres';
import { playUi } from '../audio/UiSounds';
import { BASE_SPEC } from '../vehicle/CarSpec';

export interface StandingRow {
  name: string;
  color: string;
  gap: string;
  isPlayer: boolean;
}

/** Mutable per-frame data read by the HUD without React re-renders. */
export interface Telemetry {
  speed: number; // m/s
  gear: number;
  rpm: number;
  redline: number;
  throttle: number;
  brake: number;
  lap: number;
  laps: number;
  position: number;
  carCount: number;
  lapTime: number;
  lastLap: number | null;
  bestLap: number | null;
  sectors: (number | null)[];
  bestSectors: (number | null)[];
  lights: number;
  lightsOut: boolean;
  phase: string;
  wrongWay: boolean;
  tc: boolean;
  slipstream: boolean;
  compound: Compound;
  tyreWear: number;
  nextCompound: Compound;
  pitPhase: string;
  pitRequested: boolean;
  pitService: number;
  pitStops: number;
  lastStopTime: number;
  tyreWearOn: boolean;
  brakeAssist: boolean;
  online: boolean;
  surface: string;
  standings: StandingRow[];
  dots: { x: number; z: number; color: string; player: boolean }[];
  fps: number;
  renderScale: number;
  preset: ConcretePreset;
  drawCalls: number;
  triangles: number;
}

export type GameEvent =
  | { type: 'loading'; text: string }
  | { type: 'ready' }
  | { type: 'pause' }
  | { type: 'finished'; result: RaceResult }
  | { type: 'lap'; time: number; personalBest: boolean; mode: RaceConfig['mode'] };

interface World {
  key: string;
  track: Track;
  textures: TextureFactory;
  builder: TrackBuilder;
  scenery: Scenery;
  terrain: Terrain | null;
  env: Environment;
  factory: CarFactory;
  reflection: WetReflection | null;
  spray: Spray | null;
}

export class Game {
  private pipeline: RenderPipeline;
  private scene = new THREE.Scene();
  private chase: ChaseCamera;
  private input = new Input();
  readonly audio = new EngineAudio();
  private perf = new PerfMonitor();
  private cfg: GraphicsConfig;
  private world: World | null = null;
  private tracks = new Map<string, Track>();
  private asset: THREE.Group | null = null;
  private session: RaceSession | null = null;
  private visuals = new Map<string, CarVisual>();
  private showcase: { visual: CarVisual; phys: CarPhysics } | null = null;
  private mode: 'menu' | 'race' = 'menu';
  private paused = false;
  private raf = 0;
  private clock = 0;
  private lastPlayerLap: number | null = null;
  private finishedEmitted = false;
  private settings: Settings;
  /** Online: outgoing pose sink, set while connected to a lobby. */
  private net: { sendPoses: (poses: [string, PoseTuple][]) => void } | null = null;
  private netTimer = 0;
  /** Online races can't be paused; the menu just blocks input. */
  private inputBlocked = false;
  private unsub: () => void;
  private resizeObs: ResizeObserver;
  private currentLayout = 'kestrel-gp';
  private currentTod: TimeOfDay = 'day';
  private currentWeather: Weather = 'clear';
  readonly telemetry: Telemetry;
  private velTmp = new THREE.Vector3();

  constructor(private canvas: HTMLCanvasElement, private emit: (e: GameEvent) => void) {
    this.pipeline = new RenderPipeline(canvas);
    this.settings = settingsStore.get();
    this.cfg = PRESETS[this.resolvePreset(this.settings.preset)];
    this.chase = new ChaseCamera(1, this.cfg.drawDistance);
    this.telemetry = this.emptyTelemetry();
    this.pipeline.dynamicEnabled = this.settings.dynamicResolution;
    this.audio.setVolumes(this.settings.masterVolume, this.settings.engineVolume);
    this.audio.setView(this.settings.cameraMode);
    this.chase.distanceScale = this.settings.cameraDistance;
    const unsubSettings = settingsStore.subscribe(() => this.onSettings(settingsStore.get()));
    let lastCar = profileStore.get().selectedCar;
    const unsubProfile = profileStore.subscribe(() => {
      const car = profileStore.get().selectedCar;
      if (car !== lastCar && this.mode === 'menu') this.showMenu();
      lastCar = car;
    });
    this.unsub = () => {
      unsubSettings();
      unsubProfile();
    };
    this.input.on('pause', () => {
      if (this.mode === 'race') this.emit({ type: 'pause' });
    });
    this.input.on('reset', () => {
      if (this.mode === 'race' && !this.paused && this.session?.phase === 'racing') {
        this.session.resetPlayer();
        this.chase.snap();
      }
    });
    this.input.on('pit', () => {
      if (this.mode === 'race' && !this.paused && this.session) {
        this.session.togglePitRequest();
        playUi('pit');
      }
    });
    this.input.on('tyre', () => {
      if (this.mode === 'race' && !this.paused && this.session) {
        this.session.cycleNextCompound();
        playUi('toggle');
      }
    });
    this.input.on('camera', () => {
      if (this.mode !== 'race') return;
      const i = CAMERA_MODES.indexOf(settingsStore.get().cameraMode);
      settingsStore.set({ cameraMode: CAMERA_MODES[(i + 1) % CAMERA_MODES.length] });
    });
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(canvas.parentElement ?? canvas);
    this.resize();
  }

  private emptyTelemetry(): Telemetry {
    return {
      speed: 0, gear: 1, rpm: 0, redline: BASE_SPEC.redline, throttle: 0, brake: 0, lap: 0, laps: 0, position: 1, carCount: 1,
      lapTime: 0, lastLap: null, bestLap: null, sectors: [null, null, null], bestSectors: [null, null, null], lights: 0,
      lightsOut: false, phase: 'grid', wrongWay: false, tc: false, slipstream: false, compound: 'medium', tyreWear: 0, nextCompound: 'medium', pitPhase: 'none', pitRequested: false, pitService: 0, pitStops: 0, lastStopTime: 0, tyreWearOn: true, brakeAssist: false, online: false, surface: 'road', standings: [], dots: [], fps: 60,
      renderScale: 1, preset: this.cfg.name, drawCalls: 0, triangles: 0,
    };
  }

  resolvePreset(p: PresetName): ConcretePreset {
    return p === 'AUTO' ? detectDevice().recommended : p;
  }

  get isOnlineRace(): boolean {
    return this.mode === 'race' && !!this.session?.online;
  }

  get activePreset(): ConcretePreset {
    return this.cfg.name;
  }

  async init() {
    this.emit({ type: 'loading', text: 'Loading VF-26 model' });
    this.asset = await loadCarAsset();
    this.emit({ type: 'loading', text: 'Building Kestrel Valley' });
    await nextFrame();
    this.ensureWorld(this.currentLayout, this.currentTod);
    this.showMenu();
    this.loop();
    this.emit({ type: 'ready' });
  }

  private getTrack(layoutId: string) {
    let t = this.tracks.get(layoutId);
    if (!t) {
      t = new Track(getLayout(layoutId));
      this.tracks.set(layoutId, t);
    }
    return t;
  }

  /** Builds (or reuses) the visual world for a layout / time of day / preset. */
  private ensureWorld(layoutId: string, tod: TimeOfDay, weather: Weather = this.currentWeather) {
    const key = `${layoutId}|${tod}|${weather}|${this.cfg.name}`;
    if (this.world?.key === key) return;
    this.disposeWorld();
    const cfg = this.cfg;
    const track = this.getTrack(layoutId);
    const textures = new TextureFactory(cfg.textureSize, Math.min(cfg.anisotropy, this.pipeline.renderer.capabilities.getMaxAnisotropy()));
    const env = new Environment(this.scene, this.pipeline.renderer, cfg, tod, track.layout.theme, weather);
    const builder = new TrackBuilder(track, textures, cfg, env.wetness);
    const theme = THEMES[track.layout.theme];
    const terrain = cfg.terrainCell > 0 ? new Terrain(track, theme, cfg, theme.ground === 'sand' ? textures.sand() : textures.grass()) : null;
    const scenery = new Scenery(track, textures, cfg, terrain);
    this.scene.add(builder.group, scenery.group);
    if (terrain) this.scene.add(terrain.group);
    let reflection: WetReflection | null = null;
    if (cfg.wetReflectionScale > 0 && env.wetness >= 0.5) {
      const road = builder.roadGeometry();
      if (road) {
        const size = this.reflectionSize();
        reflection = new WetReflection(road, size.x, size.y, env.wetness);
        road.dispose();
        this.scene.add(reflection.mesh);
      }
    }
    let spray: Spray | null = null;
    if (env.profile.rain > 0 && cfg.sceneryDensity >= 0.8) {
      spray = new Spray(cfg.name === 'ULTRA' ? 2400 : 1400, env.profile.rain);
      this.scene.add(spray.points);
    }
    const factory = new CarFactory(this.asset!, cfg, textures.blob());
    this.world = { key, track, textures, builder, scenery, terrain, env, factory, reflection, spray };
    this.syncSpraySize();
    this.currentLayout = layoutId;
    this.currentTod = tod;
    this.currentWeather = weather;
    this.chase.camera.far = cfg.drawDistance * 1.05;
    this.chase.camera.updateProjectionMatrix();
    this.pipeline.applyConfig(cfg, this.scene, this.chase.camera);
    // warm up shader programs so the first race frame doesn't stutter
    this.pipeline.renderer.compile(this.scene, this.chase.camera);
  }

  private disposeWorld() {
    if (!this.world) return;
    this.clearVisuals();
    const w = this.world;
    this.scene.remove(w.builder.group, w.scenery.group);
    w.builder.dispose();
    w.scenery.dispose();
    w.terrain?.dispose();
    w.env.dispose();
    w.factory.dispose();
    w.textures.dispose();
    w.reflection?.dispose();
    w.spray?.dispose();
    this.scene.clear();
    this.scene.fog = null;
    this.pipeline.renderer.renderLists.dispose();
    this.world = null;
  }

  private clearVisuals() {
    for (const v of this.visuals.values()) this.scene.remove(v.root);
    this.visuals.clear();
    if (this.showcase) this.scene.remove(this.showcase.visual.root);
    this.showcase = null;
  }

  /** Menu / garage background: the player's car parked on the grid with an orbiting camera. */
  showMenu() {
    this.mode = 'menu';
    this.session = null;
    this.paused = false;
    this.audio.silence();
    this.ensureWorld(this.currentLayout, this.currentTod);
    const liveryId = settingsStore.get().garageLivery;
    const carId = profileStore.get().selectedCar;
    const token = ++this.menuToken;
    // load the selected car's model first if needed, then swap it in
    void prepareCars([carId]).then(() => {
      if (token === this.menuToken && this.mode === 'menu') this.placeShowcase(liveryId, carId);
    });
    if (!this.showcase) this.placeShowcase(liveryId, 'vf26');
  }

  private menuToken = 0;

  /** Garage preview: show a car / livery on the showcase without buying or equipping it. */
  preview(carId: string, liveryId: string) {
    if (this.mode !== 'menu') return;
    const token = ++this.menuToken;
    void prepareCars([carId]).then(() => {
      if (token === this.menuToken && this.mode === 'menu') this.placeShowcase(liveryId, carId);
    });
  }

  private placeShowcase(liveryId: string, carId: string) {
    this.clearVisuals();
    const w = this.world!;
    const visual = w.factory.create(carId, getLivery(liveryId), true);
    const phys = new CarPhysics(BASE_SPEC);
    phys.place(w.track, w.track.wrap(-Math.round(60 / w.track.step)), -2);
    visual.sync(phys, 1);
    this.scene.add(visual.root);
    this.showcase = { visual, phys };
  }

  async startRace(config: RaceConfig) {
    this.emit({ type: 'loading', text: 'Preparing grid' });
    await nextFrame();
    this.ensureWorld(config.layoutId, config.timeOfDay, config.weather ?? 'clear');
    const w = this.world!;
    const carIds = [config.playerCar, config.aiCar, ...(config.online?.entrants.map((e) => e.carId) ?? [])];
    await prepareCars(carIds).catch((err) => console.warn('Car model failed to load, using VF-26', err));
    this.clearVisuals();
    const session = new RaceSession(config, w.track, (k) => w.builder.gridSlot(k));
    session.onLight = (n, go) => {
      w.builder.setStartLights(go ? 0 : n);
      if (n > 0 || go) this.audio.beep(go);
    };
    w.builder.setStartLights(0);
    for (const e of session.entrants) {
      const v = w.factory.create(e.carId, getLivery(e.liveryId), e.isPlayer);
      this.visuals.set(e.id, v);
      this.scene.add(v.root);
      v.sync(e.phys, 1);
    }
    this.session = session;
    this.mode = 'race';
    this.paused = false;
    this.inputBlocked = false;
    this.finishedEmitted = false;
    this.lastPlayerLap = null;
    this.chase.setMode(settingsStore.get().cameraMode);
    this.chase.snap();
    this.perf.reset();
    this.emit({ type: 'ready' });
  }

  restart() {
    if (this.session) void this.startRace(this.session.config);
  }

  setPaused(p: boolean) {
    if (this.session?.online) {
      this.inputBlocked = p;
      return;
    }
    this.paused = p;
    if (p) this.audio.silence();
  }

  quitToMenu() {
    this.showMenu();
  }

  /** Connects the online pose stream (null to disconnect). */
  attachNet(net: { sendPoses: (poses: [string, PoseTuple][]) => void } | null) {
    this.net = net;
  }

  receivePose(id: string, pose: PoseTuple) {
    this.session?.applyRemote(id, pose);
  }

  /** Marks every remote car that hasn't finished as retired (host ended the race / connection lost). */
  endRemoteCars() {
    const s = this.session;
    if (!s) return;
    for (const e of s.entrants) if (e.kind === 'remote' && e.finishTime === null) s.markDisconnected(e.id);
  }

  playerLeft(id: string) {
    this.session?.markDisconnected(id);
  }

  /** Returns a decimated centreline for the minimap. */
  minimapPath(): { d: string; viewBox: string } {
    const t = this.session?.track ?? this.world?.track;
    if (!t) return { d: '', viewBox: '0 0 1 1' };
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    let d = '';
    for (let i = 0; i < t.n; i += 8) {
      d += `${i === 0 ? 'M' : 'L'}${t.x[i].toFixed(0)} ${t.z[i].toFixed(0)}`;
      minX = Math.min(minX, t.x[i]);
      maxX = Math.max(maxX, t.x[i]);
      minZ = Math.min(minZ, t.z[i]);
      maxZ = Math.max(maxZ, t.z[i]);
    }
    const pad = 40;
    return { d: d + 'Z', viewBox: `${minX - pad} ${minZ - pad} ${maxX - minX + pad * 2} ${maxZ - minZ + pad * 2}` };
  }

  private onSettings(s: Settings) {
    const prev = this.settings;
    this.settings = s;
    this.pipeline.dynamicEnabled = s.dynamicResolution;
    if (!s.dynamicResolution) this.pipeline.dynScale = 1;
    this.audio.setVolumes(s.masterVolume, s.engineVolume);
    this.audio.setView(s.cameraMode);
    this.chase.setMode(s.cameraMode);
    this.chase.distanceScale = s.cameraDistance;
    if (prev.preset !== s.preset) this.applyPreset(s.preset);
    if (prev.garageLivery !== s.garageLivery && this.mode === 'menu') this.showMenu();
  }

  private applyPreset(p: PresetName) {
    const next = PRESETS[this.resolvePreset(p)];
    if (next.name === this.cfg.name) return;
    this.cfg = next;
    const session = this.session;
    const mode = this.mode;
    this.ensureWorld(this.currentLayout, this.currentTod);
    if (mode === 'race' && session) {
      // rebuild car visuals against the new world while keeping race state
      const w = this.world!;
      for (const e of session.entrants) {
        const v = w.factory.create(e.carId, getLivery(e.liveryId), e.isPlayer);
        this.visuals.set(e.id, v);
        this.scene.add(v.root);
      }
      session.onLight = (n, go) => w.builder.setStartLights(go ? 0 : n);
    } else {
      this.showMenu();
    }
  }

  private syncSpraySize() {
    this.world?.spray?.setViewportHeight(this.pipeline.renderer.domElement.height || 720);
  }

  /** Wet-track mirror texture size: a preset-defined fraction of the drawing buffer. */
  private reflectionSize() {
    const el = this.canvas.parentElement ?? this.canvas;
    const k = this.cfg.wetReflectionScale * Math.min(window.devicePixelRatio || 1, this.cfg.maxPixelRatio);
    return new THREE.Vector2((el.clientWidth || window.innerWidth) * k, (el.clientHeight || window.innerHeight) * k);
  }

  private resize() {
    const el = this.canvas.parentElement ?? this.canvas;
    const w = el.clientWidth || window.innerWidth;
    const h = el.clientHeight || window.innerHeight;
    this.pipeline.resize(w, h);
    this.chase.resize(w / h);
    if (this.world?.reflection) {
      const s = this.reflectionSize();
      this.world.reflection.setSize(s.x, s.y);
    }
    this.syncSpraySize();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const ms = this.perf.tick();
    const dt = Math.min(ms / 1000, 1 / 20);
    this.clock += dt;
    const w = this.world;
    if (!w) return;

    if (this.mode === 'race' && this.session) this.updateRace(dt);
    else if (this.showcase) {
      const p = this.showcase.phys;
      this.chase.orbit(new THREE.Vector3(p.x, 0, p.z), this.clock, 8.5, 2.4);
      w.env.follow(new THREE.Vector3(p.x, 0, p.z), this.chase.camera, this.clock);
    }

    w.scenery.update(this.clock);
    this.world?.reflection?.arm();
    this.pipeline.render(this.scene, this.chase.camera);
    this.pipeline.updateDynamicResolution(ms, dt);
    const info = this.pipeline.renderer.info.render;
    this.telemetry.fps = this.perf.fps;
    this.telemetry.renderScale = this.pipeline.pixelRatio;
    this.telemetry.preset = this.cfg.name;
    this.telemetry.drawCalls = info.calls;
    this.telemetry.triangles = info.triangles;
  };

  /** Dev tooling: the AI drives the player's car in the current race (for recording footage). */
  setAutopilot(on: boolean) {
    if (this.session) this.session.autopilot = on;
  }

  /**
   * Dev tooling: renders the same AI-driven lap on each preset and reports
   * world build time, GPU-synced frame time, draw calls, triangles and memory.
   */
  async benchmark(layoutId = 'kestrel-gp', presets: ConcretePreset[] = ['LOW', 'MEDIUM', 'HIGH', 'ULTRA'], views = 24) {
    const out: Record<string, unknown>[] = [];
    const gl = this.pipeline.renderer.getContext();
    const px = new Uint8Array(4);
    const dyn = this.pipeline.dynamicEnabled;
    this.pipeline.dynamicEnabled = false;
    for (const p of presets) {
      this.cfg = PRESETS[p];
      this.disposeWorld();
      const t0 = performance.now();
      this.ensureWorld(layoutId, this.currentTod);
      const build = performance.now() - t0;
      await this.startRace({
        mode: 'quick', layoutId, timeOfDay: this.currentTod, laps: 1, playerName: 'Bench', playerLivery: settingsStore.get().garageLivery,
        upgrades: { engine: 0, aero: 0, brakes: 0, grip: 0 }, rivals: [], difficulty: 0.95, handling: 'arcade', playerCar: 'vf26', aiCar: 'vf26',
      });
      this.setAutopilot(true);
      this.simulate(9);
      let total = 0;
      let worst = 0;
      let calls = 0;
      let tris = 0;
      // GPU time per frame via timer queries when available, else CPU+sync time
      const gl2 = gl as WebGL2RenderingContext;
      const timer = gl2.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number } | null;
      let cpu = 0;
      for (let v = 0; v < views; v++) {
        this.simulate(2.5);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const q = timer ? gl2.createQuery() : null;
        if (q && timer) gl2.beginQuery(timer.TIME_ELAPSED_EXT, q);
        const a = performance.now();
        this.world?.reflection?.arm();
        this.pipeline.render(this.scene, this.chase.camera);
        cpu += performance.now() - a;
        if (q && timer) gl2.endQuery(timer.TIME_ELAPSED_EXT);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let ms = performance.now() - a;
        if (q) {
          for (let tries = 0; tries < 50 && !gl2.getQueryParameter(q, gl2.QUERY_RESULT_AVAILABLE); tries++) await new Promise((r) => setTimeout(r, 5));
          if (gl2.getQueryParameter(q, gl2.QUERY_RESULT_AVAILABLE)) ms = (gl2.getQueryParameter(q, gl2.QUERY_RESULT) as number) / 1e6;
          gl2.deleteQuery(q);
        }
        total += ms;
        worst = Math.max(worst, ms);
        calls += this.pipeline.renderer.info.render.calls;
        tris += this.pipeline.renderer.info.render.triangles;
      }
      const mem = this.pipeline.renderer.info.memory;
      const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
      out.push({
        preset: p,
        buildMs: Math.round(build),
        gpuMs: +(total / views).toFixed(2),
        cpuMs: +(cpu / views).toFixed(2),
        worstGpuMs: +worst.toFixed(2),
        drawCalls: Math.round(calls / views),
        trianglesK: Math.round(tris / views / 1000),
        geometries: mem.geometries,
        textures: mem.textures,
        heapMB: heap ? Math.round(heap / 1048576) : null,
        canvas: `${this.pipeline.renderer.domElement.width}x${this.pipeline.renderer.domElement.height}`,
      });
    }
    this.pipeline.dynamicEnabled = dyn;
    this.cfg = PRESETS[this.resolvePreset(this.settings.preset)];
    this.showMenu();
    return out;
  }

  /** Advances the race with a fixed timestep independent of rAF (automated tests / dev tooling). */
  simulate(seconds: number, dt = 1 / 60) {
    if (this.mode !== 'race' || !this.session) return;
    for (let t = 0; t < seconds; t += dt) this.updateRace(dt);
    this.world?.reflection?.arm();
    this.pipeline.render(this.scene, this.chase.camera);
  }

  private updateRace(dt: number) {
    const session = this.session!;
    const w = this.world!;
    const s = this.settings;
    if (!this.paused) {
      let input = this.input.read(dt, s.steeringSensitivity);
      if (this.inputBlocked) input = { throttle: 0, brake: 0.3, steer: 0, handbrake: false };
      session.update(dt, input, { stability: s.stabilityAssist, traction: s.tractionControl, steering: s.steeringAssist, braking: s.brakeAssist });
      if (session.online && this.net) {
        this.netTimer += dt;
        if (this.netTimer >= 1 / 15) {
          this.netTimer = 0;
          this.net.sendPoses(session.localPoses());
        }
      }
      const p = session.player.phys;
      if (p.wallHit > 2) {
        this.chase.impulse(Math.min(1, p.wallHit / 12));
        this.audio.impact(p.wallHit);
      }
      this.audio.updatePlayer(p, true);
    }
    for (const e of session.entrants) this.visuals.get(e.id)?.sync(e.phys, this.paused ? 0 : dt);
    if (w.spray && !this.paused) w.spray.update(dt, session.entrants.filter((e) => !e.disconnected).map((e) => e.phys));
    const player = session.player;
    this.chase.update(player.phys, this.paused ? 0.0001 : dt);
    if (!this.paused) {
      const others = session.entrants.filter((e) => e !== player && !e.disconnected).map((e) => ({ id: e.id, phys: e.phys }));
      this.audio.updateOthers(this.chase.camera, others, dt);
    }
    const ph = player.phys;
    this.velTmp.set(Math.sin(ph.heading) * ph.u, 0, Math.cos(ph.heading) * ph.u);
    w.env.follow(new THREE.Vector3(ph.x, 0, ph.z), this.chase.camera, this.clock, this.velTmp);

    // lap events
    if (player.lastLap !== null && player.lastLap !== this.lastPlayerLap) {
      this.lastPlayerLap = player.lastLap;
      const pb = submitLap(session.config.layoutId, player.lastLap);
      this.emit({ type: 'lap', time: player.lastLap, personalBest: pb, mode: session.config.mode });
    }
    if (session.resultsReady && !this.finishedEmitted) {
      this.finishedEmitted = true;
      this.audio.silence();
      this.emit({ type: 'finished', result: session.results() });
    }
    this.fillTelemetry(session);
  }

  private fillTelemetry(session: RaceSession) {
    const t = this.telemetry;
    const p = session.player;
    const ph = p.phys;
    t.speed = Math.abs(ph.u);
    t.gear = ph.gear;
    t.rpm = ph.rpm;
    t.redline = ph.spec.redline;
    t.throttle = ph.throttle;
    t.brake = ph.brake;
    t.lap = Math.max(1, Math.min(p.lapCount, session.totalLaps));
    t.laps = session.totalLaps;
    t.position = session.positionOf(p);
    t.carCount = session.entrants.length;
    t.lapTime = session.phase === 'countdown' ? 0 : p.lapCount >= 1 || session.config.mode !== 'timetrial' ? session.time - p.lapStart : 0;
    t.lastLap = p.lastLap;
    t.bestLap = p.bestLap;
    t.sectors = p.sectors;
    t.bestSectors = p.bestSectors;
    t.lights = session.lightsOn;
    t.lightsOut = session.phase === 'racing' && session.time < 2;
    t.phase = session.phase;
    t.wrongWay = session.wrongWay;
    t.tc = ph.tcActive;
    t.slipstream = p.slipstream > 0.35;
    t.compound = ph.compound;
    t.tyreWear = ph.tyreWear;
    t.tyreWearOn = ph.wearRate > 0;
    t.nextCompound = p.pit.nextCompound;
    t.pitPhase = p.pit.phase;
    t.pitRequested = p.pit.requested;
    t.pitService = p.pit.service;
    t.pitStops = p.pit.stops;
    t.lastStopTime = p.pit.lastStopTime;
    t.brakeAssist = session.brakeAssistActive;
    t.online = session.online;
    t.surface = ph.surface;
    t.standings = session.entrants.map((e) => ({
      name: e.name,
      color: getLivery(e.liveryId).primary,
      gap: session.gapToLeader(e),
      isPlayer: e.isPlayer,
    }));
    t.dots = session.entrants.map((e) => ({ x: e.phys.x, z: e.phys.z, color: getLivery(e.liveryId).primary, player: e.isPlayer }));
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.unsub();
    this.resizeObs.disconnect();
    this.input.dispose();
    this.disposeWorld();
    this.pipeline.dispose();
  }
}

function nextFrame() {
  // setTimeout (not rAF) so loading also progresses in background tabs
  return new Promise<void>((r) => setTimeout(r, 30));
}
