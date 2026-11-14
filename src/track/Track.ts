import * as THREE from 'three';
import type { TrackLayout } from './TrackDefinition';
import { buildSpec, NO_UPGRADES, GRAVITY, type CarSpec, type Handling } from '../vehicle/CarSpec';
import { getCar } from '../vehicle/CarCatalog';

export type Surface = 'road' | 'kerb' | 'grass' | 'gravel' | 'runoff' | 'pit';

export const SURFACE_GRIP: Record<Surface, number> = { road: 1, kerb: 0.92, runoff: 0.9, grass: 0.55, gravel: 0.45, pit: 1 };
export const SURFACE_DRAG: Record<Surface, number> = { road: 0, kerb: 150, runoff: 120, grass: 2600, gravel: 6500, pit: 0 };

/**
 * Pit lane layout, as distances along the lap relative to the start/finish line
 * (negative = before the line) and lateral offsets beyond the track edge.
 */
export const PIT = {
  entryStart: -500,
  wallStart: -430,
  wallEnd: 140,
  exitEnd: 220,
  /** first / last garage box */
  boxFirst: -380,
  boxSpacing: 20,
  boxCount: 24,
  /** offsets from the track edge (halfWidth) */
  wallInner: 6.0,
  laneInner: 6.6,
  fastLane: 10.5,
  boxLane: 16.5,
  laneOuter: 21,
  /** pit lane speed limit, m/s (80 km/h) */
  limit: 22.2,
};

export interface TrackQuery {
  index: number;
  /** distance along centreline (m) */
  s: number;
  /** signed lateral offset, + = left of travel */
  lateral: number;
  surface: Surface;
}

/**
 * Pure track data: an arc-length sampled centreline plus per-sample geometry,
 * run-off configuration, an optimised racing line and an AI speed profile.
 */
export class Track {
  readonly layout: TrackLayout;
  readonly step = 2;
  readonly n: number;
  readonly length: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly tx: Float32Array;
  readonly tz: Float32Array;
  /** left normal */
  readonly nx: Float32Array;
  readonly nz: Float32Array;
  readonly curvature: Float32Array;
  readonly halfWidth: number;
  readonly kerbL: Uint8Array;
  readonly kerbR: Uint8Array;
  /** distance from centreline to barrier on each side */
  readonly wallL: Float32Array;
  readonly wallR: Float32Array;
  readonly zoneL: Surface[];
  readonly zoneR: Surface[];
  readonly lineOffset: Float32Array;
  /** samples inside the pit zone (entry opening .. exit opening) */
  readonly pitZone: Uint8Array;
  /** samples where the pit wall separates track and pit lane */
  readonly pitWall: Uint8Array;
  private profiles = new Map<string, Float32Array>();
  readonly kerbWidth = 1.4;
  /** paved shoulder width beyond the white line */
  readonly shoulder = 2.5;

  constructor(layout: TrackLayout) {
    this.layout = layout;
    this.halfWidth = layout.halfWidth;
    const curve = new THREE.CatmullRomCurve3(
      layout.points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
      true,
      'centripetal',
    );
    const approxLen = curve.getLength();
    this.n = Math.round(approxLen / this.step);
    this.length = this.n * this.step;
    const pts = curve.getSpacedPoints(this.n);
    const n = this.n;
    this.x = new Float32Array(n);
    this.z = new Float32Array(n);
    this.tx = new Float32Array(n);
    this.tz = new Float32Array(n);
    this.nx = new Float32Array(n);
    this.nz = new Float32Array(n);
    this.curvature = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      this.x[i] = pts[i].x;
      this.z[i] = pts[i].z;
    }
    for (let i = 0; i < n; i++) {
      const a = this.wrap(i - 1);
      const b = this.wrap(i + 1);
      let dx = this.x[b] - this.x[a];
      let dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      this.tx[i] = dx;
      this.tz[i] = dz;
      this.nx[i] = dz;
      this.nz[i] = -dx;
    }
    for (let i = 0; i < n; i++) {
      const b = this.wrap(i + 1);
      const dtx = this.tx[b] - this.tx[i];
      const dtz = this.tz[b] - this.tz[i];
      this.curvature[i] = (dtx * this.nx[i] + dtz * this.nz[i]) / this.step;
    }
    // smooth curvature
    const smoothK = this.smooth(this.curvature, 4);
    this.curvature.set(smoothK);

    // Kerbs, run-off and barrier layout driven by curvature
    this.kerbL = new Uint8Array(n);
    this.kerbR = new Uint8Array(n);
    const absK = Array.from(smoothK, Math.abs);
    const wide = this.smooth(Float32Array.from(absK), 40);
    this.wallL = new Float32Array(n);
    this.wallR = new Float32Array(n);
    this.zoneL = new Array(n);
    this.zoneR = new Array(n);
    const sideK = this.smooth(smoothK, 40);
    for (let i = 0; i < n; i++) {
      let kerb = false;
      for (let j = -14; j <= 14 && !kerb; j++) if (absK[this.wrap(i + j)] > 0.0065) kerb = true;
      this.kerbL[i] = this.kerbR[i] = kerb ? 1 : 0;
      const extra = Math.min(26, wide[i] * 2600);
      const base = this.halfWidth + 10;
      // outside of a left turn is the right side
      const outsideRight = sideK[i] > 0;
      this.wallL[i] = base + (outsideRight ? 2 : extra);
      this.wallR[i] = base + (outsideRight ? extra : 2);
      const tight = wide[i] > 0.0075;
      const fast = wide[i] > 0.0025;
      const outsideZone: Surface = tight ? 'gravel' : fast ? 'runoff' : 'grass';
      this.zoneL[i] = outsideRight ? 'grass' : outsideZone;
      this.zoneR[i] = outsideRight ? outsideZone : 'grass';
    }
    // Pit lane alongside the main straight. Inside the pit zone the outer barrier
    // moves out to the far edge of the pit lane; a pit wall separates track and
    // lane between the entry and exit openings (see lateralBounds).
    this.pitZone = new Uint8Array(n);
    this.pitWall = new Uint8Array(n);
    const P = PIT;
    for (let i = 0; i < n; i++) {
      const rel = this.relS(i * this.step);
      const lead = P.entryStart - 40; // straight run-off just before the entry
      if (rel >= lead && rel <= P.exitEnd + 40) {
        if (layout.pitSide === 1) this.zoneL[i] = 'runoff';
        else this.zoneR[i] = 'runoff';
        if (layout.pitSide === 1) this.wallL[i] = Math.max(this.wallL[i], this.halfWidth + 8);
        else this.wallR[i] = Math.max(this.wallR[i], this.halfWidth + 8);
      }
      if (rel >= P.entryStart && rel <= P.exitEnd) {
        this.pitZone[i] = 1;
        if (layout.pitSide === 1) {
          this.wallL[i] = this.halfWidth + P.laneOuter;
          this.zoneL[i] = 'pit';
        } else {
          this.wallR[i] = this.halfWidth + P.laneOuter;
          this.zoneR[i] = 'pit';
        }
      }
      if (rel >= P.wallStart && rel <= P.wallEnd) this.pitWall[i] = 1;
    }

    this.lineOffset = this.computeRacingLine();
  }

  wrap(i: number) {
    return ((i % this.n) + this.n) % this.n;
  }

  /** Distance along the lap relative to the start line, in (-L/2, L/2]. */
  relS(s: number) {
    let r = s % this.length;
    if (r > this.length / 2) r -= this.length;
    if (r <= -this.length / 2) r += this.length;
    return r;
  }

  /** Lateral offset of the pit lane edge (+ = pit side), track-relative. */
  pitLateral(offset: number) {
    return (this.halfWidth + offset) * this.layout.pitSide;
  }

  /**
   * Allowed lateral range [min, max] for a car centre at sample i.
   * Alongside the pit wall a car is either on the track side or in the lane.
   */
  lateralBounds(i: number, lateral: number, half: number): [number, number] {
    let min = -this.wallR[i] + half;
    let max = this.wallL[i] - half;
    if (this.pitWall[i]) {
      const side = this.layout.pitSide;
      const inLane = lateral * side > this.halfWidth + PIT.wallInner + 0.3;
      if (inLane) {
        const inner = this.halfWidth + PIT.laneInner + half;
        if (side === 1) min = inner;
        else max = -inner;
      } else {
        const wall = this.halfWidth + PIT.wallInner - half;
        if (side === 1) max = wall;
        else min = -wall;
      }
    }
    return [min, max];
  }

  private smooth(src: Float32Array, radius: number) {
    const out = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      let sum = 0;
      for (let j = -radius; j <= radius; j++) sum += src[this.wrap(i + j)];
      out[i] = sum / (2 * radius + 1);
    }
    return out;
  }

  /** Laplacian relaxation of lateral offsets → approximate minimum-curvature line. */
  private computeRacingLine() {
    const D = 5;
    const m = Math.floor(this.n / D);
    const off = new Float32Array(m);
    const lim = this.halfWidth - 1.6;
    for (let it = 0; it < 600; it++) {
      for (let k = 0; k < m; k++) {
        const i = k * D;
        const a = ((k - 1 + m) % m) * D;
        const b = ((k + 1) % m) * D;
        const ax = this.x[a] + this.nx[a] * off[(k - 1 + m) % m];
        const az = this.z[a] + this.nz[a] * off[(k - 1 + m) % m];
        const bx = this.x[b] + this.nx[b] * off[(k + 1) % m];
        const bz = this.z[b] + this.nz[b] * off[(k + 1) % m];
        const px = this.x[i] + this.nx[i] * off[k];
        const pz = this.z[i] + this.nz[i] * off[k];
        const d = ((ax + bx) / 2 - px) * this.nx[i] + ((az + bz) / 2 - pz) * this.nz[i];
        off[k] = Math.max(-lim, Math.min(lim, off[k] + d * 0.6));
      }
    }
    const full = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const k = Math.floor(i / D) % m;
      const f = (i % D) / D;
      full[i] = off[k] * (1 - f) + off[(k + 1) % m] * f;
    }
    return full;
  }

  linePoint(i: number, out = new THREE.Vector2()) {
    const j = this.wrap(i);
    return out.set(this.x[j] + this.nx[j] * this.lineOffset[j], this.z[j] + this.nz[j] * this.lineOffset[j]);
  }

  /** Target speed (m/s) per sample for a handling model; cached. Used by AI and the braking assist. */
  speedProfile(handling: Handling, carId = 'vf26'): Float32Array {
    const key = `${handling}|${carId}`;
    let p = this.profiles.get(key);
    if (!p) {
      p = this.computeSpeedProfile(buildSpec(NO_UPGRADES, 1, handling, getCar(carId).stats));
      this.profiles.set(key, p);
    }
    return p;
  }

  /** Maximum cornering speed along the racing line with braking/acceleration passes. */
  private computeSpeedProfile(spec: CarSpec) {
    const n = this.n;
    const v = new Float32Array(n);
    const mu = spec.tyreMu * 0.86;
    const c = spec.downforceCoef / spec.mass;
    const p0 = new THREE.Vector2();
    const p1 = new THREE.Vector2();
    const p2 = new THREE.Vector2();
    const span = 6;
    for (let i = 0; i < n; i++) {
      this.linePoint(i - span, p0);
      this.linePoint(i, p1);
      this.linePoint(i + span, p2);
      const a = p0.distanceTo(p1);
      const b = p1.distanceTo(p2);
      const cc = p0.distanceTo(p2);
      const cross = Math.abs((p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x));
      const k = cross < 1e-6 ? 0 : (2 * cross) / (a * b * cc);
      const denom = k - mu * c;
      v[i] = denom <= 0 ? 92 : Math.min(92, Math.sqrt((mu * GRAVITY) / denom));
    }
    // braking pass (backwards) and traction pass (forwards), twice for wrap-around
    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const nxt = v[(i + 1) % n];
        const decel = Math.min(spec.maxBrakeDecel, mu * (GRAVITY + c * nxt * nxt)) * 0.72;
        v[i] = Math.min(v[i], Math.sqrt(nxt * nxt + 2 * decel * this.step));
      }
      for (let i = 0; i < n; i++) {
        const prv = v[(i - 1 + n) % n];
        const acc = Math.min(12, spec.maxPower / (spec.mass * Math.max(prv, 8))) * 0.9;
        v[i] = Math.min(v[i], Math.sqrt(prv * prv + 2 * acc * this.step));
      }
    }
    return v;
  }

  /** Locates a world position relative to the track. Pass the previous index as a hint for O(1) tracking. */
  query(px: number, pz: number, hint = -1): TrackQuery {
    let best = 0;
    let bestD = Infinity;
    if (hint < 0) {
      for (let i = 0; i < this.n; i += 4) {
        const d = (this.x[i] - px) ** 2 + (this.z[i] - pz) ** 2;
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
      hint = best;
    }
    bestD = Infinity;
    for (let j = -30; j <= 30; j++) {
      const i = this.wrap(hint + j);
      const d = (this.x[i] - px) ** 2 + (this.z[i] - pz) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const dx = px - this.x[best];
    const dz = pz - this.z[best];
    const along = dx * this.tx[best] + dz * this.tz[best];
    const lateral = dx * this.nx[best] + dz * this.nz[best];
    let s = best * this.step + along;
    if (s < 0) s += this.length;
    if (s >= this.length) s -= this.length;
    return { index: best, s, lateral, surface: this.surfaceAt(best, lateral) };
  }

  surfaceAt(i: number, lateral: number): Surface {
    const a = Math.abs(lateral);
    if (a <= this.halfWidth) return 'road';
    const left = lateral > 0;
    const kerb = left ? this.kerbL[i] : this.kerbR[i];
    if (kerb && a <= this.halfWidth + this.kerbWidth) return 'kerb';
    if (this.pitZone[i] && lateral * this.layout.pitSide > 0) return 'pit';
    if (a <= this.halfWidth + this.shoulder) return 'runoff';
    return left ? this.zoneL[i] : this.zoneR[i];
  }

  /** Heading (radians, car convention: 0 = +z, positive turns toward +x) of the track at sample i. */
  heading(i: number) {
    const j = this.wrap(i);
    return Math.atan2(this.tx[j], this.tz[j]);
  }
}
