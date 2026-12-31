import { at, EDGE, type Track } from './storm-track';

export interface Racer {
  id: number; name: string; number: number;
  s: number; u: number; v: number; w: number;
  h: number; vh: number;
  /** -1 left .. 1 right, eased. */ steer: number;
  tuck: number;
  skill: number; lane: number; phase: number;
  hurt: number; finish: number; bumped: number;
}
export interface Barrier { s: number; u: number; half: number; down: boolean; t: number; kick: number }
export interface RaceInput { left: boolean; right: boolean; tuck: boolean; brake: boolean; hop: boolean }
export type RaceEvent = { type: 'count'; n: number } | { type: 'go' } | { type: 'bump'; hard: number } | { type: 'scrape'; hard: number } | { type: 'barrier' } | { type: 'hop' } | { type: 'land'; v: number } | { type: 'pass'; place: number } | { type: 'finish'; place: number; time: number };

const NAMES = ['Kunle', 'Zainab', 'Osa', 'Tobi', 'Ifeoma', 'Musa', 'Ebuka', 'Sade', 'Danjuma'];
const NUMBERS = [22, 8, 31, 5, 64, 19, 77, 12, 40];
/** Works barriers left on the road: go round them, or hop. */
const WORKS: readonly (readonly [number, number])[] = [[470, -2.6], [650, 3], [760, -3.2], [905, 1.2], [1130, 3.4], [1310, -1.6], [1560, 2.4], [1700, -2.8], [1840, 0.6], [2010, 3], [2160, -1.4]];
export const COUNTDOWN = 3.4;
const G = 9.81;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/** The race: ten riders on one road. Knows nothing about drawing. */
export class StormRace {
  readonly racers: Racer[] = [];
  readonly me: Racer;
  readonly barriers: Barrier[] = WORKS.map(([s, u]) => ({ s, u, half: 1.15, down: false, t: 0, kick: 0 }));
  readonly events: RaceEvent[] = [];
  clock = -COUNTDOWN;
  place = 10;
  /** 0..1: how much shelter the rider ahead is giving. */
  draft = 0;
  private counted = 4; private down = false; private seed: number;

  constructor(readonly track: Track, private readonly tune: { speed: number; turn: number }, seed = 7) {
    this.seed = seed;
    for (let i = 0; i < 10; i++) {
      const row = Math.floor(i / 3), col = i % 3, mine = i === 9;
      this.racers.push({
        id: i, name: mine ? 'You' : NAMES[i], number: mine ? 10 : NUMBERS[i],
        s: 30 - row * 4.6 + (mine ? 0.4 : this.rnd() * 1.2), u: mine ? 0.4 : (col - 1) * 3.1 + this.rnd() * 0.5, v: 0, w: 0, h: 0, vh: 0, steer: 0, tuck: 0,
        skill: 1.012 - i * 0.0075 + this.rnd() * 0.004, lane: (col - 1) * 2.6, phase: this.rnd() * 6.28, hurt: 0, finish: 0, bumped: 0,
      });
    }
    this.me = this.racers[9];
  }
  private rnd(): number { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  get done(): boolean { return this.me.finish > 0; }

  /** The speed the road itself gives: steeper is faster, and nobody crawls. */
  private free(s: number): number { return 19.5 + 88 * clamp(at(this.track.slope, s), 0, 0.18); }

  step(dt: number, input: RaceInput): void {
    const before = this.clock;
    this.clock += dt;
    if (this.clock < 0) { const n = Math.ceil(-this.clock); if (n < this.counted && n <= 3) { this.counted = n; this.events.push({ type: 'count', n }); } }
    if (before < 0 && this.clock >= 0) this.events.push({ type: 'go' });
    const live = this.clock >= 0;
    for (const r of this.racers) { if (r === this.me) this.ride(r, dt, live, input); else this.drive(r, dt, live); this.move(r, dt); }
    this.touch();
    for (const b of this.barriers) if (b.down) b.t += dt;
    const p = 1 + this.racers.filter((r) => r !== this.me && (r.finish ? !this.me.finish || r.finish < this.me.finish : !this.me.finish && r.s > this.me.s)).length;
    if (p !== this.place) { if (p < this.place && live && !this.done) this.events.push({ type: 'pass', place: p }); this.place = p; }
  }

  private ride(r: Racer, dt: number, live: boolean, i: RaceInput): void {
    const over = r.finish > 0, steer = over ? 0 : (i.right ? 1 : 0) - (i.left ? 1 : 0);
    r.steer += (steer - r.steer) * (1 - Math.exp(-dt * 7));
    r.tuck += ((i.tuck && !i.brake && !over ? 1 : 0) - r.tuck) * (1 - Math.exp(-dt * 4));
    // Shelter: close behind someone, on their line.
    let d = 0;
    for (const o of this.racers) { const gap = o.s - r.s; if (o !== r && gap > 1.2 && gap < 14) d = Math.max(d, (1 - gap / 14) * clamp(1.6 - Math.abs(o.u - r.u), 0, 1)); }
    this.draft += (d - this.draft) * (1 - Math.exp(-dt * 3));
    if (!live) return;
    const goal = over ? 0 : this.free(r.s) * (0.93 + this.tune.speed * 0.04) + r.tuck * 3.4 + this.draft * 3 - Math.abs(r.steer) * 1.1 - r.hurt * 9;
    r.v += (goal - r.v) * (1 - Math.exp(-dt * (over ? 0.45 : goal > r.v ? 0.62 : 0.4)));
    if (i.brake && !over) r.v = Math.max(5, r.v - 9.5 * dt);
    // Wet boards answer late. Tucked, they answer later still.
    const grip = (r.h > 0 ? 0.4 : 2.9) * this.tune.turn * (1 - r.tuck * 0.22);
    r.w += (r.steer * 9.2 * clamp(r.v / 12, 0.25, 1) - r.w) * (1 - Math.exp(-dt * grip)) + at(this.track.bend, r.s) * r.v * r.v * 0.46 * dt;
    if (i.hop && !this.down && r.h === 0 && !over) { r.vh = 4.3; r.h = 0.001; this.events.push({ type: 'hop' }); }
    this.down = i.hop;
  }

  private drive(r: Racer, dt: number, live: boolean): void {
    if (!live) return;
    const me = this.me, gap = r.s - me.s, bend = at(this.track.bend, r.s + r.v * 0.7);
    // Keep the pack within sight of the player, without giving the race away.
    const pull = me.finish ? 1 : gap > 0 ? 1 - clamp((gap - 24) / 130, 0, 0.085) : 1 + clamp((-gap - 18) / 130, 0, 0.075);
    let want = r.lane + Math.sin(r.s * 0.011 + r.phase) * 1.7 - clamp(bend * 230, -3.6, 3.6);
    for (const b of this.barriers) { const d = b.s - r.s; if (!b.down && d > -1 && d < 34 && Math.abs(want - b.u) < b.half + 0.9) want = b.u + (want >= b.u ? 1 : -1) * (b.half + 1.3); }
    let slow = 0;
    for (const o of this.racers) { const d = o.s - r.s; if (o !== r && d > 0 && d < 5 && Math.abs(o.u - r.u) < 1.2) { want = o.u + (r.u >= o.u ? 1.7 : -1.7); if (d < 2) slow = 1.5; } }
    want = clamp(want, -EDGE + 0.6, EDGE - 0.6);
    const w = clamp((want - r.u) * 1.15, -5.4, 5.4);
    r.steer += (clamp((w - r.w) * 0.55 + r.w * 0.1 - bend * 26, -1, 1) - r.steer) * (1 - Math.exp(-dt * 4));
    r.w += (w - r.w) * (1 - Math.exp(-dt * 2.6));
    r.tuck += ((Math.abs(bend) < 0.006 && Math.abs(r.w) < 1.3 ? 1 : 0.25) - r.tuck) * (1 - Math.exp(-dt * 1.6));
    const goal = r.finish ? 0 : (this.free(r.s) + 2.5) * r.skill * pull - slow - r.hurt * 9;
    r.v += (goal - r.v) * (1 - Math.exp(-dt * (r.finish ? 0.4 : 0.6)));
  }

  private move(r: Racer, dt: number): void {
    const from = r.s;
    r.hurt = Math.max(0, r.hurt - dt * 0.8); r.bumped = Math.max(0, r.bumped - dt);
    // The inside of a bend is shorter.
    r.s = Math.min(this.track.length - 6, r.s + (r.v * dt) / (1 + r.u * at(this.track.bend, r.s)));
    r.u += r.w * dt;
    if (r.h > 0) { r.vh -= G * dt; r.h += r.vh * dt; if (r.h <= 0) { r.h = 0; if (r === this.me) this.events.push({ type: 'land', v: -r.vh }); r.vh = 0; } }
    if (Math.abs(r.u) > EDGE) {
      const hard = Math.abs(r.w); r.u = Math.sign(r.u) * EDGE;
      if (r === this.me && hard > 0.6) this.events.push({ type: 'scrape', hard });
      r.v *= 1 - Math.min(0.2, hard * 0.024); r.w *= -0.3;
    }
    for (const b of this.barriers) {
      if (b.down || b.s <= from - 0.2 || b.s > r.s + 0.2 || Math.abs(r.u - b.u) > b.half + 0.28 || r.h > 0.42) continue;
      b.down = true; b.kick = r.v;
      r.v *= 0.62; r.hurt = 1;
      if (r === this.me) this.events.push({ type: 'barrier' });
    }
    if (!r.finish && r.s >= this.track.finish) { r.finish = Math.max(0.01, this.clock); if (r === this.me) this.events.push({ type: 'finish', place: 1 + this.racers.filter((o) => o !== r && o.finish > 0 && o.finish <= r.finish).length, time: r.finish }); }
  }

  private touch(): void {
    const a = this.racers;
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) {
      const p = a[i], q = a[j], ds = q.s - p.s, du = q.u - p.u;
      if (Math.abs(ds) > 1.3 || Math.abs(du) > 0.8 || Math.abs(p.h - q.h) > 0.8) continue;
      const push = (0.8 - Math.abs(du)) * 0.5, side = du >= 0 ? 1 : -1, hard = Math.abs(p.w - q.w);
      p.u = clamp(p.u - side * push, -EDGE, EDGE); q.u = clamp(q.u + side * push, -EDGE, EDGE);
      const m = (p.w + q.w) / 2; p.w = m - side * (0.5 + hard * 0.25); q.w = m + side * (0.5 + hard * 0.25);
      const mine = p === this.me ? p : q === this.me ? q : null;
      if (mine && mine.bumped <= 0) { mine.bumped = 0.4; mine.v *= 0.985; this.events.push({ type: 'bump', hard: 0.4 + hard * 0.2 }); }
    }
  }
}
