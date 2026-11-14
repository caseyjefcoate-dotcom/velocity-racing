import * as THREE from 'three';
import type { CarPhysics } from '../vehicle/CarPhysics';
import type { CameraMode } from '../state/settings';
import { audioCore } from './AudioCore';

const WORKLET_URL = `${import.meta.env.BASE_URL}audio/engine-worklet.js`;
const SPEED_OF_SOUND = 343;
const OTHER_VOICES = 3;

/** Estimates engine rpm from road speed for cars whose rpm we don't simulate (remote/AI). */
function rpmFromSpeed(u: number, gears: number[], redline: number, idle: number) {
  const v = Math.max(0, u);
  for (const top of gears) if (v < top * 0.93) return Math.max(idle, (v / top) * redline);
  return redline;
}

/**
 * One engine voice: the cylinder-firing worklet followed by exhaust/body EQ.
 * Falls back to oscillators if AudioWorklet isn't available.
 */
class EngineVoice {
  readonly out: GainNode;
  private node: AudioWorkletNode | null = null;
  private oscs: OscillatorNode[] = [];
  private lowpass: BiquadFilterNode;
  private lastCut = 0;

  constructor(private ctx: AudioContext, worklet: boolean, seed: number, ringHz: number, rich: boolean) {
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 4000;
    this.lowpass.Q.value = 0.7;
    let head: AudioNode = this.lowpass;
    if (rich) {
      // body resonance and exhaust "rasp" peaks
      const body = ctx.createBiquadFilter();
      body.type = 'peaking';
      body.frequency.value = 170;
      body.Q.value = 1.1;
      body.gain.value = 5;
      const rasp = ctx.createBiquadFilter();
      rasp.type = 'peaking';
      rasp.frequency.value = 2300;
      rasp.Q.value = 1.4;
      rasp.gain.value = 3;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 35;
      hp.connect(body).connect(rasp).connect(this.lowpass);
      head = hp;
    }
    this.lowpass.connect(this.out);
    if (worklet) {
      this.node = new AudioWorkletNode(ctx, 'velocity-engine', {
        numberOfInputs: 0,
        outputChannelCount: [1],
        processorOptions: { cylinders: 6, seed, ringHz },
      });
      this.node.connect(head);
    } else {
      for (const [type, mul, g] of [['sawtooth', 1, 0.3], ['square', 0.5, 0.15], ['triangle', 0.25, 0.4]] as const) {
        const o = ctx.createOscillator();
        o.type = type;
        const gn = ctx.createGain();
        gn.gain.value = g;
        o.connect(gn).connect(head);
        o.start();
        (o as OscillatorNode & { mul: number }).mul = mul;
        this.oscs.push(o);
      }
    }
  }

  set(rpm: number, load: number, gain: number, brightness: number) {
    const t = this.ctx.currentTime;
    if (this.node) {
      this.node.parameters.get('rpm')!.setTargetAtTime(rpm, t, 0.012);
      this.node.parameters.get('load')!.setTargetAtTime(load, t, 0.03);
    } else {
      const f = (rpm / 60) * 3;
      for (const o of this.oscs) o.frequency.setTargetAtTime(f * (o as OscillatorNode & { mul: number }).mul, t, 0.02);
    }
    this.lowpass.frequency.setTargetAtTime(brightness, t, 0.05);
    this.out.gain.setTargetAtTime(gain, t, 0.05);
  }

  /** Ignition cut for a gear change. */
  cut(ms: number) {
    if (!this.node) return;
    const t = this.ctx.currentTime;
    if (t - this.lastCut < 0.08) return;
    this.lastCut = t;
    const p = this.node.parameters.get('cut')!;
    p.cancelScheduledValues(t);
    p.setValueAtTime(1, t);
    p.setValueAtTime(0, t + ms / 1000);
  }
}

/**
 * Race audio: synthesised engine (player + up to three nearby cars with 3D
 * positioning and Doppler), turbo and MGU-K whine, tyre scrub and squeal,
 * kerb/gravel/grass rumble, wind, impacts and start beeps. Web Audio only;
 * no recorded samples.
 */
export class EngineAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private engineBus!: GainNode;
  private player: EngineVoice | null = null;
  private others: { voice: EngineVoice; panner: PannerNode; id: string | null }[] = [];
  private turbo!: { osc: OscillatorNode; gain: GainNode };
  private mguk!: { osc: OscillatorNode; gain: GainNode };
  private scrub!: { gain: GainNode; filter: BiquadFilterNode };
  private squeal!: { osc: OscillatorNode; gain: GainNode };
  private kerb!: { osc: OscillatorNode; gain: GainNode };
  private gravel!: GainNode;
  private grass!: GainNode;
  private wind!: { gain: GainNode; filter: BiquadFilterNode };
  private impactLow!: GainNode;
  private impactHigh!: GainNode;
  private volume = 0.7;
  private engineVol = 0.8;
  private view: CameraMode = 'chase';
  private prevGear = 1;
  private lastListener = new THREE.Vector3();
  private listenerVel = new THREE.Vector3();
  private ready = false;

  /** Must be called from a user gesture handler (browser autoplay rules). */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    // shared context; race audio goes to the race bus (master volume is applied by AudioCore)
    const ctx = audioCore.ensure();
    if (!ctx) return;
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(audioCore.race);
    this.engineBus = ctx.createGain();
    this.engineBus.gain.value = this.engineVol;
    this.engineBus.connect(this.master);
    this.buildEffects(ctx);
    const build = (worklet: boolean) => {
      this.player = new EngineVoice(ctx, worklet, 1, 1350, true);
      this.player.out.connect(this.engineBus);
      for (let i = 0; i < OTHER_VOICES; i++) {
        const voice = new EngineVoice(ctx, worklet, 11 + i * 7, 1150 + i * 140, false);
        const panner = new PannerNode(ctx, {
          panningModel: 'equalpower',
          distanceModel: 'inverse',
          refDistance: 7,
          rolloffFactor: 1.3,
          maxDistance: 400,
        });
        voice.out.connect(panner).connect(this.engineBus);
        this.others.push({ voice, panner, id: null });
      }
      this.ready = true;
    };
    if (ctx.audioWorklet) {
      ctx.audioWorklet
        .addModule(WORKLET_URL)
        .then(() => build(true))
        .catch(() => build(false));
    } else build(false);
  }

  private buildEffects(ctx: AudioContext) {
    const noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = (type: BiquadFilterType, freq: number, q: number) => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      src.loopStart = Math.random();
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(this.master);
      src.start(0, Math.random() * 1.5);
      return { gain, filter };
    };
    const tone = (type: OscillatorType, freq: number, dest: AudioNode = this.master) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(dest);
      osc.start();
      return { osc, gain };
    };
    // turbo whistle and the electric motor (MGU-K) whine of a hybrid power unit
    this.turbo = tone('sine', 6000, this.engineBus);
    const mgukFilter = ctx.createBiquadFilter();
    mgukFilter.type = 'bandpass';
    mgukFilter.frequency.value = 3000;
    mgukFilter.Q.value = 6;
    mgukFilter.connect(this.engineBus);
    this.mguk = tone('sawtooth', 1500, mgukFilter);
    // tyres: broadband scrub plus a tonal squeal with slight vibrato
    this.scrub = noise('bandpass', 1400, 1.2);
    const squealFilter = ctx.createBiquadFilter();
    squealFilter.type = 'bandpass';
    squealFilter.frequency.value = 1100;
    squealFilter.Q.value = 3;
    squealFilter.connect(this.master);
    this.squeal = tone('triangle', 950, squealFilter);
    const vib = ctx.createOscillator();
    vib.frequency.value = 7.5;
    const vibGain = ctx.createGain();
    vibGain.gain.value = 22;
    vib.connect(vibGain).connect(this.squeal.osc.frequency);
    vib.start();
    // kerbs: low pulsing buzz at the stripe rate
    const kerbLp = ctx.createBiquadFilter();
    kerbLp.type = 'lowpass';
    kerbLp.frequency.value = 260;
    kerbLp.connect(this.master);
    this.kerb = tone('square', 40, kerbLp);
    this.gravel = noise('lowpass', 1200, 0.8).gain;
    this.grass = noise('lowpass', 380, 0.7).gain;
    this.wind = noise('bandpass', 500, 0.6);
    this.impactLow = noise('lowpass', 220, 1).gain;
    this.impactHigh = noise('bandpass', 2600, 7).gain;
  }

  setVolumes(_master: number, engine: number) {
    this.volume = 1;
    this.engineVol = engine;
    if (this.ctx) this.engineBus.gain.setTargetAtTime(engine, this.ctx.currentTime, 0.05);
  }

  setView(mode: CameraMode) {
    this.view = mode;
  }

  /** Player car: engine, shifts, tyres, surfaces, wind. Call every frame while racing. */
  updatePlayer(p: CarPhysics, active: boolean) {
    const ctx = this.ctx;
    if (!ctx || !this.ready) return;
    const t = ctx.currentTime;
    this.master.gain.setTargetAtTime(active ? this.volume : 0, t, 0.08);
    const speed = p.speed;
    const onboard = this.view === 'cockpit' || this.view === 'tcam';
    const load = p.gear === -1 ? p.throttle * 0.6 : p.throttle;

    // gear changes: ignition cut (upshift) / blip (downshift)
    if (p.gear !== this.prevGear) {
      if (p.gear > this.prevGear && p.gear > 1) this.player!.cut(48);
      else this.player!.cut(22);
      this.prevGear = p.gear;
    }
    const brightness = (onboard ? 1800 : 2600) + load * (onboard ? 3000 : 6500) + (p.rpm / p.spec.redline) * 2500;
    this.player!.set(p.rpm, load, onboard ? 0.85 : 0.72, brightness);

    // hybrid whines
    this.turbo.osc.frequency.setTargetAtTime(2500 + p.rpm * 0.5, t, 0.08);
    this.turbo.gain.gain.setTargetAtTime((onboard ? 0.012 : 0.006) * (0.3 + load) * Math.min(1, p.rpm / 9000), t, 0.15);
    this.mguk.osc.frequency.setTargetAtTime(400 + speed * 38, t, 0.05);
    this.mguk.gain.gain.setTargetAtTime(Math.min(1, speed / 30) * (0.01 + 0.012 * load), t, 0.1);

    // tyres
    const slip = Math.max(Math.abs(p.rearSlip), Math.abs(p.frontSlip) * 0.85);
    const sp = Math.min(1, speed / 15);
    const scrub = Math.max(0, Math.min(1, (slip - 0.045) * 9)) * sp;
    const squeal = Math.max(0, Math.min(1, (slip - 0.1) * 7)) * sp;
    const onTarmac = p.surface === 'road' || p.surface === 'kerb' || p.surface === 'runoff';
    this.scrub.gain.gain.setTargetAtTime(onTarmac ? scrub * 0.14 : 0, t, 0.05);
    this.scrub.filter.frequency.setTargetAtTime(900 + speed * 9, t, 0.1);
    this.squeal.gain.gain.setTargetAtTime(onTarmac ? squeal * 0.06 : 0, t, 0.04);
    this.squeal.osc.frequency.setTargetAtTime(820 + slip * 900, t, 0.06);

    // surfaces
    this.kerb.osc.frequency.setTargetAtTime(Math.max(8, speed / 1.0), t, 0.03);
    this.kerb.gain.gain.setTargetAtTime(p.onKerb ? Math.min(0.32, speed / 60) : 0, t, 0.03);
    const off = Math.min(1, speed / 25);
    this.gravel.gain.setTargetAtTime(p.surface === 'gravel' ? 0.35 * off * (0.7 + Math.random() * 0.6) : 0, t, 0.03);
    this.grass.gain.setTargetAtTime(p.surface === 'grass' ? 0.3 * off * (0.75 + Math.random() * 0.5) : 0, t, 0.04);

    // wind rises with the square of speed; quieter on board
    this.wind.gain.gain.setTargetAtTime(Math.min(0.32, (speed / 90) ** 2 * 0.3) * (onboard ? 0.6 : 1), t, 0.1);
    this.wind.filter.frequency.setTargetAtTime(350 + speed * 9, t, 0.1);
  }

  /** Positions the listener at the camera and drives voices for the nearest other cars. */
  updateOthers(camera: THREE.Camera, cars: { id: string; phys: CarPhysics }[], dt: number) {
    const ctx = this.ctx;
    if (!ctx || !this.ready) return;
    const t = ctx.currentTime;
    const pos = camera.getWorldPosition(new THREE.Vector3());
    const fwd = camera.getWorldDirection(new THREE.Vector3());
    if (dt > 0) this.listenerVel.copy(pos).sub(this.lastListener).divideScalar(dt);
    if (this.listenerVel.length() > 200) this.listenerVel.set(0, 0, 0); // camera cut
    this.lastListener.copy(pos);
    const L = ctx.listener;
    if (L.positionX) {
      L.positionX.setTargetAtTime(pos.x, t, 0.02);
      L.positionY.setTargetAtTime(pos.y, t, 0.02);
      L.positionZ.setTargetAtTime(pos.z, t, 0.02);
      L.forwardX.setTargetAtTime(fwd.x, t, 0.02);
      L.forwardY.setTargetAtTime(fwd.y, t, 0.02);
      L.forwardZ.setTargetAtTime(fwd.z, t, 0.02);
      L.upX.value = 0;
      L.upY.value = 1;
      L.upZ.value = 0;
    } else {
      L.setPosition(pos.x, pos.y, pos.z);
      L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0);
    }

    // nearest cars within earshot keep (or get) a voice
    const near = cars
      .map((c) => ({ c, d: Math.hypot(c.phys.x - pos.x, c.phys.z - pos.z) }))
      .filter((n) => n.d < 300)
      .sort((a, b) => a.d - b.d)
      .slice(0, OTHER_VOICES);
    const wanted = new Set(near.map((n) => n.c.id));
    for (const slot of this.others) if (slot.id && !wanted.has(slot.id)) slot.id = null;
    for (const n of near) {
      if (this.others.some((s) => s.id === n.c.id)) continue;
      const free = this.others.find((s) => s.id === null);
      if (free) free.id = n.c.id;
    }
    for (const slot of this.others) {
      const car = slot.id ? near.find((n) => n.c.id === slot.id)?.c : undefined;
      if (!car) {
        slot.voice.set(4000, 0, 0, 2000);
        continue;
      }
      const p = car.phys;
      const [vx, vz] = p.worldVel();
      // Doppler: pitch rises as a car approaches and drops as it passes
      const dir = new THREE.Vector3(pos.x - p.x, 0, pos.z - p.z).normalize();
      const vr = (vx - this.listenerVel.x) * dir.x + (vz - this.listenerVel.z) * dir.z;
      const doppler = THREE.MathUtils.clamp(SPEED_OF_SOUND / (SPEED_OF_SOUND - vr), 0.75, 1.35);
      const rpm = rpmFromSpeed(p.u, p.spec.gearTopSpeeds, p.spec.redline, p.spec.idleRpm) * doppler;
      const load = p.throttle > 0 ? p.throttle : 0.75;
      slot.panner.positionX.setTargetAtTime(p.x, t, 0.03);
      slot.panner.positionY.setTargetAtTime(0.6, t, 0.03);
      slot.panner.positionZ.setTargetAtTime(p.z, t, 0.03);
      slot.voice.set(rpm, load, 0.9, 5000);
    }
  }

  impact(strength: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = Math.min(1, strength / 12);
    for (const [g, level, len] of [[this.impactLow, 0.9, 0.35], [this.impactHigh, 0.35, 0.18]] as const) {
      g.gain.cancelScheduledValues(t);
      g.gain.setValueAtTime(level * s, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    }
  }

  /** Short beep for start lights. */
  beep(high: boolean) {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = high ? 1320 : 660;
    g.gain.value = 0.15 * this.volume;
    o.connect(g).connect(audioCore.ui);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
    o.stop(ctx.currentTime + 0.3);
  }

  silence() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(0, t, 0.05);
    for (const s of this.others) s.id = null;
  }
}
