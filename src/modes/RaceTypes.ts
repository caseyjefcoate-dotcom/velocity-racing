import type { TimeOfDay } from '../track/TrackDefinition';
import type { Weather } from '../graphics/Weather';
import type { Handling, Upgrades } from '../vehicle/CarSpec';
import type { Compound, TyreWearSetting } from '../vehicle/Tyres';

export type RaceMode = 'quick' | 'timetrial' | 'career' | 'online';

export interface RivalDef {
  id: string;
  name: string;
  liveryId: string;
  skill: number; // 0.85 .. 1.0
}

export interface RaceConfig {
  mode: RaceMode;
  layoutId: string;
  timeOfDay: TimeOfDay;
  /** Visual weather (cosmetic only). Defaults to clear. */
  weather?: Weather;
  laps: number;
  playerName: string;
  playerLivery: string;
  upgrades: Upgrades;
  rivals: RivalDef[];
  /** AI pace multiplier 0.85 .. 1.0 */
  difficulty: number;
  careerRound?: number;
  /** 'arcade' = flat-out grip, 'sim' = braking matters. Applies to every car in the race. */
  handling: Handling;
  /** Car the player drives, and the car every AI driver uses. */
  playerCar: string;
  aiCar: string;
  /** Online: everyone races identical stock performance (cars differ only in looks). */
  equalCars?: boolean;
  /** Tyre wear rate; 'off' disables wear (and the need to pit). */
  tyreWear?: TyreWearSetting;
  /** Compound the player starts on. */
  startCompound?: Compound;
  online?: OnlineRaceSetup;
}

/** Grid for an online race, in grid order. AI cars are simulated by the host. */
export interface OnlineRaceSetup {
  selfId: string;
  hostId: string;
  entrants: { id: string; name: string; liveryId: string; carId: string; kind: 'player' | 'ai'; skill: number }[];
}

export interface ResultRow {
  id: string;
  name: string;
  liveryId: string;
  isPlayer: boolean;
  position: number;
  totalTime: number | null; // null = did not finish the full distance
  gapText: string;
  bestLap: number | null;
  lapsDone: number;
}

export interface RaceResult {
  config: RaceConfig;
  rows: ResultRow[];
  fastestLapId: string | null;
  playerBestLap: number | null;
}

export function formatLap(t: number | null | undefined): string {
  if (t == null || !isFinite(t)) return '--:--.---';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}
