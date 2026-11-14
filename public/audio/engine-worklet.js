// VELOCITY engine synthesiser (AudioWorklet, runs on the audio thread).
//
// Models a 6-cylinder 4-stroke engine as a train of combustion pulses: the
// crank turns at `rpm`, and each cylinder fires once every two revolutions in
// sequence. Every firing launches a pressure pulse (fast attack, exponential
// decay) that rings at the exhaust's resonant frequency, plus a little
// combustion noise. Small per-cylinder differences in strength and timing
// give the uneven, "alive" texture of a real engine. Off throttle the pulses
// weaken and random overrun pops / crackles appear; `cut` simulates the
// ignition cut used for gear shifts.

class EngineProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'rpm', defaultValue: 4000, minValue: 0, maxValue: 20000, automationRate: 'k-rate' },
      { name: 'load', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
      { name: 'cut', defaultValue: 0, minValue: 0, maxValue: 1, automationRate: 'k-rate' },
    ];
  }

  constructor(options) {
    super();
    const o = (options && options.processorOptions) || {};
    this.cyl = o.cylinders || 6;
    this.ringHz = o.ringHz || 1350; // exhaust resonance
    this.seed = (o.seed || 1) * 2654435761;
    this.phase = this.rand();
    this.lastSlot = -1;
    const n = this.cyl;
    this.env = new Float32Array(n);
    this.ring = new Float32Array(n);
    this.amp = new Float32Array(n);
    this.gain = new Float32Array(n);
    this.timing = new Float32Array(n);
    for (let c = 0; c < n; c++) {
      this.gain[c] = 0.86 + this.rand() * 0.28;
      this.timing[c] = (this.rand() - 0.5) * 0.06; // fraction of a firing interval
    }
    this.pending = new Float32Array(n).fill(-1); // samples until a scheduled firing
    this.popEnv = 0;
    this.popRing = 0;
    this.prevLoad = 0;
    this.overrunTime = 0; // seconds of crackle window left after a lift
    this.hp = 0;
    this.hpPrev = 0;
    this.lp = 0;
  }

  rand() {
    // xorshift32 in [0, 1)
    let x = this.seed | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.seed = x;
    return (x >>> 0) / 4294967296;
  }

  process(_inputs, outputs, params) {
    const out = outputs[0][0];
    if (!out) return true;
    const sr = sampleRate;
    const rpm = Math.max(600, params.rpm[0]);
    const load = params.load[0];
    const cut = params.cut[0] > 0.5;
    const n = this.cyl;

    const cycleHz = rpm / 120; // one 4-stroke cycle = 2 revolutions
    const dphi = cycleHz / sr;
    const interval = 1 / (cycleHz * n); // seconds between firings
    const tau = Math.max(0.00045, interval * 0.42);
    const decay = Math.exp(-1 / (tau * sr));
    const ringStep = (2 * Math.PI * (this.ringHz * (0.85 + 0.3 * (rpm / 13000)))) / sr;
    const strength = 0.22 + 0.78 * load;
    const noiseAmt = 0.25 + 0.35 * load;
    const lift = this.prevLoad - load;
    this.prevLoad = load;
    // a sharp lift at high revs opens a short window of occasional crackles
    if (lift > 0.01 && rpm > 7000) this.overrunTime = 1.4;
    this.overrunTime = Math.max(0, this.overrunTime - out.length / sr);
    const overrun = load < 0.15 && this.overrunTime > 0;
    const popChance = overrun ? 0.012 * Math.min(1, this.overrunTime) : 0;
    // cylinder-to-cylinder unevenness is audible at low revs, smooths out near the limiter
    const irr = 1 - Math.min(0.85, rpm / 13000);
    const popDecay = Math.exp(-1 / (0.012 * sr));
    const popRingStep = (2 * Math.PI * 420) / sr;
    const hpA = 0.995; // ~40 Hz DC blocker

    for (let i = 0; i < out.length; i++) {
      this.phase += dphi;
      if (this.phase >= 1) {
        this.phase -= 1;
        this.lastSlot -= n;
      }
      const slot = Math.floor(this.phase * n);
      if (slot !== this.lastSlot) {
        this.lastSlot = slot;
        const c = ((slot % n) + n) % n;
        // schedule with a small per-cylinder timing irregularity
        this.pending[c] = Math.max(0, (this.timing[c] * irr + (this.rand() - 0.5) * 0.02 * irr) * interval * sr);
        if (cut || overrun) {
          if (this.rand() < (cut ? 0.08 : popChance)) {
            this.popEnv = 0.9 + this.rand() * 0.8;
            this.popRing = 0;
          }
        }
      }
      let s = 0;
      for (let c = 0; c < n; c++) {
        if (this.pending[c] >= 0) {
          this.pending[c] -= 1;
          if (this.pending[c] < 0) {
            if (!cut) {
              this.env[c] = 1;
              this.ring[c] = 0;
              this.amp[c] = strength * (1 + (this.gain[c] - 1) * irr) * (1 + (this.rand() - 0.5) * 0.14 * irr);
            }
          }
        }
        const e = this.env[c];
        if (e > 0.0005) {
          this.ring[c] += ringStep;
          // thump (low) + ringing exhaust (mid) + combustion noise (high)
          const noise = this.rand() * 2 - 1;
          s += this.amp[c] * e * (0.55 + 0.45 * Math.sin(this.ring[c]) + noiseAmt * noise);
          this.env[c] = e * decay;
        }
      }
      if (this.popEnv > 0.001) {
        this.popRing += popRingStep;
        s += this.popEnv * (0.6 * (this.rand() * 2 - 1) + 0.4 * Math.sin(this.popRing));
        this.popEnv *= popDecay;
      }
      // DC blocker
      const hp = s - this.hpPrev + hpA * this.hp;
      this.hpPrev = s;
      this.hp = hp;
      // gentle saturation like an overdriven exhaust
      out[i] = Math.tanh(hp * 1.6) * 0.6;
    }
    return true;
  }
}

registerProcessor('velocity-engine', EngineProcessor);
