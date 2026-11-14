import * as THREE from 'three';
import type { CarPhysics } from '../vehicle/CarPhysics';
import type { CameraMode } from '../state/settings';

interface Rig {
  distance: number;
  height: number;
  lookHeight: number;
  lookAhead: number;
  fov: number;
  stiffness: number;
}

const RIGS: Record<CameraMode, Rig> = {
  chase: { distance: 6.6, height: 2.0, lookHeight: 1.0, lookAhead: 6, fov: 60, stiffness: 14 },
  'chase-far': { distance: 9.5, height: 3.0, lookHeight: 1.1, lookAhead: 8, fov: 56, stiffness: 11 },
  tcam: { distance: 0.45, height: 1.2, lookHeight: 0.9, lookAhead: 30, fov: 72, stiffness: 60 },
  cockpit: { distance: 0.1, height: 0.94, lookHeight: 0.85, lookAhead: 30, fov: 76, stiffness: 60 },
};

/**
 * Spring-damped chase camera with speed-sensitive FOV and distance, steering
 * lean, kerb/impact shake and smooth blending between camera modes.
 */
export class ChaseCamera {
  readonly camera: THREE.PerspectiveCamera;
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private look = new THREE.Vector3();
  private rig: Rig = { ...RIGS.chase };
  private target: Rig = RIGS.chase;
  private shake = 0;
  private lean = 0;
  private yawLag = 0;
  private initialised = false;
  distanceScale = 1;

  constructor(aspect: number, far: number) {
    this.camera = new THREE.PerspectiveCamera(62, aspect, 0.1, far);
  }

  setMode(mode: CameraMode) {
    this.target = RIGS[mode];
  }

  snap() {
    this.initialised = false;
  }

  impulse(amount: number) {
    this.shake = Math.min(1, this.shake + amount);
  }

  update(car: CarPhysics, dt: number) {
    // blend rig parameters for smooth mode transitions
    const b = Math.min(1, dt * 5);
    for (const k of Object.keys(this.rig) as (keyof Rig)[]) this.rig[k] += (this.target[k] - this.rig[k]) * b;
    const rig = this.rig;
    const speed = Math.max(0, car.u);
    const sN = Math.min(1, speed / 90);
    const chase = rig.distance > 1;

    // yaw lag: camera trails behind when the car rotates
    const yawTarget = car.heading;
    let dYaw = yawTarget - this.yawLag;
    dYaw = Math.atan2(Math.sin(dYaw), Math.cos(dYaw));
    this.yawLag += dYaw * Math.min(1, dt * (chase ? 6 : 40));
    const yaw = chase ? this.yawLag : car.heading;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);

    const dist = (rig.distance + (chase ? sN * 0.6 : 0)) * (chase ? this.distanceScale : 1);
    const height = rig.height * (chase ? 0.9 + 0.1 * this.distanceScale : 1) - (chase ? sN * 0.25 : 0);
    const desired = new THREE.Vector3(car.x - fx * dist, height, car.z - fz * dist);
    if (!chase) {
      // mounted cameras ride with the body
      desired.set(car.x + Math.sin(car.heading) * -rig.distance, rig.height, car.z + Math.cos(car.heading) * -rig.distance);
    }

    if (!this.initialised) {
      this.pos.copy(desired);
      this.vel.set(0, 0, 0);
      this.yawLag = car.heading;
      this.initialised = true;
    } else if (chase) {
      // critically damped spring
      const k = rig.stiffness;
      const accel = desired.clone().sub(this.pos).multiplyScalar(k * k).sub(this.vel.clone().multiplyScalar(2 * k));
      this.vel.addScaledVector(accel, dt);
      this.pos.addScaledVector(this.vel, dt);
      // never let the camera fall too far behind at high speed
      const off = this.pos.clone().sub(desired);
      if (off.length() > 2) this.pos.copy(desired).add(off.setLength(2));
    } else {
      this.pos.copy(desired);
    }

    const lookFx = Math.sin(car.heading);
    const lookFz = Math.cos(car.heading);
    this.look.set(car.x + lookFx * rig.lookAhead, rig.lookHeight, car.z + lookFz * rig.lookAhead);

    // shake from kerbs / off-track / impacts
    const surfaceShake = car.onKerb ? 0.25 : car.surface === 'grass' || car.surface === 'gravel' ? 0.4 : 0;
    this.shake = Math.max(this.shake * Math.exp(-dt * 5), surfaceShake * Math.min(1, speed / 25));
    const sh = this.shake * (chase ? 0.06 : 0.025);
    const cam = this.camera;
    cam.position.set(this.pos.x + (Math.random() - 0.5) * sh, this.pos.y + (Math.random() - 0.5) * sh, this.pos.z + (Math.random() - 0.5) * sh);
    cam.lookAt(this.look);

    // steering lean (roll) and speed FOV
    const leanTarget = THREE.MathUtils.clamp(-car.latAccel * 0.0025, -0.05, 0.05);
    this.lean += (leanTarget - this.lean) * Math.min(1, dt * 4);
    cam.rotateZ(this.lean);
    const fov = rig.fov + sN * (chase ? 8 : 6);
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
    }
  }

  /** Slow orbit used by menus and the garage. */
  orbit(center: THREE.Vector3, t: number, radius: number, height: number) {
    const a = t * 0.12;
    this.camera.position.set(center.x + Math.cos(a) * radius, height, center.z + Math.sin(a) * radius);
    this.camera.lookAt(center.x, 0.55, center.z);
    if (this.camera.fov !== 40) {
      this.camera.fov = 40;
      this.camera.updateProjectionMatrix();
    }
    this.initialised = false;
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }
}
