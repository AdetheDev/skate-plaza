import { Matrix4, ShaderMaterial, Vector2, Vector4, WebGLRenderTarget, type PerspectiveCamera, type Texture, type WebGLRenderer } from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { NOISE } from './materials';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }';

/** Smears each pixel along the path it took since the last exposure. Riders travelling with us stay sharp. */
export class SmearPass extends Pass {
  private readonly quad: FullScreenQuad; private readonly mat: ShaderMaterial; private readonly before = new Matrix4(); private readonly now = new Matrix4(); private fresh = true;
  readonly riders = Array.from({ length: 9 }, () => new Vector4(0, -999, 0, 0));
  strength = 1;
  constructor(private readonly view: () => PerspectiveCamera, depth: Texture) {
    super(); this.enabled = false;
    this.mat = new ShaderMaterial({
      depthTest: false, depthWrite: false, vertexShader: VERT,
      uniforms: { tDiffuse: { value: null }, tDepth: { value: depth }, uInv: { value: new Matrix4() }, uBefore: { value: this.before }, uRiders: { value: this.riders }, uK: { value: 1 } },
      fragmentShader: `varying vec2 vUv; uniform sampler2D tDiffuse, tDepth; uniform mat4 uInv, uBefore; uniform vec4 uRiders[ 9 ]; uniform float uK;
        void main(){
          float d = texture2D( tDepth, vUv ).r; vec4 w = uInv * vec4( vec3( vUv, d ) * 2. - 1., 1. ); w /= w.w; vec4 p = uBefore * w; vec2 v = ( vUv - ( p.xy / p.w * .5 + .5 ) ) * uK;
          float ride = 0.; for ( int i = 0; i < 9; i++ ) { vec3 q = w.xyz - uRiders[ i ].xyz; ride = max( ride, smoothstep( 1.25, .8, length( q.xz ) ) * smoothstep( .03, .09, q.y ) * step( q.y, 2.2 ) ); }
          v *= 1. - ride * .9; float l = length( v ); if ( l > .11 ) v *= .11 / l;
          float j = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) - .5; vec3 s = vec3( 0. );
          for ( int i = 0; i < 12; i++ ) s += min( texture2D( tDiffuse, vUv - v * ( ( float( i ) + .5 + j ) / 12. - .5 ) ).rgb, vec3( 14. ) );
          gl_FragColor = vec4( s / 12., 1. );
        }`,
    });
    this.quad = new FullScreenQuad(this.mat);
  }
  /** Forget the last frame, after a cut. */
  cut(): void { this.fresh = true; }
  /** `dt` is how long the last frame took: the shutter stays open for about 1/55 s whatever the frame rate. */
  update(dt: number): void { this.mat.uniforms.uK.value = dt > 0.002 ? this.strength * Math.min(1.3, 0.018 / dt) : 0; }
  override render(r: WebGLRenderer, write: WebGLRenderTarget, read: WebGLRenderTarget): void {
    const c = this.view(); this.now.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse);
    if (this.fresh) { this.before.copy(this.now); this.fresh = false; }
    (this.mat.uniforms.uInv.value as Matrix4).copy(this.now).invert(); this.mat.uniforms.tDiffuse.value = read.texture;
    r.setRenderTarget(this.renderToScreen ? null : write); this.quad.render(r);
    this.before.copy(this.now);
  }
  override dispose(): void { this.mat.dispose(); this.quad.dispose(); }
}

/** The helmet camera: a wide cheap lens in the rain, and a recorder that struggles with fast movement. */
export const HELMET = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uSize: { value: new Vector2(1, 1) }, uRush: { value: 0 }, uHit: { value: 0 }, uWet: { value: 1 }, uRoll: { value: 0 } },
  vertexShader: VERT,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uRush, uHit, uWet, uRoll; uniform vec2 uSize; varying vec2 vUv; ${NOISE}
    vec2 bend( vec2 q, float k ){ float r2 = dot( q, q ), c = .25 + .25 * min( 1., uSize.y * uSize.y / ( uSize.x * uSize.x ) ); return q * ( 1. + k * r2 ) / ( 1. + k * c ); }
    // Beads that sit on the glass, and a few that the wind drags outwards.
    vec3 beads( vec2 p, float size, float t ){ vec2 g = p * size, i = floor( g ); vec3 o = vec3( 0. );
      float r = h21( i ), life = fract( t * ( .07 + r * .09 ) + r * 9. ); vec2 c = vec2( h2( i + 4. ), h21( i + 8. ) ) * .6 + .2; vec2 d = fract( g ) - c; float rad = ( .07 + .19 * r * r ) * smoothstep( 0., .06, life ) * smoothstep( 1., .55, life );
      float a = smoothstep( rad, rad * .72, length( d * vec2( 1., 1. - .18 * r ) ) ) * step( .52, h2( i + 1.3 ) ); o.xy = d / max( rad, .01 ) * a; o.z = a; return o; }
    vec3 trails( vec2 q, float t ){ float a = atan( q.y, q.x ), r = length( q ); vec2 g = vec2( a * 11., 0. ); float i = floor( g.x ), h = h21( vec2( i, 3. ) ), k = fract( t * ( .22 + h * .3 ) + h * 5. ), at = .14 + k * .6; float d = r - at, w = ( fract( g.x ) - .5 - ( h - .5 ) * .4 ) * r;
      float head = smoothstep( .012, .006, length( vec2( w * .55, d ) ) ), tail = smoothstep( .005, .001, abs( w ) * .55 ) * smoothstep( -.11, 0., d ) * step( d, 0. ) * .5, on = step( .45, h2( vec2( i, 7. ) ) ); return vec3( normalize( q + 1e-4 ) * ( head * 1.2 ) + vec2( w, 0. ) * tail * 30., head + tail ) * on; }
    vec3 look( vec2 uv ){ return texture2D( tDiffuse, clamp( uv, .001, .999 ) ).rgb; }
    void main(){
      vec2 asp = vec2( uSize.x / uSize.y, 1. ), q = vUv - .5; float t = uTime;
      vec3 b = beads( q * asp + vec2( 0., t * .004 ), 5.5, t ) + beads( q * asp + 3.7, 12., t * 1.3 ) * .8 + trails( q * asp, t ) * ( .3 + uRush ); b *= uWet;
      vec2 e = bend( q, .62 ), uv = e + .5 - b.xy / asp * .035;
      float r2 = dot( q * asp, q * asp ); vec2 px = 1. / uSize;
      // The recorder keeps up badly: blocks of 8 pixels hold old, coarse detail when a lot changes at once.
      vec2 bk = 10. * max( 1., floor( uSize.y / 720. + .5 ) ) * px, id = floor( uv / bk ); float tick = floor( t * 14. ), busy = clamp( uRush * .55 * smoothstep( .02, .4, r2 ) + uHit * .9, 0., 1. ), hold = step( 1. - busy * .4, h21( id + tick * 3.1 ) ) * ( 1. - b.z );
      vec2 cuv = ( id + .5 ) * bk; vec3 coarse = ( look( cuv + bk * .24 ) + look( cuv - bk * .24 ) + look( cuv + bk * vec2( .24, -.24 ) ) + look( cuv + bk * vec2( -.24, .24 ) ) ) * .25;
      vec2 f = e * ( .0022 + r2 * .0042 + uHit * .01 ); vec3 c = vec3( look( uv - f ).r, look( uv ).g, look( uv + f ).b );
      vec3 n = ( look( uv + vec2( px.x, 0. ) ) + look( uv - vec2( px.x, 0. ) ) + look( uv + vec2( 0., px.y ) ) + look( uv - vec2( 0., px.y ) ) ) * .25; c += clamp( c - n, -.09, .09 ) * .7;
      c = mix( c, mix( c, coarse, .72 ), hold ); vec3 chroma = coarse - dot( coarse, vec3( .299, .587, .114 ) ); float y = dot( c, vec3( .299, .587, .114 ) ); c = mix( c, vec3( y ) + chroma, .5 * busy );
      // Beads catch the light from above.
      c += b.z * ( .5 - b.y ) * .035;
      float l = dot( c, vec3( .2126, .7152, .0722 ) ); c = mix( vec3( l ), c, .74 ); c = mix( c, c * c * ( 3. - 2. * c ), .55 ); c *= mix( vec3( .86, .98, 1.08 ), vec3( 1.02, 1., .97 ), smoothstep( .05, .7, l ) ); c = c * .97 + vec3( .008, .012, .016 );
      vec2 m = abs( q ) * 2.; float barrel = length( vec2( m.x * .93, m.y * .8 ) ); c *= 1. - .5 * smoothstep( .45, 1.12, barrel ); c *= smoothstep( 1.225, 1.06, barrel );
      c += ( h21( floor( gl_FragCoord.xy / 1.5 ) + fract( t ) * 311. ) - .5 ) * .055 * ( 1. - l * .5 ); c *= 1. - .018 * step( .5, fract( gl_FragCoord.y / 3. ) );
      gl_FragColor = vec4( c, 1. );
    }`,
};
