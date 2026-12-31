import { Kit, pick, rnd } from './kit';
import { building, type Side, type Spec } from './buildings';
import type { VehicleKind } from '../../src/game/vehicles';

/** Lower Manhattan in miniature: an avenue, courthouse steps, a schoolyard and a park under the bridge. */
export function newyork() {
  const k = new Kit({ x0: -62, x1: 62, z0: -78, z1: 78 }), W = 0.14;
  /* streets */
  k.ground('road', -6, 6, -78, 78, 0); for (const [a, b] of [[-62, -6], [6, 62]]) { k.ground('road', a, b, -5, 5, 0); k.ground('road', a, b, 48.5, 57, 0); }
  const kerb = (axis: 'x' | 'z', c: number, a: number, b: number) => { for (let q = a; q < b; q += 3) axis === 'z' ? k.box('granite', c - 0.08, c + 0.08, -0.02, W + 0.004, q, Math.min(b, q + 3) - 0.012, { mapped: false, skip: 'y-' }) : k.box('granite', q, Math.min(b, q + 3) - 0.012, -0.02, W + 0.004, c - 0.08, c + 0.08, { mapped: false, skip: 'y-' }); };
  for (const [s, x0, x1] of [[-1, -10.5, -6], [1, 6, 10.5]] as const) for (const [a, b] of [[-78, -5], [5, 48.5], [57, 78]]) { k.ground('walk', x0, x1, a, b, W); kerb('z', s * 6, a, b); }
  for (const [a, b] of [[-62, -10.5], [10.5, 62]]) for (const [z0, z1, c] of [[5, 8.5, 5], [-8.5, -5, -5], [45, 48.5, 48.5], [57, 60.5, 57]]) { k.ground('walk', a, b, z0, z1, W); kerb('x', c, a < 0 ? a : 6, a < 0 ? -6 : b); }
  for (const s of [-1, 1]) for (const z of [-7, 7, 46.6, 59]) k.slope('walk', s > 0 ? 'x-' : 'x+', s * 6, z - 1.1, z + 1.1, W, 0, 0.9);
  // Crossings, centre line and covers.
  for (const z of [-7.2, 7.2, 46.2, 59.3]) for (let x = -5.4; x < 5.2; x += 1.2) k.floor('line', x, x + 0.62, z - 1.25, z + 1.25, 0.004, { mapped: false, tint: '#d9d5c9' });
  for (let z = -74; z < 74; z += 3) if (Math.abs(z) > 9 && Math.abs(z - 52.7) > 9) for (const x of [-0.16, 0.08]) k.floor('line', x, x + 0.1, z, z + 2.98, 0.004, { mapped: false, tint: '#d8a531' });
  for (const [x, z] of [[2.6, -22], [-3, 20], [2.8, 38], [-2.7, -50], [30, 1.4], [-34, -1.6]]) k.cylinder('darkSteel', x, z, 0, 0.008, 0.36, 0.36, 24);

  /* bridge across the north end */
  const by = 8.2;
  for (let x = -62; x < 62; x += 31) { k.rect('iron', [x, by, -76], [31, 0, 0], [0, 0, 18], [0, -1, 0], { mapped: true, k: 0.25, tint: '#7f9298' }); for (const [z, n] of [[-76, -1], [-58, 1]] as const) k.rect('iron', [x, by, z], [31, 0, 0], [0, 2.4, 0], [0, 0, n], { mapped: true, k: 0.3, tint: '#7f9298' }); }
  k.floor('road', -62, 62, -76, -58, by + 2.4, { k: 0.1 });
  for (let x = -60; x <= 60; x += 4) { k.box('iron', x - 0.16, x + 0.16, by - 0.55, by, -75.8, -58.2, { mapped: false, tint: '#7f9298' }); for (const z of [-58, -76]) { k.box('iron', x - 0.05, x + 0.05, by, by + 2.4, z - 0.12, z + 0.12, { mapped: false, tint: '#8a9da3' }); k.tube('iron', [[x, by + 0.1, z + 0.14], [x + 4, by + 2.3, z + 0.14]], 0.05, 4, { tint: '#8a9da3' }); } }
  for (const x of [-52, -34, -16, 16, 34, 52]) for (const z of [-74, -60]) { k.box('granite', x - 1.0, x + 1.0, W, W + 1.2, z - 1.0, z + 1.0, { tint: '#cfc6b8', skip: 'y-' }); k.wall(x - 1, x + 1, z - 1, z + 1, 0, 8); for (const [i, j] of [[-0.55, -0.55], [0.55, -0.55], [-0.55, 0.55], [0.55, 0.55]]) k.box('iron', x + i - 0.09, x + i + 0.09, W + 1.2, by - 0.5, z + j - 0.09, z + j + 0.09, { mapped: false, tint: '#7f9298' }); for (let y = 1.5; y < 7; y += 1.1) for (const s of [-0.62, 0.62]) { k.tube('iron', [[x - 0.55, y, z + s], [x + 0.55, y + 1.1, z + s]], 0.028, 4, { tint: '#8a9da3' }); k.tube('iron', [[x + s, y, z - 0.55], [x + s, y + 1.1, z + 0.55]], 0.028, 4, { tint: '#8a9da3' }); } }
  k.ground('slab', 10.5, 62, -78, -50, W); k.ground('slab', -62, -10.5, -78, -50, W);

  /* skatepark beneath it */
  const y = W;
  k.quarter('smoothConcrete', 'x-', 16, -72, -53, y, 2.2, 1.6, 1.4, {}); k.quarter('smoothConcrete', 'x+', 55, -72, -53, y, 2.2, 1.6, 1.4);
  k.block('smoothConcrete', 30, 39, -69.5, -63.5, y - 0.1, y + 0.6, 'ledge'); k.slope('smoothConcrete', 'x+', 39, -69.5, -63.5, y + 0.6, y, 2.4); k.slope('smoothConcrete', 'x-', 30, -69.5, -63.5, y + 0.6, y, 2.4);
  k.ledge('smoothConcrete', 32, 37, -66.9, -66.2, y + 0.6, 0.34, { tint: '#b5523a' });
  k.ledge('smoothConcrete', 24, 31, -56.4, -55.6, y, 0.4); k.bar([[41, y + 0.38, -55.6], [48, y + 0.38, -55.6]], [[41.4, y, -55.6], [44.5, y, -55.6], [47.6, y, -55.6]]);
  k.ledge('smoothConcrete', 43, 48.5, -69, -68.1, y, 0.3);
  // West side: storage yard, a kicker and a long flat bar.
  k.slope('smoothConcrete', 'x+', -46, -70, -65, y + 0.55, y, 2.2); k.ledge('concrete', -40, -31, -56.6, -55.8, y, 0.42); k.bar([[-29, y + 0.42, -68], [-19, y + 0.42, -68]], [[-28.6, y, -68], [-24, y, -68], [-19.4, y, -68]]);

  /* buildings */
  const brick = ['#ffffff', '#d9b49a', '#c98f7a', '#e6cfb2', '#b9775f'], stone = ['#cdbfa6', '#a89a86', '#8d8474', '#d5cab4'];
  let i = 0;
  const b = (x0: number, x1: number, z0: number, z1: number, front: Side[], floors: number, look: Spec['look'], shops: number[], extra: Partial<Spec> = {}) => building(k, { x0, x1, z0, z1, y: W, floors, wall: look === 'loft' ? 'plaster' : 'brick', tint: look === 'loft' ? pick(['#cfc7b5', '#9fa7a4', '#b9a98e']) : brick[i++ % brick.length], trim: pick(stone), front, look, shops, ...extra });
  // West of the avenue, uptown block, with an alley running back to a loading dock.
  b(-24, -10.55, -49.8, -36, ['x+'], 6, 'tenement', [0, 1], { escape: 'x+' }); b(-24, -10.55, -35.9, -22, ['x+'], 5, 'loft', [2, 3]); b(-24, -10.55, -21.9, -8.55, ['x+', 'z+'], 6, 'tenement', [4, 5, 6], { escape: 'x+' });
  b(-46, -29.5, -24, -8.55, ['z+', 'x+'], 5, 'tenement', [7, 8], { escape: 'z+' }); b(-62, -46.1, -24, -8.55, ['z+'], 6, 'loft', [9, 10]);
  k.ground('road', -29.5, -24, -50, -8.5, W * 0.99, 'concrete', { tint: '#b9b3a8' }); k.ground('road', -62, -29.5, -50, -24, W * 0.99, 'concrete', { tint: '#b9b3a8' });
  k.block('concrete', -44, -34, -44, -36, 0, W + 0.96, 'concrete'); k.bar([[-44, W + 0.98, -36.02], [-34, W + 0.98, -36.02]], [], 'ledge', 'darkSteel'); k.slope('concrete', 'x+', -34, -43, -38, W + 0.96, W, 4.2);
  // South-west: brownstones along the side street behind the yard.
  for (let q = 0; q < 3; q++) { const x0 = -62 + q * 5.4; b(x0, x0 + 5.35, 12, 24, ['z-'], 3, 'brownstone', [], { wall: 'plaster', tint: ['#8a5c45', '#7a4f3d', '#94705a'][q], trim: '#7b5746' }); const d = x0 + 0.4 + 0.76; k.stairs('stone', 'z-', 10.6, d - 0.75, d + 0.75, W + 1.5, 9, 0.1667, 0.26, { tint: '#8d6a56' }); k.block('stone', d - 0.75, d + 0.75, 10.6, 12, W, W + 1.5, 'concrete', { tint: '#8d6a56' }); }
  b(-62, -46, 24.1, 44.95, ['x+', 'z+'], 5, 'tenement', [11, 12]);
  // South-east.
  b(10.55, 24, 8.55, 22, ['x-', 'z-'], 5, 'tenement', [13, 14, 15], { escape: 'x-' }); b(10.55, 24, 22.1, 34, ['x-'], 6, 'loft', [16, 17]); b(24.1, 40, 8.55, 20, ['z-'], 4, 'tenement', [18, 19], { escape: 'z-' }); b(40.1, 62, 8.55, 20, ['z-'], 6, 'office', [20, 21]);
  b(46, 62, 20.1, 44.95, ['x-', 'z+'], 5, 'loft', [22, 23]);
  // Southern edge.
  for (const [x0, x1, f, l, s] of [[-62, -44, 5, 'tenement', [1, 3]], [-43.9, -26, 6, 'loft', [5, 7]], [-25.9, -10.55, 5, 'tenement', [9, 11]], [10.55, 27, 6, 'tenement', [13, 0]], [27.1, 44, 5, 'office', [2, 4]], [44.1, 62, 6, 'loft', [6, 8]]] as const) b(x0, x1, 60.55, 76, ['z-'], f, l, [...s], l === 'tenement' ? { escape: 'z-' } : {});

  /* courthouse: steps down to the avenue */
  const p = W + 1.6;
  k.ground('granite', 10.5, 62, -50, -8.5, W, 'concrete', { tint: '#ddd5c8' });
  k.block('granite', 26, 50, -44, -13, W - 0.1, p, 'concrete', { tint: '#e4dccd' });
  k.stairs('granite', 'x-', 26, -40, -17, p, 10, 0.16, 0.36, { tint: '#d8cfbf' });
  const foot = 26 - 0.36 * 9;
  for (const z of [-34.5, -28.5, -22.5]) k.bar([[26.6, p + 0.62, z], [26.1, p + 0.62, z], [foot - 0.15, W + 0.62, z], [foot - 0.55, W + 0.62, z]], [[26.6, p, z], [24.4, p - 0.8, z], [foot - 0.55, W, z]]);
  for (const [z0, z1] of [[-41, -40], [-17, -16]]) { k.solid('granite', { axis: 'x', x0: foot - 0.4, x1: 29, z0, z1, bottom: W - 0.1, surface: 'ledge', profile: { kind: 'poly', pts: [[foot - 0.4, W + 0.45], [26, p + 0.45], [29, p + 0.45]] } }); for (const z of [z0, z1]) k.rail('ledge', [[foot - 0.4, W + 0.45, z], [26, p + 0.45, z], [29, p + 0.45, z]], 0.8); }
  k.slope('granite', 'z+', -13, 40, 49, p, W, 4.4, { tint: '#d8cfbf' });
  k.ledge('granite', 30.5, 31.4, -39, -31, p, 0.42); k.ledge('granite', 30.5, 31.4, -26, -18, p, 0.42); k.ledge('granite', 36, 43, -28.9, -28.1, p, 0.5);
  k.ledge('granite', 13.6, 14.4, -44, -36, W, 0.42); k.ledge('granite', 13.6, 14.4, -20, -12, W, 0.42);
  // Portico.
  k.wall(50, 62, -50, -8.5, 0, 14); k.block('granite', 47.6, 50, -40, -17, p - 0.1, p + 0.32, 'stairs', { tint: '#d8cfbf' });
  for (let z = -38.5; z <= -18; z += 4.05) { k.cylinder('granite', 48.8, z, p + 0.32, p + 9.2, 0.62, 0.54, 22, { tint: '#e2dacb' }); k.box('granite', 48, 49.6, p + 9.2, p + 9.6, z - 0.8, z + 0.8, { mapped: false, tint: '#e2dacb' }); k.box('granite', 48, 49.6, p + 0.32, p + 0.55, z - 0.8, z + 0.8, { mapped: false, tint: '#d8cfbf' }); k.wall(48.1, 49.5, z - 0.7, z + 0.7, p, 9); }
  k.box('granite', 47.8, 50.4, p + 9.6, p + 11.4, -41, -16, { k: 0.4, tint: '#e2dacb' }); k.box('granite', 47.4, 62, p + 11.4, p + 12, -41.5, -15.5, { k: 0.3, tint: '#d8cfbf' });
  k.rect('granite', [50, W, -50], [0, 0, 41.5], [0, 14, 0], [-1, 0, 0], { k: 0.45, tint: '#d8cfbf' }); k.rect('granite', [50, W, -8.5], [12, 0, 0], [0, 14, 0], [0, 0, 1], { k: 0.35, tint: '#d8cfbf' }); k.rect('granite', [50, W, -50], [12, 0, 0], [0, 14, 0], [0, 0, -1], { k: 0.2, tint: '#d8cfbf' }); k.floor('road', 50, 62, -50, -8.5, W + 14, { k: 0.1 });
  for (let z = -36.4; z < -18; z += 4.05) { k.box('paint', 49.93, 49.98, p + 0.32, p + 4.4, z - 0.75, z + 0.75, { mapped: false, tint: '#4d3a22' }); k.box('bronze', 49.88, 49.94, p + 0.5, p + 4.2, z - 0.03, z + 0.03, { mapped: false }); k.pane([49.96, p + 5.6, z - 0.7], [0, 0, 1], 1.4, 2.8, [-1, 0, 0]); }

  /* schoolyard */
  k.ground('court', -46, -10.5, 8.5, 45, W, 'concrete');
  const fence = (x0: number, z0: number, x1: number, z1: number) => { const L = Math.hypot(x1 - x0, z1 - z0), n = Math.ceil(L / 2.6); for (let q = 0; q <= n; q++) { const x = x0 + ((x1 - x0) * q) / n, z = z0 + ((z1 - z0) * q) / n; k.tube('steel', [[x, W, z], [x, 3.7, z]], 0.032, 6); } for (const h of [W + 0.1, 1.9, 3.66]) k.tube('steel', [[x0, h, z0], [x1, h, z1]], 0.02, 5); k.face('mesh', [[x0, W, z0], [x1, W, z1], [x1, 3.7, z1], [x0, 3.7, z0]], x0 === x1 ? [1, 0, 0] : [0, 0, 1], { mapped: false }); k.wall(Math.min(x0, x1) - 0.05, Math.max(x0, x1) + 0.05, Math.min(z0, z1) - 0.05, Math.max(z0, z1) + 0.05, 0, 3.7); };
  fence(-11, 9, -11, 21); fence(-11, 27, -11, 45); fence(-46, 9, -34, 9); fence(-28, 9, -11, 9); fence(-46, 44.9, -30, 44.9); fence(-24, 44.9, -11, 44.9);
  k.slope('smoothConcrete', 'x+', -46, 26, 40, W + 1.25, W, 3.1); k.ledge('concrete', -40, -39.2, 13, 20, W, 0.44); k.bar([[-20, W + 0.4, 14], [-20, W + 0.4, 21]], [[-20, W, 14.4], [-20, W, 17.5], [-20, W, 20.6]]);
  k.block('smoothConcrete', -26, -20, 33, 37, W - 0.1, W + 0.22, 'ledge'); k.ledge('wood', -34, -31.6, 39, 39.5, W, 0.44); k.ledge('wood', -16, -13.6, 39, 39.5, W, 0.44);
  for (const z of [11.2, 42.8]) { const s = z < 20 ? 1 : -1; k.tube('steel', [[-28, W, z], [-28, 3.3, z], [-28, 3.7, z + s * 1.1]], 0.06, 8); k.box('paint', -28.9, -27.1, 3.0, 4.1, z + s * 1.12, z + s * 1.16, { mapped: false, tint: '#dcd8cc' }); for (let a = 0; a < 14; a++) { const t = (a / 14) * 6.283, u = ((a + 1) / 14) * 6.283; k.tube('paint', [[-28 + 0.23 * Math.cos(t), 3.2, z + s * (1.42 + 0.23 * Math.sin(t))], [-28 + 0.23 * Math.cos(u), 3.2, z + s * (1.42 + 0.23 * Math.sin(u))]], 0.011, 4, { tint: '#c04a1d' }); } k.wall(-28.08, -27.92, z - 0.08, z + 0.08, 0, 3); }

  /* pocket park */
  k.ground('pavers', 10.5, 46, 34, 45, W, 'concrete'); k.ground('walk', 24, 46, 20, 34, W);
  k.ledge('granite', 14, 22, 37, 37.6, W, 0.42); k.ledge('granite', 26, 34, 41.4, 42, W, 0.42); k.ledge('granite', 28, 28.7, 24, 31, W, 0.38); k.block('granite', 37, 41, 25, 29, W - 0.1, W + 0.45, 'ledge'); k.box('earth', 37.25, 40.75, W + 0.45, W + 0.47, 25.25, 28.75, { mapped: false });

  /* street furniture */
  for (const [x, z, s] of [[-7.4, -44, 1], [-7.4, -28, 0.95], [-7.4, 15, 1], [-7.4, 34, 1.05], [7.4, 14, 1], [7.4, 30, 0.95], [39, 27, 1.15], [18, 41, 0.95], [30, 38, 1], [42, 38, 0.9], [-38, 6.6, 0.9], [36, 6.7, 0.95]] as const) { const y = z === 27 ? W + 0.45 : W; k.tree(x, z, y, s, Math.abs(x) < 8 ? (z > 0 ? 'ash' : 'ash2') : x > 25 ? 'ash' : 'aspen', x > 25 ? '#ffffff' : '#fff2d8'); if (z !== 27) { k.box('darkSteel', x - 0.62, x + 0.62, y, y + 0.012, z - 0.62, z + 0.62, { mapped: false, skip: 'y-' }); } }
  const lamp = (x: number, z: number, s: number) => { k.tube('iron', [[x, W, z], [x, 6.6, z], [x - s * 0.5, 7.2, z], [x - s * 1.9, 7.35, z]], 0.06, 8, { tint: '#9aa19c' }); k.box('paint', x - s * 2.3 - 0.25, x - s * 2.3 + 0.3, 7.26, 7.4, z - 0.14, z + 0.14, { mapped: false, tint: '#a8aca6' }); k.wall(x - 0.09, x + 0.09, z - 0.09, z + 0.09, 0, 5); k.lamp(x - s * 2.25, 7.1, z, 520); };
  for (const z of [-46, -14, 18, 40, 64]) { lamp(6.7, z, 1); lamp(-6.7, z - 8, -1); }
  for (const [x, z] of [[6.8, -12.4], [-6.8, 11.6], [6.8, 43]]) { k.cylinder('paint', x, z, W, W + 0.52, 0.12, 0.11, 12, { tint: '#a32a1c' }); k.cylinder('paint', x, z, W + 0.52, W + 0.66, 0.135, 0.04, 12, { tint: '#a32a1c' }); k.box('paint', x - 0.19, x + 0.19, W + 0.3, W + 0.42, z - 0.05, z + 0.05, { mapped: false, tint: '#a32a1c' }); k.wall(x - 0.14, x + 0.14, z - 0.14, z + 0.14, W, W + 0.66); }
  for (const [x, z] of [[-9.6, 6.6], [9.4, -7.2]]) { k.box('paint', x - 0.26, x + 0.26, W + 0.12, W + 1.15, z - 0.25, z + 0.25, { mapped: false, tint: '#1f3f6b' }); k.cylinder('paint', x, z, W + 1.12, W + 1.28, 0.25, 0.1, 12, { tint: '#1f3f6b' }); k.wall(x - 0.27, x + 0.27, z - 0.26, z + 0.26, W, W + 1.2); }
  // Subway stair, railed on three sides.
  for (const s of [-1, 1]) { k.box('iron', -9.9 + (s > 0 ? 1.9 : 0), -9.86 + (s > 0 ? 1.9 : 0), W, W + 1.05, -20, -16, { mapped: false, tint: '#38584a' }); } k.box('iron', -9.9, -8, W, W + 1.05, -20.04, -20, { mapped: false, tint: '#38584a' }); k.floor('far', -9.86, -8, -20, -16, W + 0.004, { mapped: false, tint: '#0d0d0c' }); for (const z of [-16, -20]) { k.tube('iron', [[-8, W, z], [-8, 2.7, z]], 0.05, 7, { tint: '#38584a' }); k.cylinder('lamp', -8, z, 2.7, 3.05, 0.14, 0.14, 12, { tint: '#3f8f5f' }); } k.wall(-9.95, -7.95, -20.05, -16, 0, 1.2);
  for (const [x, z, n] of [[-9.8, -40, 5], [-9.6, 31, 4], [9.6, 24.5, 6], [-27, -30, 7], [20, 60, 4]] as const) for (let q = 0; q < n; q++) { const r = rnd(0.2, 0.32), px = x + rnd(-0.5, 0.6), pz = z + rnd(-0.6, 0.6); k.cylinder('bag', px, pz, W, W + r * 1.1, r, r * 0.75, 10); k.cylinder('bag', px, pz, W + r * 1.1, W + r * 1.7, r * 0.75, 0.04, 10); }
  const cars: [VehicleKind | 'suv' | 'covered', number, number, number, string][] = [['covered', -4.95, -66, Math.PI / 2, '#ffffff'], ['van', -4.85, -38, Math.PI / 2, '#d9d5cb'], ['cab', -4.9, -27, Math.PI / 2, '#dfa012'], ['suv', -4.95, -13, Math.PI / 2, '#7b1f1a'], ['sedan', 4.95, -56, -Math.PI / 2, '#8b8f92'], ['cab', 4.9, 13, -Math.PI / 2, '#dfa012'], ['sedan', 4.95, 25, -Math.PI / 2, '#1d3247'], ['van', 4.85, -30, -Math.PI / 2, '#4c5a4e'], ['sedan', -4.95, 40, Math.PI / 2, '#c2beb3'], ['sedan', -20, -3.9, 0, '#3a3d3f'], ['cab', -31, 3.9, Math.PI, '#dfa012'], ['suv', 20, 3.9, Math.PI, '#5a6a70'], ['van', 32, -3.85, 0, '#8f2d1f'], ['sedan', 44, 3.9, Math.PI, '#d8d3c6'], ['suv', -36, 55.8, Math.PI, '#26303a'], ['cab', 22, 49.7, 0, '#dfa012']];
  for (const c of cars) k.parked(...c);
  // The streets carry on past the playable blocks and fade into haze, so traffic has somewhere to come from.
  const wide = (axis: 'x' | 'z', c0: number, c1: number, from: number, to: number) => { const F = (a0: number, a1: number, b0: number, b1: number, mat: string, y: number) => axis === 'z' ? k.floor(mat, a0, a1, b0, b1, y, { mapped: false }) : k.floor(mat, b0, b1, a0, a1, y, { mapped: false });
    F(c0, c1, from, to, 'road', 0); F(c0 - 4, c0, from, to, 'walk', W); F(c1, c1 + 4, from, to, 'walk', W);
    for (const s of [-1, 1]) for (let q = from; q < to; ) { const w = rnd(9, 16), h = rnd(12, 24), d = rnd(12, 18), near = s < 0 ? c0 - 4 : c1 + 4, e = Math.min(to, q + w), t = pick(['#a5654c', '#8f5442', '#c0a88a', '#94705f', '#b8b0a0']); axis === 'z' ? k.box('far', Math.min(near, near + s * d), Math.max(near, near + s * d), 0, h, q, e - 0.1, { mapped: false, skip: 'y-', tint: t }) : k.box('far', q, e - 0.1, 0, h, Math.min(near, near + s * d), Math.max(near, near + s * d), { mapped: false, skip: 'y-', tint: t }); q = e; } };
  wide('z', -6, 6, -190, -78); wide('z', -6, 6, 78, 190); for (const [a, b] of [[-170, -62], [62, 170]]) { wide('x', -5, 5, a, b); wide('x', 48.5, 57, a, b); }
  for (let q = 0; q < 110; q++) { const a = (q / 110) * 6.283, r = rnd(100, 230), x = Math.cos(a) * r * 0.95, z = Math.sin(a) * r, h = rnd(22, 60) * (r > 170 ? 1.9 : 1), w = rnd(9, 17); if (Math.abs(x) < 26 + w || Math.abs(z) < 22 + w || Math.abs(z - 52.7) < 22 + w || (Math.abs(x) < 64 + w && Math.abs(z) < 80 + w)) continue; k.box('far', x - w, x + w, -1, h, z - w, z + w, { mapped: false, skip: 'y-', tint: pick(['#a79a8a', '#8c8a86', '#b7a48c', '#7f858a', '#96735f']) }); if (rnd() < 0.3) k.box('far', x - w * 0.5, x + w * 0.5, h, h * 1.22, z - w * 0.5, z + w * 0.5, { mapped: false, skip: 'y-', tint: '#9a9488' }); }
  // Two towers close the avenue's view, a long way off.
  for (const [x, z, h] of [[-9, -235, 150], [14, -262, 210], [4, 240, 130]]) k.box('far', x - 14, x + 14, 0, h, z - 12, z + 12, { mapped: false, skip: 'y-', tint: '#9a9ba0' });
  for (const [x0, x1, z0, z1] of [[-260, -62, -280, 280], [62, 260, -280, 280], [-62, 62, -280, -78], [-62, 62, 78, 280]]) k.floor('far', x0, x1, z0, z1, -0.05, { mapped: false, tint: '#6d6860' });
  // Night: skatepark floods, courthouse uplights, shop windows, court lights.
  for (const x of [20, 28, 36, 44, 52]) k.lamp(x, 7.6, -67 + (x % 16) * 0.4, 260, [0.85, 0.92, 1]); for (const x of [-52, -36, -20]) k.lamp(x, 7.6, -66, 150, [1, 0.6, 0.28]);
  for (let z = -36.4; z < -18; z += 4.05) k.lamp(49.2, W + 2.1, z, 70, [1, 0.78, 0.5], 0.08); for (const z of [-42, -30, -18]) k.lamp(33, W + 5.2, z, 150, [1, 0.8, 0.55]);
  for (const [x, z] of [[-34, 10], [-18, 10], [-34, 44], [-18, 44]]) { k.tube('iron', [[x, W, z], [x, 6.4, z]], 0.06, 7, { tint: '#9aa19c' }); k.box('paint', x - 0.3, x + 0.3, 6.35, 6.5, z - 0.15, z + 0.15, { mapped: false, tint: '#a8aca6' }); k.lamp(x, 6.25, z + (z < 20 ? 0.6 : -0.6), 420, [0.9, 0.95, 1]); }
  for (const [x, z] of [[11.4, 11], [11.4, 17], [9.7, 28], [-9.7, -44], [-9.7, -30], [-9.7, -15], [15, 7.7], [30, 7.7], [48, 7.7], [-36, -7.7], [-54, -7.7], [-38, 59.8], [-18, 59.8], [16, 59.8], [34, 59.8], [52, 59.8]]) k.lamp(x < 0 ? x + (z < 0 && x > -12 ? 0.4 : 0) : x - (x < 12 ? 1.3 : 0), 2.5, z, 46, [1, 0.74, 0.44], 0.3);
  for (const x of [14, 26, 38]) k.lamp(x, 4.2, 40, 90);
  // Things people left outside.
  for (const [x, z, a] of [[17.5, 43.6, Math.PI], [20, 43.6, Math.PI], [25.6, 26.5, Math.PI / 2], [25.6, 29.5, Math.PI / 2], [-34.5, 7.4, 0]]) k.prop('bench', x, z, a, W, [1.16, 0.85, 0.5]);
  k.prop('payphone', -10.4, -20.6, Math.PI / 2, W + 1.05); k.box('iron', -10.55, -10.45, W, W + 1.9, -20.72, -20.48, { mapped: false }); k.prop('handtruck', 23.4, -48.2, 0.5, W, [0.6, 1.4, 0.7]); k.prop('handtruck', -28.6, -20, 1.4, W); k.prop('boombox', 41.6, -68.6, 0.3, W + 0.3); k.prop('boombox', -20, 38.2, 2.8, W);
  for (const [x, z, a] of [[30.5, 9.35, 0], [34, 9.4, 0.3], [-20.5, 59.2, 0.1], [36.5, 59.2, -0.2]]) k.prop('cafe', x, z - (z < 20 ? 1.8 : 0), a + Math.PI / 2, W, [0.75, 0.86, 1.7]);
  k.prop('tyre', -29.9, -26, 0, W, undefined, undefined, 1); k.prop('camcorder', 32.4, -28.5, 0.8, W + 1.6 + 0.5);
  k.zones.push({ x0: 10.5, x1: 46, z0: 34, z1: 45, surface: 'brick' });
  return { kit: k, layout: k.layout({ x: -2, y: 0, z: 30, heading: 0 }) };
}
