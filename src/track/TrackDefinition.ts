export type ThemeId = 'parkland' | 'desert' | 'alpine' | 'coastal';

export interface TrackLayout {
  id: string;
  name: string;
  short: string;
  /** One line about the circuit for the track picker. */
  blurb: string;
  /** Closed centreline control points [x, z] in metres, in driving order. Point 0 is the start/finish line. */
  points: [number, number][];
  halfWidth: number;
  /** Side of the main straight that holds the pit building: +1 = left of travel, -1 = right. */
  pitSide: 1 | -1;
  /** Scenery / landscape style. */
  theme: ThemeId;
  /** Coastal circuits: world z beyond which (toward -z) there is open sea. */
  seaZ?: number;
}

// Every circuit is original. Each starts with point 0 on the start/finish line
// in the middle of a long main straight (the pit lane needs ~500 m of straight
// before the line and ~250 m after it).

// Kestrel Valley (~4.8 km, parkland): long main straight, T1 hairpin,
// chicane, fast sweepers, back straight, second hairpin, esses, a long top
// straight, fast left-hander and a two-part final corner complex.
const KESTREL_POINTS: [number, number][] = [
  [0, 0], [240, 0], [480, 0],
  [570, 15], [605, 70], [580, 125], [520, 142],
  [420, 148],
  [360, 148], [330, 161], [300, 147], [270, 146],
  [200, 160], [120, 200], [62, 280], [60, 380],
  [110, 470], [200, 530], [320, 555],
  [500, 560], [700, 562],
  [770, 585], [792, 640], [757, 688], [690, 696],
  [560, 690],
  [470, 708], [390, 690], [310, 718], [230, 692], [150, 710],
  [0, 700], [-200, 698], [-350, 690],
  [-450, 660], [-530, 592], [-575, 500],
  [-600, 380], [-600, 262],
  [-576, 190],
  [-610, 122], [-602, 52], [-560, 12],
  [-500, 0], [-250, 0],
];

// Sandhaven International (desert): technical. Heavy-braking T1 hairpin,
// a chicane, a back straight, a long loop, esses and a twisty infield section
// before the final corner onto the main straight.
const SANDHAVEN_POINTS: [number, number][] = [
  [0, 0], [260, 0], [500, 0],
  [600, 14], [640, 80], [600, 145], [520, 158],
  [430, 156],
  [380, 156], [352, 172], [322, 158], [290, 158],
  [220, 178], [190, 240], [222, 305],
  [320, 335], [520, 342], [700, 345],
  [790, 380], [812, 455], [770, 518],
  [660, 540], [540, 524],
  [450, 556], [360, 528], [270, 566], [180, 540],
  [40, 568], [-150, 568], [-330, 556],
  [-440, 520], [-484, 448], [-452, 378], [-370, 356],
  [-262, 384], [-196, 332], [-214, 258], [-300, 226],
  [-430, 236], [-540, 196],
  [-616, 128], [-640, 60], [-604, 14],
  [-520, 0], [-260, 0],
];

// Alpenring (alpine): fast and flowing. Long sweepers, a high-speed top
// section through the pines and a sequence of quick direction changes.
const ALPENRING_POINTS: [number, number][] = [
  [0, 0], [300, 0], [600, 0],
  [760, 24], [860, 110], [890, 240],
  [870, 390], [804, 520],
  [700, 616], [560, 652],
  [420, 628], [320, 574],
  [216, 600], [120, 680], [36, 784],
  [-84, 866], [-244, 886], [-388, 842],
  [-484, 760], [-520, 640],
  [-500, 524], [-424, 446], [-380, 362],
  [-422, 282], [-522, 226], [-620, 176],
  [-702, 104], [-694, 32], [-620, 4],
  [-450, 0], [-220, 0],
];

// Port Marena (coastal): the pit straight runs along the marina with open
// sea beyond the garages. A tight T1, an uphill-style switchback hairpin,
// a fast seafront run and a technical final sector.
const MARENA_POINTS: [number, number][] = [
  [0, 0], [260, 0], [500, 0],
  [598, 20], [650, 92], [630, 172],
  [560, 232], [472, 252],
  [402, 302], [384, 384],
  [432, 472], [540, 522], [640, 562],
  [684, 640], [634, 712], [520, 722],
  [402, 690], [300, 640],
  [196, 662], [96, 722], [-24, 722],
  [-144, 682], [-222, 602], [-240, 502],
  [-200, 402], [-122, 342],
  [-162, 262], [-262, 222], [-382, 232],
  [-482, 202], [-562, 142], [-600, 72], [-578, 16],
  [-516, 0], [-280, 0],
];

const reversed = (pts: [number, number][]): [number, number][] => [pts[0], ...pts.slice(1).reverse()];

export const LAYOUTS: TrackLayout[] = [
  {
    id: 'kestrel-gp',
    name: 'Kestrel Valley Grand Prix Circuit',
    short: 'Kestrel Valley GP',
    blurb: 'Rolling parkland classic: two hairpins, a chicane and flowing esses.',
    points: KESTREL_POINTS,
    halfWidth: 7.5,
    pitSide: 1,
    theme: 'parkland',
  },
  {
    id: 'kestrel-rev',
    name: 'Kestrel Valley Reverse',
    short: 'Kestrel Valley Reverse',
    blurb: 'The same valley run backwards. Every corner feels new.',
    points: reversed(KESTREL_POINTS),
    halfWidth: 7.5,
    pitSide: -1,
    theme: 'parkland',
  },
  {
    id: 'sandhaven',
    name: 'Sandhaven International Raceway',
    short: 'Sandhaven',
    blurb: 'Desert stop-and-go: big braking zones and a twisty infield.',
    points: SANDHAVEN_POINTS,
    halfWidth: 7.5,
    pitSide: 1,
    theme: 'desert',
  },
  {
    id: 'alpenring',
    name: 'Alpenring',
    short: 'Alpenring',
    blurb: 'Mountain speed bowl: long sweepers taken flat out through the pines.',
    points: ALPENRING_POINTS,
    halfWidth: 8,
    pitSide: 1,
    theme: 'alpine',
  },
  {
    id: 'port-marena',
    name: 'Port Marena Circuit',
    short: 'Port Marena',
    blurb: 'Seaside circuit: marina pit straight, a switchback hairpin and a fast seafront.',
    points: MARENA_POINTS,
    halfWidth: 7.5,
    pitSide: 1,
    theme: 'coastal',
    seaZ: -95,
  },
  {
    id: 'sandhaven-rev',
    name: 'Sandhaven International Reverse',
    short: 'Sandhaven Reverse',
    blurb: 'Sandhaven backwards: the infield now opens the lap.',
    points: reversed(SANDHAVEN_POINTS),
    halfWidth: 7.5,
    pitSide: -1,
    theme: 'desert',
  },
];

export type TimeOfDay = 'day' | 'golden' | 'sunset' | 'evening';

export const TIME_OPTIONS: { value: TimeOfDay; label: string }[] = [
  { value: 'day', label: 'Day' },
  { value: 'golden', label: 'Golden hour' },
  { value: 'sunset', label: 'Sunset' },
  { value: 'evening', label: 'Evening' },
];

export function timeLabel(t: TimeOfDay) {
  return TIME_OPTIONS.find((o) => o.value === t)?.label ?? 'Day';
}

export function getLayout(id: string): TrackLayout {
  return LAYOUTS.find((l) => l.id === id) ?? LAYOUTS[0];
}
