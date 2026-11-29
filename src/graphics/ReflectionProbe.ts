import * as THREE from 'three';

/** Layer that reflection-worthy objects (sky, track, buildings, terrain) are added to. */
export const REFLECT_LAYER = 2;

/**
 * A live reflection probe that follows the player's car. Each frame it
 * renders only a few faces of a small cube map (the whole cube refreshes every
 * few frames), and only objects on REFLECT_LAYER: sky, track surfaces,
 * barriers, stands, pit buildings and terrain, so cars, trees and crowds
 * never cost anything here. When a cycle completes, three.js pre-filters the
 * cube (PMREM) so rough and glossy materials both blur it correctly.
 */
export class ReflectionProbe {
  readonly target: THREE.WebGLCubeRenderTarget;
  private cube: THREE.CubeCamera;
  private face = 0;
  private first = true;

  private budget = 0;

  /** facesPerFrame may be fractional (0.5 = one face every other frame). */
  constructor(size: number, private facesPerFrame: number, far: number) {
    this.target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: false });
    this.cube = new THREE.CubeCamera(0.5, far, this.target);
    for (const c of this.cube.children) c.layers.set(REFLECT_LAYER);
  }

  get texture(): THREE.CubeTexture {
    return this.target.texture;
  }

  /** Renders the next face(s); moves the probe at the start of each cycle. */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3) {
    if (this.first) {
      // first frame: build the whole cube so reflections are right immediately
      this.cube.position.copy(at);
      this.cube.updateMatrixWorld(true);
      this.cube.update(renderer, scene);
      this.target.texture.needsPMREMUpdate = true;
      this.first = false;
      return;
    }
    if (this.face === 0) {
      this.cube.position.copy(at);
      this.cube.updateMatrixWorld(true);
    }
    const prevTarget = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    this.budget += this.facesPerFrame;
    if (this.budget < 1) {
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.autoUpdate = prevShadow;
      return;
    }
    const cams = this.cube.children as THREE.PerspectiveCamera[];
    for (; this.budget >= 1; this.budget -= 1) {
      renderer.setRenderTarget(this.target, this.face);
      renderer.render(scene, cams[this.face]);
      this.face = (this.face + 1) % 6;
      if (this.face === 0) {
        this.target.texture.needsPMREMUpdate = true;
        this.budget = Math.min(this.budget, 1);
      }
    }
    renderer.setRenderTarget(prevTarget);
    renderer.shadowMap.autoUpdate = prevShadow;
  }

  /**
   * Compiles every shader variant the probe needs and fills the cube now
   * (during loading), so the first race frames don't hitch.
   */
  warmUp(renderer: THREE.WebGLRenderer, scene: THREE.Scene, at: THREE.Vector3) {
    const prev = renderer.getRenderTarget();
    const prevShadow = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target, 0);
    renderer.compile(scene, this.cube.children[0] as THREE.Camera);
    renderer.setRenderTarget(prev);
    this.cube.position.copy(at);
    this.cube.updateMatrixWorld(true);
    this.cube.update(renderer, scene);
    renderer.shadowMap.autoUpdate = prevShadow;
    this.target.texture.needsPMREMUpdate = true;
    this.first = false;
  }

  dispose() {
    this.target.dispose();
  }
}

/**
 * Adds big, reflection-worthy meshes under `root` to the reflection layer.
 * Skips named sub-trees and every InstancedMesh (fence posts, boards, crowds,
 * trees: invisible at probe resolution, but hundreds of draw calls).
 */
export function markReflective(root: THREE.Object3D, skip: string[] = []) {
  if (skip.includes(root.name)) return;
  if ((root as THREE.InstancedMesh).isInstancedMesh) return;
  root.layers.enable(REFLECT_LAYER);
  for (const c of root.children) markReflective(c, skip);
}
