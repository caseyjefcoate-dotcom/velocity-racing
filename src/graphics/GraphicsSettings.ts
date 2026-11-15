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
    blobShadows: false,
  },
};

export function describePreset(c: GraphicsConfig): [string, string][] {
  return [
    ['Render scale', `${Math.round(c.renderScale * 100)}% (max DPR ${c.maxPixelRatio})`],
    ['Shadows', c.shadows ? `${c.shadowMapSize}px ${c.shadowSoft ? 'soft' : 'hard'}` : 'Blob shadows only'],
    ['Textures', `${c.textureSize}px, ${c.anisotropy}x anisotropic`],
    ['Reflections', c.envReflections ? (c.physicalCarPaint ? 'IBL + clearcoat paint' : 'IBL') : 'Off'],
    ['Sky', c.sky === 'atmospheric' ? 'Atmospheric scattering' : 'Gradient'],
    ['Post-processing', c.postProcessing ? [c.bloom && 'Bloom', c.ambientOcclusion && 'GTAO', c.grade && 'Grade', c.smaa && 'SMAA'].filter(Boolean).join(' + ') : 'Off'],
    ['Wet reflections', c.wetReflectionScale > 0 ? `Planar ${Math.round(c.wetReflectionScale * 100)}%` : 'Sky only'],
    ['Terrain', c.terrainCell > 0 ? `Rolling, ${c.terrainCell} m mesh` : 'Flat'],
    ['Crowd', c.crowd3d ? '3D spectators' : 'Painted'],
    ['Scenery density', `${Math.round(c.sceneryDensity * 100)}%`],
    ['Draw distance', `${c.drawDistance} m`],
  ];
}
