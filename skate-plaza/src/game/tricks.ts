import type { GrindKind, HudState, ManualKind } from './types';

const TAU = Math.PI * 2;
/** Landing tolerances. Outside these the board is not under your feet. */
export const ROLL_TOLERANCE = (24 * Math.PI) / 180;
export const YAW_TOLERANCE = (28 * Math.PI) / 180;

/** Smallest signed distance from `angle` to the nearest multiple of `step`. */
export function offMultiple(angle: number, step: number): number {
  return angle - Math.round(angle / step) * step;
}

interface AirTrick {
  flips: number;
  shuv: number;
  spin: number;
  popped: boolean;
}

/** Board-relative flip state plus trick naming, combo and score. */
export class TrickSystem {
  /** Board roll about its long axis; kickflip is positive. */
  roll = 0;
  /** Board yaw relative to the skater; pop shuvit is positive. */
  shuv = 0;
  private rollTarget = 0;
  private shuvTarget = 0;
  private caughtAt = -1;
  private airTime = 0;
  private manualCatch = false;

  /** Flip speed multiplier from the board. */
  flipRate = 1;
  score = 0;
  private parts: string[] = [];
  private base = 0;
  private switchBonus = false;
  private holdPoints = 0;
  private decay = 0;
  private fade = 0;
  private lastTrick = '';
  private lastPoints = 0;
  private lastMult = 1;
  comboState: HudState['comboState'] = 'idle';
  trickId = 0;
  clean = false;

  static readonly WINDOW = 1.9;

  get flipping(): boolean {
    return this.roll !== this.rollTarget || this.shuv !== this.shuvTarget;
  }
  /** 0..1 progress of the flip in flight. */
  get remaining(): number {
    return Math.max(Math.abs(this.rollTarget - this.roll) / TAU, Math.abs(this.shuvTarget - this.shuv) / Math.PI);
  }

  startAir(): void {
    this.roll = this.shuv = this.rollTarget = this.shuvTarget = 0;
    this.caughtAt = -1;
    this.airTime = 0;
    this.manualCatch = false;
  }

  flip(dir: 1 | -1): void {
    if (this.rollTarget !== 0 && Math.sign(this.rollTarget) !== dir) return;
    if (Math.abs(this.rollTarget - this.roll) > TAU) return;
    this.rollTarget += TAU * dir;
    this.caughtAt = -1;
  }

  shuvit(dir: 1 | -1): void {
    if (this.shuvTarget !== 0 && Math.sign(this.shuvTarget) !== dir) return;
    if (Math.abs(this.shuvTarget - this.shuv) > Math.PI) return;
    this.shuvTarget += Math.PI * dir;
    this.caughtAt = -1;
  }

  /** Advance the board's own rotation. Returns true on the step it is caught. */
  stepAir(dt: number): boolean {
    this.airTime += dt;
    if (!this.flipping) return false;
    this.roll = approach(this.roll, this.rollTarget, dt * TAU * 2.45 * this.flipRate);
    this.shuv = approach(this.shuv, this.shuvTarget, dt * Math.PI * 2.7 * this.flipRate);
    if (!this.flipping) {
      this.caughtAt = this.airTime;
      return true;
    }
    return false;
  }

  /** Space in the air: stomp the board flat if it is nearly round. */
  tryCatch(): boolean {
    if (this.rollTarget === 0 && this.shuvTarget === 0) return false;
    if (this.flipping) {
      if (this.remaining > 0.2) return false;
      this.roll = this.rollTarget;
      this.shuv = this.shuvTarget;
      this.caughtAt = this.airTime;
    }
    if (this.manualCatch) return false;
    this.manualCatch = true;
    return true;
  }

  /**
   * Edge case 2: a landing only counts if the grip is up and the board is in
   * line. Uses the true angle, never "a flip was started", so a board stopped
   * at 300 degrees fails even though the trick is nearly round.
   */
  boardUnderFeet(): boolean {
    return Math.abs(offMultiple(this.roll, TAU)) <= ROLL_TOLERANCE && Math.abs(offMultiple(this.shuv, Math.PI)) <= YAW_TOLERANCE;
  }

  /** Commit whatever happened in the air. Returns whether the catch was clean. */
  commitAir(spin: number, popped: boolean, switchStance: boolean): boolean {
    const flips = Math.round(this.roll / TAU);
    const shuv = Math.round(this.shuv / Math.PI);
    const half = Math.round(spin / Math.PI);
    const did = flips !== 0 || shuv !== 0;
    const clean = did && (this.manualCatch || (this.caughtAt >= 0 && this.airTime - this.caughtAt < 0.16));
    const name = nameAir({ flips, shuv, spin: half, popped });
    if (name) {
      let pts = popped ? 100 : 60;
      pts += Math.abs(flips) * 200 + Math.abs(shuv) * 150 + Math.abs(half) * 150;
      if (flips && shuv) pts += 100;
      if (this.airTime > 0.85) pts += 100;
      if (clean) pts += 100;
      this.add(name, pts, switchStance);
      this.clean = clean;
    }
    this.startAir();
    return clean;
  }

  grind(kind: GrindKind, switchStance: boolean): void {
    this.add(kind, kind === '50-50' ? 150 : 200, switchStance);
    this.clean = false;
  }

  manual(kind: ManualKind, switchStance: boolean): void {
    this.add(kind === 'nose' ? 'Nose Manual' : 'Manual', 100, switchStance);
    this.clean = false;
  }

  /** Points that accrue while balancing. */
  hold(dt: number, rate: number): void {
    this.holdPoints += dt * rate;
  }

  private add(name: string, pts: number, switchStance: boolean): void {
    if (this.comboState !== 'live') {
      this.parts = [];
      this.base = 0;
      this.holdPoints = 0;
      this.switchBonus = false;
    }
    this.parts.push(switchStance && !this.switchBonus ? `Switch ${name}` : name);
    this.switchBonus ||= switchStance;
    this.base += pts;
    this.comboState = 'live';
    this.decay = TrickSystem.WINDOW;
    this.trickId++;
  }

  get multiplier(): number {
    if (this.comboState !== 'live') return this.lastMult;
    return 1 + 0.5 * Math.max(0, this.parts.length - 1) + (this.switchBonus ? 0.5 : 0);
  }
  get points(): number {
    return this.comboState === 'live' ? Math.floor((this.base + this.holdPoints) / 10) * 10 : this.lastPoints;
  }
  /** Most recent trick on its own. */
  get latest(): string { return this.parts[this.parts.length - 1] ?? ''; }
  get label(): string {
    if (this.comboState !== 'live') return this.lastTrick;
    const p = this.parts;
    return (p.length > 3 ? ['…', ...p.slice(-3)] : p).join(' → ');
  }
  /** 1 while the combo is held open, then draining to 0. */
  get comboLeft(): number {
    return this.comboState === 'live' ? this.decay / TrickSystem.WINDOW : 0;
  }

  update(dt: number, held: boolean): void {
    if (this.comboState === 'live') {
      if (held) this.decay = TrickSystem.WINDOW;
      else if ((this.decay -= dt) <= 0) this.bank();
    } else if (this.comboState !== 'idle' && (this.fade -= dt) <= 0) {
      this.comboState = 'idle';
    }
  }

  private close(state: 'banked' | 'lost'): void {
    this.lastTrick = this.label;
    this.lastPoints = this.points;
    this.lastMult = this.multiplier;
    this.comboState = state;
    this.fade = 1.5;
    this.clean = false;
  }
  private bank(): void {
    const total = Math.round((this.points * this.multiplier) / 10) * 10;
    this.close('banked');
    this.lastPoints = total;
    this.score += total;
  }
  drop(): void {
    if (this.comboState === 'live') this.close('lost');
    this.startAir();
  }
  /** Reset key: keep what was earned, forget the open combo. */
  abandon(): void {
    this.comboState = 'idle';
    this.startAir();
  }
}

function approach(v: number, target: number, step: number): number {
  return Math.abs(target - v) <= step ? target : v + Math.sign(target - v) * step;
}

function nameAir(t: AirTrick): string {
  const f = Math.abs(t.flips), s = Math.abs(t.shuv), r = Math.abs(t.spin);
  const heel = t.flips < 0, fs = t.shuv < 0;
  let flip = '';
  if (f && s === 1) flip = heel ? (fs ? 'Varial Heelflip' : 'Inward Heelflip') : fs ? 'Hardflip' : 'Varial Kickflip';
  else if (f && s >= 2) flip = heel ? 'Laser Flip' : '360 Flip';
  else if (f) flip = heel ? 'Heelflip' : 'Kickflip';
  else if (s) flip = `${s > 1 ? `${s * 180} ` : ''}${fs ? 'FS' : 'Pop'} Shuvit`;
  if (f === 2) flip = `Double ${flip}`;
  if (f > 2) flip = `Triple ${flip}`;
  const spin = r ? `${t.spin > 0 ? 'BS' : 'FS'} ${r * 180}` : '';
  if (flip && spin) return `${spin} ${flip}`;
  if (flip) return flip;
  if (spin) return t.popped ? spin : `${r * 180} Air`;
  return t.popped ? 'Ollie' : '';
}
