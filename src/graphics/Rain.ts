import * as THREE from 'three';

/**
 * Rain streaks in a box that travels with the camera. Drops fall in the
 * vertex shader (no per-frame CPU work) and stretch with the car's speed so
 * they streak toward the camera at pace. One draw call.
 */
export class Rain {
  readonly mesh: THREE.LineSegments;
  private material: THREE.ShaderMaterial;

  constructor(count: number, intensity: number) {
    const box = 60;
    const pos = new Float32Array(count * 2 * 3);
    const seed = new Float32Array(count * 2);
    const end = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const x = (Math.random() - 0.5) * box;
      const y = Math.random() * 30;
      const z = (Math.random() - 0.5) * box;
      const s = Math.random();
      for (let k = 0; k < 2; k++) {
        pos.set([x, y, z], (i * 2 + k) * 3);
        seed[i * 2 + k] = s;
        end[i * 2 + k] = k;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    this.material = new THREE.ShaderMaterial({
      name: 'Rain',
      transparent: true,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uVel: { value: new THREE.Vector3() },
        uOpacity: { value: 0.28 * intensity },
        uColor: { value: new THREE.Color('#c9d6e3') },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        attribute float aEnd;
        uniform float uTime;
        uniform vec3 uCenter;
        uniform vec3 uVel;
        varying float vFade;
        void main() {
          float box = 60.0;
          float fall = 11.0 + aSeed * 3.0;
          vec3 p = position;
          p.y = mod(p.y - uTime * fall, 30.0) - 6.0;
          // wrap the box around the camera so drops are always nearby
          p.xz = mod(p.xz - uCenter.xz + box * 0.5, box) - box * 0.5 + uCenter.xz;
          p.y += uCenter.y;
          // streak: the tail trails along fall + relative wind (car speed)
          vec3 streak = vec3(0.0, fall, 0.0) * 0.045 + uVel * 0.012;
          p += streak * aEnd;
          vec3 local = p - uCenter;
          vFade = (1.0 - smoothstep(18.0, 30.0, length(local.xz))) * (0.6 + 0.4 * aEnd);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vFade;
        void main() {
          gl_FragColor = vec4(uColor, uOpacity * vFade);
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.LineSegments(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.name = 'rain';
  }

  update(time: number, camera: THREE.Vector3, velocity: THREE.Vector3) {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uCenter.value.copy(camera);
    u.uVel.value.copy(velocity).multiplyScalar(-1);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
