import { CarPhysics, type Assists } from '../vehicle/CarPhysics';
import { buildSpec, NO_UPGRADES } from '../vehicle/CarSpec';
import { AIDriver } from './AIDriver';
import { getCar } from '../vehicle/CarCatalog';
import { COMPOUND_ORDER, WEAR_MULT, type Compound } from '../vehicle/Tyres';
import { beginPit, newPitState, pitDrive, shouldEnterPit, updatePit, type PitState } from './PitStops';
import type { Track } from '../track/Track';
import type { DriverInput } from '../engine/Input';
import type { RaceConfig, RaceResult, ResultRow } from './RaceTypes';
import { formatLap } from './RaceTypes';

/** Who moves a car: the local player, a locally simulated AI, or the network. */
export type EntrantKind = 'local' | 'ai' | 'remote';

/** Compact network pose: [x, z, heading, u, v, steer, lapCount, trackS, bestLap, lastLap, finishTime]. */
export type PoseTuple = [number, number, number, number, number, number, number, number, number, number, number];

interface Snapshot {
  t: number; // receive time, seconds
  x: number;
  z: number;
  h: number;
  u: number;
  v: number;
  steer: number;
}

export interface Entrant {
  id: string;
  name: string;
  liveryId: string;
  carId: string;
  isPlayer: boolean;
  kind: EntrantKind;
  phys: CarPhysics;
  ai: AIDriver | null;
  lapCount: number; // number of start-line crossings since the start
  halfway: boolean;
  lapStart: number;
  lastLap: number | null;
  bestLap: number | null;
  finishTime: number | null;
  progress: number;
  sectorMark: number;
  sectorStart: number;
  sectors: (number | null)[];
  bestSectors: (number | null)[];
  prevS: number;
  snapshots: Snapshot[];
  disconnected: boolean;
  slipstream: number; // 0..1 drafting strength
  pit: PitState;
  /** lateral position when the car committed to the pit entry */
  pitEntryLat: number;
}

export type RacePhase = 'grid' | 'countdown' | 'racing' | 'finished';

const INTERP_DELAY = 0.1;

/**
 * Race rules and timing: grid, start-light sequence, lap/sector timing,
 * slipstream, braking assist, running order, finish and classification.
 * Simulates local cars and interpolates remote (online) cars.
 */
export class RaceSession {
  readonly entrants: Entrant[] = [];
  readonly player: Entrant;
  /** AI speed profile (AI car). */
  readonly profile: Float32Array;
  /** Braking-assist profile for the player's own car. */
  readonly playerProfile: Float32Array;
  phase: RacePhase = 'grid';
  time = 0; // seconds since lights out
  lightsOn = 0;
  private countdown = 0;
  /** Dev tooling: let the AI drive the local car (set via the dev-only `__game` hook). */
  autopilot = false;
  private finishTimer = 0;
  wrongWay = false;
  brakeAssistActive = false;
  fastestLap: { id: string; time: number } | null = null;
  onLight?: (n: number, go: boolean) => void;

  constructor(readonly config: RaceConfig, readonly track: Track, gridSlot: (k: number) => { index: number; lateral: number }) {
    const isTT = config.mode === 'timetrial';
    const handling = config.handling;
    // equal-car online races: everyone gets stock VF-26 performance; cars differ only in looks
    const equal = !!(config.online && config.equalCars);
    const playerPerfCar = equal ? 'vf26' : config.playerCar;
    this.profile = track.speedProfile(handling, config.aiCar);
    this.playerProfile = track.speedProfile(handling, playerPerfCar);
    const playerSpec = buildSpec(equal ? NO_UPGRADES : config.upgrades, 1, handling, getCar(playerPerfCar).stats);
    const aiStats = getCar(config.aiCar).stats;
    const mk = (id: string, name: string, liveryId: string, carId: string, kind: EntrantKind, perf: number, skill: number, seed: number): Entrant => ({
      id,
      name,
      liveryId,
      carId,
      isPlayer: kind === 'local',
      kind,
      phys: new CarPhysics(kind === 'local' ? playerSpec : buildSpec(NO_UPGRADES, perf, handling, aiStats)),
      ai: kind === 'ai' ? new AIDriver(skill, seed, this.profile) : null,
      lapCount: 0,
      halfway: true,
      lapStart: 0,
      lastLap: null,
      bestLap: null,
      finishTime: null,
      progress: 0,
      sectorMark: 0,
      sectorStart: 0,
      sectors: [null, null, null],
      bestSectors: [null, null, null],
      prevS: 0,
      snapshots: [],
      disconnected: false,
      slipstream: 0,
      pit: newPitState(0, 'medium'),
      pitEntryLat: 0,
    });

    let order: Entrant[];
    const d = config.difficulty;
    if (config.online) {
      const o = config.online;
      const amHost = o.selfId === o.hostId;
      order = o.entrants.map((en, n) => {
        const kind: EntrantKind = en.id === o.selfId ? 'local' : en.kind === 'ai' && amHost ? 'ai' : 'remote';
        return mk(en.id, en.name, en.liveryId, en.carId, kind, 0.9 + 0.1 * d * en.skill, Math.min(1, en.skill * d), n + 1);
      });
      const me = order.find((e) => e.kind === 'local');
      if (!me) throw new Error('Local player missing from online grid');
      this.player = me;
    } else {
      this.player = mk('player', config.playerName, config.playerLivery, config.playerCar, 'local', 1, 1, 0);
      const rivals = isTT ? [] : config.rivals;
      order = rivals.map((r, n) => mk(r.id, r.name, r.liveryId, config.aiCar, 'ai', 0.9 + 0.1 * d * r.skill, Math.min(1, r.skill * d), n + 1));
      const playerSlot = isTT ? 0 : Math.min(order.length, Math.floor(order.length * 0.6));
      order.splice(playerSlot, 0, this.player);
    }
    const wearRate = WEAR_MULT[config.tyreWear ?? 'normal'];
    order.forEach((e, k) => {
      const slot = gridSlot(k);
      e.phys.place(track, slot.index, slot.lateral);
      e.prevS = e.phys.trackS;
      // starting tyres: the player's choice; AI mostly mediums, some on softs
      const start: Compound = e.kind === 'local' ? config.startCompound ?? 'medium' : k % 3 === 1 ? 'soft' : 'medium';
      e.phys.fitTyres(start);
      e.phys.wearRate = wearRate;
      e.pit = newPitState(k, start === 'soft' ? 'medium' : start);
      this.entrants.push(e);
    });
    if (isTT) {
      // rolling start for time trial
      this.player.phys.place(track, track.wrap(-Math.round(150 / track.step)), 0);
      this.player.phys.u = 45;
      this.player.prevS = this.player.phys.trackS;
      this.phase = 'racing';
    } else {
      this.phase = 'countdown';
    }
  }

  /** AI: ask to box when the tyres are worn and there's more than this lap left. */
  private aiPitStrategy(e: Entrant) {
    const pit = e.pit;
    if (pit.phase !== 'none' || pit.requested || e.phys.wearRate === 0 || e.finishTime !== null || e.lapCount < 1) return;
    const lapsLeft = this.totalLaps - (e.lapCount - 1); // including the lap in progress
    if (lapsLeft <= 1) return;
    const rel = this.track.relS(e.phys.trackS);
    if (rel < -1600 || rel > -650) return; // decide ~1 km before the pit entry
    const threshold = 0.55 + ((e.id.length * 7 + e.name.length * 3) % 5) * 0.03;
    if (e.phys.tyreWear < threshold) return;
    pit.requested = true;
    const after = lapsLeft - 1;
    pit.nextCompound = after >= 6 ? 'hard' : after >= 3 ? 'medium' : 'soft';
  }

  /** Player: toggle "box this lap". */
  togglePitRequest() {
    const pit = this.player.pit;
    if (pit.phase === 'none') pit.requested = !pit.requested;
  }

  /** Player: cycle the compound fitted at the next stop. */
  cycleNextCompound() {
    const pit = this.player.pit;
    pit.nextCompound = COMPOUND_ORDER[(COMPOUND_ORDER.indexOf(pit.nextCompound) + 1) % COMPOUND_ORDER.length];
  }

  get totalLaps() {
    return this.config.mode === 'timetrial' ? Infinity : this.config.laps;
  }

  get online() {
    return !!this.config.online;
  }

  update(dt: number, playerInput: DriverInput, assists: Assists) {
    const track = this.track;
    if (this.phase === 'countdown') {
      this.countdown += dt;
      const n = Math.min(5, Math.floor(this.countdown / 1.0));
      if (n !== this.lightsOn) {
        this.lightsOn = n;
        this.onLight?.(n, false);
      }
      // fixed hold so every online client goes green together
      if (this.countdown > 5.7) {
        this.phase = 'racing';
        this.lightsOn = 0;
        this.time = 0;
        this.onLight?.(0, true);
        for (const e of this.entrants) e.lapStart = 0;
      }
    } else {
      this.time += dt;
    }
    const racing = this.phase === 'racing' || this.phase === 'finished';
    const active = this.entrants.filter((e) => !e.disconnected);
    const phys = active.map((e) => e.phys);
    this.updateSlipstream(active);

    for (const e of active) {
      if (e.kind === 'remote') {
        this.interpolateRemote(e, dt);
        continue;
      }
      // ---- pit stops: strategy, entry, autopilot through the lane, service ----
      if (racing) {
        if (e.kind === 'ai') this.aiPitStrategy(e);
        if (e.finishTime === null && shouldEnterPit(track, e.phys, e.pit, e.kind === 'local')) {
          beginPit(e.pit, this.time);
          e.pitEntryLat = Math.max(track.halfWidth - 3, e.phys.lateral * track.layout.pitSide);
        }
      }
      if (e.pit.phase !== 'none') {
        const hold = updatePit(track, e.phys, e.pit, dt, this.time);
        if (hold) continue; // stationary in the box while the crew works
        // (updatePit may have just ended the stop, so re-read the phase)
        if ((e.pit.phase as string) !== 'none') {
          const pitInput = pitDrive(track, e.phys, e.pit, e.pitEntryLat);
          e.phys.update(dt, pitInput, track, { stability: true, traction: true, steering: true });
          continue;
        }
      }

      let input: DriverInput;
      if (e.kind === 'local') {
        if (e.finishTime !== null && this.config.mode !== 'timetrial') {
          // cool-down lap: the AI takes over the player's car
          if (!e.ai) e.ai = new AIDriver(0.8, 99, this.profile);
          input = e.ai.drive(e.phys, track, phys, dt, true);
          input.throttle *= 0.6;
        } else if (this.autopilot && racing) {
          // dev tooling: AI drives the player's car (trailers / screenshots)
          if (!e.ai) e.ai = new AIDriver(0.97, 7, this.profile);
          input = e.ai.drive(e.phys, track, phys, dt, true);
        } else {
          input = racing ? { ...playerInput } : { throttle: 0, brake: 0, steer: 0, handbrake: true };
          if (racing && assists.braking) input = this.applyBrakeAssist(e, input);
        }
      } else {
        input = e.ai!.drive(e.phys, track, phys, dt, racing);
        if (e.finishTime !== null) input.throttle *= 0.6;
      }
      e.phys.update(dt, input, track, e.kind === 'local' ? assists : { stability: true, traction: true, steering: true });
    }

    // collisions: local cars push each other; remote cars only push the local side
    for (let a = 0; a < active.length; a++)
      for (let b = a + 1; b < active.length; b++) {
        const ea = active[a];
        const eb = active[b];
        if (ea.kind === 'remote' && eb.kind === 'remote') continue;
        if (ea.kind === 'remote' || eb.kind === 'remote') {
          const local = ea.kind === 'remote' ? eb : ea;
          const remote = ea.kind === 'remote' ? ea : eb;
          const rx = remote.phys.x;
          const rz = remote.phys.z;
          const [rvx, rvz] = remote.phys.worldVel();
          CarPhysics.collidePair(local.phys, remote.phys);
          // undo any change to the remote car: it is owned by another client
          remote.phys.x = rx;
          remote.phys.z = rz;
          remote.phys.setWorldVel(rvx, rvz);
        } else CarPhysics.collidePair(ea.phys, eb.phys);
      }

    if (racing) for (const e of active) if (e.kind !== 'remote') this.updateTiming(e);
    this.updateOrder();

    const p = this.player.phys;
    const i = p.trackIndex;
    const dot = Math.sin(p.heading) * track.tx[i] + Math.cos(p.heading) * track.tz[i];
    this.wrongWay = racing && dot < -0.4 && p.speed > 3;

    if (this.phase === 'racing' && this.player.finishTime !== null) {
      this.phase = 'finished';
      this.finishTimer = 0;
    }
    if (this.phase === 'finished') this.finishTimer += dt;
  }

  /**
   * Braking assist: if the car is faster than the track can take a little way
   * ahead, cut throttle and brake for the player. Hold throttle and steer.
   */
  private applyBrakeAssist(e: Entrant, input: DriverInput): DriverInput {
    const car = e.phys;
    const speed = Math.max(0, car.u);
    const horizon = Math.round((speed * 0.55 + 12) / this.track.step);
    let target = Infinity;
    for (let k = 0; k <= horizon; k += 2) target = Math.min(target, this.playerProfile[this.track.wrap(car.trackIndex + k)]);
    // a little headroom over the AI line so the player is never slower than rivals
    target *= 1.04 * Math.sqrt(car.tyreGrip);
    const over = speed - target;
    this.brakeAssistActive = over > 0.5;
    if (over > 0.5) {
      return { ...input, throttle: 0, brake: Math.max(input.brake, Math.min(1, over / 8)) };
    }
    if (over > -1.5) return { ...input, throttle: Math.min(input.throttle, 0.6) };
    return input;
  }

  /** Drafting: following closely behind another car reduces drag by up to 35%. */
  private updateSlipstream(active: Entrant[]) {
    const L = this.track.length;
    for (const e of active) {
      let best = 0;
      for (const o of active) {
        if (o === e) continue;
        let ds = o.phys.trackS - e.phys.trackS;
        if (ds < -L / 2) ds += L;
        if (ds > L / 2) ds -= L;
        if (ds < 4 || ds > 40) continue;
        if (Math.abs(o.phys.lateral - e.phys.lateral) > 2.4) continue;
        best = Math.max(best, 1 - (ds - 4) / 36);
      }
      e.slipstream += (best - e.slipstream) * 0.1;
      e.phys.draft = 1 - 0.35 * e.slipstream * Math.min(1, e.phys.speed / 40);
    }
  }

  // ---------------- networking ----------------

  /** Poses for cars this client owns (its player, plus AI when hosting). */
  localPoses(): [string, PoseTuple][] {
    return this.entrants
      .filter((e) => e.kind !== 'remote')
      .map((e) => {
        const p = e.phys;
        const r = (n: number, d = 100) => Math.round(n * d) / d;
        return [
          e.id,
          [r(p.x), r(p.z), r(p.heading, 1000), r(p.u), r(p.v), r(p.steerAngle, 1000), e.lapCount, r(p.trackS), e.bestLap ?? -1, e.lastLap ?? -1, e.finishTime ?? -1],
        ];
      });
  }

  /** Applies a pose received from the network. */
  applyRemote(id: string, d: PoseTuple) {
    const e = this.entrants.find((x) => x.id === id);
    if (!e || e.kind !== 'remote') return;
    const now = performance.now() / 1000;
    e.snapshots.push({ t: now, x: d[0], z: d[1], h: d[2], u: d[3], v: d[4], steer: d[5] });
    if (e.snapshots.length > 8) e.snapshots.shift();
    const L = this.track.length;
    e.lapCount = d[6];
    e.bestLap = d[8] >= 0 ? d[8] : null;
    if (d[9] >= 0 && d[9] !== e.lastLap) {
      e.lastLap = d[9];
      if (!this.fastestLap || d[9] < this.fastestLap.time) this.fastestLap = { id: e.id, time: d[9] };
    }
    if (d[10] >= 0) e.finishTime = d[10];
    e.progress = e.lapCount >= 1 ? (e.lapCount - 1) * L + d[7] : d[7] - L;
  }

  markDisconnected(id: string) {
    const e = this.entrants.find((x) => x.id === id);
    if (e && e.kind === 'remote') e.disconnected = true;
  }

  private interpolateRemote(e: Entrant, dt: number) {
    const snaps = e.snapshots;
    if (!snaps.length) return;
    const renderT = performance.now() / 1000 - INTERP_DELAY;
    let a = snaps[0];
    let b = snaps[snaps.length - 1];
    for (let k = 0; k < snaps.length - 1; k++) {
      if (snaps[k].t <= renderT && snaps[k + 1].t >= renderT) {
        a = snaps[k];
        b = snaps[k + 1];
        break;
      }
    }
    const p = e.phys;
    if (renderT >= b.t) {
      // extrapolate briefly from the newest snapshot
      const ex = Math.min(0.3, renderT - b.t);
      const fx = Math.sin(b.h);
      const fz = Math.cos(b.h);
      p.x = b.x + (fx * b.u + fz * b.v) * ex;
      p.z = b.z + (fz * b.u - fx * b.v) * ex;
      p.heading = b.h;
      p.u = b.u;
      p.v = b.v;
      p.steerAngle = b.steer;
    } else {
      const f = b.t > a.t ? Math.max(0, Math.min(1, (renderT - a.t) / (b.t - a.t))) : 1;
      let dh = b.h - a.h;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      p.x = a.x + (b.x - a.x) * f;
      p.z = a.z + (b.z - a.z) * f;
      p.heading = a.h + dh * f;
      p.u = a.u + (b.u - a.u) * f;
      p.v = a.v + (b.v - a.v) * f;
      p.steerAngle = a.steer + (b.steer - a.steer) * f;
    }
    p.wheelSpin += (p.u / p.spec.wheelRadius) * dt;
    const q = this.track.query(p.x, p.z, p.trackIndex);
    p.trackIndex = q.index;
    p.trackS = q.s;
    p.lateral = q.lateral;
    p.surface = q.surface;
    p.onKerb = q.surface === 'kerb';
  }

  // ---------------- timing ----------------

  /** True once results should be shown. Online, wait for the other drivers (max 45 s). */
  get resultsReady() {
    if (this.phase !== 'finished') return false;
    if (this.online) {
      const waiting = this.entrants.some((e) => !e.disconnected && e.finishTime === null);
      return (!waiting && this.finishTimer > 3) || this.finishTimer > 45;
    }
    return this.finishTimer > 4;
  }

  private updateTiming(e: Entrant) {
    const L = this.track.length;
    const s = e.phys.trackS;
    if (s > L * 0.4 && s < L * 0.6) e.halfway = true;
    const recordSector = (k: number) => {
      const split = this.time - e.sectorStart;
      e.sectors[k] = split;
      if (e.bestSectors[k] === null || split < e.bestSectors[k]!) e.bestSectors[k] = split;
      e.sectorStart = this.time;
    };
    const sector = s < L / 3 ? 0 : s < (2 * L) / 3 ? 1 : 2;
    if (e.lapCount >= 1 && sector === e.sectorMark + 1 && sector <= 2) {
      recordSector(e.sectorMark);
      e.sectorMark = sector;
    }
    // line crossing: s wraps from near L to near 0
    if (e.prevS > L - 150 && s < 150 && e.halfway) {
      if (e.lapCount >= 1) {
        recordSector(2);
        const lap = this.time - e.lapStart;
        e.lastLap = lap;
        if (e.bestLap === null || lap < e.bestLap) e.bestLap = lap;
        if (!this.fastestLap || lap < this.fastestLap.time) this.fastestLap = { id: e.id, time: lap };
      }
      const standingStart = e.lapCount === 0 && this.config.mode !== 'timetrial';
      // chequered flag: once the winner has finished, every car finishes on its next crossing
      const flagOut = this.entrants.some((o) => o.finishTime !== null);
      e.lapCount++;
      if (flagOut && e.lapCount >= 2 && e.finishTime === null) e.finishTime = this.time;
      if (!standingStart) e.lapStart = this.time;
      e.sectorStart = standingStart ? 0 : this.time;
      e.halfway = false;
      e.sectorMark = 0;
      if (e.lapCount - 1 >= this.totalLaps && e.finishTime === null) e.finishTime = this.time;
    }
    e.prevS = s;
    e.progress = e.lapCount >= 1 ? (e.lapCount - 1) * L + s : s - L;
  }

  private updateOrder() {
    this.entrants.sort((a, b) => {
      if (a.disconnected !== b.disconnected) return a.disconnected ? 1 : -1;
      if (a.finishTime !== null && b.finishTime !== null) return b.lapCount - a.lapCount || a.finishTime - b.finishTime;
      if (a.finishTime !== null) return -1;
      if (b.finishTime !== null) return 1;
      return b.progress - a.progress;
    });
  }

  positionOf(e: Entrant) {
    return this.entrants.indexOf(e) + 1;
  }

  /** Gap to the leader in seconds (estimated from progress and speed). */
  gapToLeader(e: Entrant): string {
    if (e.disconnected) return 'DNF';
    if (e.pit.phase !== 'none') return 'PIT';
    const leader = this.entrants[0];
    if (e === leader) return 'LEADER';
    if (e.finishTime !== null && leader.finishTime !== null) return `+${(e.finishTime - leader.finishTime).toFixed(3)}`;
    const dist = leader.progress - e.progress;
    if (dist > this.track.length) return `+${Math.floor(dist / this.track.length)} LAP`;
    const v = Math.max(20, e.phys.speed);
    return `+${(dist / v).toFixed(1)}`;
  }

  results(): RaceResult {
    const leader = this.entrants[0];
    const L = this.track.length;
    const rows: ResultRow[] = this.entrants.map((e, k) => {
      let total = e.finishTime;
      let gap = '';
      if (e.disconnected) gap = 'DNF';
      else if (total === null) {
        const remaining = this.totalLaps * L - e.progress;
        const lapsDown = Math.floor(remaining / L);
        if (lapsDown >= 1) gap = `+${lapsDown} LAP${lapsDown > 1 ? 'S' : ''}`;
        else {
          total = this.time + remaining / Math.max(30, e.phys.speed);
          gap = `+${(total - (leader.finishTime ?? total)).toFixed(3)}`;
        }
      } else {
        const lapsDown = this.totalLaps - (e.lapCount - 1);
        if (k === 0) gap = formatLap(total);
        else if (lapsDown > 0) gap = `+${lapsDown} LAP${lapsDown > 1 ? 'S' : ''}`;
        else gap = `+${(total - (leader.finishTime ?? total)).toFixed(3)}`;
      }
      return {
        id: e.id,
        name: e.name,
        liveryId: e.liveryId,
        isPlayer: e.isPlayer,
        position: k + 1,
        totalTime: total,
        gapText: gap,
        bestLap: e.bestLap,
        lapsDone: Math.max(0, e.lapCount - 1),
      };
    });
    return { config: this.config, rows, fastestLapId: this.fastestLap?.id ?? null, playerBestLap: this.player.bestLap };
  }

  /** Respawn the player on track (R key). */
  resetPlayer() {
    this.player.phys.resetToTrack(this.track);
  }
}
