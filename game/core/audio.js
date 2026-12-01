// CINDERKEEP core — 100% procedural WebAudio: wind bed, noise bursts,
// tones and the named SFX table. All noise comes from the cosmetic fx
// PRNG stream (fxRng), never the gameplay stream: how much noise gets
// drawn depends on sample rate and mute state, and that must not perturb
// gameplay randomness. The AudioContext is only created inside init()
// (a user gesture in the browser); importing is DOM-free.

import { fxRng } from './rng.js';

export const AU = {
  ctx: null, master: null, muted: false, windGain: null, windFilter: null, crackleT: 0,
  init() {
    if (this.ctx) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      // wind bed: looped noise through a slowly swept bandpass
      const len = this.ctx.sampleRate * 2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = fxRng() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      this.windFilter = this.ctx.createBiquadFilter();
      this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 320; this.windFilter.Q.value = 0.8;
      this.windGain = this.ctx.createGain(); this.windGain.gain.value = 0.05;
      src.connect(this.windFilter); this.windFilter.connect(this.windGain); this.windGain.connect(this.master);
      src.start();
    } catch (e) { /* audio is garnish: never break the game */ }
  },
  setMuted(m) {
    this.muted = m;
    try { localStorage.setItem('cinderkeep_mute', m ? '1' : '0'); } catch (e) {}
    if (this.master && this.ctx) this.master.gain.linearRampToValueAtTime(m ? 0 : 0.55, this.ctx.currentTime + 0.04);
  },
  tone(freqA, freqB, dur, type, vol, when) {
    if (!this.ctx || this.muted) return;
    try {
      const t0 = this.ctx.currentTime + (when || 0);
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(freqA, t0);
      if (freqB) o.frequency.exponentialRampToValueAtTime(Math.max(1, freqB), t0 + dur);
      g.gain.setValueAtTime(vol || 0.2, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(this.master);
      o.start(t0); o.stop(t0 + dur + 0.02);
    } catch (e) {}
  },
  noise(dur, filterFreq, q, vol, type) {
    if (!this.ctx || this.muted) return;
    try {
      const t0 = this.ctx.currentTime;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = fxRng() * 2 - 1;
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const f = this.ctx.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = filterFreq; f.Q.value = q || 1;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol || 0.2, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0);
    } catch (e) {}
  },
  sfx(name) {
    if (!this.ctx || this.muted) return;
    switch (name) {
      case 'thwack': this.noise(0.065, 620, 2.2, 0.5); this.tone(170, 68, 0.085, 'triangle', 0.35); break;
      case 'clink': this.tone(1480, 1480, 0.14, 'sine', 0.22); this.tone(2310, 2310, 0.1, 'square', 0.08); this.noise(0.025, 4000, 1, 0.15, 'highpass'); break;
      case 'iron': this.tone(1480, 1480, 0.14, 'sine', 0.22); this.tone(3420, 3420, 0.12, 'sine', 0.12); break;
      case 'pickup': this.tone(520 + Math.min(460, (this._combo = (this._combo || 0) + 60)), 0, 0.09, 'sine', 0.18); break;
      case 'snap': this.tone(110, 38, 0.22, 'sine', 0.5); this.noise(0.32, 1200, 1, 0.25); this.tone(440, 440, 0.2, 'triangle', 0.12); this.tone(660, 660, 0.2, 'triangle', 0.1); break;
      case 'stoke': this.noise(0.26, 500, 1, 0.3, 'lowpass'); break;
      case 'swing': this.noise(0.09, 800, 1, 0.2, 'highpass'); break;
      case 'hit': this.tone(210, 55, 0.11, 'sawtooth', 0.3); break;
      case 'bow': this.tone(340, 190, 0.1, 'triangle', 0.25); break;
      case 'dash': this.noise(0.13, 1400, 1, 0.18); break;
      case 'nova': this.tone(90, 28, 0.42, 'sine', 0.55); this.noise(0.38, 900, 0.7, 0.3); break;
      case 'hurt': this.tone(130, 130, 0.18, 'sawtooth', 0.3); this.tone(138, 138, 0.18, 'sawtooth', 0.25); break;
      case 'horn': this.tone(110, 110, 1.4, 'sawtooth', 0.16); this.tone(165, 165, 1.4, 'sawtooth', 0.12); break;
      case 'chime': [523, 659, 784, 1175].forEach((f, i) => this.tone(f, f, 1.2, 'triangle', 0.14, i * 0.12)); break;
      case 'eat': this.tone(660, 660, 0.08, 'sine', 0.18); this.tone(880, 880, 0.1, 'sine', 0.15, 0.09); break;
      case 'craft': this.tone(392, 392, 0.12, 'triangle', 0.2); this.tone(587, 587, 0.16, 'triangle', 0.18, 0.1); break;
      case 'die': this.tone(220, 40, 0.6, 'sawtooth', 0.3); break;
    }
  },
  crackle(dt, nearFire) {
    if (!this.ctx || this.muted) return;
    this.crackleT -= dt;
    if (this.crackleT <= 0) {
      this.crackleT = 0.12 + fxRng() * 0.3;
      if (nearFire && fxRng() < 0.7) this.noise(0.006, 5200, 2, 0.05 + fxRng() * 0.06, 'highpass');
    }
  },
};
