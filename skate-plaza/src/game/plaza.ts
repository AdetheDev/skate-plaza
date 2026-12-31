import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CurvePath, CylinderGeometry, DoubleSide, Euler, Group, InstancedMesh, LineCurve3, Matrix4, Mesh, 
  MeshStandardMaterial, PlaneGeometry, QuadraticBezierCurve3, Quaternion, TubeGeometry, Vector3, type LoadingManager, type Material, type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BOUNDS, DECK_EDGE_Z, DECK_Y, HANDRAIL_X, PAVER_BAND, STAIR_X0, STAIR_X1, buildLayout, profileHeight, profileSamples, solidGeometry } from './world';
import { loadPlazaFiles, type Assets, type PlazaFiles } from './assets';
import type { District } from './city';
import { createPlazaMaterials, type PlazaMaterials } from './materials';
import { rand, type Materials } from './textures';
import type { Layout, Solid } from './types';


/** Planar UVs in metres, chosen by face direction. */
function metreUV(g: BufferGeometry): BufferGeometry {
  const p = g.getAttribute('position'), n = g.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const top = ay >= ax && ay >= az;
    uv[i * 2] = top ? p.getX(i) : ax > az ? p.getZ(i) : p.getX(i);
    uv[i * 2 + 1] = top ? p.getZ(i) : p.getY(i);
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
}
function plain(g: BufferGeometry): BufferGeometry {
  const o = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(o.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') o.deleteAttribute(k);
  return o;
}
function block(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, r = 0.012): BufferGeometry {
  const w = x1 - x0, h = y1 - y0, d = z1 - z0;
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)) : new BoxGeometry(w, h, d);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return plain(metreUV(g));
}

/** A slab that follows a ledge profile: used for worn steel edges. */
function edgeStrip(s: Solid, x: number, side: 1 | -1, w: number, drop: number): BufferGeometry {
  const strip: Solid = { ...s, x0: side > 0 ? x - w : x - 0.004, x1: side > 0 ? x + 0.004 : x + w };
  const S = profileSamples(strip);
  const parts: BufferGeometry[] = [];
  for (let i = 1; i < S.length; i++) {
    const a = S[i - 1], b = S[i];
    if (b.z - a.z < 1e-4) continue;
    const pos: number[] = [], nor: number[] = [], uv: number[] = [];
    const q = (p: number[][], n: number[]) => { for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(...p[k]); nor.push(...n); uv.push(p[k][2], p[k][0] + p[k][1]); } };
    const L = 0.004;
    q([[strip.x0, b.y + L, b.z], [strip.x1, b.y + L, b.z], [strip.x1, a.y + L, a.z], [strip.x0, a.y + L, a.z]], [0, a.ny, a.nz]);
    const fx = side > 0 ? strip.x1 : strip.x0;
    const f = [[fx, a.y - drop, a.z], [fx, b.y - drop, b.z], [fx, b.y + L, b.z], [fx, a.y + L, a.z]];
    q(side > 0 ? [f[1], f[0], f[3], f[2]] : f, [side, 0, 0]);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

/** Material slots by name; Blender and assemblePlaza match on these. */
type Slots = Record<'concrete' | 'smoothConcrete' | 'brick' | 'pavers' | 'steel' | 'darkSteel' | 'iron', Material>;

function handrail(layout: Layout, m: Slots): Group {
  const g = new Group();
  const p = layout.rails[0].points;
  const x = HANDRAIL_X;
  // The grindable line, with each end bending down into its own post.
  const top = p[0], bot = p[3];
  const line: Vector3[] = [new Vector3(x, DECK_Y, top.z - 0.08), new Vector3(x, top.y, top.z - 0.08), p[1], p[2], new Vector3(x, bot.y, bot.z + 0.08), new Vector3(x, 0, bot.z + 0.08)];
  const path = new CurvePath<Vector3>();
  let from = line[0];
  for (let i = 1; i < line.length - 1; i++) {
    const r = i === 1 || i === 4 ? 0.08 : 0.1;
    const a = line[i].clone().add(line[i - 1].clone().sub(line[i]).setLength(r));
    const b = line[i].clone().add(line[i + 1].clone().sub(line[i]).setLength(r));
    path.add(new LineCurve3(from, a));
    path.add(new QuadraticBezierCurve3(a, line[i], b));
    from = b;
  }
  path.add(new LineCurve3(from, line[line.length - 1]));
  const len = path.getLength();
  const tube = new TubeGeometry(path as unknown as LineCurve3, 160, 0.026, 14, false);
  const uv = tube.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len, uv.getY(i) * 0.16);
  g.add(new Mesh(tube, m.steel));

  const midZ = -0.82;
  const midTop = p[1].y + ((p[2].y - p[1].y) * (midZ - p[1].z)) / (p[2].z - p[1].z);
  const treadY = 0.16 * (4 - Math.floor((midZ - DECK_EDGE_Z) / 0.38));
  const mid = new CylinderGeometry(0.022, 0.022, midTop - treadY, 14);
  mid.translate(x, (midTop + treadY) / 2, midZ);
  g.add(new Mesh(mid, m.steel));

  const plates: BufferGeometry[] = [], bolts: BufferGeometry[] = [];
  for (const [y, z] of [[DECK_Y, top.z - 0.08], [treadY, midZ], [0, bot.z + 0.08]]) {
    plates.push(block(x - 0.075, x + 0.075, y, y + 0.012, z - 0.075, z + 0.075, 0.003));
    const collar = new CylinderGeometry(0.036, 0.04, 0.018, 16);
    collar.translate(x, y + 0.02, z);
    plates.push(plain(collar));
    for (const dx of [-0.052, 0.052]) for (const dz of [-0.052, 0.052]) {
      const b = new CylinderGeometry(0.009, 0.009, 0.014, 6);
      b.translate(x + dx, y + 0.018, z + dz);
      bolts.push(plain(b));
    }
  }
  g.add(new Mesh(mergeGeometries(plates)!, m.darkSteel), new Mesh(mergeGeometries(bolts)!, m.steel));
  return g;
}

function perimeter(m: Slots): Group {
  const g = new Group();
  const B = BOUNDS;
  const wall: BufferGeometry[] = [], iron: BufferGeometry[] = [];
  const pickets: Matrix4[] = [];
  const runs: { x0: number; x1: number; z0: number; z1: number; y: number; gap?: boolean }[] = [
    { x0: B.x0 - 0.3, x1: B.x1 + 0.3, z0: B.z0 - 0.3, z1: B.z0, y: DECK_Y },
    { x0: B.x0 - 0.3, x1: B.x0, z0: B.z0, z1: DECK_EDGE_Z, y: DECK_Y },
    { x0: B.x1, x1: B.x1 + 0.3, z0: B.z0, z1: DECK_EDGE_Z, y: DECK_Y },
    { x0: B.x0 - 0.3, x1: B.x0, z0: DECK_EDGE_Z, z1: B.z1, y: 0 },
    { x0: B.x1, x1: B.x1 + 0.3, z0: DECK_EDGE_Z, z1: B.z1, y: 0 },
    { x0: B.x0 - 0.3, x1: B.x1 + 0.3, z0: B.z1, z1: B.z1 + 0.3, y: 0 },
  ];
  for (const r of runs) {
    const top = r.y + 0.62;
    wall.push(block(r.x0, r.x1, -0.4, top - 0.07, r.z0, r.z1, 0));
    wall.push(block(r.x0 - 0.04, r.x1 + 0.04, top - 0.07, top, r.z0 - 0.04, r.z1 + 0.04, 0.012));
    const alongX = r.x1 - r.x0 > r.z1 - r.z0;
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const a = alongX ? r.x0 : r.z0, b = alongX ? r.x1 : r.z1;
    for (const y of [top + 0.12, top + 1.12]) iron.push(alongX ? block(a, b, y, y + 0.035, cz - 0.02, cz + 0.02, 0) : block(cx - 0.02, cx + 0.02, y, y + 0.035, a, b, 0));
    const n = Math.floor((b - a) / 0.13);
    for (let i = 0; i <= n; i++) {
      const t = a + ((b - a) * i) / n, post = i % 18 === 0;
      const mt = new Matrix4().makeScale(post ? 3.2 : 1, post ? 1.12 : 1, post ? 3.2 : 1);
      mt.setPosition(alongX ? t : cx, top + 0.64, alongX ? cz : t);
      pickets.push(mt);
    }
  }
  g.add(new Mesh(mergeGeometries(wall)!, m.smoothConcrete), new Mesh(mergeGeometries(iron)!, m.iron));
  const pk = new InstancedMesh(new BoxGeometry(0.016, 1.28, 0.016), m.iron, pickets.length);
  pickets.forEach((q, i) => pk.setMatrixAt(i, q));
  g.add(pk);
  return g;
}

/** Low brick blocks with recessed windows, closing the horizon. */
function backdrop(m: Slots): Group {
  const g = new Group();
  const walls: BufferGeometry[] = [], stone: BufferGeometry[] = [], glass: BufferGeometry[] = [], frames: BufferGeometry[] = [];
  const facade = (at: Matrix4, w: number, h: number, bays: number, floors: number) => {
    const W: BufferGeometry[] = [], S: BufferGeometry[] = [], G: BufferGeometry[] = [], F: BufferGeometry[] = [];
    W.push(block(-w / 2, w / 2, -0.5, h, -4, -0.25, 0));
    const bay = w / bays, fl = (h - 1) / floors, ww = Math.min(1.5, bay * 0.5), wh = fl * 0.62;
    // Piers and spandrels stand proud of the glass, so windows have real depth.
    for (let i = 0; i <= bays; i++) { const c = -w / 2 + i * bay, half = (bay - ww) / 2; W.push(block(Math.max(-w / 2, c - half), Math.min(w / 2, c + half), -0.5, h, -0.25, 0, 0)); }
    for (let f = 0; f <= floors; f++) {
      const y0 = f === 0 ? -0.5 : 0.75 + (f - 1) * fl + wh, y1 = f === floors ? h : 0.75 + f * fl;
      W.push(block(-w / 2, w / 2, y0, y1, -0.25, -0.012, 0));
    }
    for (let i = 0; i < bays; i++) for (let f = 0; f < floors; f++) {
      const c = -w / 2 + (i + 0.5) * bay, y = 0.75 + f * fl;
      G.push(block(c - ww / 2, c + ww / 2, y, y + wh, -0.24, -0.22, 0));
      S.push(block(c - ww / 2 - 0.09, c + ww / 2 + 0.09, y - 0.12, y, -0.2, 0.09, 0), block(c - ww / 2 - 0.13, c + ww / 2 + 0.13, y + wh, y + wh + 0.22, -0.1, 0.035, 0));
      F.push(block(c - 0.025, c + 0.025, y, y + wh, -0.22, -0.18, 0), block(c - ww / 2, c + ww / 2, y + wh * 0.55, y + wh * 0.55 + 0.05, -0.22, -0.18, 0));
    }
    S.push(block(-w / 2 - 0.1, w / 2 + 0.1, h - 0.1, h + 0.18, -4, 0.18, 0), block(-w / 2, w / 2, -0.5, 0.5, -0.1, 0.05, 0));
    for (const [src, dst] of [[W, walls], [S, stone], [G, glass], [F, frames]] as const) for (const q of src) dst.push(q.applyMatrix4(at));
  };
  const M = (x: number, z: number, r: number) => new Matrix4().makeRotationY(r).setPosition(x, 0.4, z);
  facade(M(-17, -31.5, 0), 26, 7.4, 9, 2);
  facade(M(9, -33, 0), 24, 5.6, 8, 2);
  facade(M(36, -31.5, 0), 26, 6.6, 9, 2);
  facade(M(-22.5, -4, Math.PI / 2), 46, 6.8, 15, 2);
  facade(M(24, 2, -Math.PI / 2), 40, 5, 13, 1);
  facade(M(0, 33, Math.PI), 50, 6.2, 16, 2);
  const glassMat = Object.assign(new MeshStandardMaterial({ color: 0x5b656a, roughness: 0.2, metalness: 1 }), { name: 'glass' });
  g.add(new Mesh(mergeGeometries(walls)!, m.brick), new Mesh(mergeGeometries(stone)!, m.smoothConcrete), new Mesh(mergeGeometries(glass)!, glassMat), new Mesh(mergeGeometries(frames)!, m.iron));
  const road = new Mesh(new PlaneGeometry(160, 160).rotateX(-Math.PI / 2), Object.assign(new MeshStandardMaterial({ color: 0x57524b, roughness: 1 }), { name: 'asphalt' }));
  metreUV(road.geometry);
  road.position.y = -0.1;
  g.add(road);
  return g;
}

function trees(): Group {
  const g = new Group();
  const bark: BufferGeometry[] = [];
  const spots: [number, number, number][] = [[-11, -28.6, 1], [-2.5, -29, 0.86], [12.5, -28.6, 1.08], [-18.4, -13, 1.05], [-18.4, 6, 0.95], [19, 13, 1]];
  const per = 2800;
  const leaf = new BufferGeometry();
  leaf.setAttribute('position', new BufferAttribute(new Float32Array([0, -0.5, 0, 0.27, -0.12, 0.07, 0.2, 0.2, 0.05, 0, 0.55, 0, -0.2, 0.2, 0.05, -0.27, -0.12, 0.07]), 3));
  leaf.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5]);
  leaf.computeVertexNormals();
  const mesh = new InstancedMesh(leaf, Object.assign(new MeshStandardMaterial({ side: DoubleSide, roughness: 0.85, color: 0xffffff }), { name: 'foliage' }), per * spots.length);
  const mt = new Matrix4(), q = new Quaternion(), e = new Euler(), s = new Vector3(), p = new Vector3(), c = new Color();
  let k = 0;
  for (const [x, z, sc] of spots) {
    const trunk = new CylinderGeometry(0.055 * sc, 0.13 * sc, 3 * sc, 10);
    trunk.translate(x, 1.5 * sc, z);
    bark.push(plain(trunk));
    const lumps = Array.from({ length: 16 }, () => new Vector3((rand() - 0.5) * 3, 3.7 + rand() * 2.5, (rand() - 0.5) * 3).multiplyScalar(sc));
    for (const l of lumps) {
      // Limbs leave the trunk at different heights, rise, then arch out, with a side shoot each.
      const root = new Vector3(0, (1.7 + rand() * 1.25) * sc, 0), knee = root.clone().lerp(l, 0.42).add(new Vector3((rand() - 0.5) * 0.35, 0.3 + rand() * 0.3, (rand() - 0.5) * 0.35).multiplyScalar(sc));
      const shoot = l.clone().add(new Vector3((rand() - 0.5) * 1.3, 0.2 + rand() * 0.4, (rand() - 0.5) * 1.3).multiplyScalar(sc));
      for (const [from, to, r0, r1] of [[root, knee, 0.055, 0.032], [knee, l, 0.032, 0.012], [knee.clone().lerp(l, 0.4), shoot, 0.016, 0.006]] as const) {
        const d = to.clone().sub(from), len = d.length();
        const b = new CylinderGeometry(r1 * sc, r0 * sc, len, 6);
        b.translate(0, len / 2, 0).applyQuaternion(q.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize())).translate(x + from.x, from.y, z + from.z);
        bark.push(plain(b));
      }
    }
    for (let i = 0; i < per; i++, k++) {
      const l = lumps[i % lumps.length];
      const r = 1.05 * sc * Math.cbrt(rand()), a = rand() * 6.283, h = rand() * 2 - 1, w = Math.sqrt(1 - h * h);
      p.set(x + l.x + r * w * Math.cos(a), l.y + r * h * 0.75, z + l.z + r * w * Math.sin(a));
      e.set(rand() * 6.3, rand() * 6.3, rand() * 6.3);
      s.setScalar((0.11 + rand() * 0.09) * sc);
      mesh.setMatrixAt(k, mt.compose(p, q.setFromEuler(e), s));
      mesh.setColorAt(k, c.setHSL(0.13 + rand() * 0.09, 0.42 + rand() * 0.2, 0.2 + rand() * 0.16));
    }
  }
  g.add(new Mesh(mergeGeometries(bark)!, Object.assign(new MeshStandardMaterial({ color: 0x4a3c30, roughness: 1 }), { name: 'bark' })), mesh);
  return g;
}

function fallenLeaves(layout: Layout): InstancedMesh {
  const n = 420;
  const g = new PlaneGeometry(1, 0.62, 4, 2).rotateX(-Math.PI / 2);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setZ(i, z * (1 - Math.pow(Math.abs(x) * 2, 1.7)));
    p.setY(i, x * x * 0.7 + z * z * 0.8);
  }
  g.computeVertexNormals();
  const mesh = new InstancedMesh(g, Object.assign(new MeshStandardMaterial({ roughness: 0.9, side: DoubleSide }), { name: 'litter' }), n);
  // They blow into corners: along walls, stair ends and ledge bases.
  const drifts: [number, number, number, number][] = [
    [STAIR_X1 - 0.5, 0.35, 0.8, 0.5], [STAIR_X0 + 0.4, 0.3, 0.7, 0.4], [6.5, -1.1, 2.4, 0.35], [-14.4, 6, 0.6, 7], [14.4, 9, 0.6, 7], [-9, -24.6, 4, 1],
    [6.6, 7.5, 0.5, 2.6], [-6.3, -10, 0.5, 2.4], [4.6, 0.4, 0.5, 0.6], [-2.4, 3.2, 2.6, 1.6],
  ];
  const mt = new Matrix4(), q = new Quaternion(), e = new Euler(), s = new Vector3(), v = new Vector3(), c = new Color();
  const B = BOUNDS;
  for (let i = 0; i < n; i++) {
    let x: number, z: number;
    if (i < n * 0.72) { const d = drifts[i % drifts.length]; const g1 = rand() + rand() - 1, g2 = rand() + rand() - 1; x = d[0] + g1 * d[2]; z = d[1] + g2 * d[3]; }
    else { x = B.x0 + 1 + rand() * 28; z = -19 + rand() * 36; }
    let y = -1;
    for (const o of layout.solids) if (!o.hidden && x > o.x0 && x < o.x1 && z > o.z0 && z < o.z1) y = Math.max(y, profileHeight(o, z));
    e.set((rand() - 0.5) * 0.5, rand() * 6.3, (rand() - 0.5) * 0.5);
    s.setScalar(0.035 + rand() * 0.045);
    mesh.setMatrixAt(i, mt.compose(v.set(x, y + 0.004, z), q.setFromEuler(e), s));
    mesh.setColorAt(i, c.setHSL(0.055 + rand() * 0.05, 0.55 + rand() * 0.2, 0.2 + rand() * 0.17));
  }
  mesh.receiveShadow = true;
  return mesh;
}

function groundDecals(p: PlazaMaterials, m: Materials['decals']): Group {
  const g = new Group();
  const make = (tex: Texture, items: [number, number, number, number, number, number][], opacity: number) => {
    const parts = items.map(([x, y, z, w, d, r]) => new PlaneGeometry(w, d).rotateX(-Math.PI / 2).rotateY(r).translate(x, y + 0.003, z));
    const mat = p.decal(tex, opacity);
    const mesh = new Mesh(mergeGeometries(parts)!, mat);
    mesh.renderOrder = 1;
    g.add(mesh);
  };
  make(m.crack, [[-6.4, 0, 6.2, 3, 3, 0.4], [1.6, 0, 4.3, 3.4, 3.4, 2.2], [-1.5, 0, 9.4, 2.8, 2.8, 1.2], [9.8, 0, 13, 3, 3, 0.2], [3, DECK_Y, -6, 3.4, 3.4, 1.9], [-4, DECK_Y, -13, 3, 3, 0.7], [11, DECK_Y, -9, 3, 3, 2.7]], 0.85);
  const scuffs: [number, number, number, number, number, number][] = [];
  for (let i = 0; i < 34; i++) { const lo = rand() < 0.6; scuffs.push([-9 + rand() * 18, lo ? 0 : DECK_Y, lo ? 1.8 + rand() * 15.5 : -19 + rand() * 16.5, 1.6 + rand() * 2.6, 0.45, 1.2 + (rand() - 0.5) * 1.6]); }
  make(m.scuff, scuffs.filter(([x, , z]) => !(x < -7 && z > 5.5 && z < 11) && !(x > 6 && z > 4 && z < 11.5) && !(x < -5.6 && z > -13.6 && z < -6.4) && !(Math.abs(x) > 1.6 && z > -6.5 && z < -1)), 0.8);
  const stains: [number, number, number, number, number, number][] = [];
  for (let i = 0; i < 16; i++) { const lo = rand() < 0.6; stains.push([-4 + rand() * 9, lo ? 0 : DECK_Y, lo ? 2.5 + rand() * 14 : -13.6 + rand() * 6, 1 + rand() * 2.2, 1 + rand() * 2.2, rand() * 6]); }
  make(m.stain, stains, 0.75);
  return g;
}

/** Assembles the baked plaza: geometry and light from tools/bake.py, live decals on top. */
export function assemblePlaza(assets: PlazaFiles, p: PlazaMaterials, decals: Materials['decals']): Group {
  const root = new Group();
  for (const [name, geo] of assets.plaza) {
    const uv1 = geo.getAttribute('uv1');
    if (uv1) geo.setAttribute('lmuv', uv1);
    const mesh = new Mesh(geo, p.byName[name]);
    mesh.receiveShadow = true; // only the skater casts; everything static is already in the bake
    root.add(mesh);
  }
  root.add(groundDecals(p, decals));
  root.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  return root;
}

export async function loadPlaza(base: string, shared: Assets, decals: Materials['decals'], manager: LoadingManager): Promise<District> {
  const f = await loadPlazaFiles(base, manager), m = createPlazaMaterials({ ...shared, ...f, dispose() {} });
  return { id: 'plaza', layout: buildLayout(), group: assemblePlaza(f, m, decals), grid: f.grid, probe: f.probe, open: 2.05, dispose() { m.dispose(); f.dispose(); } };
}

/** Source geometry for the bake (run by tools/export-plaza.ts). */
export function buildPlaza(layout: Layout, m: Slots): Group {
  const root = new Group();
  const rough: BufferGeometry[] = [], smoothG: BufferGeometry[] = [], edges: BufferGeometry[] = [], caps: BufferGeometry[] = [];
  const B = BOUNDS;

  for (const s of layout.solids) {
    if (s.hidden) continue;
    if (s.id === 'lower' || s.id === 'upper') rough.push(solidGeometry(s));
    else if (s.surface === 'stairs') {
      const top = profileHeight(s, s.z0);
      rough.push(block(s.x0 - 0.02, s.x1 + 0.02, top - 0.4, top, s.z0 - 0.2, s.z1, 0.014));
    } else smoothG.push(solidGeometry(s));
    if (s.surface === 'ledge' && s.id !== 'pad') {
      edges.push(edgeStrip(s, s.x0, -1, 0.055, 0.06), edgeStrip(s, s.x1, 1, 0.055, 0.06));
    }
  }
  // Rounded nosing on the deck above the top riser, and a steel lip on the drop.
  rough.push(block(STAIR_X0, STAIR_X1, DECK_Y - 0.3, DECK_Y + 0.0015, DECK_EDGE_Z - 0.3, DECK_EDGE_Z + 0.002, 0.014));
  edges.push(block(STAIR_X1 + 0.75, 9, DECK_Y - 0.06, DECK_Y + 0.004, DECK_EDGE_Z - 0.05, DECK_EDGE_Z + 0.004, 0.003));
  // Metal kick plates where the banks meet the flat, as in any real spot.
  for (const id of ['bankL', 'bankR']) {
    const s = layout.solids.find((q) => q.id === id)!;
    const z = s.z1 - 0.24;
    const y = profileHeight(s, z), k = Math.atan2(y, 0.24);
    const plate = new BoxGeometry(s.x1 - s.x0 - 0.02, 0.006, 0.27);
    plate.rotateX(k).translate((s.x0 + s.x1) / 2, y / 2 + 0.004, z + 0.12);
    caps.push(plain(metreUV(plate)));
  }

  const add = (geos: BufferGeometry[], mat: Material) => {
    const mesh = new Mesh(mergeGeometries(geos)!, mat);
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  };
  add(rough, m.concrete);
  add(smoothG, m.smoothConcrete);
  add(edges, m.darkSteel);
  add(caps, m.darkSteel);

  // Paver strip: a visual inlay matching the physics' brick zone.
  const pv = new Mesh(new PlaneGeometry(B.x1 - B.x0, PAVER_BAND.z1 - PAVER_BAND.z0).rotateX(-Math.PI / 2).translate(0, DECK_Y + 0.003, (PAVER_BAND.z0 + PAVER_BAND.z1) / 2), m.pavers);
  metreUV(pv.geometry);
  pv.receiveShadow = true;
  root.add(pv);

  // Tubular coping sits on the exact line the grind collider uses.
  const cope: BufferGeometry[] = [];
  for (const r of layout.rails) {
    if (r.kind !== 'coping') continue;
    const c = new CylinderGeometry(0.03, 0.03, r.length, 14).rotateZ(Math.PI / 2);
    c.translate((r.points[0].x + r.points[1].x) / 2, r.points[0].y - 0.022, r.points[0].z);
    const uv = c.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * r.length, uv.getX(i) * 0.19);
    cope.push(plain(c));
  }
  add(cope, m.steel);

  const rail = handrail(layout, m), fence = perimeter(m), back = backdrop(m), tr = trees();
  for (const g of [rail, fence, back, tr]) g.traverse((o) => { o.castShadow = o.receiveShadow = true; });
  root.add(rail, fence, back, tr, fallenLeaves(layout));

  root.traverse((o) => { o.matrixAutoUpdate = false; o.updateMatrix(); });
  return root;
}
