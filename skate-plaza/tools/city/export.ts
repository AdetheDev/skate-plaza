/** Builds a city and writes geometry for the light bake plus the layout the game's physics uses. */
import { writeFileSync } from 'node:fs';
import { pack } from './kit';
import { lagos } from './lagos';
import { newyork } from './newyork';

const [, , id, out] = process.argv;
const { kit, layout } = { lagos, newyork }[id as 'lagos' | 'newyork']();
const side = pack(kit.charts);
const chunks: Buffer[] = []; let at = 0;
const put = (a: Float32Array | Int32Array) => { const o = at; const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); chunks.push(b); at += b.length; return o; };
const head = [...kit.meshes.values()].map((m) => {
  const lm = new Float32Array(m.lm.length);
  if (m.mapped) for (let i = 0; i < m.chart.length; i++) { const c = kit.charts[m.chart[i]] as (typeof kit.charts)[0] & { turn?: boolean }, u = m.lm[i * 2] * c.k, v = m.lm[i * 2 + 1] * c.k; lm[i * 2] = (c.x + (c.turn ? v : u)) / side; lm[i * 2 + 1] = (c.y + (c.turn ? u : v)) / side; }
  return { mat: m.mat, mapped: m.mapped, count: m.pos.length / 3, pos: put(new Float32Array(m.pos)), nor: put(new Float32Array(m.nor)), uv: put(new Float32Array(m.uv)), col: put(new Float32Array(m.col)), lm: put(lm), group: put(new Int32Array(m.group)) };
});
writeFileSync(`${out}/${id}.bin`, Buffer.concat(chunks)); writeFileSync(`${out}/${id}.head.json`, JSON.stringify({ side, meshes: head, lamps: kit.lamps }));
// The physics layout, trimmed to what the game needs.
const r = (n: number) => Math.round(n * 1e4) / 1e4;
writeFileSync(`${out}/${id}.layout.json`, JSON.stringify({ bounds: layout.bounds, spawn: layout.spawn, zones: layout.zones, props: layout.props, solids: layout.solids.map((s) => ({ ...s, x0: r(s.x0), x1: r(s.x1), z0: r(s.z0), z1: r(s.z1), bottom: r(s.bottom) })), rails: layout.rails.map((q) => ({ id: q.id, kind: q.kind, friction: q.friction, points: q.points.map((p) => [r(p.x), r(p.y), r(p.z)]) })) }));
console.log(id, 'atlas', side.toFixed(1), 'm', 'charts', kit.charts.length, 'solids', layout.solids.length, 'rails', layout.rails.length);
for (const h of head) console.log(' ', h.mat, h.mapped ? 'map' : 'vert', h.count / 3);
