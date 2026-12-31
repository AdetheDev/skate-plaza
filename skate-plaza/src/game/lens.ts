import { DepthTexture, FloatType, HalfFloatType, LinearFilter, Matrix4, NearestFilter, RedFormat, RGBAFormat, ShaderMaterial, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget, type PerspectiveCamera, type Scene, type WebGLRenderer } from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }';
const DEPTH = `uniform sampler2D tDepth; uniform mat4 uInv; uniform float uNear, uFar;
  float linZ( float d ){ return uNear * uFar / ( uFar - d * ( uFar - uNear ) ); }
  vec3 viewPos( vec2 uv, float d ){ float z = linZ( d ); return vec3( ( uv * 2. - 1. ) * vec2( uInv[ 0 ][ 0 ], uInv[ 1 ][ 1 ] ) * z, - z ); }`;

/**
 * Renders the scene, then does what a lens and close contact do:
 * short-range ambient occlusion (the bake covers the static world, this covers
 * the skater against it and himself) and a slight loss of focus with distance.
 */
export class LensPass extends Pass {
  private readonly shot = new WebGLRenderTarget(4, 4, { type: HalfFloatType, format: RGBAFormat, samples: 4 });
  private readonly aoRT = new WebGLRenderTarget(4, 4, { type: UnsignedByteType, format: RedFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter });
  private readonly inv = new Matrix4();
  private readonly ao: ShaderMaterial;
  private readonly mix: ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  /** Distance where focus starts to go, distance where it is gone, and blur in pixels. */
  readonly focus = new Vector3(9, 46, 2.5);
  occlusion = true;
  focusBlur = true;

  constructor(public scene: Scene, private readonly view: () => PerspectiveCamera) {
    super();
    const depth = new DepthTexture(4, 4, FloatType);
    depth.minFilter = depth.magFilter = NearestFilter;
    this.shot.depthTexture = depth;
    const shared = { tDepth: { value: depth }, uInv: { value: this.inv }, uNear: { value: 0.08 }, uFar: { value: 620 }, uSize: { value: new Vector2(4, 4) } };
    this.ao = new ShaderMaterial({
      depthTest: false, depthWrite: false, uniforms: { ...shared, uProj: { value: 1 } }, vertexShader: VERT,
      fragmentShader: `varying vec2 vUv; uniform vec2 uSize; uniform float uProj; ${DEPTH}
        vec3 at( vec2 uv ){ uv = ( floor( uv * uSize ) + .5 ) / uSize; return viewPos( uv, texture2D( tDepth, uv ).r ); }
        void main(){
          // Snap to a real depth texel: this pass runs at half size, so its own centres fall between four of them.
          vec2 c0 = vUv + .25 / uSize; vec3 p = at( c0 ); float z = - p.z;
          if ( z > 18. ) { gl_FragColor = vec4( 1. ); return; }
          vec2 px = 1. / uSize;
          // Normal from the nearer neighbour on each axis, which keeps silhouettes clean.
          vec3 r = at( c0 + vec2( px.x, 0. ) ) - p, l = p - at( c0 - vec2( px.x, 0. ) ), u = at( c0 + vec2( 0., px.y ) ) - p, b = p - at( c0 - vec2( 0., px.y ) );
          vec3 n = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( b.z ) ? u : b ) );
          float rad = min( .34 * uProj / z, .22 ); float phi = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) * 6.2832; float occ = 0.;
          for ( int i = 0; i < 14; i++ ) {
            float t = ( float( i ) + .5 ) / 14.; float a = phi + float( i ) * 2.39996; vec2 o = vUv + vec2( cos( a ), sin( a ) * uSize.x / uSize.y ) * rad * t * t;
            if ( o.x < .002 || o.x > .998 || o.y < .002 || o.y > .998 ) continue;
            vec3 v = at( o ) - p; float vv = dot( v, v ), vnn = dot( v, n );
            occ += max( 0., vnn - .006 - z * .0012 ) / ( vv + .004 ) * max( 0., 1. - vv / .13 ) * .062;
          }
          gl_FragColor = vec4( clamp( 1. - occ * 1.5 * ( 1. - smoothstep( 9., 18., z ) ), 0., 1. ) );
        }`,
    });
    this.mix = new ShaderMaterial({
      depthTest: false, depthWrite: false, vertexShader: VERT,
      uniforms: { ...shared, tShot: { value: this.shot.texture }, tAO: { value: this.aoRT.texture }, uAO: { value: 1 }, uBlur: { value: 1 }, uFocus: { value: this.focus } },
      fragmentShader: `varying vec2 vUv; uniform sampler2D tShot, tAO; uniform vec2 uSize; uniform float uAO, uBlur; ${DEPTH}
        uniform vec3 uFocus; float coc( float z ){ return smoothstep( uFocus.x, uFocus.y, z ) * uFocus.z * uSize.y / 900.; }
        void main(){
          float z = linZ( texture2D( tDepth, vUv ).r ); vec3 c = texture2D( tShot, vUv ).rgb; float k = coc( z ) * uBlur;
          if ( k > .35 ) {
            vec3 s = c; float w = 1.; float ph = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) * 6.2832;
            for ( int i = 1; i < 15; i++ ) { float a = ph + float( i ) * 2.39996, r = sqrt( float( i ) / 15. ) * k; vec2 o = vUv + vec2( cos( a ), sin( a ) ) * r / uSize;
              // Near things never smear over far ones.
              float ok = step( z * .8, linZ( texture2D( tDepth, o ).r ) ); s += min( texture2D( tShot, o ).rgb, vec3( 12. ) ) * ok; w += ok; }
            c = s / w;
          }
          if ( uAO > .5 && z < 18. ) {
            float s = 0., w = 0.; vec2 px = 2. / uSize;
            for ( int y = -2; y < 2; y++ ) for ( int x = -2; x < 2; x++ ) { vec2 o = vUv + ( vec2( x, y ) + .5 ) * px; float g = exp( - abs( linZ( texture2D( tDepth, o ).r ) - z ) * 14. / max( z * .3, 1. ) ); s += texture2D( tAO, o ).r * g; w += g; }
            float ao = s / max( w, 1e-3 ); c *= mix( vec3( ao ), vec3( 1. ), .1 ) * vec3( 1. ) + ( 1. - ao ) * ao * c * vec3( .25, .12, .05 );
          }
          gl_FragColor = vec4( c, 1. );
        }`,
    });
  }

  get depth(): DepthTexture { return this.shot.depthTexture as DepthTexture; }
  override setSize(w: number, h: number): void {
    this.shot.setSize(w, h);
    this.aoRT.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    (this.mix.uniforms.uSize.value as Vector2).set(w, h);
  }

  override render(renderer: WebGLRenderer, write: WebGLRenderTarget): void {
    const camera = this.view();
    renderer.setRenderTarget(this.shot);
    renderer.clear();
    renderer.render(this.scene, camera);
    this.inv.copy(camera.projectionMatrixInverse);
    this.mix.uniforms.uAO.value = this.occlusion ? 1 : 0;
    this.mix.uniforms.uBlur.value = this.focusBlur ? 1 : 0;
    if (this.occlusion) {
      this.ao.uniforms.uProj.value = camera.projectionMatrix.elements[0] / 2;
      this.quad.material = this.ao;
      renderer.setRenderTarget(this.aoRT);
      this.quad.render(renderer);
    }
    this.quad.material = this.mix;
    renderer.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.shot.depthTexture?.dispose();
    this.shot.dispose(); this.aoRT.dispose(); this.ao.dispose(); this.mix.dispose(); this.quad.dispose();
  }
}

/** Film response and finish, after tone mapping. */
export const FINISH = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uSize: { value: new Vector2(1, 1) } },
  vertexShader: VERT,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform vec2 uSize; varying vec2 vUv;
    float h( vec2 p ){ vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
    void main(){
      vec2 q = vUv - .5; float r2 = dot( q, q ); vec2 px = 1. / uSize;
      // A trace of colour fringing towards the corners, then a light sharpen.
      vec2 f = q * r2 * .0032;
      vec3 c = vec3( texture2D( tDiffuse, vUv - f ).r, texture2D( tDiffuse, vUv ).g, texture2D( tDiffuse, vUv + f ).b );
      vec3 b = ( texture2D( tDiffuse, vUv + vec2( px.x, 0. ) ).rgb + texture2D( tDiffuse, vUv - vec2( px.x, 0. ) ).rgb + texture2D( tDiffuse, vUv + vec2( 0., px.y ) ).rgb + texture2D( tDiffuse, vUv - vec2( 0., px.y ) ).rgb ) * .25;
      c += clamp( c - b, -.06, .06 ) * .45;
      float l = dot( c, vec3( .2126, .7152, .0722 ) );
      c = mix( vec3( l ), c, 1.05 );
      // Print curve: deeper blacks, gentle shoulder.
      c = mix( c, c * c * ( 3. - 2. * c ), .62 );
      c *= mix( vec3( .95, .985, 1.05 ), vec3( 1.03, 1.0, .95 ), smoothstep( .08, .62, l ) );
      c *= 1. - smoothstep( .1, .62, r2 * 1.35 ) * .42;
      c += ( h( gl_FragCoord.xy + fract( uTime ) * 311. ) - .5 ) * .034 * ( 1. - l * .6 );
      gl_FragColor = vec4( c, 1. );
    }`,
};
