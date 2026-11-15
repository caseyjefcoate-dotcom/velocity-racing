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

export function lightingProfile(tod: TimeOfDay, weather: Weather): LightingProfile {
  const base = DAY[weather];
  return tod === 'sunset' ? { ...base, ...SUNSET[weather] } : base;
}
