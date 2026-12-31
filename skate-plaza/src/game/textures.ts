import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, Vector2, type Texture } from 'three';
import { placed } from './materials';
import type { BoardId } from './roster';

/* ------------------------------ tileable noise ------------------------------ */
const PERM = (() => {
  const p = new Uint8Array(512);
  const src = Array.from({ length: 256 }, (_, i) => i);
  let s = 1337;
  for (let i = 255; i > 0; i--) {
    s = (s * 16807) % 2147483647;
    const j = s % (i + 1);
    [src[i], src[j]] = [src[j], src[i]];
  }
  for (let i = 0; i < 512; i++) p[i] = src[i & 255];
  return p;
})();
const hash = (x: number, y: number) => PERM[PERM[x & 255] + (y & 255)] / 255;

/** Value noise that wraps every `period` cells. */
function noise(x: number, y: number, period: number): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period, y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
  const a = hash(x0, y0), b = hash(x1, y0), c = hash(x0, y1), d = hash(x1, y1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(u: number, v: number, period: number, octaves: number): number {
  let sum = 0, amp = 0.5, p = period;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(u * p + i * 17, v * p + i * 31, p);
    p *= 2;
    amp *= 0.5;
  }
  return sum / (1 - Math.pow(0.5, octaves));
}
let seed = 90210;
export const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/* ------------------------------- map builder ------------------------------- */
interface Texel { r: number; g: number; b: number; rough: number; h: number }
export interface MapSet { map: CanvasTexture; roughnessMap: CanvasTexture; normalMap: CanvasTexture }

function canvas(w: number, h = w): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}
function toTexture(c: HTMLCanvasElement, srgb: boolean, repeat = true): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 8;
  return t;
}

/** Evaluate a surface once per texel, then derive its normals from height. */
function buildMaps(size: number, bump: number, fn: (u: number, v: number, o: Texel) => void): MapSet {
  const [ca, xa] = canvas(size), [cr, xr] = canvas(size), [cn, xn] = canvas(size);
  const A = xa.createImageData(size, size), R = xr.createImageData(size, size), N = xn.createImageData(size, size);
  const H = new Float32Array(size * size);
  const o: Texel = { r: 0, g: 0, b: 0, rough: 1, h: 0 };
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    fn(x / size, y / size, o);
    const k = i * 4;
    A.data[k] = o.r; A.data[k + 1] = o.g; A.data[k + 2] = o.b; A.data[k + 3] = 255;
    R.data[k] = R.data[k + 1] = R.data[k + 2] = o.rough * 255; R.data[k + 3] = 255;
    H[i] = o.h;
  }
  const m = size - 1;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const dx = (H[y * size + ((x + 1) & m)] - H[y * size + ((x - 1) & m)]) * bump;
    const dy = (H[((y + 1) & m) * size + x] - H[((y - 1) & m) * size + x]) * bump;
    const l = 1 / Math.sqrt(dx * dx + dy * dy + 1), k = i * 4;
    N.data[k] = (-dx * l * 0.5 + 0.5) * 255; N.data[k + 1] = (dy * l * 0.5 + 0.5) * 255; N.data[k + 2] = (l * 0.5 + 0.5) * 255; N.data[k + 3] = 255;
  }
  xa.putImageData(A, 0, 0); xr.putImageData(R, 0, 0); xn.putImageData(N, 0, 0);
  return { map: toTexture(ca, true), roughnessMap: toTexture(cr, false), normalMap: toTexture(cn, false) };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const sat = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a: number, b: number, v: number) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };

function steel(): MapSet {
  return buildMaps(256, 0.8, (u, v, o) => {
    const brush = noise(u * 4, v * 128, 128) * 0.6 + noise(u * 8, v * 256, 256) * 0.4;
    const wear = fbm(u, v, 5, 4);
    const l = 150 + brush * 50 - smooth(0.55, 0.8, wear) * 46;
    o.r = l * 1.01; o.g = l; o.b = l * 0.97;
    o.rough = sat(0.24 + brush * 0.16 + smooth(0.5, 0.8, wear) * 0.26);
    o.h = brush * 0.5;
  });
}

function grip(): MapSet {
  const S = 512;
  return buildMaps(S, 2.6, (u, v, o) => {
    const g = hash(Math.floor(u * S), Math.floor(v * S));
    const g2 = hash(Math.floor(u * S) + 91, Math.floor(v * S) + 17);
    const wear = smooth(0.5, 0.85, fbm(u, v, 3, 4));
    const l = 30 + g * 22 + wear * 24 + (g2 > 0.985 ? 80 : 0);
    o.r = l * 1.02; o.g = l; o.b = l * 0.97;
    o.rough = 0.94;
    o.h = g;
  });
}

function maple(): MapSet {
  const plies = [[205, 168, 122], [214, 178, 132], [150, 62, 48], [210, 172, 126], [216, 182, 138], [58, 92, 104], [204, 166, 120]];
  return buildMaps(128, 1, (u, v, o) => {
    const i = Math.min(6, Math.floor(v * 7)), f = v * 7 - i;
    const n = 0.9 + noise(u * 64, v * 16, 64) * 0.2;
    const seam = smooth(0, 0.14, Math.min(f, 1 - f)) * 0.3 + 0.7;
    const c = plies[i];
    o.r = c[0] * n * seam; o.g = c[1] * n * seam; o.b = c[2] * n * seam;
    o.rough = 0.62; o.h = seam;
  });
}

/* ------------------------------- deck graphics ------------------------------ */
type Ctx = CanvasRenderingContext2D;
const poly = (x: Ctx, c: string, ...p: number[]) => { x.fillStyle = c; x.beginPath(); for (let i = 0; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); x.fill(); };
const disc = (x: Ctx, c: string, a: number, b: number, r: number) => { x.fillStyle = c; x.beginPath(); x.arc(a, b, r, 0, 7); x.fill(); };
const ART: Record<BoardId, (x: Ctx) => void> = {
  // A low sun setting behind a five-stair.
  marker(x) {
    x.fillStyle = '#23414a'; x.fillRect(0, 0, 1024, 256); disc(x, '#e8b45c', 560, 150, 92);
    x.fillStyle = '#23414a'; for (let i = 0; i < 5; i++) x.fillRect(440, 150 + i * 17, 240, 3 + i * 2);
    x.fillStyle = '#ece3d0'; x.beginPath(); x.moveTo(1024, 256); x.lineTo(1024, 92); x.lineTo(820, 92);
    for (let i = 0; i < 5; i++) { x.lineTo(820 - i * 70, 92 + (i + 1) * 32); x.lineTo(750 - i * 70, 92 + (i + 1) * 32); }
    x.lineTo(470, 256); x.fill();
    x.strokeStyle = '#c9573a'; x.lineWidth = 9; x.lineJoin = 'round'; x.beginPath(); x.moveTo(870, 92); x.lineTo(870, 40); x.lineTo(500, 206); x.lineTo(500, 254); x.stroke();
  },
  // Canoes on bright water, painted by hand.
  lagoon(x) {
    x.fillStyle = '#0f6a6e'; x.fillRect(0, 0, 1024, 256);
    for (let k = 0; k < 9; k++) { x.strokeStyle = k % 2 ? '#f2b632' : '#1f9a93'; x.lineWidth = 11; x.beginPath(); for (let i = 0; i <= 1024; i += 16) x.lineTo(i, 14 + k * 30 + Math.sin(i / 58 + k * 0.9) * 9); x.stroke(); }
    for (const [cx, cy, c] of [[250, 92, '#d4452b'], [540, 160, '#f6ead0'], [800, 84, '#1b1b1b']] as const) { poly(x, c, cx - 120, cy - 12, cx - 70, cy + 26, cx + 70, cy + 26, cx + 120, cy - 12, cx + 66, cy + 6, cx - 66, cy + 6); x.fillStyle = c; x.fillRect(cx - 8, cy - 46, 12, 54); disc(x, c, cx - 2, cy - 56, 13); }
  },
  // A street grid seen from above, with one route picked out.
  crosstown(x) {
    x.fillStyle = '#e9e4d8'; x.fillRect(0, 0, 1024, 256); x.save(); x.translate(512, 128); x.rotate(-0.21); x.translate(-640, -260);
    for (let i = 0; i < 17; i++) for (let j = 0; j < 9; j++) { x.fillStyle = (i * 7 + j * 5) % 11 === 0 ? '#6d8f5b' : '#2a2e33'; x.fillRect(i * 78, j * 60, 64, 48); }
    x.strokeStyle = '#f0a51e'; x.lineWidth = 15; x.lineJoin = 'miter'; x.beginPath(); x.moveTo(60, 354); x.lineTo(383, 354); x.lineTo(383, 234); x.lineTo(773, 234); x.lineTo(773, 294); x.lineTo(1260, 294); x.stroke(); x.restore();
  },
  // A cassette with its tape pulled out.
  tapehead(x) {
    x.fillStyle = '#c23a2c'; x.fillRect(0, 0, 1024, 256); x.fillStyle = '#17181a'; x.fillRect(330, 40, 330, 176); x.fillStyle = '#efe6d2'; x.fillRect(352, 60, 286, 92); x.fillStyle = '#17181a'; x.fillRect(420, 88, 150, 46);
    for (const cx of [444, 546]) { disc(x, '#efe6d2', cx, 111, 19); disc(x, '#17181a', cx, 111, 8); }
    poly(x, '#2b2d30', 390, 216, 410, 170, 580, 170, 600, 216); x.strokeStyle = '#17181a'; x.lineWidth = 7;
    x.beginPath(); x.moveTo(600, 206); for (let i = 0; i < 40; i++) x.lineTo(610 + i * 11, 160 + Math.sin(i * 0.75) * 62 * Math.sin(i / 13)); x.stroke(); x.beginPath(); x.moveTo(390, 206); for (let i = 0; i < 34; i++) x.lineTo(384 - i * 11, 150 + Math.cos(i * 0.6) * 70 * Math.sin(i / 11)); x.stroke();
  },
  // Bare wood, worn through to the last layer, with a name scratched into it.
  plank(x) {
    x.fillStyle = '#b98f5e'; x.fillRect(0, 0, 1024, 256); for (let i = 0; i < 260; i++) { x.fillStyle = `rgba(92,60,30,${rand() * 0.16})`; x.fillRect(0, rand() * 256, 1024, 0.6 + rand() * 2.6); }
    x.fillStyle = '#2d5e7c'; for (let i = 0; i < 220; i++) { const a = rand() < 0.5 ? rand() * 260 : 1024 - rand() * 260; x.fillRect(a, rand() * 256, 6 + rand() * 46, 2 + rand() * 16); }
    x.strokeStyle = '#4b2d17'; x.lineWidth = 8; x.lineCap = 'round'; x.lineJoin = 'round';
    for (const l of [[430, 170, 430, 86, 470, 92, 472, 122, 432, 130, 476, 172], [540, 88, 500, 90, 502, 170, 542, 168], [502, 128, 534, 126], [562, 170, 568, 90, 594, 140, 620, 88, 626, 170], [654, 88, 652, 170]]) { x.beginPath(); for (let i = 0; i < l.length; i += 2) x.lineTo(l[i], l[i + 1]); x.stroke(); }
  },
};
export function deckGraphic(id: BoardId): CanvasTexture {
  const [c, x] = canvas(1024, 256);
  ART[id](x);
  // Boardslide scratches through the paint.
  for (let i = 0; i < (id === 'plank' ? 300 : 110); i++) {
    x.strokeStyle = `rgba(214,178,132,${0.12 + rand() * 0.45})`; x.lineWidth = 0.6 + rand() * 1.8;
    const px = 330 + rand() * 360, py = rand() * 256;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + (rand() - 0.5) * 34, py + 40 + rand() * 90); x.stroke();
  }
  return toTexture(c, true, false);
}

/* --------------------------------- decals --------------------------------- */
function blob(): CanvasTexture {
  const [c, x] = canvas(128);
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.45, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return toTexture(c, false, false);
}
function crack(): CanvasTexture {
  const [c, x] = canvas(512);
  const walk = (px: number, py: number, a: number, len: number, w: number) => {
    for (let i = 0; i < len; i++) {
      const nx = px + Math.cos(a) * 7, ny = py + Math.sin(a) * 7;
      x.strokeStyle = `rgba(34,28,22,${0.55 * Math.min(1, (len - i) / 12)})`; x.lineWidth = w * (0.5 + rand());
      x.beginPath(); x.moveTo(px, py); x.lineTo(nx, ny); x.stroke();
      px = nx; py = ny; a += (rand() - 0.5) * 0.75;
      if (rand() < 0.045 && w > 0.9) walk(px, py, a + (rand() < 0.5 ? 0.9 : -0.9), len * 0.4, w * 0.6);
    }
  };
  walk(24, 250, 0.05, 66, 1.7);
  return toTexture(c, true, false);
}
function tyreScuff(): CanvasTexture {
  const [c, x] = canvas(512, 128);
  for (const y of [38, 88]) for (let i = 0; i < 260; i++) {
    const t = i / 260, a = Math.sin(t * Math.PI) * 0.16 * (0.4 + rand() * 0.6);
    x.fillStyle = `rgba(26,22,20,${a})`; x.fillRect(t * 512, y - 5 + Math.sin(t * 3) * 8 + rand() * 4, 4, 5 + rand() * 6);
  }
  return toTexture(c, true, false);
}
function stain(): CanvasTexture {
  const [c, x] = canvas(256);
  const d = x.createImageData(256, 256);
  for (let i = 0; i < 65536; i++) {
    const u = (i % 256) / 256, v = Math.floor(i / 256) / 256;
    const r = Math.hypot(u - 0.5, v - 0.5) * 2 + (fbm(u, v, 5, 4) - 0.5) * 0.9;
    d.data[i * 4] = 40; d.data[i * 4 + 1] = 34; d.data[i * 4 + 2] = 28;
    d.data[i * 4 + 3] = smooth(0.85, 0.35, r) * 62 * (0.6 + fbm(u, v, 12, 3) * 0.8);
  }
  x.putImageData(d, 0, 0);
  return toTexture(c, true, false);
}
/** Soft round sprite for dust and motes. */
function puff(): CanvasTexture {
  const [c, x] = canvas(64);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,.9)'); g.addColorStop(0.5, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return toTexture(c, true, false);
}

/* --------------------------------- library --------------------------------- */
/** Painted-in-code materials: the board itself, plus decal masks. */
export interface Materials {
  grip: MeshStandardMaterial;
  maple: MeshStandardMaterial;
  graphic: MeshStandardMaterial;
  aluminium: MeshStandardMaterial;
  urethane: MeshStandardMaterial;
  rubber: MeshStandardMaterial;
  /** Swap the picture under the deck. */
  setBoard(id: BoardId): void;
  decals: { blob: Texture; crack: Texture; scuff: Texture; stain: Texture; puff: Texture };
  dispose(): void;
}

export function createMaterials(): Materials {
  const sets = { steel: steel(), grip: grip(), maple: maple() };
  const decals = { blob: blob(), crack: crack(), scuff: tyreScuff(), stain: stain(), puff: puff() };
  let graphicMap = deckGraphic('marker');
  for (const t of [sets.steel.map, sets.steel.roughnessMap, sets.steel.normalMap]) t.repeat.set(2, 2);
  const std = (s: MapSet, p: ConstructorParameters<typeof MeshStandardMaterial>[0], bump: number) => placed(new MeshStandardMaterial({ ...s, normalScale: new Vector2(bump, bump), roughness: 1, ...p }));
  const lib = {
    grip: std(sets.grip, {}, 1),
    maple: std(sets.maple, {}, 0.3),
    graphic: placed(new MeshStandardMaterial({ map: graphicMap, roughness: 0.42 })),
    aluminium: std(sets.steel, { metalness: 1, color: 0xe6e6e4, roughness: 0.9 }, 0.2),
    urethane: placed(new MeshStandardMaterial({ color: 0xd9caa6, roughness: 0.5 })),
    rubber: placed(new MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.72 })),
  };
  return {
    ...lib,
    decals,
    setBoard(id) {
      const old = graphicMap;
      lib.graphic.map = graphicMap = deckGraphic(id);
      old.dispose();
      lib.urethane.color.set(id === 'crosstown' ? 0xe08a2a : id === 'lagoon' ? 0xe9e3d2 : id === 'tapehead' ? 0xf4f1ea : 0xd9caa6);
    },
    dispose() {
      for (const m of Object.values(lib)) m.dispose();
      for (const s of Object.values(sets)) { s.map.dispose(); s.roughnessMap.dispose(); s.normalMap.dispose(); }
      for (const t of Object.values(decals)) t.dispose();
      graphicMap.dispose();
    },
  };
}
