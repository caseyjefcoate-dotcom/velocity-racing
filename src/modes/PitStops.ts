import type { DriverInput } from '../engine/Input';
import type { CarPhysics } from '../vehicle/CarPhysics';
import { PIT, type Track } from '../track/Track';
import type { Compound } from '../vehicle/Tyres';

export type PitPhase = 'none' | 'entry' | 'lane' | 'service' | 'exit';

export interface PitState {
  phase: PitPhase;
  /** "box this lap": pit at the next entry */
  requested: boolean;
  nextCompound: Compound;
  /** garage box position, metres relative to the start line */
  boxRel: number;
  /** seconds of service left while stationary */
  service: number;
  serviced: boolean;
  stops: number;
  /** time lost in the last stop (lane + service), seconds, for the HUD */
  lastStopTime: number;
  entryTime: number;
}

export function newPitState(gridIndex: number, compound: Compound): PitState {
  return {
    phase: 'none',
    requested: false,
    nextCompound: compound,
    boxRel: PIT.boxFirst + PIT.boxSpacing * (gridIndex % PIT.boxCount),
    service: 0,
    serviced: false,
    stops: 0,
    lastStopTime: 0,
    entryTime: 0,
  };
}

const smooth = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

/** Lateral position (track-relative, + = left) of the pit path at a lap position. */
function pathLateral(track: Track, rel: number, pit: PitState, entryLat: number): number {
  const hw = track.halfWidth;
  const side = track.layout.pitSide;
  const fast = hw + PIT.fastLane;
  const box = hw + PIT.boxLane;
  let off: number;
  if (rel < PIT.wallStart) {
    off = entryLat + (fast - entryLat) * smooth((rel - PIT.entryStart) / (PIT.wallStart - PIT.entryStart - 10));
  } else if (rel > PIT.wallEnd) {
    off = fast + (hw - 3 - fast) * smooth((rel - PIT.wallEnd) / (PIT.exitEnd - PIT.wallEnd));
  } else if (!pit.serviced) {
    off = fast + (box - fast) * smooth((rel - (pit.boxRel - 45)) / 30);
  } else {
    off = box + (fast - box) * smooth((rel - pit.boxRel) / 35);
  }
  return off * side;
}

/**
 * Pit-lane autopilot: follows the pit path, holds the speed limit, stops in
 * the car's box and rejoins. Returns the input for this frame.
 */
export function pitDrive(track: Track, car: CarPhysics, pit: PitState, entryLat: number): DriverInput {
  const rel = track.relS(car.trackS);
  const speed = Math.max(0, car.u);
  const look = 6 + speed * 0.35;
  const tRel = rel + look;
  const lat = pathLateral(track, tRel, pit, entryLat);
  const i = track.wrap(Math.round((((tRel % track.length) + track.length) % track.length) / track.step));
  const tx = track.x[i] + track.nx[i] * lat;
  const tz = track.z[i] + track.nz[i] * lat;
  const dx = tx - car.x;
  const dz = tz - car.z;
  const fwd = dx * car.forwardX + dz * car.forwardZ;
  const left = dx * Math.cos(car.heading) - dz * Math.sin(car.heading);
  const alpha = Math.atan2(left, Math.max(0.1, fwd));
  const steerAngle = Math.atan2(2 * 3.4 * Math.sin(alpha), look);
  const lock = Math.max(0.06, car.spec.maxSteer + (car.spec.highSpeedSteer - car.spec.maxSteer) * Math.pow(Math.min(1, (speed * 3.6) / 300), 0.6));
  const steer = Math.max(-1, Math.min(1, -steerAngle / lock));

  // speed: brake down to the limiter before the pit wall, then hold it; stop in the box
  let target = 90;
  if (rel < PIT.wallStart) target = Math.sqrt(PIT.limit ** 2 + 2 * 14 * Math.max(0, PIT.wallStart - rel - 5));
  else if (rel <= PIT.wallEnd) {
    target = PIT.limit;
    if (!pit.serviced) {
      const toBox = pit.boxRel - rel;
      target = Math.min(target, Math.sqrt(2 * 6 * Math.max(0, toBox - 0.3)));
    }
  }
  const err = target - speed;
  let throttle = 0;
  let brake = 0;
  if (err > 1) throttle = 1;
  else if (err > -0.5) throttle = 0.3 + err * 0.3;
  else brake = Math.min(1, -err / 6);
  return { throttle: Math.max(0, Math.min(1, throttle)), brake, steer, handbrake: false };
}

/** Advances the pit state machine. Returns true while the car must be held still. */
export function updatePit(track: Track, car: CarPhysics, pit: PitState, dt: number, raceTime: number): boolean {
  const rel = track.relS(car.trackS);
  switch (pit.phase) {
    case 'entry':
      if (rel >= PIT.wallStart && rel < PIT.wallEnd) pit.phase = 'lane';
      break;
    case 'lane':
      // stop in (or just past) the box once the car has come to rest
      if (!pit.serviced && Math.abs(pit.boxRel - rel) < 4 && Math.abs(car.u) < 1.2) {
        pit.phase = 'service';
        pit.service = 2.2 + Math.random() * 0.6;
      } else if (rel >= PIT.wallEnd) pit.phase = 'exit';
      break;
    case 'service':
      pit.service -= dt;
      car.u = car.v = car.yawRate = 0;
      if (pit.service <= 0) {
        car.fitTyres(pit.nextCompound);
        pit.serviced = true;
        pit.stops++;
        pit.phase = 'lane';
      }
      return true;
    case 'exit':
      if (rel >= PIT.exitEnd || rel < PIT.entryStart) {
        pit.phase = 'none';
        pit.requested = false;
        pit.lastStopTime = raceTime - pit.entryTime;
      }
      break;
  }
  return false;
}

/** Should this car start the pit sequence now? */
export function shouldEnterPit(track: Track, car: CarPhysics, pit: PitState, manualAllowed: boolean): boolean {
  if (pit.phase !== 'none') return false;
  const rel = track.relS(car.trackS);
  if (rel < PIT.entryStart || rel > PIT.entryStart + 45) return false;
  if (pit.requested) return true;
  // a player can also just steer into the pit entry
  return manualAllowed && car.lateral * track.layout.pitSide > track.halfWidth + 1.2;
}

export function beginPit(pit: PitState, raceTime: number) {
  pit.phase = 'entry';
  pit.serviced = false;
  pit.requested = true;
  pit.entryTime = raceTime;
}
