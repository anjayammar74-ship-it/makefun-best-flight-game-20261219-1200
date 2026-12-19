// Tiny WebAudio synth: engine hum that follows throttle, ring chime,
// gust whoosh, landing thump. No audio files, no network.

export class GustAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engine = null;
    this.engineGain = null;
  }

  ensure() {
    if (this.ctx || typeof AudioContext === 'undefined') return;
    this.ctx = new AudioContext();
    this.engine = this.ctx.createOscillator();
    this.engine.type = 'sawtooth';
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.engine.connect(filter).connect(this.engineGain).connect(this.ctx.destination);
    this.engine.start();
  }

  setEngine(throttle, speed) {
    if (!this.ctx || !this.engine) return;
    const t = this.ctx.currentTime;
    this.engine.frequency.setTargetAtTime(52 + throttle * 74 + speed * 0.12, t, 0.08);
    this.engineGain.gain.setTargetAtTime(this.muted ? 0 : 0.028 + throttle * 0.03, t, 0.1);
  }

  tone(freq, dur, type = 'sine', gain = 0.08, slide = 0) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  ring(combo) {
    this.tone(660 + combo * 40, 0.22, 'sine', 0.09);
    this.tone(990 + combo * 40, 0.3, 'triangle', 0.06);
  }

  gust() {
    this.tone(240, 0.45, 'sawtooth', 0.035, 420);
  }

  thump(good) {
    this.tone(good ? 130 : 70, 0.5, 'sine', 0.16, -50);
    if (good) this.tone(523, 0.4, 'triangle', 0.07);
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }
}
