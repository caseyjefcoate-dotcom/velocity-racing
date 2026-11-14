import type { ThemeId } from './TrackDefinition';

export type FloraKind = 'broadleaf' | 'conifer' | 'palm' | 'cactus' | 'rock' | 'shrub';

/** Landscape styling for a circuit. Drives ground, trees, hills, fog and water. */
export interface Theme {
  id: ThemeId;
  label: string;
  /** ground texture and tint */
  ground: 'grass' | 'sand';
  groundColor: string;
  /** relative mix of scenery objects */
  flora: Partial<Record<FloraKind, number>>;
  /** multiplier on how many objects are scattered */
  floraDensity: number;
  /** HSL ranges for foliage */
  leafHue: [number, number];
  leafLight: [number, number];
  hillLow: string;
  hillHigh: string;
  /** hill height multiplier */
  hillHeight: number;
  /** colour of peaks above ~70% height (snow), if any */
  snow?: string;
  fogDay: string;
  fogSunset: string;
}

export const THEMES: Record<ThemeId, Theme> = {
  parkland: {
    id: 'parkland',
    label: 'Parkland',
    ground: 'grass',
    groundColor: '#9bc07a',
    flora: { broadleaf: 0.55, conifer: 0.45 },
    floraDensity: 1,
    leafHue: [0.22, 0.32],
    leafLight: [0.18, 0.34],
    hillLow: '#4d6b3a',
    hillHigh: '#6f7466',
    hillHeight: 1,
    fogDay: '#bcd2e6',
    fogSunset: '#d9a27c',
  },
  desert: {
    id: 'desert',
    label: 'Desert',
    ground: 'sand',
    groundColor: '#e2c79a',
    flora: { cactus: 0.35, rock: 0.4, shrub: 0.25, palm: 0.05 },
    floraDensity: 0.45,
    leafHue: [0.2, 0.28],
    leafLight: [0.24, 0.34],
    hillLow: '#c48a55',
    hillHigh: '#9a5a36',
    hillHeight: 1.25,
    fogDay: '#e8d6b4',
    fogSunset: '#e3a476',
  },
  alpine: {
    id: 'alpine',
    label: 'Alpine',
    ground: 'grass',
    groundColor: '#86b06c',
    flora: { conifer: 0.82, broadleaf: 0.08, rock: 0.1 },
    floraDensity: 1.3,
    leafHue: [0.3, 0.38],
    leafLight: [0.13, 0.22],
    hillLow: '#3f5a34',
    hillHigh: '#7b7f86',
    hillHeight: 2.6,
    snow: '#f4f7fb',
    fogDay: '#c9d8e8',
    fogSunset: '#d7a99a',
  },
  coastal: {
    id: 'coastal',
    label: 'Coastal',
    ground: 'grass',
    groundColor: '#a9c784',
    flora: { palm: 0.5, broadleaf: 0.3, shrub: 0.2 },
    floraDensity: 0.75,
    leafHue: [0.22, 0.3],
    leafLight: [0.2, 0.32],
    hillLow: '#6d8a4c',
    hillHigh: '#9a9783',
    hillHeight: 0.9,
    fogDay: '#c2dbee',
    fogSunset: '#e2ab86',
  },
};
