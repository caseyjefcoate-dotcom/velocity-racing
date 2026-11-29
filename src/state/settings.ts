import { Store } from './store';
import type { PresetName } from '../graphics/GraphicsSettings';
import type { Handling } from '../vehicle/CarSpec';

export type CameraMode = 'chase' | 'chase-far' | 'tcam' | 'cockpit';
export const CAMERA_MODES: CameraMode[] = ['chase', 'chase-far', 'tcam', 'cockpit'];
export const CAMERA_LABELS: Record<CameraMode, string> = {
  chase: 'Chase',
  'chase-far': 'Chase Far',
  tcam: 'T-Cam',
  cockpit: 'Cockpit',
};

export interface Settings {
  preset: PresetName;
  dynamicResolution: boolean;
  showFps: boolean;
  cameraMode: CameraMode;
  /** 0.7 .. 1.5 multiplier on chase distance */
  cameraDistance: number;
  masterVolume: number;
  engineVolume: number;
  musicVolume: number;
  uiVolume: number;
  /** play music during races (menus always have music) */
  raceMusic: boolean;
  stabilityAssist: boolean;
  tractionControl: boolean;
  steeringAssist: boolean;
  /** Lifts and brakes automatically before slow corners: hold throttle, just steer. */
  brakeAssist: boolean;
  handling: Handling;
  /** Multiplayer server base URL (http/https). Empty = use the build default. */
  serverUrl: string;
  units: 'kmh' | 'mph';
  /** 0.2 (gentle) .. 1 (twitchy). Scales steering speed and lock. */
  steeringSensitivity: number;
  /** Saved-settings schema version, used for one-off migrations. */
  version: number;
  showMinimap: boolean;
  /** Livery used outside career mode (chosen in the Garage). */
  garageLivery: string;
  driverName: string;
  /** On-screen touch controls: auto = phones / tablets / touchscreens without a keyboard. */
  touchControls: 'auto' | 'on' | 'off';
  /** Touch steering: left/right buttons or tilting the device. */
  touchSteering: 'buttons' | 'tilt';
  /** Touch: accelerate automatically unless braking. */
  autoThrottle: boolean;
  /** Speed blur at high speed (High / Ultra). */
  motionBlur: boolean;
  /** Depth of field on the menu and garage camera (High / Ultra). */
  depthOfField: boolean;
}

/** Personal best lap times per layout (time trial + races). */
export const recordsStore = new Store<{ bestLaps: Record<string, number> }>({ bestLaps: {} }, 'velocity.records.v1');

export function submitLap(layoutId: string, time: number): boolean {
  const cur = recordsStore.get().bestLaps[layoutId];
  if (cur !== undefined && cur <= time) return false;
  recordsStore.set((s) => ({ bestLaps: { ...s.bestLaps, [layoutId]: time } }));
  return true;
}

export const settingsStore = new Store<Settings>(
  {
    preset: 'AUTO',
    dynamicResolution: true,
    showFps: false,
    cameraMode: 'chase',
    cameraDistance: 1,
    masterVolume: 0.7,
    engineVolume: 0.8,
    musicVolume: 0.5,
    uiVolume: 0.6,
    raceMusic: true,
    stabilityAssist: true,
    tractionControl: true,
    steeringAssist: true,
    brakeAssist: true,
    handling: 'arcade',
    serverUrl: '',
    units: 'mph',
    steeringSensitivity: 0.5,
    // 0 so saves written before versioning (which lack the field) still get migrated
    version: 0,
    showMinimap: true,
    garageLivery: 'velocity',
    driverName: 'Player',
    touchControls: 'auto',
    touchSteering: 'buttons',
    autoThrottle: false,
    motionBlur: true,
    depthOfField: true,
  },
  'velocity.settings.v1',
);

// v2: default units became mph and steering got gentler; apply once to older saves.
if (settingsStore.get().version !== 2) {
  settingsStore.set({ version: 2, units: 'mph', steeringSensitivity: 0.5 });
}
