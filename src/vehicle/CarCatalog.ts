// Car catalogue. Pure data (no browser/three.js imports) so the server can
// validate car ids too. Makes and model names are fictional.

export type LiverySlot = 'primary' | 'secondary' | 'accent' | 'helmet';

export interface PaintRule {
  /** Regular expression (case-insensitive) tested against material names, then mesh/node names. */
  match: string;
  slot: LiverySlot;
}

/** A sponsor/number decal placed on both sides of the car (mirrored in x). */
export interface DecalAnchor {
  kind: 'title' | 'sponsor1' | 'sponsor2' | 'number';
  /** position on the car's left side (+x); the right side is mirrored */
  pos: [number, number, number];
  width: number;
  /** which livery colour is underneath (for logo contrast) */
  panel: 'primary' | 'secondary';
  /** 'side' faces sideways, 'top' lies on top of the body reading toward the nose */
  facing?: 'side' | 'top';
  /** for 'top' decals: nose-down slope in radians */
  tilt?: number;
}

export type CarModelSource =
  /** Prepared GLB with LOD roots, each holding 'body' + wheel_FL/FR/RL/RR and livery-named materials. */
  | { kind: 'rigged'; url: string; lods: string[] }
  /** Arbitrary GLB, normalised at load time (see prepareCars in CarModel.ts). */
  | {
      kind: 'glb';
      url: string;
      node?: string;
      length: number;
      paint: PaintRule[];
    };

export interface CarStats {
  power: number;
  grip: number;
  downforce: number;
  drag: number;
  brakes: number;
}

export interface CarDef {
  id: string;
  name: string;
  make: string;
  era: string;
  blurb: string;
  price: number;
  stats: CarStats;
  model: CarModelSource;
  decals: DecalAnchor[];
  /** Model credit shown in the garage and the credits screen. */
  credit?: string;
}

export const CARS: CarDef[] = [
  {
    id: 'vf26',
    name: 'VF-26',
    make: 'VELOCITY',
    era: '2026',
    blurb: 'The works car. Balanced, stable and quick everywhere.',
    price: 0,
    stats: { power: 1, grip: 1, downforce: 1, drag: 1, brakes: 1 },
    model: { kind: 'rigged', url: 'models/vf26.glb', lods: ['VF26_LOD0', 'VF26_LOD1'] },
    decals: [
      { kind: 'title', pos: [0.757, 0.39, -0.05], width: 0.62, panel: 'primary' },
      { kind: 'number', pos: [0.34, 0.6, -0.8], width: 0.3, panel: 'primary' },
      { kind: 'sponsor1', pos: [0.526, 0.86, -2.23], width: 0.42, panel: 'secondary' },
      { kind: 'sponsor2', pos: [0.95, 0.24, 2.74], width: 0.36, panel: 'secondary' },
      { kind: 'title', pos: [0, 0.495, 1.72], width: 0.2, panel: 'primary', facing: 'top', tilt: 0.2 },
    ],
  },
  {
    id: 'aurion',
    name: 'AR-22',
    make: 'Aurion',
    era: '2022',
    blurb: 'Ground-effect era challenger. More downforce, sharper turn-in, the fastest car in the paddock.',
    price: 375_000,
    stats: { power: 1.04, grip: 1.03, downforce: 1.06, drag: 1.0, brakes: 1.04 },
    model: { kind: 'rigged', url: 'models/cars/f22.glb', lods: ['F22_LOD0', 'F22_LOD1', 'F22_LOD2'] },
    decals: [
      { kind: 'title', pos: [0.8, 0.5, -0.55], width: 0.7, panel: 'primary' },
      { kind: 'number', pos: [0.31, 0.78, -1.35], width: 0.3, panel: 'primary' },
      { kind: 'sponsor1', pos: [0.645, 0.85, -2.33], width: 0.42, panel: 'secondary' },
      { kind: 'sponsor2', pos: [1.0, 0.33, 2.18], width: 0.34, panel: 'secondary' },
    ],
    credit: '"F1 2022 (free)" by 3dblenderlol, licensed CC-BY-4.0 — sketchfab.com/3dblenderlol',
  },
  {
    id: 'vireo',
    name: 'FR-7',
    make: 'Vireo',
    era: '2024',
    blurb: 'Sharp, light and eager. Strong traction out of slow corners, a little less top speed.',
    price: 250_000,
    stats: { power: 1.02, grip: 1.04, downforce: 1.03, drag: 1.02, brakes: 1.03 },
    model: {
      kind: 'glb',
      url: 'models/cars/formula-racer.glb',
      length: 5.6,
      paint: [
        { match: '^Paint_Red$', slot: 'primary' },
        { match: '^Paint_White$', slot: 'secondary' },
        { match: '^Paint_Black$', slot: 'accent' },
      ],
    },
    decals: [],
    credit: '"Formula Racer" by vinish.dev (vinish.dev/free-3d-models), licensed CC BY 4.0',
  },
  {
    id: 'orrin',
    name: 'OR-1',
    make: 'Orrin',
    era: '2026',
    blurb: 'The new benchmark: big downforce, mighty brakes and the highest top speed in the paddock.',
    price: 500_000,
    stats: { power: 1.06, grip: 1.04, downforce: 1.07, drag: 0.98, brakes: 1.06 },
    model: {
      kind: 'glb',
      url: 'models/cars/formula-v1.glb',
      length: 5.5,
      paint: [
        { match: '^paint_primary', slot: 'primary' },
        { match: '^paint_secondary', slot: 'secondary' },
        { match: '^paint_accent', slot: 'accent' },
        { match: '^helmet', slot: 'helmet' },
      ],
    },
    decals: [],
    credit: '"Formula Car V1" by tevy.dev, released CC0 (public domain)',
  },
];

export const CAR_IDS = CARS.map((c) => c.id);

/** Cars that existed in earlier versions, with their price, for refunds. */
export const RETIRED_CARS: Record<string, number> = { strata: 85_000, aether: 60_000, talon: 45_000, brennan: 30_000 };

export function getCar(id: string | undefined): CarDef {
  return CARS.find((c) => c.id === id) ?? CARS[0];
}

/** 0..100 ratings for the garage bars. */
export function carRatings(c: CarDef) {
  const s = c.stats;
  const clamp = (v: number) => Math.round(Math.max(5, Math.min(100, v)));
  return {
    topSpeed: clamp(((s.power / s.drag) ** 0.33 - 0.75) * 330),
    acceleration: clamp((s.power - 0.55) * 200),
    grip: clamp((s.grip * 0.65 + s.downforce * 0.35 - 0.45) * 160),
    braking: clamp((s.brakes - 0.6) * 220),
  };
}
