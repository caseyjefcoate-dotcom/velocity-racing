import type { CarSpec } from './CarSpec';
import { GRAVITY } from './CarSpec';
import type { DriverInput } from '../engine/Input';
import { COMPOUNDS, MEDIUM_LIFE_SECONDS, tyreGrip, type Compound } from './Tyres';
import type { Track, Surface } from '../track/Track';
import { SURFACE_DRAG, SURFACE_GRIP } from '../track/Track';

export interface Assists {
  stability: boolean;
  traction: boolean;
  steering: boolean;
  /** Automatically lifts / brakes before corners the car can't take flat out. */
  braking?: boolean;
}

const RHO_B = 1.45; // Pacejka-like shape factor

/**
 * Arcade-sim bicycle model: slip-angle tyre forces with a friction circle on the
 * driven axle, downforce, drag, load transfer, automatic 8-speed gearbox,
 * handbrake and optional stability/traction assists. Integrated at fixed steps.
 */
export class CarPhysics {
  spec: CarSpec;
  // world state
  x = 0;
  z = 0;
  heading = 0;
  // body-frame velocity: u forward, v lateral (left +)
  u = 0;
  v = 0;
  yawRate = 0;
  // drivetrain
  gear = 1; // -1 reverse, 1..8
  rpm = 4000;
  private shiftTimer = 0;
  private reverseTimer = 0;
  // inputs after filtering
  steerAngle = 0;
  throttle = 0;
  brake = 0;
  // outputs for visuals / audio / HUD
  wheelSpin = 0;
  frontSlip = 0;
  rearSlip = 0;
  longAccel = 0;
  latAccel = 0;
  surface: Surface = 'road';
  trackIndex = -1;
  trackS = 0;
  lateral = 0;
  wallHit = 0;
  onKerb = false;
  tcActive = false;
  /** Stability control intervening this step. */
  escActive = false;
  /** Drag multiplier from slipstreaming (1 = clean air). */
  draft = 1;
  // tyres
  compound: Compound = 'medium';
  /** 0 = new, 1 = completely worn */
  tyreWear = 0;
  /** race wear multiplier (0 = wear off) */
  wearRate = 1;

  /** Current grip multiplier from compound and wear. */
  get tyreGrip() {
    return tyreGrip(this.compound, this.tyreWear);
  }

  fitTyres(compound: Compound) {
    this.compound = compound;
    this.tyreWear = 0;
  }

  constructor(spec: CarSpec) {
    this.spec = spec;
  }

  get speed() {
    return Math.hypot(this.u, this.v);
  }

  get forwardX() {
    return Math.sin(this.heading);
  }
  get forwardZ() {
    return Math.cos(this.heading);
  }

  place(track: Track, index: number, lateral: number) {
    const i = track.wrap(index);
    this.x = track.x[i] + track.nx[i] * lateral;
    this.z = track.z[i] + track.nz[i] * lateral;
    this.heading = track.heading(i);
    this.u = this.v = this.yawRate = 0;
    this.gear = 1;
    this.rpm = this.spec.idleRpm;
    this.steerAngle = 0;
    this.trackIndex = i;
    const q = track.query(this.x, this.z, i);
    this.trackS = q.s;
    this.lateral = q.lateral;
  }

  /** Puts the car back on the racing surface near its current position. */
  resetToTrack(track: Track) {
    const q = track.query(this.x, this.z, this.trackIndex);
    this.place(track, q.index, Math.max(-3, Math.min(3, q.lateral * 0.3)));
  }

  update(dt: number, input: DriverInput, track: Track, assists: Assists) {
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.step(h, input, assists);
    // track position
    const q = track.query(this.x, this.z, this.trackIndex);
    this.trackIndex = q.index;
    this.trackS = q.s;
    this.lateral = q.lateral;
    this.surface = q.surface;
    this.onKerb = q.surface === 'kerb';
    this.collideWalls(track);
  }

  private step(dt: number, input: DriverInput, assists: Assists) {
    const s = this.spec;
    const speed = Math.abs(this.u);
    const m = s.mass;
    const L = s.cgToFront + s.cgToRear;

    // ---- steering: speed-sensitive lock with smoothing ----
    const kmh = speed * 3.6;
    const t = Math.min(1, kmh / 300);
    let lock = s.maxSteer + (s.highSpeedSteer - s.maxSteer) * Math.pow(t, 0.6);
    if (assists.steering) lock *= 1 - 0.15 * t;
    const targetSteer = -input.steer * lock;
    const steerRate = 2.4 + (1 - t) * 2;
    const ds = targetSteer - this.steerAngle;
    this.steerAngle += Math.sign(ds) * Math.min(Math.abs(ds), steerRate * dt);
    const delta = this.steerAngle;

    // ---- gearbox / reverse logic ----
    let throttle = input.throttle;
    let brake = input.brake;
    if (this.gear === -1) {
      // in reverse: brake key drives backwards, throttle brakes
      if (input.throttle > 0.1 && this.u > -0.5) this.gear = 1;
      const tmp = throttle;
      throttle = brake;
      brake = tmp;
    } else if (input.brake > 0.5 && input.throttle < 0.1 && speed < 0.8) {
      this.reverseTimer += dt;
      if (this.reverseTimer > 0.35) this.gear = -1;
    } else {
      this.reverseTimer = 0;
    }
    this.throttle = throttle;
    this.brake = brake;

    const gears = s.gearTopSpeeds;
    if (this.gear > 0) {
      const top = gears[this.gear - 1];
      this.rpm = Math.max(s.idleRpm, (Math.max(0, this.u) / top) * s.redline);
      if (this.shiftTimer <= 0) {
        if (this.rpm > s.shiftUpRpm && this.gear < gears.length) {
          this.gear++;
          this.shiftTimer = 0.06;
        } else if (this.gear > 1 && this.rpm < s.shiftDownRpm) {
          const lowerRpm = (Math.max(0, this.u) / gears[this.gear - 2]) * s.redline;
          if (lowerRpm < s.shiftUpRpm - 900) {
            this.gear--;
            this.shiftTimer = 0.04;
          }
        }
      }
    } else {
      this.rpm = Math.max(s.idleRpm, (Math.abs(this.u) / 12) * s.redline * 0.6);
    }
    this.shiftTimer -= dt;
    if (this.rpm > s.redline) this.rpm = s.redline;
    // idle flare with throttle at standstill
    if (speed < 2) this.rpm = Math.max(this.rpm, s.idleRpm + throttle * 5000);

    // ---- loads ----
    const surfGrip = SURFACE_GRIP[this.surface];
    const downforce = s.downforceCoef * this.u * this.u;
    const weight = m * GRAVITY;
    const transfer = (m * this.longAccel * s.cgHeight) / L;
    const fzF = Math.max(500, (weight * s.cgToRear) / L + downforce * s.aeroFront - transfer);
    const fzR = Math.max(500, (weight * s.cgToFront) / L + downforce * (1 - s.aeroFront) + transfer);
    const grip = this.tyreGrip;
    const muF = s.tyreMu * surfGrip * grip;
    let muR = s.tyreMu * surfGrip * s.rearGrip * grip;
    if (input.handbrake) muR *= 0.4;

    // ---- stability control reference: the yaw rate the steering is asking for ----
    const gripAccel = (muF * fzF + muR * fzR) / m;
    const uAbs = Math.max(Math.abs(this.u), 4);
    let yawRef = (this.u * Math.tan(delta)) / (L * (1 + 0.0012 * this.u * this.u));
    const yawMax = (gripAccel * 0.95) / uAbs;
    yawRef = Math.max(-yawMax, Math.min(yawMax, yawRef));
    const yawExcess = Math.abs(this.yawRate) - Math.abs(yawRef);
    // oversteer = rotating faster than asked, in the same direction (or against the steering)
    const oversteer = assists.stability && speed > 8 && (yawExcess > 0.04 || (Math.abs(this.yawRate) > 0.05 && Math.sign(this.yawRate) !== Math.sign(yawRef) && Math.abs(yawRef) > 0.02));
    this.escActive = oversteer;

    // ---- longitudinal forces (per axle) ----
    let fx = 0;
    let driveForce = 0;
    const maxRearLong = muR * fzR;
    const maxFrontLong = muF * fzF;
    if (this.gear > 0 && this.shiftTimer <= 0) {
      const top = gears[this.gear - 1];
      const rpmN = this.rpm / s.redline;
      const curve = 0.62 + 0.38 * Math.sin(Math.min(1, rpmN) * Math.PI * 0.55 + 0.25);
      const vEff = Math.max(this.u, top * 0.32, 4);
      let drive = (throttle * s.maxPower * curve) / vEff;
      if (this.rpm >= s.redline - 1 && this.gear === gears.length) drive = Math.min(drive, s.dragArea * this.draft * this.u * this.u);
      this.tcActive = false;
      if (assists.traction && drive > maxRearLong * 0.92) {
        drive = maxRearLong * 0.92;
        this.tcActive = true;
      }
      // stability control trims power while the rear is stepping out
      if (oversteer) {
        drive *= 0.45;
        this.tcActive = true;
      }
      fx += drive;
      driveForce = drive;
    } else if (this.gear === -1) {
      fx -= throttle * 5200 * (this.u > -9 ? 1 : 0);
    }
    // brakes: 60/40 front/rear bias, anti-lock limits each axle to 85% of its grip
    // so the tyres always keep some sideways grip while braking into a corner
    const brakeReq = brake * Math.min(s.maxBrakeDecel * m, (maxFrontLong + maxRearLong) * 0.98);
    // electronic brake distribution: the more steering, the less rear brake (keeps the rear planted)
    const steerFrac = Math.min(1, Math.abs(delta) / Math.max(0.02, lock));
    const rearShare = 0.4 * (1 - 0.6 * steerFrac);
    const frontBrake = Math.min(brakeReq * (1 - rearShare), maxFrontLong * 0.85);
    let rearBrake = Math.min(brakeReq * rearShare, maxRearLong * 0.8);
    // stability control also releases the rear brakes while the car is rotating too much
    if (oversteer) rearBrake *= 0.15;
    if (input.handbrake && Math.abs(this.u) > 0.3) rearBrake += 0.35 * maxRearLong;
    const engineBrake = throttle < 0.05 && this.gear > 0 ? 900 * Math.min(1, speed / 20) : 0;
    if (Math.abs(this.u) > 0.3) fx -= Math.sign(this.u) * (frontBrake + rearBrake + engineBrake);
    else if (brake > 0 && this.gear !== -1) this.u *= 0.9;
    // drag, rolling, surface
    fx -= Math.sign(this.u) * (s.dragArea * this.draft * this.u * this.u +s.rollingResistance + SURFACE_DRAG[this.surface] * Math.min(1, speed / 10));

    // friction circle per axle: longitudinal use reduces the grip left for cornering
    const frontLong = Math.min(frontBrake, maxFrontLong * 0.98);
    const rearLong = Math.min(Math.abs(driveForce - rearBrake - engineBrake), maxRearLong * 0.98);
    const frontLatCap = Math.sqrt(Math.max(0, maxFrontLong * maxFrontLong - frontLong * frontLong));
    const rearLatCap = Math.sqrt(Math.max(0, maxRearLong * maxRearLong - rearLong * rearLong));

    // ---- lateral tyre forces ----
    const uEff = Math.max(Math.abs(this.u), 4);
    const dir = this.u >= 0 ? 1 : -1;
    const slipF = Math.atan2(this.v + s.cgToFront * this.yawRate, uEff) - delta * dir;
    const slipR = Math.atan2(this.v - s.cgToRear * this.yawRate, uEff);
    const B = s.corneringB;
    const fyF = -frontLatCap * Math.sin(RHO_B * Math.atan(B * slipF));
    const fyR = -rearLatCap * Math.sin(RHO_B * Math.atan(B * slipR));
    this.frontSlip = slipF;
    this.rearSlip = slipR;

    // ---- integrate body frame ----
    const cosD = Math.cos(delta);
    const ax = (fx - fyF * Math.sin(delta)) / m;
    const ay = (fyR + fyF * cosD) / m;
    let yawTorque = s.cgToFront * fyF * cosD - s.cgToRear * fyR;

    // stability assist (ESC): brake the rotation back toward what the steering asks for,
    // and pull the nose back toward the direction of travel if the car is sliding
    const beta = Math.atan2(this.v, uEff);
    if (assists.stability && speed > 5) {
      const hb = input.handbrake ? 0.25 : 1;
      if (oversteer) yawTorque -= (this.yawRate - yawRef) * 20000 * hb;
      const excess = Math.abs(beta) - 0.06;
      if (excess > 0) yawTorque += Math.sign(beta) * excess * 40000 * hb;
      yawTorque -= this.yawRate * 900;
    }
    // low-speed yaw damping keeps parking-speed handling sane
    if (speed < 6) yawTorque -= this.yawRate * 2500 * (1 - speed / 6);

    this.u += (ax + this.v * this.yawRate) * dt;
    this.v += (ay - this.u * this.yawRate) * dt;
    this.yawRate += (yawTorque / s.yawInertia) * dt;
    if (speed < 1.5 && throttle < 0.05) {
      this.v *= 0.9;
      this.yawRate *= 0.9;
      if (Math.abs(this.u) < 0.15 && brake === 0) this.u *= 0.95;
    }
    this.longAccel += (ax - this.longAccel) * Math.min(1, dt * 8);
    this.latAccel += (ay - this.latAccel) * Math.min(1, dt * 8);

    this.heading += this.yawRate * dt;
    const fX = Math.sin(this.heading);
    const fZ = Math.cos(this.heading);
    // left vector = (cos h, -sin h)
    this.x += (fX * this.u + fZ * this.v) * dt;
    this.z += (fZ * this.u - fX * this.v) * dt;
    this.wheelSpin += (this.u / s.wheelRadius) * dt;

    // tyre wear: grows with how hard the tyres are working (cornering + braking/traction)
    if (this.wearRate > 0 && speed > 3) {
      const load = Math.min(2.2, (Math.abs(this.latAccel) + Math.abs(this.longAccel) * 0.6) / 22);
      const sliding = Math.min(1, Math.max(Math.abs(this.rearSlip), Math.abs(this.frontSlip)) * 6);
      const work = 0.35 + 0.65 * load + sliding * 0.8;
      this.tyreWear = Math.min(1, this.tyreWear + (dt * this.wearRate * COMPOUNDS[this.compound].wear * work * Math.min(1, speed / 40)) / MEDIUM_LIFE_SECONDS);
    }
  }

  /** Keeps the car inside the barrier envelope with a glancing-blow response. */
  private collideWalls(track: Track) {
    const i = this.trackIndex;
    const half = 1.0;
    // barriers, plus the pit wall when running alongside the pit lane
    const [minLat, maxLat] = track.lateralBounds(i, this.lateral, half);
    this.wallHit = 0;
    let pen = 0;
    let side = 0;
    if (this.lateral > maxLat) {
      pen = this.lateral - maxLat;
      side = 1;
    } else if (this.lateral < minLat) {
      pen = minLat - this.lateral;
      side = -1;
    }
    if (!side) return;
    const nx = track.nx[i] * side;
    const nz = track.nz[i] * side;
    this.x -= nx * pen;
    this.z -= nz * pen;
    this.lateral -= side * pen;
    // world velocity
    const fX = Math.sin(this.heading);
    const fZ = Math.cos(this.heading);
    let vx = fX * this.u + fZ * this.v;
    let vz = fZ * this.u - fX * this.v;
    const vn = vx * nx + vz * nz;
    if (vn > 0) {
      this.wallHit = vn;
      vx -= nx * vn * 1.25;
      vz -= nz * vn * 1.25;
      vx *= 0.97;
      vz *= 0.97;
      // align heading partially with the wall to avoid sticking
      this.yawRate *= 0.5;
    }
    this.u = vx * fX + vz * fZ;
    this.v = vx * fZ - vz * fX;
  }

  /** Simple impulse-based separation between two cars treated as capsules ≈ circles. */
  static collidePair(a: CarPhysics, b: CarPhysics) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const d2 = dx * dx + dz * dz;
    const minD = 2.1;
    if (d2 > 30 || d2 < 1e-6) return;
    // approximate car footprint as two circles along its length
    const pts = (c: CarPhysics) => [
      [c.x + c.forwardX * 1.4, c.z + c.forwardZ * 1.4],
      [c.x - c.forwardX * 1.4, c.z - c.forwardZ * 1.4],
    ];
    const pa = pts(a);
    const pb = pts(b);
    for (const [ax, az] of pa)
      for (const [bx, bz] of pb) {
        const ex = bx - ax;
        const ez = bz - az;
        const d = Math.hypot(ex, ez);
        if (d >= minD || d < 1e-4) continue;
        const nx = ex / d;
        const nz = ez / d;
        const pen = (minD - d) / 2;
        a.x -= nx * pen;
        a.z -= nz * pen;
        b.x += nx * pen;
        b.z += nz * pen;
        const va = a.worldVel();
        const vb = b.worldVel();
        const rel = (vb[0] - va[0]) * nx + (vb[1] - va[1]) * nz;
        if (rel < 0) {
          const j = -rel * 0.6;
          a.setWorldVel(va[0] - nx * j, va[1] - nz * j);
          b.setWorldVel(vb[0] + nx * j, vb[1] + nz * j);
        }
      }
  }

  worldVel(): [number, number] {
    const fX = Math.sin(this.heading);
    const fZ = Math.cos(this.heading);
    return [fX * this.u + fZ * this.v, fZ * this.u - fX * this.v];
  }

  setWorldVel(vx: number, vz: number) {
    const fX = Math.sin(this.heading);
    const fZ = Math.cos(this.heading);
    this.u = vx * fX + vz * fZ;
    this.v = vx * fZ - vz * fX;
  }
}
