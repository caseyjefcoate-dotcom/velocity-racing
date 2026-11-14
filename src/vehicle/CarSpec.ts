/** Tunable vehicle parameters for the arcade-sim model. SI units. */
export interface CarSpec {
  mass: number;
  yawInertia: number;
  /** CG to front / rear axle */
  cgToFront: number;
  cgToRear: number;
  cgHeight: number;
  wheelRadius: number;
  maxPower: number; // W
  gearTopSpeeds: number[]; // m/s at redline per gear
  redline: number;
  idleRpm: number;
  shiftUpRpm: number;
  shiftDownRpm: number;
  dragArea: number; // 0.5 * rho * Cd * A combined coefficient
  downforceCoef: number; // N per (m/s)^2
  tyreMu: number;
  corneringB: number;
  maxSteer: number; // rad at low speed
  highSpeedSteer: number; // rad at ~300 km/h
  maxBrakeDecel: number; // m/s^2 ceiling (before grip limit)
  rollingResistance: number;
  /** Rear tyre grip relative to front (wider rears). >1 gives a stable, understeering car. */
  rearGrip: number;
  /** Share of downforce on the front axle (aero balance). */
  aeroFront: number;
}

export const BASE_SPEC: CarSpec = {
  mass: 800,
  yawInertia: 1150,
  cgToFront: 1.85,
  cgToRear: 1.55,
  cgHeight: 0.3,
  wheelRadius: 0.36,
  maxPower: 610_000,
  gearTopSpeeds: [22, 33, 44, 55, 65, 75, 84, 93].map((v) => v),
  redline: 12500,
  idleRpm: 4000,
  shiftUpRpm: 12100,
  shiftDownRpm: 8200,
  dragArea: 0.78,
  downforceCoef: 2.3,
  tyreMu: 1.75,
  corneringB: 9,
  maxSteer: 0.33,
  highSpeedSteer: 0.075,
  maxBrakeDecel: 48,
  rollingResistance: 120,
  rearGrip: 1.12,
  aeroFront: 0.42,
};

export interface Upgrades {
  engine: number; // 0..3
  aero: number;
  brakes: number;
  grip: number;
}

export const NO_UPGRADES: Upgrades = { engine: 0, aero: 0, brakes: 0, grip: 0 };

/**
 * Handling model. 'arcade' is tuned so most corners are taken flat out: far
 * more mechanical grip and downforce, more steering lock at speed.
 * 'sim' is the original arcade-sim tune where braking matters.
 */
export type Handling = 'arcade' | 'sim';

export function baseSpec(handling: Handling): CarSpec {
  if (handling === 'sim') return BASE_SPEC;
  return {
    ...BASE_SPEC,
    tyreMu: BASE_SPEC.tyreMu * 1.6,
    downforceCoef: BASE_SPEC.downforceCoef * 2.2,
    highSpeedSteer: 0.08,
    maxSteer: 0.32,
    corneringB: 8,
    maxBrakeDecel: 55,
  };
}

/** Per-car performance multipliers (see CarCatalog). */
export interface CarStatsLike {
  power: number;
  grip: number;
  downforce: number;
  drag: number;
  brakes: number;
}

const NEUTRAL: CarStatsLike = { power: 1, grip: 1, downforce: 1, drag: 1, brakes: 1 };

/** Combines handling model, car, upgrades and AI performance scaling. */
export function buildSpec(up: Upgrades, perf = 1, handling: Handling = 'arcade', car: CarStatsLike = NEUTRAL): CarSpec {
  const b = baseSpec(handling);
  return {
    ...b,
    maxPower: b.maxPower * car.power * (1 + up.engine * 0.035) * perf,
    downforceCoef: b.downforceCoef * car.downforce * (1 + up.aero * 0.05),
    dragArea: b.dragArea * car.drag * (1 + up.aero * 0.01),
    maxBrakeDecel: b.maxBrakeDecel * car.brakes * (1 + up.brakes * 0.06),
    tyreMu: b.tyreMu * car.grip * (1 + up.grip * 0.025) * (0.97 + 0.03 * perf),
  };
}

export const GRAVITY = 9.81;
