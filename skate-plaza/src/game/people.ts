import { Bone, Group, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, NoColorSpace, PlaneGeometry, Quaternion, SkinnedMesh, SRGBColorSpace, TextureLoader, Vector3, type LoadingManager, type MeshStandardMaterial, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { fit } from './device';
import { human, lightHere, strands, type LightHere } from './materials';

export type PersonId = 'teo' | 'ines' | 'dayo' | 'marcus' | 'bode' | 'femi' | 'alhaji' | 'halima' | 'chike' | 'ngozi' | 'walt' | 'theo' | 'sal' | 'ray' | 'dot' | 'june' | 'gus';
export type ClipName = 'walkCool' | 'walk' | 'walkF' | 'run' | 'idle' | 'breathe' | 'look' | 'talkA' | 'talkB' | 'talkC' | 'phone' | 'clap' | 'idleF' | 'talkF';
const PARTS: Partial<Record<PersonId, string[]>> = { ines: ['opacity'], marcus: ['opacity'], bode: ['helmet', 'tools'], halima: ['opacity'], ngozi: ['opacity'], walt: ['equipment'], ray: ['helmet'], dot: ['opacity'], june: ['opacity'] };

/* ------------------------------- recorded motion ------------------------------- */
interface Clip { d: number; n: number; q: Int16Array; p: Int16Array; /** Metres covered per loop. */ stride: number }
export class Motion {
  readonly bones: string[] = [];
  private readonly clips = new Map<string, Clip>();
  constructor(json: Record<string, { d: number; n: number; bones: string[]; q: string; p: string }>) {
    const ints = (s: string) => new Int16Array(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer);
    for (const [k, v] of Object.entries(json)) {
      if (!this.bones.length) this.bones.push(...v.bones);
      const p = ints(v.p);
      this.clips.set(k, { d: v.d, n: v.n, q: ints(v.q), p, stride: /walk|run/.test(k) ? ((p[(v.n - 1) * 3 + 2] - p[2]) / 32767) * 2 : 0 });
    }
  }
  length(c: ClipName): number { return this.clips.get(c)!.d; }
  stride(c: ClipName): number { return this.clips.get(c)!.stride; }
  /** Joint rotations (parent-local) and hip position at time `t`, looping, with travel removed. */
  sample(name: ClipName, t: number, q: Quaternion[], hip: Vector3): void {
    const c = this.clips.get(name)!, f = (((t / c.d) % 1) + 1) % 1 * (c.n - 1), i = Math.floor(f), w = f - i, j = Math.min(c.n - 1, i + 1), N = this.bones.length;
    for (let b = 0; b < N; b++) {
      const a = (i * N + b) * 4, e = (j * N + b) * 4, A = c.q, r = q[b];
      let x = A[e], y = A[e + 1], z = A[e + 2], s = A[e + 3];
      if (A[a] * x + A[a + 1] * y + A[a + 2] * z + A[a + 3] * s < 0) { x = -x; y = -y; z = -z; s = -s; }
      r.set(A[a] + (x - A[a]) * w, A[a + 1] + (y - A[a + 1]) * w, A[a + 2] + (z - A[a + 2]) * w, A[a + 3] + (s - A[a + 3]) * w).normalize();
    }
    const k = 2 / 32767, at = (o: number) => (c.p[i * 3 + o] + (c.p[j * 3 + o] - c.p[i * 3 + o]) * w) * k;
    hip.set(at(0), at(1), at(2) - c.stride * (f / (c.n - 1)) - (c.stride ? c.p[2] * k : 0));
  }
}

/* ---------------------------------- loading ---------------------------------- */
export interface PersonAsset { id: PersonId; scene: Object3D; maps: Record<string, { color: Texture; normal: Texture; data: Texture }>; hair?: Texture; textures: Texture[] }

/** Loads each person once and hands out copies. */
export class CastLibrary {
  private readonly got = new Map<PersonId, Promise<PersonAsset>>();
  private readonly tl: TextureLoader;
  private readonly gltf: GLTFLoader;
  motion!: Motion;
  constructor(private readonly base: string, manager: LoadingManager) { this.tl = new TextureLoader(manager); this.gltf = new GLTFLoader(manager); }
  async init(): Promise<void> { this.motion ??= new Motion(await fetch(`${this.base}cast/motion.json`).then((r) => r.json())); }
  load(id: PersonId): Promise<PersonAsset> {
    let p = this.got.get(id);
    if (!p) { p = this.fetch(id); this.got.set(id, p); p.catch(() => this.got.delete(id)); }
    return p;
  }
  private async fetch(id: PersonId): Promise<PersonAsset> {
    const textures: Texture[] = [];
    const tex = async (file: string, srgb: boolean) => {
      const t = await this.tl.loadAsync(this.base + file);
      t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace; t.flipY = false; t.anisotropy = 8; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
      // Opacity maps have an alpha channel that redrawing would spoil.
      textures.push(file.includes('opacity') ? t : fit(t, file.startsWith('skater_') ? 1024 : 512));
      return t;
    };
    const old = id === 'teo', extra = PARTS[id] ?? [];
    const names = ['body', 'head', ...extra.filter((x) => x !== 'opacity')];
    const [file, hair, ...sets] = await Promise.all([
      this.gltf.loadAsync(this.base + (old ? 'skater.glb' : `cast/${id}.glb`)), extra.includes('opacity') ? tex(`cast/${id}_opacity_c.webp`, true) : undefined,
      ...names.map((n) => Promise.all(old ? [tex(`skater_${n}_color.webp`, true), tex(`skater_${n}_normal.webp`, false), tex(`skater_${n}_data.webp`, false)] : [tex(`cast/${id}_${n}_c.webp`, true), tex(`cast/${id}_${n}_n.webp`, false), tex(`cast/${id}_${n}_d.webp`, false)])),
    ]);
    const maps = Object.fromEntries(names.map((n, i) => { const [color, normal, data] = sets[i] as Texture[]; return [n, { color, normal, data }]; }));
    return { id, scene: file.scene, maps, hair, textures };
  }
  dispose(): void { for (const p of this.got.values()) void p.then((a) => { a.scene.traverse((o) => (o as Mesh).geometry?.dispose()); for (const t of a.textures) t.dispose(); }, () => undefined); this.got.clear(); }
}

/** A copy of someone, with materials lit by where they stand. */
export interface Body { scene: Object3D; bones: Map<string, Bone>; materials: MeshStandardMaterial[]; light: LightHere }
export function makeBody(a: PersonAsset, light: LightHere, dye?: Vector3): Body {
  const scene = clone(a.scene), bones = new Map<string, Bone>(), made = new Map<string, MeshStandardMaterial>();
  scene.traverse((o) => {
    if ((o as Bone).isBone) bones.set(o.name, o as Bone);
    const m = o as SkinnedMesh;
    if (!m.isMesh) return;
    const name = (m.material as MeshStandardMaterial).name, part = [...Object.keys(a.maps), 'opacity'].find((k) => name.includes(k)) ?? 'body';
    let mat = made.get(part);
    if (!mat) made.set(part, (mat = part === 'opacity' && a.hair ? strands(a.hair, light) : human(a.maps[part] ?? a.maps.body, part, light, part === 'body' ? dye : undefined)));
    m.material = mat; m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
  });
  return { scene, bones, materials: [...made.values()], light };
}

/* ----------------------------------- a person ----------------------------------- */
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const UP = new Vector3(0, 1, 0);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Applies recorded motion to a skeleton, cross-fading whenever the clip changes. */
export class Puppet {
  readonly names: (Bone | undefined)[];
  private readonly now: Quaternion[]; private readonly was: Quaternion[];
  private readonly hip = new Vector3(); private readonly hipWas = new Vector3();
  private readonly toParent = new Matrix4(); private readonly parentQ = new Quaternion(); private readonly scale: number;
  private fade = 1; private rate = 4; private readonly q = new Quaternion();
  clip: ClipName = 'idle'; time = 0; speed = 1;
  constructor(private readonly motion: Motion, readonly body: Body) {
    this.names = motion.bones.map((n) => body.bones.get(n));
    this.now = motion.bones.map(() => new Quaternion()); this.was = motion.bones.map(() => new Quaternion());
    // Pelvis motion was recorded in model space; find how that maps onto its parent bone.
    const pelvis = body.bones.get('Bip01_Pelvis')!; body.scene.updateMatrixWorld(true);
    this.toParent.copy(body.scene.matrixWorld).invert().multiply(pelvis.parent!.matrixWorld).invert(); this.parentQ.setFromRotationMatrix(this.toParent);
    this.scale = pelvis.getWorldPosition(new Vector3()).applyMatrix4(new Matrix4().copy(body.scene.matrixWorld).invert()).y / 0.895;
  }
  play(clip: ClipName, fade = 0.3, at?: number): void {
    if (clip === this.clip && at === undefined) return;
    this.snapshot(fade);
    this.clip = clip; this.time = at ?? Math.random() * this.motion.length(clip) * (/walk|run/.test(clip) ? 0 : 1);
  }
  /** Remember the pose on screen, to blend away from it. */
  snapshot(fade = 0.3): void {
    this.names.forEach((b, i) => { if (b) this.was[i].copy(b.quaternion); });
    this.hipWas.copy(this.names[0]!.position); this.fade = 0; this.rate = 1 / Math.max(0.01, fade);
  }
  update(dt: number): void {
    this.time += dt * this.speed;
    this.motion.sample(this.clip, this.time, this.now, this.hip);
    this.now[0].premultiply(this.parentQ); this.hip.multiplyScalar(this.scale).applyMatrix4(this.toParent);
    this.names.forEach((b, i) => { if (b) b.quaternion.copy(this.now[i]); });
    this.names[0]!.position.copy(this.hip);
    this.mix(dt);
  }
  /** Blend whatever pose the bones hold now with the last snapshot. */
  mix(dt: number): void {
    if (this.fade >= 1) return;
    this.fade = Math.min(1, this.fade + dt * this.rate);
    const k = this.fade * this.fade * (3 - 2 * this.fade);
    this.names.forEach((b, i) => { if (b) b.quaternion.copy(this.q.slerpQuaternions(this.was[i], b.quaternion, k)); });
    const h = this.names[0]!.position; h.lerpVectors(this.hipWas, h, k);
  }
}

/** Eyes, lids and jaw. */
export class Face {
  private readonly lids: { bone: Bone; rest: Vector3; down: Vector3 }[] = [];
  private readonly eyes: { bone: Bone; rest: Quaternion; axis: Vector3 }[] = [];
  private readonly jaw: { bone: Bone; rest: Quaternion; axis: Vector3 } | null = null;
  private t = Math.random() * 5; private blink = 1; private nextGaze = 0; private gaze = 0; private gazeGoal = 0; private open = 0; private syllable = 0; private openGoal = 0;
  private readonly q = new Quaternion();
  constructor(body: Body) {
    const inv = (b: Object3D) => { const s = body.scene.getWorldQuaternion(new Quaternion()); return b.getWorldQuaternion(new Quaternion()).premultiply(s.invert()).invert(); };
    body.scene.updateMatrixWorld(true);
    const get = (n: string) => body.bones.get(`Bip01_${n}`);
    for (const n of ['LEyeBlinkTop', 'REyeBlinkTop']) { const bone = get(n); if (bone) this.lids.push({ bone, rest: bone.position.clone(), down: new Vector3(0, -1, 0).applyQuaternion(inv(bone.parent!)) }); }
    for (const n of ['LEye', 'REye']) { const bone = get(n); if (bone) this.eyes.push({ bone, rest: bone.quaternion.clone(), axis: UP.clone().applyQuaternion(inv(bone)) }); }
    const j = get('MJaw'); if (j) this.jaw = { bone: j, rest: j.quaternion.clone(), axis: new Vector3(1, 0, 0).applyQuaternion(inv(j)) };
  }
  update(dt: number, talking: boolean, look = 0): void {
    this.t += dt;
    if (this.t > this.blink + 0.18) this.blink = this.t + 1.4 + Math.random() * 3.8;
    if (this.t > this.nextGaze) { this.nextGaze = this.t + 0.5 + Math.random() * 1.9; this.gazeGoal = (Math.random() - 0.5) * 0.3; }
    this.gaze += (clamp(this.gazeGoal + look, -0.45, 0.45) - this.gaze) * Math.min(1, dt * 22);
    const shut = Math.sin(clamp((this.t - this.blink) / 0.18, 0, 1) * Math.PI);
    for (const l of this.lids) l.bone.position.copy(l.rest).addScaledVector(l.down, 0.0024 + shut * 0.0088);
    for (const e of this.eyes) e.bone.quaternion.copy(e.rest).multiply(this.q.setFromAxisAngle(e.axis, this.gaze));
    // Speech: a new mouth shape every syllable, with short closes between words.
    if (this.t > this.syllable) { this.syllable = this.t + 0.07 + Math.random() * 0.11; this.openGoal = talking ? (Math.random() < 0.24 ? 0.01 : 0.05 + Math.random() * 0.15) : 0; }
    this.open += (this.openGoal - this.open) * Math.min(1, dt * 21);
    if (this.jaw) this.jaw.bone.quaternion.copy(this.jaw.rest).multiply(this.q.setFromAxisAngle(this.jaw.axis, this.open));
  }
}

let blobGeo: PlaneGeometry | null = null;
export class Person {
  readonly root = new Group();
  readonly body: Body;
  readonly puppet: Puppet;
  private readonly faceRig: Face;
  readonly light = lightHere();
  private readonly shade: Mesh;
  /** Heading in radians; 0 faces -Z. */
  yaw = 0;
  talking = false;
  /** World point to look at, or null. */
  gazeAt: Vector3 | null = null;
  private turnHead = 0; private nod = 0; private speaking = 0;
  private readonly neck: Bone; private readonly head: Bone; private readonly v = new Vector3(); private readonly q = new Quaternion(); private readonly q2 = new Quaternion();
  constructor(readonly asset: PersonAsset, motion: Motion, blob: Texture, dye?: Vector3) {
    this.body = makeBody(asset, this.light, dye);
    this.puppet = new Puppet(motion, this.body);
    this.faceRig = new Face(this.body);
    this.neck = this.body.bones.get('Bip01_Neck')!; this.head = this.body.bones.get('Bip01_Head')!;
    this.body.scene.rotation.y = Math.PI;
    blobGeo ??= new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shade = new Mesh(blobGeo, new MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: 0.42, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -3 }));
    this.shade.scale.set(0.95, 1, 0.8); this.shade.position.y = 0.012;
    this.root.add(this.body.scene, this.shade);
  }
  /** Where the face is, for cameras and labels. */
  eyes(out: Vector3): Vector3 { return this.head.getWorldPosition(out).setY(out.y + 0.07); }
  update(dt: number): void {
    this.root.rotation.y = this.yaw;
    this.puppet.update(dt);
    let want = 0, up = 0;
    if (this.gazeAt) {
      this.v.copy(this.gazeAt).sub(this.root.position);
      const a = wrap(Math.atan2(-this.v.x, -this.v.z) - this.yaw);
      if (Math.abs(a) < 1.9) { want = clamp(a, -1.05, 1.05); up = clamp((this.gazeAt.y - this.root.position.y - 1.58) / Math.max(0.6, Math.hypot(this.v.x, this.v.z)), -0.35, 0.35); }
    }
    this.turnHead += (want - this.turnHead) * Math.min(1, dt * 4.5); this.nod += (up - this.nod) * Math.min(1, dt * 4.5);
    this.speaking += dt;
    const beat = this.talking ? Math.sin(this.speaking * 5.3) * 0.018 + Math.sin(this.speaking * 2.1) * 0.03 : 0;
    this.root.updateMatrixWorld(true);
    // Turn neck and head about the world's up axis, sharing the angle.
    for (const [b, k] of [[this.neck, 0.4], [this.head, 0.6]] as const) {
      b.parent!.getWorldQuaternion(this.q2).invert();
      this.q.setFromAxisAngle(this.v.copy(UP).applyQuaternion(this.q2), this.turnHead * k);
      b.quaternion.premultiply(this.q);
      this.q.setFromAxisAngle(this.v.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).applyQuaternion(this.q2), (this.nod + beat) * k);
      b.quaternion.premultiply(this.q);
      b.updateMatrixWorld(true);
    }
    this.faceRig.update(dt, this.talking);
  }
  dispose(): void { for (const m of this.body.materials) m.dispose(); (this.shade.material as MeshBasicMaterial).dispose(); }
}
