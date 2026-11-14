import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { GraphicsConfig } from './GraphicsSettings';
import type { ThemeId, TimeOfDay } from '../track/TrackDefinition';
import { THEMES } from '../track/Themes';

/** Sky, sun, ambient light, fog and image-based lighting. */
export class Environment {
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly sunDir = new THREE.Vector3();
  private sky: Sky | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private bgTexture: THREE.Texture | null = null;

  constructor(private scene: THREE.Scene, renderer: THREE.WebGLRenderer, private cfg: GraphicsConfig, tod: TimeOfDay, theme: ThemeId = 'parkland') {
    const sunset = tod === 'sunset';
    const elevation = sunset ? 7 : 48;
    const azimuth = sunset ? 250 : 145;
    const phi = THREE.MathUtils.degToRad(90 - elevation);
    const theta = THREE.MathUtils.degToRad(azimuth);
    this.sunDir.setFromSphericalCoords(1, phi, theta);

    const sunColor = sunset ? new THREE.Color('#ffb070') : new THREE.Color('#fff4e3');
    this.sun = new THREE.DirectionalLight(sunColor, sunset ? 2.4 : 3.2);
    this.hemi = new THREE.HemisphereLight(sunset ? '#ffc9a0' : '#cfe3ff', sunset ? '#3a3020' : '#4a5a3a', sunset ? 0.55 : 0.8);
    scene.add(this.hemi, this.sun, this.sun.target);

    const th = THEMES[theme];
    const fogColor = new THREE.Color(sunset ? th.fogSunset : th.fogDay);
    scene.fog = new THREE.Fog(fogColor, cfg.drawDistance * 0.35, cfg.drawDistance);

    if (cfg.shadows) {
      this.sun.castShadow = true;
      const s = this.sun.shadow;
      s.mapSize.set(cfg.shadowMapSize, cfg.shadowMapSize);
      const a = cfg.shadowArea;
      Object.assign(s.camera, { left: -a, right: a, top: a, bottom: -a, near: 1, far: 400 });
      s.camera.updateProjectionMatrix();
      s.bias = -0.0004;
      s.normalBias = 0.04;
      if (cfg.shadowSoft) s.radius = 3;
    }

    if (cfg.sky === 'atmospheric') {
      const sky = new Sky();
      sky.scale.setScalar(cfg.drawDistance * 0.95);
      const u = sky.material.uniforms;
      u.turbidity.value = sunset ? 6 : 2.2;
      u.rayleigh.value = sunset ? 2.6 : 1.9;
      u.mieCoefficient.value = 0.005;
      u.mieDirectionalG.value = 0.82;
      u.sunPosition.value.copy(this.sunDir);
      this.sky = sky;
      scene.add(sky);
      // Sky material ignores fog; keep it from being fogged out
      (sky.material as THREE.ShaderMaterial).fog = false;
    } else {
      this.bgTexture = gradientTexture(sunset);
      scene.background = this.bgTexture;
    }

    if (cfg.envReflections) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envScene = new THREE.Scene();
      const envSky = new Sky();
      envSky.scale.setScalar(1000);
      const eu = envSky.material.uniforms;
      eu.turbidity.value = sunset ? 6 : 3.2;
      eu.rayleigh.value = sunset ? 2.6 : 1.2;
      eu.sunPosition.value.copy(this.sunDir);
      envScene.add(envSky);
      // a dark ground hemisphere so reflections are not lit from below
      const ground = new THREE.Mesh(
        new THREE.SphereGeometry(500, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: sunset ? '#2e2a22' : '#3c4a35', side: THREE.BackSide }),
      );
      envScene.add(ground);
      this.envRT = pmrem.fromScene(envScene, 0.02);
      scene.environment = this.envRT.texture;
      scene.environmentIntensity = sunset ? 0.55 : 0.75;
      envSky.geometry.dispose();
      envSky.material.dispose();
      ground.geometry.dispose();
      (ground.material as THREE.Material).dispose();
      pmrem.dispose();
    }
  }

  /** Keeps the shadow frustum centred on the player. */
  follow(target: THREE.Vector3) {
    const d = 160;
    // snap to texel grid to avoid shimmering
    const texel = (this.cfg.shadowArea * 2) / this.cfg.shadowMapSize;
    const tx = Math.round(target.x / texel) * texel;
    const tz = Math.round(target.z / texel) * texel;
    this.sun.target.position.set(tx, 0, tz);
    this.sun.position.set(tx + this.sunDir.x * d, this.sunDir.y * d, tz + this.sunDir.z * d);
    if (this.sky) this.sky.position.set(target.x, 0, target.z);
  }

  dispose() {
    if (this.sky) {
      this.sky.geometry.dispose();
      this.sky.material.dispose();
    }
    this.envRT?.dispose();
    this.bgTexture?.dispose();
    this.sun.shadow.map?.dispose();
    this.scene.environment = null;
    this.scene.background = null;
  }
}

function gradientTexture(sunset: boolean) {
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  if (sunset) {
    g.addColorStop(0, '#2b3a66');
    g.addColorStop(0.45, '#e08a5a');
    g.addColorStop(0.5, '#f0b080');
    g.addColorStop(1, '#5a4636');
  } else {
    g.addColorStop(0, '#3f78c4');
    g.addColorStop(0.48, '#bcd6ee');
    g.addColorStop(0.5, '#cfe0ee');
    g.addColorStop(1, '#6b7a5e');
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(c);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
