import * as THREE from 'three';

interface CarLike {
  x: number;
  z: number;
  heading: number;
  u: number;
  brake: number;
  frontSlip: number;
  rearSlip: number;
  surface: string;
}

type Trail = { lx: number; lz: number; rx: number; rz: number; live: boolean };

/**
 * Rubber laid on the track when a car slides or locks up under heavy braking. Each mark
 * is one instanced quad joining a rear wheel's previous and current position;
 * a fixed ring buffer recycles the oldest marks, so cost never grows. One draw call.
 */
export class SkidMarks {
  readonly mesh: THREE.InstancedMesh;
  private next = 0;
  private used = 0;
  private trails = new Map<CarLike, Trail>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(private capacity: number) {
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: '#0b0b0c',
      roughness: 0.75,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, capacity);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.receiveShadow = true;
    this.mesh.name = 'skid-marks';
  }

  update(cars: CarLike[]) {
    let changed = false;
    for (const c of cars) {
      const speed = Math.abs(c.u);
      // only real slides leave rubber: big slip angles (a sideways car) or a
      // stamp on the brakes at high speed; normal fast cornering stays clean
      const slide = Math.abs(c.rearSlip) > 0.13 || Math.abs(c.frontSlip) > 0.16;
      const stamp = c.brake > 0.97 && speed > 55;
      const marking = speed > 8 && c.surface === 'road' && (slide || stamp);
      const fx = Math.sin(c.heading);
      const fz = Math.cos(c.heading);
      // rear contact patches (car origin is mid-wheelbase; rear axle ~1.6 m back)
      const bx = c.x - fx * 1.6;
      const bz = c.z - fz * 1.6;
      const lx = bx + fz * 0.78;
      const lz = bz - fx * 0.78;
      const rx = bx - fz * 0.78;
      const rz = bz + fx * 0.78;
      let t = this.trails.get(c);
      if (!t) {
        t = { lx, lz, rx, rz, live: false };
        this.trails.set(c, t);
      }
      const moved = Math.hypot(lx - t.lx, lz - t.lz);
      if (marking && t.live && moved > 0.35 && moved < 6) {
        this.place(t.lx, t.lz, lx, lz);
        this.place(t.rx, t.rz, rx, rz);
        changed = true;
      }
      if (!marking || moved > 0.35) {
        t.lx = lx;
        t.lz = lz;
        t.rx = rx;
        t.rz = rz;
      }
      t.live = marking;
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
  }

  private place(x0: number, z0: number, x1: number, z1: number) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    this.q.setFromAxisAngle(this.up, Math.atan2(x1 - x0, z1 - z0));
    this.v.set((x0 + x1) / 2, 0.036, (z0 + z1) / 2);
    this.s.set(0.3, 1, len + 0.05);
    this.m.compose(this.v, this.q, this.s);
    this.mesh.setMatrixAt(this.next, this.m);
    this.next = (this.next + 1) % this.capacity;
    this.used = Math.min(this.capacity, this.used + 1);
    this.mesh.count = this.used;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
