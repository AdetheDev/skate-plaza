import {
  BackSide, BoxGeometry, BufferGeometry, Color, CylinderGeometry, DataTexture, DoubleSide, Float32BufferAttribute, FloatType, Group, InstancedMesh, InstancedBufferAttribute, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, NearestFilter, Object3D, PlaneGeometry, Quaternion, RGBAFormat, ShaderMaterial, SphereGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Assets } from './assets';
import { flash, NOISE } from './materials';
import { at, frameAt, HALF, newFrame, type Track } from './storm-track';
import type { Barrier } from './storm-race';

const LAMP_GAP = 9;
/** Shared clock and lightning for every storm shader. */
export const storm = { time: { value: 0 }, bolt: { value: 0 }, boltAt: { value: new Vector3(0.3, 0.4, -0.86) } };
const rng = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/* ------------------------------------ sky ------------------------------------ */
export function stormSky(): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, uniforms: { uT: storm.time, uBolt: storm.bolt, uAt: storm.boltAt },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * mat4( mat3( modelViewMatrix ) ) * vec4( position, 1. ); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform float uT, uBolt; uniform vec3 uAt; ${NOISE}
      float fbm( vec2 p ){ float a = .5, s = 0.; for ( int i = 0; i < 6; i++ ) { s += a * vn( p ); p = mat2( 1.6, 1.2, -1.2, 1.6 ) * p + 7.3; a *= .5; } return s; }
      void main(){
        vec3 d = normalize( vD ); float up = max( d.y, 0. ); vec2 q = d.xz / ( up + .16 ) * 1.15 + vec2( uT * .012, uT * .004 );
        vec2 w = vec2( fbm( q * .8 + 3. ), fbm( q * .8 + 11. ) ); float c = fbm( q + w * 1.5 ), e = fbm( q + w * 1.5 + vec2( .09, -.14 ) );
        // Torn undersides: lit where the cloud thins, dark where it hangs.
        float body = smoothstep( .28, .78, c ), lip = clamp( ( c - e ) * 3.2 + .5, 0., 1. );
        vec3 col = mix( vec3( .15, .17, .19 ), vec3( .026, .032, .04 ), body ); col = mix( col, col * 1.75, lip * .7 );
        col = mix( vec3( .118, .134, .15 ), col, smoothstep( .0, .26, up ) );
        col += uBolt * vec3( .75, .86, 1.1 ) * pow( max( dot( d, normalize( uAt ) ), 0. ), 5. ) * ( .35 + body ) + uBolt * .05;
        if ( d.y < 0. ) col = mix( vec3( .118, .134, .15 ), vec3( .03, .035, .04 ), smoothstep( 0., -.25, d.y ) );
        gl_FragColor = vec4( col, 1. );
      }`,
  });
}

/* --------------------------------- materials --------------------------------- */
type Patch = { vertex?: string; varying?: string; common?: string; colour?: string; rough?: string; normal?: string; glow?: string; uniforms?: Record<string, { value: unknown }> };
/** A standard material with a few lines of our own at the usual places. */
function patched(m: MeshStandardMaterial, key: string, p: Patch): MeshStandardMaterial {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uT: storm.time, uFlash: flash }, p.uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vWN; ${p.varying ?? ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n{ vec4 w4 = vec4( position, 1. ); vec3 n3 = normal;\n#ifdef USE_INSTANCING\n w4 = instanceMatrix * w4; n3 = mat3( instanceMatrix ) * n3;\n#endif\n vW = ( modelMatrix * w4 ).xyz; vWN = normalize( mat3( modelMatrix ) * n3 ); }\n${p.vertex ?? ''}`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vWN; uniform float uT; uniform vec3 uFlash; ${NOISE} ${(p.varying ?? '').replace(/attribute [^;]+;/g, '')} ${p.common ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${p.colour ?? ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${p.rough ?? ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${p.normal ?? ''}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uFlash * .5;\n${p.glow ?? ''}`);
  };
  m.customProgramCacheKey = () => `storm-${key}`;
  return m;
}
/** Rain-streaked paint and concrete, mapped from three sides by world position. */
const WEATHER = `
  float run = vn( vec2( ( vW.x + vW.z ) * 2.2, vW.y * .16 ) ) * .6 + vn( vec2( ( vW.x - vW.z ) * 7., vW.y * .4 ) ) * .4;
  float steepness = 1. - abs( vWN.y ); diffuseColor.rgb *= mix( 1., .5 + .8 * run, steepness * .75 );`;

interface Kit { box(x: number, y: number, z: number, w: number, h: number, d: number, yaw?: number, tilt?: number): void; beam(a: Vector3, b: Vector3, r: number, sides?: number): void; build(m: MeshStandardMaterial): Mesh }
const UP = new Vector3(0, 1, 0);
function kit(): Kit {
  const parts: BufferGeometry[] = [], M = new Matrix4(), q = new Quaternion(), e = new Object3D();
  const add = (g: BufferGeometry) => { g.deleteAttribute('uv'); parts.push(g.index ? g.toNonIndexed() : g); };
  return {
    box(x, y, z, w, h, d, yaw = 0, tilt = 0) { e.rotation.set(tilt, yaw, 0, 'YXZ'); add(new BoxGeometry(w, h, d).applyMatrix4(M.compose(new Vector3(x, y, z), q.setFromEuler(e.rotation), new Vector3(1, 1, 1)))); },
    beam(a, b, r, sides = 4) { const d = b.clone().sub(a), l = d.length(); add(new CylinderGeometry(r, r, l, sides, 1).applyMatrix4(M.compose(a.clone().add(b).multiplyScalar(0.5), q.setFromUnitVectors(UP, d.normalize()), new Vector3(1, 1, 1)))); },
    build(m) { const g = mergeGeometries(parts)!; g.computeBoundingSphere(); return new Mesh(g, m); },
  };
}

export interface StormWorld { root: Group; barriers: Object3D[]; update(): void; dispose(): void }

export function buildStorm(t: Track, assets: Assets, marks: readonly Barrier[]): StormWorld {
  const root = new Group(), F = newFrame(), rnd = rng(4242), own: { dispose(): void }[] = [];
  const add = <T extends Object3D>(o: T): T => { root.add(o); return o; };
  const { scans } = assets, keep = <T extends { dispose(): void }>(m: T): T => { own.push(m); return m; };

  /* ---- where the road is, for keeping buildings off it ---- */
  const away = (x: number, z: number, top: number, below = false): number => { let d = Infinity; for (let i = 0; i < t.length; i += 6) if (below || t.y[i] < top + 12) d = Math.min(d, Math.hypot(t.x[i] - x, t.z[i] - z)); return d; };

  /* ---- lamp positions, read by the wet road to draw their reflections ---- */
  const lamps = Math.floor(t.length / LAMP_GAP), lampData = new Float32Array(lamps * 2 * 4);
  for (let i = 0; i < lamps; i++) for (const side of [0, 1]) { frameAt(t, i * LAMP_GAP + 4, side ? HALF + 0.12 : -HALF - 0.12, 0.46, F); lampData.set([F.pos.x, F.pos.y, F.pos.z, 1], (side * lamps + i) * 4); }
  const lampTex = keep(new DataTexture(lampData, lamps, 2, RGBAFormat, FloatType)); lampTex.minFilter = lampTex.magFilter = NearestFilter; lampTex.needsUpdate = true;

  /* ---- ribbons along the road ---- */
  const stations: number[] = []; for (let s = 0; s < t.length;) { stations.push(s); s += Math.abs(at(t.bend, s)) > 0.002 ? 2 : 4; } stations.push(t.length);
  /** Sweeps a line of points (u, h) along the road. Points face the way they turn. */
  const ribbon = (points: [number, number][], from = 0, to = t.length, closed = false): BufferGeometry => {
    const P: number[] = [], N: number[] = [], S: number[] = [], I: number[] = [], pts = closed ? [...points, points[0]] : points, segs = pts.length - 1, st = stations.filter((s) => s >= from && s <= to);
    const n = new Vector3(), a = new Vector3(), b = new Vector3();
    st.forEach((s, k) => {
      frameAt(t, s, 0, 0, F);
      for (let j = 0; j < segs; j++) {
        const [u0, h0] = pts[j], [u1, h1] = pts[j + 1], l = Math.hypot(u1 - u0, h1 - h0);
        n.copy(F.up).multiplyScalar((u1 - u0) / l).addScaledVector(F.right, -(h1 - h0) / l);
        a.copy(F.pos).addScaledVector(F.right, u0).addScaledVector(F.up, h0); b.copy(F.pos).addScaledVector(F.right, u1).addScaledVector(F.up, h1);
        P.push(a.x, a.y, a.z, b.x, b.y, b.z); N.push(n.x, n.y, n.z, n.x, n.y, n.z); S.push(s, u0, s, u1);
        if (k) { const o = (k * segs + j) * 2, q = o - segs * 2; I.push(q, q + 1, o, q + 1, o + 1, o); }
      }
    });
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(P, 3)); g.setAttribute('normal', new Float32BufferAttribute(N, 3)); g.setAttribute('aT', new Float32BufferAttribute(S, 2)); g.setIndex(I); return g;
  };

  /* ---- the road ---- */
  const road = keep(patched(new MeshStandardMaterial({ roughness: 0.4, metalness: 0 }), 'road', {
    varying: 'attribute vec2 aT; varying vec2 vT;', vertex: 'vT = aT;', uniforms: { tGrit: { value: scans.grit.c }, tGritN: { value: scans.grit.n }, tLamps: { value: lampTex }, uLamps: { value: lamps } },
    common: `uniform sampler2D tGrit, tGritN, tLamps; uniform float uLamps; float wet, paintM;
      float ring( vec2 p, float t ){ vec2 i = floor( p ), f = fract( p ) - .5; float r = h21( i ), k = fract( t * ( .9 + r * .5 ) + r * 7. ); vec2 o = ( vec2( h2( i + 3. ), h21( i + 9. ) ) - .5 ) * .5; float d = length( f - o ); return sin( ( d - k * .34 ) * 60. ) * smoothstep( .05, .0, abs( d - k * .34 ) ) * ( 1. - k ); }`,
    colour: `float s = vT.x, u = vT.y, au = abs( u ); float near = exp( - vViewPosition.z * .035 );
      vec3 g1 = texture2D( tGrit, vec2( u, s ) * .33 ).rgb; float lum = dot( g1, vec3( .33 ) );
      // Tyre-polished lanes, patches and seams.
      float lane = vn( vec2( u * 1.7, s * .018 ) ) * .6 + vn( vec2( u * 5., s * .05 ) ) * .4, patchy = smoothstep( .55, .6, vn( vec2( u * .3 + 5., s * .045 ) ) );
      diffuseColor.rgb = vec3( .036, .038, .041 ) * ( .55 + lum * 1.5 ) * ( .7 + .55 * lane ) * mix( 1., .72, patchy );
      float seam = lineAt( s / 12., .0022 ) + lineAt( ( u + 1.9 ) / 7.6, .0016 ); diffuseColor.rgb *= 1. - .6 * min( seam, 1. );
      float worn = smoothstep( .3, .5, vn( vec2( u * 9., s * 2.4 ) ) * .5 + vn( vec2( u * 31., s * 9. ) ) * .5 );
      float red = smoothstep( 5.72, 5.76, au ) * ( 1. - smoothstep( 6.62, 6.66, au ) ), white = ( 1. - smoothstep( .055, .075, abs( au - 2.3 ) ) ) * step( .5, fract( s / 9. ) ) + ( 1. - smoothstep( .05, .07, abs( au - 5.58 ) ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .3, .035, .025 ) * ( .6 + .7 * lum ), red * worn ); diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .3, .31, .31 ), white * worn * .75 ); paintM = max( red, white ) * worn;
      float pool = vn( vec2( u * .42 + 3., s * .06 ) ) * .55 + vn( vec2( u * 1.3, s * .2 ) ) * .3 + vn( vec2( u * 4., s * .8 ) ) * .15 + smoothstep( 4.8, 7., au ) * .16;
      wet = smoothstep( .46, .62, pool ); diffuseColor.rgb *= mix( .8, .42, wet );`,
    rough: 'roughnessFactor = mix( .34 + .16 * lum, .045, wet ); roughnessFactor = mix( roughnessFactor, roughnessFactor * .8, paintM );',
    normal: `{ vec3 tn = texture2D( tGritN, vec2( u, s ) * .33 ).xyz * 2. - 1.; float rip = ring( vec2( u, s ) * 2.6, uT * 1.6 ) + ring( vec2( u, s ) * 4.1 + 17., uT * 1.9 );
      vec3 along = normalize( ( viewMatrix * vec4( - dFdx( vW ) * dFdy( vT.x ) + dFdy( vW ) * dFdx( vT.x ), 0. ) ).xyz + 1e-6 ), across = normalize( cross( normal, along ) );
      vec2 b = tn.xy * mix( .5, .02, wet ) * near + rip * near * .1 * mix( .35, 1., wet ) + ( vec2( vn( vec2( u, s ) * 3. + uT * .8 ), vn( vec2( s, u ) * 3. - uT ) ) - .5 ) * .035 * wet;
      normal = normalize( normal + across * b.x + along * b.y ); }`,
    // Each kerb lamp leaves a long streak on the wet road, pointing at the eye.
    glow: `{ vec3 V = normalize( cameraPosition - vW ), Nw = normalize( vWN + ( vec3( vn( vW.xz * 2.3 ), .5, vn( vW.zx * 2.3 + 5. ) ) - .5 ) * mix( .11, .035, wet ) ), R = reflect( - V, Nw ), sideV = normalize( cross( Nw, V ) );
      float fr = .035 + .965 * pow( 1. - max( dot( Nw, V ), 0. ), 5. ), sh = mix( .04, .014, wet ), sv = mix( .2, .13, wet ); vec3 sum = vec3( 0. ); float base = floor( vT.x / ${LAMP_GAP.toFixed(1)} );
      for ( int i = -1; i < 7; i++ ) for ( int k = 0; k < 2; k++ ) { float id = base + float( i ); if ( id < 0. || id >= uLamps ) continue;
        vec3 L = texelFetch( tLamps, ivec2( int( id ), k ), 0 ).xyz - vW; float dist = length( L ); L /= dist; vec3 e = L - R; float a = dot( e, sideV ), b = length( e - a * sideV );
        sum += exp( - a * a / ( sh * sh ) - b * b / ( sv * sv ) ) * mix( .5, 1.5, wet ) * fr / ( .5 + dist * .09 ) + diffuseColor.rgb * max( L.y, .05 ) * 2.6 / ( .5 + dist * dist ); }
      totalEmissiveRadiance += sum * vec3( 1., .83, .58 ); }`,
  }));
  add(new Mesh(ribbon([[-HALF - 0.05, 0], [-4, 0], [0, 0], [4, 0], [HALF + 0.05, 0]]), road));

  /* ---- kerbs, deck and rails ---- */
  const concrete = keep(patched(new MeshStandardMaterial({ roughness: 0.62 }), 'concrete', {
    uniforms: { tC: { value: scans.concrete.c } }, common: 'uniform sampler2D tC;',
    colour: `vec3 aw = pow( abs( vWN ), vec3( 4. ) ); aw /= aw.x + aw.y + aw.z; vec3 tc = texture2D( tC, vW.zy * .22 ).rgb * aw.x + texture2D( tC, vW.xz * .22 ).rgb * aw.y + texture2D( tC, vW.xy * .22 ).rgb * aw.z; diffuseColor.rgb = tc * vec3( .5, .52, .54 ); ${WEATHER}`,
    rough: 'roughnessFactor = mix( .7, .22, smoothstep( .4, .9, vWN.y ) );',
  })); concrete.side = DoubleSide;
  const steel = keep(patched(new MeshStandardMaterial({ color: 0x8b949b, roughness: 0.32, metalness: 0.85 }), 'steel', {}));
  const dark = keep(patched(new MeshStandardMaterial({ color: 0x23282d, roughness: 0.4, metalness: 0.5 }), 'steel', {}));
  const red = keep(patched(new MeshStandardMaterial({ color: 0x9e1b14, roughness: 0.34, metalness: 0.1 }), 'red', { colour: `${WEATHER} diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .09, .04, .025 ), smoothstep( .66, .74, vn( vW.xy * 1.3 + vW.z ) * .6 + vn( vW.zy * 5. ) * .4 ) * .8 );` }));
  const lit = keep(new MeshBasicMaterial({ color: 0xffffff, toneMapped: true, fog: true })); lit.color.setRGB(5.5, 4.4, 3);
  const amber = keep(new MeshBasicMaterial()); amber.color.setRGB(8, 3.6, 0.7);
  const beacon = keep(new MeshBasicMaterial()); beacon.color.setRGB(9, 0.5, 0.3);

  for (const d of [-1, 1]) {
    const side: [number, number][] = [[HALF, 0], [HALF + 0.1, 0.72], [HALF + 0.46, 0.72], [HALF + 0.5, -0.5], [HALF - 1.4, -1.5]];
    add(new Mesh(ribbon(d > 0 ? side : side.map(([u, h]) => [-u, h] as [number, number]).reverse()), concrete));
    for (const h of [1.04, 1.38]) { const r = 0.035, c = d * (HALF + 0.28); add(new Mesh(ribbon([[c - r, h - r], [c - r, h + r], [c + r, h + r], [c + r, h - r]], 0, t.length, true), steel)); }
  }
  add(new Mesh(ribbon([[HALF - 1.4, -1.5], [3.2, -3.1], [-3.2, -3.1], [-HALF + 1.4, -1.5]]), concrete));

  /** Many copies of one shape, placed in road space. */
  const along = (g: BufferGeometry, m: MeshStandardMaterial | MeshBasicMaterial, spots: { s: number; u: number; h: number; flip?: boolean; scale?: number }[]): InstancedMesh => {
    const mesh = new InstancedMesh(g, m, spots.length), M = new Matrix4(), back = new Vector3();
    spots.forEach((p, i) => { frameAt(t, p.s, p.u, p.h, F); if (p.flip) { F.right.negate(); F.fwd.negate(); } mesh.setMatrixAt(i, M.makeBasis(F.right, F.up, back.copy(F.fwd).negate()).setPosition(F.pos).scale(new Vector3(1, p.scale ?? 1, 1))); });
    mesh.frustumCulled = false; own.push({ dispose: () => mesh.dispose() }); return add(mesh);
  };
  const posts: { s: number; u: number; h: number }[] = [], boxes: typeof posts = [];
  for (let s = 1.5; s < t.length; s += 3) for (const d of [-1, 1]) posts.push({ s, u: d * (HALF + 0.28), h: 1.06 });
  for (let i = 0; i < lamps; i++) for (const d of [-1, 1]) boxes.push({ s: i * LAMP_GAP + 4, u: d * (HALF + 0.055), h: 0.44 });
  along(new BoxGeometry(0.05, 0.7, 0.05), steel, posts); along(new BoxGeometry(0.06, 0.2, 0.62), lit, boxes); along(new BoxGeometry(0.05, 0.3, 0.78), dark, boxes.map((b) => ({ ...b, u: b.u + Math.sign(b.u) * 0.018 })));

  /* ---- piers ---- */
  const piers = kit();
  for (let s = 330; s < 2120; s += 38) { frameAt(t, s, 0, -3, F); const y = F.pos.y, yaw = at(t.yaw, s); let hit = false; for (let i = 0; i < t.length; i += 5) if (Math.abs(i - s) > 40 && t.y[i] < y - 4 && Math.hypot(t.x[i] - F.pos.x, t.z[i] - F.pos.z) < 11) hit = true; if (hit) continue; piers.box(F.pos.x, y / 2 - 0.4, F.pos.z, 3.4, y + 0.8, 2, yaw); piers.box(F.pos.x, y - 0.5, F.pos.z, 9.5, 1.4, 2.4, yaw); }
  add(piers.build(concrete));

  /* ---- the bridge: two red portals, a sagging cable each side, hangers ---- */
  const bridge = kit(), wires = kit(), v = new Vector3(), v2 = new Vector3(), TW = [34, 262], SPAN = TW[1] - TW[0];
  const cable = (s: number) => { const k = s < TW[0] ? (TW[0] - s) / 60 : s > TW[1] ? (s - TW[1]) / 60 : 0; const c = (s - (TW[0] + TW[1]) / 2) / (SPAN / 2); return k > 0 ? 44 - 42 * Math.min(1, k) : 7 + 37 * c * c; };
  for (const s of TW) for (const d of [-1, 1]) {
    frameAt(t, s, d * 10.4, -30, F); v.copy(F.pos); frameAt(t, s, d * 8.3, 46, F); bridge.beam(v, F.pos, 0.95); v2.copy(F.pos);
    for (const h of [18, 31, 44]) { frameAt(t, s, -9.4 + (h / 46) * 1, h, F); v.copy(F.pos); frameAt(t, s, 9.4 - (h / 46) * 1, h, F); if (d > 0) bridge.beam(v, F.pos, 0.6); }
    if (d > 0) for (const [a, b] of [[18, 31], [31, 44]]) for (const e of [-1, 1]) { frameAt(t, s, -8.8 * e, a, F); v.copy(F.pos); frameAt(t, s, 8.6 * e, b, F); bridge.beam(v, F.pos, 0.28); }
  }
  for (const d of [-1, 1]) for (let s = 0; s < 318; s += 6) {
    const u = (h: number) => d * (8.4 + Math.sin(Math.min(1, h / 30) * 1.57) * 0.9 - (h > 30 ? (h - 30) * 0.06 : 0));
    frameAt(t, s, u(cable(s)), cable(s), F); v.copy(F.pos); frameAt(t, s + 6, u(cable(s + 6)), cable(s + 6), F); wires.beam(v, F.pos, 0.24, 6);
    if (cable(s) > 3) { frameAt(t, s, d * 7.9, 0.1, F); wires.beam(v, F.pos, 0.055, 5); }
  }
  add(bridge.build(red)); add(wires.build(red));

  /* ---- towers ---- */
  const towers: { x: number; z: number; w: number; d: number; h: number; yaw: number; kind: number }[] = [];
  const tower = (s: number, u: number, w: number, d: number, h: number, kind: number) => { frameAt(t, s, u, 0, F); towers.push({ x: F.pos.x, z: F.pos.z, w, d, h, yaw: at(t.yaw, s) + 0.12, kind }); };
  tower(95, -46, 44, 38, 330, 1); tower(395, -44, 30, 30, 260, 0); tower(600, 56, 36, 32, 290, 1); tower(700, -52, 34, 34, 230, 0); tower(560, -78, 40, 30, 200, 0);
  for (let i = 0; i < 520 && towers.length < 105; i++) {
    const s = rnd() * 900, d = rnd() < 0.5 ? -1 : 1, u = d * (55 + rnd() * rnd() * 420), w = 18 + rnd() * 24, dd = 18 + rnd() * 24, h = 50 + rnd() * rnd() * 190; frameAt(t, s, u, 0, F);
    if (away(F.pos.x, F.pos.z, h) < Math.hypot(w, dd) / 2 + 15 || towers.some((o) => Math.hypot(o.x - F.pos.x, o.z - F.pos.z) < (o.w + w) / 2 + 9)) continue;
    // Leave the drop open: that is the view.
    if (s > 720 && Math.abs(u) < 190) continue;
    towers.push({ x: F.pos.x, z: F.pos.z, w, d: dd, h, yaw: Math.round(rnd() * 3) * 0.4, kind: rnd() < 0.3 ? 1 : 0 });
  }
  // A far row across the water, seen from the quay.
  frameAt(t, t.finish, 0, 0, F); const end = F.pos.clone(), dir = F.fwd.clone().setY(0).normalize(), cross = F.right.clone().setY(0).normalize();
  for (let i = 0; i < 60; i++) { const a = (rnd() - 0.5) * 900, b = 520 + rnd() * 240; const p = end.clone().addScaledVector(cross, a).addScaledVector(dir, b); towers.push({ x: p.x, z: p.z, w: 22 + rnd() * 26, d: 22 + rnd() * 26, h: 50 + rnd() * rnd() * 230, yaw: rnd(), kind: 0 }); }
  frameAt(t, 2255, 66, 0, F); towers.push({ x: F.pos.x, z: F.pos.z, w: 40, d: 40, h: 210, yaw: at(t.yaw, 2255), kind: 1 });
  const facade = keep(patched(new MeshStandardMaterial({ roughness: 0.55 }), 'tower', {
    varying: 'attribute vec4 aKind; varying vec3 vL; varying vec4 vK;', vertex: 'vL = position * vec3( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 1 ].xyz ), length( instanceMatrix[ 2 ].xyz ) ); vK = aKind;',
    common: 'float glassM; vec3 winL;',
    colour: `vec2 fuv = vec2( abs( normalize( vWN ).y ) > .5 ? 0. : vL.x + vL.z, vL.y ); float open = step( .5, vK.y ); vec2 cell = mix( vec2( 3.1, 3.5 ), vec2( 4.6, 3.8 ), open ), id = floor( fuv / cell ), f = fract( fuv / cell );
      float aa = fwidth( fuv.y / cell.y ) + fwidth( fuv.x / cell.x ), far = smoothstep( .25, 1.1, aa ), roof = step( .5, abs( vWN.y ) );
      float win = smoothstep( .1, .13, f.x ) * smoothstep( .1, .13, 1. - f.x ) * smoothstep( .2, .23, f.y ) * smoothstep( .06, .09, 1. - f.y ); win = mix( win, .55, far ) * ( 1. - roof );
      float r = h21( id + vK.x * 71. ), on = step( r, .2 + .1 * h21( vec2( floor( id.y / 3. ), vK.x ) ) );
      vec3 warm = mix( vec3( 1., .74, .42 ), vec3( .75, .9, 1. ), step( .72, h2( id + vK.x ) ) );
      // Lattice kind: open slabs on a steel frame, work lights inside.
      float slab = smoothstep( .84, .88, f.y ) + smoothstep( .9, .93, f.x ) + smoothstep( .07, .04, abs( f.x - f.y ) ) * .8 * step( .5, h21( floor( id / 2. ) ) ); slab = mix( clamp( slab, 0., 1. ), .3, far );
      glassM = mix( win, 0., open ); vec3 wall = mix( vec3( .1, .107, .115 ), vec3( .16, .155, .15 ), fract( vK.x * 7.3 ) );
      diffuseColor.rgb = mix( mix( wall, vec3( .018, .022, .027 ), win ), mix( vec3( .012, .014, .017 ), vec3( .13, .15, .17 ), slab ), open * ( 1. - roof ) ); ${WEATHER}
      float inside = ( .45 + .55 * h21( id * 3. + floor( f * 3. ) ) ) * smoothstep( .0, .5, f.y );
      winL = warm * mix( on * win * inside * 1.5, .16, far ) * ( 1. - open ) + open * ( 1. - roof ) * vec3( 1., .86, .6 ) * mix( step( r, .24 ) * smoothstep( .6, .8, f.y ) * ( 1. - slab ) * 5. * smoothstep( .28, .1, abs( f.x - .45 ) ), .14, far );`,
    rough: 'roughnessFactor = mix( .6, .08, glassM * ( 1. - far ) );', glow: 'totalEmissiveRadiance += winL * ( 1. - roof );',
  }));
  const tg = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), tm = new InstancedMesh(tg, facade, towers.length), kinds = new Float32Array(towers.length * 4), O = new Object3D(), tips: { x: number; y: number; z: number }[] = [];
  towers.forEach((o, i) => { O.position.set(o.x, 0, o.z); O.rotation.set(0, o.yaw, 0); O.scale.set(o.w, o.h, o.d); O.updateMatrix(); tm.setMatrixAt(i, O.matrix); kinds.set([rnd(), o.kind, 0, 0], i * 4); if (o.h > 120) tips.push({ x: o.x, y: o.h + 7, z: o.z }); });
  tg.setAttribute('aKind', new InstancedBufferAttribute(kinds, 4)); tm.frustumCulled = false; add(tm);
  const masts = kit(); for (const p of tips) masts.beam(new Vector3(p.x, p.y - 8, p.z), new Vector3(p.x, p.y, p.z), 0.35); add(masts.build(dark));
  const spots = (list: { x: number; y: number; z: number }[], g: BufferGeometry, m: MeshBasicMaterial) => { const k = new InstancedMesh(g, m, list.length), M = new Matrix4(); list.forEach((p, i) => k.setMatrixAt(i, M.makeTranslation(p.x, p.y, p.z))); k.frustumCulled = false; own.push({ dispose: () => k.dispose() }); return add(k); };
  spots(tips, new SphereGeometry(0.8, 8, 6), beacon);

  /* ---- ground and water ---- */
  const water = keep(patched(new MeshStandardMaterial({ color: 0x0b1418, roughness: 0.16 }), 'water', {
    common: 'float wave( vec2 p ){ return vn( p * .05 + uT * .11 ) * 2.2 + vn( p * .13 - uT * .2 ) * 1.1 + vn( p * .42 + uT * .5 ) * .42; }',
    colour: 'float wv = wave( vW.xz ); float cap = smoothstep( .74, .84, vn( vW.xz * .3 + uT * .3 ) * .55 + vn( vW.xz * 1.1 - uT * .5 ) * .45 ) * smoothstep( 1.6, 2.5, wv ); diffuseColor.rgb = mix( vec3( .012, .026, .032 ), vec3( .32, .36, .38 ), cap );',
    rough: 'roughnessFactor = mix( .14, .7, cap ) + min( .22, vViewPosition.z * .0006 );',
    normal: '{ float e = .6; float k = exp( - vViewPosition.z * .004 ); vec3 nw = normalize( vec3( wv - wave( vW.xz + vec2( e, 0. ) ), 1.5 / max( k, .2 ), wv - wave( vW.xz + vec2( 0., e ) ) ) ); normal = normalize( ( viewMatrix * vec4( nw, 0. ) ).xyz ); }',
  }));
  const mid = Math.floor(t.length / 2); add(new Mesh(new PlaneGeometry(3400, 3400).rotateX(-Math.PI / 2).translate(t.x[mid], 0, t.z[mid]), water));
  const yard = keep(patched(new MeshStandardMaterial({ roughness: 0.4 }), 'yard', {
    uniforms: { tC: { value: scans.concrete.c } }, common: 'uniform sampler2D tC; float pd;',
    colour: `diffuseColor.rgb = texture2D( tC, vW.xz * .09 ).rgb * vec3( .2, .21, .22 ) * ( .6 + .7 * vn( vW.xz * .08 ) ); diffuseColor.rgb *= 1. - .5 * ( lineAt( vW.x / 9., .004 ) + lineAt( vW.z / 9., .004 ) ); pd = smoothstep( .5, .62, vn( vW.xz * .11 ) * .7 + vn( vW.xz * .5 ) * .3 ) * step( .5, vWN.y );
      vec2 gd = abs( fract( vW.xz / 34. ) - .5 ) * 34.; diffuseColor.rgb *= mix( 1., .45, pd );`,
    rough: 'roughnessFactor = mix( .55, .06, pd );', glow: 'totalEmissiveRadiance += vec3( 1., .72, .42 ) * ( .05 * exp( - dot( gd, gd ) * .012 ) ) * step( .5, vWN.y );',
  }));
  const slab = (s0: number, s1: number, pad: number, top: number) => { let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity; for (let i = s0; i <= s1; i += 4) { x0 = Math.min(x0, t.x[i]); x1 = Math.max(x1, t.x[i]); z0 = Math.min(z0, t.z[i]); z1 = Math.max(z1, t.z[i]); } const g = new BoxGeometry(x1 - x0 + pad * 2, top + 6, z1 - z0 + pad * 2).translate((x0 + x1) / 2, top / 2 - 3, (z0 + z1) / 2); add(new Mesh(g, yard)); return { x0: x0 - pad, x1: x1 + pad, z0: z0 - pad, z1: z1 + pad }; };
  slab(0, 780, 260, 1.4); const quayTop = t.y[t.length] - 0.35, quay = slab(1740, t.length, 74, quayTop);

  /* ---- the port: containers, cranes, sheds, lights ---- */
  const cans: { x: number; y: number; z: number; yaw: number; c: number }[] = [], COLOURS = [0x8d2a1d, 0x1d4a6b, 0x2f5b46, 0xa9762a, 0x6d7276, 0x7a3b22, 0x26323b, 0x9aa0a1];
  const stack = (x: number, z: number, yaw: number, y: number, rows: number, high: number) => { for (let r = 0; r < rows; r++) for (let q = 0, top = 1 + Math.floor(rnd() * high); q < top; q++) cans.push({ x: x + Math.sin(yaw + 1.571) * r * 2.6, y: y + 1.3 + q * 2.62, z: z + Math.cos(yaw + 1.571) * r * 2.6, yaw, c: COLOURS[Math.floor(rnd() * COLOURS.length)] }); };
  for (let s = 1760; s < 2070; s += 15) for (const d of [-1, 1]) for (const row of [0, 1]) { frameAt(t, s, d * (19 + row * 24), 0, F); if (away(F.pos.x, F.pos.z, 30) > 13) stack(F.pos.x, F.pos.z, at(t.yaw, s), quayTop, 3 + Math.floor(rnd() * 4), row ? 5 : 3); }
  const crane = kit(), bulbs: { x: number; y: number; z: number }[] = [];
  const gantry = (x: number, z: number, y: number, yaw: number) => {
    const c = Math.cos(yaw), q = Math.sin(yaw), P = (a: number, h: number, b: number) => new Vector3(x + a * c + b * q, y + h, z - a * q + b * c);
    for (const a of [-9, 9]) for (const b of [-11, 11]) { crane.beam(P(a, 0, b), P(a * 0.86, 40, b * 0.9), 0.95); }
    for (const b of [-11, 11]) { crane.beam(P(-8.6, 13, b), P(8.6, 13, b), 0.6); crane.beam(P(-8.6, 13, b), P(7.8, 38, b * 0.9), 0.35); crane.beam(P(8.6, 13, b), P(-7.8, 38, b * 0.9), 0.35); crane.beam(P(-7.8, 39, b * 0.9), P(7.8, 39, b * 0.9), 0.7); }
    for (const a of [-3, 3]) { crane.beam(P(a, 40.5, -26), P(a, 40.5, 58), 0.85); crane.beam(P(a, 62, 6), P(a, 41, 52), 0.22); crane.beam(P(a, 62, 6), P(a, 41, -24), 0.22); crane.beam(P(a * 2.6, 40, 9.9), P(a, 62, 6), 0.6); }
    for (let b = -24; b < 58; b += 8) { crane.beam(P(-3, 40.5, b), P(3, 40.5, b), 0.3); bulbs.push(P(0, 39.4, b)); }
    crane.box(P(0, 43.5, -14).x, y + 43.5, P(0, 0, -14).z, 7, 4.6, 11, yaw); crane.beam(P(0, 40, 26), P(0, 20, 26), 0.09); crane.box(P(0, 19, 26).x, y + 19, P(0, 0, 26).z, 2.6, 1, 12, yaw);
    bulbs.push(P(-3, 62.6, 6), P(3, 62.6, 6), P(-9, 14, 11), P(9, 14, 11));
  };
  for (const [s, u] of [[1800, -72], [1885, -72], [1975, -74], [2140, -70], [2230, -70]] as const) { frameAt(t, s, u, 0, F); gantry(F.pos.x, F.pos.z, quayTop, at(t.yaw, s) - Math.PI / 2); }
  add(crane.build(red)); spots(bulbs, new BoxGeometry(0.9, 0.35, 0.9), lit);
  const sheds = kit(), doors = kit(), wallLamps: { x: number; y: number; z: number }[] = [], poles = kit(), heads: { x: number; y: number; z: number }[] = [];
  for (let s = 2100; s < t.length - 14; s += 26) { const yaw = at(t.yaw, s); for (const d of [-1, 1]) { frameAt(t, s, d * 19.5, 0, F); sheds.box(F.pos.x, quayTop + 5, F.pos.z, 17, 10, 25.4, yaw); sheds.box(F.pos.x, quayTop + 10.3, F.pos.z, 17.8, 0.6, 25.8, yaw); for (const k of [-6.4, 6.4]) { frameAt(t, s + k, d * 10.94, 0, F); doors.box(F.pos.x, quayTop + 2.9, F.pos.z, 0.2, 5.4, 7.4, yaw); } for (const k of [-12.6, 0, 12.6]) { frameAt(t, s + k, d * 10.8, 0, F); wallLamps.push({ x: F.pos.x, y: quayTop + 6.7, z: F.pos.z }); } } }
  for (let s = 1760; s < t.length; s += 30) { const d = (s / 30) % 2 < 1 ? -1 : 1; frameAt(t, s, d * 8.6, 0, F); v.copy(F.pos); poles.beam(v, v2.set(v.x, v.y + 11, v.z), 0.11, 7); frameAt(t, s, d * 5.6, 11.3, F); poles.beam(v2, F.pos, 0.07, 6); heads.push({ x: F.pos.x, y: F.pos.y - 0.1, z: F.pos.z }); }
  add(sheds.build(concrete)); const shutter = keep(patched(new MeshStandardMaterial({ color: 0x2a3036, roughness: 0.35, metalness: 0.6 }), 'shutter', { colour: `diffuseColor.rgb *= .55 + .7 * abs( fract( vW.y * 4.5 ) - .5 ) * 2.; ${WEATHER}` })); add(doors.build(shutter)); add(poles.build(dark));
  spots(wallLamps, new BoxGeometry(0.5, 0.42, 0.5), lit);
  /* boats, riding out the weather */
  const hulls = kit(), decks = kit(), wake: Mesh[] = [], foam = keep(new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: storm.time }, vertexShader: 'varying vec2 q; varying float vF; void main(){ q = uv; vec4 p = modelViewMatrix * vec4( position, 1. ); vF = exp( - .0000064 * dot( p.xyz, p.xyz ) ); gl_Position = projectionMatrix * p; }', fragmentShader: `varying vec2 q; varying float vF; uniform float uT; ${NOISE} void main(){ float x = abs( q.x - .5 ) * 2., y = 1. - q.y; float arm = smoothstep( .16, .0, abs( x - ( .1 + y * .85 ) ) ) + smoothstep( .3 * ( 1. - y ), 0., x ) * .8; float a = arm * exp( - y * 2.6 ) * ( .35 + vn( vec2( q.x * 26., q.y * 40. + uT * 3. ) ) ); gl_FragColor = vec4( vec3( .4, .44, .46 ), clamp( a, 0., .85 ) * vF ); }` }));
  frameAt(t, 1180, 0, 0, F); const bay = F.pos.clone();
  for (let i = 0, n = 0; i < 260 && n < 24; i++) {
    const a = rnd() * 6.28, r = 60 + rnd() * 430, x = bay.x + Math.cos(a) * r, z = bay.z + Math.sin(a) * r, big = n % 3 === 0, L = big ? 58 + rnd() * 34 : 14 + rnd() * 8, w = big ? 11 : 4, yaw = rnd() * 6.28;
    if (away(x, z, 14) < L / 2 + 16 || (x > quay.x0 - 30 && x < quay.x1 + 30 && z > quay.z0 - 30 && z < quay.z1 + 30)) continue; n++;
    hulls.box(x, big ? 2.4 : 0.9, z, w, big ? 6 : 2.2, L, yaw); const f = (q: number) => new Vector3(x - Math.sin(yaw) * q, 0, z - Math.cos(yaw) * q), b = f(-L * 0.36);
    decks.box(b.x, big ? 9 : 2.8, b.z, w * 0.86, big ? 9 : 2, L * 0.12, yaw); if (big) for (let k = -2; k < 4; k++) { const c = f(k * 12.6 - 4); for (const o of [-2.7, 0, 2.7]) for (let h = 0; h < 1 + Math.floor(rnd() * 3); h++) cans.push({ x: c.x + Math.cos(yaw) * o, y: 6.8 + h * 2.62, z: c.z - Math.sin(yaw) * o, yaw, c: COLOURS[Math.floor(rnd() * 8)] }); }
    for (const k of big ? [-0.42, -0.2, 0.05, 0.3, 0.47] : [-0.3, 0.45]) { const c = f(L * k); heads.push({ x: c.x, y: (big ? 14.5 : 5) + Math.abs(k) * 3, z: c.z }); } const m = new Mesh(new PlaneGeometry(L * 1.5, L * 2.6).rotateX(-Math.PI / 2), foam), back = f(-L * 0.9); m.position.set(back.x, 0.6, back.z); m.rotation.y = yaw; m.renderOrder = 2; wake.push(add(m));
  }
  add(hulls.build(dark)); add(decks.build(concrete)); spots(heads, new BoxGeometry(1.1, 0.12, 1.1), lit);
  const canMat = keep(patched(new MeshStandardMaterial({ roughness: 0.42, metalness: 0.15 }), 'can', { varying: 'varying vec3 vL;', vertex: 'vL = position;', colour: `float rib = abs( fract( ( abs( vL.x ) > 1.2 ? vL.z : vL.x ) * 3.4 ) - .5 ) * 2.; diffuseColor.rgb *= ( .55 + .55 * smoothstep( .2, .8, rib ) * ( 1. - step( .5, abs( vWN.y ) ) ) + .3 * step( .5, abs( vWN.y ) ) ); ${WEATHER} diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .1, .045, .025 ), smoothstep( .68, .75, vn( vW.xy * 1.6 + vW.z ) * .6 + vn( vW.zy * 6. ) * .4 ) );` }));
  const cg = new BoxGeometry(2.44, 2.59, 12.19), cm = new InstancedMesh(cg, canMat, cans.length), tint = new Color();
  cans.forEach((c, i) => { O.position.set(c.x, c.y, c.z); O.rotation.set(0, c.yaw, 0); O.scale.set(1, 1, 1); O.updateMatrix(); cm.setMatrixAt(i, O.matrix); cm.setColorAt(i, tint.setHex(c.c)); }); cm.frustumCulled = false; add(cm);

  /* ---- steam from the works by the quay ---- */
  const puffs = new InstancedMesh(new PlaneGeometry(1, 1), keep(new ShaderMaterial({ transparent: true, depthWrite: false, side: DoubleSide, uniforms: { uT: storm.time }, vertexShader: 'varying vec2 q; varying float a, r; uniform float uT; void main(){ q = uv - .5; vec4 c = instanceMatrix * vec4( 0., 0., 0., 1. ); r = instanceMatrix[ 0 ][ 0 ]; float k = fract( uT * .05 + r ); c.xyz += vec3( k * 34. + sin( r * 40. + uT * .3 ) * 3., k * 74., k * 12. ); a = smoothstep( 0., .08, k ) * ( 1. - k ); vec4 p = viewMatrix * c; p.xy += ( uv - .5 ) * ( 7. + k * 34. ); a *= exp( - .0000064 * dot( p.xyz, p.xyz ) ); gl_Position = projectionMatrix * p; }', fragmentShader: `varying vec2 q; varying float a, r; uniform float uT; ${NOISE} void main(){ float d = length( q ) * 2.; float n = vn( q * 5. + r * 30. + uT * .1 ) * .6 + vn( q * 13. - uT * .2 ) * .4; gl_FragColor = vec4( vec3( .34, .37, .4 ), smoothstep( 1., .1, d + n * .5 ) * a * .6 ); }` })), 26);
  frameAt(t, 1690, -120, 0, F); const M = new Matrix4(); for (let i = 0; i < 26; i++) puffs.setMatrixAt(i, M.makeScale(i / 26 + 0.001, 1, 1).setPosition(F.pos.x, 6, F.pos.z)); puffs.frustumCulled = false; puffs.renderOrder = 4; add(puffs);

  /* ---- works barriers ---- */
  const boardMat = keep(patched(new MeshStandardMaterial({ roughness: 0.4 }), 'works', { varying: 'varying vec3 vL;', vertex: 'vL = position;', colour: `float st = step( .5, fract( ( vL.x + vL.y ) * 2.6 ) ); diffuseColor.rgb = mix( vec3( .62, .6, .55 ), vec3( .5, .03, .02 ), st ); ${WEATHER}` }));
  const barriers = marks.map((b) => {
    const g = new Group(), board = new Mesh(new BoxGeometry(b.half * 2, 0.2, 0.05).translate(0, 0.42, 0), boardMat), low = new Mesh(new BoxGeometry(b.half * 2, 0.13, 0.05).translate(0, 0.17, 0), boardMat); g.add(board, low);
    for (const d of [-1, 1]) { g.add(new Mesh(new BoxGeometry(0.05, 0.54, 0.05).translate(d * (b.half - 0.12), 0.27, 0), steel), new Mesh(new BoxGeometry(0.06, 0.04, 0.55).translate(d * (b.half - 0.12), 0.02, 0), steel), new Mesh(new SphereGeometry(0.075, 10, 8).translate(d * (b.half - 0.12), 0.6, 0), amber)); }
    return add(g);
  });

  return {
    root, barriers,
    update() { amber.color.setRGB(8, 3.6, 0.7).multiplyScalar(Math.sin(storm.time.value * 9) > 0 ? 1.3 : 0.12); beacon.color.setRGB(9, 0.5, 0.3).multiplyScalar(0.35 + 0.65 * Math.max(0, Math.sin(storm.time.value * 2.2))); },
    dispose() { root.traverse((o) => { (o as Mesh).geometry?.dispose(); }); for (const o of own) o.dispose(); },
  };
}
