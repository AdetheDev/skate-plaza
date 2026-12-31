import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, Float32BufferAttribute, FogExp2, Group, InstancedBufferAttribute, InstancedBufferGeometry, LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, NormalBlending, Object3D, PerspectiveCamera, PlaneGeometry, Points, Quaternion, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector2, Vector3, type PMREMGenerator, type WebGLRenderTarget,
} from 'three';
import type { Assets } from './assets';
import type { SkateAudio } from './audio';
import { tallFov } from './device';
import { flash, lightHere, type LightHere } from './materials';
import { makeBody, type Body, type CastLibrary, type PersonId } from './people';
import type { SkatePhysics } from './physics';
import { Skater } from './skater';
import { StrikeField } from './storm-meteors';
import { FALL, StormRace, STRIKES, type Racer, type RaceInput } from './storm-race';
import { at, buildTrack, frameAt, HALF, newFrame, type Track } from './storm-track';
import { buildStorm, storm, stormSky, type StormWorld } from './storm-world';
import type { Materials } from './textures';
import type { FastHud, RaceHud } from './types';

/** Who races: a face, a suit colour, a helmet colour. */
const FIELD: readonly (readonly [PersonId, number, number])[] = [['teo', 0xb3171a, 0xc9201d], ['ines', 0xd9dcdc, 0xe8eaea], ['marcus', 0x17191c, 0x0f1113], ['theo', 0xd59a17, 0xe0ab22], ['dayo', 0x1f5fa8, 0x2a72c4], ['ines', 0x1d2023, 0xd84a1a], ['teo', 0x2c7a54, 0xe6e8e4], ['theo', 0xe1e3e3, 0x16181a], ['marcus', 0x5a2b7a, 0x6d3594]];
const UP = new Vector3(0, 1, 0);

function plate(n: number, light: boolean): CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
  g.fillStyle = light ? '#e9ebea' : '#15181b'; g.fillRect(0, 0, 256, 256); g.fillStyle = light ? '#121417' : '#eceeed';
  g.font = '700 178px Barlow, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 128, 122, 226); g.fillRect(26, 214, 204, 9);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
}

interface Rider { r: Racer; sk: Skater; body: Body; light: LightHere; state: Record<string, unknown> & { pos: Vector3; fwd: Vector3; up: Vector3; vel: Vector3 }; shade: Mesh }

/** Storm run: its own scene, its own road, seen from the rider's helmet. */
export class StormRun {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(74, 16 / 9, 0.12, 1500);
  race: StormRace;
  readonly riders: Rider[] = [];
  motion = true;
  /** For the lens: how hard the last knock was, 0..1, fading. */
  hit = 0;
  private readonly world: StormWorld; private readonly sky: Mesh; private readonly env: WebGLRenderTarget; private readonly key = new DirectionalLight(0xc8d8ea, 0.55);
  private readonly rain: Mesh<InstancedBufferGeometry, ShaderMaterial>; private readonly spray: Points<BufferGeometry, ShaderMaterial>; private readonly mist: { p: Float32Array; a: Float32Array; v: Float32Array; next: number };
  private readonly F = newFrame(); private readonly G = newFrame(); private readonly v = new Vector3(); private readonly v2 = new Vector3(); private readonly m = new Matrix4(); private readonly q = new Quaternion(); private readonly look = new Quaternion();
  private roll = 0; private shake = 0; private dip = 0; private dipV = 0; private yaw = 0; private nextBolt = 5; private bolt = 0; private fov = 74; private first = true; private t = 0; private acc = 0; private readonly own: { dispose(): void }[] = [];
  private readonly strikes = this.keep(new StrikeField(STRIKES)); private glow = 0;
  private count = 3; private goAt = -1;
  result: RaceHud['result'] = null;
  onChange: () => void = () => undefined;
  onFinish: (place: number, time: number) => boolean = () => false;

  static async create(assets: Assets, cast: CastLibrary, mats: Materials, pmrem: PMREMGenerator, audio: SkateAudio, tune: { speed: number; turn: number }, progress: (d: number) => void): Promise<StormRun> {
    const ids = [...new Set(FIELD.map((f) => f[0]))]; let n = 0;
    const got = new Map(await Promise.all(ids.map(async (id) => { const a = await cast.load(id); progress((++n / ids.length) * 0.7); return [id, a] as const; })));
    await document.fonts?.load('700 40px Barlow').catch(() => undefined);
    const bodies = FIELD.map(([id]) => got.get(id)!);
    // Let the progress line draw before the heavy lifting.
    await new Promise((r) => setTimeout(r, 30));
    return new StormRun(assets, bodies, cast, mats, pmrem, audio, tune);
  }

  private constructor(assets: Assets, people: Awaited<ReturnType<CastLibrary['load']>>[], cast: CastLibrary, private readonly mats: Materials, pmrem: PMREMGenerator, private readonly audio: SkateAudio, private readonly tune: { speed: number; turn: number }) {
    const track: Track = buildTrack();
    this.race = new StormRace(track, tune, 7);
    this.scene.fog = new FogExp2(new Color(0.118, 0.134, 0.15), 0.00135);
    this.sky = new Mesh(new SphereGeometry(900, 40, 24), stormSky()); this.sky.frustumCulled = false; this.sky.renderOrder = -10;
    const dome = new Scene(); dome.add(new Mesh(new SphereGeometry(50, 40, 24), this.sky.material)); this.env = pmrem.fromScene(dome, 0.01, 0.1, 100); this.scene.environment = this.env.texture; this.scene.environmentIntensity = 1.5;
    this.key.position.set(0.4, 1, 0.3); this.scene.add(this.sky, this.key);
    this.world = buildStorm(track, assets, this.race.barriers); this.scene.add(this.world.root);
    FIELD.forEach(([, suit, helmet], i) => this.riders.push(this.suitUp(i, people[i], cast, suit, helmet)));
    this.rain = this.makeRain(); this.scene.add(this.rain);
    const N = 900; this.mist = { p: new Float32Array(N * 3).fill(-999), a: new Float32Array(N * 2), v: new Float32Array(N * 4), next: 0 }; this.spray = this.makeSpray(N); this.scene.add(this.spray);
    this.scene.add(this.strikes.root); this.placeBarriers();
  }

  /* ------------------------------ racers ------------------------------ */
  private suitUp(i: number, person: Awaited<ReturnType<CastLibrary['load']>>, cast: CastLibrary, suit: number, helmet: number): Rider {
    const r = this.race.racers[i], light = lightHere(), body = makeBody(person, light); light.uSunHere.value = 1; light.uAmbHere.value = 1;
    const c = new Color(suit), dark = c.r + c.g + c.b < 0.12, pale = c.r + c.g + c.b > 1.6, trimC = new Color(dark ? helmet : pale ? 0x15181b : 0xd6d9d9); if (dark && trimC.r + trimC.g + trimC.b < 0.1) trimC.setHex(0xa9b0b4);
    // Race leathers: keep the folds of the scanned clothes, replace their colour.
    for (const m of body.materials) {
      const before = m.onBeforeCompile, key = m.customProgramCacheKey();
      m.onBeforeCompile = (sh, rd) => {
        before.call(m, sh, rd); sh.uniforms.uSuit = { value: c }; sh.uniforms.uTrim = { value: trimC };
        if (!sh.fragmentShader.includes('uDye')) return;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
        sh.fragmentShader = sh.fragmentShader.replace('uniform vec3 uDye;', 'uniform vec3 uDye, uSuit, uTrim; varying vec3 vRest;')
          .replace('diffuseColor.rgb *= mix( uDye, vec3( 1. ), masks.r );', `float fold = clamp( .62 + ( dot( diffuseColor.rgb, vec3( .3, .59, .11 ) ) - .12 ) * 1.1, .4, 1.15 ); float fw = .006, arm = abs( vRest.x ); vec3 dk = vec3( .016, .017, .019 );
            float shin = smoothstep( - fw, fw, -.36 - vRest.y - abs( vRest.x ) * .5 ), boot = smoothstep( - fw, fw, -.84 - vRest.y ), glove = smoothstep( - fw, fw, arm - .565 ), yoke = smoothstep( - fw, fw, vRest.y - .5 - abs( vRest.x ) * .3 ) * step( arm, .24 ), cuff = smoothstep( .012, .006, abs( arm - .36 ) ) + smoothstep( .012, .006, abs( arm - .4 ) ), rib = smoothstep( .05, .043, abs( vRest.z ) ) * step( vRest.y, .42 ) * step( arm, .3 ) * step( -.84, vRest.y );
            vec3 su = mix( uSuit, uTrim, clamp( max( max( shin, yoke ), max( cuff, rib ) ), 0., 1. ) ); su = mix( su, dk, max( boot, glove ) );
            float seam = smoothstep( .006, .002, abs( vRest.y + .02 ) ) + smoothstep( .005, .002, abs( vRest.x ) ) * step( vRest.y, .5 ) * step( 0., vRest.z ); diffuseColor.rgb = su * mix( fold, 1., masks.r * .6 ) * ( 1. - .55 * min( seam, 1. ) ); roughnessFactor = mix( .42, .62, max( boot, glove ) ); masks = vec3( 0. );`);
      };
      m.customProgramCacheKey = () => `suit-${key}`;
    }
    // Hair stays inside the helmet.
    body.scene.traverse((o) => { const m = o as Mesh; if (m.isMesh && body.materials.length > 2 && m.material === body.materials[body.materials.length - 1] && (m.material as MeshStandardMaterial).alphaTest > 0) m.visible = false; });
    const sk = new Skater(this.mats, body, cast.motion); sk.root.updateMatrixWorld(true);
    const bone = (n: string) => body.bones.get(`Bip01_${n}`)!, head = bone('Head').getWorldPosition(new Vector3()), chest = bone('Spine2').getWorldPosition(new Vector3());
    const hold = (o: Object3D, b: Object3D, x: number, y: number, z: number, yaw = 0) => { o.position.set(x, y, z); o.rotation.y = yaw; sk.root.add(o); sk.root.updateMatrixWorld(true); b.attach(o); };
    const hc = new Color(helmet), shell = this.keep(new MeshStandardMaterial({ color: hc, roughness: 0.16, metalness: 0.05 })), visor = this.keep(new MeshStandardMaterial({ color: 0x07090b, roughness: 0.05, metalness: 0.6 })), trim = this.keep(new MeshStandardMaterial({ color: dark ? 0xd9dcdc : 0x15181b, roughness: 0.3 }));
    const h = new Group(), dome = new Mesh(new SphereGeometry(0.146, 30, 22).scale(0.93, 1.04, 1.13), shell);
    const chin = new Mesh(new LatheGeometry([new Vector2(0.105, -0.15), new Vector2(0.126, -0.12), new Vector2(0.133, -0.05), new Vector2(0.134, 0)], 26).scale(0.98, 1, 1.12), shell);
    const glass = new Mesh(new SphereGeometry(0.149, 26, 12, Math.PI * 1.1, Math.PI * 0.8, Math.PI * 0.34, Math.PI * 0.27).scale(0.93, 1.02, 1.13), visor), stripe = new Mesh(new CylinderGeometry(0.1485, 0.1485, 0.03, 32, 1, true).rotateZ(Math.PI / 2).scale(1, 1.045, 1.135), trim);
    h.add(dome, chin, glass, stripe); hold(h, bone('Head'), 0, head.y + 0.085, head.z - 0.018);
    const flip = i % 2 === 1, tex = this.keep(plate(r.number, dark)), back = this.keep(new MeshStandardMaterial({ map: tex, roughness: 0.4 }));
    for (const [z, a] of [[0.075, 0]] as const) { const g = new CylinderGeometry(0.2, 0.2, 0.25, 12, 1, true, -0.62, 1.24).scale(1, 1, 0.62); if (flip) { const u = g.attributes.uv; for (let k = 0; k < u.count; k++) u.setX(k, 1 - u.getX(k)); } hold(new Mesh(g, back), bone('Spine2'), 0, chest.y - 0.02, z, a); }
    const shade = new Mesh(new PlaneGeometry(1.5, 1.1).rotateX(-Math.PI / 2), this.keep(new MeshBasicMaterial({ map: this.mats.decals.blob, transparent: true, depthWrite: false, opacity: 0.75, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -3 }))); this.scene.add(shade);
    this.scene.add(sk.root);
    const state = {
      pos: new Vector3(), fwd: new Vector3(0, 0, -1), up: new Vector3(0, 1, 0), vel: new Vector3(), boardPos: new Vector3(), mode: 'ground', footing: flip ? 'regular' : 'goofy', travel: 1, steer: 0, slide: 0, speed: 0, crouched: false, charge: 0, manual: 'none', balance: 0,
      landAge: 9, landImpact: 0, popAge: 9, popped: false, airTime: 0, pushPhase: -1, yawRate: 0, grindKind: '', bailAge: 0, boardSpin: 0, walkSpeed: 0, tricks: { flipping: false, shuv: 0, roll: 0 },
    };
    return { r, sk, body, light, state, shade };
  }
  private keep<T extends { dispose(): void }>(o: T): T { this.own.push(o); return o; }

  /* ----------------------------- weather ----------------------------- */
  private makeRain(): Mesh<InstancedBufferGeometry, ShaderMaterial> {
    const n = 2600, g = new InstancedBufferGeometry(), seeds = new Float32Array(n * 4); for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    g.setAttribute('position', new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('aS', new InstancedBufferAttribute(seeds, 4)); g.instanceCount = n;
    const m = this.keep(new ShaderMaterial({
      transparent: true, depthWrite: false, blending: NormalBlending, uniforms: { uT: storm.time, uEye: { value: new Vector3() }, uGo: { value: new Vector3() }, uFlash: flash },
      vertexShader: `attribute vec4 aS; uniform float uT; uniform vec3 uEye, uGo; varying float vA; varying float vX;
        void main(){ vec3 B = vec3( 26., 15., 26. ), fall = vec3( 3.2, -11.5 - aS.w * 3., 1.4 ); vec3 p = mod( aS.xyz * B + fall * uT - uEye, B ) - B * .5;
          // Seen against our own speed, over a short exposure.
          vec3 rel = fall - uGo; float len = length( rel ); vec3 tail = rel * .0135; vec4 a = viewMatrix * vec4( uEye + p, 1. ), b = viewMatrix * vec4( uEye + p - tail, 1. ); vec4 c = mix( a, b, position.y );
          vec2 d = b.xy / max( -b.z, .05 ) - a.xy / max( -a.z, .05 ); vec2 side = normalize( vec2( - d.y, d.x ) + 1e-5 ); c.xy += side * position.x * ( .0022 + .0011 * -c.z * .12 ); vX = position.x; float z = - max( a.z, b.z );
          vA = smoothstep( .5, 1.6, z ) * smoothstep( 13., 6., length( p ) ) * ( .16 + .2 * aS.w ); gl_Position = projectionMatrix * c; if ( z < .3 ) gl_Position = vec4( 2., 2., 2., 1. ); }`,
      fragmentShader: 'varying float vA, vX; uniform vec3 uFlash; void main(){ gl_FragColor = vec4( vec3( .5, .55, .6 ) + uFlash, vA * ( 1. - vX * vX ) ); }',
    }));
    const mesh = new Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 8; return mesh;
  }
  private makeSpray(n: number): Points<BufferGeometry, ShaderMaterial> {
    const g = new BufferGeometry(); g.setAttribute('position', new BufferAttribute(this.mist.p, 3)); g.setAttribute('aA', new BufferAttribute(this.mist.a, 2)); g.setDrawRange(0, n);
    const m = this.keep(new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uPx: { value: 700 }, tP: { value: this.mats.decals.puff } }, vertexShader: 'attribute vec2 aA; varying float vA; varying float vR; uniform float uPx; void main(){ vec4 p = modelViewMatrix * vec4( position, 1. ); vA = aA.x * smoothstep( .5, 1.7, - p.z ); vR = fract( position.x * 7. ); gl_PointSize = min( aA.y * uPx / max( - p.z, .3 ), 240. ); gl_Position = projectionMatrix * p; }', fragmentShader: 'varying float vA, vR; uniform sampler2D tP; void main(){ float a = vR * 6.283, c = cos( a ), n = sin( a ); vec2 q = mat2( c, n, - n, c ) * ( gl_PointCoord - .5 ); vec4 t = texture2D( tP, q * .96 + .5 ); gl_FragColor = vec4( vec3( .46, .5, .54 ), vA * t.a * smoothstep( .5, .36, length( q ) ) ); }' }));
    const p = new Points(g, m); p.frustumCulled = false; p.renderOrder = 6; return p;
  }
  private throwSpray(p: Vector3, back: Vector3, v: number, amount: number): void {
    const k = this.mist, i = k.next; k.next = (k.next + 1) % (k.a.length / 2);
    k.p.set([p.x + (Math.random() - 0.5) * 0.24, p.y + 0.05, p.z + (Math.random() - 0.5) * 0.24], i * 3); k.a.set([amount, 0.1 + Math.random() * 0.22], i * 2);
    k.v.set([back.x * v * 0.55 + (Math.random() - 0.5) * 1.3, 0.7 + Math.random() * 1.6 + back.y * v * 0.55, back.z * v * 0.55 + (Math.random() - 0.5) * 1.3, 1.6 + Math.random()], i * 4);
  }
  private updateSpray(dt: number): void {
    const { p, a, v } = this.mist;
    for (let i = 0; i < a.length / 2; i++) { if (a[i * 2] <= 0.002) continue; v[i * 4 + 1] -= 3.2 * dt; for (let k = 0; k < 3; k++) p[i * 3 + k] += v[i * 4 + k] * dt; a[i * 2] *= Math.exp(-dt * v[i * 4 + 3] * 1.5); a[i * 2 + 1] += dt * 0.9; if (a[i * 2] < 0.01) a[i * 2] = 0; }
    const g = this.spray.geometry; g.attributes.position.needsUpdate = true; g.attributes.aA.needsUpdate = true;
  }
  private placeBarriers(): void {
    this.race.barriers.forEach((b, i) => {
      const o = this.world.barriers[i], k = b.t; frameAt(this.race.track, b.s + (b.down ? Math.min(k, 1.6) * b.kick * 0.55 : 0), b.u + (b.down ? Math.min(k, 1.6) * (i % 2 ? 1.6 : -1.6) : 0), b.down ? Math.max(0.05, 2.6 * k - 4.9 * k * k) : 0, this.F);
      o.quaternion.setFromRotationMatrix(this.m.makeBasis(this.F.right, this.F.up, this.v.copy(this.F.fwd).negate())); if (b.down) o.quaternion.multiply(this.q.setFromAxisAngle(this.v.set(1, 0.4, 0.2).normalize(), -Math.min(k * 7, 7.4 + (i % 3)))); o.position.copy(this.F.pos);
    });
  }

  /* ------------------------------- loop ------------------------------- */
  again(): void {
    this.race = new StormRace(this.race.track, this.tune, 1 + Math.floor(Math.random() * 9999)); this.riders.forEach((k, i) => { k.r = this.race.racers[i]; });
    this.result = null; this.count = 3; this.goAt = -1; this.first = true; this.hit = this.shake = this.glow = 0; this.acc = 0; this.mist.a.fill(0); this.placeBarriers(); this.onChange();
  }
  frame(dt: number, input: RaceInput, running: boolean): void {
    if (running) {
      this.t += dt; this.acc = Math.min(0.1, this.acc + dt);
      while (this.acc >= 1 / 120) { this.acc -= 1 / 120; this.race.step(1 / 120, input); this.hear(); }
      storm.time.value += dt;
      this.lightning(dt); this.updateSpray(dt); this.world.update();
      if (this.race.barriers.some((b) => b.down && b.t < 1.8) || this.first) this.placeBarriers();
      this.strikes.place(this.race.track, this.race.strikes, this.race.me.s);
      for (const k of this.riders) this.pose(k, dt);
      this.shoot(dt);
    }
    const me = this.race.me; let near = 0; for (const o of this.race.racers) if (o !== me) near = Math.max(near, 1 - Math.hypot(o.s - me.s, (o.u - me.u) * 1.5) / 9);
    this.audio.race(me.v, Math.max(0, near), me.h === 0, !running);
  }
  private hear(): void {
    const { events, me } = this.race;
    for (const e of events) switch (e.type) {
      case 'count': this.count = e.n; this.audio.beep(false); this.onChange(); break;
      case 'go': this.count = 0; this.goAt = this.t; this.audio.beep(true); this.onChange(); break;
      case 'bump': this.shake = Math.max(this.shake, 0.35 * e.hard); this.hit = Math.max(this.hit, 0.35); this.audio.bump(3 + e.hard * 3); break;
      case 'scrape': this.shake = Math.max(this.shake, Math.min(1, e.hard * 0.13)); this.hit = Math.max(this.hit, Math.min(0.9, e.hard * 0.12)); this.audio.scrape(e.hard); for (let i = 0; i < 10; i++) { frameAt(this.race.track, me.s + 0.8, me.u + Math.sign(me.u) * 0.5, 0.2, this.F); this.throwSpray(this.F.pos, this.F.fwd, me.v * 0.8, 0.4); } break;
      case 'barrier': this.shake = 1; this.hit = 1; this.audio.clatter(); break;
      case 'meteor': this.audio.meteor(FALL); break;
      case 'impact': this.glow = Math.max(this.glow, 0.35 + e.near); this.shake = Math.max(this.shake, e.near * 0.7); this.audio.impact(e.near); this.erupt(); break;
      case 'rock': this.shake = 1; this.hit = 1; this.audio.clatter(); this.audio.impact(0.5); break;
      case 'hop': this.audio.pop(0.8); break;
      case 'land': this.dipV -= e.v * 0.22; this.audio.land(e.v); break;
      case 'pass': this.audio.ui('move'); this.onChange(); break;
      case 'finish': this.result = { place: e.place, time: e.time, best: this.onFinish(e.place, e.time) }; this.audio.ui('done'); this.onChange(); break;
      default: break;
    }
    events.length = 0;
  }
  /** Water and grit thrown up where the last meteor came down. */
  private erupt(): void {
    let m = null; for (const x of this.race.strikes) if (x.landed && (!m || x.t < m.t)) m = x;
    if (!m) return;
    for (let i = 0; i < 46; i++) { const a = Math.random() * 6.283; frameAt(this.race.track, m.s + Math.cos(a) * 0.8, m.u + Math.sin(a) * 0.8, 0.2, this.F); this.v2.copy(this.F.fwd).multiplyScalar(Math.cos(a)).addScaledVector(this.F.right, Math.sin(a)).addScaledVector(this.F.up, 0.5 + Math.random()); this.throwSpray(this.F.pos, this.v2, 7 + Math.random() * 9, 0.55); }
  }
  private lightning(dt: number): void {
    this.nextBolt -= dt;
    if (this.nextBolt < 0) { this.nextBolt = 6 + Math.random() * 13; this.bolt = 1; const a = Math.random() * 6.28; storm.boltAt.value.set(Math.cos(a), 0.45, Math.sin(a)); this.audio.thunder(0.5 + Math.random() * 1.6); }
    this.bolt *= Math.exp(-dt * 4.2); const f = this.bolt * (this.motion ? 0.55 + 0.45 * Math.sin(this.t * 71) : 0.4); storm.bolt.value = f; this.glow *= Math.exp(-dt * 5); const g = this.glow * (this.motion ? 0.5 : 0.15); flash.value.set(0.32, 0.38, 0.5).multiplyScalar(f * 0.7); flash.value.x += g; flash.value.y += g * 0.42; flash.value.z += g * 0.14;
  }
  private pose(k: Rider, dt: number): void {
    const { r, state: s, sk } = k, F = frameAt(this.race.track, r.s, r.u, r.h, this.F), me = this.race.me, gap = r.s - me.s;
    s.pos.copy(F.pos); s.up.copy(F.up); s.fwd.copy(F.fwd).addScaledVector(F.right, Math.max(-0.35, Math.min(0.35, r.w / Math.max(6, r.v)))).normalize(); s.vel.copy(s.fwd).multiplyScalar(r.v);
    s.speed = r.v; s.steer = -r.steer * 1.25; sk.tuck = r.tuck * Math.min(1, Math.max(0, (r.v - 9) / 6));
    // Off the line: hard pushes until the hill takes over.
    const push = this.race.clock > 0 && r.v > 0.2 && r.v < 11 && !r.finish; s.pushPhase = push ? ((this.race.clock * 1.35 + r.phase) % 1.25) : -1; if ((s.pushPhase as number) > 1) s.pushPhase = -1;
    s.landImpact = r.hurt * 7; s.landAge = r.hurt > 0 ? (1 - r.hurt) * 0.3 : 9;
    sk.root.visible = k.shade.visible = gap > -6 && gap < 190;
    if (!sk.root.visible) return;
    sk.update(dt, s as unknown as SkatePhysics);
    k.light.uLampHere.value = 0.12 + 0.3 * (Math.abs(r.u) / HALF) * (0.6 + 0.4 * Math.cos(((r.s - 4) / 9) * 6.283)) + (r.s > 2080 ? 0.14 : 0);
    k.shade.position.copy(F.pos).addScaledVector(F.up, 0.012 - r.h); k.shade.quaternion.copy(sk.root.quaternion);
    if (r.v > 6 && r.h === 0 && gap < 75 && Math.random() < dt * (gap < 28 ? 90 : 26)) this.throwSpray(this.v.copy(F.pos).addScaledVector(F.fwd, -0.25), F.fwd, r.v, 0.06 + r.v * 0.0055 + Math.abs(r.steer) * 0.1);
  }
  /** The helmet: low when tucked, leaning with the turn, never quite still. */
  private shoot(dt: number): void {
    const me = this.race.me, t = this.race.track, cam = this.camera, calm = this.motion ? 1 : 0.15, ease = this.first ? 1 : 1 - Math.exp(-dt * 7);
    this.hit *= Math.exp(-dt * 3.2); this.shake *= Math.exp(-dt * 4.5);
    this.dipV += (-120 * this.dip - 13 * this.dipV) * dt; this.dip += this.dipV * dt;
    const rough = calm * Math.min(1, me.v / 26), a = this.t;
    const bob = (Math.sin(a * 43) * 0.0032 + Math.sin(a * 27.3) * 0.004 + Math.sin(a * 7.1) * 0.011) * rough + (Math.random() - 0.5) * this.shake * 0.12 * calm, sway = (Math.sin(a * 5.3) * 0.02 + Math.sin(a * 31) * 0.003) * rough;
    const F = frameAt(t, me.s, me.u + sway, 1.42 - me.tuck * 0.34 + me.h * 0.9 + this.dip * calm + bob, this.F), H = frameAt(t, me.s + 9 + me.v * 0.42, me.u * 0.75 + me.w * 0.4, 0.9, this.G);
    const aim = this.v2.subVectors(H.pos, F.pos).normalize(); aim.y -= 0.045 - me.tuck * 0.02;
    this.roll += ((me.steer * 0.2 + at(t.bend, me.s) * -4.5) * calm - this.roll) * ease * 0.8; this.yaw += (me.steer * 0.09 * calm - this.yaw) * ease;
    // Half road, half horizon: the head stays more level than the board.
    const up = this.v.copy(F.up).lerp(UP, 0.35).normalize(); this.m.lookAt(new Vector3(), aim, up); this.look.setFromRotationMatrix(this.m); this.look.multiply(this.q.setFromAxisAngle(this.v.set(0, 1, 0), -this.yaw)).multiply(this.q.setFromAxisAngle(this.v.set(0, 0, 1), -this.roll + Math.sin(a * 3.7) * 0.007 * rough + (Math.random() - 0.5) * this.shake * 0.09 * calm)).multiply(this.q.setFromAxisAngle(this.v.set(1, 0, 0), Math.sin(a * 37) * 0.0022 * rough + this.dip * 0.3 * calm));
    if (this.first) cam.quaternion.copy(this.look); else cam.quaternion.slerp(this.look, 1 - Math.exp(-dt * 13));
    cam.position.copy(F.pos); this.sky.position.copy(F.pos);
    const fov = 68 + calm * (Math.min(1, me.v / 34) * 15 + me.tuck * 2); this.fov += (fov - this.fov) * ease * 0.5; cam.fov = tallFov(this.fov, cam.aspect, 0.35); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    (this.rain.material.uniforms.uEye.value as Vector3).copy(cam.position); (this.rain.material.uniforms.uGo.value as Vector3).copy(F.fwd).multiplyScalar(me.v);
    this.first = false;
  }
  resize(aspect: number, height: number): void { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); this.spray.material.uniforms.uPx.value = height * 0.75; }
  get rush(): number { return Math.min(1, this.race.me.v / 36); }

  hud(name: string, best: number): RaceHud { return { name, place: this.race.place, of: 10, count: this.race.clock < 0 ? this.count : this.t - this.goAt < 1.1 ? 0 : -1, best, result: this.result }; }
  fast(): NonNullable<FastHud['race']> { const r = this.race, m = r.me; return { speed: m.v * 3.6, time: Math.max(0, m.finish || r.clock), along: m.s / r.track.finish, draft: r.draft, threat: r.threat, fov: Math.round((2 * Math.atan(Math.tan((this.camera.fov * Math.PI) / 360) * this.camera.aspect) * 180) / Math.PI), pack: r.racers.map((o) => Math.min(1, o.s / r.track.finish)) }; }

  dispose(): void {
    flash.value.set(0, 0, 0); storm.bolt.value = 0;
    for (const k of this.riders) for (const m of k.body.materials) m.dispose();
    this.world.dispose(); this.env.dispose(); (this.sky.material as ShaderMaterial).dispose(); this.sky.geometry.dispose(); this.rain.geometry.dispose(); this.spray.geometry.dispose(); for (const o of this.own) o.dispose();
  }
}
