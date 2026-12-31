import { Color, Vector3 } from 'three';
import type { Layout, Rail, RailKind, Rect, Solid, Surface } from '../../src/game/types';
import { profileSamples } from '../../src/game/world';
import { readFileSync } from 'node:fs';
import { vehicle, VEHICLES, type VehicleKind } from '../../src/game/vehicles';

interface Grown { b: { p: number[]; n: number[]; u: number[]; i: number[] }; l: { p: number[]; u: number[] } }
const TREES = JSON.parse(readFileSync(new URL('./trees.json', import.meta.url), 'utf8')) as Record<'ash' | 'ash2' | 'aspen' | 'oak', Grown>;
export interface PropAt { id: string; x: number; y: number; z: number; yaw: number; tint?: string; tilt?: number }

type V3 = [number, number, number];
type V2 = [number, number];
let seed = 4242;
export const rnd = (a = 1, b?: number) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + (b - a) * r; };
export const pick = <T,>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];
const lin = (hex: string): V3 => { const c = new Color(hex); return [c.r, c.g, c.b]; };
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V3) => Math.hypot(...a);
const norm = (a: V3): V3 => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** A rectangle of light map, in metres. */
export interface Chart { w: number; h: number; k: number; x: number; y: number }
export interface MeshOut { mat: string; mapped: boolean; pos: number[]; nor: number[]; uv: number[]; col: number[]; lm: number[]; chart: number[]; group: number[] }
export interface FaceOpt { tint?: string; k?: number; uv?: V2[]; chart?: Chart; at?: V2[]; mapped?: boolean; smooth?: V3[]; group?: number; raw?: V3 }

export class Kit {
  readonly meshes = new Map<string, MeshOut>();
  readonly charts: Chart[] = [];
  readonly solids: Solid[] = [];
  readonly rails: Rail[] = [];
  readonly zones: (Rect & { surface: Surface })[] = [];
  /** Scanned models placed by the game, and lamps that light the night version. */
  readonly props: PropAt[] = [];
  readonly lamps: { p: V3; c: V3; w: number; r: number }[] = [];
  private groups = 0;
  private n = 0;
  constructor(readonly bounds: Rect) {}

  private mesh(mat: string, mapped: boolean): MeshOut {
    const k = mat + (mapped ? ':map' : '');
    let m = this.meshes.get(k);
    if (!m) this.meshes.set(k, (m = { mat, mapped, pos: [], nor: [], uv: [], col: [], lm: [], chart: [], group: [] }));
    return m;
  }
  chart(w: number, h: number, k = 1): Chart { const c = { w, h, k, x: 0, y: 0 }; this.charts.push(c); return c; }
  group(): number { return ++this.groups; }

  /** Planar polygon (3 or 4 points), wound to face `n`. Large faces go on the light map, small ones are lit per corner. */
  face(mat: string, p: V3[], n: V3, o: FaceOpt = {}): void {
    const flip = dot(cross(sub(p[1], p[0]), sub(p[2], p[0])), n) < 0;
    const idx = p.map((_, i) => i);
    if (flip) idx.reverse();
    const U = norm(sub(p[1], p[0])), V = norm(cross(n, U));
    const local = p.map((q): V2 => { const d = sub(q, p[0]); return [dot(d, U), dot(d, V)]; });
    const u0 = Math.min(...local.map((q) => q[0])), v0 = Math.min(...local.map((q) => q[1])), w = Math.max(...local.map((q) => q[0])) - u0, h = Math.max(...local.map((q) => q[1])) - v0;
    if (w < 1e-4 || h < 1e-4) return;
    const mapped = o.mapped ?? (o.chart !== undefined || w * h > 2.2);
    const m = this.mesh(mat, mapped), tint = o.raw ?? lin(o.tint ?? '#ffffff');
    const c = mapped ? (o.chart ?? this.chart(w, h, o.k ?? 1)) : null, ci = c ? this.charts.indexOf(c) : -1;
    // Texture coordinates in metres on the dominant plane.
    const a = n.map(Math.abs), top = a[1] >= a[0] && a[1] >= a[2];
    const plane = (q: V3): V2 => (top ? [q[0], q[2]] : a[0] > a[2] ? [q[2], q[1]] : [q[0], q[1]]);
    const g = o.group ?? -1;
    for (let t = 1; t < idx.length - 1; t++) for (const i of [idx[0], idx[t], idx[t + 1]]) {
      m.pos.push(...p[i]); m.nor.push(...(o.smooth ? o.smooth[i] : n)); m.uv.push(...(o.uv ? o.uv[i] : plane(p[i]))); m.col.push(...tint);
      m.lm.push(...(o.at ? o.at[i] : [local[i][0] - u0, local[i][1] - v0])); m.chart.push(ci); m.group.push(g);
    }
  }
  rect(mat: string, o: V3, u: V3, v: V3, n: V3, opt: FaceOpt = {}): void { this.face(mat, [o, add(o, u), add(add(o, u), v), add(o, v)], n, opt); }
  floor(mat: string, x0: number, x1: number, z0: number, z1: number, y: number, o: FaceOpt = {}): void {
    // Split long strips so they pack.
    const step = 44;
    for (let x = x0; x < x1 - 1e-6; x += step) for (let z = z0; z < z1 - 1e-6; z += step) { const a = Math.min(x1, x + step), b = Math.min(z1, z + step); this.rect(mat, [x, y, z], [a - x, 0, 0], [0, 0, b - z], [0, 1, 0], { mapped: true, ...o }); }
  }
  /** Axis-aligned box. `skip` lists faces left out: x- x+ y- y+ z- z+. */
  box(mat: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, o: FaceOpt & { skip?: string } = {}): void {
    const s = o.skip ?? '', w = x1 - x0, h = y1 - y0, d = z1 - z0;
    if (!s.includes('z+')) this.rect(mat, [x0, y0, z1], [w, 0, 0], [0, h, 0], [0, 0, 1], o);
    if (!s.includes('z-')) this.rect(mat, [x0, y0, z0], [w, 0, 0], [0, h, 0], [0, 0, -1], o);
    if (!s.includes('x+')) this.rect(mat, [x1, y0, z0], [0, 0, d], [0, h, 0], [1, 0, 0], o);
    if (!s.includes('x-')) this.rect(mat, [x0, y0, z0], [0, 0, d], [0, h, 0], [-1, 0, 0], o);
    if (!s.includes('y+')) this.rect(mat, [x0, y1, z0], [w, 0, 0], [0, 0, d], [0, 1, 0], o);
    if (!s.includes('y-')) this.rect(mat, [x0, y0, z0], [w, 0, 0], [0, 0, d], [0, -1, 0], o);
  }
  /** Box in a local frame: origin, along-wall axis U, outward axis N. */
  lbox(mat: string, O: V3, U: V3, N: V3, u0: number, u1: number, y0: number, y1: number, n0: number, n1: number, o: FaceOpt & { skip?: string } = {}): void {
    const p = [add(add(O, U, u0), N, n0), add(add(O, U, u1), N, n1)];
    this.box(mat, Math.min(p[0][0], p[1][0]), Math.max(p[0][0], p[1][0]), O[1] + y0, O[1] + y1, Math.min(p[0][2], p[1][2]), Math.max(p[0][2], p[1][2]), o);
  }
  tube(mat: string, pts: V3[], r: number, sides = 8, o: FaceOpt = {}): void {
    let run = 0;
    for (let i = 1; i < pts.length; i++) {
      const d = norm(sub(pts[i], pts[i - 1])), l = len(sub(pts[i], pts[i - 1])), ref: V3 = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const a = norm(cross(d, ref)), b = cross(d, a);
      for (let k = 0; k < sides; k++) {
        const t0 = (k / sides) * 6.28319, t1 = ((k + 1) / sides) * 6.28319;
        const n0: V3 = add([a[0] * Math.cos(t0), a[1] * Math.cos(t0), a[2] * Math.cos(t0)], b, Math.sin(t0)), n1: V3 = add([a[0] * Math.cos(t1), a[1] * Math.cos(t1), a[2] * Math.cos(t1)], b, Math.sin(t1));
        this.face(mat, [add(pts[i - 1], n0, r), add(pts[i], n0, r), add(pts[i], n1, r), add(pts[i - 1], n1, r)], norm(add(n0, n1)), { ...o, mapped: false, smooth: [n0, n0, n1, n1], uv: [[run, t0 * r], [run + l, t0 * r], [run + l, t1 * r], [run, t1 * r]] });
      }
      run += l;
    }
  }
  cylinder(mat: string, x: number, z: number, y0: number, y1: number, r0: number, r1 = r0, sides = 14, o: FaceOpt = {}): void {
    for (let k = 0; k < sides; k++) {
      const t0 = (k / sides) * 6.28319, t1 = ((k + 1) / sides) * 6.28319, n0: V3 = [Math.cos(t0), 0, Math.sin(t0)], n1: V3 = [Math.cos(t1), 0, Math.sin(t1)];
      this.face(mat, [[x + n0[0] * r0, y0, z + n0[2] * r0], [x + n1[0] * r0, y0, z + n1[2] * r0], [x + n1[0] * r1, y1, z + n1[2] * r1], [x + n0[0] * r1, y1, z + n0[2] * r1]], norm(add(n0, n1)), { mapped: false, ...o, smooth: [n0, n1, n1, n0] });
      this.face(mat, [[x, y1, z], [x + n0[0] * r1, y1, z + n0[2] * r1], [x + n1[0] * r1, y1, z + n1[2] * r1]], [0, 1, 0], { ...o, mapped: false });
    }
  }

  /* ------------------------------ things you can skate ------------------------------ */
  collide(s: Omit<Solid, 'id'>): Solid { const q = { id: `s${this.n++}`, ...s }; this.solids.push(q); return q; }
  wall(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): void { this.collide({ x0, x1, z0, z1, bottom: y0, surface: 'wall', hidden: true, profile: { kind: 'poly', pts: [[z0, y1], [z1, y1]] } }); }
  /** Collider and its visible surface, extruded from one profile. */
  solid(mat: string, s: Omit<Solid, 'id'>, o: FaceOpt = {}): Solid {
    const q = this.collide(s), ax = s.axis === 'x';
    const e0 = ax ? s.z0 : s.x0, e1 = ax ? s.z1 : s.x1;
    const P = (e: number, a: number, y: number): V3 => (ax ? [a, y, e] : [e, y, a]);
    const S = profileSamples(ax ? { ...q, axis: undefined, x0: s.z0, x1: s.z1, z0: s.x0, z1: s.x1 } : q);
    let total = 0;
    const run = S.map((p, i) => (total += i ? Math.hypot(p.z - S[i - 1].z, p.y - S[i - 1].y) : 0));
    const top = this.chart(e1 - e0, total, o.k ?? 1);
    const a0 = S[0].z, a1 = S[S.length - 1].z, yMax = Math.max(...S.map((p) => p.y));
    const sides = [this.chart(a1 - a0, yMax - s.bottom, o.k ?? 1), this.chart(a1 - a0, yMax - s.bottom, o.k ?? 1)];
    for (let i = 1; i < S.length; i++) {
      const a = S[i - 1], b = S[i];
      if (run[i] - run[i - 1] < 1e-5) continue;
      const N = (p: { ny: number; nz: number }): V3 => (ax ? [p.nz, p.ny, 0] : [0, p.ny, p.nz]);
      this.face(mat, [P(e0, a.z, a.y), P(e1, a.z, a.y), P(e1, b.z, b.y), P(e0, b.z, b.y)], norm(add(N(a), N(b))), { ...o, chart: top, at: [[0, run[i - 1]], [e1 - e0, run[i - 1]], [e1 - e0, run[i]], [0, run[i]]], smooth: [N(a), N(a), N(b), N(b)], uv: ax ? [[a.z, e0], [a.z, e1], [b.z, e1], [b.z, e0]] : [[e0, run[i - 1] + a0], [e1, run[i - 1] + a0], [e1, run[i] + a0], [e0, run[i] + a0]] });
      if (b.z - a.z < 1e-5) continue;
      for (const [k, e] of [[0, e0], [1, e1]] as const) this.face(mat, [P(e, a.z, s.bottom), P(e, b.z, s.bottom), P(e, b.z, b.y), P(e, a.z, a.y)], ax ? [0, 0, k ? 1 : -1] : [k ? 1 : -1, 0, 0], { ...o, chart: sides[k], at: [[a.z - a0, 0], [b.z - a0, 0], [b.z - a0, b.y - s.bottom], [a.z - a0, a.y - s.bottom]] });
    }
    for (const [p, d] of [[S[0], -1], [S[S.length - 1], 1]] as const) if (p.y > s.bottom + 0.01) this.face(mat, [P(e0, p.z, s.bottom), P(e1, p.z, s.bottom), P(e1, p.z, p.y), P(e0, p.z, p.y)], ax ? [d, 0, 0] : [0, 0, d], { ...o, mapped: true });
    return q;
  }
  block(mat: string, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number, surface: Surface = 'ledge', o: FaceOpt = {}): Solid {
    return this.solid(mat, { x0, x1, z0, z1, bottom: y0, surface, profile: { kind: 'poly', pts: [[z0, y1], [z1, y1]] } }, o);
  }
  /** Ground you ride on: a collider plus a floor face, no sides (kerbs are drawn separately). */
  ground(mat: string, x0: number, x1: number, z0: number, z1: number, y: number, surface: Surface = 'concrete', o: FaceOpt = {}): void {
    this.collide({ x0, x1, z0, z1, bottom: y - 0.6, surface, profile: { kind: 'poly', pts: [[z0, y], [z1, y]] } });
    this.floor(mat, x0, x1, z0, z1, y, o);
  }
  rail(kind: RailKind, pts: V3[], friction = 0.6): void {
    const points = pts.map((p) => new Vector3(...p)), lengths = [0];
    for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
    this.rails.push({ id: `r${this.n++}`, kind, points, lengths, length: lengths[lengths.length - 1], friction });
  }
  /** Skate ledge along its longer side, with worn steel edges you can grind. */
  ledge(mat: string, x0: number, x1: number, z0: number, z1: number, y0: number, h: number, o: FaceOpt = {}): void {
    const y = y0 + h; this.block(mat, x0, x1, z0, z1, y0 - 0.1, y, 'ledge', o);
    const alongX = x1 - x0 > z1 - z0, e = 0.05, r = 0.0035;
    if (alongX) for (const z of [z0, z1]) { this.rail('ledge', [[x0, y, z], [x1, y, z]], 0.8); this.box('darkSteel', x0, x1, y - 0.05, y + r, z === z0 ? z0 - r : z1 - e, z === z0 ? z0 + e : z1 + r, { mapped: false }); }
    else for (const x of [x0, x1]) { this.rail('ledge', [[x, y, z0], [x, y, z1]], 0.8); this.box('darkSteel', x === x0 ? x0 - r : x1 - e, x === x0 ? x0 + e : x1 + r, y - 0.05, y + r, z0, z1, { mapped: false }); }
  }
  /** Round handrail or flat bar, with posts to the ground under it. */
  bar(pts: V3[], posts: V3[], kind: RailKind = 'handrail', mat = 'steel'): void {
    this.rail(kind, pts, 0.35);
    this.tube(mat, pts.map((p): V3 => [p[0], p[1] - 0.026, p[2]]), 0.026, 10);
    for (const [x, y0, z] of posts) {
      let top = pts[0][1];
      for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dz = b[2] - a[2], t = ((x - a[0]) * dx + (z - a[2]) * dz) / Math.max(1e-6, dx * dx + dz * dz); if (t >= -0.01 && t <= 1.01) top = a[1] + (b[1] - a[1]) * t; }
      this.tube(mat, [[x, y0, z], [x, top - 0.03, z]], 0.022, 8);
      this.box('darkSteel', x - 0.07, x + 0.07, y0, y0 + 0.012, z - 0.07, z + 0.07, { mapped: false, skip: 'y-' });
    }
  }
  /** Straight flight. `dir` is the way down: x+ x- z+ z-. The top landing is not included. */
  stairs(mat: string, dir: 'x+' | 'x-' | 'z+' | 'z-', edge: number, a0: number, a1: number, yTop: number, n: number, rise = 0.16, run = 0.36, o: FaceOpt = {}): number {
    const s = dir[1] === '+' ? 1 : -1;
    for (let i = 1; i < n; i++) {
      const near = edge + s * run * (i - 1), far = edge + s * run * i, y = yTop - rise * i, lo = Math.min(near, far), hi = Math.max(near, far), base = yTop - rise * n - 0.05;
      if (dir[0] === 'x') this.block(mat, lo, hi, a0, a1, base, y, 'stairs', o); else this.block(mat, a0, a1, lo, hi, base, y, 'stairs', o);
    }
    return edge + s * run * (n - 1);
  }
  slope(mat: string, dir: 'x+' | 'x-' | 'z+' | 'z-', edge: number, a0: number, a1: number, yTop: number, yBottom: number, length: number, o: FaceOpt = {}): void {
    const s = dir[1] === '+' ? 1 : -1, far = edge + s * length;
    const pts: V2[] = s > 0 ? [[edge, yTop], [far, yBottom]] : [[far, yBottom], [edge, yTop]];
    const lo = Math.min(edge, far), hi = Math.max(edge, far);
    this.solid(mat, dir[0] === 'x' ? { axis: 'x', x0: lo, x1: hi, z0: a0, z1: a1, bottom: yBottom - 0.1, surface: 'ramp', profile: { kind: 'poly', pts } } : { x0: a0, x1: a1, z0: lo, z1: hi, bottom: yBottom - 0.1, surface: 'ramp', profile: { kind: 'poly', pts } }, o);
  }
  /** Quarter pipe. `dir` is the way it rises; `foot` where it leaves the flat. */
  quarter(mat: string, dir: 'x+' | 'x-' | 'z+' | 'z-', foot: number, a0: number, a1: number, y: number, radius: number, height: number, deck: number, o: FaceOpt = {}): void {
    const s = (dir[1] === '+' ? 1 : -1) as 1 | -1, run = Math.sqrt(radius ** 2 - (radius - height) ** 2), back = foot + s * (run + deck), lip = foot + s * run, lo = Math.min(foot, back), hi = Math.max(foot, back);
    const profile = { kind: 'quarter' as const, baseY: y, radius, height, dir: s };
    this.solid(mat, dir[0] === 'x' ? { axis: 'x', x0: lo, x1: hi, z0: a0, z1: a1, bottom: y - 0.1, surface: 'ramp', profile } : { x0: a0, x1: a1, z0: lo, z1: hi, bottom: y - 0.1, surface: 'ramp', profile }, o);
    const P = (a: number): V3 => (dir[0] === 'x' ? [lip, y + height + 0.02, a] : [a, y + height + 0.02, lip]);
    this.rail('coping', [P(a0), P(a1)], 0.5);
    this.tube('steel', [P(a0), P(a1)].map((p): V3 => [p[0], p[1] - 0.022, p[2]]), 0.03, 10);
  }

  /* ------------------------------ street furniture ------------------------------ */
  parked(kind: VehicleKind | 'suv' | 'covered', x: number, z: number, heading: number, paint: string, y = 0): void {
    if (kind === 'sedan' || kind === 'cab' || kind === 'suv' || kind === 'covered') {
      this.prop(kind === 'cab' ? 'cab' : kind, x, z, heading, y, kind === 'suv' ? [4.4, 1.7, 1.95] : kind === 'covered' ? [4.38, 1.4, 1.79] : [4.7, 1.45, 1.95], paint);
      return;
    }
    const c = Math.cos(heading), s = Math.sin(heading), D = VEHICLES[kind];
    for (const p of vehicle(kind, paint)) {
      const hex = `#${new Color(...p.tint).getHexString()}`;
      for (let i = 0; i < p.pos.length; i += 9) {
        const at = (k: number): V3 => [x + p.pos[k] * c + p.pos[k + 2] * s, y + p.pos[k + 1], z - p.pos[k] * s + p.pos[k + 2] * c];
        const nr = (k: number): V3 => [p.nor[k] * c + p.nor[k + 2] * s, p.nor[k + 1], -p.nor[k] * s + p.nor[k + 2] * c];
        const P = [at(i), at(i + 3), at(i + 6)];
        this.face(p.mat, P, norm(cross(sub(P[1], P[0]), sub(P[2], P[0]))), { tint: hex, mapped: false, smooth: [nr(i), nr(i + 3), nr(i + 6)] });
      }
    }
    const hx = Math.abs(c) * D.length / 2 + Math.abs(s) * D.width / 2, hz = Math.abs(s) * D.length / 2 + Math.abs(c) * D.width / 2;
    this.wall(x - hx, x + hx, z - hz, z + hz, y, y + D.height);
  }
  lamp(x: number, y: number, z: number, w = 60, c: V3 = [1, 0.62, 0.3], r = 0.12): void { this.lamps.push({ p: [x, y, z], c, w: w * 2, r }); }
  /** A scanned model. `size` is its footprint (x, height, z) before turning, for collision; leave out for small things. */
  prop(id: string, x: number, z: number, yaw = 0, y = 0.14, size?: V3, tint?: string, tilt = 0): void {
    this.props.push({ id, x, y, z, yaw, tint, tilt: tilt || undefined });
    if (!size) return;
    const c = Math.abs(Math.cos(yaw)), s = Math.abs(Math.sin(yaw)), hx = (c * size[0] + s * size[2]) / 2, hz = (s * size[0] + c * size[2]) / 2;
    this.wall(x - hx, x + hx, z - hz, z + hz, y, y + size[1]);
  }
  /** A grown tree: textured branches, and leaf cards lit one sample per card. */
  tree(x: number, z: number, y: number, sc: number, kind: 'ash' | 'ash2' | 'aspen' | 'oak' = 'ash', tint = '#ffffff'): void {
    const T = TREES[kind], a = rnd(6.283), c = Math.cos(a) * sc, s = Math.sin(a) * sc, at = (p: number[], i: number): V3 => [x + p[i * 3] * c + p[i * 3 + 2] * s, y - 0.05 + p[i * 3 + 1] * sc, z - p[i * 3] * s + p[i * 3 + 2] * c], nr = (p: number[], i: number): V3 => norm([p[i * 3] * c + p[i * 3 + 2] * s, p[i * 3 + 1] * sc, -p[i * 3] * s + p[i * 3 + 2] * c]);
    for (let i = 0; i < T.b.i.length; i += 3) { const [p, q, r] = [T.b.i[i], T.b.i[i + 1], T.b.i[i + 2]], P = [at(T.b.p, p), at(T.b.p, q), at(T.b.p, r)], n = cross(sub(P[1], P[0]), sub(P[2], P[0])); if (len(n) < 1e-9) continue; this.face('bark', P, norm(n), { mapped: false, smooth: [nr(T.b.n, p), nr(T.b.n, q), nr(T.b.n, r)], uv: [p, q, r].map((k): V2 => [T.b.u[k * 2], T.b.u[k * 2 + 1]]) }); }
    // Leaf normals point out from the crown, so the canopy shades as one mass.
    const mid: V3 = [x, y + 4.2 * sc, z], cell = kind === 'aspen' ? [0.5, 0.5] : kind === 'oak' ? [0, 0] : [0, 0.5];
    for (let i = 0; i < T.l.p.length / 12; i++) { const k = i * 4, P = [0, 1, 2, 3].map((j) => at(T.l.p, k + j)), m = P.reduce((q, v) => add(q, v, 0.25), [0, 0, 0] as V3), n = norm(cross(sub(P[1], P[0]), sub(P[2], P[0]))), o = norm(add(norm(sub(m, mid)), [0, 0.35, 0])); const smooth = P.map(() => o); this.face('leaf', P, n, { mapped: false, smooth, group: this.group(), tint, uv: [0, 1, 2, 3].map((j): V2 => [cell[0] + T.l.u[(k + j) * 2] * 0.5, cell[1] + T.l.u[(k + j) * 2 + 1] * 0.5]) }); }
    this.wall(x - 0.16 * sc, x + 0.16 * sc, z - 0.16 * sc, z + 0.16 * sc, y, y + 3 * sc);
  }
  palm(x: number, z: number, y: number, h: number): void {
    const lean = rnd(-0.5, 0.5), top: V3 = [x + lean, y + h, z + rnd(-0.4, 0.4)];
    this.tube('bark', [[x, y, z], [x + lean * 0.25, y + h * 0.4, z], [x + lean * 0.65, y + h * 0.75, z], top], 0.13, 8);
    for (let f = 0; f < 17; f++) {
      const a = (f / 17) * 6.283 + rnd(0.3), up = rnd(0.15, 1.0), L = rnd(2.1, 2.8), d: V3 = [Math.cos(a), 0, Math.sin(a)], side: V3 = [-d[2], 0, d[0]], g = this.group();
      let prev = top;
      for (let i = 1; i <= 9; i++) {
        const t = i / 9, p: V3 = [top[0] + d[0] * L * t, top[1] + up * L * t * 0.9 - 1.75 * t * t * (1.25 - up * 0.3) * L * 0.55, top[2] + d[2] * L * t];
        this.face('foliage', [add(prev, side, 0.018), add(prev, side, -0.018), add(p, side, -0.012), add(p, side, 0.012)], [0, 1, 0], { tint: '#8a8a4a', mapped: false, group: g });
        const w = 0.62 * Math.sin(Math.min(1, t * 1.05 + 0.14) * 2.75);
        for (const s of [-1, 1]) for (const o of [0, 0.25, 0.5, 0.75]) { const b: V3 = [prev[0] + (p[0] - prev[0]) * o, prev[1] + (p[1] - prev[1]) * o, prev[2] + (p[2] - prev[2]) * o], e = add(add(b, side, s * w), d, 0.22); e[1] -= w * 0.62; this.face('foliage', [b, add(b, d, 0.055), e, add(e, d, -0.012)], norm([side[0] * s * 0.6, 1, side[2] * s * 0.6]), { tint: pick(['#4f6b2c', '#5d7a33', '#6c8238']), mapped: false, group: g }); }
        prev = p;
      }
    }
    this.wall(x - 0.18, x + 0.18, z - 0.18, z + 0.18, y, y + 4);
  }
  /** A wire that sags between two points. */
  wire(a: V3, b: V3, sag: number, r = 0.012): void { const n = 8; this.tube('iron', Array.from({ length: n + 1 }, (_, i): V3 => { const t = i / n; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - sag * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t]; }), r, 3); }
  /** A window with a room behind it. Size and a random number travel in the colour, for the interior shader. */
  pane(O: V3, U: V3, w: number, h: number, N: V3, shop = false): void {
    const c = new Color(w / 8, h / 8, (shop ? 0.5 : 0) + rnd(0.02, 0.48));
    const p: V3[] = [O, add(O, U, w), add(add(O, U, w), [0, 1, 0], h), add(O, [0, 1, 0], h)];
    this.face('glass', p, N, { mapped: false, uv: [[0, 0], [w, 0], [w, h], [0, h]], raw: [c.r, c.g, c.b] });
  }
  /** Picture from the sign atlas, slot by index. */
  sign(slot: number, O: V3, U: V3, w: number, h: number, N: V3, tint = '#ffffff'): void {
    const c = slot % 4, r = Math.floor(slot / 4), u0 = c / 4 + 0.002, u1 = (c + 1) / 4 - 0.002, v1 = 1 - r / 8 - 0.004, v0 = 1 - (r + 1) / 8 + 0.004;
    this.face('sign', [O, add(O, U, w), add(add(O, U, w), [0, 1, 0], h), add(O, [0, 1, 0], h)], N, { mapped: false, tint, uv: [[u0, v0], [u1, v0], [u1, v1], [u0, v1]] });
  }

  layout(spawn: Layout['spawn']): Layout {
    const B = this.bounds;
    for (const [a, b, c, d] of [[B.x0 - 2, B.x0, B.z0 - 2, B.z1 + 2], [B.x1, B.x1 + 2, B.z0 - 2, B.z1 + 2], [B.x0 - 2, B.x1 + 2, B.z0 - 2, B.z0], [B.x0 - 2, B.x1 + 2, B.z1, B.z1 + 2]]) this.wall(a, b, c, d, -2, 12);
    return { solids: this.solids, rails: this.rails, bounds: B, zones: this.zones, spawn, props: this.props };
  }
}

/** Shelf-pack every chart into a square. Returns metres per atlas side. */
export function pack(charts: Chart[], pad = 0.35): number {
  const items = charts.map((c, i) => ({ i, w: c.w * c.k + pad, h: c.h * c.k + pad, turn: false }));
  for (const it of items) if (it.h > it.w) { [it.w, it.h] = [it.h, it.w]; it.turn = true; }
  items.sort((a, b) => b.h - a.h);
  let side = Math.sqrt(items.reduce((s, q) => s + q.w * q.h, 0)) * 1.02;
  for (;;) {
    let x = 0, y = 0, row = 0, ok = true;
    for (const q of items) { if (x + q.w > side) { x = 0; y += row; row = 0; } if (q.w > side || y + q.h > side) { ok = false; break; } const c = charts[q.i] as Chart & { turn?: boolean }; c.x = x + pad / 2; c.y = y + pad / 2; c.turn = q.turn; x += q.w; row = Math.max(row, q.h); }
    if (ok) return side;
    side *= 1.015;
  }
}
