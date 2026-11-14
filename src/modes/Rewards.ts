import type { RaceResult } from './RaceTypes';

export interface Reward {
  credits: number;
  lines: [string, number][];
}

/**
 * Prize money for Quick Race and Online races (Career pays through its own
 * calendar). Scales with distance, field size and difficulty; online pays more.
 */
export function raceReward(result: RaceResult): Reward {
  const c = result.config;
  const me = result.rows.find((r) => r.isPlayer);
  if (!me || c.mode === 'career' || c.mode === 'timetrial') return { credits: 0, lines: [] };
  const field = result.rows.length;
  const finished = me.gapText !== 'DNF';
  const base = 1_500 + 1_200 * c.laps;
  const fieldMul = 1 + (field - 1) / 6;
  const diffMul = c.mode === 'online' ? 1 : 0.7 + (c.difficulty - 0.8) * 2.5;
  const position = finished && field > 1 ? Math.max(0.15, 1 - (me.position - 1) / field) : finished ? 0.5 : 0;
  const lines: [string, number][] = [];
  const prize = Math.round((base * fieldMul * diffMul * position) / 100) * 100;
  if (prize > 0) lines.push([`P${me.position} of ${field}`, prize]);
  if (finished && me.position === 1 && field > 1) lines.push(['Race win', Math.round(prize * 0.25 / 100) * 100]);
  if (finished && result.fastestLapId === me.id && field > 1) lines.push(['Fastest lap', 1_500]);
  if (c.mode === 'online' && finished) lines.push(['Online bonus', Math.round(prize * 0.5 / 100) * 100]);
  return { credits: lines.reduce((s, l) => s + l[1], 0), lines };
}

/** Time trial pays per completed lap, plus a bonus for a personal best. */
export const TT_LAP_REWARD = 600;
export const TT_PB_REWARD = 2_500;
