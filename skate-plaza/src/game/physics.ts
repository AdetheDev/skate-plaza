import { Vector3 } from 'three';
import { along, ColliderWorld, lipOf, newGroundHit, onTransition } from './world';
import { TrickSystem } from './tricks';
import type { Footing, GameEvent, GrindKind, GroundHit, InputState, Layout, ManualKind, Mode, Rail, Stance, WallHit } from './types';

export const STEP = 1 / 120;
export const GRAVITY = 12;
const TAU = Math.PI * 2;
const MAX_SPEED = 10.5;
const BODY_RADIUS = 0.18;
/** Kerbs up to this height are bumped over; anything taller needs an ollie. */
const STEP_UP = 0.165;
const WALK_STEP = 0.36;
const TAP_TIME = 0.13;
const CHARGE_TIME = 0.55;
const SNAP_RADIUS = 0.26;
const UP = new Vector3(0, 1, 0);

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

/** How a rider and board differ from the baseline. */
export interface Tune { pop: number; speed: number; turn: number; balance: number; flip: number }
/** Someone or something moving through the world. */
export interface Mover { x: number; z: number; y: number; r: number; vx: number; vz: number; hard: boolean; on: boolean }

/** Results of the closest approach between a moving point and a rail. */
interface RailHit { rail: Rail; s: number; t: number; dist: number }

export class SkatePhysics {
  readonly world: ColliderWorld;
  readonly tricks = new TrickSystem();
  readonly events: GameEvent[] = [];

  mode: Mode = 'ground';
  readonly pos = new Vector3();
  readonly vel = new Vector3();
  /** Unit vectors of the rider's frame. `fwd` is the natural nose direction. */
  readonly fwd = new Vector3(0, 0, -1);
  readonly up = new Vector3(0, 1, 0);

  tune: Tune = { pop: 1, speed: 1, turn: 1, balance: 1, flip: 1 };
  movers: Mover[] = [];
  /** Camera heading, so walking keys are relative to the view. */
  viewYaw = 0;
  /** Set while a conversation or cutscene holds the player still. */
  held = false;
  /** Height still to be eased out after bumping up a kerb; visual only. */
  kerbLag = 0;
  walkSpeed = 0;
  footing: Footing = 'goofy';
  stance: Stance = 'natural';
  /** +1 travelling nose first, -1 travelling tail first. */
  travel: 1 | -1 = 1;

  readonly ground: GroundHit = newGroundHit();
  steer = 0;
  /** 0..1 powerslide amount, signed by direction. */
  slide = 0;
  /** 0..1 push stride phase; negative when not pushing. */
  pushPhase = -1;
  /** 0..1 pop charge while crouched. */
  charge = 0;
  crouched = false;
  airTime = 0;
  popAge = 9;
  yawRate = 0;
  spin = 0;
  popped = false;
  manual: ManualKind = 'none';
  /** -1..1. Past either end and you fall. */
  balance = 0;
  private balanceVel = 0;
  private balanceTime = 0;
  private balanceSeed = 1;
  rail: Rail | null = null;
  railS = 0;
  railV = 0;
  readonly railTangent = new Vector3(1, 0, 0);
  grindKind: GrindKind = '50-50';
  /** Signed offset of the board from the rail direction while grinding. */
  grindYaw = 0;
  landAge = 9;
  landImpact = 0;
  bailAge = 0;
  readonly boardPos = new Vector3();
  readonly boardVel = new Vector3();
  boardSpin = 0;

  private jumpHeld = 0;
  private jumpArmed = false;
  private pushTap = false;
  private pushCooldown = 0;
  private queued: ('kickflip' | 'heelflip' | 'shuvit' | 'fsShuvit')[] = [];
  private freshPush = false;
  private freshBrake = false;
  private railCooldown = 0;
  private lastRail: Rail | null = null;
  private predictTick = 0;
  private alignBoost = 0;


  private readonly safePos = new Vector3();
  private readonly safeFwd = new Vector3();
  private readonly pendingPos = new Vector3();
  private readonly pendingFwd = new Vector3();
  private safeTimer = 0;

  private readonly next = new Vector3();
  private readonly probe = newGroundHit();
  private readonly wall: WallHit = { hit: false, t: 1, nx: 0, nz: 0, solid: null };
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();
  private readonly targetUp = new Vector3(0, 1, 0);
  private readonly railHit: RailHit = { rail: null as unknown as Rail, s: 0, t: 0, dist: 0 };

  constructor(readonly layout: Layout) {
    this.world = new ColliderWorld(layout);
    this.reset();
  }

  get speed(): number {
    return this.vel.length();
  }
  get isSwitch(): boolean {
    return this.stance !== 'natural';
  }
  get balancing(): boolean {
    return this.mode === 'grind' || this.manual !== 'none';
  }

  /** Back to the start of the plaza. */
  reset(): void {
    const s = this.layout.spawn;
    this.safePos.set(s.x, s.y, s.z);
    this.safeFwd.set(-Math.sin(s.heading), 0, -Math.cos(s.heading));
    this.pendingPos.copy(this.safePos);
    this.pendingFwd.copy(this.safeFwd);
    this.tricks.abandon();
    this.respawn();
  }

  /** Put the player somewhere on purpose (missions, loading a save). */
  place(x: number, z: number, heading: number, onFoot = false): void {
    const g = this.world.groundAt(x, z, 3.2, this.probe);
    this.safePos.set(x, g.hit ? g.y : 0, z);
    this.safeFwd.set(-Math.sin(heading), 0, -Math.cos(heading));
    this.pendingPos.copy(this.safePos);
    this.pendingFwd.copy(this.safeFwd);
    this.tricks.abandon();
    this.respawn();
    if (onFoot) this.mode = 'walk';
  }

  private respawn(): void {
    this.pos.copy(this.safePos);
    this.fwd.copy(this.safeFwd);
    this.up.copy(UP);
    this.targetUp.copy(UP);
    this.vel.set(0, 0, 0);
    this.mode = 'ground';
    this.world.groundAt(this.pos.x, this.pos.z, this.pos.y + 0.2, this.ground);
    this.travel = 1;
    this.stance = 'natural';
    this.steer = this.slide = this.charge = this.yawRate = this.spin = this.balance = this.balanceVel = 0;
    this.pushPhase = -1;
    this.crouched = this.jumpArmed = this.popped = this.pushTap = false;
    this.manual = 'none';
    this.rail = null;
    this.airTime = this.bailAge = this.jumpHeld = this.safeTimer = 0;
    this.landAge = this.popAge = 9;
    this.queued.length = 0;
    this.events.push({ type: 'respawn' });
  }

  /** One fixed 1/120 s step. */
  step(input: InputState): void {
    const dt = STEP;
    this.landAge += dt;
    this.popAge += dt;
    this.railCooldown = Math.max(0, this.railCooldown - dt);
    this.pushCooldown = Math.max(0, this.pushCooldown - dt);
    this.kerbLag *= Math.exp(-dt * 16);
    this.readPresses(input);
    this.meetMovers();
    if (this.mode === 'walk') this.stepWalk(dt, input);
    else if (this.mode === 'ground') this.stepGround(dt, input);
    else if (this.mode === 'air') this.stepAir(dt, input);
    else if (this.mode === 'grind') this.stepGrind(dt, input);
    else this.stepBail(dt);
    this.tricks.update(dt, this.mode === 'air' || this.mode === 'grind' || this.manual !== 'none');
  }

  private readPresses(input: InputState): void {
    for (const p of input.pressed) {
      if (p === 'walk') { this.toggleWalk(); continue; }
      if (this.mode === 'walk' || this.held) continue;
      if (p === 'jump') {
        if (this.mode === 'air') {
          if (this.tricks.tryCatch()) this.events.push({ type: 'catch', clean: true });
        } else {
          this.jumpArmed = true;
          this.jumpHeld = 0;
        }
      } else if (p === 'push') this.freshPush = true;
      else if (p === 'brake') this.freshBrake = true;
      else if (this.mode === 'air') this.board(p);
      else if (this.queued.length < 2) this.queued.push(p);
    }
    input.pressed.clear();
    // A flip pressed on the ground only counts if you are winding up for a pop.
    if (this.mode === 'ground' && !input.jump && !this.jumpArmed) this.queued.length = 0;
  }

  private board(p: 'kickflip' | 'heelflip' | 'shuvit' | 'fsShuvit'): void {
    if (p === 'kickflip') this.tricks.flip(1);
    else if (p === 'heelflip') this.tricks.flip(-1);
    else if (p === 'shuvit') this.tricks.shuvit(1);
    else this.tricks.shuvit(-1);
    this.events.push({ type: 'flip' });
  }

  /* ------------------------------ on foot ----------------------------- */

  private toggleWalk(): void {
    if (this.held) return;
    if (this.mode === 'walk') {
      this.mode = 'ground';
      this.up.copy(this.ground.normal);
      this.vel.copy(this.fwd).multiplyScalar(this.walkSpeed * 0.9 + 0.6);
      this.travel = 1;
      this.stance = 'natural';
      this.landAge = 0;
      this.landImpact = 1.5;
      this.events.push({ type: 'mount' });
    } else if (this.mode === 'ground' && this.ground.normal.y > 0.9) {
      this.fwd.multiplyScalar(this.travel).setY(0).normalize();
      this.mode = 'walk';
      this.up.copy(UP);
      this.walkSpeed = Math.min(2.4, this.vel.length());
      this.manual = 'none';
      this.pushPhase = -1;
      this.crouched = this.jumpArmed = false;
      this.slide = this.steer = this.charge = 0;
      this.queued.length = 0;
      this.events.push({ type: 'mount' });
    }
  }

  private stepWalk(dt: number, input: InputState): void {
    const x = this.held ? 0 : (input.right ? 1 : 0) - (input.left ? 1 : 0), y = this.held ? 0 : (input.push ? 1 : 0) - (input.brake ? 1 : 0);
    const goal = x || y ? (input.run ? 2.9 : 1.25) : 0;
    this.walkSpeed += (goal - this.walkSpeed) * ease(dt, goal ? 7 : 10);
    if (x || y) {
      const want = Math.atan2(-(x * Math.cos(this.viewYaw) - y * Math.sin(this.viewYaw)), x * Math.sin(this.viewYaw) + y * Math.cos(this.viewYaw));
      const now = Math.atan2(-this.fwd.x, -this.fwd.z);
      this.fwd.applyAxisAngle(UP, Math.atan2(Math.sin(want - now), Math.cos(want - now)) * ease(dt, 8.5)).setY(0).normalize();
    }
    const fall = this.vel.y;
    this.vel.copy(this.fwd).multiplyScalar(this.walkSpeed);
    this.next.copy(this.pos).addScaledVector(this.vel, dt);
    const w = this.world.sweepWalls(this.pos.x, this.pos.z, this.next.x, this.next.z, this.pos.y, 0.26, WALK_STEP, this.wall, WALK_STEP);
    if (w.hit) {
      const into = this.vel.x * w.nx + this.vel.z * w.nz;
      if (into < 0) { this.vel.x -= w.nx * into * 1.05; this.vel.z -= w.nz * into * 1.05; }
      this.next.copy(this.pos).addScaledVector(this.vel, dt);
    }
    const g = this.world.groundAt(this.next.x, this.next.z, this.pos.y + WALK_STEP + 0.05, this.ground);
    const floor = g.hit ? g.y : this.pos.y;
    if (this.pos.y > floor + 0.42) { this.vel.y = fall - GRAVITY * dt; this.next.y = Math.max(floor, this.pos.y + this.vel.y * dt); }
    else { this.vel.y = 0; this.next.y = this.pos.y + (floor - this.pos.y) * ease(dt, 18); }
    this.pos.copy(this.next);
    if (this.walkSpeed < 0.1) this.trackSafe(dt);
  }

  /** Bump off people; get knocked down by vehicles. */
  private meetMovers(): void {
    if (this.mode === 'bail') return;
    for (const m of this.movers) {
      if (!m.on || Math.abs(m.y - this.pos.y) > 1.3) continue;
      const dx = this.pos.x - m.x, dz = this.pos.z - m.z, r = m.r + 0.24, d2 = dx * dx + dz * dz;
      if (d2 >= r * r || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), nx = dx / d, nz = dz / d;
      const into = -((this.vel.x - m.vx) * nx + (this.vel.z - m.vz) * nz);
      this.pos.x += nx * (r - d);
      this.pos.z += nz * (r - d);
      if (into <= 0 || this.mode === 'grind') continue;
      if (into > (m.hard ? 3.2 : 4.6) && this.mode !== 'walk') return this.bail();
      this.vel.x += nx * into * 1.15;
      this.vel.z += nz * into * 1.15;
      if (into > 0.8) this.events.push({ type: 'bump', speed: into });
    }
  }

  /* ------------------------------ ground ------------------------------ */

  private stepGround(dt: number, input: InputState): void {
    const n = this.ground.normal;
    let speed = this.vel.length();
    const steerIn = this.held ? 0 : (input.left ? 1 : 0) - (input.right ? 1 : 0);
    if (this.held) this.vel.multiplyScalar(Math.exp(-dt * 5));

    // Hold Space to crouch; a quick tap while rolling is a push.
    if (this.jumpArmed && input.jump) {
      this.jumpHeld += dt;
      this.crouched = this.jumpHeld > TAP_TIME;
      this.charge = clamp((this.jumpHeld - TAP_TIME) / CHARGE_TIME, 0, 1);
    } else if (this.jumpArmed) {
      this.jumpArmed = false;
      const tapped = this.jumpHeld <= TAP_TIME;
      if (this.manual !== 'none' || !tapped || this.queued.length > 0) {
        this.pop(n);
        return;
      }
      this.pushTap = true;
      this.crouched = false;
    }

    if (this.manual !== 'none') {
      const held = this.manual === 'manual' ? input.brake : input.push;
      if (!held || speed < 0.7) this.manual = 'none';
      else if (this.stepBalance(dt, steerIn, 5.2, speed)) return this.bail();
      else this.tricks.hold(dt, 90);
    }

    // Powerslide: brake while carving hard.
    const wantSlide = input.brake && steerIn !== 0 && speed > 2 && this.manual === 'none';
    this.slide += ((wantSlide ? steerIn : 0) - this.slide) * ease(dt, wantSlide ? 12 : 9);
    const sliding = Math.abs(this.slide) > 0.35;

    // Balance uses A/D during a manual, so steering is softened there.
    const steerGoal = this.manual === 'none' ? steerIn : steerIn * 0.25;
    this.steer += (steerGoal - this.steer) * ease(dt, 7.5);
    const rate = (speed < 0.4 ? 1.9 : 2.5 - 1.25 * clamp(speed / 9, 0, 1)) * this.tune.turn;
    const turn = this.steer * rate * (sliding ? 0.75 : 1) * dt;
    this.fwd.applyAxisAngle(n, turn);
    this.vel.applyAxisAngle(n, turn);

    // Wheels roll one way and grip the other.
    this.fwd.addScaledVector(n, -this.fwd.dot(n)).normalize();
    const along = this.vel.dot(this.fwd);
    this.a.copy(this.fwd).multiplyScalar(along);
    this.b.copy(this.vel).sub(this.a).multiplyScalar(Math.exp(-dt * 10));
    this.vel.copy(this.a).add(this.b);

    // Gravity along the slope.
    this.vel.addScaledVector(this.a.copy(UP).addScaledVector(n, -n.y), -GRAVITY * dt);

    if (Math.abs(along) > 0.35) {
      const dir: 1 | -1 = along > 0 ? 1 : -1;
      if (dir !== this.travel) {
        this.travel = dir;
        this.stance = this.stance === 'natural' ? 'fakie' : 'natural';
      }
    }

    this.stepPush(dt, input, speed, n);
    speed = this.vel.length();

    // Pump: hold W through a transition and the curve gives speed back.
    const curved = this.curved(this.pos);
    if (curved && input.push && speed > 1.5) {
      this.vel.addScaledVector(this.a.copy(this.vel).normalize(), Math.min(4.2, 0.075 * speed * speed) * dt);
    }

    let drag = 0.15 + 0.008 * speed * speed;
    if (sliding) drag += 6.5 * Math.abs(this.slide);
    else if (input.brake && this.manual === 'none' && steerIn === 0 && !curved) drag += 4.5;
    if (n.y > 0.995 || speed > 0.3) {
      const s = Math.max(0, speed - drag * dt);
      if (speed > 1e-5) this.vel.multiplyScalar(Math.min(s, MAX_SPEED * this.tune.speed) / speed);
    }

    this.moveGround(dt);
    if (this.mode === 'ground') this.trackSafe(dt);
  }

  private stepPush(dt: number, input: InputState, speed: number, n: Vector3): void {
    const canPush = n.y > 0.95 && this.manual === 'none' && !this.crouched && Math.abs(this.slide) < 0.3 && this.landAge > 0.2;
    if (this.pushPhase < 0 && canPush && !this.held && this.pushCooldown <= 0 && (input.push || this.pushTap) && speed < 8.4 * this.tune.speed) {
      this.pushPhase = 0;
      this.events.push({ type: 'push' });
      if (this.stance === 'fakie') this.stance = 'switch';
    }
    this.pushTap = false;
    if (this.pushPhase >= 0) {
      this.pushPhase += dt / 0.62;
      if (this.pushPhase > 0.22 && this.pushPhase < 0.6) {
        const gain = 5.6 * this.tune.speed * (1 - 0.82 * clamp(speed / (8.6 * this.tune.speed), 0, 1));
        this.vel.addScaledVector(this.fwd, this.travel * gain * dt * 1.6);
      }
      if (this.pushPhase >= 1 || !canPush) {
        this.pushPhase = -1;
        this.pushCooldown = 0.08;
      }
    }
  }

  private moveGround(dt: number): void {
    const speed = this.vel.length();
    this.next.copy(this.pos).addScaledVector(this.vel, dt);
    if (this.collideWalls(this.pos, this.next)) return;
    if (this.hitsHandrail(this.pos, this.next)) return this.bail();

    const g = this.world.groundAt(this.next.x, this.next.z, this.next.y + STEP_UP + 0.03, this.probe);
    if (!g.hit) return this.leaveGround();
    const gap = this.next.y - g.y;
    const separating = this.vel.dot(g.normal);
    const lip = this.curved(this.pos) && !(g.solid && onTransition(g.solid, along(g.solid, this.next.x, this.next.z))) && this.vel.y > 0.4;
    // Stick to gentle convex kinks; let go of drops and fast lips.
    if (gap > 0.05 || separating > (lip ? 1.6 : 1.5)) return this.leaveGround();

    if (g.surface === 'stairs' && speed > 0.8) return this.bail();
    // Up a kerb: the wheels clip it and carry some speed over.
    if (gap < -0.07 && g.normal.y > 0.99) {
      this.kerbLag += gap;
      this.vel.multiplyScalar(0.8);
      this.events.push({ type: 'kerb' });
    }
    this.pos.set(this.next.x, g.y, this.next.z);
    // Redirect along the new surface. The normal force does no work, so keep the speed.
    this.vel.addScaledVector(g.normal, -separating);
    const l = this.vel.length();
    if (l > 1e-5 && separating < 0) this.vel.multiplyScalar(speed / l);
    this.ground.y = g.y;
    this.ground.solid = g.solid;
    this.ground.surface = g.surface;
    this.ground.normal.copy(g.normal);
    this.ground.hit = true;
    this.fwd.addScaledVector(g.normal, -this.fwd.dot(g.normal)).normalize();
    this.up.lerp(g.normal, ease(dt, 22)).normalize();
  }

  private curved(at: Vector3): boolean {
    const s = this.ground.solid;
    return !!s && onTransition(s, along(s, at.x, at.z));
  }

  private pop(n: Vector3): void {
    const curved = this.curved(this.pos);
    const power = (3.35 + this.charge * 2.15) * this.tune.pop;
    if (curved) {
      // On a transition the pop drives you up the wall instead of off it.
      const s = this.vel.length();
      if (this.vel.y > 0.3) this.vel.multiplyScalar((s + power * 0.3) / s);
      this.vel.addScaledVector(n, power * 0.28);
    } else {
      this.vel.addScaledVector(this.a.copy(n).multiplyScalar(0.35).addScaledVector(UP, 0.65).normalize(), power);
    }
    this.events.push({ type: 'pop', charge: this.charge });
    this.pos.addScaledVector(n, 0.012);
    this.enterAir(true);
  }

  private leaveGround(): void {
    const s = this.ground.solid;
    if (s && s.profile.kind === 'quarter' && this.curved(this.pos) && this.vel.y > 1.2) this.aimBackIn();
    this.enterAir(false);
  }

  /** Leaving the coping: steer the arc so you drop back onto the transition. */
  private aimBackIn(): void {
    const s = this.ground.solid!;
    if (s.profile.kind !== 'quarter') return;
    const p = s.profile, axis = s.axis === 'x' ? 'x' : 'z';
    const target = lipOf(s) - p.dir * 0.26;
    const drop = Math.max(0, this.pos.y - (p.baseY + p.height - 0.55));
    const t = (this.vel.y + Math.sqrt(this.vel.y ** 2 + 2 * GRAVITY * drop)) / GRAVITY;
    this.vel[axis] = (target - this.pos[axis]) / t;
    this.railCooldown = Math.max(this.railCooldown, Math.min(0.3, t * 0.5));
  }

  private enterAir(popped: boolean): void {
    this.mode = 'air';
    this.popped = popped;
    this.airTime = 0;
    if (popped) this.popAge = 0;
    this.spin = 0;
    this.yawRate = popped ? this.steer * 0.6 : 0;
    this.manual = 'none';
    this.pushPhase = -1;
    this.crouched = this.jumpArmed = false;
    this.charge = 0;
    this.predictTick = 0;
    this.freshPush = this.freshBrake = false;
    this.targetUp.copy(this.up);
    this.tricks.startAir();
    if (popped) for (const q of this.queued) this.board(q);
    this.queued.length = 0;
  }

  /* -------------------------------- air ------------------------------- */

  private stepAir(dt: number, input: InputState): void {
    this.airTime += dt;
    this.slide *= Math.exp(-dt * 10);
    this.steer *= Math.exp(-dt * 5);
    this.vel.y -= GRAVITY * dt;

    // Body spin has inertia: it winds up, carries, and bleeds off slowly.
    const spinIn = (input.spinLeft ? 1 : 0) - (input.spinRight ? 1 : 0);
    if (spinIn !== 0) this.yawRate += clamp(spinIn * 6.2 - this.yawRate, -34 * dt, 34 * dt);
    else this.yawRate *= Math.exp(-dt * 3.2);
    let turn = this.yawRate * dt;
    if (spinIn === 0) turn += this.landingAssist(dt);
    this.fwd.applyAxisAngle(this.up, turn);
    this.spin += turn;

    if (this.predictTick-- <= 0) {
      this.predictTick = 6;
      this.predictLanding();
    }
    this.up.lerp(this.targetUp, ease(dt, 5.5)).normalize();
    this.fwd.addScaledVector(this.up, -this.fwd.dot(this.up)).normalize();

    if (this.tricks.stepAir(dt)) this.events.push({ type: 'catch', clean: false });

    this.next.copy(this.pos).addScaledVector(this.vel, dt);
    if (this.vel.y < 0.6 && this.trySnapRail(this.pos, this.next)) return;
    if (this.airTime > 0.1 && this.hitsHandrail(this.pos, this.next)) return this.bail();
    if (this.collideWalls(this.pos, this.next)) return;
    if (this.sweepGround(this.pos, this.next, this.vel)) return this.land();
    this.pos.copy(this.next);
    if (this.pos.y < -3) this.respawn();
  }

  /** Eases the board back in line when the player is not asking to spin. */
  private landingAssist(dt: number): number {
    const h = this.a.copy(this.vel).addScaledVector(this.up, -this.vel.dot(this.up));
    if (h.length() < 0.8) return 0;
    h.normalize();
    let ang = Math.atan2(this.b.crossVectors(this.fwd, h).dot(this.up), this.fwd.dot(h));
    if (ang > Math.PI / 2) ang -= Math.PI;
    else if (ang < -Math.PI / 2) ang += Math.PI;
    const rate = this.alignBoost > 0 ? 9 : 2.6;
    this.alignBoost = Math.max(0, this.alignBoost - dt);
    if (this.alignBoost <= 0 && Math.abs(ang) > 1.05) return 0;
    return clamp(ang, -rate * dt, rate * dt);
  }

  private predictLanding(): void {
    const v = this.vel;
    for (let t = 0.05; t < 1.4; t += 0.07) {
      const x = this.pos.x + v.x * t;
      const z = this.pos.z + v.z * t;
      const y = this.pos.y + v.y * t - 0.5 * GRAVITY * t * t;
      const g = this.world.groundAt(x, z, y + 0.5, this.probe);
      if (g.hit && y <= g.y) {
        this.targetUp.copy(g.normal);
        return;
      }
    }
    this.targetUp.copy(UP);
  }

  /**
   * Edge case 1a: the board's path is sampled every 3 cm between substep
   * endpoints, so a fast drop cannot pass through a thin curved arc.
   */
  private sweepGround(from: Vector3, to: Vector3, vel: Vector3): boolean {
    const d = from.distanceTo(to);
    const n = Math.max(1, Math.ceil(d / 0.03));
    for (let i = 1; i <= n; i++) {
      const p = this.c.lerpVectors(from, to, i / n);
      const g = this.world.groundAt(p.x, p.z, p.y + 0.3, this.probe);
      if (g.hit && p.y <= g.y && vel.dot(g.normal) <= 0) {
        this.next.set(p.x, g.y, p.z);
        return true;
      }
    }
    return false;
  }

  private land(): void {
    const g = this.probe;
    this.pos.copy(this.next);
    const vn = -this.vel.dot(g.normal);
    const n = g.normal;
    const flat = this.a.copy(this.vel).addScaledVector(n, vn);
    const roll = flat.length();

    if (g.surface === 'stairs' && roll > 0.8) return this.bail();
    if (!this.tricks.boardUnderFeet()) return this.bail();
    if (this.up.dot(n) < 0.6) return this.bail();

    this.fwd.addScaledVector(n, -this.fwd.dot(n)).normalize();
    let off = 0;
    if (roll > 1.3) {
      const c = Math.abs(this.fwd.dot(flat)) / roll;
      off = Math.acos(clamp(c, 0, 1));
      if (off > 0.8) return this.bail();
    }
    if (vn > 11.5) return this.bail();

    // Direct the roll along the board; a crooked landing scrubs speed.
    this.vel.copy(flat);
    if (off > 0.02) {
      const s = Math.sign(this.fwd.dot(flat)) || 1;
      this.vel.copy(this.fwd).multiplyScalar(s * roll * Math.cos(off));
    }
    this.ground.y = g.y;
    this.ground.solid = g.solid;
    this.ground.surface = g.surface;
    this.ground.normal.copy(n);
    this.mode = 'ground';

    const foot = this.footing === 'goofy' ? 1 : -1;
    const real = this.popped || this.airTime > 0.45;
    const clean = real ? this.tricks.commitAir(this.spin * foot, this.popped, this.isSwitch) : (this.tricks.startAir(), false);
    const along = this.vel.dot(this.fwd);
    if (Math.abs(along) > 0.35) {
      const dir: 1 | -1 = along > 0 ? 1 : -1;
      if (dir !== this.travel) {
        this.travel = dir;
        this.stance = this.stance === 'natural' ? 'fakie' : 'natural';
      }
    }
    this.landImpact = vn;
    if (vn > 1) {
      this.landAge = 0;
      this.events.push({ type: 'land', impact: vn, clean });
    }
    this.yawRate = 0;

    // Manuals need a key pressed in the air, so holding W never triggers one by accident.
    if (Math.abs(along) > 1.5 && n.y > 0.97 && real) {
      if (this.freshBrake) this.startManual('manual');
      else if (this.freshPush) this.startManual('nose');
    }
    this.freshBrake = this.freshPush = false;
  }

  private startManual(kind: ManualKind): void {
    this.manual = kind;
    this.startBalance(0.12);
    this.tricks.manual(kind, this.isSwitch);
  }

  /* ------------------------------- grind ------------------------------ */

  /**
   * Edge case 1b: closest approach between the board's swept segment and every
   * rail segment. Point-versus-rail checks would step over a 5 cm tube.
   */
  private findRail(from: Vector3, to: Vector3, onlyHandrail: boolean): RailHit | null {
    const best = this.railHit;
    best.dist = Infinity;
    const d1 = this.a.subVectors(to, from);
    const rails = this.world.railsNear(from.x, from.z);
    for (let r = 0; r < rails.length; r++) {
      const rail = rails[r];
      if (onlyHandrail && rail.kind !== 'handrail') continue;
      if (this.railCooldown > 0 && (rail === this.lastRail || rail.kind === 'coping')) continue;
      for (let i = 1; i < rail.points.length; i++) {
        const q = rail.points[i - 1];
        const d2 = this.b.subVectors(rail.points[i], q);
        const w = this.c.subVectors(from, q);
        const A = d1.dot(d1), E = d2.dot(d2), F = d2.dot(w), C = d1.dot(w), B = d1.dot(d2);
        const den = A * E - B * B;
        let s = den > 1e-9 ? clamp((B * F - C * E) / den, 0, 1) : 0;
        let t = clamp((B * s + F) / E, 0, 1);
        s = A > 1e-9 ? clamp((B * t - C) / A, 0, 1) : 0;
        t = clamp((B * s + F) / E, 0, 1);
        const dx = w.x + d1.x * s - d2.x * t;
        const dy = w.y + d1.y * s - d2.y * t;
        const dz = w.z + d1.z * s - d2.z * t;
        const dist = Math.hypot(dx, dy, dz);
        if (dist < best.dist) {
          best.dist = dist;
          best.rail = rail;
          best.t = s;
          best.s = rail.lengths[i - 1] + (rail.lengths[i] - rail.lengths[i - 1]) * t;
        }
      }
    }
    return best.dist < Infinity ? best : null;
  }

  private trySnapRail(from: Vector3, to: Vector3): boolean {
    const h = this.findRail(from, to, false);
    if (!h || h.dist > SNAP_RADIUS) return false;
    this.railPoint(h.rail, h.s, this.c, this.railTangent);
    const railY = this.c.y;
    const y = from.y + (to.y - from.y) * h.t;
    // You drop onto a rail; you do not get pulled up to one.
    if (y < railY - 0.12) return false;
    const v = this.vel.dot(this.railTangent);
    if (Math.abs(v) < 1.1) return false;
    if (this.tricks.flipping && !this.tricks.boardUnderFeet()) return false;

    this.rail = h.rail;
    this.railS = h.s;
    this.railV = v * 0.97 + Math.sign(v) * 0.15;
    const t = this.a.copy(this.railTangent).multiplyScalar(Math.sign(v));
    const side = this.b.crossVectors(this.fwd, t).dot(UP);
    let ang = Math.atan2(side, this.fwd.dot(t));
    if (ang > Math.PI / 2) ang -= Math.PI;
    else if (ang < -Math.PI / 2) ang += Math.PI;
    const deg = Math.abs(ang) * (180 / Math.PI);
    // Which end is over the rail: positive when the nose is past it.
    const lead = this.next.copy(this.c).sub(from).dot(this.fwd) * this.travel;
    if (deg > 58) this.grindKind = 'Boardslide';
    else if (this.freshPush || (deg > 24 && lead >= 0)) this.grindKind = 'Nose Grind';
    else if (this.freshBrake || deg > 24) this.grindKind = 'Tail Grind';
    else this.grindKind = '50-50';
    const sgn = ang < 0 ? -1 : 1;
    this.grindYaw = this.grindKind === 'Boardslide' ? sgn * (Math.PI / 2) : this.grindKind === '50-50' ? 0 : sgn * 0.42;

    const foot = this.footing === 'goofy' ? 1 : -1;
    this.tricks.commitAir(this.spin * foot, this.popped, this.isSwitch);
    this.tricks.grind(this.grindKind, this.isSwitch);
    this.mode = 'grind';
    this.landAge = 0;
    this.landImpact = Math.min(4, -this.vel.y + 1);
    this.freshBrake = this.freshPush = false;
    this.yawRate = 0;
    this.jumpArmed = false;
    this.crouched = false;
    this.startBalance(clamp((h.dist - 0.05) * 0.8, 0.04, 0.22));
    this.events.push({ type: 'grindStart', kind: this.grindKind, rail: h.rail.kind });
    return true;
  }

  private railPoint(rail: Rail, s: number, out: Vector3, tangent: Vector3): void {
    let i = 1;
    while (i < rail.lengths.length - 1 && s > rail.lengths[i]) i++;
    const a = rail.points[i - 1];
    const b = rail.points[i];
    const l = rail.lengths[i] - rail.lengths[i - 1];
    out.lerpVectors(a, b, clamp((s - rail.lengths[i - 1]) / l, 0, 1));
    tangent.subVectors(b, a).divideScalar(l);
  }

  private stepGrind(dt: number, input: InputState): void {
    const rail = this.rail!;
    this.railV -= GRAVITY * this.railTangent.y * dt;
    this.railV -= Math.sign(this.railV) * Math.min(Math.abs(this.railV), rail.friction * dt);
    this.railS += this.railV * dt;

    const dir = Math.sign(this.railV) || 1;
    if (this.jumpArmed && !input.jump) {
      this.jumpArmed = false;
      const side = (input.left ? 1 : 0) - (input.right ? 1 : 0);
      return this.leaveRail(2.9 + this.charge * 1.2, side * 1.1);
    }
    if (this.jumpArmed) {
      this.jumpHeld += dt;
      this.charge = clamp(this.jumpHeld / 0.4, 0, 1);
      this.crouched = true;
    }
    if (this.railS <= 0 || this.railS >= rail.length) return this.leaveRail(0.35, 0);
    if (Math.abs(this.railV) < 0.35) return this.leaveRail(0.8, rail.kind === 'coping' ? 0 : 0.6);

    this.railPoint(rail, this.railS, this.next, this.railTangent);
    this.pos.lerp(this.next, this.landAge > 0.12 ? 1 : ease(dt, 40));
    this.vel.copy(this.railTangent).multiplyScalar(this.railV);

    // Turn the board to its lock-in angle, keeping whichever end is leading.
    const goal = this.a.copy(this.railTangent).multiplyScalar(dir);
    this.up.lerp(this.b.copy(UP).addScaledVector(goal, -goal.y).normalize(), ease(dt, 16)).normalize();
    goal.applyAxisAngle(this.up, -this.grindYaw);
    if (goal.dot(this.fwd) < 0) goal.negate();
    this.fwd.lerp(goal, ease(dt, 18));
    this.fwd.addScaledVector(this.up, -this.fwd.dot(this.up)).normalize();

    const steerIn = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    if (this.stepBalance(dt, steerIn, this.grindKind === 'Boardslide' ? 6 : 5, Math.abs(this.railV))) return this.bail();
    this.tricks.hold(dt, 130);
  }

  private leaveRail(lift: number, side: number): void {
    this.vel.copy(this.railTangent).multiplyScalar(this.railV);
    this.vel.y += lift;
    if (side) this.vel.addScaledVector(this.a.crossVectors(UP, this.railTangent).normalize(), side * (Math.sign(this.railV) || 1));
    if (this.rail!.kind === 'coping') {
      // Always drop back into the transition.
      const s = this.world.solidsNear(this.pos.x, this.pos.z).find((q) => q.profile.kind === 'quarter' && Math.abs(lipOf(q) - along(q, this.pos.x, this.pos.z)) < 0.2);
      if (s && s.profile.kind === 'quarter') this.vel[s.axis === 'x' ? 'x' : 'z'] -= s.profile.dir * 0.9;
    }
    const popped = lift > 2;
    this.lastRail = this.rail;
    this.rail = null;
    this.railCooldown = 0.35;
    this.enterAir(popped);
    this.alignBoost = 0.35;
    this.events.push({ type: 'grindEnd' });
    if (popped) this.events.push({ type: 'pop', charge: 0.3 });
  }

  /* ------------------------------ balance ----------------------------- */

  private startBalance(kick: number): void {
    this.balanceSeed = (this.balanceSeed * 16807) % 2147483647;
    this.balance = this.balanceSeed % 2 ? kick : -kick;
    this.balanceVel = 0;
    this.balanceTime = 0;
  }

  /** An inverted pendulum that gets twitchier the longer you hold it. */
  private stepBalance(dt: number, steerIn: number, gain: number, speed: number): boolean {
    this.balanceTime += dt;
    const t = this.balanceTime;
    const wander = Math.sin(t * 2.3 + (this.balanceSeed % 7)) * 0.55 + Math.sin(t * 4.1 + (this.balanceSeed % 5)) * 0.3;
    const unstable = (gain / this.tune.balance) * (0.5 + Math.min(1.1, t * 0.28)) * (0.8 + 0.03 * speed);
    // A tips the tick left, D tips it right.
    this.balanceVel += (unstable * this.balance + wander - steerIn * 5.6) * dt;
    this.balanceVel *= Math.exp(-dt * 1.7);
    this.balance += this.balanceVel * dt;
    return Math.abs(this.balance) > 1;
  }

  /* ----------------------------- collisions --------------------------- */

  /** Edge case 1c: swept capsule against vertical faces. */
  private collideWalls(from: Vector3, to: Vector3): boolean {
    const w = this.world.sweepWalls(from.x, from.z, to.x, to.z, from.y, BODY_RADIUS, this.mode === 'ground' ? STEP_UP : 0.08, this.wall);
    if (!w.hit) return false;
    const into = -(this.vel.x * w.nx + this.vel.z * w.nz);
    if (into <= 0) return false;
    if (into > (w.solid!.surface === 'wall' ? 5.2 : 3.4)) {
      to.lerpVectors(from, to, Math.max(0, w.t - 0.02));
      this.pos.copy(to);
      this.bail();
      return true;
    }
    this.vel.x += w.nx * into * 1.25;
    this.vel.z += w.nz * into * 1.25;
    if (into > 0.5) this.events.push({ type: 'bump', speed: into });
    // Finish the step sliding along the face rather than stopping dead.
    to.copy(from).addScaledVector(this.vel, STEP * 0.5);
    return false;
  }

  /** Riding into a handrail from the side at body height, whichever way it runs. */
  private hitsHandrail(from: Vector3, to: Vector3): boolean {
    if (this.railCooldown > 0) return false;
    for (const rail of this.world.railsNear(to.x, to.z)) {
      if (rail.kind !== 'handrail') continue;
      for (let i = 1; i < rail.points.length; i++) {
        const a = rail.points[i - 1], b = rail.points[i];
        const ex = b.x - a.x, ez = b.z - a.z, l = Math.hypot(ex, ez);
        if (l < 1e-3) continue;
        const nx = -ez / l, nz = ex / l;
        const d0 = (from.x - a.x) * nx + (from.z - a.z) * nz, d1 = (to.x - a.x) * nx + (to.z - a.z) * nz;
        // Touching or crossing the rail's line, moving across it rather than along.
        if ((Math.abs(d1) > 0.14 && Math.sign(d0) === Math.sign(d1)) || Math.abs(this.vel.x * nx + this.vel.z * nz) < 0.8) continue;
        const t = ((to.x - a.x) * ex + (to.z - a.z) * ez) / (l * l);
        if (t < 0 || t > 1) continue;
        const y = a.y + (b.y - a.y) * t;
        if (to.y < y - 0.14 && to.y + 1.2 > y) return true;
      }
    }
    return false;
  }

  /* -------------------------------- bail ------------------------------ */

  private bail(): void {
    if (this.mode === 'bail') return;
    const speed = this.vel.length();
    this.boardPos.copy(this.pos);
    this.boardVel.copy(this.vel).multiplyScalar(0.75);
    this.boardVel.y = Math.max(this.boardVel.y, 0) + 1.6;
    this.boardVel.addScaledVector(this.a.crossVectors(this.fwd, this.up), 0.9);
    this.boardSpin = 5 + speed;
    if (this.mode !== 'air') this.vel.y += 1.2;
    this.vel.multiplyScalar(0.8);
    this.mode = 'bail';
    this.bailAge = 0;
    this.manual = 'none';
    this.rail = null;
    this.pushPhase = -1;
    this.crouched = this.jumpArmed = false;
    this.charge = 0;
    this.queued.length = 0;
    this.tricks.drop();
    this.events.push({ type: 'bail', speed });
  }

  private stepBail(dt: number): void {
    this.bailAge += dt;
    this.slideBody(this.pos, this.vel, dt, 0.1, 7);
    if (this.slideBody(this.boardPos, this.boardVel, dt, 0.35, 2.2)) this.boardSpin *= 0.55;
    this.up.lerp(UP, ease(dt, 6)).normalize();
    this.fwd.addScaledVector(this.up, -this.fwd.dot(this.up)).normalize();
    if (this.bailAge > 1.35) this.respawn();
  }

  private slideBody(p: Vector3, v: Vector3, dt: number, bounce: number, friction: number): boolean {
    v.y -= GRAVITY * dt;
    this.next.copy(p).addScaledVector(v, dt);
    const w = this.world.sweepWalls(p.x, p.z, this.next.x, this.next.z, p.y, 0.2, 0.2, this.wall);
    if (w.hit) {
      const into = v.x * w.nx + v.z * w.nz;
      if (into < 0) { v.x -= w.nx * into * 1.3; v.z -= w.nz * into * 1.3; }
      this.next.copy(p).addScaledVector(v, dt);
    }
    const hit = this.sweepGround(p, this.next, v);
    p.copy(this.next);
    if (!hit) return false;
    const g = this.probe;
    const vn = v.dot(g.normal);
    if (vn < 0) v.addScaledVector(g.normal, -vn * (1 + (vn < -1 ? bounce : 0)));
    v.multiplyScalar(Math.exp(-dt * friction * 0.6));
    return vn < -1;
  }

  /** Remember clear flat ground from about a second ago to respawn on. */
  private trackSafe(dt: number): void {
    const n = this.ground.normal;
    if (n.y < 0.999 || (this.ground.surface !== 'concrete' && this.ground.surface !== 'brick')) return;
    this.safeTimer += dt;
    if (this.safeTimer < 0.7) return;
    this.safeTimer = 0;
    this.safePos.copy(this.pendingPos);
    this.safeFwd.copy(this.pendingFwd);
    if (this.world.blocked(this.pos.x, this.pos.y + 0.5, this.pos.z, 0.45)) return;
    this.pendingPos.copy(this.pos);
    this.pendingFwd.copy(this.fwd).multiplyScalar(this.travel);
  }
}

export { TAU };
