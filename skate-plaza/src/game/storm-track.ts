import { Vector3 } from 'three';

/**
 * The Storm run road: one long ribbon, described by its bends and slopes and
 * sampled every metre. Positions on it are (s, u, h): metres along, metres to
 * the right of the centre, metres above the surface.
 */

/** Length in metres, total turn in radians (left is positive), slope (0.1 falls 1 m in 10). */
const PIECES: readonly (readonly [number, number, number])[] = [
  [60, 0, 0.012], [230, 0, 0.055],            // the bridge, over its crest
  [90, 0, 0.13],                              // down between the towers
  [180, -0.7, 0.1], [200, 1.15, 0.1],         // right, then left round the tall one
  [170, 0, 0.3],                             // the drop: the whole harbour opens up
  [430, -(Math.PI * 2 + 0.55), 0.085],        // the spiral
  [90, 0, 0.12], [150, 0.5, 0.07],
  [330, 0, 0.03],                             // the long quay
  [150, -0.55, 0.018],
  [360, 0, 0.006],                            // between the warehouses
  [160, 0, 0],                                // room to stop
];
export const HALF = 7;
/** How far from the centre a rider may go before touching the kerb. */
export const EDGE = 6.35;
const START_Y = 189;

export interface Track {
  length: number; finish: number;
  x: Float32Array; y: Float32Array; z: Float32Array;
  /** Heading, 0 faces -Z. */ yaw: Float32Array;
  /** Bend: radians per metre, left positive. */ bend: Float32Array;
  slope: Float32Array; bank: Float32Array;
}

function smooth(a: Float32Array, r: number): Float32Array {
  const n = a.length, out = new Float32Array(n);
  let sum = 0;
  for (let i = -r; i <= r; i++) sum += a[Math.min(n - 1, Math.max(0, i))];
  for (let i = 0; i < n; i++) { out[i] = sum / (2 * r + 1); sum += a[Math.min(n - 1, i + r + 1)] - a[Math.max(0, i - r)]; }
  return out;
}

export function buildTrack(): Track {
  const total = PIECES.reduce((a, p) => a + p[0], 0), n = total + 1;
  let bend = new Float32Array(n), slope = new Float32Array(n), i = 0;
  for (const [len, turn, fall] of PIECES) for (let k = 0; k < len; k++, i++) { bend[i] = turn / len; slope[i] = fall; }
  bend[n - 1] = 0; slope[n - 1] = 0;
  bend = smooth(smooth(bend, 16), 16) as typeof bend; slope = smooth(smooth(slope, 18), 18) as typeof slope;
  const t: Track = { length: total, finish: total - 160, x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), yaw: new Float32Array(n), bend, slope, bank: bend.map((b) => Math.max(-0.3, Math.min(0.3, b * 17))) };
  t.y[0] = START_Y;
  for (let k = 1; k < n; k++) {
    const h = t.yaw[k - 1] + (bend[k - 1] + bend[k]) / 2, mid = (t.yaw[k - 1] + h) / 2, c = Math.cos(Math.atan(slope[k]));
    t.yaw[k] = h; t.x[k] = t.x[k - 1] - Math.sin(mid) * c; t.z[k] = t.z[k - 1] - Math.cos(mid) * c; t.y[k] = t.y[k - 1] - slope[k] * c;
  }
  return t;
}

const lerpAt = (a: Float32Array, s: number) => { const c = Math.max(0, Math.min(a.length - 1.001, s)), i = Math.floor(c), f = c - i; return a[i] + (a[i + 1] - a[i]) * f; };
export const at = lerpAt;

export interface Frame { pos: Vector3; fwd: Vector3; up: Vector3; right: Vector3 }
export const newFrame = (): Frame => ({ pos: new Vector3(), fwd: new Vector3(), up: new Vector3(), right: new Vector3() });

/** The road's own axes at (s, u, h). */
export function frameAt(t: Track, s: number, u: number, h: number, out: Frame): Frame {
  const yaw = lerpAt(t.yaw, s), g = lerpAt(t.slope, s), b = lerpAt(t.bank, s), c = 1 / Math.hypot(1, g);
  out.fwd.set(-Math.sin(yaw) * c, -g * c, -Math.cos(yaw) * c);
  // A left bend lifts the right-hand edge.
  out.right.set(Math.cos(yaw) * Math.cos(b), Math.sin(b), -Math.sin(yaw) * Math.cos(b));
  out.right.addScaledVector(out.fwd, -out.right.dot(out.fwd)).normalize();
  out.up.crossVectors(out.right, out.fwd).normalize();
  out.pos.set(lerpAt(t.x, s), lerpAt(t.y, s), lerpAt(t.z, s)).addScaledVector(out.right, u).addScaledVector(out.up, h);
  return out;
}
