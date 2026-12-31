import { AdditiveBlending, BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, RingGeometry, ShaderMaterial, Vector3 } from 'three';
import type { SkatePhysics } from './physics';
import { MISSIONS, type Line, type Mission, type Step } from './story';
import type { GameEvent } from './types';

export interface Objective { title: string; text: string; /** e.g. "2 of 4". */ progress: string; /** Seconds left, or -1. */ time: number }
export interface Target { x: number; z: number; y: number }

/** Amber marker: a ring on the ground and a soft column of light. */
class Beacon {
  readonly root = new Group();
  private readonly ring: Mesh; private readonly beam: Mesh<CylinderGeometry, ShaderMaterial>; private readonly ringMat = new MeshBasicMaterial({ color: 0xffb545, transparent: true, opacity: 0.85, depthWrite: false, side: DoubleSide, fog: false, blending: AdditiveBlending });
  constructor(r: number, h: number) {
    this.ring = new Mesh(new RingGeometry(r * 0.94, r, 56).rotateX(-Math.PI / 2), this.ringMat); this.ring.position.y = 0.03;
    this.beam = new Mesh(new CylinderGeometry(r, r, h, 40, 1, true).translate(0, h / 2, 0), new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, uniforms: { uT: { value: 0 } }, vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }', fragmentShader: 'varying vec2 u; uniform float uT; void main(){ float a = pow( 1. - u.y, 2.6 ) * ( .3 + .07 * sin( uT * 2.4 ) ); gl_FragColor = vec4( vec3( 1., .62, .2 ) * a, 1. ); }' }));
    this.root.add(this.ring, this.beam);
  }
  update(t: number): void { this.beam.material.uniforms.uT.value = t; this.ringMat.opacity = 0.65 + 0.2 * Math.sin(t * 2.4); }
  dispose(): void { this.ring.geometry.dispose(); this.ringMat.dispose(); this.beam.geometry.dispose(); this.beam.material.dispose(); }
}

/** Runs one mission: watches what the player does and moves the story on. */
export class Director {
  readonly root = new Group();
  mission: Mission | null = null;
  index = 0;
  private count = 0; private clock = 0; private taken: boolean[] = [];
  private lastTrick = 0; private lastScore = 0; private grind: { kind: string; t: number; at: Vector3 } | null = null; private pendingGrind = false;
  private beacons: Beacon[] = []; private tags: Mesh[] = []; private t = 0;
  private readonly tagMat = new MeshStandardMaterial({ color: 0xffd27a, emissive: 0xff9a2a, emissiveIntensity: 1.6, roughness: 0.4 });
  /** Shown briefly when something changes. */
  onNote: (text: string) => void = () => undefined;
  onStep: () => void = () => undefined;
  onDone: (m: Mission) => void = () => undefined;
  onTalk: (lines: Line[], to: string, then: () => void) => void = () => undefined;

  constructor(private readonly heightAt: (x: number, z: number) => number) {}

  start(m: Mission, p: SkatePhysics): void { this.mission = m; this.index = 0; this.begin(p); }
  abandon(): void { this.mission = null; this.clear(); }
  get step(): Step | null { return this.mission?.steps[this.index] ?? null; }

  private clear(): void { for (const b of this.beacons) { this.root.remove(b.root); b.dispose(); } for (const t of this.tags) { this.root.remove(t); t.geometry.dispose(); } this.beacons = []; this.tags = []; }
  private begin(p: SkatePhysics): void {
    this.clear(); this.count = 0; this.lastTrick = p.tricks.trickId; this.lastScore = p.tricks.score; this.grind = null; this.pendingGrind = false;
    const s = this.step;
    if (!s) return;
    if (s.do === 'route') this.clock = s.seconds;
    if (s.do === 'collect') { this.taken = s.at.map(() => false); for (const [x, z] of s.at) { const m = new Mesh(new BoxGeometry(0.2, 0.3, 0.018), this.tagMat); m.position.set(x, this.heightAt(x, z) + 0.9, z); m.castShadow = true; this.root.add(m); this.tags.push(m); } }
    this.place();
  }
  /** Moves the marker to whatever comes next. */
  private place(): void {
    for (const b of this.beacons) { this.root.remove(b.root); b.dispose(); } this.beacons = [];
    const s = this.step, at = this.spot();
    if (!s || !at) return;
    const b = new Beacon(s.do === 'route' ? 2 : s.do === 'go' ? Math.min(1.6, s.r * 0.6) : 1.1, s.do === 'route' ? 3.4 : 5);
    b.root.position.set(at.x, at.y, at.z); this.root.add(b.root); this.beacons.push(b);
  }
  private spot(): Target | null {
    const s = this.step;
    if (!s) return null;
    const xz = s.do === 'route' ? s.gates[Math.min(this.count, s.gates.length - 1)] : s.do === 'collect' ? s.at[this.taken.findIndex((v) => !v)] : s.do === 'talk' ? undefined : s.at;
    return xz ? { x: xz[0], z: xz[1], y: this.heightAt(xz[0], xz[1]) } : null;
  }
  /** Where the compass and marker point. Gone once you're there and just need to do the trick. */
  target(p: SkatePhysics): Target | null {
    const s = this.step, t = this.spot();
    if (s && s.do === 'collect') { let best: Target | null = null, d = 1e9; s.at.forEach(([x, z], i) => { const k = Math.hypot(x - p.pos.x, z - p.pos.z); if (!this.taken[i] && k < d) { d = k; best = { x, z, y: this.heightAt(x, z) + 0.6 }; } }); return best; }
    return t;
  }
  objective(): Objective | null {
    const m = this.mission, s = this.step;
    if (!m || !s) return null;
    const n = s.do === 'route' ? s.gates.length : s.do === 'collect' ? s.at.length : s.do === 'trick' ? (s.count ?? 1) : 1;
    return { title: m.title, text: s.text, progress: n > 1 ? `${this.count} of ${n}` : '', time: s.do === 'route' ? Math.max(0, Math.ceil(this.clock)) : -1 };
  }
  /** Things to draw on the map. */
  marks(): Target[] { const s = this.step; if (!s) return []; if (s.do === 'collect') return s.at.filter((_, i) => !this.taken[i]).map(([x, z]) => ({ x, z, y: 0 })); const t = this.spot(); return t ? [t] : []; }

  private within(s: { at?: [number, number]; r?: number }, v: Vector3): boolean { return !s.at || Math.hypot(v.x - s.at[0], v.z - s.at[1]) <= (s.r ?? 12); }
  private advance(p: SkatePhysics): void {
    const m = this.mission!;
    if (this.index + 1 < m.steps.length) { this.index++; this.begin(p); this.onStep(); } else { this.clear(); this.mission = null; this.onDone(m); }
  }
  event(e: GameEvent, p: SkatePhysics): void {
    if (e.type === 'grindStart') { this.grind = { kind: e.rail, t: this.t, at: p.pos.clone() }; this.pendingGrind = false; }
    if (e.type === 'grindEnd' && this.grind) { if (this.t - this.grind.t > 0.28) this.pendingGrind = true; else this.grind = null; }
    if (e.type === 'bail') { this.grind = null; this.pendingGrind = false; }
  }
  update(dt: number, p: SkatePhysics): void {
    this.t += dt;
    for (const b of this.beacons) b.update(this.t);
    this.tags.forEach((m, i) => { m.visible = !this.taken[i]; m.rotation.y = this.t * 1.8 + i; });
    const s = this.step;
    if (!s) return;
    const tr = p.tricks;
    if (s.do === 'go') { if (Math.hypot(p.pos.x - s.at[0], p.pos.z - s.at[1]) < s.r) this.advance(p); }
    else if (s.do === 'trick') {
      if (tr.trickId !== this.lastTrick) {
        this.lastTrick = tr.trickId; const n = tr.latest, flip = /flip|shuvit/i.test(n), air = !/grind|slide|manual/i.test(n), ok = s.want === 'any' || (s.want === 'flip' ? flip : air);
        if (ok) { if (!this.within(s, p.pos)) this.onNote('Nice, but you need to be at the marker'); else if (++this.count >= (s.count ?? 1)) this.advance(p); }
      }
    } else if (s.do === 'grind') {
      if (this.pendingGrind && this.grind && p.mode !== 'air' && p.mode !== 'grind' && p.mode !== 'bail') {
        const g = this.grind; this.grind = null; this.pendingGrind = false;
        if (s.on && g.kind !== s.on) this.onNote(s.on === 'handrail' ? 'That was a ledge. Find a handrail' : 'Close. Try a ledge');
        else if (!this.within(s, g.at)) this.onNote('Clean, but not the one at the marker'); else this.advance(p);
      }
    } else if (s.do === 'combo') {
      if (tr.score !== this.lastScore) { const got = tr.score - this.lastScore; this.lastScore = tr.score; if (got >= s.points) { if (this.within(s, p.pos)) this.advance(p); else this.onNote('Big line, wrong place. Do it at the marker'); } else if (got > s.points * 0.4) this.onNote(`${got.toLocaleString('en')} points. You need ${s.points.toLocaleString('en')} in one combo`); }
    } else if (s.do === 'collect') {
      s.at.forEach(([x, z], i) => { if (!this.taken[i] && Math.hypot(p.pos.x - x, p.pos.z - z) < 1.7) { this.taken[i] = true; this.count++; this.onStep(); } });
      if (this.count >= s.at.length) this.advance(p);
    } else if (s.do === 'route') {
      this.clock -= dt; const g = s.gates[this.count];
      if (Math.hypot(p.pos.x - g[0], p.pos.z - g[1]) < 2.8) { this.count++; if (this.count >= s.gates.length) return this.advance(p); this.place(); this.onStep(); }
      if (this.clock <= 0) { this.onNote('Too slow. Start again from the first stop'); this.count = 0; this.clock = s.seconds; this.place(); }
    }
  }
  dispose(): void { this.clear(); this.tagMat.dispose(); }
}

/* ----------------------------------- progress ----------------------------------- */
export interface Save { v: 1; done: string[]; tapes: string[]; rider: string; board: string; world: string; best: number; started: boolean; /** Storm run: best time in seconds and best place, 0 if never finished. */ storm: { time: number; place: number } }
const KEY = 'unfinished-line';
export const emptySave = (): Save => ({ v: 1, done: [], tapes: [], rider: 'dayo', board: 'marker', world: 'lagos', best: 0, started: false, storm: { time: 0, place: 0 } });
/** Storage can be blocked or empty; the game then simply starts fresh. */
export function readSave(): Save { try { const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Save | null; return s && s.v === 1 ? { ...emptySave(), ...s } : emptySave(); } catch { return emptySave(); } }
export function writeSave(s: Save): void { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window */ } }
/** The next mission in a city, in order. */
export function nextMission(world: string, done: string[]): Mission | null { return MISSIONS.find((m) => m.world === world && !done.includes(m.id)) ?? null; }
