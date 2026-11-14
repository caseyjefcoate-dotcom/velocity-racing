import { BRANDS, getBrand } from './Brands';

export type LiveryPattern = 'arrow' | 'fade' | 'split' | 'stripes' | 'flash' | 'halftone' | 'shards' | 'band' | 'pinstripe';

export interface Livery {
  id: string;
  /** Display name (team name for team liveries). */
  team: string;
  kind: 'team' | 'sponsor';
  price: number;
  primary: string;
  secondary: string;
  accent: string;
  helmet: string;
  tyreBand: string;
  halo: string;
  pattern: LiveryPattern;
  /** Title sponsor (brand id): sidepods and nose. */
  title: string;
  /** Smaller sponsors: wings and engine cover. */
  sponsors: [string, string];
  number: number;
  /** Title sponsor display name (kept for UI text). */
  brand: string;
}

type Def = Omit<Livery, 'brand' | 'kind' | 'price'> & { price?: number };

/** Fictional teams (also raced by the AI). */
const TEAMS: Def[] = [
  { id: 'velocity', team: 'VELOCITY Works', primary: '#eceef1', secondary: '#111114', accent: '#e10600', helmet: '#e10600', tyreBand: '#e10600', halo: '#111114', pattern: 'arrow', title: 'velocity', sponsors: ['apexon', 'meridyn'], number: 1, price: 0 },
  { id: 'nightfall', team: 'Nightfall Racing', primary: '#141519', secondary: '#2c2e36', accent: '#ff2a3d', helmet: '#f2f2f2', tyreBand: '#ff2a3d', halo: '#ff2a3d', pattern: 'shards', title: 'ironvale', sponsors: ['orbytal', 'vertexa'], number: 7 },
  { id: 'aurora', team: 'Aurora GP', primary: '#0f4fbf', secondary: '#081633', accent: '#f6c445', helmet: '#f6c445', tyreBand: '#f2f2f2', halo: '#081633', pattern: 'fade', title: 'zephra', sponsors: ['kynetiq', 'apexon'], number: 4 },
  { id: 'verdant', team: 'Verdant Motorsport', primary: '#0b7a55', secondary: '#07201a', accent: '#b7f34a', helmet: '#b7f34a', tyreBand: '#f6c445', halo: '#07201a', pattern: 'stripes', title: 'solvane', sponsors: ['meridyn', 'novafuel'], number: 14 },
  { id: 'solaris', team: 'Solaris Racing', primary: '#ff7a1a', secondary: '#16161b', accent: '#2f8bff', helmet: '#2f8bff', tyreBand: '#ff2a3d', halo: '#16161b', pattern: 'split', title: 'novafuel', sponsors: ['cinderwave', 'zephra'], number: 22 },
  { id: 'helix', team: 'Helix Engineering', primary: '#b4b9c4', secondary: '#3f2a7a', accent: '#00d1c1', helmet: '#3f2a7a', tyreBand: '#f2f2f2', halo: '#3f2a7a', pattern: 'flash', title: 'meridyn', sponsors: ['halcyra', 'orbytal'], number: 9 },
  { id: 'crimson', team: 'Crimson Arrow', primary: '#a10f19', secondary: '#f4f4f4', accent: '#111111', helmet: '#141414', tyreBand: '#f6c445', halo: '#141414', pattern: 'band', title: 'halcyra', sponsors: ['ironvale', 'luxora'], number: 16 },
  { id: 'polar', team: 'Polar Dynamics', primary: '#f4f7fb', secondary: '#69c3f5', accent: '#0369a1', helmet: '#69c3f5', tyreBand: '#ff2a3d', halo: '#0369a1', pattern: 'halftone', title: 'orbytal', sponsors: ['zephra', 'kynetiq'], number: 31 },
  { id: 'sable', team: 'Sable Autosport', primary: '#2f2620', secondary: '#c9a24a', accent: '#e8d29b', helmet: '#c9a24a', tyreBand: '#f2f2f2', halo: '#1b1612', pattern: 'pinstripe', title: 'luxora', sponsors: ['halcyra', 'ironvale'], number: 27 },
  { id: 'magenta', team: 'Pulse Racing', primary: '#d6246e', secondary: '#24112b', accent: '#ffffff', helmet: '#ffffff', tyreBand: '#f6c445', halo: '#24112b', pattern: 'shards', title: 'fizztron', sponsors: ['cinderwave', 'voltrex'], number: 55 },
  { id: 'ion', team: 'Ion Racing', primary: '#e9f542', secondary: '#121212', accent: '#00b3ff', helmet: '#121212', tyreBand: '#ff2a3d', halo: '#121212', pattern: 'arrow', title: 'voltrex', sponsors: ['vertexa', 'solvane'], number: 77 },
  { id: 'tidal', team: 'Tidal Grand Prix', primary: '#0e7490', secondary: '#e2e8f0', accent: '#fb7185', helmet: '#e2e8f0', tyreBand: '#f2f2f2', halo: '#0b3b4a', pattern: 'fade', title: 'kynetiq', sponsors: ['luxora', 'meridyn'], number: 63 },
];

export const TEAM_LIVERIES: Livery[] = TEAMS.map((l, i) => ({
  ...l,
  kind: 'team',
  price: l.price ?? 8_000 + (i % 4) * 2_500,
  brand: getBrand(l.title).name,
}));

/** One title-sponsor edition per brand, styled from the brand's own colours. */
const SPONSOR_STYLE: Record<string, { pattern: LiveryPattern; price: number; number: number }> = {
  voltrex: { pattern: 'flash', price: 24_000, number: 8 },
  novafuel: { pattern: 'fade', price: 18_000, number: 12 },
  apexon: { pattern: 'arrow', price: 16_000, number: 21 },
  kynetiq: { pattern: 'halftone', price: 20_000, number: 33 },
  orbytal: { pattern: 'stripes', price: 18_000, number: 44 },
  halcyra: { pattern: 'pinstripe', price: 28_000, number: 18 },
  zephra: { pattern: 'split', price: 16_000, number: 3 },
  solvane: { pattern: 'shards', price: 20_000, number: 11 },
  ironvale: { pattern: 'band', price: 24_000, number: 2 },
  fizztron: { pattern: 'halftone', price: 14_000, number: 99 },
  meridyn: { pattern: 'split', price: 22_000, number: 10 },
  luxora: { pattern: 'pinstripe', price: 32_000, number: 88 },
  vertexa: { pattern: 'arrow', price: 18_000, number: 46 },
  cinderwave: { pattern: 'band', price: 20_000, number: 19 },
};

export const SPONSOR_LIVERIES: Livery[] = BRANDS.filter((b) => SPONSOR_STYLE[b.id]).map((b, i) => {
  const st = SPONSOR_STYLE[b.id];
  const [bg, fg, hi] = b.colors;
  const others = BRANDS.filter((o) => o.id !== b.id && o.id !== 'velocity');
  return {
    id: `sp-${b.id}`,
    team: `${b.name.toUpperCase()} Edition`,
    kind: 'sponsor' as const,
    price: st.price,
    primary: bg, // the body takes the brand's board colour
    secondary: fg,
    accent: hi,
    helmet: hi,
    tyreBand: hi,
    halo: fg,
    pattern: st.pattern,
    title: b.id,
    sponsors: [others[(i * 3) % others.length].id, others[(i * 5 + 2) % others.length].id] as [string, string],
    number: st.number,
    brand: b.name,
  };
});

export const LIVERIES: Livery[] = [...TEAM_LIVERIES, ...SPONSOR_LIVERIES];

/** Livery ids from before the redesign → their replacements (old saves). */
const RENAMED: Record<string, string> = Object.fromEntries(
  ['voltrex', 'novafuel', 'apexon', 'kynetiq', 'orbytal', 'halcyra', 'zephra', 'solvane', 'ironvale', 'fizztron', 'meridyn', 'luxora'].map((id) => [id, `sp-${id}`]),
);

export function migrateLiveryId(id: string) {
  return RENAMED[id] ?? id;
}

export function getLivery(id: string): Livery {
  const real = migrateLiveryId(id);
  return LIVERIES.find((l) => l.id === real) ?? LIVERIES[0];
}

const FIRST = ['Luca', 'Mika', 'Theo', 'Ravi', 'Jonas', 'Elio', 'Kai', 'Noah', 'Sami', 'Ade', 'Felix', 'Oscar', 'Rory', 'Hugo', 'Leon', 'Arlo'];
const LAST = ['Marchetti', 'Varga', 'Lindqvist', 'Okafor', 'Duarte', 'Brandt', 'Ishikawa', 'Moreau', 'Kowalski', 'Ferreira', 'Halloran', 'Petrov', 'Novak', 'Castell', 'Reyes', 'Aaltonen'];

export function aiDriverName(i: number) {
  return `${FIRST[(i * 5 + 3) % FIRST.length]} ${LAST[(i * 7 + 1) % LAST.length]}`;
}
