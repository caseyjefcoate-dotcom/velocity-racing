import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import type { GraphicsConfig } from '../graphics/GraphicsSettings';
import { detectDevice } from './DeviceProfile';
import { CinematicShader } from '../graphics/CinematicShader';

/**
 * Owns the WebGLRenderer and optional post-processing chain, and runs
 * dynamic resolution scaling based on measured frame time.
 */
export class RenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  private aoPass: GTAOPass | null = null;
  private cinePass: ShaderPass | null = null;
  private dofPass: BokehPass | null = null;
  private config!: GraphicsConfig;
  private width = 1;
  private height = 1;
  /** Dynamic resolution factor (1 = preset render scale). */
  dynScale = 1;
  dynamicEnabled = true;
  private frameEma = 16.7;
  private overBudget = 0;
  private underBudget = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      // Chromebook iGPUs are fill-rate bound: skip MSAA and spend it on resolution instead
      antialias: !detectDevice().isChromeOS && !detectDevice().isMobile,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // AgX: filmic highlight roll-off and natural saturation (no neon greens, no crushed blacks)
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 0.85;
    this.renderer.shadowMap.autoUpdate = true;
    this.renderer.info.autoReset = false;
  }

  get pixelRatio(): number {
    const c = this.config;
    return Math.min(window.devicePixelRatio || 1, c.maxPixelRatio) * c.renderScale * this.dynScale;
  }

  applyConfig(config: GraphicsConfig, scene: THREE.Scene, camera: THREE.Camera) {
    this.config = config;
    this.dynScale = 1;
    const r = this.renderer;
    r.shadowMap.enabled = config.shadows;
    r.shadowMap.type = config.shadowSoft ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    r.shadowMap.needsUpdate = true;
    this.disposeComposer();
    if (config.postProcessing) {
      const composer = new EffectComposer(r);
      this.renderPass = new RenderPass(scene, camera);
      composer.addPass(this.renderPass);
      if (config.ambientOcclusion) {
        // ground contact / crevice darkening; tuned for metre-scale scenes
        const ao = new GTAOPass(scene, camera, this.width, this.height);
        ao.blendIntensity = 0.85;
        ao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.2, scale: 1, samples: 12 });
        ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
        composer.addPass(ao);
        this.aoPass = ao;
      }
      if (config.depthOfField) {
        // menus / garage only: enabled per frame by setDepthOfField
        const dof = new BokehPass(scene, camera, { focus: 9, aperture: 0.0016, maxblur: 0.006 });
        dof.enabled = false;
        composer.addPass(dof);
        this.dofPass = dof;
      }
      if (config.bloom) {
        // subtle: only highlights (sun glints, emissive lights, brake glow) bloom
        composer.addPass(new UnrealBloomPass(new THREE.Vector2(this.width, this.height), config.name === 'ULTRA' ? 0.2 : 0.15, 0.45, 0.92));
      }
      composer.addPass(new OutputPass());
      if (config.cinematic) {
        const pass = new ShaderPass(CinematicShader);
        pass.uniforms.uShafts.value = config.name === 'ULTRA' ? 1 : 0;
        composer.addPass(pass);
        this.cinePass = pass;
      } else if (config.grade) composer.addPass(new ShaderPass(GradeShader));
      if (config.smaa) composer.addPass(new SMAAPass(this.width, this.height));
      this.composer = composer;
    }
    this.applySize();
  }

  /** Turns the (preset-allowed) depth-of-field pass on with a focus distance in metres. */
  setDepthOfField(on: boolean, focus: number) {
    const p = this.dofPass;
    if (!p) return;
    p.enabled = on;
    if (on) (p.uniforms as Record<string, THREE.IUniform>).focus.value = focus;
  }

  /** Per-frame inputs for the cinematic pass (no-op when the preset has none). */
  setCinematic(speed01: number, sun: THREE.Vector2, sunVis: number, sunColor: THREE.Color, time: number) {
    const p = this.cinePass;
    if (!p) return;
    const u = p.uniforms;
    u.uSpeed.value = speed01;
    (u.uSun.value as THREE.Vector2).copy(sun);
    u.uSunVis.value = sunVis;
    (u.uSunColor.value as THREE.Color).copy(sunColor);
    u.uTime.value = time;
    u.uAspect.value = this.width / this.height;
  }

  setCamera(camera: THREE.Camera) {
    if (this.renderPass) this.renderPass.camera = camera;
    if (this.aoPass) this.aoPass.camera = camera;
  }

  setScene(scene: THREE.Scene) {
    if (this.renderPass) this.renderPass.scene = scene;
    if (this.aoPass) this.aoPass.scene = scene;
  }

  resize(w: number, h: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.applySize();
  }

  private applySize() {
    if (!this.config) return;
    const pr = this.pixelRatio;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(this.width, this.height, false);
    if (this.composer) {
      this.composer.setPixelRatio(pr);
      this.composer.setSize(this.width, this.height);
    }
  }

  /** Feed the last frame duration; adjusts resolution to hold ~60 FPS. */
  updateDynamicResolution(frameMs: number, dt: number) {
    if (!this.dynamicEnabled || !this.config) return;
    this.frameEma += (Math.min(frameMs, 100) - this.frameEma) * 0.08;
    const minFactor = this.config.minRenderScale / this.config.renderScale;
    if (this.frameEma > 19) {
      this.overBudget += dt;
      this.underBudget = 0;
    } else if (this.frameEma < 15.5) {
      this.underBudget += dt;
      this.overBudget = 0;
    } else {
      this.overBudget = 0;
      this.underBudget = 0;
    }
    if (this.overBudget > 0.6 && this.dynScale > minFactor) {
      this.dynScale = Math.max(minFactor, this.dynScale - 0.08);
      this.overBudget = 0;
      this.applySize();
    } else if (this.underBudget > 3 && this.dynScale < 1) {
      this.dynScale = Math.min(1, this.dynScale + 0.05);
      this.underBudget = 0;
      this.applySize();
    }
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    // count draw calls across all passes of a frame
    this.renderer.info.reset();
    if (this.composer) this.composer.render();
    else this.renderer.render(scene, camera);
  }

  private disposeComposer() {
    if (this.composer) {
      for (const p of this.composer.passes) (p as { dispose?: () => void }).dispose?.();
      this.composer.dispose();
    }
    this.composer = null;
    this.renderPass = null;
    this.aoPass = null;
    this.cinePass = null;
    this.dofPass = null;
  }

  dispose() {
    this.disposeComposer();
    this.renderer.dispose();
  }
}

/** Final display grade: gentle S-curve contrast, slight saturation and a soft vignette. */
const GradeShader = {
  name: 'GradeShader',
  uniforms: { tDiffuse: { value: null as THREE.Texture | null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, 1.06);
      vec2 d = vUv - 0.5;
      col *= 1.0 - dot(d, d) * 0.42;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};
