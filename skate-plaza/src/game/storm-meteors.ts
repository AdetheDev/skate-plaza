import { AdditiveBlending, Color, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, Quaternion, ShaderMaterial, Vector3 } from 'three';
import { NOISE } from './materials';
import { FALL, type Strike } from './storm-race';
import { frameAt, newFrame, type Track } from './storm-track';

/** How far away a meteor starts, in metres, and how long its tail is. */
const HIGH = 120, TAIL = 26;

interface Look { root: Group; rock: Mesh; tail: Mesh<CylinderGeometry, ShaderMaterial>; ring: Mesh<PlaneGeometry, ShaderMaterial>; way: Vector3 }

/** Draws the race's meteors: a ring on the road where one will land, the fall, then a hot rock to go round. */
export class StrikeField {
  readonly root = new Group();
  private readonly looks: Look[];
  private readonly F = newFrame(); private readonly m = new Matrix4(); private readonly q = new Quaternion(); private readonly v = new Vector3(); private readonly axis = new Vector3(0.7, 0.5, 0.3).normalize();
  private readonly shared: { dispose(): void }[];

  constructor(count: number) {
    const lump = new IcosahedronGeometry(0.78, 3), p = lump.attributes.position;
    for (let i = 0; i < p.count; i++) {
      this.v.fromBufferAttribute(p, i);
      const { x, y, z } = this.v; this.v.multiplyScalar(1 + 0.13 * Math.sin(x * 5.1 + y * 3.3) + 0.09 * Math.sin(z * 7.7 - y * 4.1) + 0.05 * Math.sin(x * 13 + z * 11));
      p.setXYZ(i, this.v.x, this.v.y * 0.86, this.v.z);
    }
    lump.computeVertexNormals();
    const stone = new MeshStandardMaterial({ color: 0x15110f, roughness: 0.85 });
    stone.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHot = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vHot; ${NOISE}`)
        .replace('#include <emissivemap_fragment>', 'float crack = 1. - smoothstep( .0, .13, abs( vn( vHot.xy * 4.2 + vHot.z * 3. ) - .5 ) ); totalEmissiveRadiance += vec3( 1., .3, .06 ) * ( .25 + crack * 5. );');
    };
    // The cone's tip is the far end of the tail. uv.y runs 0 at the rock to 1 at the tip.
    const cone = new CylinderGeometry(0.06, 1.05, TAIL, 14, 1, true).translate(0, TAIL / 2, 0), disc = new PlaneGeometry(7, 7).rotateX(-Math.PI / 2);
    this.shared = [lump, stone, cone, disc];
    this.looks = Array.from({ length: count }, (_, i) => {
      const root = new Group(), rock = new Mesh(lump, stone);
      const tail = new Mesh(cone, new ShaderMaterial({
        transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending,
        vertexShader: 'varying vec2 q; varying float f; void main(){ q = uv; vec4 p = modelViewMatrix * vec4( position, 1. ); f = abs( dot( normalize( normalMatrix * normal ), normalize( p.xyz ) ) ); gl_Position = projectionMatrix * p; }',
        fragmentShader: 'varying vec2 q; varying float f; void main(){ float k = pow( 1. - q.y, 2.2 ) * ( .25 + f ); gl_FragColor = vec4( mix( vec3( 1., .28, .06 ), vec3( 1., .82, .5 ), pow( 1. - q.y, 5. ) ) * k * 3.4, 1. ); }',
      }));
      const ring = new Mesh(disc, new ShaderMaterial({
        transparent: true, depthWrite: false, blending: AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, uniforms: { uFall: { value: 0 }, uAge: { value: -1 }, uTint: { value: new Color(1, 0.36, 0.08) } },
        vertexShader: 'varying vec2 q; void main(){ q = ( uv - .5 ) * 7.; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
        // Falling: a fixed ring, and one that closes on it as the time runs out. Landed: a shock ring, then embers.
        fragmentShader: `varying vec2 q; uniform float uFall, uAge; uniform vec3 uTint; float band( float r, float at, float w ){ return smoothstep( w, 0., abs( r - at ) ); }
          void main(){ float r = length( q ), a; if ( uAge < 0. ) a = ( band( r, 1.25, .13 ) * 1.6 + band( r, mix( 3.3, 1.25, uFall ), .1 ) + smoothstep( 1.25, 0., r ) * .35 * uFall ) * smoothstep( 0., .12, uFall ) * ( .75 + .25 * sin( uFall * 44. ) );
            else a = band( r, 1. + uAge * 7., .5 ) * max( 0., 1. - uAge * 2.4 ) * 3. + smoothstep( 2.1, .5, r ) * ( .28 + 2. * exp( - uAge * 5. ) );
            gl_FragColor = vec4( uTint * a, 1. ); }`,
      }));
      tail.frustumCulled = false; tail.renderOrder = 7; ring.renderOrder = 3;
      root.add(rock, tail, ring); root.visible = false; this.root.add(root);
      // Each comes in from ahead, high up, and a little to one side.
      return { root, rock, tail, ring, way: new Vector3((i % 2 ? 1 : -1) * (0.2 + (i % 3) * 0.12), 0.8, 0.5).normalize() };
    });
  }

  /** `eye` is how far along the road the viewer is. */
  place(track: Track, strikes: readonly Strike[], eye: number): void {
    strikes.forEach((s, i) => {
      const k = this.looks[i]; k.root.visible = s.t >= 0 && s.s > eye - 8;
      if (!k.root.visible) return;
      const F = frameAt(track, s.s, s.u, 0, this.F), fall = Math.min(1, s.t / FALL), high = (1 - fall) * HIGH;
      k.root.position.copy(F.pos); k.root.quaternion.setFromRotationMatrix(this.m.makeBasis(F.right, F.up, this.v.copy(F.fwd).negate()));
      // Ahead is -Z here, so a meteor that starts further on comes from -Z.
      this.v.set(k.way.x, k.way.y, -k.way.z);
      k.rock.position.copy(this.v).multiplyScalar(high); k.rock.position.y += 0.34; k.rock.rotation.set(s.t * 5 * (1 - fall) + i, i * 2, 0);
      k.tail.visible = fall < 1;
      if (k.tail.visible) { k.tail.position.copy(k.rock.position); k.tail.quaternion.setFromUnitVectors(this.axis.set(0, 1, 0), this.v); }
      if (s.hit) { const h = Math.min(s.since, 1.6); k.rock.position.set((i % 2 ? 2.4 : -2.4) * h, Math.max(0.3, 0.4 + 3.2 * h - 4.9 * h * h), -h * s.kick * 0.5); k.rock.rotation.x = -h * 9; }
      k.ring.position.y = 0.03; k.ring.material.uniforms.uFall.value = fall; k.ring.material.uniforms.uAge.value = s.landed ? s.t - FALL : -1;
    });
  }

  dispose(): void { for (const s of this.shared) s.dispose(); for (const k of this.looks) { k.tail.material.dispose(); k.ring.material.dispose(); } }
}
