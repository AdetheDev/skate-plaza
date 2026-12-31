import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Vector3 } from 'three';
import { SkatePhysics } from '../src/game/physics';
import type { InputState, Layout, Rail } from '../src/game/types';

const input = (o: Partial<InputState> = {}): InputState => ({ push: false, brake: false, left: false, right: false, spinLeft: false, spinRight: false, jump: false, run: false, pressed: new Set(), ...o });
function layout(id: string): Layout {
  const L = JSON.parse(readFileSync(process.env.CITY_DIR ? `${process.env.CITY_DIR}/${id}.layout.json` : `public/assets/${id}/layout.json`, 'utf8'));
  L.rails = L.rails.map((r: { points: number[][] } & Omit<Rail, 'points'>) => {
    const points = r.points.map((p) => new Vector3(p[0], p[1], p[2])), lengths = [0];
    for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
    return { ...r, points, lengths, length: lengths[lengths.length - 1] };
  });
  return L;
}
for (const id of ['lagos', 'newyork']) {
  test(`${id}: random riding never leaves the district, sinks or breaks`, () => {
    const L = layout(id), p = new SkatePhysics(L), i = input(); let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let modes = new Set<string>(), far = 0, bails = 0;
    for (let s = 0; s < 120 * 240; s++) {
      if (s % 90 === 0) { i.push = rnd() < 0.7; i.left = rnd() < 0.3; i.right = !i.left && rnd() < 0.3; i.jump = rnd() < 0.35; if (rnd() < 0.3) i.pressed.add('push'); if (rnd() < 0.1) i.pressed.add('kickflip'); if (rnd() < 0.05) i.pressed.add('walk'); }
      p.step(i); i.pressed.clear();
      for (const e of p.events) if (e.type === 'bail') bails++;
      p.events.length = 0; modes.add(p.mode); far = Math.max(far, Math.hypot(p.pos.x - L.spawn.x, p.pos.z - L.spawn.z));
      assert.ok(Number.isFinite(p.pos.x + p.pos.y + p.pos.z), 'finite'); assert.ok(p.pos.y > -0.2, `sank at ${p.pos.toArray()}`);
      assert.ok(p.pos.x > L.bounds.x0 - 0.5 && p.pos.x < L.bounds.x1 + 0.5 && p.pos.z > L.bounds.z0 - 0.5 && p.pos.z < L.bounds.z1 + 0.5, `left at ${p.pos.toArray()}`);
    }
    console.log(id, [...modes].join(), 'furthest', far.toFixed(0), 'bails', bails);
    assert.ok(far > 25, `only got ${far} m`);
  });
}
