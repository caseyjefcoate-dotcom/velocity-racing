export interface DriverInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. 1 (right)
  handbrake: boolean;
}

export type InputAction = 'reset' | 'pause' | 'camera' | 'pit' | 'tyre';

/** State written by the on-screen touch controls. */
export interface TouchState {
  throttle: number;
  brake: number;
  /** -1 / 0 / 1 from the steering buttons (ramped like keys). */
  steer: number;
  handbrake: boolean;
}

/** Keyboard + gamepad + touch (buttons or tilt) input. Edge-triggered actions are exposed as callbacks. */
export class Input {
  private keys = new Set<string>();
  private handlers: Partial<Record<InputAction, () => void>> = {};
  private keySteer = 0;
  private touch: TouchState = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  private touchActive = false;
  /** Tilt steering: latest device roll in degrees relative to the calibrated centre. */
  private tilt: number | null = null;
  private tiltZero = 0;
  private tiltRaw = 0;
  private tiltOn = false;
  /** Mobile convenience: accelerate automatically unless braking. */
  autoThrottle = false;

  constructor() {
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.onBlur);
  }

  on(action: InputAction, fn: () => void) {
    this.handlers[action] = fn;
  }

  /** Fires an action as if its key was pressed (touch buttons). */
  trigger(action: InputAction) {
    this.handlers[action]?.();
  }

  setTouch(patch: Partial<TouchState>) {
    this.touch = { ...this.touch, ...patch };
    this.touchActive = true;
  }

  /** Starts / stops tilt steering. iOS needs the permission prompt from a tap, so call this from a click. */
  async setTilt(on: boolean): Promise<boolean> {
    if (on === this.tiltOn) return true;
    if (!on) {
      window.removeEventListener('deviceorientation', this.onOrient);
      this.tiltOn = false;
      this.tilt = null;
      return true;
    }
    const DOE = (window as unknown as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
    try {
      if (DOE?.requestPermission && (await DOE.requestPermission()) !== 'granted') return false;
    } catch {
      return false;
    }
    window.addEventListener('deviceorientation', this.onOrient);
    this.tiltOn = true;
    return true;
  }

  /** Makes the phone's current angle the "straight ahead" position. */
  calibrateTilt() {
    this.tiltZero = this.tiltRaw;
  }

  get tiltAvailable() {
    return this.tilt !== null;
  }

  private onOrient = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return;
    // holding the phone sideways like a wheel: rolling it changes beta in landscape, gamma in portrait
    const angle = (screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0) as number;
    let roll = e.gamma;
    if (angle === 90) roll = e.beta;
    else if (angle === 270 || angle === -90) roll = -e.beta;
    else if (angle === 180) roll = -e.gamma;
    if (this.tilt === null) this.tiltZero = roll;
    this.tiltRaw = roll;
    this.tilt = roll - this.tiltZero;
  };

  private onDown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!e.repeat) {
      if (e.code === 'KeyR') this.handlers.reset?.();
      if (e.code === 'Escape' || e.code === 'KeyP') this.handlers.pause?.();
      if (e.code === 'KeyC') this.handlers.camera?.();
      if (e.code === 'KeyB') this.handlers.pit?.();
      if (e.code === 'KeyT') this.handlers.tyre?.();
    }
    this.keys.add(e.code);
  };
  private onUp = (e: KeyboardEvent) => this.keys.delete(e.code);
  private onBlur = () => {
    this.keys.clear();
    this.touch = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  };

  private has(...codes: string[]) {
    return codes.some((c) => this.keys.has(c));
  }

  /**
   * Samples the current driver input. Keyboard / button steering is ramped for smoothness.
   * sensitivity (0.2..1) scales both how fast the wheel turns in and the maximum lock.
   */
  read(dt: number, sensitivity = 0.6): DriverInput {
    const left = this.has('KeyA', 'ArrowLeft') || this.touch.steer < 0;
    const right = this.has('KeyD', 'ArrowRight') || this.touch.steer > 0;
    const target = (right ? 1 : 0) - (left ? 1 : 0);
    const s = Math.max(0.2, Math.min(1, sensitivity));
    const turnIn = 1.6 + 2.9 * s; // rad-equivalent units per second
    const rate = target === 0 ? 6 : Math.sign(target) !== Math.sign(this.keySteer) ? 7 : turnIn;
    const diff = target - this.keySteer;
    this.keySteer += Math.sign(diff) * Math.min(Math.abs(diff), rate * dt);

    const brakeHeld = this.has('KeyS', 'ArrowDown') || this.touch.brake > 0;
    const out: DriverInput = {
      throttle: this.has('KeyW', 'ArrowUp') ? 1 : this.touch.throttle,
      brake: this.has('KeyS', 'ArrowDown') ? 1 : this.touch.brake,
      steer: this.keySteer * (0.45 + 0.55 * s),
      handbrake: this.has('Space') || this.touch.handbrake,
    };
    if (this.autoThrottle && this.touchActive && !brakeHeld) out.throttle = Math.max(out.throttle, 1);

    // tilt: ±28° of roll is full lock, with a small dead zone and a gentle curve
    if (this.tiltOn && this.tilt !== null && target === 0) {
      const a = this.tilt;
      const dz = 2.5;
      const mag = Math.max(0, Math.min(1, (Math.abs(a) - dz) / (28 - dz)));
      out.steer = Math.sign(a) * Math.pow(mag, 1.35) * (0.45 + 0.55 * s);
    }

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const stick = pad.axes[0] ?? 0;
      if (Math.abs(stick) > 0.08) out.steer = Math.sign(stick) * Math.pow((Math.abs(stick) - 0.08) / 0.92, 1.6) * (0.45 + 0.55 * s);
      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.02) out.throttle = Math.max(out.throttle, rt);
      if (lt > 0.02) out.brake = Math.max(out.brake, lt);
      if (pad.buttons[0]?.pressed) out.handbrake = true;
      break;
    }
    return out;
  }

  dispose() {
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('deviceorientation', this.onOrient);
  }
}
