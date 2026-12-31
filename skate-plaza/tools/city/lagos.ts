import { Kit, pick, rnd } from './kit';
import { building, type Side } from './buildings';
import type { VehicleKind } from '../../src/game/vehicles';

/** Under the flyover: a market road, a DIY skate spot beneath the bridge, a civic square and the lagoon front. */
export function lagos() {
  const k = new Kit({ x0: -62, x1: 62, z0: -78, z1: 78 }), W = 0.14;
  /* streets */
  k.ground('road', -12, 4, -78, 68, 0, 'concrete', { tint: '#c9bfb0' });
  k.ground('road', 32, 40, -78, 68, 0, 'concrete', { tint: '#c4b7a6' });
  k.ground('road', -62, -16, -6, 2, 0, 'concrete', { tint: '#c4b7a6' });
  k.ground('road', -16, -12, -6, 2, 0, 'concrete', { tint: '#c4b7a6' });
  const kerb = (x0: number, x1: number, z0: number, z1: number, y = W) => k.box('kerb', x0, x1, -0.02, y + 0.004, z0, z1, { mapped: false, skip: 'y-' });
  const kerbRun = (axis: 'x' | 'z', c: number, a: number, b: number) => { for (let q = a; q < b; q += 4) axis === 'z' ? kerb(c - 0.09, c + 0.09, q, Math.min(b, q + 4)) : kerb(q, Math.min(b, q + 4), c - 0.09, c + 0.09); };
  k.ground('walk', -16, -12, -78, -6, W); k.ground('walk', -16, -12, 2, 60, W);
  k.ground('walk', 4, 8, -78, 60, W); k.ground('walk', 40, 44, -78, 60, W);
  k.ground('slab', 8, 32, -78, 60, W, 'concrete');
  k.ground('walk', -62, -16, -9, -6, W); k.ground('walk', -62, -16, 2, 5, W);
  for (const x of [-12, 4, 32, 40]) kerbRun('z', x, x === -12 ? 2 : -78, 60); kerbRun('z', -12, -78, -6); kerbRun('x', -6, -62, -16); kerbRun('x', 2, -62, -16);
  // Kerb ramps at the crossings.
  for (const [x, d] of [[-12, 'x+'], [4, 'x-'], [32, 'x+'], [40, 'x-']] as const) for (const z of [-40, -2, 22, 50]) if (!(x === -12 && z === -2)) k.slope('walk', d, x, z - 1.4, z + 1.4, W, 0, 0.9);
  // Open drains along the market side, with slab crossings.
  for (let z = -76; z < 58; z += 6) { k.box('concrete', 7.3, 7.9, W + 0.001, W + 0.05, z, z + 3.4, { mapped: false, tint: '#b8ad9b' }); k.box('iron', 7.35, 7.85, W + 0.001, W + 0.006, z + 3.6, z + 5.8, { mapped: false }); }

  /* flyover: deck, parapets and two rows of columns */
  const dy = 6.6;
  k.floor('concrete', 9.5, 30.5, -78, 78, dy + 1.5, { k: 0.12 });
  for (const [x0, x1, y0, y1] of [[9.5, 30.5, dy + 0.55, dy + 0.55]]) for (let z = -78; z < 78; z += 26) k.rect('concrete', [x0, y0, z], [x1 - x0, 0, 0], [0, 0, 26], [0, -1, 0], { k: 0.3, mapped: true, tint: '#d8cfc0' });
  for (const x of [12.2, 17.2, 22.8, 27.8]) for (let z = -78; z < 78; z += 26) { k.rect('concrete', [x - 0.45, dy - 0.5, z], [0.9, 0, 0], [0, 0, 26], [0, -1, 0], { k: 0.3, mapped: true }); for (const s of [-1, 1]) k.rect('concrete', [x + s * 0.45, dy - 0.5, z], [0, 0, 26], [0, 1.05, 0], [s, 0, 0], { k: 0.3, mapped: true }); }
  for (const [x, s] of [[9.5, -1], [30.5, 1]] as const) for (let z = -78; z < 78; z += 26) k.rect('concrete', [x, dy + 0.4, z], [0, 0, 26], [0, 2, 0], [s, 0, 0], { k: 0.3, mapped: true, tint: '#d9cdb9' });
  for (let z = -70; z <= 70; z += 20) {
    k.block('concrete', 10.2, 29.8, z - 0.75, z + 0.75, dy - 1.5, dy - 0.5, 'wall', { k: 0.4 });
    for (const x of [13.5, 26.5]) { k.wall(x - 0.7, x + 0.7, z - 0.7, z + 0.7, 0, dy); k.box('concrete', x - 0.62, x + 0.62, W, dy - 1.45, z - 0.62, z + 0.62, { k: 0.6, tint: '#d3c7b4', skip: 'y+y-' }); k.box('kerb', x - 0.64, x + 0.64, W, 1.35, z - 0.64, z + 0.64, { mapped: false, skip: 'y-', tint: '#ffffff' }); if (rnd() < 0.8) k.box('poster', x - 0.63, x + 0.63, 1.5, 2.9, z - 0.63, z + 0.63, { mapped: false, skip: 'y+y-', tint: pick(['#ffffff', '#e8d9b0', '#c9d8dc']) }); }
  }

  /* the spot: poured by hand between the columns */
  const y = W;
  k.quarter('smoothConcrete', 'z-', -44, 10.5, 29.5, y, 2.1, 1.5, 1.6);
  k.quarter('smoothConcrete', 'z+', 14, 10.5, 29.5, y, 2.1, 1.5, 1.6);
  k.ledge('smoothConcrete', 18, 18.75, -30, -23, y, 0.42); k.ledge('smoothConcrete', 21.4, 22.3, -8, 0, y, 0.38, { tint: '#e3c24e' });
  k.block('smoothConcrete', 16.4, 23.6, -20.5, -14.5, y - 0.1, y + 0.26, 'ledge'); k.slope('smoothConcrete', 'z+', -14.5, 16.4, 23.6, y + 0.26, y, 1.7); k.slope('smoothConcrete', 'z-', -20.5, 16.4, 23.6, y + 0.26, y, 1.7);
  k.ledge('smoothConcrete', 19.7, 20.3, -20, -15, y + 0.26, 0.3);
  k.slope('smoothConcrete', 'x+', 10.2, -28, -12, y + 1.0, y, 2.6); k.slope('smoothConcrete', 'x-', 29.8, -8, 8, y + 1.0, y, 2.6);
  k.bar([[25, y + 0.36, -27], [25, y + 0.36, -20.5]], [[25, y, -26.6], [25, y, -23.7], [25, y, -20.9]]);
  k.bar([[15.6, y + 0.3, 2], [15.6, y + 0.3, 8]], [[15.6, y, 2.4], [15.6, y, 7.6]]);

  /* market, further along under the bridge */
  const stall = (x: number, z: number, tint: string) => {
    k.tube('iron', [[x, W, z], [x, 2.35, z]], 0.022, 5);
    for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283, b = ((i + 1) / 10) * 6.283, r = 1.35, P = (t: number): [number, number, number] => [x + Math.cos(t) * r, 2.0, z + Math.sin(t) * r], t2 = i % 2 ? '#e9e2d0' : tint; k.face('cloth', [[x, 2.5, z], P(a), P(b)], [Math.cos((a + b) / 2) * 0.35, 0.94, Math.sin((a + b) / 2) * 0.35], { mapped: false, tint: t2 }); k.face('cloth', [[x, 2.49, z], P(a), P(b)], [0, -1, 0], { mapped: false, tint: t2 }); }
    k.box('wood', x - 0.85, x + 0.85, W + 0.68, W + 0.74, z - 0.45, z + 0.45, { mapped: false }); for (const i of [-0.78, 0.74]) for (const j of [-0.4, 0.36]) k.box('wood', x + i, x + i + 0.05, W, W + 0.68, z + j, z + j + 0.05, { mapped: false });
    for (let i = 0; i < 26; i++) { const c = pick(['#c8401f', '#e08a1e', '#5d8a2c', '#d9c23a', '#7a2f1a']), px = x + rnd(-0.75, 0.75), pz = z + rnd(-0.36, 0.36), r = rnd(0.045, 0.085); k.cylinder('paint', px, pz, W + 0.74, W + 0.74 + r * 1.6, r, r * 0.6, 7, { tint: c }); }
    k.wall(x - 0.85, x + 0.85, z - 0.45, z + 0.45, W, W + 1.0);
  };
  for (const [x, z, c] of [[11.4, 24, '#c0392b'], [15.6, 27.5, '#1f7a4d'], [20, 24.5, '#d99a1f'], [24.4, 28, '#24618e'], [28.6, 24.2, '#c0392b'], [12.2, 37, '#24618e'], [17.8, 40, '#c0392b'], [23.2, 37, '#1f7a4d'], [28.2, 41, '#d99a1f']] as const) stall(x, z, c);
  for (let i = 0; i < 26; i++) { const x = rnd(10.5, 29), z = rnd(22, 45); if (Math.abs(z - 32) < 2.4) continue; const s = rnd(0.24, 0.42); k.box(pick(['wood', 'paint']), x, x + s * 1.4, W, W + s, z, z + s, { mapped: false, tint: pick(['#d8c39a', '#b7402c', '#2f6e94', '#d8a62e']) }); }

  /* buildings */
  const tints = ['#d9a441', '#c9b38c', '#b5654a', '#d8cbb0', '#7fa08f', '#cf8d52', '#a7b0a8', '#e0c98d'], trims = ['#efe6d2', '#e4d7bd', '#f0ebe0'];
  const row = (x0: number, x1: number, z0: number, z1: number, front: Side[], floors: number, shops: number[], i: number) => building(k, { x0, x1, z0, z1, y: W, floors, wall: 'plaster', tint: tints[i % tints.length], trim: pick(trims), front, look: 'lagos', shops });
  let i = 0;
  for (const [z0, z1, f, s] of [[-78, -65, 3, [0, 1]], [-64.6, -53, 4, [2, 3]], [-52.6, -40, 3, [4, 5]], [-39.6, -26, 4, [6, 7]], [-25.6, -9.1, 3, [8, 9, 10]]] as const) row(-30, -16.05, z0, z1, i === 4 ? ['x+', 'z+'] : ['x+'], f, [...s], i++);
  for (const [x0, x1, f, s] of [[-62, -47, 3, [11, 12]], [-46.6, -30.3, 2, [13, 14]]] as const) row(x0, x1, -24, -9.05, ['z+'], f, [...s], i++);
  for (const [z0, z1, f, s] of [[-78, -62, 4, [15, 16]], [-61.6, -47, 3, [17, 18]], [-46.6, -32, 5, [19, 20]], [-31.6, -16, 3, [21, 22]], [-15.6, 2, 4, [23, 0]], [2.4, 19, 3, [3, 5]], [19.4, 38, 4, [7, 9]], [38.4, 60, 3, [12, 1]]] as const) row(44.05, 60, z0, z1, ['x-'], f, [...s], i++);
  row(-30, -16.05, 44, 60, ['x+', 'z-'], 3, [10, 2, 6], i++);

  /* the square: steps, ledges and a monument */
  const p = W + 1.28;
  k.ground('pavers', -62, -16, 5, 60, W);
  k.block('granite', -56, -34, 22, 50, W - 0.1, p, 'concrete', { tint: '#e2d6c2' });
  k.stairs('granite', 'x+', -34, 26, 46, p, 8, 0.16, 0.38, { tint: '#d9ccb6' });
  const foot = -34 + 0.38 * 7;
  for (const z of [30.5, 41.5]) k.bar([[-34.5, p + 0.62, z], [-34.1, p + 0.62, z], [foot + 0.15, W + 0.62, z], [foot + 0.5, W + 0.62, z]], [[-34.5, p, z], [-32.8, p - 0.64, z], [foot + 0.5, W, z]]);
  for (const [z0, z1] of [[25.1, 26], [46, 46.9]]) { k.solid('granite', { axis: 'x', x0: -36.5, x1: foot + 0.3, z0, z1, bottom: W - 0.1, surface: 'ledge', profile: { kind: 'poly', pts: [[-36.5, p + 0.42], [-34, p + 0.42], [foot + 0.3, W + 0.42]] } }); for (const z of [z0, z1]) k.rail('ledge', [[-36.5, p + 0.42, z], [-34, p + 0.42, z], [foot + 0.3, W + 0.42, z]], 0.8); }
  k.slope('granite', 'z-', 22, -52, -42, p, W, 5.2, { tint: '#d9ccb6' }); k.slope('granite', 'z+', 50, -52, -42, p, W, 5.2, { tint: '#d9ccb6' });
  k.ledge('granite', -50, -49.2, 27, 34, p, 0.42); k.ledge('granite', -50, -49.2, 38, 45, p, 0.42);
  k.block('granite', -46.4, -43.6, 34.6, 37.4, p - 0.1, p + 0.9, 'ledge'); k.box('granite', -45.7, -44.3, p + 0.9, p + 4.6, 35.3, 36.7, { k: 0.6, tint: '#cbbda6' }); k.cylinder('bronze', -45, 36, p + 4.6, p + 5.1, 0.55, 0.4, 18); for (let a = 0; a < 3; a++) k.tube('bronze', [[-45, p + 5, 36], [-45 + 0.7 * Math.cos(a * 2.1), p + 6.3, 36 + 0.7 * Math.sin(a * 2.1)], [-45, p + 7.6 + a * 0.2, 36]], 0.09, 8);
  k.wall(-45.7, -44.3, 35.3, 36.7, p, p + 4);
  k.ledge('granite', -28, -27.3, 12, 19, W, 0.45); k.ledge('granite', -24, -17.6, 24, 24.7, W, 0.36); k.ledge('granite', -28, -27.3, 51, 57, W, 0.45);
  for (const [x, z] of [[-22, 12], [-22, 33], [-58.5, 14], [-58.5, 56], [-31, 56], [-38, 10]]) { k.block('concrete', x - 0.8, x + 0.8, z - 0.8, z + 0.8, W - 0.1, W + 0.4, 'ledge'); k.palm(x, z, W + 0.4, rnd(6, 8.4)); }
  row(-62, -56.2, 16, 40, ['x+'], 2, [4, 8, 11], i++);

  /* lagoon front */
  k.ground('walk', -62, 44, 60, 68, W, 'concrete', { tint: '#e0d5c2' });
  k.ledge('concrete', -60, -20, 67.2, 68, W, 0.44); k.ledge('concrete', -15, 42, 67.2, 68, W, 0.44);
  k.wall(-62, 62, 68.1, 69, -3, 3.4);
  for (let x = -58; x < 42; x += 9) { k.tube('iron', [[x, W, 66.4], [x, 5.2, 66.4], [x, 5.6, 65.4]], 0.05, 7); k.box('paint', x - 0.12, x + 0.12, 5.52, 5.62, 64.9, 65.5, { mapped: false, tint: '#d8d2c0' }); k.lamp(x, 5.45, 65.1, 300); }
  for (const x of [-50, -36, -8, 12, 34]) { k.block('concrete', x - 0.6, x + 0.6, 61, 62.2, W - 0.1, W + 0.35, 'ledge'); k.palm(x, 61.6, W + 0.35, rnd(5.5, 8)); }
  k.floor('water', -160, 170, 68, 260, -1.1, { mapped: false });
  // Far shore: a low skyline and the long bridge.
  for (let q = 0; q < 46; q++) { const x = -150 + q * 6.6 + rnd(-2, 2), h = rnd(5, 34) * (Math.abs(x - 20) < 60 ? 1.25 : 0.6), w = rnd(4, 8); k.box('far', x, x + w, -1, h, 246 + rnd(8), 258, { mapped: false, skip: 'z+y-', tint: pick(['#c9bca8', '#a8a59c', '#8f9396', '#d4c4a2']) }); }
  for (let x = -160; x < 170; x += 12) { k.box('far', x, x + 12, 5, 6.2, 205, 209, { mapped: false, tint: '#c9bfae' }); k.box('far', x + 5, x + 6.4, -1.2, 5, 206, 208, { mapped: false, tint: '#b8ad9c' }); }

  /* street life that stays put */
  const cars: [VehicleKind | 'suv', number, number, number, string][] = [['danfo', -10.6, -70, Math.PI / 2, '#e0a412'], ['danfo', -10.6, -58, Math.PI / 2, '#e0a412'], ['keke', -10.9, -47, Math.PI / 2, '#e3b71d'], ['sedan', -10.7, -33, Math.PI / 2, '#8f9497'], ['danfo', -10.6, 12, Math.PI / 2, '#e0a412'], ['suv', -10.7, 32, Math.PI / 2, '#6d1f1a'], ['keke', 2.8, 44, -Math.PI / 2, '#e3b71d'], ['danfo', 2.6, 54, -Math.PI / 2, '#e0a412'], ['van', 38.6, -60, Math.PI / 2, '#d8d3c6'], ['sedan', 38.8, -38, Math.PI / 2, '#22344a'], ['keke', 38.9, -14, Math.PI / 2, '#e3b71d'], ['danfo', 38.6, 12, Math.PI / 2, '#e0a412'], ['sedan', 33.2, 34, -Math.PI / 2, '#b9b5aa'], ['danfo', -40, -4.7, 0, '#e0a412'], ['sedan', -26, 0.8, Math.PI, '#3f4a45']];
  for (const c of cars) k.parked(...c);
  // Leaning poles and a tangle of cable.
  const poles: [number, number][] = []; for (let z = -74; z <= 58; z += 16.5) poles.push([-15.3, z]);
  for (const [j, [x, z]] of poles.entries()) { k.tube('wood', [[x, W, z], [x + rnd(-0.12, 0.12), 8.4, z + rnd(-0.1, 0.1)]], 0.11, 7); k.box('wood', x - 0.9, x + 0.9, 7.7, 7.82, z - 0.05, z + 0.05, { mapped: false }); if (j % 3 === 1) k.cylinder('paint', x + 0.4, z, 6.2, 7.1, 0.3, 0.3, 12, { tint: '#7d8078' }); k.wall(x - 0.13, x + 0.13, z - 0.13, z + 0.13, W, 5); if (j) for (let c = 0; c < 7; c++) k.wire([poles[j - 1][0] - 0.8 + c * 0.27, 7.75 - (c % 3) * 0.3, poles[j - 1][1]], [x - 0.8 + c * 0.27, 7.75 - (c % 3) * 0.3, z], rnd(0.3, 0.9)); for (let c = 0; c < 3; c++) k.wire([x, 7.4 - c * 0.2, z], [-16.05, rnd(3.5, 7), z + rnd(-6, 6)], rnd(0.15, 0.5), 0.009); }
  for (const [x, z] of [[-15, -20], [5.4, -30], [5.2, 16], [41.2, -50], [41.2, 30]]) { k.box('paint', x, x + 0.95, W, W + 0.62, z, z + 0.6, { mapped: false, tint: '#c23b26' }); k.box('iron', x - 0.04, x + 0.99, W + 0.62, W + 0.66, z - 0.03, z + 0.63, { mapped: false }); k.wall(x, x + 0.95, z, z + 0.6, W, W + 0.66); }
  for (const z of [-55, -25, 18, 48]) k.tree(42.2, z, W, 0.86, 'oak', '#e9f0cf'); k.tree(-34, 56.5, W, 1.05, 'oak', '#e4eec6'); k.tree(-19, 21, W, 0.95, 'oak', '#e9f0cf');
  // North of the playable blocks the roads and the flyover run on into haze.
  const N0 = -190, N1 = -78; const strip = (mat: string, x0: number, x1: number, y: number) => k.floor(mat, x0, x1, N0, N1, y, { mapped: false });
  strip('road', -12, 4, 0); strip('road', 32, 40, 0); strip('walk', -16, -12, W); strip('walk', 4, 32, W); strip('walk', 40, 44, W); strip('concrete', 9.5, 30.5, dy + 1.5);
  k.rect('concrete', [9.5, dy + 0.55, N0], [21, 0, 0], [0, 0, N1 - N0], [0, -1, 0], { mapped: false }); for (const [x, s] of [[9.5, -1], [30.5, 1]] as const) k.rect('concrete', [x, dy + 0.4, N0], [0, 0, N1 - N0], [0, 2, 0], [s, 0, 0], { mapped: false });
  for (let z = -90; z > N0; z -= 20) { k.box('concrete', 10.2, 29.8, dy - 1.5, dy - 0.5, z - 0.75, z + 0.75, { mapped: false }); for (const x of [13.5, 26.5]) k.box('concrete', x - 0.62, x + 0.62, W, dy - 1.45, z - 0.62, z + 0.62, { mapped: false }); }
  for (const [near, s] of [[-16, -1], [44, 1]] as const) for (let z = N0; z < N1; ) { const w = rnd(10, 16), e = Math.min(N1, z + w), d = rnd(12, 17), h = rnd(8, 15); k.box('far', Math.min(near, near + s * d), Math.max(near, near + s * d), 0, h, z, e - 0.1, { mapped: false, skip: 'y-', tint: pick(['#d9a441', '#c9b38c', '#b5654a', '#d8cbb0', '#8aa596', '#cf8d52']) }); z = e; }
  for (const [x0, x1, z0, z1] of [[-220, -16, -260, -78], [44, 230, -260, 68], [-220, -62, -78, 68], [-16, 44, -260, N0]]) k.floor('far', x0, x1, z0, z1, -0.05, { mapped: false, tint: '#8a7a62' });
  for (let q = 0; q < 70; q++) { const west = rnd() < 0.5, x = west ? rnd(-190, -78) : rnd(78, 200), z = rnd(-240, 50), h = rnd(6, 16) * (rnd() < 0.12 ? 3 : 1), w = rnd(6, 13); k.box('far', x - w, x + w, 0, h, z - w, z + w, { mapped: false, skip: 'y-', tint: pick(['#c9bca8', '#b5654a', '#d8cbb0', '#cfa35e', '#a8a59c']) }); }
  k.wall(-12, 4, -78, -77.6, 0, 6); k.wall(32, 40, -78, -77.6, 0, 6);
  for (let z = -72; z < 60; z += 22) { if (Math.abs(z + 2) < 5) continue; k.tube('iron', [[-12.9, W, z], [-12.9, 7.2, z], [-12.3, 7.7, z], [-10.4, 7.85, z]], 0.06, 8); k.box('paint', -10.8, -10.1, 7.76, 7.9, z - 0.13, z + 0.13, { mapped: false, tint: '#c9c6ba' }); k.lamp(-10.2, 7.6, z, 420); k.wall(-13, -12.8, z - 0.1, z + 0.1, W, 5); }
  for (let z = -61; z < 50; z += 22) { k.tube('iron', [[40.5, W, z], [40.5, 7.2, z], [39.8, 7.7, z], [38.2, 7.85, z]], 0.06, 8); k.box('paint', 37.6, 38.3, 7.76, 7.9, z - 0.13, z + 0.13, { mapped: false, tint: '#c9c6ba' }); k.lamp(37.9, 7.6, z, 360); k.wall(40.4, 40.6, z - 0.1, z + 0.1, W, 5); }
  // Night: tubes strapped to the bridge columns, bulbs over the stalls, open shops, lamps round the square.
  for (let z = -70; z <= 50; z += 20) for (const x of [14.3, 25.7]) { k.box('paint', x - 0.04, x + 0.04, 4.3, 4.36, z - 0.6, z + 0.6, { mapped: false, tint: '#e8eee8' }); k.lamp(x + (x < 20 ? 0.3 : -0.3), 4.2, z, 210, [0.82, 1, 0.92], 0.3); }
  for (const [x, z] of [[11.4, 24], [15.6, 27.5], [20, 24.5], [24.4, 28], [28.6, 24.2], [12.2, 37], [17.8, 40], [23.2, 37], [28.2, 41]]) k.lamp(x + 0.3, 1.95, z, 20, [1, 0.66, 0.3], 0.05);
  for (let z = -74; z < -10; z += 6.5) k.lamp(-15, 2.3, z, 40, [1, 0.76, 0.46], 0.2); for (let z = -74; z < 58; z += 7) k.lamp(43, 2.3, z, 36, [1, 0.76, 0.46], 0.2); for (let x = -60; x < -30; x += 6) k.lamp(x, 2.3, -8, 40, [1, 0.78, 0.5], 0.2); for (const x of [-28, -23, -18]) k.lamp(x, 2.4, 43, 44, [1, 0.76, 0.46], 0.2);
  for (const [x, z] of [[-20, 8], [-36, 8], [-54, 8], [-20, 40], [-52, 24], [-52, 48], [-36, 54]]) { const y = x < -40 && z > 20 && z < 50 ? p : W; k.tube('iron', [[x, y, z], [x, y + 4.6, z]], 0.05, 7); k.cylinder('lamp', x, z, y + 4.6, y + 4.95, 0.17, 0.13, 12, { tint: '#e8c890' }); k.lamp(x, y + 5.15, z, 230); k.wall(x - 0.08, x + 0.08, z - 0.08, z + 0.08, y, y + 4); }
  // Plastic chairs, tyres and the rest of the pavement's furniture.
  for (const [x, z, a] of [[12.6, 24.6, 1.2], [14.6, 28.6, 2.6], [21.3, 25.4, -0.7], [25.8, 27.2, -1.8], [13.6, 36.2, 0.5], [19.1, 40.8, -2.2], [24.6, 36.4, 2.0], [-15.4, -50.2, 1.4], [-15.3, -44.8, 1.8], [-15.4, -29.5, 1.5], [-19.6, 43.2, 3.3], [-20.6, 43.1, 2.9], [-25.4, 43.2, 3.0], [43.2, -8, -1.5], [43.3, 7, -1.7], [43.2, 23, -1.4], [-40, 65.6, 0.3], [-38.9, 65.7, -0.4], [6, 63.8, 2.2]]) k.prop('chair', x, z, a, W);
  for (const [x, z, n] of [[-15.35, -20.6, 4], [-14.7, -20.9, 3], [-15.2, -21.4, 2], [43.3, -36, 4], [42.8, -36.6, 2]]) for (let q = 0; q < n; q++) k.prop('tyre', x + rnd(-0.04, 0.04), z + rnd(-0.04, 0.04), rnd(6), W + q * 0.166, undefined, undefined, 1);
  k.prop('tyre', -14.6, -21.7, 0.4, W); k.prop('barber', 43.1, -63.5, -1.2, W, [0.8, 1.3, 1.2]); k.prop('handtruck', 27.2, 33.5, 0.7, W); k.prop('handtruck', 10.4, 30, 2.4, W); k.prop('boombox', 21.8, -8.6, 0.2, W + 0.38); k.prop('boombox', 17.5, 39.75, 3.3, W + 0.74); k.prop('camcorder', -27.6, 14.2, 1, W + 0.45); for (const [x, z, a] of [[-24.5, 58.6, 0], [30, 61, Math.PI], [2, 61, Math.PI]]) k.prop('bench', x, z, a, W, [1.16, 0.85, 0.5]);
  k.zones.push({ x0: -62, x1: -16, z0: 5, z1: 60, surface: 'brick' });
  return { kit: k, layout: k.layout({ x: 20, y: W, z: 8, heading: 0 }) };
}
