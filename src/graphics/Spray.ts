import * as THREE from 'three';

interface CarLike {
  x: number;
  z: number;
  heading: number;
  u: number;
}

/**
 * Wet-weather spray: soft mist kicked up behind each car's rear wheels,
 * scaled by speed. A fixed pool of point sprites (one draw call), recycled
 * oldest-first; positions are integrated on the CPU (cheap at this count).
 */
export class Spray {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private vel: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private ageAttr: THREE.BufferAttribute;
  private next = 0;
  private carry = new Map<CarLike, number>();

  constructor(private count: number, intensity: number) {
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.age = new Float32Array(count).fill(1);
    this.life = new Float32Array(count).fill(1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.ageAttr = new THREE.BufferAttribute(this.age, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aAge', this.ageAttr);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mat = new THREE.ShaderMaterial({
      name: 'Spray',
      transparent: true,
      depthWrite: false,
      uniforms: { uOpacity: { value: 0.16 * intensity }, uColor: { value: new THREE.Color('#d5dde6') }, uScale: { value: 380 } },
      vertexShader: /* glsl */ `
        attribute float aAge;
        uniform float uScale;
        varying float vA;
        void main() {
          vA = aAge;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = aAge >= 1.0 ? 0.0 : (0.35 + aAge * 1.5) * uScale / -mv.z;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vA;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = dot(d, d) * 4.0;
          if (r > 1.0) discard;
          float a = (1.0 - r) * (1.0 - vA) * uOpacity;
          gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.points.name = 'spray';
  }

  update(dt: number, cars: CarLike[]) {
    if (dt <= 0) return;
    // emit
    for (const c of cars) {
      const speed = Math.abs(c.u);
      if (speed < 8) continue;
      let acc = (this.carry.get(c) ?? 0) + dt * Math.min(220, speed * 3.2);
      const fx = Math.sin(c.heading);
      const fz = Math.cos(c.heading);
      while (acc >= 1) {
        acc -= 1;
        const i = this.next;
        this.next = (this.next + 1) % this.count;
        const side = Math.random() < 0.5 ? 0.75 : -0.75;
        // behind the rear axle, at either rear wheel
        this.pos[i * 3] = c.x - fx * 2.1 + fz * side + (Math.random() - 0.5) * 0.3;
        this.pos[i * 3 + 1] = 0.25 + Math.random() * 0.3;
        this.pos[i * 3 + 2] = c.z - fz * 2.1 - fx * side + (Math.random() - 0.5) * 0.3;
        // trails with the car, lags behind, drifts up and out
        const k = 0.55 + Math.random() * 0.3;
        this.vel[i * 3] = fx * c.u * k + (Math.random() - 0.5) * 2.5 + fz * side * 1.5;
        this.vel[i * 3 + 1] = 1.2 + Math.random() * 2.2;
        this.vel[i * 3 + 2] = fz * c.u * k + (Math.random() - 0.5) * 2.5 - fx * side * 1.5;
        this.age[i] = 0;
        this.life[i] = 0.55 + Math.random() * 0.5;
      }
      this.carry.set(c, acc);
    }
    // integrate
    const drag = Math.exp(-dt * 2.6);
    for (let i = 0; i < this.count; i++) {
      if (this.age[i] >= 1) continue;
      this.age[i] = Math.min(1, this.age[i] + dt / this.life[i]);
      this.vel[i * 3] *= drag;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * drag - 0.6 * dt;
      this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.ageAttr.needsUpdate = true;
  }

  /** Point size scale follows the drawing-buffer height so sprites keep their size at any resolution. */
  setViewportHeight(px: number) {
    // pixels per metre at 1 m for a ~50 degree vertical field of view
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = px * 1.07;
  }

  dispose() {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
