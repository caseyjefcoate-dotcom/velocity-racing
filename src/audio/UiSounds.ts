import { audioCore } from './AudioCore';

// Synthesised interface sounds: short, clean and quiet so they never get
// annoying. All routed through the UI bus (its own volume slider).

export type UiSound = 'hover' | 'click' | 'back' | 'confirm' | 'purchase' | 'error' | 'toggle' | 'tick' | 'lap' | 'pb' | 'win' | 'finish' | 'pit';

let lastHover = 0;
let lastTick = 0;

function tone(type: OscillatorType, freq: number, t: number, dur: number, peak: number, opts: { to?: number; reverb?: boolean; attack?: number } = {}) {
  const ctx = audioCore.ctx!;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t + dur);
  const g = ctx.createGain();
  const a = opts.attack ?? 0.004;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dur);
  o.connect(g).connect(audioCore.ui);
  if (opts.reverb) g.connect(audioCore.reverb);
  o.start(t);
  o.stop(t + a + dur + 0.05);
}

function noise(t: number, freq: number, dur: number, peak: number, type: BiquadFilterType = 'highpass') {
  const ctx = audioCore.ctx!;
  const src = ctx.createBufferSource();
  src.buffer = audioCore.noise;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(audioCore.ui);
  src.start(t, Math.random());
  src.stop(t + dur + 0.02);
}

/** Notes of an ascending arpeggio, in Hz, from a MIDI root. */
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export function playUi(sound: UiSound) {
  const ctx = audioCore.ctx;
  if (!ctx) return;
  const t = ctx.currentTime + 0.005;
  switch (sound) {
    case 'hover': {
      const now = performance.now();
      if (now - lastHover < 45) return;
      lastHover = now;
      tone('sine', 2400, t, 0.025, 0.035);
      break;
    }
    case 'tick': {
      const now = performance.now();
      if (now - lastTick < 40) return;
      lastTick = now;
      tone('square', 1800, t, 0.012, 0.02);
      break;
    }
    case 'click':
      tone('triangle', 1250, t, 0.05, 0.12, { to: 900 });
      noise(t, 5000, 0.02, 0.05);
      break;
    case 'toggle':
      tone('triangle', 900, t, 0.04, 0.1);
      tone('triangle', 1350, t + 0.05, 0.05, 0.1);
      break;
    case 'back':
      tone('triangle', 880, t, 0.06, 0.1, { to: 520 });
      break;
    case 'confirm':
      // rising "engage" chord
      [69, 73, 76, 81].forEach((m, i) => tone('sawtooth', hz(m), t + i * 0.045, 0.22, 0.05, { reverb: true }));
      noise(t, 1200, 0.25, 0.04, 'bandpass');
      break;
    case 'purchase':
      // coin chime + sparkle
      tone('triangle', hz(88), t, 0.12, 0.16, { reverb: true });
      tone('triangle', hz(93), t + 0.08, 0.35, 0.16, { reverb: true });
      tone('sine', hz(100), t + 0.08, 0.3, 0.05, { reverb: true });
      noise(t + 0.08, 8000, 0.25, 0.04);
      break;
    case 'error':
      tone('square', 150, t, 0.09, 0.07);
      tone('square', 120, t + 0.11, 0.12, 0.07);
      break;
    case 'lap':
      [76, 81].forEach((m, i) => tone('sine', hz(m), t + i * 0.1, 0.25, 0.14, { reverb: true }));
      break;
    case 'pb':
      [72, 76, 79, 84].forEach((m, i) => tone('triangle', hz(m), t + i * 0.08, 0.35, 0.14, { reverb: true }));
      break;
    case 'finish':
      [67, 72, 76].forEach((m, i) => tone('triangle', hz(m), t + i * 0.12, 0.5, 0.12, { reverb: true }));
      break;
    case 'win':
      // short victory fanfare
      [
        [72, 0, 0.14],
        [72, 0.15, 0.1],
        [72, 0.27, 0.1],
        [76, 0.4, 0.3],
        [74, 0.72, 0.14],
        [76, 0.88, 0.14],
        [79, 1.04, 0.7],
      ].forEach(([m, dt, d]) => {
        tone('sawtooth', hz(m), t + dt, d, 0.06, { reverb: true });
        tone('square', hz(m - 12), t + dt, d, 0.03);
      });
      break;
    case 'pit':
      // team-radio style double beep
      noise(t, 2000, 0.06, 0.05, 'bandpass');
      tone('square', 1046, t + 0.05, 0.07, 0.06);
      tone('square', 1046, t + 0.17, 0.07, 0.06);
      break;
  }
}
