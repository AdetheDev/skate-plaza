import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { Director, nextMission } from '../src/game/director';
import { SkatePhysics } from '../src/game/physics';
import { MISSIONS, NPCS } from '../src/game/story';
import { ColliderWorld, newGroundHit } from '../src/game/world';
import type { Layout, Rail } from '../src/game/types';

function layout(id: string): Layout {
  const L = JSON.parse(readFileSync(`public/assets/${id}/layout.json`, 'utf8'));
  L.rails = L.rails.map((r: { points: number[][] } & Omit<Rail, 'points'>) => { const points = r.points.map((p) => new Vector3(p[0], p[1], p[2])), lengths = [0]; for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1])); return { ...r, points, lengths, length: lengths[lengths.length - 1] }; });
  return L;
}
const worlds = { lagos: layout('lagos'), newyork: layout('newyork') } as Record<string, Layout>;
/** Can a person stand here: on the ground, not inside anything? */
function standable(w: ColliderWorld, x: number, z: number): boolean { const g = w.groundAt(x, z, 3.2, newGroundHit()); return g.hit && g.y < 2.6 && !w.blocked(x, g.y + 0.9, z, 0.2); }

test('every person stands somewhere sensible', () => {
  for (const n of NPCS) { const w = new ColliderWorld(worlds[n.world]); assert.ok(standable(w, n.x, n.z), `${n.name} is stuck at ${n.x}, ${n.z}`); }
});
test('every objective can be reached and has something to skate', () => {
  for (const m of MISSIONS) {
    const L = worlds[m.world], w = new ColliderWorld(L);
    assert.ok(NPCS.some((n) => n.id === m.giver && n.world === m.world), m.id);
    for (const s of m.steps) {
      const pts = s.do === 'route' ? s.gates : s.do === 'collect' ? s.at : 'at' in s && s.at ? [s.at] : [];
      for (const [x, z] of pts) {
        assert.ok(x > L.bounds.x0 && x < L.bounds.x1 && z > L.bounds.z0 && z < L.bounds.z1, `${m.id}: ${x}, ${z} is outside`);
        if (s.do === 'route' || s.do === 'collect' || s.do === 'go') assert.ok(standable(w, x, z), `${m.id}: ${s.text}: blocked at ${x}, ${z}`);
      }
      if (s.do === 'grind') assert.ok(L.rails.some((r) => (!s.on || r.kind === s.on) && (!s.at || r.points.some((p) => Math.hypot(p.x - s.at![0], p.z - s.at![1]) < (s.r ?? 12)))), `${m.id}: nothing to grind for "${s.text}"`);
    }
  }
});
test('missions run in order and finish', () => {
  for (const world of ['lagos', 'newyork']) {
    const done: string[] = [], p = new SkatePhysics(worlds[world]), d = new Director(() => 0); let finished = '';
    d.onDone = (m) => { finished = m.id; done.push(m.id); };
    for (let k = 0; k < 5; k++) {
      const m = nextMission(world, done)!; d.start(m, p); let guard = 0;
      while (d.mission && guard++ < 400) {
        const s = d.step!, at = 'at' in s && s.do !== 'collect' ? s.at : undefined;
        if (s.do === 'go') p.pos.set(s.at[0], 0, s.at[1]);
        else if (s.do === 'route') p.pos.set(s.gates[Math.min(guardIndex(d), s.gates.length - 1)][0], 0, s.gates[Math.min(guardIndex(d), s.gates.length - 1)][1]);
        else if (s.do === 'collect') { const t = d.target(p)!; p.pos.set(t.x, 0, t.z); }
        else {
          if (at) p.pos.set(at[0], 0, at[1]);
          if (s.do === 'trick') { (p.tricks as unknown as { add(n: string, v: number, b: boolean): void }).add(s.want === 'ollie' ? 'Ollie' : 'Kickflip', 100, false); }
          if (s.do === 'combo') p.tricks.score += s.points;
          if (s.do === 'grind') { d.event({ type: 'grindStart', kind: '50-50', rail: s.on ?? 'ledge' }, p); d.update(0.5, p); d.event({ type: 'grindEnd' }, p); p.mode = 'ground'; }
        }
        d.update(1 / 60, p);
      }
      assert.equal(finished, m.id);
    }
    assert.equal(nextMission(world, done), null);
  }
  function guardIndex(d: Director): number { return Number((d.objective()?.progress ?? '0').split(' ')[0]); }
});
test('delivery routes allow enough time at a normal pace', () => {
  for (const m of MISSIONS) for (const s of m.steps) if (s.do === 'route') { let d = 0; for (let i = 1; i < s.gates.length; i++) d += Math.hypot(s.gates[i][0] - s.gates[i - 1][0], s.gates[i][1] - s.gates[i - 1][1]); const v = d / s.seconds; assert.ok(v < 3.2, `${m.id} needs ${v.toFixed(1)} m/s`); console.log(m.id, d.toFixed(0), 'm', v.toFixed(1), 'm/s'); }
});

test('a rider can actually get onto every rail the story asks for', () => {
  const want: [string, 'handrail' | 'ledge', [number, number], number][] = MISSIONS.flatMap((m) => m.steps.flatMap((s) => (s.do === 'grind' ? [[m.world, s.on ?? 'ledge', s.at ?? [0, 0], s.r ?? 12] as [string, 'handrail' | 'ledge', [number, number], number]] : [])));
  for (const [world, kind, at, r] of want) {
    const L = worlds[world], rails = L.rails.filter((q) => q.kind === kind && q.points.some((p) => Math.hypot(p.x - at[0], p.z - at[1]) < r)); let ok = 0;
    for (const rail of rails) {
      let got = false;
      for (const rev of [false, true]) for (const v of [4.2, 5.4, 6.6]) for (const lead of [0.4, 0.9, 1.5, 2.2]) for (const side of [0, -0.16, 0.16, -0.3, 0.3]) {
        if (got) continue;
        const a = rev ? rail.points[rail.points.length - 1] : rail.points[0], b = rev ? rail.points[rail.points.length - 2] : rail.points[1], c = rev ? rail.points[Math.max(0, rail.points.length - 3)] : rail.points[Math.min(2, rail.points.length - 1)], dx = c.x - a.x, dz = c.z - a.z, d = Math.hypot(dx, dz), ux = dx / d, uz = dz / d; void b;
        const p = new SkatePhysics(L), i = { push: false, brake: false, left: false, right: false, spinLeft: false, spinRight: false, jump: false, run: false, pressed: new Set<never>() } as unknown as Parameters<SkatePhysics['step']>[0];
        const run = 4.2, x = a.x - ux * run - uz * side, z = a.z - uz * run + ux * side;
        if (!standable(p.world, x, z)) continue;
        p.place(x, z, Math.atan2(-ux, -uz)); p.vel.set(ux * v, 0, uz * v); i.jump = true; i.pressed.add('jump' as never);
        for (let k = 0; k < 260; k++) { const left = (a.x - p.pos.x) * ux + (a.z - p.pos.z) * uz; if (left < lead) i.jump = false; p.step(i); if (p.mode === 'grind') { got = true; break; } if (p.mode === 'bail') break; }
      }
      if (got) ok++;
    }
    console.log(world, kind, at.join(), `${ok} of ${rails.length}`);
    assert.ok(ok > 0, `${world}: no reachable ${kind} near ${at}`);
  }
});
