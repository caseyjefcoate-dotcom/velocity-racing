import * as THREE from 'three';
import type { GraphicsConfig } from './GraphicsSettings';
import type { ThemeId, TimeOfDay } from '../track/TrackDefinition';
import { THEMES } from '../track/Themes';
import { lightingProfile, type LightingProfile, type Weather } from './Weather';
import { SkyDome } from './SkyDome';
import { Rain } from './Rain';

/**
 * Sky, sun, ambient light, atmospheric fog, image-based lighting and rain,
 * driven by time of day + weather and scaled by the graphics preset.
 */
export class Environment {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly sunDir = new THREE.Vector3();
  readonly profile: LightingProfile;
  private sky: SkyDome;
  /** The sky mesh (added to the reflection layer by the game). */
  get skyMesh() {
    return this.sky.mesh;
  }
  private rain: Rain | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private tmp = new THREE.Vector3();
  private flood: THREE.DirectionalLight | null = null;

  constructor(
    private scene: THREE.Scene,
    renderer: THREE.WebGLRenderer,
    private cfg: GraphicsConfig,
    tod: TimeOfDay,
    theme: ThemeId = 'parkland',
    readonly weather: Weather = 'clear',
  ) {
    const th = THEMES[theme];
    const base = lightingProfile(tod, weather);
    // each landscape tints its haze (dusty desert, crisp alpine air ...); less so in bad weather
    const themeFog = new THREE.Color(tod === 'day' ? th.fogDay : th.fogSunset);
    const tint = weather === 'clear' ? 0.45 : weather === 'cloudy' ? 0.3 : 0.1;
    const fog = new THREE.Color(base.fog).lerp(themeFog, tint);
    const horizon = new THREE.Color(base.horizon).lerp(themeFog, tint * 0.8);
    this.profile = { ...base, fog: '#' + fog.getHexString(), horizon: '#' + horizon.getHexString() };
    const p = this.profile;

    const phi = THREE.MathUtils.degToRad(90 - p.sunElevation);
    const theta = THREE.MathUtils.degToRad(p.sunAzimuth);
    this.sunDir.setFromSphericalCoords(1, phi, theta);

    this.sun = new THREE.DirectionalLight(p.sunColor, p.sunIntensity);
    // without IBL the hemisphere light carries all of the ambient
    const hemiScale = cfg.envReflections ? 1 : 1.6;
    this.hemi = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiIntensity * hemiScale);
    scene.add(this.hemi, this.sun, this.sun.target);
    if (p.floodlights) {
      // circuit floodlights: soft, cool overhead fill (no shadows) so the track reads at dusk
      this.flood = new THREE.DirectionalLight('#e6edff', 0.85 * p.floodlights);
      this.flood.position.set(0.15, 1, 0.1);
      scene.add(this.flood);
    }

    // exponential-squared haze: reaches ~75% at the draw distance on a clear day
    scene.fog = new THREE.FogExp2(fog, (1.2 / cfg.drawDistance) * p.fogDensity);

    if (cfg.shadows) {
      this.sun.castShadow = true;
      const s = this.sun.shadow;
      s.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
      const a = cfg.shadowArea;
      Object.assign(s.camera, { left: -a, right: a, top: a, bottom: -a, near: 1, far: 420 });
      s.camera.updateProjectionMatrix();
      s.bias = -0.0003;
      s.normalBias = 0.035;
      s.radius = cfg.shadowSoft ? 2 : 1;
      s.intensity = p.shadowStrength;
    }

    const octaves = cfg.sky === 'atmospheric' ? (cfg.name === 'ULTRA' ? 6 : cfg.name === 'HIGH' ? 5 : 4) : 2;
    this.sky = new SkyDome(p, this.sunDir, octaves, Math.min(2000, cfg.drawDistance * 0.9));
    scene.add(this.sky.mesh);
    // AgX sits about a third of a stop darker than the old ACES curve
    renderer.toneMappingExposure = p.exposure * 1.32;

    if (cfg.envReflections) {
      // IBL from the same sky (clouds included) over a dark ground in the theme's colours
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const envSky = new SkyDome(p, this.sunDir, 4, 100);
      envScene.add(envSky.mesh);
      const groundCol = new THREE.Color(th.groundColor).multiplyScalar(0.28).lerp(new THREE.Color('#3a3a3a'), 0.45).lerp(new THREE.Color(p.fog), 0.15);
      const ground = new THREE.Mesh(
        new THREE.SphereGeometry(90, 24, 12, 0, Math.PI * 2, Math.PI / 2 + 0.02, Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: groundCol, side: THREE.BackSide }),
      );
      envScene.add(ground);
      // a bright band of track-side structures on the horizon helps paint read as glossy
      const band = new THREE.Mesh(
        new THREE.CylinderGeometry(85, 85, 6, 48, 1, true),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(p.horizon).multiplyScalar(0.55), side: THREE.BackSide }),
      );
      band.position.y = 2;
      envScene.add(band);
      this.envRT = pmrem.fromScene(envScene, 0.015);
      scene.environment = this.envRT.texture;
      scene.environmentIntensity = p.envIntensity;
      envSky.dispose();
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
      band.geometry.dispose();
      (band.material as THREE.Material).dispose();
      pmrem.dispose();
    }

    if (p.rain > 0) {
      const counts: Record<GraphicsConfig['name'], number> = { LOW: 1800, MEDIUM: 3500, HIGH: 7000, ULTRA: 12000 };
      this.rain = new Rain(Math.round(counts[cfg.name] * p.rain), p.rain);
      scene.add(this.rain.mesh);
    }
  }

  get wetness() {
    return this.profile.wetness;
  }

  /** Keeps the shadow frustum centred on the player and animates sky / rain. */
  follow(target: THREE.Vector3, camera?: THREE.Camera, time = 0, velocity?: THREE.Vector3) {
    const d = 180;
    // snap to texel grid to avoid shimmering
    const texel = (this.cfg.shadowArea * 2) / this.cfg.shadowMapSize;
    const tx = Math.round(target.x / texel) * texel;
    const tz = Math.round(target.z / texel) * texel;
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.set(tx + this.sunDir.x * d, this.sunDir.y * d, tz + this.sunDir.z * d);
    const eye = camera ? camera.getWorldPosition(this.tmp) : target;
    this.sky.update(time, eye);
    if (this.rain) this.rain.update(time, eye, velocity ?? new THREE.Vector3());
  }

  dispose() {
    this.sky.dispose();
    this.rain?.dispose();
    this.envRT?.dispose();
    this.sun.shadow.map?.dispose();
    this.scene.environment = null;
    this.scene.background = null;
  }
}
