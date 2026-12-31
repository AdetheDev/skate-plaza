/** Everything a key can do. One key each; the player can change any of them. */
export const ACTIONS = [
  ['push', 'KeyW', 'Push, or walk forward', 'Tuck'], ['brake', 'KeyS', 'Brake, powerslide', 'Brake'], ['left', 'KeyA', 'Carve or balance left', 'Steer left'], ['right', 'KeyD', 'Carve or balance right', 'Steer right'],
  ['jump', 'Space', 'Hold to crouch, let go to ollie', 'Hop'], ['kickflip', 'KeyQ', 'Kickflip', ''], ['heelflip', 'KeyE', 'Heelflip', ''], ['shuvit', 'KeyJ', 'Pop shuvit', ''], ['fsShuvit', 'KeyL', 'Frontside shuvit', ''],
  ['spinLeft', 'ArrowLeft', 'Spin left in the air', ''], ['spinRight', 'ArrowRight', 'Spin right in the air', ''], ['walk', 'KeyV', 'Step off or onto the board', ''], ['run', 'ShiftLeft', 'Run, on foot', ''],
  ['talk', 'KeyF', 'Talk', ''], ['map', 'KeyM', 'Map', ''], ['photo', 'KeyP', 'Photo mode', ''], ['reset', 'KeyR', 'Back to the start point', 'Start the race again'],
] as const;
export type Action = (typeof ACTIONS)[number][0];
export type Keys = Record<Action, string>;
export const DEFAULT_KEYS = Object.fromEntries(ACTIONS.map(([a, k]) => [a, k])) as Keys;

/** Either Shift counts as the same key. */
export const plain = (code: string): string => (code === 'ShiftRight' ? 'ShiftLeft' : code);
/** Escape always pauses. The others belong to the browser, or to moving around the page. */
export const allowed = (code: string): boolean => !!code && !/^(Escape|Tab|Enter|NumpadEnter|Control.*|Alt.*|Meta.*|OS.*|F\d+|ContextMenu|CapsLock|NumLock|ScrollLock|PrintScreen|Unidentified)$/.test(code);

/** Gives `action` a new key. If something else had it, the two trade places, so nothing is ever left without a key. */
export function rebind(keys: Keys, action: Action, code: string): Keys {
  code = plain(code);
  if (!allowed(code)) return keys;
  const next = { ...keys }, other = ACTIONS.find(([a]) => a !== action && keys[a] === code)?.[0];
  if (other) next[other] = keys[action];
  next[action] = code;
  return next;
}
/** Reads saved keys. Anything missing, unusable or doubled up puts the originals back. */
export function readKeys(saved: unknown): Keys {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>, out = { ...DEFAULT_KEYS };
  for (const [a] of ACTIONS) { const k = s[a]; if (typeof k === 'string' && allowed(k)) out[a] = plain(k); }
  return new Set(Object.values(out)).size === ACTIONS.length ? out : { ...DEFAULT_KEYS };
}

const NAMES: Record<string, string> = {
  ShiftLeft: 'Shift', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Semicolon: ';', Quote: '’', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', IntlBackslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=', Backquote: '`',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', PageUp: 'Page up', PageDown: 'Page down',
};
export const keyName = (code: string): string => NAMES[code] ?? code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');

/** Where the player has moved the touch buttons: pixels from their usual place, kept apart for each way of holding the phone. */
export const PADS = ['main', 'p1', 'p2', 'p3', 'p4', 'off'] as const;
export type PadId = (typeof PADS)[number];
type Spots = Partial<Record<PadId, [number, number]>>;
export interface PadLayout { size: number; /** Stick on the right, buttons on the left. */ flip: boolean; wide: Spots; tall: Spots }
export const DEFAULT_PADS: PadLayout = { size: 1, flip: false, wide: {}, tall: {} };
export function readPads(saved: unknown): PadLayout {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<PadLayout>;
  const spots = (o: unknown): Spots => Object.fromEntries(PADS.flatMap((p) => { const v = (o as Spots | undefined)?.[p]; return Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? [[p, v]] : []; }));
  return { size: Number.isFinite(s.size) ? Math.min(1.4, Math.max(0.7, s.size!)) : 1, flip: s.flip === true, wide: spots(s.wide), tall: spots(s.tall) };
}
