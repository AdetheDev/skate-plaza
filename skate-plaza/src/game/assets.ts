import {
  BufferAttribute, EquirectangularReflectionMapping, FileLoader, LinearFilter, LinearMipmapLinearFilter, LoadingManager, Mesh, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture, TextureLoader, type BufferGeometry,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { fit } from './device';

const SCANS = ['concrete', 'cast', 'grit', 'brick', 'paver', 'metal', 'plaster', 'wood'] as const;
export type Scan = (typeof SCANS)[number];

export interface Assets {
  scans: Record<Scan, { c: Texture; n: Texture }>;
  sky: Texture;
  dispose(): void;
}
/** Files only the practice plaza needs. */
export interface PlazaFiles {
  /** Baked irradiance (sky and bounces), square-root encoded. */
  light: Texture;
  /** Baked visibility of the sun's disc. */
  sun: Texture;
  probe: Texture;
  plaza: Map<string, BufferGeometry>;
  grid: LightGrid;
  dispose(): void;
}

/** Chest-height light, baked every 25 cm, so the skater dims as he rolls into shade. */
export class LightGrid {
  private readonly w: number;
  private readonly h: number;
  private readonly x0: number;
  private readonly z0: number;
  private readonly per: number;
  private readonly sunAt: Uint8Array;
  private readonly ambientAt: Uint8Array;
  private readonly lampsAt: Uint8Array | null;
  constructor(json: string) {
    const g = JSON.parse(json) as { w: number; h: number; sun: string; ambient: string; lamps?: string; x0?: number; z0?: number; cell?: number };
    this.x0 = g.x0 ?? -15;
    this.z0 = g.z0 ?? -26;
    this.per = 1 / (g.cell ?? 0.25);
    const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
    this.w = g.w;
    this.h = g.h;
    this.sunAt = bytes(g.sun);
    this.ambientAt = bytes(g.ambient);
    this.lampsAt = g.lamps ? bytes(g.lamps) : null;
  }
  /** Bilinear sample. `sun` is 0..1; `ambient` is irradiance. */
  sample(x: number, z: number, out: { sun: number; ambient: number; lamps: number }): void {
    const u = Math.min(this.w - 1.001, Math.max(0, (x - this.x0) * this.per - 0.5)), v = Math.min(this.h - 1.001, Math.max(0, (z - this.z0) * this.per - 0.5));
    const i = Math.floor(u), j = Math.floor(v), fx = u - i, fy = v - j;
    let s = 0, a = 0, l = 0;
    for (let k = 0; k < 4; k++) {
      const w = (k & 1 ? fx : 1 - fx) * (k & 2 ? fy : 1 - fy);
      const at = (j + (k >> 1)) * this.w + i + (k & 1);
      s += w * this.sunAt[at];
      a += w * (this.ambientAt[at] / 255) ** 2 * 12;
      if (this.lampsAt) l += w * (this.lampsAt[at] / 255) ** 2 * 12;
    }
    out.sun = s / 255;
    out.ambient = a;
    out.lamps = l;
  }
}

function loaders(base: string, manager: LoadingManager, all: Texture[]) {
  const tl = new TextureLoader(manager).setPath(base), hdr = new HDRLoader(manager).setPath(base);
  return {
    async tex(file: string, srgb: boolean, tile: boolean, flipY = true) {
      const t = await tl.loadAsync(file);
      t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
      if (tile) t.wrapS = t.wrapT = RepeatWrapping;
      t.flipY = flipY;
      t.anisotropy = 8;
      t.minFilter = LinearMipmapLinearFilter;
      t.magFilter = LinearFilter;
      all.push(fit(t, tile ? 512 : 2048));
      return t;
    },
    async env(file: string) {
      const t = await hdr.loadAsync(file);
      t.mapping = EquirectangularReflectionMapping;
      all.push(t);
      return t;
    },
  };
}

/** Scanned surfaces and the sky, shared by every place. */
export async function loadAssets(base: string, manager: LoadingManager): Promise<Assets> {
  const all: Texture[] = [], { tex, env } = loaders(base, manager, all);
  const [scanList, sky] = await Promise.all([
    Promise.all(SCANS.map(async (n) => { const [c, nr] = await Promise.all([tex(`${n}_c.webp`, true, true), tex(`${n}_n.webp`, false, true)]); return [n, { c, n: nr }] as const; })),
    env('sky.hdr'),
  ]);
  return { scans: Object.fromEntries(scanList) as Assets['scans'], sky, dispose() { for (const t of all) t.dispose(); } };
}

export async function loadPlazaFiles(base: string, manager: LoadingManager): Promise<PlazaFiles> {
  const all: Texture[] = [], { tex, env } = loaders(base, manager, all);
  const [light, sun, probe, plazaFile, gridFile] = await Promise.all([
    tex('light.webp', false, false, false), tex('sun.webp', false, false, false), env('probe.hdr'), new GLTFLoader(manager).setPath(base).loadAsync('plaza.glb'), new FileLoader(manager).setPath(base).loadAsync('grid.json'),
  ]);
  const plaza = new Map<string, BufferGeometry>();
  plazaFile.scene.updateMatrixWorld(true);
  plazaFile.scene.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    // Quantised files store small integers and keep the scale on the node: expand, then apply.
    const g = m.geometry;
    for (const k of ['position', 'normal']) {
      const s = g.getAttribute(k), f = new Float32Array(s.count * 3);
      for (let i = 0; i < s.count; i++) { f[i * 3] = s.getX(i); f[i * 3 + 1] = s.getY(i); f[i * 3 + 2] = s.getZ(i); }
      g.setAttribute(k, new BufferAttribute(f, 3));
    }
    plaza.set((m.name || m.parent!.name).replace(/[_\d.]+$/, ''), g.applyMatrix4(m.matrixWorld));
  });
  return { light, sun, probe, plaza, grid: new LightGrid(gridFile as string), dispose() { for (const t of all) t.dispose(); for (const g of plaza.values()) g.dispose(); } };
}
