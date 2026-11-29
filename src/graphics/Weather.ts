import type { TimeOfDay } from '../track/TrackDefinition';

/** Visual weather. Purely cosmetic: grip and physics are identical in every condition. */
export type Weather = 'clear' | 'cloudy' | 'overcast' | 'rain';

export const WEATHER_OPTIONS: { value: Weather; label: string }[] = [
  { value: 'clear', label: 'Sunny' },
  { value: 'cloudy', label: 'Cloudy' },
  { value: 'overcast', label: 'Overcast' },
  { value: 'rain', label: 'Rain' },
];

export function isWeather(v: unknown): v is Weather {
  return v === 'clear' || v === 'cloudy' || v === 'overcast' || v === 'rain';
}

/** Everything the renderer needs to light a scene for a time of day + weather. */
export interface LightingProfile {
  sunElevation: number; // degrees
  sunAzimuth: number; // degrees
  sunColor: string;
  sunIntensity: number;
  /** 0..1, how strongly the sun casts shadows (soft overcast light = faint shadows). */
  shadowStrength: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  envIntensity: number;
  zenith: string;
  horizon: string;
  /** colour of the haze and of the sky at the horizon */
  fog: string;
  /** multiplier on the preset's fog density */
  fogDensity: number;
  cloudCover: number; // 0..1
  cloudBright: string;
  cloudDark: string;
  exposure: number;
  /** 0 dry .. 1 soaked */
  wetness: number;
  rain: number; // 0..1 rain particle intensity
  /** 0..1 circuit floodlights (evening): lamp glow plus an overhead fill light. */
  floodlights?: number;
}

const DAY: Record<Weather, LightingProfile> = {
  clear: {
    sunElevation: 42, sunAzimuth: 145, sunColor: '#fff1dc', sunIntensity: 3.4, shadowStrength: 1,
    hemiSky: '#bcd4f2', hemiGround: '#55574a', hemiIntensity: 0.55, envIntensity: 0.85,
    zenith: '#2f6fc4', horizon: '#b9d3ea', fog: '#b4cbe0', fogDensity: 1,
    cloudCover: 0.22, cloudBright: '#ffffff', cloudDark: '#b7c1cf', exposure: 0.78, wetness: 0, rain: 0,
  },
  cloudy: {
    sunElevation: 40, sunAzimuth: 150, sunColor: '#fff3e2', sunIntensity: 2.9, shadowStrength: 0.85,
    hemiSky: '#c3d2e4', hemiGround: '#535548', hemiIntensity: 0.7, envIntensity: 0.9,
    zenith: '#4a7cbd', horizon: '#c4d4e3', fog: '#bccbd9', fogDensity: 1.15,
    cloudCover: 0.55, cloudBright: '#f7f8fa', cloudDark: '#8c98a8', exposure: 0.82, wetness: 0, rain: 0,
  },
  overcast: {
    sunElevation: 45, sunAzimuth: 150, sunColor: '#e6ebf0', sunIntensity: 1.2, shadowStrength: 0.3,
    hemiSky: '#c8cfd8', hemiGround: '#4a4f45', hemiIntensity: 1.25, envIntensity: 1.05,
    zenith: '#8a94a1', horizon: '#b8c0c9', fog: '#aeb6bf', fogDensity: 1.6,
    cloudCover: 0.97, cloudBright: '#c9ced5', cloudDark: '#7d8590', exposure: 0.95, wetness: 0.12, rain: 0,
  },
  rain: {
    sunElevation: 45, sunAzimuth: 150, sunColor: '#d6dde6', sunIntensity: 0.8, shadowStrength: 0.15,
    hemiSky: '#a9b3bf', hemiGround: '#3a3f38', hemiIntensity: 1.2, envIntensity: 1.1,
    zenith: '#5d6672', horizon: '#8f99a4', fog: '#8a939d', fogDensity: 2.6,
    cloudCover: 1, cloudBright: '#9aa2ad', cloudDark: '#525a66', exposure: 1.05, wetness: 1, rain: 1,
  },
};

const SUNSET: Record<Weather, Partial<LightingProfile>> = {
  clear: {
    sunElevation: 7, sunAzimuth: 250, sunColor: '#ffad66', sunIntensity: 2.6, hemiSky: '#ffc9a0', hemiGround: '#3a3020', hemiIntensity: 0.5,
    envIntensity: 0.7, zenith: '#3d4f86', horizon: '#f1a676', fog: '#d9a27c', cloudBright: '#ffd2a8', cloudDark: '#7a5a6a', exposure: 0.85,
  },
  cloudy: {
    sunElevation: 8, sunAzimuth: 250, sunColor: '#ffae70', sunIntensity: 2.2, hemiSky: '#e9b99a', hemiGround: '#3a3020', hemiIntensity: 0.65,
    envIntensity: 0.75, zenith: '#4b5684', horizon: '#e6a07c', fog: '#c99a80', cloudBright: '#ffc49a', cloudDark: '#6c5466', exposure: 0.9,
  },
  overcast: {
    sunElevation: 9, sunAzimuth: 250, sunColor: '#d9b49a', sunIntensity: 0.9, hemiSky: '#b7a9a6', hemiGround: '#3a3530', hemiIntensity: 1.05,
    zenith: '#6d6c78', horizon: '#ad9a92', fog: '#9e918c', cloudBright: '#b5a6a2', cloudDark: '#6a6068', exposure: 1.05,
  },
  rain: {
    sunElevation: 9, sunAzimuth: 250, sunColor: '#b9a9a0', sunIntensity: 0.6, hemiSky: '#8f8b90', hemiGround: '#2f2d2c', hemiIntensity: 1.0,
    zenith: '#4c4d57', horizon: '#857c7d', fog: '#78716f', cloudBright: '#8d8689', cloudDark: '#4a4550', exposure: 1.15,
  },
};

/** Golden hour: low, warm sun well above the horizon; long shadows, soft gold haze. */
const GOLDEN: Record<Weather, Partial<LightingProfile>> = {
  clear: {
    sunElevation: 16, sunAzimuth: 238, sunColor: '#ffd29a', sunIntensity: 3.0, hemiSky: '#d6d9e8', hemiGround: '#4a4234', hemiIntensity: 0.55,
    envIntensity: 0.85, zenith: '#3f68a8', horizon: '#f0c79a', fog: '#d8c2a2', cloudBright: '#fff0d8', cloudDark: '#8f8a98', exposure: 0.82, cloudCover: 0.3,
  },
  cloudy: {
    sunElevation: 16, sunAzimuth: 238, sunColor: '#ffd09a', sunIntensity: 2.5, hemiSky: '#d2d3de', hemiGround: '#4a4234', hemiIntensity: 0.68,
    envIntensity: 0.9, zenith: '#4d6ba0', horizon: '#e8c49e', fog: '#cdb9a0', cloudBright: '#ffe6c6', cloudDark: '#7c7787', exposure: 0.86,
  },
  overcast: {
    sunElevation: 16, sunAzimuth: 238, sunColor: '#e9d6bd', sunIntensity: 1.0, hemiSky: '#c9c6c4', hemiGround: '#46433c', hemiIntensity: 1.2,
    zenith: '#7d8089', horizon: '#c2b6a8', fog: '#ada499', cloudBright: '#cfc6bb', cloudDark: '#77737a', exposure: 1.0,
  },
  rain: {
    sunElevation: 16, sunAzimuth: 238, sunColor: '#cfc3b4', sunIntensity: 0.7, hemiSky: '#a3a2a6', hemiGround: '#35332f', hemiIntensity: 1.15,
    zenith: '#565862', horizon: '#8f8984', fog: '#827b76', cloudBright: '#9a958f', cloudDark: '#4e4b52', exposure: 1.1,
  },
};

/**
 * Evening: the sun has just set. Deep blue sky with a glowing afterglow on the
 * horizon, very soft light, and the circuit floodlights on.
 */
const EVENING: Record<Weather, Partial<LightingProfile>> = {
  clear: {
    sunElevation: 1.5, sunAzimuth: 255, sunColor: '#ff9a62', sunIntensity: 0.55, shadowStrength: 0.5, hemiSky: '#6f7fb0', hemiGround: '#24222a', hemiIntensity: 0.75,
    envIntensity: 0.55, zenith: '#1b3274', horizon: '#c08070', fog: '#4c4a62', fogDensity: 0.9, cloudBright: '#e39a7a', cloudDark: '#2c2d45', cloudCover: 0.25, exposure: 1.25, floodlights: 1,
  },
  cloudy: {
    sunElevation: 1.5, sunAzimuth: 255, sunColor: '#ff9a62', sunIntensity: 0.45, shadowStrength: 0.45, hemiSky: '#6c7699', hemiGround: '#24222a', hemiIntensity: 0.8,
    envIntensity: 0.55, zenith: '#1f3068', horizon: '#ad7a6e', fog: '#4a4860', cloudBright: '#c98b76', cloudDark: '#2a2b40', exposure: 1.3, floodlights: 1,
  },
  overcast: {
    sunElevation: 3, sunAzimuth: 255, sunColor: '#9b8f9a', sunIntensity: 0.3, shadowStrength: 0.2, hemiSky: '#5d6276', hemiGround: '#222126', hemiIntensity: 0.9,
    envIntensity: 0.6, zenith: '#2a2e40', horizon: '#5d5b68', fog: '#45455a', cloudBright: '#5f5f70', cloudDark: '#2a2a36', exposure: 1.4, floodlights: 1,
  },
  rain: {
    sunElevation: 3, sunAzimuth: 255, sunColor: '#8a8290', sunIntensity: 0.25, shadowStrength: 0.15, hemiSky: '#53586c', hemiGround: '#1e1d22', hemiIntensity: 0.9,
    envIntensity: 0.65, zenith: '#24283a', horizon: '#4f4e5c', fog: '#3e3f52', cloudBright: '#55566a', cloudDark: '#262734', exposure: 1.45, floodlights: 1,
  },
};

export function lightingProfile(tod: TimeOfDay, weather: Weather): LightingProfile {
  const base = DAY[weather];
  if (tod === 'sunset') return { ...base, ...SUNSET[weather] };
  if (tod === 'golden') return { ...base, ...GOLDEN[weather] };
  if (tod === 'evening') return { ...base, ...EVENING[weather] };
  return base;
}
