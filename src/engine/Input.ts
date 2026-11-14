export interface DriverInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. 1 (right)
  handbrake: boolean;
}

/** Keyboard + gamepad input. Edge-triggered actions are exposed as callbacks. */
export class Input {
  private keys = new Set<string>();
  private handlers: Partial<Record<'reset' | 'pause' | 'camera' | 'pit' | 'tyre', () => void>> = {};
  private keySteer = 0;

  constructor() {
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.onBlur);
  }

  on(action: 'reset' | 'pause' | 'camera' | 'pit' | 'tyre', fn: () => void) {
    this.handlers[action] = fn;
  }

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
  private onBlur = () => this.keys.clear();

  private has(...codes: string[]) {
    return codes.some((c) => this.keys.has(c));
  }

  /**
   * Samples the current driver input. Keyboard steering is ramped for smoothness.
   * sensitivity (0.2..1) scales both how fast the wheel turns in and the maximum lock.
   */
  read(dt: number, sensitivity = 0.6): DriverInput {
    const left = this.has('KeyA', 'ArrowLeft');
    const right = this.has('KeyD', 'ArrowRight');
    const target = (right ? 1 : 0) - (left ? 1 : 0);
    const s = Math.max(0.2, Math.min(1, sensitivity));
    const turnIn = 1.6 + 2.9 * s; // rad-equivalent units per second
    const rate = target === 0 ? 6 : Math.sign(target) !== Math.sign(this.keySteer) ? 7 : turnIn;
    const diff = target - this.keySteer;
    this.keySteer += Math.sign(diff) * Math.min(Math.abs(diff), rate * dt);

    const out: DriverInput = {
      throttle: this.has('KeyW', 'ArrowUp') ? 1 : 0,
      brake: this.has('KeyS', 'ArrowDown') ? 1 : 0,
      steer: this.keySteer * (0.45 + 0.55 * s),
      handbrake: this.has('Space'),
    };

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
  }
}
