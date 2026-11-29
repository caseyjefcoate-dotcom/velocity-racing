export type PresetName = 'AUTO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA';
export type ConcretePreset = Exclude<PresetName, 'AUTO'>;

/** Every field here is consumed by the engine; nothing is decorative. */
export interface GraphicsConfig {
  name: ConcretePreset;
  /** Multiplier on devicePixelRatio (before dynamic resolution). */
  renderScale: number;
  /** Lower bound dynamic resolution may drop to. */
  minRenderScale: number;
  maxPixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  shadowSoft: boolean;
  /** Half-size (metres) of the shadow camera frustum that follows the player. */
  shadowArea: number;
  /** Texture resolution for procedurally generated surfaces. */
  textureSize: number;
  anisotropy: number;
  /** Image based lighting / reflections on cars. */
  envReflections: boolean;
  physicalCarPaint: boolean;
  sky: 'gradient' | 'atmospheric';
  postProcessing: boolean;
  bloom: boolean;
  smaa: boolean;
  /** 0..1 scales trees, crowd, tyre walls and other props. */
  sceneryDensity: number;
  catchFences: boolean;
  /** Camera far plane / fog distance. */
  drawDistance: number;
  /** Distance where cars switch to the low-poly LOD. */
  carLodDistance: number;
  distantHills: boolean;
  blobShadows: boolean;
  /** Screen-space ambient occlusion (GTAO). */
  ambientOcclusion: boolean;
  /** Planar reflections on a wet track, as a fraction of render resolution (0 = off). */
  wetReflectionScale: number;
  /** Subtle lens vignette + contrast grade. */
  grade: boolean;
  /** Rolling terrain mesh around the circuit (vertex resolution in metres, 0 = flat ground). */
  terrainCell: number;
  /** 3D spectators in grandstands (instanced); otherwise a painted crowd. */
  crowd3d: boolean;
  /** Track furniture, buildings and trees cast shadows (false = only cars do). */
  sceneryShadows: boolean;
  /** Cinematic post effects: speed blur, sun shafts, lens flare, grain. */
  cinematic: boolean;
  /** Procedural normal maps on asphalt, kerbs and grass. */
  surfaceDetail: boolean;
  /** Tyre skid marks laid down under braking and sliding. */
  skidMarks: boolean;
  /** Trees and grass sway in the wind. */
  windSway: boolean;
  /** Live car reflections: cube size of the reflection probe around your car (0 = sky-only IBL). */
  reflectionProbe: number;
  /** Probe faces refreshed per frame (6 = whole cube every frame). */
  probeFacesPerFrame: number;
  /** Optional effects the player can switch off (defaults per preset). */
  motionBlur: boolean;
  depthOfField: boolean;
  /** Set when the preset was re-tuned for a Chromebook (shown in Settings). */
  chromebookTuned?: boolean;
  /** Set when the preset was re-tuned for a phone / tablet. */
  mobileTuned?: boolean;
}

export const PRESETS: Record<ConcretePreset, GraphicsConfig> = {
  LOW: {
    name: 'LOW',
    renderScale: 0.6,
    minRenderScale: 0.45,
    maxPixelRatio: 1,
    shadows: false,
    shadowMapSize: 512,
    shadowSoft: false,
    shadowArea: 40,
    textureSize: 256,
    anisotropy: 1,
    envReflections: false,
    physicalCarPaint: false,
    sky: 'gradient',
    postProcessing: false,
    bloom: false,
    smaa: false,
    sceneryDensity: 0.2,
    catchFences: false,
    drawDistance: 900,
    carLodDistance: 25,
    distantHills: false,
    ambientOcclusion: false,
    wetReflectionScale: 0,
    grade: false,
    terrainCell: 0,
    crowd3d: false,
    sceneryShadows: true,
    cinematic: false,
    surfaceDetail: false,
    skidMarks: false,
    windSway: false,
    reflectionProbe: 0,
    probeFacesPerFrame: 0,
    motionBlur: false,
    depthOfField: false,
    blobShadows: true,
  },
  MEDIUM: {
    name: 'MEDIUM',
    renderScale: 0.8,
    minRenderScale: 0.55,
    maxPixelRatio: 1.25,
    shadows: true,
    shadowMapSize: 1024,
    shadowSoft: false,
    shadowArea: 50,
    textureSize: 512,
    anisotropy: 4,
    envReflections: true,
    physicalCarPaint: false,
    sky: 'atmospheric',
    postProcessing: false,
    bloom: false,
    smaa: false,
    sceneryDensity: 0.5,
    catchFences: true,
    drawDistance: 1600,
    carLodDistance: 45,
    distantHills: true,
    ambientOcclusion: false,
    wetReflectionScale: 0,
    grade: false,
    terrainCell: 40,
    crowd3d: false,
    sceneryShadows: true,
    cinematic: false,
    surfaceDetail: false,
    skidMarks: true,
    windSway: true,
    reflectionProbe: 0,
    probeFacesPerFrame: 0,
    motionBlur: false,
    depthOfField: false,
    blobShadows: false,
  },
  HIGH: {
    name: 'HIGH',
    renderScale: 1.0,
    minRenderScale: 0.7,
    maxPixelRatio: 1.5,
    shadows: true,
    shadowMapSize: 2048,
    shadowSoft: true,
    shadowArea: 70,
    textureSize: 1024,
    anisotropy: 8,
    envReflections: true,
    physicalCarPaint: true,
    sky: 'atmospheric',
    postProcessing: true,
    bloom: true,
    smaa: true,
    sceneryDensity: 0.8,
    catchFences: true,
    drawDistance: 2500,
    carLodDistance: 80,
    distantHills: true,
    ambientOcclusion: false,
    wetReflectionScale: 0.35,
    grade: true,
    terrainCell: 24,
    crowd3d: true,
    sceneryShadows: true,
    cinematic: true,
    surfaceDetail: true,
    skidMarks: true,
    windSway: true,
    reflectionProbe: 128,
    probeFacesPerFrame: 0.5,
    motionBlur: true,
    depthOfField: true,
    blobShadows: false,
  },
  ULTRA: {
    name: 'ULTRA',
    renderScale: 1.0,
    minRenderScale: 0.85,
    maxPixelRatio: 2,
    shadows: true,
    shadowMapSize: 4096,
    shadowSoft: true,
    shadowArea: 90,
    textureSize: 2048,
    anisotropy: 16,
    envReflections: true,
    physicalCarPaint: true,
    sky: 'atmospheric',
    postProcessing: true,
    bloom: true,
    smaa: true,
    sceneryDensity: 1.0,
    catchFences: true,
    drawDistance: 3500,
    carLodDistance: 140,
    distantHills: true,
    ambientOcclusion: true,
    wetReflectionScale: 0.6,
    grade: true,
    terrainCell: 14,
    crowd3d: true,
    sceneryShadows: true,
    cinematic: true,
    surfaceDetail: true,
    skidMarks: true,
    windSway: true,
    reflectionProbe: 192,
    probeFacesPerFrame: 1,
    motionBlur: true,
    depthOfField: true,
    blobShadows: false,
  },
};

/**
 * Chromebook-only re-tune of the two presets a Chromebook normally runs.
 * Integrated ChromeOS GPUs are fill-rate bound, so hardware MSAA is turned off
 * (see RenderPipeline) and that budget is spent where it shows most: a little
 * more resolution, sharper textures, and real shadows under the cars from a
 * small, cars-only shadow map (cheap: a handful of casters, no scenery).
 * High / Ultra are left exactly as chosen.
 */
export function tuneForDevice(c: GraphicsConfig, device: { isChromeOS: boolean; isMobile?: boolean }): GraphicsConfig {
  if (device.isMobile) return tuneForMobile(c);
  if (!device.isChromeOS) return c;
  if (c.name === 'LOW') {
    return {
      ...c,
      chromebookTuned: true,
      renderScale: 0.7,
      minRenderScale: 0.5,
      shadows: true,
      sceneryShadows: false,
      shadowMapSize: 1024,
      shadowSoft: false,
      shadowArea: 16,
      textureSize: 512,
      anisotropy: 4,
    };
  }
  if (c.name === 'MEDIUM') {
    return {
      ...c,
      chromebookTuned: true,
      renderScale: 0.85,
      minRenderScale: 0.55,
      sceneryShadows: false,
      shadowArea: 22,
      sceneryDensity: 0.45,
      terrainCell: 48,
      skidMarks: true,
      windSway: false,
    };
  }
  return c;
}

/**
 * Phones and tablets: same idea as the Chromebook tune (no MSAA, car-only
 * shadows) but capped at 1x pixel ratio, because phone screens are 2-3x dense
 * and their GPUs throttle when hot. Lighter scenery keeps frame times steady.
 */
function tuneForMobile(c: GraphicsConfig): GraphicsConfig {
  if (c.name === 'LOW') {
    return { ...c, mobileTuned: true, renderScale: 0.75, minRenderScale: 0.5, maxPixelRatio: 1, shadows: true, sceneryShadows: false, shadowMapSize: 1024, shadowSoft: false, shadowArea: 16, textureSize: 512, anisotropy: 2, drawDistance: 800 };
  }
  if (c.name === 'MEDIUM') {
    return { ...c, mobileTuned: true, renderScale: 0.85, minRenderScale: 0.5, maxPixelRatio: 1.25, sceneryShadows: false, shadowArea: 22, sceneryDensity: 0.4, terrainCell: 48, windSway: false };
  }
  // High / Ultra stay as chosen, just capped so a 3x screen isn't rendered at full density
  return { ...c, mobileTuned: true, maxPixelRatio: Math.min(c.maxPixelRatio, 1.5) };
}

export function describePreset(c: GraphicsConfig): [string, string][] {
  return [
    ...(c.chromebookTuned ? ([['Chromebook tuning', 'On: no MSAA, sharper textures, car-only shadows']] as [string, string][]) : []),
    ...(c.mobileTuned ? ([['Mobile tuning', 'On: no MSAA, pixel ratio capped, car-only shadows']] as [string, string][]) : []),
    ['Render scale', `${Math.round(c.renderScale * 100)}% (max DPR ${c.maxPixelRatio})`],
    ['Shadows', c.shadows ? `${c.shadowMapSize}px ${c.shadowSoft ? 'soft' : 'hard'}${c.sceneryShadows ? '' : ', cars only'}` : 'Blob shadows only'],
    ['Textures', `${c.textureSize}px, ${c.anisotropy}x anisotropic`],
    ['Reflections', c.envReflections ? (c.physicalCarPaint ? 'IBL + clearcoat paint' : 'IBL') : 'Off'],
    ['Sky', c.sky === 'atmospheric' ? 'Atmospheric scattering' : 'Gradient'],
    ['Post-processing', c.postProcessing ? [c.bloom && 'Bloom', c.ambientOcclusion && 'GTAO', c.grade && 'Grade', c.smaa && 'SMAA'].filter(Boolean).join(' + ') : 'Off'],
    ['Car reflections', c.reflectionProbe > 0 ? `Live probe ${c.reflectionProbe}px` : 'Sky light (IBL)'],
    ['Wet reflections', c.wetReflectionScale > 0 ? `Planar ${Math.round(c.wetReflectionScale * 100)}%` : 'Sky only'],
    ['Terrain', c.terrainCell > 0 ? `Rolling, ${c.terrainCell} m mesh` : 'Flat'],
    ['Crowd', c.crowd3d ? '3D spectators' : 'Painted'],
    ['Extras', [c.cinematic && 'Cinematic FX', c.surfaceDetail && 'Surface normals', c.skidMarks && 'Skid marks', c.windSway && 'Wind'].filter(Boolean).join(' · ') || 'None'],
    ['Scenery density', `${Math.round(c.sceneryDensity * 100)}%`],
    ['Draw distance', `${c.drawDistance} m`],
  ];
}
