import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { GroundHit, Layout, Profile, Rail, RailKind, Solid, Surface, WallHit } from './types';

/* ------------------------------------------------------------------ *
 *  Dimensions (metres). +Z is towards the lower plaza, -Z is uptown.  *
 * ------------------------------------------------------------------ */
export const DECK_Y = 0.8;
export const STEP_RISE = 0.16;
export const STEP_RUN = 0.38;
export const STAIR_X0 = -3.2;
export const STAIR_X1 = 3.4;
export const DECK_EDGE_Z = -STEP_RUN * 4;
export const BOUNDS = { x0: -15, x1: 15, z0: -26, z1: 24.5 } as const;
export const HANDRAIL_X = 0.75;
export const QP_RADIUS = 2.2;
export const QP_HEIGHT = 1.55;
export const PAVER_BAND = { z0: -17.2, z1: -14.6 } as const;

const quarterRun = (r: number, h: number) => Math.sqrt(r * r - (r - h) * (r - h));
export const QP_RUN = quarterRun(QP_RADIUS, QP_HEIGHT);

const flat = (y: number, z0: number, z1: number): Profile => ({ kind: 'poly', pts: [[z0, y], [z1, y]] });

function box(id: string, x0: number, x1: number, z0: number, z1: number, bottom: number, top: number, surface: Surface, hidden = false): Solid {
  return { id, x0, x1, z0, z1, bottom, profile: flat(top, z0, z1), surface, hidden };
}

function poly(id: string, x0: number, x1: number, pts: [number, number][], bottom: number, surface: Surface): Solid {
  return { id, x0, x1, z0: pts[0][0], z1: pts[pts.length - 1][0], bottom, profile: { kind: 'poly', pts }, surface };
}

function makeRail(id: string, kind: RailKind, friction: number, pts: [number, number, number][]): Rail {
  const points = pts.map((p) => new Vector3(p[0], p[1], p[2]));
  const lengths = [0];
  for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
  return { id, kind, points, lengths, length: lengths[lengths.length - 1], friction };
}

/** The single source of truth for both the renderer and the simulation. */
export function buildLayout(): Layout {
  const B = BOUNDS;
  const solids: Solid[] = [
    box('lower', B.x0, B.x1, DECK_EDGE_Z, B.z1, -0.4, 0, 'concrete'),
    box('upper', B.x0, B.x1, B.z0, DECK_EDGE_Z, -0.4, DECK_Y, 'concrete'),
  ];

  // Five risers: four treads here, the fifth step up is the deck itself.
  for (let i = 0; i < 4; i++) {
    solids.push(box(`step${i}`, STAIR_X0, STAIR_X1, DECK_EDGE_Z, -STEP_RUN * i, -0.2, STEP_RISE * (i + 1), 'stairs'));
  }

  // Banks on both flanks, so there is always a rolling route back up.
  const bank: [number, number][] = [[DECK_EDGE_Z, DECK_Y], [1.35, 0]];
  solids.push(poly('bankL', -10.2, STAIR_X0 - 0.75, bank, -0.2, 'ramp'));
  solids.push(poly('bankR', 9, B.x1, bank, -0.2, 'ramp'));

  // Hubbas flanking the stairs: flat ledge on the deck, then down the set.
  const hubba: [number, number][] = [[-4.4, 1.27], [-1.95, 1.27], [0.2, 0.41]];
  solids.push(poly('hubbaL', STAIR_X0 - 0.75, STAIR_X0, hubba, -0.2, 'ledge'));
  solids.push(poly('hubbaR', STAIR_X1, STAIR_X1 + 0.75, hubba, -0.2, 'ledge'));

  // Street furniture.
  solids.push(box('ledgeUp', -7.4, -6.7, -12.6, -7.4, 0.6, DECK_Y + 0.42, 'ledge'));
  solids.push(box('ledgeLow', 7, 7.7, 5, 10.4, -0.2, 0.42, 'ledge'));
  solids.push(box('pad', -10, -7.4, 6.4, 10.6, -0.2, 0.18, 'ledge'));

  // Two facing quarter pipes with roll-out decks.
  const upFoot = -20.3;
  const loFoot = 18.6;
  solids.push({ id: 'qpUp', x0: -8.5, x1: 9.5, z0: B.z0, z1: upFoot, bottom: 0.6, surface: 'ramp', profile: { kind: 'quarter', baseY: DECK_Y, radius: QP_RADIUS, height: QP_HEIGHT, dir: -1 } });
  solids.push({ id: 'qpLow', x0: -9, x1: 9, z0: loFoot, z1: B.z1, bottom: -0.2, surface: 'ramp', profile: { kind: 'quarter', baseY: 0, radius: QP_RADIUS, height: QP_HEIGHT, dir: 1 } });

  // Perimeter. Drawn as a low wall and fence, collides full height.
  const T = 1;
  solids.push(box('wallW', B.x0 - T, B.x0, B.z0 - T, B.z1 + T, -1, 6, 'wall', true));
  solids.push(box('wallE', B.x1, B.x1 + T, B.z0 - T, B.z1 + T, -1, 6, 'wall', true));
  solids.push(box('wallN', B.x0 - T, B.x1 + T, B.z0 - T, B.z0, -1, 6, 'wall', true));
  solids.push(box('wallS', B.x0 - T, B.x1 + T, B.z1, B.z1 + T, -1, 6, 'wall', true));

  const rails: Rail[] = [
    makeRail('handrail', 'handrail', 0.35, [
      [HANDRAIL_X, 1.44, -2.15],
      [HANDRAIL_X, 1.44, -1.85],
      [HANDRAIL_X, 0.58, 0.2],
      [HANDRAIL_X, 0.58, 0.42],
    ]),
    makeRail('copingUp', 'coping', 0.5, [[-8.5, DECK_Y + QP_HEIGHT + 0.02, upFoot - QP_RUN], [9.5, DECK_Y + QP_HEIGHT + 0.02, upFoot - QP_RUN]]),
    makeRail('copingLow', 'coping', 0.5, [[-9, QP_HEIGHT + 0.02, loFoot + QP_RUN], [9, QP_HEIGHT + 0.02, loFoot + QP_RUN]]),
    makeRail('deckLip', 'ledge', 0.9, [[STAIR_X1 + 0.75, DECK_Y, DECK_EDGE_Z], [9, DECK_Y, DECK_EDGE_Z]]),
  ];
  for (const id of ['hubbaL', 'hubbaR', 'ledgeUp', 'ledgeLow', 'pad']) {
    const s = solids.find((q) => q.id === id)!;
    const pts = s.profile.kind === 'poly' ? s.profile.pts : [];
    for (const x of [s.x0, s.x1]) {
      rails.push(makeRail(`${id}:${x}`, 'ledge', 0.8, pts.map((p) => [x, p[1], p[0]] as [number, number, number])));
    }
  }

  return { solids, rails, bounds: { ...BOUNDS }, zones: [{ x0: B.x0, x1: B.x1, z0: PAVER_BAND.z0, z1: PAVER_BAND.z1, surface: 'brick' }], spawn: { x: -5, y: 0, z: 7.6, heading: -0.02 } };
}

/* ------------------------------------------------------------------ *
 *  Profile sampling                                                   *
 * ------------------------------------------------------------------ */
export function profileHeight(s: Solid, z: number): number {
  const p = s.profile;
  const [e0, e1] = ends(s);
  const zc = z < e0 ? e0 : z > e1 ? e1 : z;
  if (p.kind === 'quarter') {
    const foot = p.dir > 0 ? ends(s)[0] : ends(s)[1];
    const u = (zc - foot) * p.dir;
    if (u <= 0) return p.baseY;
    const run = quarterRun(p.radius, p.height);
    if (u >= run) return p.baseY + p.height;
    return p.baseY + p.radius - Math.sqrt(p.radius * p.radius - u * u);
  }
  const pts = p.pts;
  for (let i = 1; i < pts.length; i++) {
    if (zc <= pts[i][0]) {
      const a = pts[i - 1];
      const b = pts[i];
      const t = b[0] === a[0] ? 0 : (zc - a[0]) / (b[0] - a[0]);
      return a[1] + (b[1] - a[1]) * t;
    }
  }
  return pts[pts.length - 1][1];
}

function profileSlope(s: Solid, z: number): number {
  const p = s.profile;
  if (p.kind === 'quarter') {
    const foot = p.dir > 0 ? ends(s)[0] : ends(s)[1];
    const u = (z - foot) * p.dir;
    if (u <= 0 || u >= quarterRun(p.radius, p.height)) return 0;
    return (p.dir * u) / Math.sqrt(p.radius * p.radius - u * u);
  }
  const pts = p.pts;
  for (let i = 1; i < pts.length; i++) {
    if (z <= pts[i][0]) return (pts[i][1] - pts[i - 1][1]) / Math.max(1e-6, pts[i][0] - pts[i - 1][0]);
  }
  return 0;
}

/** Coordinate the profile is measured along. */
export const along = (s: Solid, x: number, z: number) => (s.axis === 'x' ? x : z);
/** Start and end of the profile along its own axis. */
const ends = (s: Solid): [number, number] => (s.axis === 'x' ? [s.x0, s.x1] : [s.z0, s.z1]);
export const heightAt = (s: Solid, x: number, z: number) => profileHeight(s, along(s, x, z));
/** Lip position of a quarter pipe along its axis. */
export function lipOf(s: Solid): number {
  if (s.profile.kind !== 'quarter') return 0;
  const [a, b] = ends(s);
  return (s.profile.dir > 0 ? a : b) + s.profile.dir * quarterRun(s.profile.radius, s.profile.height);
}

/** True while on the curved part of a quarter pipe. `z` is measured along the profile. */
export function onTransition(s: Solid | null, z: number): boolean {
  if (!s || s.profile.kind !== 'quarter') return false;
  const foot = s.profile.dir > 0 ? ends(s)[0] : ends(s)[1];
  const u = (z - foot) * s.profile.dir;
  return u > 0.02 && u < quarterRun(s.profile.radius, s.profile.height);
}

export function newGroundHit(): GroundHit {
  return { hit: false, y: -Infinity, normal: new Vector3(0, 1, 0), solid: null, surface: 'concrete' };
}

const CELL = 6;
const GROW = 1;

export class ColliderWorld {
  /** Solids and rails bucketed on a coarse grid, so a district costs no more than a plaza. */
  private readonly cells: Solid[][] = [];
  private readonly railCells: Rail[][] = [];
  private readonly ox: number;
  private readonly oz: number;
  private readonly nx: number;
  private readonly nz: number;

  constructor(readonly layout: Layout) {
    const b = layout.bounds;
    this.ox = b.x0 - 6;
    this.oz = b.z0 - 6;
    this.nx = Math.ceil((b.x1 - b.x0 + 12) / CELL);
    this.nz = Math.ceil((b.z1 - b.z0 + 12) / CELL);
    for (let i = 0; i < this.nx * this.nz; i++) { this.cells.push([]); this.railCells.push([]); }
    const put = <T>(to: T[][], what: T, x0: number, x1: number, z0: number, z1: number) => {
      const i0 = Math.max(0, Math.floor((x0 - GROW - this.ox) / CELL)), i1 = Math.min(this.nx - 1, Math.floor((x1 + GROW - this.ox) / CELL));
      const j0 = Math.max(0, Math.floor((z0 - GROW - this.oz) / CELL)), j1 = Math.min(this.nz - 1, Math.floor((z1 + GROW - this.oz) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) to[j * this.nx + i].push(what);
    };
    for (const s of layout.solids) put(this.cells, s, s.x0, s.x1, s.z0, s.z1);
    for (const r of layout.rails) {
      const xs = r.points.map((p) => p.x), zs = r.points.map((p) => p.z);
      put(this.railCells, r, Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs));
    }
  }

  private cell(x: number, z: number): number {
    const i = Math.min(this.nx - 1, Math.max(0, Math.floor((x - this.ox) / CELL))), j = Math.min(this.nz - 1, Math.max(0, Math.floor((z - this.oz) / CELL)));
    return j * this.nx + i;
  }
  solidsNear(x: number, z: number): readonly Solid[] { return this.cells[this.cell(x, z)]; }
  railsNear(x: number, z: number): readonly Rail[] { return this.railCells[this.cell(x, z)]; }

  /** Highest surface under (x, z) that is not above `maxY`. */
  groundAt(x: number, z: number, maxY: number, out: GroundHit): GroundHit {
    out.hit = false;
    out.y = -Infinity;
    out.solid = null;
    const solids = this.solidsNear(x, z);
    for (let i = 0; i < solids.length; i++) {
      const s = solids[i];
      if (x < s.x0 || x > s.x1 || z < s.z0 || z > s.z1) continue;
      const y = heightAt(s, x, z);
      if (y <= maxY && y > out.y) {
        out.y = y;
        out.solid = s;
        out.hit = true;
      }
    }
    if (out.solid) {
      const m = profileSlope(out.solid, along(out.solid, x, z));
      if (out.solid.axis === 'x') out.normal.set(-m, 1, 0).normalize();
      else out.normal.set(0, 1, -m).normalize();
      out.surface = out.solid.surface;
      if (out.surface === 'concrete') for (const q of this.layout.zones ?? []) if (x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1) out.surface = q.surface;
    }
    return out;
  }

  /**
   * Swept vertical capsule against solid sides. Each footprint is grown by the
   * capsule radius and tested as a slab, so no speed can step over it.
   * A face only blocks if its top at the entry point is above the wheels.
   */
  sweepWalls(ax: number, az: number, bx: number, bz: number, feetY: number, radius: number, stepUp: number, out: WallHit, stairUp = 0.08): WallHit {
    out.hit = false;
    out.t = 1;
    out.solid = null;
    const dx = bx - ax;
    const dz = bz - az;
    const solids = this.solidsNear(ax, az);
    for (let i = 0; i < solids.length; i++) {
      const s = solids[i];
      if (s.bottom > feetY + 1.75) continue; // clear headroom
      const step = s.surface === 'stairs' ? Math.min(stepUp, stairUp) : stepUp;
      const x0 = s.x0 - radius, x1 = s.x1 + radius, z0 = s.z0 - radius, z1 = s.z1 + radius;
      if (ax > x0 && ax < x1 && az > z0 && az < z1) {
        // Already overlapping: only a problem if the solid is above us here.
        if (heightAt(s, ax, az) <= feetY + step) continue;
        const l = ax - x0, r = x1 - ax, n = az - z0, f = z1 - az;
        const m = Math.min(l, r, n, f);
        const nx = m === l ? -1 : m === r ? 1 : 0;
        const nz = nx !== 0 ? 0 : m === n ? -1 : 1;
        if (dx * nx + dz * nz < 0) {
          out.hit = true; out.t = 0; out.nx = nx; out.nz = nz; out.solid = s;
        }
        continue;
      }
      let tIn = -Infinity, tOut = Infinity, nx = 0, nz = 0;
      if (Math.abs(dx) < 1e-9) { if (ax <= x0 || ax >= x1) continue; }
      else {
        const t0 = ((dx > 0 ? x0 : x1) - ax) / dx, t1 = ((dx > 0 ? x1 : x0) - ax) / dx;
        if (t0 > tIn) { tIn = t0; nx = dx > 0 ? -1 : 1; nz = 0; }
        if (t1 < tOut) tOut = t1;
      }
      if (Math.abs(dz) < 1e-9) { if (az <= z0 || az >= z1) continue; }
      else {
        const t0 = ((dz > 0 ? z0 : z1) - az) / dz, t1 = ((dz > 0 ? z1 : z0) - az) / dz;
        if (t0 > tIn) { tIn = t0; nx = 0; nz = dz > 0 ? -1 : 1; }
        if (t1 < tOut) tOut = t1;
      }
      if (tIn > tOut || tIn < 0 || tIn >= out.t) continue;
      if (heightAt(s, ax + dx * tIn, az + dz * tIn) <= feetY + step) continue;
      out.hit = true; out.t = tIn; out.nx = nx; out.nz = nz; out.solid = s;
    }
    return out;
  }

  /** Is a sphere at this point inside (or within `pad` of) any solid? */
  blocked(x: number, y: number, z: number, pad: number): boolean {
    const solids = this.solidsNear(x, z);
    for (let i = 0; i < solids.length; i++) {
      const s = solids[i];
      if (y < s.bottom - pad) continue; // under a bridge
      if (x < s.x0 - pad || x > s.x1 + pad || z < s.z0 - pad || z > s.z1 + pad) continue;
      // The steepest height within the pad, so curved faces are respected.
      const a = along(s, x, z);
      const y0 = Math.max(profileHeight(s, a - pad), profileHeight(s, a), profileHeight(s, a + pad));
      if (y < y0 + pad) return true;
    }
    return false;
  }
}

/* ------------------------------------------------------------------ *
 *  Visual extrusion of the very same profile                          *
 * ------------------------------------------------------------------ */
export function profileSamples(s: Solid): { z: number; y: number; ny: number; nz: number }[] {
  const out: { z: number; y: number; ny: number; nz: number }[] = [];
  const push = (z: number, y: number, m: number) => {
    const l = Math.hypot(1, m);
    out.push({ z, y, ny: 1 / l, nz: -m / l });
  };
  if (s.profile.kind === 'quarter') {
    const { dir, radius, height } = s.profile;
    const run = quarterRun(radius, height);
    const foot = dir > 0 ? s.z0 : s.z1;
    const max = Math.acos(1 - height / radius);
    const arc: [number, number, number][] = [];
    for (let i = 0; i <= 36; i++) {
      const a = (max * i) / 36;
      const z = foot + dir * Math.min(run, radius * Math.sin(a));
      arc.push([z, s.profile.baseY + radius * (1 - Math.cos(a)), dir * Math.tan(a)]);
    }
    const top = s.profile.baseY + height;
    const lip = foot + dir * run;
    const back = dir > 0 ? s.z1 : s.z0;
    for (const p of arc) push(p[0], p[1], p[2]);
    push(lip, top, 0);
    push(back, top, 0);
    if (dir < 0) out.reverse();
    return out;
  }
  const pts = s.profile.pts;
  for (let i = 1; i < pts.length; i++) {
    const m = (pts[i][1] - pts[i - 1][1]) / (pts[i][0] - pts[i - 1][0]);
    push(pts[i - 1][0], pts[i - 1][1], m);
    push(pts[i][0], pts[i][1], m);
  }
  return out;
}

/** Extrude a solid to triangles with metre-scaled UVs. */
export function solidGeometry(s: Solid): BufferGeometry {
  if (s.axis === 'x') {
    // Build it running along Z, then swap the two axes (which also flips the winding).
    const g = solidGeometry({ ...s, axis: undefined, x0: s.z0, x1: s.z1, z0: s.x0, z1: s.x1 });
    for (const k of ['position', 'normal']) {
      const a = g.getAttribute(k) as BufferAttribute;
      for (let i = 0; i < a.count; i++) { const x = a.getX(i); a.setX(i, a.getZ(i)); a.setZ(i, x); }
    }
    for (const k of Object.keys(g.attributes)) {
      const a = g.getAttribute(k) as BufferAttribute, n = a.itemSize, r = a.array as Float32Array;
      for (let t = 0; t < a.count; t += 3) for (let c = 0; c < n; c++) { const p = (t + 1) * n + c, q = (t + 2) * n + c, v = r[p]; r[p] = r[q]; r[q] = v; }
    }
    return g;
  }
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const quad = (p: number[][], n: number[][], t: number[][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...p[i]); nor.push(...n[i]); uv.push(...t[i]); }
  };
  const S = profileSamples(s);
  let run = s.z0;
  for (let i = 1; i < S.length; i++) {
    const a = S[i - 1], b = S[i];
    const d = Math.hypot(b.z - a.z, b.y - a.y);
    if (d < 1e-6) continue;
    const na = [0, a.ny, a.nz], nb = [0, b.ny, b.nz];
    quad([[s.x0, b.y, b.z], [s.x1, b.y, b.z], [s.x1, a.y, a.z], [s.x0, a.y, a.z]], [nb, nb, na, na],
      [[s.x0, run + d], [s.x1, run + d], [s.x1, run], [s.x0, run]]);
    run += d;
    const L = [-1, 0, 0], R = [1, 0, 0], bt = s.bottom;
    quad([[s.x0, bt, a.z], [s.x0, bt, b.z], [s.x0, b.y, b.z], [s.x0, a.y, a.z]], [L, L, L, L], [[a.z, bt], [b.z, bt], [b.z, b.y], [a.z, a.y]]);
    quad([[s.x1, bt, b.z], [s.x1, bt, a.z], [s.x1, a.y, a.z], [s.x1, b.y, b.z]], [R, R, R, R], [[b.z, bt], [a.z, bt], [a.z, a.y], [b.z, b.y]]);
  }
  const f = S[S.length - 1], k = S[0], F = [0, 0, 1], K = [0, 0, -1];
  if (f.y > s.bottom + 1e-3) quad([[s.x0, s.bottom, f.z], [s.x1, s.bottom, f.z], [s.x1, f.y, f.z], [s.x0, f.y, f.z]], [F, F, F, F], [[s.x0, s.bottom], [s.x1, s.bottom], [s.x1, f.y], [s.x0, f.y]]);
  if (k.y > s.bottom + 1e-3) quad([[s.x1, s.bottom, k.z], [s.x0, s.bottom, k.z], [s.x0, k.y, k.z], [s.x1, k.y, k.z]], [K, K, K, K], [[s.x1, s.bottom], [s.x0, s.bottom], [s.x0, k.y], [s.x1, k.y]]);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  return g;
}
