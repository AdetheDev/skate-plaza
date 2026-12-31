import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FALL, SPARE, StormRace, STRIKES, type RaceInput } from '../src/game/storm-race';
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

/** A sensible player: holds a line through bends, tucks on straights, avoids barriers and meteors. */
function robot(r: StormRace, care: number): RaceInput {
  const m = r.me, b = at(track.bend, m.s + 14); let want = Math.max(-3, Math.min(3, -b * 200));
  for (const x of r.barriers) { const d = x.s - m.s; if (!x.down && d > 0 && d < 40 && Math.abs(want - x.u) < 2.4) want = x.u + (want >= x.u ? 1 : -1) * 2.8; }
  for (const x of r.strikes) { const d = x.s - m.s; if (x.t >= 0 && !x.hit && d > 0 && d < 60 && Math.abs(want - x.u) < 2.1) want = x.u + (x.u > 0 ? -1 : 1) * 2.6; }
  const e = want - m.u - m.w * 0.45, near = r.barriers.find((x) => !x.down && x.s - m.s > 0 && x.s - m.s < m.v * 0.3 && Math.abs(x.u - m.u) < 1.6);
  return input({ left: e < -0.5, right: e > 0.5, tuck: care > 0 && Math.abs(b) < 0.012, hop: !!near });
}
const run = (care: number, tune = { speed: 1, turn: 1.04 }, seed = 7) => {
  const r = new StormRace(track, tune, seed); let steps = 0, top = 0, scrapes = 0, bumps = 0;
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

test('meteors give fair warning, always leave a way round, and can be dodged', () => {
  let hits = 0, fell = 0, warned = Infinity, worst = 0;
  for (let seed = 1; seed <= 25; seed++) {
    const r = new StormRace(track, { speed: 1, turn: 1.04 }, seed), seen = new Map<number, number>(); let n = 0, mine = 0;
    for (const x of r.strikes) for (const b of r.barriers) assert.ok(Math.abs(x.s - b.s) > 40, `meteor at ${x.s} by barrier ${b.s}`);
    while (!r.done && n++ < 120 * 240) {
      r.step(1 / 120, robot(r, 1));
      r.strikes.forEach((x, i) => {
        if (x.t >= 0 && !seen.has(i)) { seen.set(i, r.clock); assert.ok(EDGE + Math.abs(x.u) - x.half > 3, 'room on one side'); }
        if (x.t >= 0 && x.s > r.me.s - 0.3 && x.s < r.me.s) { assert.ok(x.landed, 'down before you get there'); warned = Math.min(warned, r.clock - seen.get(i)!); }
      });
      mine += r.events.filter((e) => e.type === 'rock').length; r.events.length = 0;
    }
    assert.ok(r.done); fell += seen.size; hits += mine; worst = Math.max(worst, mine); assert.equal(seen.size, STRIKES);
  }
  console.log('meteors', fell, 'hit', hits, 'worst race', worst, 'shortest warning', warned.toFixed(2), 's');
  assert.ok(warned > (FALL + SPARE) * 0.85, `warning ${warned}`); assert.ok(hits / fell < 0.12, `${hits} of ${fell}`);
});
/** Puts a landed meteor just ahead of a lone rider at speed. */
const meet = (hop: boolean) => {
  const r = new StormRace(track, { speed: 1, turn: 1 }); r.barriers.length = 0; r.strikes.splice(1); r.racers.splice(0, 9);
  for (let i = 0; i < 120 * 12; i++) r.step(1 / 120, input()); r.events.length = 0;
  Object.assign(r.strikes[0], { s: r.me.s + 30, u: r.me.u, t: FALL, landed: true, hit: false });
  const v = r.me.v; let slow = v, rock = false;
  for (let i = 0; i < 240; i++) { const m = r.strikes[0], d = m.s - r.me.s; m.u = r.me.u; r.step(1 / 120, input({ hop: hop && d > 0 && d < r.me.v * 0.4 })); slow = Math.min(slow, r.me.v); rock ||= r.events.some((e) => e.type === 'rock'); r.events.length = 0; }
  return { rock, slow: slow / v };
};
test('riding into a meteor costs you speed, hopping it does not', () => {
  const hit = meet(false), over = meet(true); console.log('hit', hit, 'hop', over);
  assert.ok(hit.rock && hit.slow < 0.6); assert.ok(!over.rock && over.slow > 0.85);
});
