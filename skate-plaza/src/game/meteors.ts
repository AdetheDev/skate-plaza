import { AdditiveBlending, BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Mesh, ShaderMaterial, Vector3 } from 'three';
import { flash } from './materials';

interface Streak { from: Vector3; way: Vector3; age: number; life: number; speed: number; tail: number; bright: number; warm: number; fireball: boolean }
const MAX = 40, R = 300;

/**
 * A live meteor shower. Every streak is simulated: they all leave one radiant
 * point, fade in, burn and fade out, and never repeat. Now and then a fireball
 * crosses, lights the streets for a moment and leaves a glowing train.
 */
export class Meteors {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly live: Streak[] = [];
  private next = 0.4; private nextFire = 5; private burst = 0; private glow = 0;
  private readonly head: BufferAttribute; private readonly tail: BufferAttribute; private readonly info: BufferAttribute;
  private readonly radiant = new Vector3(-0.25, 0.94, 0.2).normalize(); private readonly a = new Vector3(); private readonly b = new Vector3();
  /** Called when a fireball passes, for sound and story beats. */
  onFireball: (() => void) | null = null;
  seen = 0;

  constructor() {
    const g = new BufferGeometry(), side = new Float32Array(MAX * 4 * 2), idx: number[] = [], dyn = (n: number) => { const a = new BufferAttribute(new Float32Array(MAX * 4 * n), n); a.setUsage(DynamicDrawUsage); return a; };
    for (let i = 0; i < MAX; i++) { side.set([0, -1, 0, 1, 1, -1, 1, 1], i * 8); const k = i * 4; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    this.head = dyn(3); this.tail = dyn(3); this.info = dyn(4);
    g.setAttribute('position', this.head); g.setAttribute('tail', this.tail); g.setAttribute('info', this.info); g.setAttribute('side', new BufferAttribute(side, 2)); g.setIndex(idx);
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, side: DoubleSide, depthWrite: false, blending: AdditiveBlending, fog: false,
      vertexShader: `attribute vec3 tail; attribute vec4 info; attribute vec2 side; varying vec2 vS; varying vec4 vI;
        void main(){ vS = side; vI = info; vec4 h = projectionMatrix * modelViewMatrix * vec4( position, 1. ), t = projectionMatrix * modelViewMatrix * vec4( tail, 1. );
          vec4 p = mix( h, t, side.x ); vec2 d = h.xy / max( h.w, .01 ) - t.xy / max( t.w, .01 ); d.x *= projectionMatrix[ 1 ][ 1 ] / projectionMatrix[ 0 ][ 0 ]; d = length( d ) > 1e-6 ? normalize( d ) : vec2( 1., 0. );
          vec2 n = vec2( - d.y, d.x ); n.x *= projectionMatrix[ 0 ][ 0 ] / projectionMatrix[ 1 ][ 1 ]; p.xy += n * side.y * info.y * p.w; p.xy += d * vec2( projectionMatrix[ 0 ][ 0 ] / projectionMatrix[ 1 ][ 1 ], 1. ) * ( side.x < .5 ? info.y : 0. ) * p.w;
          gl_Position = ( h.w < .1 || t.w < .1 || info.x <= 0. ) ? vec4( 0., 0., 2., 1. ) : p; }`,
      fragmentShader: `varying vec2 vS; varying vec4 vI;
        void main(){ float t = vS.x, y = vS.y; float w = mix( 1., .16, pow( t, .6 ) ); float core = exp( - y * y / ( w * w * .035 ) ), halo = exp( - y * y / ( w * w * .3 ) ) * .16; float along = pow( 1. - t, 1.7 ) * smoothstep( 0., .02, t + .012 );
          vec3 hot = mix( vec3( .82, .95, 1. ), vec3( .62, 1., .8 ), vI.z * .5 ), ember = mix( vec3( .55, .62, 1. ), vec3( 1., .5, .2 ), vI.z ); vec3 c = mix( hot, ember, smoothstep( .02, .5, t ) );
          float nose = exp( - t * t * 2200. - y * y * 7. ) * vI.w; gl_FragColor = vec4( ( c * ( core + halo ) * along + hot * nose ) * vI.x, 1. ); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 11;
  }

  private spawn(fireball: boolean): void {
    if (this.live.length >= MAX) return;
    const from = new Vector3(), way = new Vector3();
    // Pick a visible patch of sky, then fly away from the radiant through it.
    for (let i = 0; i < 12; i++) { const near = Math.random() < 0.62, az = near ? this.facing + (Math.random() - 0.5) * 1.7 : Math.random() * Math.PI * 2, el = near ? 0.16 + Math.random() * 0.62 : 0.22 + Math.random() * 0.95; from.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)); way.copy(from).sub(this.radiant); if (way.length() > 0.25) break; }
    way.addScaledVector(from, -way.dot(from)).normalize();
    const u = Math.random(), bright = fireball ? 7 : 0.9 + Math.pow(u, 3) * 4.4;
    this.live.push({ from, way, age: 0, life: fireball ? 1.9 : 0.35 + Math.random() * 0.75, speed: fireball ? 0.42 : 0.45 + Math.random() * 0.6, tail: fireball ? 0.46 : 0.15 + Math.random() * 0.26, bright, warm: Math.random() < 0.45 ? 0.75 + Math.random() * 0.25 : Math.random() * 0.35, fireball });
    this.seen++;
    if (fireball) this.onFireball?.();
  }
  /** Ask for a fireball now. */
  fire(): void { this.spawn(true); this.nextFire = 9 + Math.random() * 10; }

  /** Azimuth the viewer faces, so most of the show happens where they're looking. */
  private facing = 0;
  update(dt: number, centre: Vector3, facing = this.facing): void {
    this.facing = facing;
    this.mesh.position.copy(centre);
    this.next -= dt; this.nextFire -= dt; this.burst -= dt;
    if (this.next < 0) { this.spawn(false); if (Math.random() < 0.07) this.burst = 1.6; this.next = (this.burst > 0 ? 0.04 : 0.11) * (0.3 - Math.log(1 - Math.random() * 0.98)); }
    if (this.nextFire < 0) this.fire();
    let light = 0;
    for (let i = this.live.length - 1; i >= 0; i--) { const s = this.live[i]; s.age += dt; if (s.age > s.life * (s.fireball ? 1.6 : 1.25)) this.live.splice(i, 1); }
    for (let i = 0; i < MAX; i++) {
      const s = this.live[i]; let k = 0;
      if (s) {
        const f = s.age / s.life, d = s.speed * Math.min(s.age, s.life), back = Math.max(0, d - s.tail * Math.min(1, f * 3) - Math.max(0, s.age - s.life) * s.speed * 0.5);
        this.a.copy(s.from).addScaledVector(s.way, d).normalize().multiplyScalar(R); this.b.copy(s.from).addScaledVector(s.way, Math.min(d - 0.002, back)).normalize().multiplyScalar(R);
        k = Math.min(1, f * 7) * (f < 1 ? 0.55 + 0.45 * Math.sin(Math.min(1, f) * Math.PI) + (s.fireball ? 0.5 * Math.exp(-Math.pow((f - 0.78) * 9, 2)) : 0) : Math.max(0, 1 - (f - 1) / (s.fireball ? 0.6 : 0.25))) * s.bright;
        if (s.fireball && f < 1.1) light = Math.max(light, k / 7);
      }
      for (let v = 0; v < 4; v++) { const j = i * 4 + v; if (s) { this.head.setXYZ(j, this.a.x, this.a.y, this.a.z); this.tail.setXYZ(j, this.b.x, this.b.y, this.b.z); this.info.setXYZW(j, k, s.fireball ? 0.013 : 0.0046 + s.bright * 0.0013, s.warm, s.fireball ? 1.6 : 0.4); } else this.info.setXYZW(j, 0, 0, 0, 0); }
    }
    this.head.needsUpdate = this.tail.needsUpdate = this.info.needsUpdate = true;
    this.glow += (light - this.glow) * Math.min(1, dt * (light > this.glow ? 18 : 5));
    flash.value.set(0.10, 0.17, 0.2).multiplyScalar(this.glow);
  }
  dispose(): void { flash.value.set(0, 0, 0); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
