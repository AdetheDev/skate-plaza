import type { SkatePhysics } from './physics';

/** Everything is synthesised. The context is only created on a user gesture. */
export class SkateAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode; private bus!: AudioNode; private noise!: AudioBuffer;
  private roll!: GainNode; private rollLow!: BiquadFilterNode; private rollHigh!: BiquadFilterNode; private rollHiss!: GainNode;
  private seams!: GainNode; private seamOsc!: OscillatorNode;
  private grind!: GainNode; private grindTone!: BiquadFilterNode; private grindRing!: BiquadFilterNode;
  private slide!: GainNode; private slideBand!: BiquadFilterNode; private wind!: GainNode;
  volume = 0.8;
  private bed!: GainNode; private bedLow!: BiquadFilterNode; private waves!: GainNode; private insects!: GainNode; private pad: { g: GainNode; stop(): void } | null = null; private wantMusic = false; private where: [string, boolean] = ['lagos', false];

  async unlock(): Promise<void> {
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return;
      this.ctx = new AudioContext();
      this.build(this.ctx);
    }
    this.place(...this.where);
    if (this.wantMusic) this.music(true);
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
  }

  private build(c: AudioContext): void {
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp).connect(c.destination);
    this.bus = this.master;

    const n = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (rate = 1) => { const s = c.createBufferSource(); s.buffer = n; s.loop = true; s.playbackRate.value = rate; s.start(); return s; };
    const band = (type: BiquadFilterType, f: number, q = 0.7) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; return b; };
    const gain = (v = 0) => { const g = c.createGain(); g.gain.value = v; return g; };

    // Rolling: low rumble plus urethane hiss, both opened up by speed.
    this.roll = gain(); this.rollLow = band('lowpass', 260, 1.1); this.rollHigh = band('bandpass', 1300, 0.6); this.rollHiss = gain(0.3);
    const r = loop(0.8); r.connect(this.rollLow).connect(this.roll); r.connect(this.rollHigh).connect(this.rollHiss).connect(this.roll);
    // Brick: the joints chop the rumble at a rate set by speed.
    this.seams = gain(0); this.seamOsc = c.createOscillator(); this.seamOsc.type = 'square'; this.seamOsc.frequency.value = 20;
    const am = gain(1); this.seamOsc.connect(this.seams).connect(am.gain); this.seamOsc.start();
    this.roll.connect(am).connect(this.bus);

    this.grind = gain(); this.grindTone = band('bandpass', 2600, 3.5); this.grindRing = band('bandpass', 5200, 9);
    const g = loop(1.2); g.connect(this.grindTone).connect(this.grind); g.connect(this.grindRing).connect(this.grind); this.grind.connect(this.bus);

    this.slide = gain(); this.slideBand = band('bandpass', 1500, 2.4); loop(1).connect(this.slideBand).connect(this.slide).connect(this.bus);
    this.bed = gain(); this.bedLow = band('lowpass', 210, 0.5); const lfo = c.createOscillator(), lg = gain(0.35), swell = gain(0.75); lfo.frequency.value = 0.07; lfo.connect(lg).connect(swell.gain); lfo.start(); loop(0.5).connect(this.bedLow).connect(swell).connect(this.bed).connect(this.bus);
    this.waves = gain(); const wl = c.createOscillator(), wg = gain(0.6), ws = gain(0.6); wl.frequency.value = 0.13; wl.connect(wg).connect(ws.gain); wl.start(); loop(0.7).connect(band('bandpass', 520, 0.4)).connect(ws).connect(this.waves).connect(this.bus);
    this.insects = gain(); for (const [hz, r] of [[4300, 21], [5150, 26.5]]) { const o = c.createOscillator(), a = gain(0.5), m = c.createOscillator(), k = gain(0.5); o.frequency.value = hz; m.type = 'square'; m.frequency.value = r; m.connect(k).connect(a.gain); o.connect(a).connect(this.insects); o.start(); m.start(); } this.insects.connect(this.bus);
    this.wind = gain(0.012); loop(0.35).connect(band('lowpass', 420)).connect(this.wind).connect(this.bus);
  }

  setVolume(v: number): void { this.volume = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05); }

  /** The sound of a place: distant traffic, water, and insects after dark. */
  place(id: string, dark: boolean): void {
    this.where = [id, dark];
    const c = this.ctx; if (!c) return;
    const t = c.currentTime; this.bed.gain.setTargetAtTime(id === 'plaza' ? 0.02 : dark ? 0.05 : 0.085, t, 1.2); this.bedLow.frequency.setTargetAtTime(id === 'newyork' ? 300 : 210, t, 1);
    this.waves.gain.setTargetAtTime(id === 'lagos' ? 0.03 : 0, t, 1.2); this.insects.gain.setTargetAtTime(dark ? (id === 'lagos' ? 0.011 : 0.004) : 0, t, 1.5);
  }
  /** A slow, sparse chord bed for the menus. */
  music(on: boolean): void {
    this.wantMusic = on; const c = this.ctx; if (!c) return;
    if (!on) { this.pad?.stop(); this.pad = null; return; }
    if (this.pad) return;
    const g = c.createGain(), f = c.createBiquadFilter(); g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 850; g.connect(f).connect(this.bus); g.gain.setTargetAtTime(0.085, c.currentTime, 2.5);
    const chords = [[110, 164.8, 246.9, 329.6], [98, 146.8, 220, 293.7], [87.3, 130.8, 196, 329.6], [98, 146.8, 246.9, 293.7]]; let n = 0;
    const play = () => { const t = c.currentTime, ch = chords[n++ % 4]; ch.forEach((hz, i) => { for (const d of [-2.2, 2.2]) { const o = c.createOscillator(), v = c.createGain(); o.type = i ? 'triangle' : 'sine'; o.frequency.value = hz; o.detune.value = d * (i + 1); v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(0.16 / (i * 0.5 + 1), t + 2.6); v.gain.linearRampToValueAtTime(0, t + 8.6); o.connect(v).connect(g); o.start(t); o.stop(t + 8.7); } });
      const o = c.createOscillator(), v = c.createGain(), at = t + 2 + Math.random() * 3; o.type = 'sine'; o.frequency.value = ch[2 + (n % 2)] * 2; v.gain.setValueAtTime(0, at); v.gain.linearRampToValueAtTime(0.09, at + 0.02); v.gain.exponentialRampToValueAtTime(0.0006, at + 3); o.connect(v).connect(g); o.start(at); o.stop(at + 3.1); };
    play(); const id = setInterval(play, 6200); this.pad = { g, stop: () => { clearInterval(id); g.gain.setTargetAtTime(0, c.currentTime, 0.7); setTimeout(() => g.disconnect(), 4000); } };
  }
  /** Quiets the loops while paused or in Photo Mode. */
  hush(): void {
    if (!this.ctx) return;
    for (const g of [this.roll, this.grind, this.slide]) g.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
  }

  update(p: SkatePhysics): void {
    const c = this.ctx;
    if (!c) return;
    const t = c.currentTime, s = p.speed, ease = 0.045;
    const down = p.mode === 'ground', brick = p.ground.surface === 'brick';
    this.roll.gain.setTargetAtTime(down ? Math.min(0.5, s * 0.062) * (p.manual !== 'none' ? 0.6 : 1) : 0, t, down ? ease : 0.012);
    this.rollLow.frequency.setTargetAtTime((brick ? 170 : 240) + s * 52, t, ease);
    this.rollHigh.frequency.setTargetAtTime((brick ? 850 : 1250) + s * 190, t, ease);
    this.rollHiss.gain.setTargetAtTime(0.12 + s * 0.035, t, ease);
    this.seams.gain.setTargetAtTime(brick ? 0.65 : 0.05, t, ease);
    this.seamOsc.frequency.setTargetAtTime(Math.max(1, s / (brick ? 0.24 : 3.1)), t, ease);
    const g = p.mode === 'grind', v = Math.abs(p.railV), ledge = p.rail?.kind === 'ledge';
    this.grind.gain.setTargetAtTime(g ? 0.16 + Math.min(0.24, v * 0.032) : 0, t, g ? 0.012 : 0.03);
    this.grindTone.frequency.setTargetAtTime((ledge ? 1250 : 2300) + v * 130, t, ease);
    this.grindRing.frequency.setTargetAtTime((ledge ? 2600 : 4700) + v * 190 + Math.sin(t * 31) * 180, t, ease);
    const sl = down ? Math.max(0, Math.abs(p.slide) - 0.3) : 0;
    this.slide.gain.setTargetAtTime(sl * Math.min(0.62, s * 0.11), t, 0.02);
    this.slideBand.frequency.setTargetAtTime(1000 + s * 150, t, ease);
    this.wind.gain.setTargetAtTime(0.012 + s * s * 0.0007, t, 0.2);
  }

  /* Storm run: rain on the helmet, air past it, water under the wheels. */
  private gale: { rain: GainNode; air: GainNode; airTone: BiquadFilterNode; water: GainNode; pack: GainNode; stop(): void } | null = null;
  gust(on: boolean): void {
    const c = this.ctx; if (!c) return;
    if (!on) { this.gale?.stop(); this.gale = null; this.place(...this.where); return; }
    if (this.gale) return;
    for (const g of [this.bed, this.waves, this.insects]) g.gain.setTargetAtTime(0, c.currentTime, 0.4);
    this.wind.gain.setTargetAtTime(0, c.currentTime, 0.3);
    const all: AudioBufferSourceNode[] = [], line = (rate: number, type: BiquadFilterType, f: number, q: number) => { const n = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); n.buffer = this.noise; n.loop = true; n.playbackRate.value = rate; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0; n.connect(b).connect(g).connect(this.bus); n.start(0, Math.random()); all.push(n); return { g, b }; };
    const rain = line(1.3, 'highpass', 3400, 0.4), air = line(0.6, 'bandpass', 420, 0.55), water = line(1, 'bandpass', 2300, 0.5), pack = line(0.9, 'bandpass', 1200, 0.8);
    rain.g.gain.setTargetAtTime(0.05, c.currentTime, 0.6);
    this.gale = { rain: rain.g, air: air.g, airTone: air.b, water: water.g, pack: pack.g, stop: () => { for (const x of [rain, air, water, pack]) x.g.gain.setTargetAtTime(0, c.currentTime, 0.2); setTimeout(() => all.forEach((n) => n.stop()), 1400); } };
  }
  /** `near` is how close the next rider is, 0..1; `down` is whether the wheels are on the road. */
  race(v: number, near: number, down: boolean, quiet: boolean): void {
    const c = this.ctx, g = this.gale; if (!c || !g) return;
    const t = c.currentTime, k = quiet ? 0 : 1;
    g.rain.gain.setTargetAtTime(0.05 * k, t, 0.2); g.air.gain.setTargetAtTime(k * Math.min(0.34, v * v * 0.00026) * (0.86 + 0.14 * Math.sin(t * 7.3) * Math.sin(t * 3.1)), t, 0.08); g.airTone.frequency.setTargetAtTime(260 + v * 21, t, 0.1);
    g.water.gain.setTargetAtTime(k * (down ? Math.min(0.17, v * 0.0052) : 0), t, down ? 0.05 : 0.02); g.pack.gain.setTargetAtTime(k * near * 0.13, t, 0.1);
  }
  /** A meteor on its way down: a rush that builds until it lands. */
  meteor(fall: number): void {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; s.loop = true; f.type = 'bandpass'; f.Q.value = 1.4; f.frequency.setValueAtTime(2600, t); f.frequency.exponentialRampToValueAtTime(420, t + fall);
    g.gain.setValueAtTime(0.002, t); g.gain.exponentialRampToValueAtTime(0.34, t + fall); g.gain.exponentialRampToValueAtTime(0.0008, t + fall + 0.12);
    s.connect(f).connect(g).connect(this.bus); s.start(t); s.stop(t + fall + 0.15);
  }
  impact(near: number): void { if (!this.ctx) return; const k = 0.35 + near * 0.65; this.burst(0.9, 0.7 * k, 'lowpass', 520, 0.6); this.burst(0.25, 0.4 * k, 'bandpass', 1800, 0.7); this.knock(96, 30, 0.7, 0.9 * k, 0, 'sine'); }
  /** Phones silence the page when it goes to the background, and leave it silent. */
  wake(): void { if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined); }
  beep(high: boolean): void { this.knock(high ? 1180 : 590, high ? 1176 : 588, high ? 0.5 : 0.14, 0.12, 0, 'square'); }
  thunder(delay: number): void { if (!this.ctx) return; this.burst(3.4, 0.34, 'lowpass', 160, 0.4, delay); this.burst(1.1, 0.2, 'lowpass', 420, 0.5, delay + 0.05); this.knock(52, 27, 2.6, 0.3, delay, 'sine'); }
  scrape(hard: number): void { if (this.ctx) { this.burst(0.28, Math.min(0.5, 0.1 + hard * 0.06), 'bandpass', 2500, 1.6); this.knock(190, 80, 0.12, Math.min(0.6, hard * 0.09)); } }
  clatter(): void { if (!this.ctx) return; for (const [at, f] of [[0, 520], [0.05, 830], [0.13, 610], [0.24, 940], [0.36, 700]]) { this.knock(f, f * 0.8, 0.07, 0.3, at, 'triangle'); this.burst(0.05, 0.4, 'bandpass', f * 3, 1.2, at); } this.knock(120, 48, 0.2, 0.8); }

  private burst(dur: number, gain: number, type: BiquadFilterType, freq: number, q: number, at = 0): void {
    const c = this.ctx!, t = c.currentTime + at, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(f).connect(g).connect(this.bus);
    s.start(t, Math.random() * 1.5, dur + 0.02);
  }
  private knock(f0: number, f1: number, dur: number, gain: number, at = 0, type: OscillatorType = 'triangle'): void {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(this.bus); o.start(t); o.stop(t + dur + 0.02);
  }

  pop(charge: number): void {
    if (!this.ctx) return;
    const k = 0.5 + charge * 0.5;
    this.burst(0.045, 0.95 * k, 'bandpass', 2100, 1.1);
    this.knock(430, 150, 0.075, 0.8 * k);
    this.knock(1150, 520, 0.03, 0.34 * k, 0, 'square');
  }
  land(impact: number): void {
    if (!this.ctx) return;
    // Back truck, then front truck, a few milliseconds apart.
    const k = Math.min(1, impact / 7), gap = 0.013 + Math.random() * 0.016;
    for (const [at, f] of [[0, 1], [gap, 1.17]]) {
      this.burst(0.055, 0.8 * k + 0.1, 'bandpass', 1500 * f, 0.9, at);
      this.knock(205 * f, 74, 0.11, 0.85 * k + 0.1, at);
      this.knock(2900 * f, 2400, 0.045, 0.07 * k, at, 'sine');
    }
  }
  catchBoard(clean: boolean): void { if (this.ctx) { this.burst(0.035, clean ? 0.5 : 0.24, 'highpass', 2600, 0.8); this.knock(660, 380, 0.035, clean ? 0.3 : 0.13); } }
  lock(metal: boolean): void {
    if (!this.ctx) return;
    this.burst(0.05, 0.7, 'bandpass', metal ? 3200 : 1700, 1.4);
    for (const f of metal ? [1180, 1870, 3140] : [420, 760]) this.knock(f, f * 0.985, metal ? 0.38 : 0.09, 0.11, 0, 'sine');
  }
  push(): void { if (this.ctx) this.burst(0.16, 0.14, 'bandpass', 720, 0.8, 0.12); }
  bail(speed: number): void {
    if (!this.ctx) return;
    const k = Math.min(1, 0.4 + speed / 9);
    this.knock(130, 46, 0.22, 0.9 * k); this.burst(0.32, 0.5 * k, 'lowpass', 900, 0.6);
    for (const at of [0.14, 0.31, 0.43]) { this.burst(0.04, 0.4 * k, 'bandpass', 1700, 1, at); this.knock(360, 150, 0.05, 0.3 * k, at); }
  }
  bump(speed: number): void { if (this.ctx) this.knock(170, 70, 0.09, Math.min(0.6, speed * 0.14)); }

  footstep(v: number): void { if (this.ctx) { this.burst(0.07, 0.05 + v * 0.03, 'lowpass', 700 + Math.random() * 300, 0.7); this.burst(0.05, 0.03 + v * 0.012, 'bandpass', 2400, 0.8, 0.03); } }
  horn(d: number): void { if (!this.ctx) return; const g = 0.16 / (1 + d * 0.16); for (const f of [392, 494]) { const c = this.ctx, t = c.currentTime, o = c.createOscillator(), v = c.createGain(), l = c.createBiquadFilter(); o.type = 'sawtooth'; o.frequency.value = f; l.type = 'lowpass'; l.frequency.value = 1700; v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(g, t + 0.02); v.gain.setValueAtTime(g, t + 0.22); v.gain.linearRampToValueAtTime(0, t + 0.3); o.connect(l).connect(v).connect(this.bus); o.start(t); o.stop(t + 0.32); } }
  /** A fireball: a long soft hiss, with a low thump arriving late. */
  fireball(): void { if (this.ctx) { this.burst(1.9, 0.05, 'bandpass', 1500, 0.5); this.knock(62, 30, 1.4, 0.22, 1.7, 'sine'); } }
  ui(kind: 'move' | 'step' | 'start' | 'done'): void {
    if (!this.ctx) return;
    if (kind === 'move') this.knock(520, 430, 0.05, 0.05, 0, 'sine');
    else if (kind === 'step') { this.knock(659, 655, 0.22, 0.09, 0, 'sine'); this.knock(988, 984, 0.3, 0.07, 0.07, 'sine'); }
    else for (const [i, f] of (kind === 'start' ? [220, 330, 440] : [330, 440, 554, 659]).entries()) this.knock(f, f * 0.997, 0.9, 0.1, i * 0.09, 'triangle');
  }

  dispose(): void { this.pad?.stop(); void this.ctx?.close().catch(() => undefined); this.ctx = null; }
}
