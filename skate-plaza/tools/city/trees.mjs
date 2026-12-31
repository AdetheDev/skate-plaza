/** Grows street trees with EZ-Tree (MIT, Daniel Greenheck) and stores branches plus leaf cards for the city kit. */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const stub = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : stub()), set: () => true, apply: () => stub() });
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {} }) }; globalThis.window ??= globalThis; globalThis.self ??= globalThis; void stub;
const [, , lib, out] = process.argv;
const { Tree } = await import(pathToFileURL(lib).href);
const make = (preset, height, tweak = {}) => {
  const t = new Tree(); t.loadPreset(preset); const o = t.options;
  o.seed = tweak.seed ?? o.seed; if (tweak.leaves) o.leaves.count = tweak.leaves; if (tweak.size) o.leaves.size *= tweak.size; if (tweak.force !== undefined) o.branch.force.strength = tweak.force; if (tweak.angle) o.branch.angle[1] = tweak.angle;
  o.branch.sections = { 0: 8, 1: 5, 2: 3, 3: 2 }; o.branch.segments = { 0: 9, 1: 5, 2: 3, 3: 3 };
  t.generate();
  const grab = (m) => { const g = m.geometry, a = (n) => Array.from(g.getAttribute(n).array); return { p: a('position'), n: a('normal'), u: a('uv'), i: Array.from(g.index.array) }; };
  const b = grab(t.branchesMesh), l = grab(t.leavesMesh); let top = 0; for (let i = 1; i < l.p.length; i += 3) top = Math.max(top, l.p[i]);
  const k = height / top, r = (v, d) => v.map((x) => Math.round(x * d) / d);
  console.log(preset, 'branch tris', b.i.length / 3, 'leaf quads', l.p.length / 12);
  return { b: { p: r(b.p.map((v) => v * k), 1e4), n: r(b.n, 1e3), u: r(b.u, 1e4), i: b.i }, l: { p: r(l.p.map((v) => v * k), 1e4), u: r(l.u, 1e3) } };
};
writeFileSync(out, JSON.stringify({ ash: make('Ash Medium', 7.4, { leaves: 9, size: 1.25 }), ash2: make('Ash Medium', 6.6, { seed: 5121, leaves: 9, size: 1.25 }), aspen: make('Aspen Medium', 7.0, { leaves: 9, size: 1.2 }), oak: make('Oak Medium', 6.8, { leaves: 9, size: 1.25, angle: 72, force: 0.0 }) }));
