import { audioCore } from './AudioCore';

// Original music, synthesised live: a small step sequencer driving drum, bass,
// pad, arpeggio and lead synths. Each track is a list of sections that loop,
// so the music evolves (intro → groove → breakdown → drop) instead of one
// four-bar loop. No samples or third-party audio.

type Layer = 'kick' | 'snare' | 'hat' | 'openhat' | 'bass' | 'pad' | 'arp' | 'lead';

interface Section {
  bars: number;
  layers: Layer[];
  /** low-pass cutoff sweep over the section, Hz (for builds) */
  sweep?: [number, number];
}

interface Track {
  id: string;
  title: string;
  bpm: number;
  /** MIDI note of the key root */
  root: number;
  /** natural minor scale steps */
  scale: number[];
  /** one chord per bar, as scale degrees (0-based) */
  chords: number[];
  sections: Section[];
  /** 16-step patterns */
  kick: string;
  snare: string;
  hat: string;
  bass: string; // 'x' = root, 'o' = octave, '5' = fifth, '.' = rest
  arp: number[]; // chord-tone indices per 16th (-1 = rest)
  lead: (number | null)[]; // scale degrees per 8th over 2 bars (null = rest)
  gain: number;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];

export const TRACKS: Record<string, Track> = {
  menu: {
    id: 'menu',
    title: 'Kestrel Nights',
    bpm: 96,
    root: 57, // A
    scale: MINOR,
    chords: [0, 5, 2, 6, 0, 5, 3, 4], // Am F C G Am F Dm Em
    sections: [
      { bars: 8, layers: ['pad', 'arp'], sweep: [500, 2400] },
      { bars: 16, layers: ['pad', 'arp', 'kick', 'hat', 'bass'] },
      { bars: 8, layers: ['pad', 'lead', 'bass'] },
      { bars: 16, layers: ['pad', 'arp', 'kick', 'snare', 'hat', 'bass', 'lead'] },
      { bars: 8, layers: ['pad', 'arp'], sweep: [2400, 700] },
    ],
    kick: 'x.......x.......',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
    bass: 'x..x..o.x..x..5.',
    arp: [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1, 2, 3],
    lead: [4, null, 3, 2, null, 0, 1, null, 2, null, null, 1, 0, null, null, null],
    gain: 0.75,
  },
  race: {
    id: 'race',
    title: 'Full Throttle',
    bpm: 128,
    root: 52, // E
    scale: MINOR,
    chords: [0, 5, 2, 6], // Em C G D
    sections: [
      { bars: 8, layers: ['kick', 'hat', 'bass'], sweep: [300, 3500] },
      { bars: 16, layers: ['kick', 'snare', 'hat', 'openhat', 'bass', 'arp'] },
      { bars: 8, layers: ['pad', 'arp', 'hat'], sweep: [600, 4000] },
      { bars: 16, layers: ['kick', 'snare', 'hat', 'openhat', 'bass', 'arp', 'lead', 'pad'] },
      { bars: 8, layers: ['kick', 'bass', 'pad'] },
    ],
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.x.',
    bass: 'x.xox.xox.xox.5o',
    arp: [0, 2, 4, 2, 1, 3, 4, 3, 0, 2, 4, 5, 4, 3, 2, 1],
    lead: [4, 4, 3, null, 2, null, 4, null, 5, 4, 3, null, 2, 1, 2, null],
    gain: 0.6,
  },
};

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

class MusicPlayer {
  private current: { track: Track; out: GainNode; filter: BiquadFilterNode; delay: DelayNode } | null = null;
  private wanted: string | null = null;
  private timer = 0;
  private step = 0; // 16th-note counter since start
  private nextTime = 0;
  private sectionStart = 0; // step where the current section began
  private section = 0;

  /** Starts (or crossfades to) a track; null stops the music. */
  play(id: string | null) {
    if (id === this.wanted) return;
    this.wanted = id;
    audioCore.whenReady(() => this.switchTo(this.wanted));
  }

  get nowPlaying() {
    return this.current?.track.title ?? null;
  }

  private switchTo(id: string | null) {
    const ctx = audioCore.ctx!;
    const t = ctx.currentTime;
    if (this.current) {
      const old = this.current;
      old.out.gain.cancelScheduledValues(t);
      old.out.gain.setValueAtTime(old.out.gain.value, t);
      old.out.gain.linearRampToValueAtTime(0, t + 1.2);
      setTimeout(() => old.out.disconnect(), 1500);
      this.current = null;
    }
    clearInterval(this.timer);
    if (!id || !TRACKS[id]) return;
    const track = TRACKS[id];
    const out = ctx.createGain();
    out.gain.value = 0;
    out.gain.linearRampToValueAtTime(track.gain, t + 1.5);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 18000;
    filter.Q.value = 0.5;
    filter.connect(out).connect(audioCore.music);
    // tempo-synced echo for arps and leads
    const delay = ctx.createDelay(1);
    delay.delayTime.value = (60 / track.bpm) * 0.75;
    const fb = ctx.createGain();
    fb.gain.value = 0.32;
    const delayOut = ctx.createGain();
    delayOut.gain.value = 0.3;
    delay.connect(fb).connect(delay);
    delay.connect(delayOut).connect(filter);
    this.current = { track, out, filter, delay };
    this.step = 0;
    this.section = 0;
    this.sectionStart = 0;
    this.nextTime = t + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 25);
  }

  private schedule() {
    const cur = this.current;
    const ctx = audioCore.ctx;
    if (!cur || !ctx) return;
    const { track } = cur;
    const sixteenth = 60 / track.bpm / 4;
    // background tabs only run timers ~1/s, so schedule further ahead there
    const lookahead = document.hidden ? 1.3 : 0.15;
    if (this.nextTime < ctx.currentTime - 0.5) this.nextTime = ctx.currentTime + 0.05; // resync after a long stall
    while (this.nextTime < ctx.currentTime + lookahead) {
      let sec = track.sections[this.section];
      if (this.step - this.sectionStart >= sec.bars * 16) {
        this.section = (this.section + 1) % track.sections.length;
        this.sectionStart = this.step;
        sec = track.sections[this.section];
      }
      const inSection = this.step - this.sectionStart;
      if (sec.sweep) {
        const f = inSection / (sec.bars * 16);
        cur.filter.frequency.setTargetAtTime(sec.sweep[0] * Math.pow(sec.sweep[1] / sec.sweep[0], f), this.nextTime, 0.05);
      } else if (inSection === 0) cur.filter.frequency.setTargetAtTime(18000, this.nextTime, 0.3);
      this.playStep(track, sec.layers, this.step, this.nextTime, sixteenth);
      this.step++;
      this.nextTime += sixteenth;
    }
  }

  private chordNotes(track: Track, bar: number): number[] {
    const deg = track.chords[bar % track.chords.length];
    const note = (d: number) => track.root + track.scale[d % 7] + 12 * Math.floor(d / 7);
    return [note(deg), note(deg + 2), note(deg + 4), note(deg + 6)];
  }

  private playStep(track: Track, layers: Layer[], step: number, t: number, dur: number) {
    const s = step % 16;
    const bar = Math.floor(step / 16);
    const chord = this.chordNotes(track, bar);
    const has = (l: Layer) => layers.includes(l);
    if (has('kick') && track.kick[s] === 'x') this.kick(t);
    if (has('snare') && track.snare[s] === 'x') this.snare(t);
    if (has('hat') && track.hat[s] === 'x') this.hat(t, 0.045, s % 4 === 2 ? 0.18 : 0.1);
    if (has('openhat') && s % 4 === 2 && s % 8 === 6) this.hat(t, 0.22, 0.08);
    if (has('bass')) {
      const b = track.bass[s];
      if (b !== '.') this.bass(t, chord[0] - 24 + (b === 'o' ? 12 : b === '5' ? 7 : 0), dur * 1.6);
    }
    if (has('pad') && s === 0) this.pad(t, chord, dur * 16);
    if (has('arp')) {
      const idx = track.arp[s];
      if (idx >= 0) this.arp(t, chord[idx % 4] + 12 * Math.floor(idx / 4) + 12, dur * 0.9);
    }
    if (has('lead') && s % 2 === 0) {
      const phrase = track.lead[(Math.floor(s / 2) + (bar % 2) * 8) % track.lead.length];
      if (phrase !== null) {
        const note = track.root + 12 + track.scale[phrase % 7] + 12 * Math.floor(phrase / 7);
        this.lead(t, note, dur * 1.9);
      }
    }
  }

  // ---------------- instruments ----------------
  private env(g: GainNode, t: number, peak: number, attack: number, decay: number) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  private get dest(): AudioNode {
    return this.current!.filter;
  }

  private kick(t: number) {
    const ctx = audioCore.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    this.env(g, t, 0.9, 0.002, 0.32);
    o.connect(g).connect(this.dest);
    o.start(t);
    o.stop(t + 0.4);
  }

  private noiseHit(t: number, type: BiquadFilterType, freq: number, q: number, peak: number, decay: number, toReverb = false) {
    const ctx = audioCore.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = audioCore.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    this.env(g, t, peak, 0.001, decay);
    src.connect(f).connect(g).connect(this.dest);
    if (toReverb) g.connect(audioCore.reverb);
    src.start(t, Math.random() * 1.5);
    src.stop(t + decay + 0.05);
  }

  private snare(t: number) {
    this.noiseHit(t, 'bandpass', 1900, 0.8, 0.5, 0.18, true);
    const ctx = audioCore.ctx!;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.08);
    this.env(g, t, 0.25, 0.001, 0.1);
    o.connect(g).connect(this.dest);
    o.start(t);
    o.stop(t + 0.15);
  }

  private hat(t: number, decay: number, peak: number) {
    this.noiseHit(t, 'highpass', 7500, 0.7, peak, decay);
  }

  private bass(t: number, midi: number, dur: number) {
    const ctx = audioCore.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = midiHz(midi);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 6;
    f.frequency.setValueAtTime(1400, t);
    f.frequency.exponentialRampToValueAtTime(180, t + dur);
    const g = ctx.createGain();
    this.env(g, t, 0.32, 0.005, dur);
    o.connect(f).connect(g).connect(this.dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private pad(t: number, chord: number[], dur: number) {
    const ctx = audioCore.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 1500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.06, t + dur * 0.3);
    g.gain.linearRampToValueAtTime(0.0001, t + dur * 1.05);
    f.connect(g);
    g.connect(this.dest);
    g.connect(audioCore.reverb);
    for (const n of chord.slice(0, 3)) {
      for (const det of [-9, 7]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = midiHz(n);
        o.detune.value = det;
        o.connect(f);
        o.start(t);
        o.stop(t + dur * 1.1);
      }
    }
  }

  private arp(t: number, midi: number, dur: number) {
    const ctx = audioCore.ctx!;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = midiHz(midi);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(4200, t);
    f.frequency.exponentialRampToValueAtTime(900, t + dur);
    const g = ctx.createGain();
    this.env(g, t, 0.07, 0.003, dur);
    o.connect(f).connect(g);
    g.connect(this.dest);
    g.connect(this.current!.delay);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private lead(t: number, midi: number, dur: number) {
    const ctx = audioCore.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = midiHz(midi);
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.5;
    const vibAmt = ctx.createGain();
    vibAmt.gain.value = 6;
    vib.connect(vibAmt).connect(o.detune);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2600;
    f.Q.value = 2;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.07, t + 0.03);
    g.gain.setValueAtTime(0.07, t + dur * 0.7);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g);
    g.connect(this.dest);
    g.connect(this.current!.delay);
    g.connect(audioCore.reverb);
    o.start(t);
    vib.start(t);
    o.stop(t + dur + 0.05);
    vib.stop(t + dur + 0.05);
  }
}

export const music = new MusicPlayer();
