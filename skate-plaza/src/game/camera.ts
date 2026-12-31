import { PerspectiveCamera, Vector3 } from 'three';
import { tallFov } from './device';
import type { ColliderWorld } from './world';
import type { SkatePhysics } from './physics';
import type { Phase } from './types';

const damp = (dt: number, r: number) => 1 - Math.exp(-dt * r);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const PAD = 0.24;

export class ChaseCamera {
  readonly camera = new PerspectiveCamera(60, 1, 0.08, 620);
  private readonly pos = new Vector3(); private readonly posV = new Vector3();
  private readonly look = new Vector3(); private readonly want = new Vector3(); private readonly aim = new Vector3();
  private readonly anchor = new Vector3(); private readonly a = new Vector3(); private readonly b = new Vector3();
  private heading = 0; private reach = 1; private trauma = 0; private kick = 0; private kickV = 0; private time = 0; private blend = 0;
  /** Orbit state for Photo Mode. */
  private theta = 0; private phi = 1.2; private radius = 3; private readonly orbit = new Vector3();
  private readonly orbitGoal = { theta: 0, phi: 1.2, radius: 3 };
  reducedMotion = false;
  /** Free look: radians away from where the camera would sit by itself. */
  private lookYaw = 0; private lookPitch = 0; private idleLook = 9;
  /** A framed shot (dialogue, menus) that takes over from the chase. */
  private shot: { pos: Vector3; at: Vector3; fov: number; ease: number } | null = null;
  sensitivity = 1;
  get yaw(): number { return this.heading; }

  look_(dx: number, dy: number, onFoot: boolean): void {
    this.idleLook = 0;
    if (onFoot) this.heading -= dx * 0.0042 * this.sensitivity; else this.lookYaw = clamp(this.lookYaw - dx * 0.0042 * this.sensitivity, -2.6, 2.6);
    this.lookPitch = clamp(this.lookPitch + dy * 0.003 * this.sensitivity, -0.5, 0.75);
  }
  /** Hold a framed view. `ease` is how quickly to move there; 0 cuts. */
  frame(pos: Vector3, at: Vector3, fov: number, ease = 0): void {
    if (!ease) { this.pos.copy(pos); this.look.copy(at); this.camera.fov = tallFov(fov, this.camera.aspect); this.camera.updateProjectionMatrix(); this.posV.set(0, 0, 0); }
    this.shot = { pos: pos.clone(), at: at.clone(), fov, ease };
  }
  release(cut = false): void { if (this.shot && !cut) this.blend = 1; this.shot = null; }
  get framed(): boolean { return !!this.shot; }

  constructor(private readonly world: ColliderWorld) {}

  shake(amount: number): void {
    if (this.reducedMotion) return;
    this.trauma = Math.min(1, this.trauma + amount);
    this.kickV -= amount * 1.5;
  }

  /** Jump-cut to a sensible place, used on boot and long respawns. */
  snap(p: SkatePhysics, focus: Vector3): void {
    this.heading = Math.atan2(-p.fwd.x * p.travel, -p.fwd.z * p.travel);
    this.compose(p, focus, 0);
    this.pos.copy(this.want); this.posV.set(0, 0, 0); this.look.copy(this.aim);
  }
  startPlay(): void { this.blend = 1; }

  private compose(p: SkatePhysics, focus: Vector3, speedT: number): void {
    if (p.mode === 'walk') {
      const h = this.heading, d = 2.15 + clamp(p.walkSpeed - 1.3, 0, 1.6) * 0.25, pitch = 0.14 + this.lookPitch;
      this.anchor.set(p.pos.x, p.pos.y, p.pos.z);
      this.want.set(p.pos.x + Math.sin(h) * d * Math.cos(pitch) + Math.cos(h) * 0.42, p.pos.y + 1.5 + Math.sin(pitch) * d, p.pos.z + Math.cos(h) * d * Math.cos(pitch) - Math.sin(h) * 0.42);
      this.aim.set(p.pos.x - Math.sin(h) * 2.4 + Math.cos(h) * 0.36, p.pos.y + 1.42 - Math.sin(pitch) * 1.4, p.pos.z - Math.cos(h) * 2.4 - Math.sin(h) * 0.36);
      return;
    }
    // Sit off the rider's back shoulder: he keeps to one side, the line stays open.
    const side = p.footing === 'goofy' ? 1 : -1;
    const yaw = this.heading + side * 0.21 + this.lookYaw;
    // On a wall his body leans out towards the lens, so give him room.
    const wall = 1 - clamp(p.up.y, 0, 1);
    const dist = 1.95 + speedT * 0.85 + wall * 1.7, h = this.heading;
    const fx = -Math.sin(h), fz = -Math.cos(h);
    this.anchor.set(p.pos.x + p.up.x * 0.8, Math.max(p.pos.y, focus.y - 1.05) - wall * 0.35, p.pos.z + p.up.z * 0.8);
    this.want.set(this.anchor.x + Math.sin(yaw) * dist, this.anchor.y + 1.56 + speedT * 0.12 + Math.max(-1.1, this.lookPitch * 1.6), this.anchor.z + Math.cos(yaw) * dist);
    // Aim past him and to his open side.
    const swing = clamp(1 - Math.abs(this.lookYaw) * 1.2, 0, 1);
    this.aim.set(this.anchor.x + (fx * 0.8 - fz * side * 0.4) * swing, this.anchor.y + 0.63 + (1 - swing) * 0.35, this.anchor.z + (fz * 0.8 + fx * side * 0.4) * swing);
  }

  update(dt: number, phase: Phase, p: SkatePhysics, focus: Vector3): void {
    this.time += dt;
    if (phase === 'photo') return this.updateOrbit(dt);
    this.idleLook += dt;
    if (this.shot) {
      const s = this.shot, k = s.ease ? damp(dt, s.ease) : 1;
      this.pos.lerp(s.pos, k); this.look.lerp(s.at, k); this.posV.set(0, 0, 0);
      // A held camera is never perfectly still.
      const m = this.reducedMotion ? 0 : 1, t = this.time;
      this.camera.position.copy(this.pos); this.a.copy(this.look);
      this.a.x += Math.sin(t * 0.7) * 0.011 * m; this.a.y += Math.sin(t * 0.93 + 1) * 0.009 * m;
      this.camera.lookAt(this.a); this.setFov(s.fov, dt);
      return;
    }
    // Free look drifts back behind the rider once you let go.
    if (this.idleLook > 1.1) { const k = damp(dt, 2.4); this.lookYaw -= this.lookYaw * k; if (p.mode !== 'walk') this.lookPitch -= this.lookPitch * k; }
    const speedT = clamp((p.speed - 2) / 7, 0, 1);

    // Follow where he is going, lagging on carves; ignore tiny or vertical motion.
    const flat = Math.hypot(p.vel.x, p.vel.z);
    let want = Math.atan2(-p.fwd.x * p.travel, -p.fwd.z * p.travel);
    if (p.mode !== 'ground' && flat > 1.2) want = Math.atan2(-p.vel.x, -p.vel.z);
    if (p.mode === 'walk') {
      // On foot the camera only swings round by itself when you walk away from it.
      const off = wrap(want - this.heading);
      if (p.walkSpeed > 0.4 && this.idleLook > 0.9 && Math.abs(off) < 2.2) this.heading += off * damp(dt, 0.9);
    }
    const steep = p.mode === 'ground' ? p.ground.normal.y < 0.75 : flat < 1.2;
    if (p.mode !== 'bail' && p.mode !== 'walk' && !steep) this.heading += wrap(want - this.heading) * damp(dt, 3 + speedT * 1.4);
    this.compose(p, focus, speedT);

    {
      // Critically damped spring; starts soft so Play glides in from the drift.
      this.blend = Math.max(0, this.blend - dt / 1.5);
      const w = 11 - this.blend * 8.2;
      this.a.subVectors(this.want, this.pos).multiplyScalar(w * w).addScaledVector(this.posV, -2 * w);
      this.b.copy(p.vel).multiplyScalar(this.blend > 0 ? 0 : 0.86 * 2 * w);
      this.posV.addScaledVector(this.a.add(this.b), dt);
      this.pos.addScaledVector(this.posV, dt);
      this.look.lerp(this.aim, damp(dt, 16 - this.blend * 12.5));
    }

    this.a.set(this.anchor.x, this.anchor.y + (p.mode === 'walk' ? 1.45 : 1.05), this.anchor.z);
    this.resolve(dt, this.a, this.pos, this.camera.position);

    this.trauma = Math.max(0, this.trauma - dt * 2.4);
    this.kickV += (-210 * this.kick - 20 * this.kickV) * dt;
    this.kick += this.kickV * dt;
    const s = this.trauma * this.trauma, n = this.time * 38;
    this.camera.position.y += this.kick * 0.5;
    this.a.copy(this.look);
    this.a.x += Math.sin(n * 1.1) * s * 0.075; this.a.y += Math.sin(n * 1.37 + 2) * s * 0.09 + this.kick * 0.4; this.a.z += Math.cos(n * 0.93) * s * 0.075;
    this.camera.lookAt(this.a);
    this.camera.rotateZ(Math.sin(n * 0.8) * s * 0.014 + (this.reducedMotion ? 0 : p.steer * clamp(p.speed / 8, 0, 1) * 0.018));
    this.setFov(60 + (this.reducedMotion ? 0 : speedT * 8), dt);
  }

  /**
   * Edge case 3: march from the rider's chest to the desired camera position
   * against the physics colliders and stop short of the first thing in the way.
   * Pulls in immediately, eases back out, so walls never flash through the lens.
   */
  private resolve(dt: number, from: Vector3, want: Vector3, out: Vector3): void {
    const free = this.clearance(from, want);
    this.reach = free < this.reach ? free : this.reach + (free - this.reach) * damp(dt, 5);
    out.lerpVectors(from, want, this.reach);
  }
  clearance(from: Vector3, to: Vector3): number {
    const n = Math.max(8, Math.ceil(from.distanceTo(to) / 0.08));
    // Right up against a ramp the start is already within the margin; use a thinner one.
    const pad = this.world.blocked(from.x, from.y, from.z, PAD) ? 0.09 : PAD;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (this.world.blocked(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, from.z + (to.z - from.z) * t, pad)) return (i - 1) / n;
    }
    return 1;
  }

  /* ---------------------------- photo mode ---------------------------- */
  beginOrbit(focus: Vector3): void {
    this.orbit.copy(focus);
    const d = this.a.subVectors(this.camera.position, focus);
    this.radius = Math.max(0.8, d.length());
    this.theta = Math.atan2(d.x, d.z);
    this.phi = Math.acos(clamp(d.y / this.radius, -1, 1));
    Object.assign(this.orbitGoal, { theta: this.theta, phi: this.phi, radius: this.radius });
  }
  drag(dx: number, dy: number): void {
    this.orbitGoal.theta -= dx * 0.0055;
    this.orbitGoal.phi = clamp(this.orbitGoal.phi - dy * 0.0045, 0.12, 1.85);
  }
  zoom(d: number): void { this.orbitGoal.radius = clamp(this.orbitGoal.radius * Math.exp(d * 0.0011), 0.8, 9); }

  private updateOrbit(dt: number): void {
    const k = damp(dt, 13), g = this.orbitGoal;
    this.theta += (g.theta - this.theta) * k; this.phi += (g.phi - this.phi) * k; this.radius += (g.radius - this.radius) * k;
    // If a wall would squeeze the lens into the skater, rise over it instead.
    let phi = this.phi, free = 0;
    for (let i = 0; i < 18; i++) {
      const s = Math.sin(phi);
      this.want.set(this.orbit.x + Math.sin(this.theta) * s * this.radius, this.orbit.y + Math.cos(phi) * this.radius, this.orbit.z + Math.cos(this.theta) * s * this.radius);
      free = this.clearance(this.orbit, this.want);
      if (free * this.radius >= Math.min(0.75, this.radius * 0.95) || phi <= 0.12) break;
      phi = Math.max(0.12, phi - 0.1);
    }
    this.camera.position.lerpVectors(this.orbit, this.want, free);
    this.camera.lookAt(this.orbit);
    // Hand the pose back so leaving Photo Mode does not jump.
    this.pos.copy(this.camera.position); this.look.copy(this.orbit); this.posV.set(0, 0, 0); this.blend = 0.6;
    this.setFov(52, dt);
  }

  private setFov(f: number, dt: number): void {
    f = tallFov(f, this.camera.aspect);
    const next = this.camera.fov + (f - this.camera.fov) * damp(dt, 4);
    if (Math.abs(next - this.camera.fov) > 1e-3) { this.camera.fov = next; this.camera.updateProjectionMatrix(); }
  }
  resize(aspect: number): void { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
}
