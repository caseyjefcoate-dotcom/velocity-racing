import { Store } from '../state/store';
import { TEAM_LIVERIES, aiDriverName } from '../models/Liveries';
import { addCredits, grantLivery } from '../state/profile';
import { NO_UPGRADES, type Upgrades } from '../vehicle/CarSpec';
import type { RaceResult, RivalDef } from './RaceTypes';
import type { TimeOfDay } from '../track/TrackDefinition';
import type { Weather } from '../graphics/Weather';

export interface CalendarRound {
  name: string;
  layoutId: string;
  timeOfDay: TimeOfDay;
  laps: number;
  weather?: Weather;
}

export const CALENDAR: CalendarRound[] = [
  { name: 'Kestrel Valley Opener', layoutId: 'kestrel-gp', timeOfDay: 'day', laps: 3, weather: 'cloudy' },
  { name: 'Sandhaven Desert Prix', layoutId: 'sandhaven', timeOfDay: 'day', laps: 3 },
  { name: 'Port Marena Harbour Race', layoutId: 'port-marena', timeOfDay: 'day', laps: 4, weather: 'rain' },
  { name: 'Alpenring Mountain Sprint', layoutId: 'alpenring', timeOfDay: 'day', laps: 4, weather: 'overcast' },
  { name: 'Twilight Reverse', layoutId: 'kestrel-rev', timeOfDay: 'sunset', laps: 3 },
  { name: 'Sandhaven Night Run', layoutId: 'sandhaven-rev', timeOfDay: 'evening', laps: 4 },
  { name: 'Marena Golden Hour', layoutId: 'port-marena', timeOfDay: 'golden', laps: 5 },
  { name: 'Alpenring Grand Prix', layoutId: 'alpenring', timeOfDay: 'sunset', laps: 5 },
  { name: 'Autumn Endurance', layoutId: 'kestrel-gp', timeOfDay: 'sunset', laps: 6, weather: 'rain' },
  { name: 'Season Finale', layoutId: 'kestrel-gp', timeOfDay: 'day', laps: 5 },
];

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const UPGRADE_LABELS: Record<keyof Upgrades, string> = {
  engine: 'Power Unit',
  aero: 'Aerodynamics',
  brakes: 'Brakes',
  grip: 'Tyre & Suspension',
};

export interface CareerState {
  active: boolean;
  driverName: string;
  teamId: string;
  season: number;
  round: number; // index into CALENDAR
  /** @deprecated wallet moved to the profile; kept so old saves can be migrated */
  credits: number;
  /** @deprecated upgrades are per car in the profile */
  upgrades: Upgrades;
  points: Record<string, number>;
  rivals: RivalDef[];
  history: { season: number; round: number; position: number; points: number }[];
  titles: number;
  lastSeasonChampion: string | null;
}

function makeRivals(playerTeam: string, season: number): RivalDef[] {
  const teams = TEAM_LIVERIES.filter((l) => l.id !== playerTeam);
  return teams.slice(0, 11).map((l, i) => ({
    id: `ai-${l.id}`,
    name: aiDriverName(i + season * 3),
    liveryId: l.id,
    skill: Math.min(1, 0.86 + ((i * 37) % 11) * 0.012 + season * 0.01),
  }));
}

const EMPTY: CareerState = {
  active: false,
  driverName: 'Player',
  teamId: 'velocity',
  season: 1,
  round: 0,
  credits: 0,
  upgrades: { ...NO_UPGRADES },
  points: {},
  rivals: [],
  history: [],
  titles: 0,
  lastSeasonChampion: null,
};

export const careerStore = new Store<CareerState>(EMPTY, 'velocity.career.v1');

export function startCareer(driverName: string, teamId: string) {
  // joining a team gives you its livery
  grantLivery(teamId);
  addCredits(25_000);
  careerStore.set({
    ...EMPTY,
    active: true,
    driverName: driverName.trim() || 'Player',
    teamId,
    credits: 0,
    rivals: makeRivals(teamId, 1),
    points: {},
  });
}

export function resetCareer() {
  careerStore.set({ ...EMPTY });
}

export function standings(state: CareerState) {
  const rows = [
    { id: 'player', name: state.driverName, liveryId: state.teamId, points: state.points['player'] ?? 0, isPlayer: true },
    ...state.rivals.map((r) => ({ id: r.id, name: r.name, liveryId: r.liveryId, points: state.points[r.id] ?? 0, isPlayer: false })),
  ];
  return rows.sort((a, b) => b.points - a.points);
}

export interface CareerAward {
  points: number;
  credits: number;
  position: number;
  seasonComplete: boolean;
  champion: string | null;
}

/** Applies a finished career race to the save: points, prize money, calendar progress. */
export function applyCareerResult(result: RaceResult): CareerAward {
  const s = careerStore.get();
  const points = { ...s.points };
  let playerPts = 0;
  let playerPos = 0;
  for (const row of result.rows) {
    let pts = POINTS[row.position - 1] ?? 0;
    if (result.fastestLapId === row.id && row.position <= 10) pts += 1;
    points[row.id] = (points[row.id] ?? 0) + pts;
    if (row.isPlayer) {
      playerPts = pts;
      playerPos = row.position;
    }
  }
  const credits = Math.max(5_000, 60_000 - (playerPos - 1) * 5_000) + playerPts * 1_000;
  const nextRound = s.round + 1;
  const seasonComplete = nextRound >= CALENDAR.length;
  const history = [...s.history, { season: s.season, round: s.round, position: playerPos, points: playerPts }];
  let champion: string | null = null;
  if (seasonComplete) {
    const table = standings({ ...s, points });
    champion = table[0].name;
    careerStore.set({
      points: {},
      round: 0,
      season: s.season + 1,
      rivals: makeRivals(s.teamId, s.season + 1),
      history,
      titles: s.titles + (table[0].isPlayer ? 1 : 0),
      lastSeasonChampion: champion,
    });
  } else {
    careerStore.set({ points, round: nextRound, history });
  }
  const titleBonus = seasonComplete && champion === s.driverName ? 150_000 : 0;
  addCredits(credits + titleBonus);
  return { points: playerPts, credits: credits + titleBonus, position: playerPos, seasonComplete, champion };
}
