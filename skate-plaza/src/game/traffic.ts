import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial, Vector3, type Texture } from 'three';
import type { LightGrid } from './assets';
import { lightHere, night, placed, type LightHere } from './materials';
import { Person, type CastLibrary, type ClipName, type PersonId } from './people';
import type { Mover } from './physics';
import type { WorldId } from './roster';
import { CarLamps, movingCar, type Model, type PropLibrary } from './props';
import { vehicle, VEHICLES, type VehicleKind } from './vehicles';

type P2 = readonly [number, number];
interface Lane { path: P2[]; kinds: [VehicleKind | 'suv', string][]; count: number; speed: number; loop?: boolean }
interface Walk { path: P2[]; who: [PersonId, [number, number, number]][] }

/** U-turn between two lanes, sampled as a half circle. */
const bend = (x0: number, x1: number, z: number, dir: 1 | -1): P2[] => { const c = (x0 + x1) / 2, r = (x1 - x0) / 2; return Array.from({ length: 9 }, (_, i): P2 => { const a = Math.PI * (i / 8); return [c - r * Math.cos(a), z + dir * Math.abs(r) * Math.sin(a)]; }); };
const YELLOW = '#e0a412';
const LANES: Partial<Record<WorldId, Lane[]>> = {
  // Lagos drives on the right: south on the west side, round at the lagoon, and back north.
  lagos: [{ path: [[-7.6, -185], [-7.6, -40], [-7.6, 46], ...bend(-7.6, 0.4, 47, 1), [0.4, 40], [0.4, -60], [0.4, -185]], kinds: [['danfo', YELLOW], ['sedan', '#7d8488'], ['danfo', YELLOW], ['keke', '#e3b71d'], ['van', '#cfcabd'], ['suv', '#33485f'], ['danfo', YELLOW]], count: 7, speed: 8 }],
  newyork: [
    { path: [[-2.6, -185], [-2.6, 185]], kinds: [['cab', '#dfa012'], ['sedan', '#2c3036'], ['van', '#d6d2c8']], count: 3, speed: 9.5 },
    { path: [[2.6, 185], [2.6, -185]], kinds: [['cab', '#dfa012'], ['sedan', '#7b8085'], ['cab', '#dfa012']], count: 3, speed: 9.5 },
    { path: [[-165, 1.9], [165, 1.9]], kinds: [['suv', '#6b2520'], ['cab', '#dfa012']], count: 2, speed: 8 },
    { path: [[165, -1.9], [-165, -1.9]], kinds: [['van', '#3f4e5e'], ['sedan', '#c7c3b8']], count: 2, speed: 8 },
  ],
};
const N: [number, number, number] = [1, 1, 1];
const WALKS: Partial<Record<WorldId, Walk[]>> = {
  lagos: [
    { path: [[-14.2, -70], [-14.2, -9], [-14.2, -70]], who: [['chike', N], ['ngozi', [0.55, 0.75, 1.1]], ['femi', [1.2, 0.7, 0.5]]] },
    { path: [[-14.2, 6], [-14.2, 40], [-32, 40], [-32, 53], [-18, 62.5], [-14, 55], [-14.2, 6]], who: [['ngozi', [1.2, 0.8, 0.5]], ['alhaji', [0.6, 0.85, 1]]] },
    { path: [[5.8, 55], [5.8, 20], [5.8, 55]], who: [['femi', [0.5, 0.75, 0.55]], ['chike', [0.75, 0.62, 0.5]]] },
    { path: [[14, 33], [26, 32.4], [30.6, 31], [31, 47], [18, 47], [9.6, 46], [9.4, 33], [14, 33]], who: [['halima', [0.5, 0.65, 1.15]], ['alhaji', [1.1, 0.8, 0.55]]] },
    { path: [[42, 52], [42, -70], [42, 52]], who: [['ngozi', [0.95, 0.45, 0.6]], ['femi', [0.8, 0.85, 1.2]]] },
    { path: [[-54, 64], [36, 64.6], [36, 63.4], [-54, 63.4]], who: [['chike', [0.5, 0.6, 0.85]], ['halima', [1.15, 0.6, 0.4]]] },
  ],
  newyork: [
    { path: [[-9.4, -47], [-9.4, -21.4], [-9.4, -10], [-9.4, -47]], who: [['ngozi', [0.6, 0.7, 1.05]], ['sal', N]] },
    { path: [[9.4, 9], [9.4, 44], [9.4, 9]], who: [['sal', [0.8, 0.7, 0.55]], ['ngozi', [0.65, 0.65, 0.7]]] },
    { path: [[-9.2, 23], [-9.2, 44], [-12, 46.6], [-44, 46.6], [-12, 46.6], [-9.2, 44], [-9.2, 23]], who: [['femi', [0.55, 0.75, 0.6]], ['chike', [0.7, 0.7, 0.72]]] },
    { path: [[17, -48], [17, -10], [21, -10], [21, -47], [17, -48]], who: [['chike', [0.45, 0.5, 0.62]], ['sal', [0.75, 0.68, 0.6]], ['ngozi', [0.5, 0.52, 0.6]]] },
    { path: [[12, 7], [58, 6.4], [58, 7.4], [12, 7]], who: [['sal', [0.5, 0.65, 0.9]], ['halima', [0.8, 0.7, 0.75]]] },
    { path: [[-58, -7], [-12, -7], [-12, -6.4], [-58, -6.4]], who: [['femi', [0.55, 0.55, 0.62]]] },
  ],
};

/** Vehicle bodies share geometry per kind and colour. */
class Garage {
  private readonly made = new Map<string, { mat: string; tint: Color; geo: BufferGeometry }[]>();
  body(kind: VehicleKind, paint: string, light: LightHere): { group: Group; wheels: Group[]; mats: MeshStandardMaterial[] } {
    const key = kind + paint;
    let parts = this.made.get(key);
    if (!parts) {
      parts = vehicle(kind, paint, false).map((p) => { const geo = new BufferGeometry(); geo.setAttribute('position', new BufferAttribute(new Float32Array(p.pos), 3)); geo.setAttribute('normal', new BufferAttribute(new Float32Array(p.nor), 3)); return { mat: p.mat, tint: new Color(...p.tint), geo }; });
      this.made.set(key, parts);
    }
    const group = new Group(), mats: MeshStandardMaterial[] = [];
    for (const p of parts) {
      const o = p.mat === 'carglass' ? { color: 0x050606, roughness: 0.05 } : p.mat === 'lens' ? { color: p.tint, roughness: 0.1, emissive: 0xfff0d0, emissiveIntensity: 0.9 } : p.mat === 'steel' ? { color: p.tint, roughness: 0.3, metalness: 1 } : { color: p.tint, roughness: p.mat === 'rubber' ? 0.85 : 0.26, metalness: p.mat === 'iron' ? 0.3 : 0.1 };
      const m = placed(new MeshStandardMaterial(o), undefined, 'car', light); mats.push(m);
      const mesh = new Mesh(p.geo, m); mesh.castShadow = p.mat === 'carpaint'; mesh.receiveShadow = true; group.add(mesh);
    }
    const D = VEHICLES[kind], wheels: Group[] = [], rubber = placed(new MeshStandardMaterial({ color: 0x15140f, roughness: 0.85 }), undefined, 'car', light), rim = placed(new MeshStandardMaterial({ color: 0xb9b6ae, roughness: 0.35, metalness: 1 }), undefined, 'car', light);
    mats.push(rubber, rim);
    for (const [x, z] of D.wheels) for (const s of [-1, 1]) { const w = new Group(); w.position.set(x, D.wheel, z * s); w.add(new Mesh(this.tyre(D.wheel), rubber), new Mesh(this.rim(D.wheel, s), rim)); group.add(w); wheels.push(w); }
    if (kind === 'keke') { const w = new Group(); w.position.set(0.95, D.wheel, 0); w.add(new Mesh(this.tyre(D.wheel), rubber)); group.add(w); wheels.push(w); }
    return { group, wheels, mats };
  }
  private readonly round = new Map<string, BufferGeometry>();
  private tyre(r: number): BufferGeometry { return this.lathe(`t${r}`, [[0.62, -0.085], [0.7, -0.1], [0.97, -0.095], [1, -0.05], [1, 0.05], [0.97, 0.095], [0.7, 0.1], [0.62, 0.085]], r); }
  private rim(r: number, s: number): BufferGeometry { return this.lathe(`r${r}${s}`, s > 0 ? [[0.62, 0.06], [0.52, 0.045], [0.25, 0.075], [0.001, 0.08]] : [[0.001, -0.08], [0.25, -0.075], [0.52, -0.045], [0.62, -0.06]], r); }
  private lathe(key: string, prof: [number, number][], r: number): BufferGeometry {
    let g = this.round.get(key);
    if (g) return g;
    g = new BufferGeometry(); const n = 22, pos: number[] = [], idx: number[] = [];
    prof.forEach(([k, z]) => { for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2; pos.push(Math.cos(a) * k * r, Math.sin(a) * k * r, z); } });
    for (let j = 0; j < prof.length - 1; j++) for (let i = 0; i < n; i++) { const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); g.setIndex(idx); g.computeVertexNormals(); this.round.set(key, g);
    return g;
  }
  dispose(): void { for (const p of this.made.values()) for (const q of p) q.geo.dispose(); for (const g of this.round.values()) g.dispose(); }
}

class Route {
  private readonly at: number[] = [0];
  readonly length: number;
  constructor(readonly pts: P2[]) { for (let i = 1; i < pts.length; i++) this.at.push(this.at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); this.length = this.at[this.at.length - 1]; }
  point(s: number, out: { x: number; z: number; yaw: number }): void {
    const d = ((s % this.length) + this.length) % this.length; let i = 1;
    while (i < this.at.length - 1 && this.at[i] < d) i++;
    const a = this.pts[i - 1], b = this.pts[i], k = (d - this.at[i - 1]) / Math.max(1e-6, this.at[i] - this.at[i - 1]);
    out.x = a[0] + (b[0] - a[0]) * k; out.z = a[1] + (b[1] - a[1]) * k; out.yaw = Math.atan2(-(b[0] - a[0]), -(b[1] - a[1]));
  }
}

interface Car { route: Route; s: number; v: number; top: number; group: Group; wheels: Group[]; mats: MeshStandardMaterial[]; light: LightHere; movers: Mover[]; half: number; yaw: number; honk: number; kind: VehicleKind | 'suv'; lamps: CarLamps }
interface Ped { person: Person; route: Route; s: number; v: number; pace: number; clip: ClipName; mover: Mover; pause: number; y: number }

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Everyone who isn't in the story: people walking, and traffic that stops for you. */
export class StreetLife {
  readonly root = new Group();
  readonly movers: Mover[] = [];
  private readonly cars: Car[] = []; private readonly peds: Ped[] = []; private readonly garage = new Garage();
  private readonly o = { x: 0, z: 0, yaw: 0 }; private readonly q = { x: 0, z: 0, yaw: 0 }; private readonly here = { sun: 1, ambient: 2, lamps: 0 }; private readonly face = new Vector3();
  onHorn: ((near: number) => void) | null = null;

  constructor(private readonly world: WorldId, private readonly grid: LightGrid, private readonly open: number, private readonly heightAt: (x: number, z: number, y: number) => number, models: { sedan: Model; suv: Model } | null, _lib: PropLibrary) {
    void _lib;
    for (const l of LANES[world] ?? []) {
      const route = new Route(l.path);
      for (let i = 0; i < l.count; i++) {
        const [kind, paint] = l.kinds[i % l.kinds.length], light = lightHere(), scanned = models && (kind === 'sedan' || kind === 'cab' || kind === 'suv'), b = scanned ? movingCar(kind === 'suv' ? 'suv' : 'sedan', models[kind === 'suv' ? 'suv' : 'sedan'], paint, light, kind === 'cab') : this.garage.body(kind as VehicleKind, paint, light), D = kind === 'suv' ? { length: 4.4, width: 1.95 } : VEHICLES[kind as VehicleKind], lamps = new CarLamps(kind === 'cab' ? 'sedan' : kind), mk = (): Mover => ({ x: 0, z: 0, y: 0, r: D.width / 2, vx: 0, vz: 0, hard: true, on: true });
        const movers = kind === 'keke' ? [mk(), mk()] : [mk(), mk(), mk()];
        lamps.root.visible = false; b.group.add(lamps.root);
        this.movers.push(...movers); this.root.add(b.group);
        this.cars.push({ route, s: (i + 0.35) * (route.length / l.count), v: l.speed, top: l.speed * (0.9 + (i % 3) * 0.08), ...b, light, movers, half: D.length / 2, yaw: 0, honk: 0, kind, lamps });
      }
    }
  }
  async populate(lib: CastLibrary, blob: Texture, live: () => boolean): Promise<void> {
    const list = (WALKS[this.world] ?? []).flatMap((w) => w.who.map(([id, dye], i) => ({ w, id, dye, i, n: w.who.length })));
    const assets = await Promise.all(list.map((l) => lib.load(l.id)));
    if (!live()) return;
    list.forEach((l, k) => {
      const person = new Person(assets[k], lib.motion, blob, new Vector3(...l.dye)), female = ['halima', 'ngozi', 'june', 'dot', 'ines'].includes(l.id), route = new Route(l.w.path);
      const mover: Mover = { x: 0, z: 0, y: 0, r: 0.24, vx: 0, vz: 0, hard: false, on: true };
      this.movers.push(mover); this.root.add(person.root);
      const ped: Ped = { person, route, s: ((l.i + 0.2 + k * 0.17) / l.n) * route.length, v: 0, pace: 1.02 + ((k * 7) % 5) * 0.06, clip: female ? 'walkF' : k % 2 ? 'walk' : 'walkCool', mover, pause: 0, y: 0.14 };
      this.peds.push(ped);
      route.point(ped.s, this.o); ped.y = this.heightAt(this.o.x, this.o.z, 2.2);
    });
  }
  /** Sample light for someone at a point. */
  lit(l: LightHere, x: number, z: number, k: number): void {
    this.grid.sample(x, z, this.here);
    l.uSunHere.value += (this.here.sun - l.uSunHere.value) * k; l.uAmbHere.value += ((this.here.ambient * (1 + 1.25 * Math.exp(-this.here.ambient * 2.4))) / this.open + 0.04 + 0.24 * Math.exp(-this.here.ambient * 2.4) - l.uAmbHere.value) * k;
    l.uLampHere.value += (this.here.lamps * night.value - l.uLampHere.value) * k;
  }

  update(dt: number, player: Vector3, playerFast: number, eye: Vector3): void {
    const o = this.o, q = this.q;
    for (const c of this.cars) {
      c.route.point(c.s, o);
      // Look along the lane: slow for the player, for people and for the car in front.
      let room = 60;
      for (let a = 2; a < 15; a += 1.6) {
        c.route.point(c.s + c.half + a, q);
        if (Math.abs(player.y) < 1.2 && Math.hypot(player.x - q.x, player.z - q.z) < 1.55) room = Math.min(room, a);
        for (const p of this.peds) if (Math.hypot(p.mover.x - q.x, p.mover.z - q.z) < 1.2) room = Math.min(room, a);
      }
      for (const d of this.cars) if (d !== c) { if (d.route === c.route) { const gap = ((d.s - c.s) % c.route.length + c.route.length) % c.route.length - c.half - d.half; if (gap < room) room = gap; } else { c.route.point(c.s + c.half + 5, q); const m = d.movers[0]; if (Math.hypot(m.x - q.x, m.z - q.z) < 3.4 && d.v > 0.4) room = Math.min(room, 5); } }
      c.route.point(c.s + 6, q); const turn = Math.abs(wrap(q.yaw - o.yaw)), goal = Math.min(c.top * (turn > 0.2 ? 0.42 : 1), Math.max(0, (room - 1.6) * 1.15));
      c.v += Math.max(-9 * dt, Math.min(2.6 * dt, goal - c.v));
      c.honk -= dt;
      if (c.v < 0.5 && room < 5 && c.honk < 0 && Math.hypot(player.x - o.x, player.z - o.z) < 9) { c.honk = 4 + Math.random() * 5; this.onHorn?.(Math.hypot(player.x - o.x, player.z - o.z)); }
      c.s = (c.s + c.v * dt) % c.route.length;
      c.route.point(c.s + 1.6, q); const want = Math.atan2(-(q.x - o.x), -(q.z - o.z)); c.yaw = c.yaw === 0 ? want : c.yaw + wrap(want - c.yaw) * Math.min(1, dt * 6);
      const hx = -Math.sin(c.yaw), hz = -Math.cos(c.yaw);
      c.group.position.set(o.x, 0, o.z); c.group.rotation.y = c.yaw + Math.PI / 2;
      const far = Math.hypot(eye.x - o.x, eye.z - o.z); c.group.visible = far < 175;
      for (const w of c.wheels) w.rotation.z -= (c.v * dt) / 0.33;
      c.movers.forEach((m, i) => { const k = c.movers.length === 3 ? (i - 1) * (c.half - 0.85) : (i - 0.5) * 1.3; m.x = o.x + hx * k; m.z = o.z + hz * k; m.vx = hx * c.v; m.vz = hz * c.v; });
      this.lit(c.light, o.x, o.z, Math.min(1, dt * 5));
    }
    for (const p of this.peds) {
      p.route.point(p.s, o); const near = Math.hypot(player.x - o.x, player.z - o.z), seen = Math.hypot(eye.x - o.x, eye.z - o.z);
      // They notice you coming, stop, and watch you go by.
      const wary = near < 2.1 && playerFast > 0.6;
      if (wary) p.pause = 0.7; p.pause -= dt;
      const go = p.pause > 0 ? 0 : p.pace; p.v += (go - p.v) * Math.min(1, dt * 5); p.s += p.v * dt;
      p.mover.x = o.x; p.mover.z = o.z; p.mover.vx = p.mover.vz = 0; p.mover.on = seen < 40;
      p.person.root.visible = seen < 85;
      if (!p.person.root.visible) continue;
      p.y += (this.heightAt(o.x, o.z, p.y + 0.6) - p.y) * Math.min(1, dt * 12); p.mover.y = p.y;
      p.person.root.position.set(o.x, p.y, o.z); p.person.yaw += wrap(o.yaw - p.person.yaw) * Math.min(1, dt * 5);
      const walking = p.v > 0.25; p.person.puppet.play(walking ? p.clip : 'idle', 0.3); p.person.puppet.speed = walking ? p.v / 1.06 : 1;
      p.person.gazeAt = near < 5 ? this.face.copy(player).setY(player.y + 1.5) : null;
      this.lit(p.person.light, o.x, o.z, Math.min(1, dt * 6));
      if (seen < 55 || Math.random() < 0.4) p.person.update(dt);
    }
  }
  setNight(on: boolean): void { for (const c of this.cars) c.lamps.root.visible = on; }
  dispose(): void { for (const c of this.cars) c.lamps.dispose(); for (const c of this.cars) for (const m of c.mats) m.dispose(); for (const p of this.peds) p.person.dispose(); this.garage.dispose(); }
}
