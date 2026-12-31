import type { Vector3 } from 'three';

/** What the wheels are rolling on. Drives audio pitch and landing rules. */
export type Surface = 'concrete' | 'brick' | 'ramp' | 'ledge' | 'stairs' | 'wall';

/**
 * Every solid is an extrusion along X of a height profile over Z.
 * The renderer extrudes the same profile the physics samples, so what you see
 * is exactly what you hit.
 */
export type Profile =
  | { kind: 'poly'; pts: readonly (readonly [z: number, y: number])[] }
  | { kind: 'quarter'; baseY: number; radius: number; height: number; dir: 1 | -1 };

export interface Solid {
  id: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Lowest point of the solid; faces are drawn down to here. */
  bottom: number;
  profile: Profile;
  /** Direction the profile runs in. Default 'z'; 'x' extrudes along Z instead. */
  axis?: 'x';
  surface: Surface;
  /** Invisible or drawn elsewhere (perimeter walls). */
  hidden?: boolean;
}

export type RailKind = 'handrail' | 'ledge' | 'coping';
export interface Rect { x0: number; x1: number; z0: number; z1: number }

export interface Rail {
  id: string;
  kind: RailKind;
  points: Vector3[];
  /** Cumulative length at each point. */
  lengths: number[];
  length: number;
  friction: number;
}

export interface Layout {
  solids: Solid[];
  rails: Rail[];
  bounds: Rect;
  /** Areas that roll differently without changing height. */
  zones?: (Rect & { surface: Surface })[];
  spawn: { x: number; y: number; z: number; heading: number };
  /** Scanned models placed in the district. */
  props?: { id: string; x: number; y: number; z: number; yaw: number; tint?: string; tilt?: number }[];
}

export interface GroundHit {
  hit: boolean;
  y: number;
  normal: Vector3;
  solid: Solid | null;
  surface: Surface;
}

export interface WallHit {
  hit: boolean;
  /** 0..1 along the swept segment. */
  t: number;
  nx: number;
  nz: number;
  solid: Solid | null;
}

export type Mode = 'ground' | 'air' | 'grind' | 'bail' | 'walk';
export type GrindKind = '50-50' | 'Boardslide' | 'Nose Grind' | 'Tail Grind';
export type Footing = 'goofy' | 'regular';
export type Stance = 'natural' | 'fakie' | 'switch';
export type ManualKind = 'none' | 'manual' | 'nose';

/** Held keys plus one-shot presses, consumed by the first physics substep. */
export interface InputState {
  push: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  spinLeft: boolean;
  spinRight: boolean;
  jump: boolean;
  run: boolean;
  pressed: Set<PressAction>;
}
export type PressAction = 'walk' | 'jump' | 'push' | 'brake' | 'kickflip' | 'heelflip' | 'shuvit' | 'fsShuvit';

export type GameEvent =
  | { type: 'push' }
  | { type: 'pop'; charge: number }
  | { type: 'flip' }
  | { type: 'catch'; clean: boolean }
  | { type: 'land'; impact: number; clean: boolean }
  | { type: 'grindStart'; kind: GrindKind; rail: RailKind }
  | { type: 'grindEnd' }
  | { type: 'bump'; speed: number }
  | { type: 'bail'; speed: number }
  | { type: 'respawn' }
  | { type: 'kerb' }
  | { type: 'step' }
  | { type: 'mount' };

export type Phase = 'menu' | 'loading' | 'playing' | 'talk' | 'paused' | 'photo';

/** Low-frequency HUD state (sent at most 10 times a second, only on change). */
export interface HudState {
  phase: Phase;
  score: number;
  time: number;
  stance: string;
  onFoot: boolean;
  /** Increments whenever a trick is added, to retrigger the pop transition. */
  trickId: number;
  trick: string;
  points: number;
  multiplier: number;
  comboState: 'idle' | 'live' | 'banked' | 'lost';
  clean: boolean;
  balancing: boolean;
  /** What F would do here. */
  prompt: string;
  objective: { title: string; text: string; progress: string; time: number } | null;
  talk: { name: string; text: string; mine: boolean; step: number; last: boolean } | null;
  note: { id: number; text: string } | null;
  card: { id: number; kind: 'start' | 'done' | 'chapter'; title: string; text: string } | null;
  night: boolean;
  /** Set only during Storm run. */
  race: RaceHud | null;
}
export interface RaceHud {
  name: string; place: number; of: number;
  /** 3, 2, 1, then 0 for a moment, then -1. */ count: number;
  best: number;
  result: { place: number; time: number; best: boolean } | null;
}

/** Per-frame values, written straight to the DOM and never through React. */
export interface FastHud {
  balance: number;
  combo: number;
  /** Camera heading in radians. */
  heading: number;
  /** Screen position of the objective in percent, and metres to it. Null when there is none. */
  goal: { x: number; y: number; off: boolean; metres: number } | null;
  /** Compass marks: angle from straight ahead, and kind. */
  marks: { a: number; kind: 'goal' | 'person' | 'mission' }[];
  /** Storm run: km/h, seconds, 0..1 along the course, and how sheltered you are. */
  race?: { speed: number; time: number; along: number; draft: number; /** Metres to the next meteor, or 0. */ threat: number; fov: number; pack: number[] };
}

export interface GameCallbacks {
  onHud(state: HudState): void;
  onFast(state: FastHud): void;
  /** The graphics driver gave up, usually for want of memory. */
  onLost?(): void;
  /** A mission or chapter finished; the interface may want to save or congratulate. */
  onProgress?(save: unknown): void;
}
