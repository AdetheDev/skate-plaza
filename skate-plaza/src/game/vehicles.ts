import { Color, Vector3 } from 'three';

/** Flat triangle soup with a material name and tint per part. Shared by the light bake (parked) and the game (moving). */
export interface Part { mat: string; tint: [number, number, number]; pos: number[]; nor: number[] }
export type VehicleKind = 'danfo' | 'cab' | 'sedan' | 'van' | 'keke';
export const VEHICLES: Record<VehicleKind, { length: number; width: number; height: number; wheels: [number, number][]; wheel: number }> = {
  danfo: { length: 4.7, width: 1.78, height: 2.0, wheels: [[1.42, 0.74], [-1.3, 0.74]], wheel: 0.33 },
  van: { length: 5.3, width: 1.95, height: 2.35, wheels: [[1.6, 0.82], [-1.55, 0.82]], wheel: 0.36 },
  cab: { length: 5.0, width: 1.86, height: 1.46, wheels: [[1.48, 0.77], [-1.42, 0.77]], wheel: 0.33 },
  sedan: { length: 4.55, width: 1.78, height: 1.44, wheels: [[1.35, 0.74], [-1.3, 0.74]], wheel: 0.32 },
  keke: { length: 2.65, width: 1.3, height: 1.75, wheels: [[-0.78, 0.55]], wheel: 0.22 },
};
type V3 = [number, number, number];
const rgb = (hex: string): V3 => { const c = new Color(hex); return [c.r, c.g, c.b]; };

class Mesher {
  readonly parts = new Map<string, Part>();
  private part(mat: string, hex: string): Part {
    const k = mat + hex;
    let p = this.parts.get(k);
    if (!p) this.parts.set(k, (p = { mat, tint: rgb(hex), pos: [], nor: [] }));
    return p;
  }
  tri(mat: string, hex: string, a: V3, b: V3, c: V3, n?: [V3, V3, V3]): void {
    const p = this.part(mat, hex);
    const u = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).cross(new Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]));
    if (u.lengthSq() < 1e-12) return;
    u.normalize();
    p.pos.push(...a, ...b, ...c);
    if (n) p.nor.push(...n[0], ...n[1], ...n[2]); else for (let i = 0; i < 3; i++) p.nor.push(u.x, u.y, u.z);
  }
  quad(mat: string, hex: string, a: V3, b: V3, c: V3, d: V3): void { this.tri(mat, hex, a, b, c); this.tri(mat, hex, a, c, d); }
  box(mat: string, hex: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
    const v = (i: number): V3 => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0];
    for (const f of [[4, 5, 7, 6], [1, 0, 2, 3], [5, 1, 3, 7], [0, 4, 6, 2], [6, 7, 3, 2], [0, 1, 5, 4]]) this.quad(mat, hex, v(f[0]), v(f[1]), v(f[2]), v(f[3]));
  }
  /** Skin a grid of points with smooth normals. */
  skin(mat: string, hex: string, rows: V3[][], pick?: (i: number, j: number) => [string, string] | null): void {
    const R = rows.length, C = rows[0].length;
    const nor: V3[][] = rows.map((r, i) => r.map((_, j) => {
      const a = rows[Math.min(R - 1, i + 1)][j], b = rows[Math.max(0, i - 1)][j], c = r[Math.min(C - 1, j + 1)], d = r[Math.max(0, j - 1)];
      const n = new Vector3(a[0] - b[0], a[1] - b[1], a[2] - b[2]).cross(new Vector3(c[0] - d[0], c[1] - d[1], c[2] - d[2])).normalize();
      return [n.x, n.y, n.z];
    }));
    for (let i = 0; i < R - 1; i++) for (let j = 0; j < C - 1; j++) {
      const k = pick ? pick(i, j) : ([mat, hex] as [string, string]);
      if (!k) continue;
      const a = rows[i][j], b = rows[i][j + 1], c = rows[i + 1][j + 1], d = rows[i + 1][j];
      this.tri(k[0], k[1], a, c, b, [nor[i][j], nor[i + 1][j + 1], nor[i][j + 1]]);
      this.tri(k[0], k[1], a, d, c, [nor[i][j], nor[i + 1][j], nor[i + 1][j + 1]]);
    }
  }
}

function wheel(m: Mesher, cx: number, cy: number, z: number, r: number, side: number): void {
  const w = 0.19, n = 20, prof: [number, number, string, string][] = [[r * 0.97, -w / 2, 'rubber', '#15140f'], [r, -w / 4, 'rubber', '#15140f'], [r, w / 4, 'rubber', '#15140f'], [r * 0.97, w / 2, 'rubber', '#15140f'], [r * 0.7, w / 2 + 0.005, 'rubber', '#1c1b17'], [r * 0.62, w / 2 - 0.035, 'steel', '#b9b6ae'], [r * 0.25, w / 2 - 0.01, 'steel', '#b9b6ae'], [0.001, w / 2 - 0.005, 'steel', '#8f8c84']];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * 6.28319, a1 = ((i + 1) / n) * 6.28319;
    for (let k = 1; k < prof.length; k++) {
      const [r0, z0] = prof[k - 1], [r1, z1, mat, hex] = prof[k];
      const P = (rr: number, zz: number, a: number): V3 => [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, z + zz * side];
      const q: [V3, V3, V3, V3] = [P(r0, z0, a0), P(r0, z0, a1), P(r1, z1, a1), P(r1, z1, a0)];
      if (side > 0) m.quad(mat, hex, ...q); else m.quad(mat, hex, q[3], q[2], q[1], q[0]);
    }
  }
}

/** Nose along +X, wheels on y = 0. */
export function vehicle(kind: VehicleKind, paint: string, withWheels = true): Part[] {
  const m = new Mesher(), D = VEHICLES[kind], L = D.length / 2, W = D.width / 2;
  // Stations along the body: x, half width, sill, belt line, roof height (or null for bonnet/boot), roof half width.
  type S = [number, number, number, number, number | null, number];
  const st: Record<VehicleKind, S[]> = {
    danfo: [[-L, 0.8, 0.42, 1.12, 1.72, 0.7], [-L + 0.1, 0.87, 0.34, 1.16, 1.92, 0.76], [-1.4, W, 0.3, 1.17, 1.98, 0.78], [0, W, 0.3, 1.16, 2.0, 0.79], [1.2, W, 0.3, 1.14, 1.97, 0.78], [1.75, 0.88, 0.32, 1.12, 1.86, 0.75], [2.12, 0.86, 0.36, 1.1, 1.5, 0.76], [L - 0.06, 0.82, 0.42, 1.03, 1.1, 0.78], [L, 0.76, 0.5, 0.92, 0.94, 0.72]],
    van: [[-L, 0.9, 0.46, 1.3, 2.05, 0.82], [-L + 0.08, 0.96, 0.38, 1.32, 2.28, 0.87], [-1.4, W, 0.34, 1.33, 2.34, 0.88], [0.4, W, 0.34, 1.32, 2.35, 0.88], [1.25, W, 0.34, 1.3, 2.26, 0.86], [1.9, 0.94, 0.36, 1.24, 1.7, 0.84], [2.12, 0.93, 0.38, 1.19, 1.3, 0.88], [L - 0.1, 0.88, 0.44, 1.0, 1.06, 0.82], [L, 0.8, 0.52, 0.86, 0.9, 0.74]],
    cab: [[-L, 0.78, 0.46, 0.8, null, 0], [-L + 0.12, 0.88, 0.34, 0.93, null, 0], [-1.7, W, 0.28, 0.96, null, 0], [-1.42, W, 0.28, 0.96, 1.0, 0.74], [-0.95, W, 0.27, 0.95, 1.4, 0.62], [-0.2, W, 0.27, 0.94, 1.46, 0.63], [0.35, W, 0.27, 0.93, 1.41, 0.63], [0.98, W, 0.27, 0.92, 0.97, 0.76], [1.5, W, 0.28, 0.88, null, 0], [L - 0.14, 0.86, 0.32, 0.78, null, 0], [L, 0.78, 0.44, 0.66, null, 0]],
    sedan: [[-L, 0.74, 0.5, 0.86, null, 0], [-L + 0.1, 0.84, 0.36, 0.98, null, 0], [-1.6, W, 0.28, 1.0, null, 0], [-1.45, W, 0.28, 1.0, 1.04, 0.7], [-0.8, W, 0.26, 0.97, 1.41, 0.6], [-0.1, W, 0.26, 0.95, 1.44, 0.61], [0.35, W, 0.26, 0.93, 1.36, 0.61], [1.05, W, 0.26, 0.9, 0.94, 0.73], [1.4, 0.88, 0.27, 0.85, null, 0], [L - 0.14, 0.8, 0.32, 0.74, null, 0], [L, 0.7, 0.44, 0.62, null, 0]],
    keke: [[-L, 0.58, 0.4, 0.82, 1.5, 0.52], [-L + 0.06, 0.63, 0.34, 0.86, 1.68, 0.55], [-0.4, W, 0.3, 0.84, 1.75, 0.56], [0.3, 0.6, 0.3, 0.8, 1.73, 0.54], [0.72, 0.5, 0.32, 0.86, 1.5, 0.46], [1.0, 0.36, 0.36, 0.92, 1.05, 0.34], [L, 0.2, 0.46, 0.74, 0.78, 0.18]],
  };
  const tall = kind === 'danfo' || kind === 'van' || kind === 'keke';
  const S = st[kind], dark = '#14130f';
  // Smooth the stations so panels curve instead of facet.
  const fine: S[] = [];
  for (let i = 0; i < S.length - 1; i++) {
    const n = 4;
    for (let k = 0; k < n; k++) {
      const t = k / n, a = S[i], b = S[i + 1], p = S[Math.max(0, i - 1)], q = S[Math.min(S.length - 1, i + 2)];
      const cr = (u: number, v: number, w: number, z: number) => { const T = 0.32; return v + (t * T * (w - u)) + t * t * (2 * T * u + (T - 3) * v + (3 - 2 * T) * w - T * z) + t * t * t * (-T * u + (2 - T) * v + (T - 2) * w + T * z); };
      const hasRoof = a[4] !== null && b[4] !== null;
      fine.push([a[0] + (b[0] - a[0]) * t, cr(p[1], a[1], b[1], q[1]), cr(p[2], a[2], b[2], q[2]), cr(p[3], a[3], b[3], q[3]), hasRoof ? cr(p[4] ?? a[4]!, a[4]!, b[4]!, q[4] ?? b[4]!) : t === 0 ? a[4] : null, a[5] + (b[5] - a[5]) * t]);
    }
  }
  fine.push(S[S.length - 1]);
  // Lower body: sill to shoulder on both sides, then across the deck.
  const lower = fine.map(([x, w, s, b]) => {
    const row: V3[] = [];
    const H = b - s, half: [number, number][] = kind === 'danfo' ? [[w * 0.9, s], [w * 0.985, s + 0.05], [w, s + H * 0.36], [w, s + H * 0.6], [w, s + H * 0.665], [w, s + H * 0.69], [w * 0.999, s + H * 0.73], [w * 0.998, s + H * 0.755], [w * 0.985, s + H * 0.9], [w * 0.965, b - 0.02], [w * 0.93, b], [w * 0.5, b], [0, b]] : [[w * 0.9, s], [w * 0.985, s + 0.05], [w, s + (b - s) * 0.4], [w * 0.995, s + (b - s) * 0.72], [w * 0.965, b - 0.03], [w * 0.92, b], [w * 0.5, b + (tall ? 0 : 0.025)], [0, b + (tall ? 0 : 0.035)]];
    for (const [z, y] of half) row.push([x, y, z]);
    for (const [z, y] of half.slice(0, -1).reverse()) row.push([x, y, -z]);
    return row;
  });
  const last = lower[0].length - 2;
  const arch = (i: number, j: number) => { const x = (lower[i][0][0] + lower[i + 1][0][0]) / 2; const y = (lower[i][j][1] + lower[i][j + 1][1]) / 2; return D.wheels.some(([wx]) => Math.hypot(x - wx, y - D.wheel) < D.wheel + 0.075) && Math.min(j, last - j) < (kind === 'danfo' ? 5 : 3); };
  const stripe = kind === 'danfo';
  m.skin('carpaint', paint, lower, (i, j) => (arch(i, j) && kind !== 'danfo' && kind !== 'van' ? ['carpaint', dark] : stripe && (Math.min(j, last - j) === 4 || Math.min(j, last - j) === 6) ? ['carpaint', '#151411'] : ['carpaint', paint]));
  // Cabin: glass with pillars, and a roof.
  const cab = fine.filter((f) => f[4] !== null);
  const upper = cab.map(([x, w, , b, r, rw]) => {
    const row: V3[] = [], y1 = r!;
    for (const [z, y] of [[w * 0.92, b], [w * 0.9 + (rw - w * 0.9) * 0.12, b + (y1 - b) * 0.12], [w * 0.9 + (rw - w * 0.9) * 0.86, b + (y1 - b) * 0.84], [rw * 0.96, y1 - 0.02], [rw * 0.6, y1 + 0.02], [0, y1 + 0.03]] as [number, number][]) row.push([x, y, z]);
    return [...row, ...row.slice(0, -1).reverse().map(([a, y, z]) => [a, y, -z] as V3)];
  });
  const n = cab.length, x0 = cab[0][0], x1 = cab[n - 1][0];
  const pillars = tall ? (kind === 'keke' ? [-0.95, 0.55] : [-2.2, -1.25, -0.1, 0.95, 1.45]) : kind === 'cab' ? [-0.98, -0.12, 0.62] : [-0.85, -0.1, 0.6];
  m.skin('carglass', '#ffffff', upper, (i, j) => {
    const x = (upper[i][0][0] + upper[i + 1][0][0]) / 2;
    const side = j === 1 || j === 8, slope = Math.abs(upper[i + 1][5][1] - upper[i][5][1]) / Math.max(0.01, upper[i + 1][0][0] - upper[i][0][0]);
    const screen = slope > (tall ? 1.05 : 0.45) && j >= 3 && j <= 6;
    const post = pillars.some((p) => Math.abs(x - p) < (tall ? 0.09 : 0.07)) || x - x0 < 0.12 || x1 - x < 0.1;
    if (kind === 'keke' && side && x > -0.95 && x < 0.55) return null;
    if (screen) return j === 3 || j === 6 ? (slope > 0.45 ? ['carglass', '#ffffff'] : ['carpaint', paint]) : ['carglass', '#ffffff'];
    if (side && !post) return ['carglass', '#ffffff'];
    return ['carpaint', kind === 'keke' && j > 2 && j < 7 ? '#1d2a1f' : paint];
  });
  // End caps.
  for (const [row, dir] of [[lower[0], -1], [lower[lower.length - 1], 1]] as const) {
    const c: V3 = [row[0][0], (row[0][1] + row[(row.length - 1) / 2][1]) / 2, 0];
    for (let j = 0; j < row.length - 1; j++) if (dir > 0) m.tri('carpaint', paint, c, row[j + 1], row[j]); else m.tri('carpaint', paint, c, row[j], row[j + 1]);
    const e = row[row.length - 1]; if (dir > 0) m.tri('carpaint', paint, c, row[0], e); else m.tri('carpaint', paint, c, e, row[0]);
  }
  if (tall) { const r = upper[0], c: V3 = [r[0][0], (r[0][1] + r[5][1]) / 2, 0]; for (let j = 0; j < r.length - 1; j++) m.tri('carpaint', paint, c, r[j], r[j + 1]); m.tri('carpaint', paint, c, r[r.length - 1], r[0]);
    const y0 = r[0][1] + 0.07, y1 = r[5][1] - 0.13, z = r[3][2] - 0.08, x = r[0][0] - 0.006; m.quad('carglass', '#ffffff', [x, y0, -z], [x, y0, z], [x, y1, z * 0.97], [x, y1, -z * 0.97]);
    // Dark wheel arches, as half discs just proud of the panel.
    if (kind !== 'keke') for (const [wx] of D.wheels) for (const sd of [-1, 1]) { const R = D.wheel + 0.07, n = 18, zz = sd * (W + 0.004); for (let i = 0; i < n; i++) { const a = Math.PI * (i / n), b2 = Math.PI * ((i + 1) / n), C: V3 = [wx, D.wheel, zz], A: V3 = [wx + Math.cos(a) * R, D.wheel + Math.sin(a) * R, zz], B: V3 = [wx + Math.cos(b2) * R, D.wheel + Math.sin(b2) * R, zz]; if (sd > 0) m.tri('carpaint', dark, C, A, B); else m.tri('carpaint', dark, C, B, A); } } }
  // Underside, lamps, bumpers, plates, mirrors.
  m.box('carpaint', dark, -L + 0.2, L - 0.25, D.wheel * 0.72, 0.42, -W * 0.82, W * 0.82);
  const f = S[S.length - 1], b = S[0], fy = (f[2] + f[3]) / 2 + 0.05, by = (b[2] + b[3]) / 2 + 0.08;
  if (kind !== 'keke') {
    for (const z of [-1, 1]) {
      if (kind !== 'danfo') m.box('lens', '#fff4dc', L - 0.05, L + 0.012, fy - 0.02, fy + 0.13, z * f[1] * 0.78 - 0.12, z * f[1] * 0.78 + 0.12);
      m.box('carpaint', '#6d120d', -L - 0.012, -L + 0.05, by - 0.06, by + 0.12, z * b[1] * 0.84 - 0.09, z * b[1] * 0.84 + 0.09);
      const mx = tall ? 1.72 : 0.72;
      m.box('carpaint', kind === 'cab' ? paint : dark, mx, mx + 0.1, (tall ? 1.24 : 0.98), (tall ? 1.42 : 1.09), z * (W + 0.05) - 0.07, z * (W + 0.05) + 0.07);
    }
    for (const [x, s] of [[L, 1], [-L, -1]] as const) m.box(kind === 'cab' ? 'steel' : 'carpaint', kind === 'cab' ? '#b5b1a8' : '#24221e', s > 0 ? x - 0.12 : x - 0.05, s > 0 ? x + 0.05 : x + 0.12, 0.36, 0.5, -W * 0.93, W * 0.93);
    if (kind !== 'danfo') m.box('carpaint', '#181713', L - 0.03, L + 0.008, fy - 0.03, fy + 0.1, -f[1] * 0.5, f[1] * 0.5);
    m.box('carpaint', '#d9d3c2', -L - 0.06, -L - 0.045, 0.52, 0.64, -0.24, 0.24);
  } else {
    m.box('carpaint', '#2a2119', -0.95, -0.35, 0.42, 0.62, -0.52, 0.52); m.box('carpaint', '#2a2119', -1.02, -0.9, 0.6, 1.1, -0.52, 0.52);
    m.box('carpaint', '#2a2119', 0.1, 0.4, 0.5, 0.66, -0.24, 0.24);
    for (const x of [-0.93, 0.5]) for (const z of [-0.55, 0.55]) m.box('iron', '#ffffff', x - 0.015, x + 0.015, 0.8, 1.7, z - 0.015, z + 0.015);
    if (withWheels) wheel(m, 0.95, D.wheel, 0, D.wheel, 1);
  }
  if (kind === 'cab') { m.box('carpaint', '#e8e2d2', -0.42, -0.24, 1.49, 1.63, -0.32, 0.32); }
  if (kind === 'danfo') {
    // Dark grille with round lamps, pale bumpers, seams, handles and window frames, after photographs of the real buses.
    m.box('carpaint', '#141310', L - 0.05, L + 0.012, 0.74, 0.9, -0.74, 0.74);
    for (const z of [-0.6, 0.6]) { const n = 18; for (let i = 0; i < n; i++) { const a = (i / n) * 6.28319, b2 = ((i + 1) / n) * 6.28319, R = 0.083; m.tri('lens', '#fff4dc', [L + 0.03, 0.82, z], [L + 0.018, 0.82 + Math.sin(a) * R, z - Math.cos(a) * R], [L + 0.018, 0.82 + Math.sin(b2) * R, z - Math.cos(b2) * R]); } }
    for (const [x, d] of [[L + 0.03, 1], [-L - 0.03, -1]] as const) { m.box('carpaint', '#cfcabd', x - 0.05, x + 0.05, 0.44, 0.56, -W * 0.97, W * 0.97); m.box('carpaint', '#e6e0d0', x + d * 0.05 - 0.006, x + d * 0.05 + 0.006, 0.6, 0.71, -0.24, 0.24); }
    for (const z of [-1, 1]) { for (const x of [0.92, -0.2, -1.3]) m.box('carpaint', '#2a2115', x - 0.006, x + 0.006, 0.42, 1.14, z * (W + 0.001) - 0.004, z * (W + 0.001) + 0.004); for (const x of [0.75, -0.05]) m.box('carpaint', '#1a1814', x - 0.07, x + 0.07, 0.96, 0.99, z * (W + 0.015) - 0.015, z * (W + 0.015) + 0.015); m.box('iron', '#ffffff', -1.25, 0.9, 1.985, 2.0, z * 0.785 - 0.02, z * 0.785 + 0.02); }
    m.box('carpaint', '#1a1814', 1.98, 2.0, 1.5, 1.515, -0.55, 0.55);
  }
  if (kind === 'danfo') for (const z of [-0.6, 0.6]) { m.box('iron', '#ffffff', -1.9, 0.9, 2.08, 2.1, z - 0.012, z + 0.012); for (const x of [-1.9, -0.5, 0.88]) m.box('iron', '#ffffff', x, x + 0.02, 1.98, 2.1, z - 0.012, z + 0.012); }
  if (withWheels) for (const [x, z] of D.wheels) for (const s of [-1, 1]) wheel(m, x, D.wheel, (z + (kind === 'danfo' || kind === 'van' ? 0.05 : 0)) * s, D.wheel, s);
  return [...m.parts.values()];
}
