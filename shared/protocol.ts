// Wire protocol shared by the game client (src/net) and the server (server/src).
// Messages are JSON over a WebSocket, one lobby per connection.

export const PROTOCOL_VERSION = 3;
export const MAX_PLAYERS = 8;
export const MAX_GRID = 12;

export type Handling = 'arcade' | 'sim';

export interface LobbySettings {
  layoutId: string;
  timeOfDay: 'day' | 'golden' | 'sunset' | 'evening';
  laps: number;
  /** AI cars added to the grid (simulated by the host's browser). */
  aiCount: number;
  difficulty: number;
  handling: Handling;
  /** Every car gets identical stock performance; car choice is cosmetic. */
  equalCars: boolean;
  /** Tyre wear; pit stops matter when it is on. */
  tyreWear: 'off' | 'normal' | 'high';
  /** Visual weather (cosmetic). Optional so older servers/clients still interoperate. */
  weather?: 'clear' | 'cloudy' | 'overcast' | 'rain';
}

export const DEFAULT_SETTINGS: LobbySettings = {
  layoutId: 'kestrel-gp',
  timeOfDay: 'day',
  laps: 3,
  aiCount: 4,
  difficulty: 0.92,
  handling: 'arcade',
  equalCars: true,
  tyreWear: 'normal',
  weather: 'clear',
};

export interface LobbyPlayer {
  id: string;
  name: string;
  livery: string;
  car: string;
}

export interface LobbyState {
  code: string;
  name: string;
  public: boolean;
  hostId: string;
  phase: 'lobby' | 'racing';
  players: LobbyPlayer[];
  settings: LobbySettings;
}

export interface LobbySummary {
  code: string;
  name: string;
  players: number;
  max: number;
  phase: 'lobby' | 'racing';
  layoutId: string;
}

export interface GridEntry {
  id: string;
  name: string;
  liveryId: string;
  carId: string;
  kind: 'player' | 'ai';
  skill: number;
}

/** [id, pose] where pose = [x, z, heading, u, v, steer, lapCount, trackS, bestLap, lastLap, finishTime]. */
export type WirePose = [string, number[]];

export type ClientMsg =
  | { t: 'hello'; v: number; name: string; livery: string; car: string }
  | { t: 'settings'; settings: LobbySettings }
  | { t: 'livery'; livery: string }
  | { t: 'car'; car: string }
  | { t: 'start' }
  | { t: 'pose'; poses: WirePose[] }
  | { t: 'end' }
  | { t: 'ping'; ts: number };

export type ServerMsg =
  | { t: 'welcome'; id: string; lobby: LobbyState }
  | { t: 'lobby'; lobby: LobbyState }
  | { t: 'start'; grid: GridEntry[]; settings: LobbySettings; hostId: string }
  | { t: 'pose'; from: string; poses: WirePose[] }
  | { t: 'left'; ids: string[] }
  | { t: 'error'; message: string }
  | { t: 'pong'; ts: number };

/** Clamp untrusted settings from a client to sane values. */
export function sanitizeSettings(s: Partial<LobbySettings>, layoutIds: string[]): LobbySettings {
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  return {
    layoutId: typeof s.layoutId === 'string' && layoutIds.includes(s.layoutId) ? s.layoutId : DEFAULT_SETTINGS.layoutId,
    timeOfDay: s.timeOfDay === 'sunset' || s.timeOfDay === 'golden' || s.timeOfDay === 'evening' ? s.timeOfDay : 'day',
    laps: Math.round(num(s.laps, 1, 20, DEFAULT_SETTINGS.laps)),
    aiCount: Math.round(num(s.aiCount, 0, MAX_GRID - 1, DEFAULT_SETTINGS.aiCount)),
    difficulty: num(s.difficulty, 0.7, 1, DEFAULT_SETTINGS.difficulty),
    handling: s.handling === 'sim' ? 'sim' : 'arcade',
    equalCars: s.equalCars !== false,
    tyreWear: s.tyreWear === 'off' || s.tyreWear === 'high' ? s.tyreWear : 'normal',
    weather: s.weather === 'cloudy' || s.weather === 'overcast' || s.weather === 'rain' ? s.weather : 'clear',
  };
}
