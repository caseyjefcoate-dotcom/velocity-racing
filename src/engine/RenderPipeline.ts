import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { GraphicsConfig } from '../graphics/GraphicsSettings';

/**
 * Owns the WebGLRenderer and optional post-processing chain, and runs
 * dynamic resolution scaling based on measured frame time.
 */
export class RenderPipeline {
  readonly renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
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
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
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
      if (config.bloom) {
        composer.addPass(new UnrealBloomPass(new THREE.Vector2(this.width, this.height), 0.16, 0.4, 0.97));
      }
      composer.addPass(new OutputPass());
      if (config.smaa) composer.addPass(new SMAAPass(this.width, this.height));
      this.composer = composer;
    }
    this.applySize();
  }

  setCamera(camera: THREE.Camera) {
    if (this.renderPass) this.renderPass.camera = camera;
  }

  setScene(scene: THREE.Scene) {
    if (this.renderPass) this.renderPass.scene = scene;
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
  }

  dispose() {
    this.disposeComposer();
    this.renderer.dispose();
  }
}
