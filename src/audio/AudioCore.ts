/**
 * The single AudioContext and mixing buses shared by race audio, music and UI
 * sounds:  music ─┐
 *          ui ────┼─► master ─► limiter ─► speakers
 *          race ──┘
 * Browsers only allow audio after a user gesture, so the context is created
 * lazily by ensure() from a click / key handler.
 */
class AudioCore {
  ctx: AudioContext | null = null;
  master!: GainNode;
  music!: GainNode;
  ui!: GainNode;
  race!: GainNode;
  /** Shared reverb send (music pads, UI chimes). */
  reverb!: ConvolverNode;
  noise!: AudioBuffer;
  private volumes = { master: 0.7, music: 0.5, ui: 0.7 };
  private listeners: (() => void)[] = [];

  /** Creates / resumes the context. Call from a user gesture. */
  ensure(): AudioContext | null {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return this.ctx;
    }
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);
    this.master = ctx.createGain();
    this.master.connect(limiter);
    this.music = ctx.createGain();
    this.ui = ctx.createGain();
    this.race = ctx.createGain();
    for (const b of [this.music, this.ui, this.race]) b.connect(this.master);

    // white noise shared by drums and effects
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // algorithmic reverb: decaying stereo noise impulse
    this.reverb = ctx.createConvolver();
    const len = Math.floor(ctx.sampleRate * 2.4);
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    this.reverb.buffer = ir;
    const wet = ctx.createGain();
    wet.gain.value = 0.35;
    this.reverb.connect(wet).connect(this.master);

    this.applyVolumes();
    this.listeners.forEach((l) => l());
    this.listeners = [];
    return ctx;
  }

  /** Runs fn now if audio is running, otherwise as soon as it is unlocked. */
  whenReady(fn: () => void) {
    if (this.ctx) fn();
    else this.listeners.push(fn);
  }

  setVolumes(master: number, music: number, ui: number) {
    this.volumes = { master, music, ui };
    this.applyVolumes();
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master, t, 0.05);
    this.music.gain.setTargetAtTime(this.volumes.music * 0.8, t, 0.1);
    this.ui.gain.setTargetAtTime(this.volumes.ui, t, 0.05);
  }
}

export const audioCore = new AudioCore();
