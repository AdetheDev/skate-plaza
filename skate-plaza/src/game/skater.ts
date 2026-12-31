import {
  BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Euler, Group, LatheGeometry, Matrix4, Mesh, Object3D, Quaternion, Vector2, Vector3, type Bone,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Face, Puppet, type Body, type ClipName, type Motion } from './people';
import type { Materials } from './textures';
import type { SkatePhysics } from './physics';

/* Rider space: +X towards the nose, +Y up, -Z the way the chest faces. */
const DECK_TOP = 0.108;
const WHEEL_R = 0.029;
const TRUCK_X = 0.205;

const damp = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ------------------------------------------------------------------ *
 *  Pose: plain numbers, so any two poses blend by lerping             *
 * ------------------------------------------------------------------ */
const KEYS = [
  'hipX', 'hipY', 'hipZ', 'hipYaw', 'lean', 'side', 'twist', 'headYaw', 'headPitch',
  'fX', 'fY', 'fZ', 'fYaw', 'fPitch', 'bX', 'bY', 'bZ', 'bYaw', 'bPitch',
  // Hands, relative to each shoulder. F is the nose-side arm.
  'hfX', 'hfY', 'hfZ', 'hbX', 'hbY', 'hbZ',
] as const;
type Key = (typeof KEYS)[number];
type Pose = Record<Key, number>;

const RIDE: Pose = {
  hipX: -0.01, hipY: 0.86, hipZ: 0.07, hipYaw: -0.22, lean: 0.3, side: 0.03, twist: -0.24, headYaw: -0.95, headPitch: -0.08,
  fX: 0.2, fY: 0, fZ: 0.01, fYaw: -0.42, fPitch: 0, bX: -0.235, bY: 0, bZ: 0, bYaw: 0.06, bPitch: 0,
  hfX: 0.2, hfY: -0.43, hfZ: -0.13, hbX: -0.17, hbY: -0.45, hbZ: -0.05,
};
const pose = (p: Partial<Pose>): Pose => ({ ...RIDE, ...p });
const POSES = {
  ride: RIDE,
  idle: pose({ hipY: 0.93, lean: 0.12, hfX: 0.1, hfY: -0.5, hbX: -0.1, hbY: -0.5 }),
  crouch: pose({ hipY: 0.55, hipZ: 0.14, lean: 0.86, side: 0.05, twist: -0.3, headPitch: -0.5, hfX: 0.32, hfY: -0.3, hfZ: -0.12, hbX: -0.36, hbY: -0.24, hbZ: 0.02, bX: -0.31 }),
  snap: pose({ hipY: 0.94, hipZ: 0.03, lean: 0.24, hfX: 0.42, hfY: 0.1, hfZ: -0.12, hbX: -0.42, hbY: 0.02, hbZ: 0.05, bX: -0.33, fX: 0.12 }),
  tuck: pose({ hipY: 0.66, hipZ: 0.11, lean: 0.66, headPitch: -0.35, hfX: 0.44, hfY: -0.02, hfZ: -0.12, hbX: -0.46, hbY: 0.0, hbZ: 0.04 }),
  flip: pose({ hipY: 0.86, hipZ: 0.08, lean: 0.5, headPitch: -0.55, fY: 0.24, fZ: -0.05, fX: 0.24, bY: 0.2, bX: -0.26, hfX: 0.46, hfY: 0.05, hfZ: -0.1, hbX: -0.46, hbY: 0.08, hbZ: 0.05 }),
  reach: pose({ hipY: 0.84, hipZ: 0.07, lean: 0.4, headPitch: -0.4, hfX: 0.46, hfY: -0.08, hbX: -0.46, hbY: -0.06 }),
  land: pose({ hipY: 0.5, hipZ: 0.16, lean: 0.95, headPitch: -0.6, hfX: 0.4, hfY: -0.22, hfZ: -0.2, hbX: -0.44, hbY: -0.14, hbZ: 0.02 }),
  grind: pose({ hipY: 0.74, hipZ: 0.1, lean: 0.46, hfX: 0.48, hfY: 0.02, hfZ: -0.1, hbX: -0.5, hbY: 0.06, hbZ: 0.04 }),
  manual: pose({ hipY: 0.8, hipX: -0.13, hipZ: 0.08, lean: 0.34, bX: -0.29, hfX: 0.48, hfY: 0.0, hbX: -0.44, hbY: 0.04 }),
  /** Downhill racing tuck: folded flat, hands behind the back. */
  speed: pose({ hipY: 0.56, hipZ: 0.17, hipYaw: -0.62, lean: 1.12, twist: -0.42, headYaw: -0.72, headPitch: -0.75, fX: 0.19, fYaw: -0.85, bX: -0.16, bYaw: -0.5, bPitch: 0.35, bY: 0.03, hfX: -0.06, hfY: -0.62, hfZ: 0.4, hbX: 0.06, hbY: -0.62, hbZ: 0.4 }),
  slide: pose({ hipY: 0.68, hipZ: 0.2, lean: 0.62, hfX: 0.46, hfY: -0.1, hfZ: -0.2, hbX: -0.46, hbY: 0.05, hbZ: 0.12 }),
};

/* ------------------------------ static parts ------------------------------ */
function put(g: BufferGeometry, m: Matrix4): BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g;
  return o.applyMatrix4(m);
}
const T = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Object3D().rotation.set(rx, ry, rz)), new Vector3(sx, sy, sz));
const tag = (o: Mesh) => { o.castShadow = o.receiveShadow = true; return o; };

/** Popsicle outline and concave, shared by all three layers of the deck. */
function deckShape(u: number, v: number): [number, number, number] {
  const L = 0.415, W = 0.106;
  const x = u * L, ax = Math.abs(x);
  const t = clamp((ax - (L - 0.115)) / 0.115, 0, 1);
  const half = W * Math.sqrt(Math.max(0, 1 - Math.pow(t, 2.5) * 0.9995));
  const z = v * half;
  const kick = Math.max(0, ax - 0.285);
  const y = kick * kick * 2.9 + kick * 0.1 + (z / W) * (z / W) * 0.011 * (1 - smooth(0.25, 0.36, ax));
  return [x, y, z];
}
function deckLayer(offset: number, up: boolean): BufferGeometry {
  const nu = 72, nv = 12, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    // Bunch samples at the tips so the round ends stay round.
    const s = (i / nu) * 2 - 1, u = Math.sin((s * Math.PI) / 2) * 0.35 + s * 0.65;
    const [x, y, z] = deckShape(u, (j / nv) * 2 - 1);
    pos.push(x, y + offset, z);
    uv.push(up ? x * 5 : 0.5 + x / 0.83, up ? z * 5 : 0.5 + z / 0.212);
    if (i < nu && j < nv) { const a = i * (nv + 1) + j, b = a + 1, c = a + nv + 1, d = c + 1; if (up) idx.push(a, b, d, a, d, c); else idx.push(a, d, b, a, c, d); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
function deckEdge(lo: number, hi: number): BufferGeometry {
  const n = 160, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2, s = Math.cos(a), side = Math.sin(a) >= 0 ? 1 : -1;
    const [x, y, z] = deckShape(s, side);
    pos.push(x, y + lo, z, x, y + hi, z);
    uv.push((i / n) * 6, 0, (i / n) * 6, 1);
    if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

class Board {
  readonly root = new Group();
  readonly deck = new Group();
  readonly trucks: Group[] = [];
  readonly wheels: Object3D[] = [];
  constructor(m: Materials) {
    // The rotation centre is the deck, so flips spin about the board itself.
    const Y = DECK_TOP - 0.012;
    this.deck.position.y = Y;
    this.deck.add(tag(new Mesh(deckLayer(0.012, true), m.grip)), tag(new Mesh(deckLayer(0, false), m.graphic)), tag(new Mesh(deckEdge(0, 0.0122), m.maple)));
    const bolts: BufferGeometry[] = [];
    for (const s of [-1, 1]) for (const dx of [-0.027, 0.027]) for (const dz of [-0.021, 0.021]) bolts.push(put(new CylinderGeometry(0.0042, 0.0042, 0.002, 8), T(s * TRUCK_X + dx, 0.0135, dz)));
    this.deck.add(new Mesh(mergeGeometries(bolts)!, m.aluminium));
    const wheel = new LatheGeometry([new Vector2(0.011, -0.016), new Vector2(0.022, -0.017), new Vector2(0.0265, -0.013), new Vector2(WHEEL_R, -0.006), new Vector2(WHEEL_R, 0.006), new Vector2(0.0265, 0.013), new Vector2(0.022, 0.017), new Vector2(0.011, 0.016)], 28).rotateX(Math.PI / 2);
    const core = mergeGeometries([put(new CylinderGeometry(0.0115, 0.0115, 0.026, 14).rotateX(Math.PI / 2), T(0, 0, 0)), put(new CylinderGeometry(0.005, 0.005, 0.042, 6).rotateX(Math.PI / 2), T(0, 0, 0)), put(new BoxGeometry(0.004, 0.017, 0.03), T(0, 0, 0))])!;
    for (const s of [1, -1]) {
      const t = new Group();
      t.position.set(s * TRUCK_X, WHEEL_R - Y, 0);
      const hang = mergeGeometries([
        put(new CylinderGeometry(0.0085, 0.0085, 0.128, 12).rotateX(Math.PI / 2), T(0, 0.001, 0)),
        put(new CylinderGeometry(0.0035, 0.0035, 0.2, 8).rotateX(Math.PI / 2), T(0, 0, 0)),
        put(new CylinderGeometry(0.012, 0.03, 0.03, 4).rotateY(Math.PI / 4), T(-s * 0.004, 0.017, 0, 0, 0, 0, 0.75, 1, 1.25)),
        put(new CylinderGeometry(0.006, 0.006, 0.045, 8), T(-s * 0.014, 0.024, 0, 0, 0, s * 0.5)),
        put(new BoxGeometry(0.082, 0.007, 0.056), T(0, 0.0625, 0)),
        put(new CylinderGeometry(0.017, 0.022, 0.022, 10), T(s * 0.012, 0.05, 0)),
      ])!;
      t.add(tag(new Mesh(hang, m.aluminium)));
      const bush = new Mesh(new CylinderGeometry(0.0125, 0.0125, 0.02, 12).rotateZ(s * 0.5).translate(-s * 0.01, 0.034, 0), m.rubber);
      t.add(bush);
      for (const z of [-0.086, 0.086]) {
        const w = new Group();
        w.position.z = z;
        w.add(tag(new Mesh(wheel, m.urethane)), new Mesh(core, m.aluminium));
        t.add(w);
        this.wheels.push(w);
      }
      this.trucks.push(t);
      this.deck.add(t);
    }
    this.root.add(this.deck);
  }
}

/* ------------------------------------------------------------------ */
const V = () => new Vector3();

export class Skater {
  /** World-space root. Children are in rider space. */
  readonly root = new Group();
  readonly board: Board;
  private readonly body = new Group();

  private readonly cur: Pose = { ...POSES.idle };
  private readonly goal: Pose = { ...POSES.idle };
  private squash = 0; private squashV = 0;
  private lean = 0; private boardLift = 0; private boardPitch = 0; private wheelSpin = 0;
  private travel = 1; private time = 0; private tumble = 0;
  /** Chest position in world space, for the camera. */
  readonly focus = V();

  /* The human's skeleton, driven in rider space. */
  private readonly bones = new Map<string, Bone>();
  private readonly bindQ = new Map<string, Quaternion>(); private readonly bindP = new Map<string, Vector3>();
  private readonly nowQ = new Map<string, Quaternion>(); private readonly nowP = new Map<string, Vector3>();
  private readonly baseQ = new Quaternion(); private readonly baseInv = new Matrix4();
  private readonly limbs: Record<'legF' | 'legB' | 'armF' | 'armB', Limb>;

  private readonly m4 = new Matrix4(); private readonly q = new Quaternion(); private readonly q2 = new Quaternion(); private readonly qa = new Quaternion(); private readonly qb = new Quaternion(); private readonly qc = new Quaternion();
  private readonly right = V(); private readonly t = Array.from({ length: 24 }, V);
  private readonly axisX = new Vector3(1, 0, 0); private readonly axisY = new Vector3(0, 1, 0); private readonly axisZ = new Vector3(0, 0, 1);

  private readonly puppet: Puppet;
  private readonly faceRig: Face;
  /** 1 while on foot, 0 on the board; eased. */
  private onFoot = 0; private wasWalking = false; private readonly legs: number;
  /** Motion used when standing still on foot. */
  rest: ClipName = 'idle';
  talking = false;
  /** 0..1, used by racers only. */
  tuck = 0;

  constructor(m: Materials, private readonly person: Body, private readonly motion: Motion, private readonly gait: ClipName = 'walkCool') {
    this.board = new Board(m);
    const avatar = person;
    this.puppet = new Puppet(motion, person);
    this.faceRig = new Face(person);
    // The character is modelled facing +Z; riders here face -Z.
    avatar.scene.rotation.y = Math.PI;
    this.body.add(avatar.scene);
    this.root.add(this.body, this.board.root);
    this.root.updateMatrixWorld(true);
    avatar.scene.traverse((o) => {
      if (!(o as Bone).isBone) return;
      const name = o.name.replace(/^Bip01_/, '');
      this.bones.set(name, o as Bone);
      this.bindQ.set(name, o.getWorldQuaternion(new Quaternion())); this.bindP.set(name, o.getWorldPosition(V()));
      this.nowQ.set(name, new Quaternion()); this.nowP.set(name, V());
    });
    const pelvis = this.bones.get('Pelvis')!;
    pelvis.parent!.getWorldQuaternion(this.baseQ);
    this.baseInv.copy(pelvis.parent!.matrixWorld).invert();
    const limb = (side: 'L' | 'R', names: [string, string, string], pole: Vector3): Limb => {
      const [a, j, b] = names.map((n) => `${side}_${n}`) as [string, string, string];
      const A = this.bindP.get(a)!, J = this.bindP.get(j)!, B = this.bindP.get(b)!;
      const total = B.clone().sub(A).normalize();
      const out = pole.clone().addScaledVector(total, -pole.dot(total)).normalize();
      const hinge = new Vector3().crossVectors(total, out).normalize();
      const frame = (d: Vector3) => { const x = d.clone().normalize(), z = hinge.clone().addScaledVector(x, -hinge.dot(x)).normalize(); return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z)).invert(); };
      return { a, j, b, l1: A.distanceTo(J), l2: J.distanceTo(B), f1: frame(J.clone().sub(A)), f2: frame(B.clone().sub(J)) };
    };
    // Goofy: the right side of the body is towards the nose.
    this.limbs = {
      legF: limb('R', ['Thigh', 'Calf', 'Foot'], new Vector3(0, 0, -1)), legB: limb('L', ['Thigh', 'Calf', 'Foot'], new Vector3(0, 0, -1)),
      armF: limb('R', ['UpperArm', 'Forearm', 'Hand'], new Vector3(0, 0, 1)), armB: limb('L', ['UpperArm', 'Forearm', 'Hand'], new Vector3(0, 0, 1)),
    };
    this.legs = (this.limbs.legF.l1 + this.limbs.legF.l2) / TEO_LEG;
    // Relaxed fingers.
    for (const [name, b] of this.bones) {
      const f = /^[LR]_Finger([1-4])(\d?)$/.exec(name);
      if (f) b.quaternion.multiply(this.q.setFromAxisAngle(this.axisZ, -(f[2] ? 0.3 : 0.16) - Number(f[1]) * 0.05));
    }
  }

  /** Impact from a landing, fed into the knee spring. */
  impact(v: number): void { this.squashV += Math.min(5.2, v * 0.72); }

  update(dt: number, p: SkatePhysics): void {
    this.time += dt;
    this.travel += (p.travel - this.travel) * damp(dt, 7);
    this.chooseGoal(p);
    const rate = p.mode === 'bail' ? 9 : p.popAge < 0.12 ? 26 : p.mode === 'air' ? 13 : p.crouched ? 11 : p.landAge < 0.2 ? 18 : 9;
    const k = damp(dt, rate);
    for (const key of KEYS) this.cur[key] += (this.goal[key] - this.cur[key]) * k;

    // Knees: a stiff spring, so heavy landings sink and rebound once.
    this.squashV += (-150 * this.squash - 17 * this.squashV) * dt;
    this.squash = clamp(this.squash + this.squashV * dt, -0.06, 0.3);

    this.placeRoot(dt, p);
    this.placeBoard(dt, p);
    const walking = p.mode === 'walk';
    if (walking !== this.wasWalking) { this.puppet.snapshot(0.38); this.wasWalking = walking; if (walking) { this.puppet.clip = this.rest; this.puppet.time = 0; } }
    this.onFoot += ((walking ? 1 : 0) - this.onFoot) * damp(dt, 9);
    if (walking) this.walk(dt, p); else { this.solve(p); this.puppet.mix(dt); }
    this.faceRig.update(dt, this.talking);
  }

  /** On foot: recorded walking, matched to ground speed, with the board under one arm. */
  private walk(dt: number, p: SkatePhysics): void {
    const v = p.walkSpeed, clip: ClipName = v < 0.12 ? (this.talking ? 'talkA' : this.rest) : v > 2.05 ? 'run' : this.gait, m = this.puppet;
    const moving = /walk|run/.test(clip), was = /walk|run/.test(m.clip);
    // Step from walk to run on the same foot.
    if (clip !== m.clip) m.play(clip, 0.26, moving && was ? (m.time / this.motionLength(m.clip)) * this.motionLength(clip) : 0);
    m.speed = moving ? v / (this.motion.stride(clip) / this.motionLength(clip)) / this.legs : 1;
    m.update(dt);
    this.root.updateMatrixWorld(true);
    this.focus.set(0, 0, 0).applyMatrix4(this.bones.get('Spine2')!.matrixWorld);
    // The right arm holds the board against the hip.
    const hand = this.bones.get('R_Hand')!, b = this.board.root;
    this.m4.copy(this.root.matrixWorld).invert();
    hand.getWorldPosition(this.t[0]).applyMatrix4(this.m4);
    const k = damp(dt, 14);
    this.t[1].set(this.t[0].x * 0.7 + 0.03, this.t[0].y + 0.075, this.t[0].z - 0.035);
    b.position.lerp(this.t[1], this.carrying ? k : 1); this.carrying = true;
    this.q.setFromEuler(CARRY); b.quaternion.slerp(this.q, k);
    this.board.deck.position.set(0, 0, 0); this.board.deck.rotation.set(0, 0, 0);
  }
  private carrying = false;
  private motionLength(c: ClipName): number { return this.motion.length(c); }


  private blend(p: Pose, w: number): void {
    if (w <= 0) return;
    for (const key of KEYS) this.goal[key] += (p[key] - this.goal[key]) * w;
  }

  private chooseGoal(p: SkatePhysics): void {
    const g = this.goal, s = this.travel;
    Object.assign(g, POSES.ride);
    const rolling = clamp(p.speed / 1.4, 0, 1);
    this.blend(POSES.idle, 1 - rolling);
    // Breathing and road buzz.
    g.hipY += Math.sin(this.time * 1.7) * 0.006 * (1 - rolling) + Math.sin(this.time * 31) * 0.0018 * rolling;

    if (p.mode === 'ground') {
      if (this.tuck > 0) this.blend(POSES.speed, this.tuck);
      if (p.crouched) { this.blend(POSES.crouch, 0.55 + 0.45 * p.charge); g.hipY -= p.charge * 0.02; }
      if (p.manual !== 'none') {
        this.blend(POSES.manual, 1);
        if (p.manual === 'nose') { g.hipX = 0.13; g.fX = 0.29; g.bX = -0.2; }
        this.balanceArms(p.balance);
      }
      this.blend(POSES.slide, Math.min(1, Math.abs(p.slide) * 1.2));
      const c = p.steer * clamp(p.speed / 3, 0, 1);
      g.hipZ += c * 0.05; g.hipY -= Math.abs(c) * 0.05; g.hfY += Math.abs(c) * 0.1; g.hbY += Math.abs(c) * 0.12;
      g.hfX += Math.abs(c) * 0.1; g.hbX -= Math.abs(c) * 0.1;
      if (p.landAge < 0.22) this.blend(POSES.land, clamp(p.landImpact / 8, 0, 0.75) * (1 - p.landAge / 0.22));
      if (p.pushPhase >= 0) this.pushStride(p.pushPhase, s);
    } else if (p.mode === 'air') {
      const t = p.airTime;
      this.blend(POSES.tuck, 1);
      if (p.popped) this.blend(POSES.snap, 1 - smooth(0.03, 0.17, t));
      if (p.tricks.flipping) this.blend(POSES.flip, 0.95);
      else if (p.vel.y < -1) this.blend(POSES.reach, smooth(-1, -3.6, p.vel.y));
      const turn = clamp(p.yawRate / 6, -1, 1);
      g.twist += turn * 0.35; g.headYaw += turn * 0.25;
    } else if (p.mode === 'grind') {
      this.blend(POSES.grind, 1);
      if (p.crouched) this.blend(POSES.crouch, 0.5 * p.charge);
      if (p.grindKind === 'Nose Grind') { g.hipX += 0.09 * s; g.hipY -= 0.03; }
      if (p.grindKind === 'Tail Grind') g.hipX -= 0.1 * s;
      if (p.grindKind === 'Boardslide') { g.hipY -= 0.05; g.twist -= 0.4 * s; }
      this.balanceArms(p.balance);
    } else {
      // Bail: arms and legs windmill, then settle on the ground.
      const w = Math.exp(-p.bailAge * 2.4), q = this.time * 11;
      Object.assign(g, POSES.tuck);
      g.hipY = 0.42 + 0.3 * w; g.lean = 0.7 + Math.sin(q * 0.7) * 0.5 * w; g.side = Math.sin(q * 0.5) * 0.5 * w + 0.15;
      g.fX = 0.34 + Math.sin(q) * 0.2 * w; g.bX = -0.34 + Math.cos(q) * 0.2 * w;
      g.fY = 0.14 + Math.max(0, Math.sin(q)) * 0.35 * w; g.bY = 0.08 + Math.max(0, Math.cos(q)) * 0.35 * w;
      g.fZ = -0.24; g.bZ = -0.12; g.fPitch = 0.5; g.bPitch = 0.4;
      g.hfX = 0.4; g.hfY = 0.2 * w + Math.sin(q * 1.2) * 0.3 * w - 0.1; g.hbX = -0.4; g.hbY = 0.2 * w + Math.cos(q * 1.1) * 0.3 * w - 0.1;
    }
    // Riding the other way, hips, shoulders and gaze all open to the new front.
    if (s < 1 && p.mode !== 'bail') {
      const f = (1 - s) / 2;
      g.hipYaw = g.hipYaw * (1 - 2 * f); g.twist = g.twist * (1 - 2 * f); g.headYaw = g.headYaw * (1 - 2 * f); g.side = g.side * (1 - 2 * f);
    }
  }

  private balanceArms(b: number): void {
    const g = this.goal, w = Math.sin(this.time * 9) * Math.abs(b) * 0.08;
    g.hipZ -= b * 0.07; g.lean += b * 0.2;
    g.hfY += b * 0.2 + w; g.hbY += -b * 0.05 + Math.abs(b) * 0.24 - w; g.hfZ -= b * 0.16; g.hbZ -= b * 0.16;
  }

  /** One push: step off, drive the foot back, swing it home. */
  private pushStride(ph: number, s: number): void {
    const g = this.goal;
    const w = smooth(0, 0.16, ph) * (1 - smooth(0.8, 1, ph));
    const dir = s >= 0 ? 1 : -1;
    const lead = dir > 0 ? 'f' : 'b', rear = dir > 0 ? 'b' : 'f';
    const drive = smooth(0.18, 0.62, ph);
    const lift = Math.sin(clamp(ph / 0.2, 0, 1) * Math.PI) * 0.12 + Math.sin(clamp((ph - 0.62) / 0.38, 0, 1) * Math.PI) * 0.2;
    const mix = (a: number, b: number) => a + (b - a) * w;
    g[`${rear}X`] = mix(g[`${rear}X`], dir * (0.2 - drive * 0.82));
    g[`${rear}Y`] = mix(g[`${rear}Y`], -DECK_TOP + lift);
    g[`${rear}Z`] = mix(g[`${rear}Z`], -0.21);
    g[`${rear}Yaw`] = mix(g[`${rear}Yaw`], -dir * 1.25);
    g[`${rear}Pitch`] = mix(0, drive * 0.75);
    g[`${lead}Yaw`] = mix(g[`${lead}Yaw`], -dir * 1.1);
    g.hipYaw = mix(g.hipYaw, -dir * 0.95);
    g.hipX = mix(g.hipX, dir * (0.12 - drive * 0.04));
    g.hipZ = mix(g.hipZ, -0.045);
    g.hipY = mix(g.hipY, 0.8 - Math.sin(ph * Math.PI) * 0.05);
    g.lean = mix(g.lean, 0.5);
    g.twist = mix(g.twist, -dir * 0.1 + dir * (drive - 0.5) * 0.4);
    g.headYaw = mix(g.headYaw, -dir * 0.35);
    // Arms counter-swing.
    g.hfZ = mix(g.hfZ, -0.02 + (drive - 0.5) * 0.45); g.hbZ = mix(g.hbZ, -0.02 - (drive - 0.5) * 0.45);
    g.hfX = mix(g.hfX, 0.14); g.hbX = mix(g.hbX, -0.14);
  }

  private placeRoot(dt: number, p: SkatePhysics): void {
    this.right.crossVectors(p.fwd, p.up);
    this.m4.makeBasis(p.fwd, p.up, this.right);
    this.root.quaternion.setFromRotationMatrix(this.m4);
    this.root.position.copy(p.pos);
    this.root.scale.z = p.footing === 'goofy' ? 1 : -1;
    const mirror = this.root.scale.z;

    const carve = p.mode === 'ground' ? p.steer * clamp(p.speed / 5, 0.12, 1) * 0.36 : 0;
    // Weight goes into the turn: left turn tips the body left (-Z side).
    this.lean += (carve - this.lean) * damp(dt, 9);
    this.body.rotation.set(0, 0, 0);
    this.body.position.set(0, 0, 0);
    this.body.rotation.x = -this.lean * mirror;
    if (p.mode === 'ground' && Math.abs(p.slide) > 0.05) {
      this.body.rotation.y = p.slide * 1.25 * mirror;
      this.body.rotation.x = 0;
      this.body.rotation.order = 'YXZ';
      this.body.rotation.x = p.slide * p.travel * 0.2 * mirror;
    }
    if (p.mode === 'walk' || this.onFoot > 0.02) this.body.rotation.set(this.body.rotation.x * (1 - this.onFoot), (-Math.PI / 2) * this.onFoot, 0);
    if (p.mode === 'bail') {
      this.tumble += (Math.min(1, p.bailAge * 2.6) - this.tumble) * damp(dt, 10);
      const fall = this.tumble;
      this.body.rotation.set(-fall * 1.35, Math.sin(p.bailAge * 3) * 0.5 * fall, -fall * 0.5 * p.travel);
      this.body.position.set(0, fall * 0.13, -fall * 0.3);
    } else this.tumble = 0;
  }

  private placeBoard(dt: number, p: SkatePhysics): void {
    const b = this.board, d = b.deck, mirror = this.root.scale.z;
    const root = b.root;
    if (p.mode === 'bail') {
      // The board goes its own way, in world space.
      this.root.updateMatrix();
      this.m4.copy(this.root.matrix).invert();
      root.position.copy(p.boardPos).applyMatrix4(this.m4);
      const a = p.bailAge, settle = smooth(0.35, 1, a);
      d.rotation.set(Math.sin(a * 6) * p.boardSpin * 0.2 * (1 - settle) + Math.PI * settle, a * p.boardSpin * 0.35, 0, 'YXZ');
      root.position.y += 0.02 + settle * 0.02;
      return;
    }
    if (p.mode === 'walk') return;
    this.carrying = false;
    root.quaternion.identity();
    root.position.set(0, 0, 0);

    // Pop: tail strikes first, the front foot then levels the board out.
    let pitch = 0, lift = 0, yaw = 0, roll = 0;
    if (p.mode === 'air' && p.popped) {
      const t = p.airTime;
      pitch = (smooth(0, 0.05, t) - smooth(0.07, 0.26, t)) * 0.75 * p.travel;
      lift = 0.02 * smooth(0, 0.1, t);
    }
    if (p.mode === 'ground' && p.crouched) pitch = p.charge * 0.022 * p.travel * (1 + Math.sin(this.time * 34) * 0.18 * p.charge);
    if (p.manual === 'manual') pitch = (0.2 + p.balance * 0.05) * p.travel;
    if (p.manual === 'nose') pitch = -(0.2 + p.balance * 0.05) * p.travel;
    if (p.mode === 'grind') {
      if (p.grindKind === 'Nose Grind') pitch = -0.2 * p.travel;
      if (p.grindKind === 'Tail Grind') pitch = 0.2 * p.travel;
      lift = p.grindKind === 'Boardslide' ? -0.092 : -0.038;
      roll = p.balance * 0.16;
    }
    if (p.mode === 'air') { yaw = p.tricks.shuv; roll = -p.tricks.roll; }
    if (p.mode === 'ground' && Math.abs(p.slide) > 0.01) yaw = p.slide * 1.25;
    this.boardPitch += (pitch - this.boardPitch) * damp(dt, p.mode === 'air' ? 40 : 18);
    this.boardLift += (lift - this.boardLift) * damp(dt, 22);

    // Pivot manuals and pops on the wheels that stay down.
    const pivot = this.boardPitch > 0 ? -TRUCK_X : TRUCK_X;
    const flying = p.mode === 'air' ? 1 : 0;
    d.position.set(pivot * (1 - Math.cos(this.boardPitch)), DECK_TOP - 0.012 + this.boardLift + Math.abs(Math.sin(this.boardPitch)) * TRUCK_X * (1 - flying * 0.4), 0);
    d.rotation.set(roll * mirror + (p.mode === 'ground' ? -this.lean * mirror * 0.42 : 0), yaw * mirror, this.boardPitch, 'YZX');

    // Trucks steer into the lean; wheels turn with distance travelled.
    const st = p.mode === 'ground' ? this.lean * 0.55 : 0;
    b.trucks[0].rotation.y = st * mirror; b.trucks[1].rotation.y = -st * mirror;
    for (const t of b.trucks) t.rotation.x = this.lean * mirror * (p.mode === 'ground' ? 0.42 : 0);
    const v = p.vel.dot(p.fwd);
    if (p.mode === 'ground' && Math.abs(p.slide) < 0.5) this.wheelSpin = v / WHEEL_R;
    else if (p.mode !== 'ground') this.wheelSpin *= Math.exp(-dt * 0.7);
    for (const w of b.wheels) w.rotation.z -= this.wheelSpin * dt;
  }

  /** Height and tilt of the deck surface under a foot. */
  private deckUnder(x: number, out: { y: number; pitch: number }): void {
    const k = Math.max(0, Math.abs(x) - 0.285);
    const c = Math.cos(this.boardPitch), s = Math.sin(this.boardPitch);
    const d = this.board.deck.position;
    out.y = d.y + 0.013 + x * s + (k * k * 2.9 + k * 0.1) * c;
    out.pitch = this.boardPitch + Math.sign(x) * Math.atan(k * 5.8);
  }
  private readonly under = { y: 0, pitch: 0 };

  /** Rotate a bone by `r` from its modelled orientation, in rider space, and carry its position along. */
  private turn(name: string, r: Quaternion, at?: Vector3): void {
    const b = this.bones.get(name)!, q = this.nowQ.get(name)!, p = this.nowP.get(name)!;
    q.copy(r).multiply(this.bindQ.get(name)!);
    const pn = b.parent!.name.replace(/^Bip01_/, ''), pq = this.nowQ.get(pn);
    if (at) { p.copy(at); b.position.copy(at).applyMatrix4(this.baseInv); } else p.copy(b.position).applyQuaternion(pq!).add(this.nowP.get(pn)!);
    b.quaternion.copy(pq ?? this.baseQ).invert().multiply(q);
  }

  /** Point a two-bone limb from its live root to `goal`, bending towards `pole`. */
  private reach(l: Limb, goal: Vector3, pole: Vector3): void {
    const a = this.nowP.get(l.a)!, d = this.t[16].subVectors(goal, a);
    let n = d.length();
    const max = (l.l1 + l.l2) * 0.996;
    if (n > max) { goal.copy(a).addScaledVector(d, max / n); n = max; }
    n = Math.max(n, Math.abs(l.l1 - l.l2) + 0.06);
    d.normalize();
    const x = (l.l1 * l.l1 - l.l2 * l.l2 + n * n) / (2 * n), h = Math.sqrt(Math.max(1e-6, l.l1 * l.l1 - x * x));
    const out = this.t[17].copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
    const joint = this.t[18].copy(a).addScaledVector(d, x).addScaledVector(out, h);
    const hinge = this.t[19].crossVectors(d, out).normalize();
    const face = (from: Vector3, to: Vector3, bind: Quaternion, q: Quaternion) => {
      const ax = this.t[20].subVectors(to, from).normalize(), az = this.t[21].copy(hinge).addScaledVector(ax, -hinge.dot(ax)).normalize();
      return q.setFromRotationMatrix(this.m4.makeBasis(ax, this.t[22].crossVectors(az, ax), az)).multiply(bind);
    };
    this.turn(l.a, face(a, joint, l.f1, this.qa));
    this.turn(l.j, face(joint, goal, l.f2, this.qb));
  }

  private solve(p: SkatePhysics): void {
    const c = this.cur, t = this.t;
    const loose = p.mode === 'bail', drop = this.squash;

    const hip = t[0].set(c.hipX, ((c.hipY - 0.86) * 0.95 + 0.80) * this.legs + DECK_TOP - drop, c.hipZ + drop * 0.3);
    if (p.mode === 'air' || p.mode === 'grind' || p.manual !== 'none') hip.y += this.boardLift;
    const lean = c.lean + drop * 1.4;

    // Pelvis takes part of the bend, the spine shares out the rest.
    const hipQ = this.q.setFromAxisAngle(this.axisY, c.hipYaw).multiply(this.q2.setFromAxisAngle(this.axisX, -lean * 0.42));
    const cq = this.q2.setFromAxisAngle(this.axisY, c.hipYaw + c.twist);
    const cr = t[1].set(1, 0, 0).applyQuaternion(cq), cf = t[2].set(0, 0, -1).applyQuaternion(cq);
    const up = t[3].set(0, 1, 0).multiplyScalar(Math.cos(lean)).addScaledVector(cf, Math.sin(lean)).addScaledVector(cr, Math.sin(c.side)).normalize();
    cf.addScaledVector(up, -cf.dot(up)).normalize();
    cr.crossVectors(cf, up).normalize();
    const chest = this.qc.setFromRotationMatrix(this.m4.makeBasis(cr, up, t[4].copy(cf).negate()));
    const hf = t[5].set(0, 0, -1).applyQuaternion(this.qb.setFromAxisAngle(this.axisY, c.hipYaw));

    this.turn('Pelvis', hipQ, hip);
    this.turn('Spine', hipQ);
    this.turn('Spine1', this.qa.slerpQuaternions(hipQ, chest, 0.45));
    this.turn('Spine2', this.qa.slerpQuaternions(hipQ, chest, 0.85));
    this.focus.copy(this.nowP.get('Spine2')!);

    // The head stays level and looks where you are going.
    const look = this.q2.setFromAxisAngle(this.axisY, c.hipYaw + c.twist + c.headYaw * 0.9).multiply(this.qa.setFromAxisAngle(this.axisX, -0.24 * lean + c.headPitch * 0.45));
    if (loose) look.copy(chest);
    this.turn('Neck', this.qa.slerpQuaternions(chest, look, 0.4));
    this.turn('Head', look);

    /* arms */
    for (let i = 0; i < 2; i++) {
      const front = i === 0, sgn = front ? 1 : -1, l = front ? this.limbs.armF : this.limbs.armB;
      const sx = front ? c.hfX : c.hbX, sy = front ? c.hfY : c.hbY, sz = front ? c.hfZ : c.hbZ;
      // Shoulders lift as the hands do.
      const lift = smooth(-0.35, 0.2, sy) * 0.34;
      this.turn(front ? 'R_Clavicle' : 'L_Clavicle', this.qa.copy(chest).multiply(this.qb.setFromAxisAngle(this.axisZ, sgn * lift)));
      this.turn(l.a, chest);
      const goal = t[6].copy(this.nowP.get(l.a)!).addScaledVector(cr, sx).addScaledVector(this.axisY, sy).addScaledVector(cf, -sz);
      const pole = t[7].copy(cf).multiplyScalar(-0.85).addScaledVector(cr, sgn * 0.45).addScaledVector(this.axisY, -0.5);
      this.reach(l, goal, pole);
      // Wrists hang a little, following the forearm.
      this.turn(l.b, this.qa.copy(this.nowQ.get(l.j)!).multiply(this.q2.copy(this.bindQ.get(l.j)!).invert()).multiply(this.q2.setFromAxisAngle(this.axisZ, -sgn * 0.1)));
    }

    /* legs */
    for (let i = 0; i < 2; i++) {
      const front = i === 0, l = front ? this.limbs.legF : this.limbs.legB;
      const fx = front ? c.fX : c.bX, fy = front ? c.fY : c.bY, fz = front ? c.fZ : c.bZ;
      const yaw = front ? c.fYaw : c.bYaw, pit = front ? c.fPitch : c.bPitch;
      let y = DECK_TOP + fy, roll = 0;
      if (!loose && fy > -0.04) { this.deckUnder(fx, this.under); y = this.under.y + Math.max(0, fy); roll = this.under.pitch * (1 - clamp(fy * 5, 0, 1)); }
      const foot = this.q.setFromAxisAngle(this.axisZ, roll).multiply(this.qa.setFromAxisAngle(this.axisY, yaw)).multiply(this.qa.setFromAxisAngle(this.axisX, -pit));
      const ankle = t[8].set(0, 0.1, 0.03).applyQuaternion(foot); ankle.x += fx; ankle.y += y; ankle.z += fz + 0.045;
      // Knees follow the toes and open outwards a little.
      const pole = t[9].set(0, 0, -1).applyQuaternion(foot).multiplyScalar(0.75).addScaledVector(hf, 0.45).addScaledVector(this.axisX, front ? 0.34 : -0.34);
      t[10].copy(this.nowP.get('Spine')!); // thighs hang from the lower spine in this rig
      this.turn(l.a, hipQ2.copy(this.nowQ.get('Spine')!).multiply(this.q2.copy(this.bindQ.get('Spine')!).invert()));
      const keep = footQ.copy(foot);
      this.reach(l, ankle, pole);
      this.turn(l.b, keep);
    }

    this.root.updateMatrixWorld();
    this.focus.applyMatrix4(this.body.matrixWorld);
  }
}

/** Leg length the poses were drawn for. */
const TEO_LEG = 0.8475;
/** Deck upright against the thigh, nose forward, artwork showing. */
const CARRY = new Euler(-Math.PI / 2 + 0.1, 0, 0.14, 'YXZ');
const hipQ2 = new Quaternion(), footQ = new Quaternion();
interface Limb { a: string; j: string; b: string; l1: number; l2: number; f1: Quaternion; f2: Quaternion }
