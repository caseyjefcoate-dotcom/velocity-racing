import type { DriverInput } from '../engine/Input';
import type { CarPhysics } from '../vehicle/CarPhysics';
import type { Track } from '../track/Track';

/**
 * Racing-line follower: pure-pursuit steering toward a speed-dependent
 * look-ahead point and throttle/brake control against the track speed profile.
 */
export class AIDriver {
  private laneOffset = 0;
  private laneTarget = 0;
  private mistakeTimer = 0;
  private mistake = 0;

  constructor(public skill: number, private seed: number, private profile: Float32Array) {}

  drive(car: CarPhysics, track: Track, others: CarPhysics[], dt: number, raceStarted: boolean): DriverInput {
    // hold on the handbrake (brake alone would engage reverse at standstill)
    if (!raceStarted) return { throttle: 0, brake: 0, steer: 0, handbrake: true };
    const speed = Math.max(0, car.u);
    const i = car.trackIndex;

    // simple overtaking: if a car is close ahead, pick a side
    this.laneTarget = 0;
    for (const o of others) {
      if (o === car) continue;
      let ds = o.trackS - car.trackS;
      if (ds < -track.length / 2) ds += track.length;
      if (ds > track.length / 2) ds -= track.length;
      if (ds > 0 && ds < 22) {
        const lat = o.lateral - car.lateral;
        if (Math.abs(lat) < 2.6) this.laneTarget = lat > 0 ? -3.2 : 3.2;
      }
    }
    this.laneOffset += (this.laneTarget - this.laneOffset) * Math.min(1, dt * 1.2);

    // occasional small mistakes for lower skill drivers
    this.mistakeTimer -= dt;
    if (this.mistakeTimer <= 0) {
      this.mistakeTimer = 3 + ((this.seed * 7919 + performance.now()) % 6);
      this.mistake = (1 - this.skill) * (Math.random() - 0.5) * 2;
    }

    const lookAhead = 7 + speed * 0.42;
    const ai = track.wrap(i + Math.round(lookAhead / track.step));
    const lim = track.halfWidth - 1.2;
    const off = Math.max(-lim, Math.min(lim, track.lineOffset[ai] + this.laneOffset));
    const tx = track.x[ai] + track.nx[ai] * off;
    const tz = track.z[ai] + track.nz[ai] * off;
    const dx = tx - car.x;
    const dz = tz - car.z;
    // angle to target relative to heading (+ = left)
    const fwd = dx * car.forwardX + dz * car.forwardZ;
    const left = dx * Math.cos(car.heading) - dz * Math.sin(car.heading);
    const alpha = Math.atan2(left, Math.max(0.1, fwd));
    const L = 3.4;
    const steerAngle = Math.atan2(2 * L * Math.sin(alpha), lookAhead);
    const lock = Math.max(0.06, car.spec.maxSteer + (car.spec.highSpeedSteer - car.spec.maxSteer) * Math.pow(Math.min(1, (speed * 3.6) / 300), 0.6));
    let steer = -steerAngle / lock + this.mistake * 0.05;
    steer = Math.max(-1, Math.min(1, steer));

    // speed target: minimum of profile over the braking horizon
    let target = Infinity;
    const horizon = Math.round((speed * 0.5 + 10) / track.step);
    for (let k = 0; k <= horizon; k += 2) target = Math.min(target, this.profile[track.wrap(i + k)]);
    // slower on worn tyres, a touch quicker on fresh softs
    target *= (0.84 + 0.16 * this.skill) * Math.sqrt(car.tyreGrip);
    if (car.surface === 'grass' || car.surface === 'gravel') target = Math.min(target, 30);

    let throttle = 0;
    let brake = 0;
    const err = target - speed;
    if (err > 1.5) throttle = 1;
    else if (err > -0.5) throttle = 0.35 + err * 0.3;
    else if (err > -3) throttle = 0;
    else brake = Math.min(1, -err / 12);
    // lift when sliding
    if (Math.abs(car.rearSlip) > 0.14) throttle *= 0.5;
    return { throttle: Math.max(0, Math.min(1, throttle)), brake, steer, handbrake: false };
  }
}
