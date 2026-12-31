import { Kit, pick, rnd, type Chart } from './kit';
type V3 = [number, number, number];
export type Side = 'x+' | 'x-' | 'z+' | 'z-';
export interface Spec {
  x0: number; x1: number; z0: number; z1: number; y: number; floors: number;
  wall: 'brick' | 'plaster'; tint: string; trim: string;
  /** Sides that face a street get windows, shops and dressing; the rest stay blank. */
  front: Side[]; look: 'tenement' | 'brownstone' | 'loft' | 'lagos' | 'office';
  shops?: number[]; escape?: Side; fh?: number;
}
const FRAME = (b: Spec, s: Side): { O: V3; U: V3; N: V3; w: number } => {
  const { x0, x1, z0, z1, y } = b;
  if (s === 'x+') return { O: [x1, y, z0], U: [0, 0, 1], N: [1, 0, 0], w: z1 - z0 };
  if (s === 'x-') return { O: [x0, y, z0], U: [0, 0, 1], N: [-1, 0, 0], w: z1 - z0 };
  if (s === 'z+') return { O: [x0, y, z1], U: [1, 0, 0], N: [0, 0, 1], w: x1 - x0 };
  return { O: [x0, y, z0], U: [1, 0, 0], N: [0, 0, -1], w: x1 - x0 };
};
/** Text runs left to right for someone facing the wall. */
const reads = (s: Side) => (s === 'x-' || s === 'z+' ? 1 : -1);

export function building(k: Kit, b: Spec): void {
  const lagos = b.look === 'lagos', fh = b.fh ?? (lagos ? 3.05 : b.look === 'loft' ? 3.9 : 3.25), gh = b.look === 'brownstone' ? 1.5 : lagos ? 3.1 : 3.9;
  const H = gh + (b.look === 'brownstone' ? b.floors * fh : (b.floors - 1) * fh) + 0.7;
  k.wall(b.x0, b.x1, b.z0, b.z1, b.y - 0.3, b.y + Math.min(H, 14));
  // Roof and parapet.
  k.floor(lagos ? 'plaster' : 'road', b.x0, b.x1, b.z0, b.z1, b.y + H, { k: 0.12, tint: lagos ? '#a39a8c' : '#8c8780' });
  for (const s of ['x+', 'x-', 'z+', 'z-'] as Side[]) {
    const f = FRAME(b, s), ch = k.chart(f.w, H + 0.45, b.front.includes(s) ? 0.42 : 0.16);
    if (b.front.includes(s)) front(k, b, s, f, ch, H, fh, gh);
    else k.rect(b.wall, f.O, [f.U[0] * f.w, 0, f.U[2] * f.w], [0, H + 0.45, 0], f.N, { tint: b.tint, chart: ch, at: [[0, 0], [f.w, 0], [f.w, H + 0.45], [0, H + 0.45]] });
    k.lbox(b.wall, f.O, f.U, f.N, 0, f.w, H, H + 0.45, -0.25, 0, { tint: b.tint, mapped: false, skip: 'y-' });
  }
  dressRoof(k, b, H);
}

function front(k: Kit, b: Spec, s: Side, f: ReturnType<typeof FRAME>, ch: Chart, H: number, fh: number, gh: number): void {
  const lagos = b.look === 'lagos', { O, U, N, w } = f;
  const at = (u: number, y: number, n = 0): V3 => [O[0] + U[0] * u + N[0] * n, O[1] + y, O[2] + U[2] * u + N[2] * n];
  const patch = (u0: number, u1: number, y0: number, y1: number, tint = b.tint, mat: string = b.wall) => { if (u1 - u0 > 0.01 && y1 - y0 > 0.01) k.rect(mat, at(u0, y0), [U[0] * (u1 - u0), 0, U[2] * (u1 - u0)], [0, y1 - y0, 0], N, { tint, chart: ch, at: [[u0, y0], [u1, y0], [u1, y1], [u0, y1]] }); };
  const bx = (mat: string, u0: number, u1: number, y0: number, y1: number, n0: number, n1: number, tint?: string, skip?: string) => k.lbox(mat, O, U, N, u0, u1, y0, y1, n0, n1, { tint, skip, mapped: false });
  const reveal = (u0: number, u1: number, y0: number, y1: number, d: number, tint = b.tint) => {
    const o = { tint, mapped: false }, v = (y: number): V3 => [0, y, 0], n: V3 = [-N[0] * d, 0, -N[2] * d], a = (q: number): V3 => [U[0] * q, 0, U[2] * q];
    k.rect(b.wall, at(u0, y0), n, v(y1 - y0), [U[0], 0, U[2]], o); k.rect(b.wall, at(u1, y0), n, v(y1 - y0), [-U[0], 0, -U[2]], o);
    k.rect(b.wall, at(u0, y0), a(u1 - u0), n, [0, 1, 0], o); k.rect(b.wall, at(u0, y1), a(u1 - u0), n, [0, -1, 0], o);
  };
  const glass = (u0: number, u1: number, y0: number, y1: number, d: number, shop = false) => k.pane(at(u0, y0, -d), [U[0], 0, U[2]], u1 - u0, y1 - y0, N, shop);
  const window_ = (u0: number, u1: number, y0: number, y1: number) => {
    const d = lagos ? 0.14 : 0.2, m = (u0 + u1) / 2, fr = lagos ? '#5f5648' : b.look === 'loft' ? '#2a2c2b' : '#d8d2c4';
    reveal(u0, u1, y0, y1, d);
    glass(u0, u1, y0, y1, d);
    bx('paint', u0, u0 + 0.05, y0, y1, -d, -d + 0.045, fr); bx('paint', u1 - 0.05, u1, y0, y1, -d, -d + 0.045, fr); bx('paint', u0, u1, y0, y0 + 0.05, -d, -d + 0.045, fr); bx('paint', u0, u1, y1 - 0.05, y1, -d, -d + 0.045, fr);
    if (lagos) { for (let i = 1; i < 6; i++) { const yy = y0 + ((y1 - y0) * i) / 6; bx('carglass', u0 + 0.05, u1 - 0.05, yy - 0.004, yy + 0.04, -d + 0.02, -d + 0.05, '#ffffff', 'y-'); } bx('paint', m - 0.02, m + 0.02, y0, y1, -d, -d + 0.05, fr);
      if (rnd() < 0.75) { for (let u = u0 + 0.1; u < u1; u += 0.13) bx('iron', u, u + 0.012, y0 - 0.02, y1 + 0.02, 0.02, 0.032); for (const yy of [y0 + 0.02, (y0 + y1) / 2, y1 - 0.03]) bx('iron', u0 - 0.03, u1 + 0.03, yy, yy + 0.015, 0.02, 0.034); }
      bx('plaster', u0 - 0.12, u1 + 0.12, y1 + 0.06, y1 + 0.13, 0, 0.42, b.trim);
    } else {
      bx('paint', u0, u1, (y0 + y1) / 2 - 0.025, (y0 + y1) / 2 + 0.025, -d, -d + 0.055, fr);
      if (b.look === 'loft') for (const t of [1 / 3, 2 / 3]) bx('paint', u0 + (u1 - u0) * t - 0.02, u0 + (u1 - u0) * t + 0.02, y0, y1, -d, -d + 0.05, fr);
      bx('stone', u0 - 0.1, u1 + 0.1, y0 - 0.12, y0, 0, 0.1, b.trim); bx('stone', u0 - 0.12, u1 + 0.12, y1, y1 + 0.24, 0, 0.055, b.trim);
    }
    if (rnd() < (lagos ? 0.3 : 0.16)) { const c = m + rnd(-0.1, 0.1), yy = lagos ? y0 - 0.75 : y0 + 0.02; bx('paint', c - 0.38, c + 0.38, yy, yy + 0.5, 0, 0.34, '#cfcabc'); for (let i = 0; i < 6; i++) bx('paint', c - 0.33, c + 0.33, yy + 0.06 + i * 0.065, yy + 0.085 + i * 0.065, 0.34, 0.348, '#6b675d'); }
  };

  const bayW = b.look === 'loft' ? 2.3 : b.look === 'office' ? 2.1 : lagos ? 2.9 : 2.35, bays = Math.max(1, Math.round((w - 0.8) / bayW)), step = (w - 0.8) / bays;
  const ww = b.look === 'loft' ? step * 0.78 : lagos ? 1.35 : b.look === 'office' ? 1.35 : 0.98, wh = b.look === 'loft' ? 2.6 : lagos ? 1.3 : 1.72;
  const upper = b.look === 'brownstone' ? b.floors : b.floors - 1;
  let last = gh;
  for (let i = 0; i < upper; i++) {
    const y0 = gh + i * fh + (b.look === 'loft' ? 0.75 : 0.95), y1 = y0 + wh, balcony = lagos && b.front[0] === s && (i + b.floors) % 1 === 0 && b.tint !== '#cbb79a';
    patch(0, w, last, y0);
    let u = 0;
    for (let j = 0; j < bays; j++) { const c = 0.4 + step * (j + 0.5); patch(u, c - ww / 2, y0, y1); window_(c - ww / 2, c + ww / 2, y0, y1); u = c + ww / 2; }
    patch(u, w, y0, y1);
    last = y1;
    if (balcony) {
      // Continuous balcony: slab, moulded balusters, rail, washing.
      const yb = gh + i * fh, d = 1.15;
      bx('plaster', 0, w, yb - 0.14, yb, 0, d, b.trim); bx('plaster', 0, w, yb + 0.92, yb + 1.02, d - 0.13, d, b.trim); bx('plaster', 0, 0.16, yb, yb + 0.95, 0, d, b.tint); bx('plaster', w - 0.16, w, yb, yb + 0.95, 0, d, b.tint);
      for (let q = 0.32; q < w - 0.2; q += 0.27) bx('plaster', q, q + 0.09, yb, yb + 0.94, d - 0.11, d - 0.03, b.trim, 'y+y-');
      for (let q = step; q < w - 0.5; q += step * 2) bx('plaster', q - 0.12, q + 0.12, yb, yb + fh, d - 0.2, d + 0.01, b.tint);
      let q = rnd(0.5, 2);
      while (q < w - 1.2) { const cw = rnd(0.45, 0.9); if (rnd() < 0.5) k.rect('cloth', at(q, yb + 0.35, d + 0.03), [U[0] * cw, 0, U[2] * cw], [0, 0.72, 0], N, { mapped: false, tint: pick(['#c0392b', '#e8dcc0', '#2b5f8a', '#d99a2b', '#3d7a55', '#b9b2a6', '#7a3560']) }); q += cw + rnd(0.2, 1.6); }
    }
  }
  patch(0, w, last, H + 0.45);
  if (!lagos) { // Cornice, stepped and bracketed.
    bx('paint', 0, w, H - 0.2, H + 0.05, 0, 0.16, b.trim); bx('paint', -0.05, w + 0.05, H + 0.05, H + 0.28, 0, 0.42, b.trim); bx('paint', -0.08, w + 0.08, H + 0.28, H + 0.4, 0, 0.52, b.trim);
    for (let u = 0.4; u < w; u += 0.95) bx('paint', u - 0.07, u + 0.07, H - 0.5, H + 0.05, 0, 0.32, b.trim);
  }

  /* ground floor */
  if (b.look === 'brownstone') {
    const door = 0.4 + step * 0.5;
    patch(0, w, 0, gh); bx('stone', 0, w, gh - 0.12, gh + 0.04, 0, 0.09, b.trim);
    bx('paint', door - 0.62, door + 0.62, gh, gh + 2.55, 0.0, 0.05, '#3a2418'); bx('stone', door - 0.85, door + 0.85, gh + 2.55, gh + 2.85, 0, 0.35, b.trim);
    for (const e of [door - 0.8, door + 0.62]) bx('stone', e, e + 0.18, gh, gh + 2.55, 0, 0.16, b.trim);
    return;
  }
  const shops = b.shops ?? [], doorAt = lagos ? w - 1.0 : w / 2, doorW = 1.15;
  const zones: [number, number, 'shop' | 'door', number][] = [];
  if (shops.length) {
    const left = [0.45, doorAt - doorW / 2 - 0.35], right = [doorAt + doorW / 2 + 0.35, w - 0.45];
    const spans = [left, right].filter(([a, c]) => c - a > 1.8);
    let si = 0;
    for (const [a, c] of spans) { const n = Math.max(1, Math.round((c - a) / (lagos ? 3.1 : 5.2))), sw = (c - a) / n; for (let i = 0; i < n; i++) zones.push([a + i * sw + 0.14, a + (i + 1) * sw - 0.14, 'shop', shops[si++ % shops.length]]); }
  }
  zones.push([doorAt - doorW / 2, doorAt + doorW / 2, 'door', -1]);
  zones.sort((a, c) => a[0] - c[0]);
  const top = lagos ? 2.45 : 2.95;
  patch(0, w, top, gh);
  let u = 0;
  for (const [a, c, kind, slot] of zones) {
    patch(u, a, 0, top); u = c;
    if (kind === 'door') { patch(a, c, 2.3, top); reveal(a, c, 0, 2.3, 0.25); bx('paint', a, c, 0, 2.3, -0.28, -0.22, lagos ? '#5b4a35' : '#26332f'); bx('paint', a + 0.12, c - 0.12, 0.15, 1.0, -0.22, -0.2, lagos ? '#4b3c2b' : '#1c2623'); if (!lagos) glass(a + 0.18, c - 0.18, 1.15, 2.1, 0.205); bx('steel', c - 0.2, c - 0.16, 0.98, 1.2, -0.2, -0.13); continue; }
    const open = lagos && rnd() < 0.55, shut = lagos ? !open : rnd() < 0.18, d = 0.32;
    if (open) {
      // A shop you can see into.
      const D = 2.4; const o = { mapped: false, tint: pick(['#8fa39a', '#b7a78c', '#9aa7b0']) }, n: V3 = [-N[0] * D, 0, -N[2] * D], along: V3 = [U[0] * (c - a), 0, U[2] * (c - a)];
      k.rect('plaster', at(a, 0), n, [0, top, 0], [U[0], 0, U[2]], o); k.rect('plaster', at(c, 0), n, [0, top, 0], [-U[0], 0, -U[2]], o); k.rect('plaster', at(a, 0, -D), along, [0, top, 0], N, o); k.rect('plaster', at(a, top), along, n, [0, -1, 0], o); k.rect('concrete', at(a, 0.01), along, n, [0, 1, 0], { mapped: false });
      for (let r = 0; r < 4; r++) { const yy = 0.55 + r * 0.48; bx('paint', a + 0.1, c - 0.1, yy, yy + 0.025, -D, -D + 0.4, '#6d5a40'); let q = a + 0.15; while (q < c - 0.3) { const bw = rnd(0.09, 0.26); bx('paint', q, q + bw, yy + 0.025, yy + rnd(0.18, 0.4), -D + 0.05, -D + 0.32, pick(['#c63d2f', '#e2b23a', '#2f6f9f', '#3e8a55', '#e9e2d0', '#d9772b', '#7b3f8c'])); q += bw + rnd(0.01, 0.06); } }
      bx('paint', a + 0.15, c - 0.9, 0, 0.92, -0.75, -0.3, '#7d6b50');
      bx('darkSteel', a, c, top - 0.26, top, -0.2, 0.08); // rolled-up shutter
    } else if (shut) { reveal(a, c, 0, top, 0.12); k.rect('shutter', at(a, 0, -0.1), [U[0] * (c - a), 0, U[2] * (c - a)], [0, top, 0], N, { mapped: false, tint: pick(lagos ? ['#5a7d8a', '#8a8578', '#6b7f5c', '#9b6a3e'] : ['#77756e', '#5d625f']) }); }
    else {
      const fr = pick(['#1f2a28', '#4a1d1a', '#2b2b2b', '#23405a']);
      reveal(a, c, 0, top, d); bx('paint', a, c, 0, 0.55, -d, -d + 0.1, fr); glass(a, c, 0.55, top, d - 0.02, true);
      const dr = c - 1.15; for (const q of [a, a + (dr - a) / 2 - 0.03, dr - 0.06, c - 0.06]) bx('paint', q, q + 0.06, 0, top, -d, -d + 0.09, fr); bx('paint', a, c, top - 0.09, top, -d, -d + 0.09, fr); bx('paint', a, c, 2.2, 2.26, -d, -d + 0.08, fr);
      if (rnd() < 0.6) { // Awning
        const tint = pick(['#7a1f1c', '#1f4a3a', '#22395c', '#8a6a2a']), y1 = top + 0.12, dd = 1.15;
        const A = at(a - 0.05, y1, 0.02), W: V3 = [U[0] * (c - a + 0.1), 0, U[2] * (c - a + 0.1)], S: V3 = [N[0] * dd, -0.55, N[2] * dd], sl = Math.hypot(dd, 0.55), nn: V3 = [N[0] * 0.55 / sl, dd / sl, N[2] * 0.55 / sl];
        k.rect('cloth', A, W, S, nn, { mapped: false, tint }); k.rect('cloth', at(a - 0.05, y1 - 0.77, dd + 0.02), W, [0, 0.22, 0], N, { mapped: false, tint });
        k.rect('cloth', [A[0], A[1] - 0.012, A[2]], W, S, [-nn[0], -nn[1], -nn[2]], { mapped: false, tint });
      }
    }
    // Signboard, readable from the street.
    if (slot >= 0) {
      const sw = Math.min(c - a, lagos ? 2.9 : 3.6), sh = sw / (lagos ? 3.4 : 4.6), m = (a + c) / 2, sy = top + (lagos ? 0.06 : 0.16), dir = reads(s), u0 = dir > 0 ? m - sw / 2 : m + sw / 2;
      bx('paint', m - sw / 2 - 0.04, m + sw / 2 + 0.04, sy - 0.04, sy + sh + 0.04, 0, 0.09, '#2a2620');
      k.sign(slot, at(u0, sy, 0.094), [U[0] * dir, 0, U[2] * dir], sw, sh, N);
    }
  }
  patch(u, w, 0, top);
  if (b.escape === s) fireEscape(k, O, U, N, 0.4 + step * 0.5, Math.min(w - 0.6, 0.4 + step * 2.5), gh, fh, upper);
}

function fireEscape(k: Kit, O: V3, U: V3, N: V3, a: number, b: number, gh: number, fh: number, n: number): void {
  const bx = (u0: number, u1: number, y0: number, y1: number, n0: number, n1: number) => k.lbox('iron', O, U, N, u0, u1, y0, y1, n0, n1, { mapped: false });
  const u0 = a - 0.8, u1 = b + 0.2, d = 1.05;
  for (let i = 0; i < n; i++) {
    const y = gh + i * fh + 0.55;
    for (let q = 0; q < 8; q++) bx(u0, u1, y, y + 0.03, 0.08 + q * 0.125, 0.13 + q * 0.125);
    for (const e of [u0, u1 - 0.04]) { bx(e, e + 0.04, y - 0.05, y + 0.02, 0, d); bx(e, e + 0.03, y + 0.92, y + 0.95, 0, d); }
    for (const yy of [y + 0.45, y + 0.92]) bx(u0, u1, yy, yy + 0.03, d - 0.03, d);
    for (let q = u0; q <= u1; q += 0.24) bx(q, q + 0.016, y, y + 0.93, d - 0.025, d - 0.01);
    if (i < n - 1) for (let t = 0; t < 14; t++) { const f = i % 2 ? 1 - t / 13 : t / 13, q = u0 + 0.35 + (u1 - u0 - 0.9) * f, yy = y + 0.05 + (fh * t) / 14; bx(q, q + 0.24, yy, yy + 0.022, 0.52, 0.92); if (t % 2 === 0) bx(q + 0.1, q + 0.118, yy, yy + 0.85, 0.9, 0.918); }
  }
  bx(u0 + 0.3, u0 + 0.33, 2.7, gh + 0.55, d - 0.35, d - 0.32); bx(u0 + 0.7, u0 + 0.73, 2.7, gh + 0.55, d - 0.35, d - 0.32);
  for (let y = 2.8; y < gh + 0.5; y += 0.3) bx(u0 + 0.3, u0 + 0.73, y, y + 0.02, d - 0.35, d - 0.32);
}

function dressRoof(k: Kit, b: Spec, H: number): void {
  const y = b.y + H, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, w = b.x1 - b.x0, d = b.z1 - b.z0;
  if (b.look === 'lagos') {
    for (let i = 0; i < 2; i++) { const x = cx + rnd(-0.3, 0.3) * w, z = cz + rnd(-0.3, 0.3) * d; k.box('plaster', x - 0.9, x + 0.9, y, y + 1.1, z - 0.9, z + 0.9, { mapped: false, tint: '#9d9484' }); k.cylinder('paint', x, z, y + 1.1, y + 2.5, 0.72, 0.68, 16, { tint: '#16181a' }); k.cylinder('paint', x, z, y + 2.5, y + 2.75, 0.68, 0.2, 16, { tint: '#16181a' }); }
    const x = cx + rnd(-0.4, 0.4) * w, z = cz + 0.35 * d; k.tube('iron', [[x, y, z], [x, y + 1.6, z]], 0.03, 5); for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, a1 = ((i + 1) / 12) * 6.283; k.face('paint', [[x, y + 1.6, z], [x + 0.42 * Math.cos(a), y + 1.75 + 0.42 * Math.sin(a), z + 0.14], [x + 0.42 * Math.cos(a1), y + 1.75 + 0.42 * Math.sin(a1), z + 0.14]], [0, 0, 1], { mapped: false, tint: '#c9c4b6' }); }
    return;
  }
  k.box('brick', cx - 1.4, cx + 1.4, y, y + 2.6, cz - 1.2, cz + 1.2, { mapped: false, tint: b.wall === 'brick' ? b.tint : '#c8b8a4' });
  if (b.floors >= 5 && rnd() < 0.7) { // Timber water tower
    const x = cx + 0.26 * w, z = cz - 0.22 * d; for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.tube('iron', [[x + i * 1.05, y, z + j * 1.05], [x + i * 0.95, y + 3.2, z + j * 0.95]], 0.06, 5);
    k.box('iron', x - 1.3, x + 1.3, y + 3.1, y + 3.25, z - 1.3, z + 1.3, { mapped: false }); k.cylinder('wood', x, z, y + 3.25, y + 6.2, 1.28, 1.22, 20); k.cylinder('wood', x, z, y + 6.2, y + 7.3, 1.36, 0.05, 20, { tint: '#8d8a84' }); for (const q of [3.7, 4.4, 5.1, 5.8]) k.cylinder('iron', x, z, y + q, y + q + 0.05, 1.29, 1.29, 20);
  }
}
