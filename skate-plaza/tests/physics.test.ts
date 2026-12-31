import { SkatePhysics, STEP } from '../src/game/physics';
import { BOUNDS, buildLayout, profileHeight } from '../src/game/world';
import { Vector3 } from 'three';
import { ChaseCamera } from '../src/game/camera';
import { TrickSystem } from '../src/game/tricks';
import type { GameEvent, InputState, PressAction } from '../src/game/types';

let failed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (!ok) failed++;
  console.log(`${ok ? 'pass' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
const blank = (): InputState => ({ push: false, brake: false, left: false, right: false, spinLeft: false, spinRight: false, jump: false, run: false, pressed: new Set<PressAction>() });

type Script = (t: number, p: SkatePhysics, i: InputState) => void;
function run(seconds: number, setup: (p: SkatePhysics) => void, script: Script) {
  const p = new SkatePhysics(buildLayout());
  setup(p);
  const input = blank();
  const log: GameEvent[] = [];
  let maxY = 0;
  for (let k = 0; k < seconds / STEP; k++) {
    script(k * STEP, p, input);
    p.step(input);
    log.push(...p.events);
    p.events.length = 0;
    maxY = Math.max(maxY, p.pos.y);
  }
  return { p, log, maxY, has: (t: GameEvent['type']) => log.some((e) => e.type === t) };
}
const place = (x: number, y: number, z: number, vx: number, vy: number, vz: number, air = false) => (p: SkatePhysics) => {
  p.pos.set(x, y, z);
  p.vel.set(vx, vy, vz);
  p.fwd.set(vx, 0, vz).normalize();
  p.world.groundAt(x, z, y + 0.2, p.ground);
  if (air) p.mode = 'air';
};
/** Hold jump from t0 to t1. */
const hop = (t: number, i: InputState, t0: number, t1: number) => {
  if (!i.jump && t >= t0 && t < t1) { i.jump = true; i.pressed.add('jump'); }
  if (i.jump && t >= t1) i.jump = false;
};
const once = (t: number, at: number, i: InputState, a: PressAction) => { if (Math.abs(t - at) < STEP / 2) i.pressed.add(a); };

/* ---- core feel ---- */
{
  const r = run(4, () => {}, (_, __, i) => { i.push = true; });
  check('pushing from spawn reaches speed and climbs the bank', r.p.pos.y > 0.7 && !r.has('bail'), `v=${r.p.speed.toFixed(1)} y=${r.p.pos.y.toFixed(2)} z=${r.p.pos.z.toFixed(1)}`);
}
{
  const r = run(2.5, place(5, 0, 12, 0, 0, -5), (t, _, i) => hop(t, i, 0.1, 0.8));
  check('a charged ollie clears 0.8 m and lands', r.maxY > 0.8 && r.p.tricks.score + r.p.tricks.points >= 100 && !r.has('bail'), `peak=${r.maxY.toFixed(2)} trick=${r.p.tricks.label}`);
}
{
  const r = run(1.8, place(5, 0, 14, 0, 0, -4), (t, _, i) => { hop(t, i, 0.1, 0.6); once(t, 0.65, i, 'kickflip'); });
  check('kickflip lands and is named', /Kickflip/.test(r.p.tricks.label) && !r.has('bail'), r.p.tricks.label);
}
{
  const r = run(1.9, place(5, 0, 14, 0, 0, -4), (t, _, i) => { hop(t, i, 0.1, 0.8); i.spinLeft = t > 0.8 && t < 1.38; });
  check('180 lands riding fakie', r.p.stance === 'fakie' && !r.has('bail'), `${r.p.tricks.label}, ${r.p.stance}`);
}
{
  const r = run(1.7, place(5, 0, 14, 0, 0, -4), (t, _, i) => { hop(t, i, 0.1, 0.4); i.brake = t > 0.6; if (Math.abs(t - 0.6) < STEP / 2) i.pressed.add('brake'); i.left = r0(i, 'l'); });
  function r0(_: InputState, __: string) { return false; }
  check('holding S through a landing starts a manual', /Manual/.test(r.p.tricks.label), r.p.tricks.label);
}
{
  const r = run(6, place(0, 0.8, -12, 0, 0, -8), () => {});
  const back = r.p.tricks.score + r.p.tricks.points;
  check('quarter pipe sends you up and back in without a bail', r.maxY > 2.6 && r.p.pos.z > -20 && !r.has('bail'), `peak=${r.maxY.toFixed(2)} z=${r.p.pos.z.toFixed(1)} pts=${back}`);
}
{
  const speeds: number[] = [];
  let was = 0;
  const r = run(26, place(-1, 0.8, -8, 0, 0, -6), (_, p, i) => {
    i.push = p.ground.solid?.profile.kind === 'quarter';
    if (Math.sign(p.vel.z) !== was && Math.abs(p.vel.z) > 1) { was = Math.sign(p.vel.z); }
    if (p.mode === 'ground' && p.pos.z < -19.9 && p.pos.z > -20.2) speeds.push(p.speed);
  });
  check('pumping builds speed', speeds.length > 2 && Math.max(...speeds) > speeds[0] + 0.5, `${speeds[0]?.toFixed(1)} -> ${Math.max(...speeds).toFixed(1)}`);
  void r;
}
/* ---- grinds ---- */
{
  const r = run(1.1, place(0.75, 1.7, -3.2, 0, 0.6, 5, true), () => {});
  const g = r.log.find((e) => e.type === 'grindStart');
  check('dropping onto the handrail locks a 50-50', g?.type === 'grindStart' && g.kind === '50-50', JSON.stringify(g));
}
{
  const r = run(1.1, (p) => { place(0.75, 1.7, -3.2, 0, 0.6, 5, true)(p); p.fwd.set(1, 0, 0); }, () => {});
  const g = r.log.find((e) => e.type === 'grindStart');
  check('a sideways board is a boardslide', g?.type === 'grindStart' && g.kind === 'Boardslide');
}
{
  const r = run(2.6, place(7, 0, 14, 0, 0, -5.5), (t, p, i) => {
    hop(t, i, 0.1, 0.55);
    if (p.mode === 'grind') { i.left = p.balance > 0.05; i.right = p.balance < -0.05; } else i.left = i.right = false;
  });
  check('ollie onto the low ledge, grind it, roll away', r.has('grindStart') && r.has('grindEnd') && !r.has('bail'), r.p.tricks.label);
}
{
  const r = run(5, place(0.75, 1.7, -3.2, 0, 0.6, 5, true), () => {});
  check('handrail grind rides out at the bottom', r.has('grindEnd') && !r.has('bail'), `z=${r.p.pos.z.toFixed(1)}`);
}
/* ---- edge case 1: tunnelling ---- */
{
  let missed = 0, n = 0;
  for (let vy = -4; vy >= -30; vy -= 2) for (let k = 0; k < 6; k++) {
    n++;
    const r = run(0.7, place(0.75 + (k - 2.5) * 0.03, 3 + k * 0.013, -1.6, 0, vy, 3, true), () => {});
    if (!r.has('grindStart')) missed++;
  }
  check('fast drops never pass through the 5 cm handrail', missed === 0, `${n - missed}/${n} caught`);
}
{
  let bad = 0, n = 0;
  const L = buildLayout();
  const qp = L.solids.find((s) => s.id === 'qpLow')!;
  for (let vz = 4; vz <= 40; vz += 4) for (let vy = -30; vy <= 0; vy += 6) {
    n++;
    const p = new SkatePhysics(L);
    place(1, 3.2, 17, 0, vy, vz, true)(p);
    const i = blank();
    for (let k = 0; k < 90; k++) {
      p.step(i);
      if (p.pos.x > qp.x0 && p.pos.x < qp.x1 && p.pos.z > qp.z0 && p.pos.z < qp.z1 && p.pos.y < profileHeight(qp, p.pos.z) - 0.02) { bad++; break; }
      if (p.pos.z > BOUNDS.z1 + 0.01) { bad++; break; }
    }
  }
  check('no path sinks into a quarter pipe or leaves the plaza, up to 50 m/s', bad === 0, `${n - bad}/${n}`);
}
/* ---- edge case 2: landing mid-flip ---- */
{
  let wrong = 0;
  for (let deg = 0; deg <= 720; deg += 5) {
    const t = new TrickSystem();
    t.roll = (deg * Math.PI) / 180;
    const d = Math.min(deg % 360, 360 - (deg % 360));
    if (t.boardUnderFeet() !== d <= 24) wrong++;
  }
  check('only near-round flips count as under your feet', wrong === 0);
  const low = run(1.3, place(5, 0, 14, 0, 0, -4), (t, _, i) => { hop(t, i, 0.05, 0.2); once(t, 0.62, i, 'kickflip'); });
  check('flipping too late bails instead of scoring', low.has('bail') && low.p.tricks.score === 0);
}
/* ---- soak ---- */
{
  const p = new SkatePhysics(buildLayout());
  const i = blank();
  let seed = 7, bad = '', bails = 0, grinds = 0, lands = 0, stuck = 0, worstStuck = 0;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const acts: PressAction[] = ['kickflip', 'heelflip', 'shuvit', 'fsShuvit'];
  for (let k = 0; k < 120 * 60 * 20 && !bad; k++) {
    if (k % 24 === 0) {
      i.push = rnd() < 0.75; i.left = rnd() < 0.22; i.right = !i.left && rnd() < 0.22; i.brake = rnd() < 0.08;
      i.spinLeft = rnd() < 0.15; i.spinRight = !i.spinLeft && rnd() < 0.15;
      const j = rnd() < 0.4; if (j && !i.jump) i.pressed.add('jump'); i.jump = j;
      if (rnd() < 0.12) i.pressed.add(acts[Math.floor(rnd() * 4)]);
    }
    p.step(i);
    for (const e of p.events) { if (e.type === 'bail') bails++; if (e.type === 'grindStart') grinds++; if (e.type === 'land') lands++; }
    p.events.length = 0;
    stuck = p.mode === 'air' && p.speed < 0.3 ? stuck + 1 : 0; worstStuck = Math.max(worstStuck, stuck);
    const v = [p.pos.x, p.pos.y, p.pos.z, p.vel.x, p.vel.y, p.vel.z, p.fwd.x, p.up.y];
    if (v.some((q) => !Number.isFinite(q))) bad = `NaN at ${k}`;
    if (p.pos.x < BOUNDS.x0 - 0.05 || p.pos.x > BOUNDS.x1 + 0.05 || p.pos.z < BOUNDS.z0 - 0.05 || p.pos.z > BOUNDS.z1 + 0.05 || p.pos.y < -0.1 || p.pos.y > 7) bad = `escaped at ${k}: ${p.pos.toArray().map((q) => q.toFixed(2))}`;
  }
  check('20 simulated minutes of random input stay sane', !bad && worstStuck < 60, bad || `${lands} landings, ${grinds} grinds, ${bails} bails, stuck ${worstStuck}`);
}
/* ---- edge case 3: camera clipping ---- */
{
  const p = new SkatePhysics(buildLayout());
  const cam = new ChaseCamera(p.world);
  const focus = new Vector3();
  const i = blank();
  let seed = 99, chaseIn = 0, orbitIn = 0, frames = 0;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  cam.startPlay();
  for (let k = 0; k < 60 * 60 * 8; k++) {
    if (k % 20 === 0) { i.push = rnd() < 0.85; i.left = rnd() < 0.35; i.right = !i.left && rnd() < 0.35; const j = rnd() < 0.3; if (j && !i.jump) i.pressed.add('jump'); i.jump = j; }
    p.step(i); p.step(i); p.events.length = 0;
    focus.copy(p.pos).addScaledVector(p.up, 0.95);
    // Every so often, open Photo Mode and swing the lens right round.
    const photo = k % 600 > 540;
    if (k % 600 === 541) cam.beginOrbit(focus);
    if (photo) { cam.drag(60, rnd() * 60 - 34); cam.zoom(rnd() * 160 - 40); }
    cam.update(1 / 60, photo ? 'photo' : 'playing', p, focus);
    frames++;
    const c = cam.camera.position;
    if (p.world.blocked(c.x, c.y, c.z, 0.07)) { if (photo) orbitIn++; else chaseIn++; }
  }
  check('chase camera never enters a wall, ramp or ledge', chaseIn === 0, `${chaseIn}/${frames} frames`);
  check('Photo Mode never enters a wall, ramp or ledge', orbitIn === 0, `${orbitIn}/${frames} frames`);
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
