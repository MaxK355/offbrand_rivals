// Every sound in NULLPOINT is synthesised at runtime with Web Audio, so the
// game stays a single dependency-free (browser-side) download.
export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.muted = false;
    this.volume = 0.38;
    this.stepSide = 0;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(this.ctx.destination);

    const len = Math.floor(this.ctx.sampleRate * 2);
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }

  resume() {
    this.init();
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
    }
  }

  toggleMuted() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  get ready() { return !!this.ctx; }
  now() { return this.ctx.currentTime; }

  _gain(pan = 0) {
    const g = this.ctx.createGain();
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p); p.connect(this.master);
    } else {
      g.connect(this.master);
    }
    return g;
  }

  _noiseBurst({ dur = 0.2, type = 'highpass', freq = 1000, q = 0.7, gain = 0.3, pan = 0, attack = 0.004, rate = 1 } = {}) {
    if (!this.ctx) return;
    const t = this.now();
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = rate;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(freq, t);
    filter.Q.value = q;
    const g = this._gain(pan);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
    src.connect(filter); filter.connect(g);
    src.start(t, Math.random() * 1.2, dur + attack + 0.02);
    src.stop(t + attack + dur + 0.03);
    return { filter, t };
  }

  _tone({ freq = 440, endFreq = null, dur = 0.2, type = 'sine', gain = 0.2, pan = 0, attack = 0.004 } = {}) {
    if (!this.ctx) return;
    const t = this.now();
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(1, endFreq), t + dur);
    const g = this._gain(pan);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + dur);
    osc.connect(g);
    osc.start(t);
    osc.stop(t + attack + dur + 0.02);
  }

  shoot(weaponId, { volume = 1, pan = 0 } = {}) {
    if (!this.ctx) return;
    if (weaponId === 'ar9') {
      this._noiseBurst({ dur: 0.11, type: 'highpass', freq: 880, gain: 0.34 * volume, pan });
      this._noiseBurst({ dur: 0.18, type: 'bandpass', freq: 2400, q: 0.8, gain: 0.12 * volume, pan });
      this._tone({ freq: 140, endFreq: 48, dur: 0.17, type: 'sine', gain: 0.28 * volume, pan });
      this._tone({ freq: 80, endFreq: 40, dur: 0.1, type: 'square', gain: 0.05 * volume, pan });
    } else if (weaponId === 'br3') {
      // Heavier, sharper crack than the AR-9 to match its big 20-damage rounds.
      this._noiseBurst({ dur: 0.13, type: 'highpass', freq: 700, gain: 0.4 * volume, pan });
      this._noiseBurst({ dur: 0.2, type: 'bandpass', freq: 1900, q: 0.7, gain: 0.16 * volume, pan });
      this._tone({ freq: 115, endFreq: 40, dur: 0.2, type: 'sine', gain: 0.34 * volume, pan });
      this._tone({ freq: 70, endFreq: 36, dur: 0.12, type: 'square', gain: 0.06 * volume, pan });
    } else if (weaponId === 'p9') {
      this._noiseBurst({ dur: 0.08, type: 'highpass', freq: 1500, gain: 0.3 * volume, pan });
      this._tone({ freq: 210, endFreq: 70, dur: 0.12, type: 'triangle', gain: 0.22 * volume, pan });
      this._noiseBurst({ dur: 0.03, type: 'bandpass', freq: 3800, q: 1.2, gain: 0.12 * volume, pan });
    }
  }

  dryFire() {
    this._noiseBurst({ dur: 0.025, type: 'bandpass', freq: 2600, q: 2, gain: 0.18 });
    this._tone({ freq: 900, dur: 0.03, type: 'square', gain: 0.05 });
  }

  punchSwing() {
    this._noiseBurst({ dur: 0.12, type: 'bandpass', freq: 650, q: 0.9, gain: 0.09 });
  }

  punchHit(headshot = false) {
    this._tone({ freq: headshot ? 180 : 120, endFreq: 45, dur: 0.16, type: 'sine', gain: 0.24 });
    this._noiseBurst({ dur: 0.09, type: 'lowpass', freq: headshot ? 900 : 500, gain: 0.16 });
    if (headshot) this._tone({ freq: 1500, dur: 0.06, type: 'triangle', gain: 0.08 });
  }

  knifeSwing() {
    if (!this.ctx) return;
    const t = this.now();
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(520, t);
    filter.frequency.exponentialRampToValueAtTime(2600, t + 0.16);
    const g = this._gain(0);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.16, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    src.connect(filter); filter.connect(g);
    src.start(t, Math.random(), 0.24);
    src.stop(t + 0.25);
  }

  knifeHit(headshot = false) {
    this._tone({ freq: headshot ? 1700 : 900, endFreq: headshot ? 1100 : 500, dur: 0.09, type: 'triangle', gain: 0.16 });
    this._noiseBurst({ dur: 0.08, type: 'bandpass', freq: 1600, q: 0.6, gain: 0.15 });
    if (headshot) this._tone({ freq: 2400, dur: 0.08, type: 'sine', gain: 0.1 });
  }

  hitmarker(kind = 'body') {
    if (kind === 'kill') {
      this._tone({ freq: 1050, endFreq: 620, dur: 0.16, type: 'triangle', gain: 0.18 });
      this._tone({ freq: 520, endFreq: 300, dur: 0.22, type: 'sine', gain: 0.14 });
    } else if (kind === 'head') {
      this._tone({ freq: 1650, dur: 0.05, type: 'square', gain: 0.08 });
      this._tone({ freq: 2200, dur: 0.06, type: 'sine', gain: 0.09 });
    } else if (kind === 'shield') {
      this._tone({ freq: 320, endFreq: 280, dur: 0.18, type: 'sine', gain: 0.12 });
      this._noiseBurst({ dur: 0.08, type: 'bandpass', freq: 2100, q: 2, gain: 0.08 });
    } else {
      this._tone({ freq: 1250, dur: 0.045, type: 'triangle', gain: 0.08 });
    }
  }

  hurt() {
    this._tone({ freq: 120, endFreq: 55, dur: 0.22, type: 'sine', gain: 0.2 });
    this._noiseBurst({ dur: 0.12, type: 'lowpass', freq: 500, gain: 0.16 });
  }

  reloadStart(heavy = true) {
    this._noiseBurst({ dur: 0.035, type: 'bandpass', freq: 2400, q: 1.6, gain: 0.12 });
    this._tone({ freq: 320, dur: 0.04, type: 'square', gain: 0.05 });
    setTimeout(() => this._noiseBurst({ dur: 0.04, type: 'bandpass', freq: 1500, q: 1.4, gain: 0.09 }), heavy ? 120 : 70);
  }

  reloadDone() {
    this._noiseBurst({ dur: 0.04, type: 'bandpass', freq: 2900, q: 1.8, gain: 0.13 });
    this._tone({ freq: 540, dur: 0.05, type: 'square', gain: 0.05 });
  }

  weaponSwitch() {
    this._noiseBurst({ dur: 0.09, type: 'bandpass', freq: 1200, q: 0.8, gain: 0.1 });
    this._tone({ freq: 420, endFreq: 620, dur: 0.08, type: 'triangle', gain: 0.035 });
  }

  footstep(sprint = false) {
    this.stepSide = (this.stepSide + 1) % 2;
    const f = sprint ? 120 : 96;
    this._noiseBurst({ dur: 0.07, type: 'lowpass', freq: 380 + this.stepSide * 90, gain: sprint ? 0.08 : 0.055 });
    this._tone({ freq: f + this.stepSide * 8, endFreq: 50, dur: 0.07, type: 'sine', gain: sprint ? 0.06 : 0.04 });
  }

  land() {
    this._noiseBurst({ dur: 0.1, type: 'lowpass', freq: 300, gain: 0.1 });
    this._tone({ freq: 85, endFreq: 45, dur: 0.12, type: 'sine', gain: 0.1 });
  }

  jump() {
    this._noiseBurst({ dur: 0.05, type: 'bandpass', freq: 700, q: 0.8, gain: 0.05 });
  }

  scope(on = true) {
    this._tone({ freq: on ? 720 : 520, endFreq: on ? 980 : 420, dur: 0.07, type: 'triangle', gain: 0.06 });
    this._noiseBurst({ dur: 0.035, type: 'bandpass', freq: on ? 2200 : 1500, q: 1.6, gain: 0.05 });
  }

  slide() {
    this._noiseBurst({ dur: 0.3, type: 'bandpass', freq: 520, q: 0.7, gain: 0.14, attack: 0.03 });
    this._tone({ freq: 170, endFreq: 70, dur: 0.28, type: 'sine', gain: 0.06 });
  }

  doubleJump() {
    this._tone({ freq: 320, endFreq: 640, dur: 0.16, type: 'triangle', gain: 0.12 });
    this._noiseBurst({ dur: 0.12, type: 'bandpass', freq: 1400, q: 0.9, gain: 0.08 });
  }

  throwGrenade() {
    if (!this.ctx) return;
    const t = this.now();
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.9;
    filter.frequency.setValueAtTime(300, t);
    filter.frequency.exponentialRampToValueAtTime(1200, t + 0.18);
    const g = this._gain(0);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    src.connect(filter); filter.connect(g);
    src.start(t, Math.random(), 0.26);
    src.stop(t + 0.27);
  }

  bounce(volume = 1, pan = 0) {
    this._noiseBurst({ dur: 0.04, type: 'bandpass', freq: 2100, q: 1.4, gain: 0.1 * volume, pan });
    this._tone({ freq: 680, endFreq: 420, dur: 0.05, type: 'triangle', gain: 0.05 * volume, pan });
  }

  explosion(volume = 1, pan = 0) {
    if (!this.ctx) return;
    this._noiseBurst({ dur: 0.55, type: 'lowpass', freq: 900, q: 0.4, gain: 0.55 * volume, pan, attack: 0.006 });
    this._noiseBurst({ dur: 0.12, type: 'highpass', freq: 2000, gain: 0.2 * volume, pan });
    this._tone({ freq: 70, endFreq: 24, dur: 0.8, type: 'sine', gain: 0.5 * volume, pan });
    this._tone({ freq: 160, endFreq: 40, dur: 0.35, type: 'triangle', gain: 0.2 * volume, pan });
  }

  countdown(go = false) {
    if (go) {
      this._tone({ freq: 880, endFreq: 1320, dur: 0.25, type: 'triangle', gain: 0.16 });
      this._tone({ freq: 440, dur: 0.3, type: 'sine', gain: 0.1 });
    } else {
      this._tone({ freq: 560, dur: 0.1, type: 'triangle', gain: 0.11 });
    }
  }

  roundEnd(win = false) {
    if (!this.ctx) return;
    this._tone({ freq: win ? 620 : 300, endFreq: win ? 880 : 210, dur: 0.28, type: 'triangle', gain: 0.14 });
    this._noiseBurst({ dur: 0.16, type: 'lowpass', freq: 700, gain: 0.08 });
  }

  roundStart() {
    if (!this.ctx) return;
    this._tone({ freq: 440, endFreq: 660, dur: 0.2, type: 'triangle', gain: 0.1 });
  }

  matchEnd(win = false) {
    if (!this.ctx) return;
    const notes = win ? [523.25, 659.25, 783.99, 1046.5] : [392, 329.63, 261.63];
    notes.forEach((f, i) => {
      setTimeout(() => this._tone({ freq: f, dur: 0.5, type: 'triangle', gain: 0.12 }), i * 130);
    });
  }

  ui() {
    this._tone({ freq: 720, endFreq: 900, dur: 0.06, type: 'triangle', gain: 0.07 });
  }

  error() {
    this._tone({ freq: 220, endFreq: 160, dur: 0.2, type: 'square', gain: 0.06 });
  }
}