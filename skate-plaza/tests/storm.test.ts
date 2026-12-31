import assert from 'node:assert/strict';
import { test } from 'node:test';
import { StormRace, type RaceInput } from '../src/game/storm-race';
import { at, buildTrack, EDGE, HALF } from '../src/game/storm-track';

const track = buildTrack();
const input = (o: Partial<RaceInput> = {}): RaceInput => ({ left: false, right: false, tuck: false, brake: false, hop: false, ...o });

test('the road stays above the water and clears itself where it crosses', () => {
  let low = Infinity, tight = 0;
  for (let i = 0; i <= track.length; i++) { assert.ok(Number.isFinite(track.x[i] + track.y[i] + track.z[i])); low = Math.min(low, track.y[i]); tight = Math.max(tight, Math.abs(track.bend[i])); }
  let clear = Infinity;
  for (let i = 0; i < track.length; i += 4) for (let j = i + 70; j < track.length; j += 4) if (Math.hypot(track.x[i] - track.x[j], track.z[i] - track.z[j]) < HALF * 2 + 4) clear = Math.min(clear, track.y[i] - track.y[j]);
  console.log('length', track.length, 'lowest', low.toFixed(1), 'tightest radius', (1 / tight).toFixed(0), 'clearance', clear.toFixed(1), 'end', track.x[track.finish].toFixed(0), track.z[track.finish].toFixed(0));
  assert.ok(low > 2 && low < 9, `lowest ${low}`); assert.ok(1 / tight > 45); assert.ok(clear > 14, `clearance ${clear}`);
});

/** A sensible player: holds a line through bends, tucks on straights, avoids barriers. */
function robot(r: StormRace, care: number): RaceInput {
  const m = r.me, b = at(track.bend, m.s + 14); let want = Math.max(-3, Math.min(3, -b * 200));
  for (const x of r.barriers) { const d = x.s - m.s; if (!x.down && d > 0 && d < 40 && Math.abs(want - x.u) < 2.4) want = x.u + (want >= x.u ? 1 : -1) * 2.8; }
  const e = want - m.u - m.w * 0.45, near = r.barriers.find((x) => !x.down && x.s - m.s > 0 && x.s - m.s < m.v * 0.3 && Math.abs(x.u - m.u) < 1.6);
  return input({ left: e < -0.5, right: e > 0.5, tuck: care > 0 && Math.abs(b) < 0.012, hop: !!near });
}
const run = (care: number, tune = { speed: 1, turn: 1.04 }) => {
  const r = new StormRace(track, tune); let steps = 0, top = 0, scrapes = 0, bumps = 0;
  while (!r.done && steps++ < 120 * 240) { r.step(1 / 120, robot(r, care)); top = Math.max(top, r.me.v); for (const e of r.events) { if (e.type === 'scrape') scrapes++; if (e.type === 'bump') bumps++; } r.events.length = 0; assert.ok(Math.abs(r.me.u) <= EDGE + 1e-3); }
  return { r, time: r.me.finish, place: r.place, top, scrapes, bumps };
};
test('a careful rider finishes well, a lazy one does not', () => {
  const good = run(1), lazy = run(0);
  console.log('good', good.time.toFixed(1), 's place', good.place, 'top', (good.top * 3.6).toFixed(0), 'km/h scrapes', good.scrapes, 'bumps', good.bumps, '| lazy', lazy.time.toFixed(1), 'place', lazy.place);
  assert.ok(good.time > 70 && good.time < 120); assert.ok(good.place <= 3, `place ${good.place}`); assert.ok(lazy.place > good.place + 2, `lazy ${lazy.place}`); assert.ok(good.scrapes < 12);
});
test('without steering the kerbs keep you on the road, and you still finish', () => {
  const r = new StormRace(track, { speed: 1, turn: 1 }); let n = 0;
  while (!r.done && n++ < 120 * 300) { r.step(1 / 120, input()); r.events.length = 0; assert.ok(Math.abs(r.me.u) <= EDGE + 1e-3 && Number.isFinite(r.me.s)); }
  console.log('hands off', r.me.finish.toFixed(1), 'place', r.place); assert.ok(r.done); assert.ok(r.place >= 8);
});
