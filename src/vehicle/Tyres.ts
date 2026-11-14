export type Compound = 'soft' | 'medium' | 'hard';
export type TyreWearSetting = 'off' | 'normal' | 'high';

export interface CompoundDef {
  id: Compound;
  label: string;
  letter: string;
  color: string;
  /** grip multiplier on fresh tyres */
  grip: number;
  /** relative wear speed */
  wear: number;
}

export const COMPOUNDS: Record<Compound, CompoundDef> = {
  soft: { id: 'soft', label: 'Soft', letter: 'S', color: '#ff3b30', grip: 1.04, wear: 1.7 },
  medium: { id: 'medium', label: 'Medium', letter: 'M', color: '#ffd60a', grip: 1.0, wear: 1.0 },
  hard: { id: 'hard', label: 'Hard', letter: 'H', color: '#f2f2f2', grip: 0.96, wear: 0.6 },
};

export const COMPOUND_ORDER: Compound[] = ['soft', 'medium', 'hard'];

export const WEAR_MULT: Record<TyreWearSetting, number> = { off: 0, normal: 1, high: 2.2 };

/**
 * Seconds of average racing for a medium tyre to wear out completely.
 * Tuned so mediums last ~4 laps of Kestrel Valley before the AI would pit,
 * softs ~2.5 laps and hards ~7 laps.
 */
export const MEDIUM_LIFE_SECONDS = 480;

/** Grip multiplier for a compound at a given wear (0 = new, 1 = finished). */
export function tyreGrip(compound: Compound, wear: number) {
  return COMPOUNDS[compound].grip * (1 - 0.22 * Math.pow(Math.min(1, wear), 1.4));
}
