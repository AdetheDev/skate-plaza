import { BufferAttribute, BufferGeometry, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, RedFormat, RepeatWrapping, SRGBColorSpace, Texture, Vector3, type LoadingManager, type MeshStandardMaterial } from 'three';
import { TextureLoader } from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EquirectangularReflectionMapping } from 'three';
import { fit } from './device';
import { LightGrid, type Assets } from './assets';
import { baked, FREE_TILE, scan, type Surface } from './materials';
import type { Layout, Rail, Solid } from './types';

export type CityId = 'lagos' | 'newyork';
export interface District {
  id: CityId | 'plaza';
  layout: Layout;
  group: Group;
  grid: LightGrid;
  probe: Texture;
  /** The same view after dark. Missing where there is no night version. */
  nightProbe?: Texture;
  /** Ambient light where the reflection probe was rendered. */
  open: number;
  dispose(): void;
}

interface MeshHead { mat: string; mapped: boolean; verts: number; count: number; index: number; p: number; n: number; u: number; c: number; l: number; g: number; m: number }

/* --------------------------------- surfaces --------------------------------- */
const GRIT = `vec3 gc = texture2D( gC, q / .62 ).rgb, gn = texture2D( gN, q / .62 ).rgb; float g1 = dot( gc, vec3( .333 ) ) / .058;`;
/** Rain streaks from above and dirt thrown up from the ground. */
const WEATHER = `if ( ! isTop ) {
  float run = vn( vec2( q.x * 5., q.y * .3 ) ) * vn( vec2( q.x * 17., q.y * .7 ) );
  alb *= 1. - .3 * smoothstep( .28, .7, run ); alb *= 1. - .42 * exp( - max( 0., vWP.y - .1 ) / .28 ) * ( .45 + vn( q * 5. ) );
}`;
const CEMENT = `${FREE_TILE}
  float lum = dot( sc, vec3( .3, .5, .2 ) ) / .272;
  alb = vec3( .405, .352, .285 ) * pow( lum, 1.5 ) * mix( 1., gl, .42 ) * mix( vec3( 1. ), sc / dot( sc, vec3( .333 ) ), .4 ) * tnt;
  rgh = mix( .74, .96, sn.b ); nw = bump( nw, sn.rg, .6 ); nw = bump( nw, gn.rg, .38 );
  float big = vn( q * .16 + 3. ) * .6 + vn( q * .47 ) * .4; alb *= .8 + big * .38;
  float close = 1. - smoothstep( 1.6, 5.5, length( vViewPosition ) ); alb *= 1. + ( vn( q * 260. ) - .5 ) * .26 * close;`;
/** Paving joints every `s` metres. */
const joints = (s: string, w: string) => `if ( isTop ) { vec2 sl = q / ${s}; float id = h21( floor( sl ) + 7. ); alb *= mix( .88, 1.1, id );
  vec2 e = abs( fract( sl - .5 ) - .5 ) * ${s}; float gap = max( lineAt( sl.x, ${w} ), lineAt( sl.y, ${w} ) );
  nw = normalize( nw + vec3( ( 1. - smoothstep( 0., .03, e.x ) ) * sign( fract( sl.x - .5 ) - .5 ), 0., ( 1. - smoothstep( 0., .03, e.y ) ) * sign( fract( sl.y - .5 ) - .5 ) ) * .3 );
  alb *= 1. - exp( - min( e.x, e.y ) / .06 ) * .3 * ( .4 + vn( q * 3. ) ); alb = mix( alb, vec3( .03, .026, .02 ), gap * .85 ); }`;

const C: Record<string, { tex: string[]; code: string; two?: boolean; clear?: boolean; vertex?: string }> = {
  road: { tex: ['g'], code: `${GRIT} vec3 g2 = texture2D( gC, mat2( .8, .6, -.6, .8 ) * q / 2.3 ).rgb; vec3 n2 = texture2D( gN, q.yx / .23 ).rgb;
    alb = vec3( .083, .079, .073 ) * mix( 1., g1, .75 ) * mix( 1., dot( g2, vec3( .333 ) ) / .058, .5 ) * ( .72 + .55 * vn( q * .21 ) ) * mix( vec3( 1. ), tnt, .8 ); rgh = .8 + .14 * gn.b; nw = bump( nw, gn.rg, .8 ); nw = bump( nw, n2.rg, .35 );
    if ( isTop ) {
      // Utility cuts patched in fresher tar, sealed cracks, dust along the edges, and standing water.
      vec2 pc = floor( q / vec2( 3.4, 5.7 ) ), pf = fract( q / vec2( 3.4, 5.7 ) ); float ph = h21( pc + 2. ); vec2 ps = vec2( .16 + .2 * h21( pc + 5. ), .2 + .22 * h21( pc + 8. ) ); vec2 pd = abs( pf - .5 ) - ps; float pa = step( .74, ph ) * ( 1. - smoothstep( 0., .004, max( pd.x, pd.y ) ) ); float ed = step( .74, ph ) * exp( - abs( max( pd.x, pd.y ) ) * 90. );
      alb *= mix( 1., .62, pa ); alb = mix( alb, vec3( .015 ), ed * .7 );
      vec2 cw = q + ( vec2( vn( q * 1.7 ), vn( q * 1.7 + 9. ) ) - .5 ) * 1.1 + ( vec2( vn( q * 7. ), vn( q * 7. + 5. ) ) - .5 ) * .22; float cr = min( abs( fract( cw.x / 5.3 ) - .5 ) * 5.3, abs( fract( cw.y / 7.1 + .3 ) - .5 ) * 7.1 ); float ck = 1. - smoothstep( .008, .022, cr ); ck *= smoothstep( .42, .6, vn( q * .19 + 20. ) ); alb = mix( alb, vec3( .014 ), ck * .8 ); rgh = mix( rgh, .5, ck );
      alb = mix( alb, vec3( .19, .155, .11 ), .34 * smoothstep( .45, .8, vn( q * .31 + 9. ) ) );
      float pu = vn( q * .2 + 40. ) * .52 + vn( q * .8 + 4. ) * .28 + vn( q * 3.1 ) * .13 + vn( q * 11. ) * .07; float wet = smoothstep( .695, .73, pu ); alb *= mix( 1., .45, smoothstep( .64, .71, pu ) ); rgh = mix( rgh, .06, wet ); nw = normalize( mix( nw, vec3( 0., 1., 0. ), wet * .97 ) );
    }` },
  walk: { tex: ['a', 'g'], code: `${CEMENT} ${joints('1.52', '.0045')}
    vec2 gp = q * 2.3; vec2 gi = floor( gp ); float gum = step( .8, h21( gi ) ) * ( 1. - smoothstep( .035, .05, length( fract( gp ) - .3 - .4 * vec2( h21( gi + 2. ), h21( gi + 4. ) ) ) ) ); alb *= 1. - gum * .55; ${WEATHER}` },
  slab: { tex: ['a', 'g'], code: `${CEMENT} alb *= .93; ${joints('4.1', '.0022')}
    if ( isTop ) { float ol = smoothstep( .62, .8, vn( q * .5 + 60. ) ); alb *= 1. - ol * .35; rgh -= ol * .2; }` },
  concrete: { tex: ['a', 'g', 'b'], code: `${CEMENT} vec3 bc = texture2D( bC, q / 2.1 + .3 ).rgb, bn = texture2D( bN, q / 2.1 + .3 ).rgb; alb *= mix( 1., dot( bc, vec3( .333 ) ) / .49, .7 ); nw = bump( nw, bn.rg, .5 );
    if ( ! isTop ) { vec2 bd = vec2( q.x / 2.44, q.y / 1.22 ); float jn = max( lineAt( bd.x, .0025 ), lineAt( bd.y, .005 ) ); alb *= 1. - jn * .45; } ${WEATHER}` },
  smoothConcrete: { tex: ['a', 'g', 'b'], code: `${CEMENT} vec3 bc = texture2D( bC, q / 2.1 + .3 ).rgb, bn = texture2D( bN, q / 2.1 + .3 ).rgb; alb *= 1.06 * mix( 1., dot( bc, vec3( .333 ) ) / .49, .6 ); nw = bump( nw, bn.rg, .3 ); rgh -= .22;
    // Wheel marks: dark, fine and roughly parallel.
    float wm = smoothstep( .66, .76, vn( vec2( q.x * 11., q.y * .55 ) + vn( q * .7 ) * 3. ) ) * smoothstep( .4, .7, vn( q * .6 + 5. ) ); alb *= 1. - wm * .34;` },
  court: { tex: ['g'], code: `${GRIT} alb = vec3( .20, .235, .225 ) * mix( 1., g1, .4 ) * ( .75 + .45 * vn( q * .3 ) ); rgh = .8; nw = bump( nw, gn.rg, .4 );
    // Painted court with worn lines, around its own centre.
    vec2 k = q - vec2( - 28., 27. ); vec2 ak = abs( k ); float inn = step( ak.x, 7.5 ) * step( ak.y, 14. ); alb = mix( alb, vec3( .20, .085, .06 ) * mix( 1., g1, .4 ) * ( .8 + .4 * vn( q ) ), inn );
    float key = step( ak.x, 1.85 ) * step( 8.2, ak.y ) * inn; alb = mix( alb, vec3( .075, .13, .19 ) * mix( 1., g1, .4 ), key );
    float d = min( abs( max( ak.x - 7.5, ak.y - 14. ) ), min( ak.y > 14. ? 9. : ( ak.x < 7.5 ? ak.y : 9. ), min( abs( length( k ) - 1.8 ), min( ak.y < 14. && ak.y > 8.2 ? abs( ak.x - 1.85 ) : 9., ak.x < 1.85 ? abs( ak.y - 8.2 ) : 9. ) ) ) );
    float r3 = ak.y < 14. ? abs( length( vec2( k.x, ak.y - 12.4 ) ) - 6.75 ) : 9.; d = min( d, r3 );
    float ln = ( 1. - smoothstep( .022, .03, d ) ) * smoothstep( .2, .42, vn( q * 9. ) * .5 + vn( q * 31. ) * .5 ); alb = mix( alb, vec3( .62, .6, .54 ), ln * .85 );` },
  granite: { tex: ['g', 'a'], code: `${GRIT} vec3 big = texture2D( aC, q / 3.1 ).rgb; float sp = h21( floor( q * 340. ) ); float cl = 1. - smoothstep( 1.5, 7., length( vViewPosition ) );
    alb = vec3( .47, .43, .37 ) * mix( 1., g1, .5 ) * mix( 1., dot( big, vec3( .333 ) ) / .27, .4 ) * tnt * ( .84 + .3 * vn( q * .5 ) ); alb *= 1. + ( sp - .5 ) * .5 * cl; rgh = .62; nw = bump( nw, gn.rg, .22 );
    vec2 bl = isTop ? q / vec2( 1.8, 1.2 ) : vec2( q.x / 1.6 + .5 * floor( q.y / .8 ), q.y / .8 ); alb *= mix( .93, 1.06, h21( floor( bl ) ) ); float jn = max( lineAt( bl.x, .0018 ), lineAt( bl.y, .0025 ) ); alb *= 1. - .55 * jn;
    if ( isTop ) { float ft = smoothstep( .35, .75, vn( q * .8 + 3. ) ); alb *= 1. - .2 * ft; } ${WEATHER}` },
  stone: { tex: ['g'], code: `${GRIT} alb = tnt * .82 * mix( 1., g1, .45 ) * ( .78 + .4 * vn( q * 2.3 ) ); rgh = .88; nw = bump( nw, gn.rg, .45 ); ${WEATHER}` },
  brick: { tex: ['a', 'g'], code: `vec2 u = q / 1.35; vec3 c = texture2D( aC, u ).rgb, n = texture2D( aN, u ).rgb; float g = dot( texture2D( gC, q / .5 ).rgb, vec3( .333 ) ) / .058;
    vec2 cell = floor( vec2( q.x / .225, q.y / .0965 ) ); alb = pow( c, vec3( 1.2 ) ) * vec3( .74, .74, .7 ) * tnt * ( .68 + .55 * h21( cell ) ) * mix( 1., g, .45 );
    alb = mix( alb, vec3( dot( alb, vec3( .333 ) ) ) * vec3( 1.1, .98, .86 ), .2 ); alb *= .74 + .42 * vn( q * vec2( .35, .22 ) ); rgh = mix( .8, 1., n.b ); nw = bump( nw, n.rg, 1. ); ${WEATHER}` },
  plaster: { tex: ['p', 'g'], code: `vec3 c = texture2D( pC, q / 2.6 ).rgb, n = texture2D( pN, q / 2.6 ).rgb, c2 = texture2D( pC, q.yx / 5.3 + .4 ).rgb; ${GRIT}
    float l = mix( c.r / .55, c2.r / .55, .4 ); alb = tnt * .74 * pow( l, 1.7 ) * ( .8 + .3 * vn( q * .7 ) ); rgh = .78; nw = bump( nw, n.rg, 1.4 ); nw = bump( nw, gn.rg, .18 );
    // Paint that has let go shows grey render underneath; damp climbs from the ground.
    float pe = vn( q * 1.3 ) * .55 + vn( q * 4.7 ) * .3 + vn( q * 19. ) * .15; float lo = exp( - max( 0., vWP.y - .1 ) / 1.1 ) * .14; float bare = smoothstep( .69 - lo, .705 - lo, pe );
    alb = mix( alb, vec3( .30, .275, .24 ) * mix( 1., g1, .5 ), bare ); nw = bump( nw, vec2( .5 ) + ( .5 - smoothstep( .67 - lo, .71 - lo, pe ) ) * step( .001, bare ) * .3, .5 ); ${WEATHER}` },
  pavers: { tex: ['v', 'g'], code: `vec2 u = q / 1.55; vec3 c = texture2D( vC, u ).rgb, n = texture2D( vN, u ).rgb; float g = dot( texture2D( gC, q / .55 ).rgb, vec3( .333 ) ) / .058;
    alb = vec3( .33, .235, .175 ) * pow( dot( c, vec3( .333 ) ) / .30, 1.3 ) * mix( 1., g, .5 ) * ( .68 + .6 * vn( q * .8 ) ); rgh = .72 + n.b * .35; nw = bump( nw, n.rg, 1. );` },
  kerb: { tex: ['g'], code: `${GRIT} float st = step( .5, fract( ( vWP.x + vWP.z ) * .5 ) ); float wear = smoothstep( .62, .7, vn( q * 3.7 ) * .6 + vn( q * 17. ) * .4 ); alb = mix( vec3( .035 ), vec3( .66, .63, .56 ), st ); alb = mix( alb, vec3( .33, .29, .24 ), wear ) * mix( 1., g1, .35 ); rgh = .7; nw = bump( nw, gn.rg, .4 ); alb *= 1. - .4 * exp( - vWP.y / .06 );` },
  line: { tex: ['g'], code: `${GRIT} alb = tnt * .8 * mix( 1., g1, .5 ); rgh = .75; if ( vn( q * 6. ) * .4 + vn( q * 23. ) * .6 < .4 ) discard;` },
  wood: { tex: ['w'], code: `vec2 u = ( isTop ? q : q.yx ) / vec2( .9, .9 ); vec3 c = texture2D( wC, u ).rgb, n = texture2D( wN, u ).rgb; alb = mix( c, vec3( dot( c, vec3( .333 ) ) ), .45 ) * .62 * tnt * ( .7 + .5 * vn( q * 1.7 ) ); rgh = .8; nw = bump( nw, n.rg, .8 );` },
  shutter: { tex: [], code: `float w = q.y / .078; float s = sin( w * 6.2832 ); nw = normalize( nw + vec3( 0., s * .55, 0. ) ); float ru = smoothstep( .55, .75, vn( q * 2.1 ) * .5 + vn( q * 13. ) * .5 ); alb = tnt * .8 * ( .72 + .28 * cos( w * 6.2832 ) ); alb = mix( alb, vec3( .2, .095, .045 ), ru * .8 ); alb *= 1. - .35 * exp( - q.y / .3 ); rgh = mix( .5, .9, ru );` },
  sign: { tex: ['s'], code: `alb = texture2D( sC, vQ ).rgb * tnt; rgh = .5;` },
  poster: { tex: ['g', 's'], code: `${GRIT} vec2 u = vec2( q.x + ( wa.x > wa.z ? .31 : 0. ), q.y - 1.5 ) / vec2( .47, .7 ); vec2 i = floor( u ), f = fract( u ); vec2 cel = i + floor( vWP.xz / 6. ) * 3.1; float h = h21( cel ), k = floor( h * 12. );
    f = clamp( ( f - .5 ) * ( 1.04 + .05 * h ) + .5 + ( h - .5 ) * .03, 0., 1. ); alb = texture2D( sC, vec2( ( k + clamp( f.x, .01, .99 ) ) / 12., .25 * clamp( f.y, .01, .99 ) ) ).rgb * vec3( .8, .76, .68 ); if ( f.x <= 0. || f.x >= 1. || f.y <= 0. || f.y >= 1. ) alb = vec3( .33, .29, .235 );
    float torn = vn( q * 3.1 + h * 9. ) * .55 + vn( q * 13. ) * .3 + vn( q * 41. ) * .15; if ( torn > .63 || h2( cel ) > .84 ) alb = vec3( .36, .315, .255 ) * mix( 1., g1, .5 ); else if ( torn > .615 ) alb = vec3( .7, .66, .58 ); alb *= .85; rgh = .85; ${WEATHER}` },
  cloth: { tex: ['g'], two: true, vertex: 'float sw = sin( uClock * 1.7 + position.x * 1.9 + position.z * 1.3 ) * .5 + sin( uClock * 2.9 + position.z * 3.1 ) * .5; transformed += objectNormal * sw * .022;',
    code: `alb = tnt * .8 * ( .82 + .25 * vn( q * 3. ) ); rgh = .95; thru = .45; float fo = sin( q.x * 15. + vn( q * 2. ) * 4. ); if ( ! isTop ) { nw = normalize( nw + vec3( wa.z, 0., wa.x ) * fo * .28 ); }` },
  leaf: { tex: ['l'], two: true, vertex: 'float ph = tint.a * 40. + position.x; transformed += vec3( sin( uClock * 1.4 + ph ), sin( uClock * 2.1 + ph * 1.7 ) * .6, cos( uClock * 1.2 + ph ) ) * .022;', code: `if ( texture2D( lA, vQ ).g < .42 ) discard; vec3 c = texture2D( lC, vQ ).rgb; alb = c * tnt * ( .82 + .4 * fract( vTint.a * 7.3 ) ) * vec3( 1.12, 1.05, .8 ); rgh = .5; thru = .95; nw = normalize( vWN );` },
  foliage: { tex: [], two: true, vertex: 'float ph = tint.a * 40. + position.x; transformed += vec3( sin( uClock * 1.6 + ph ), sin( uClock * 2.3 + ph * 1.7 ) * .6, cos( uClock * 1.3 + ph ) ) * .014;', code: `alb = tnt * .92; rgh = .55; thru = .8;` },
  bark: { tex: ['k'], code: `vec2 u = vec2( vQ.x, vQ.y ) * vec2( 2., .5 ); vec3 c = texture2D( kC, u ).rgb, n = texture2D( kN, u ).rgb; alb = c * .85 * ( .8 + .3 * vn( vWP.xz * 3. + vWP.y ) ); rgh = .7 + .3 * n.b; nw = bump( nw, n.rg, .9 );` },
  earth: { tex: ['g'], code: `${GRIT} alb = vec3( .13, .085, .05 ) * mix( 1., g1, .9 ); nw = bump( nw, gn.rg, 1. ); rgh = 1.;` },
  paint: { tex: ['g'], code: `${GRIT} alb = tnt * .9 * ( .8 + .25 * vn( q * 4. ) ); rgh = .38 + .2 * vn( q * 7. ); float chp = smoothstep( .74, .78, vn( q * 9. ) * .5 + vn( q * 29. ) * .5 ); alb = mix( alb, vec3( .16, .08, .045 ), chp * .7 ); alb *= 1. - .25 * exp( - max( 0., vWP.y ) / .35 );` },
  carpaint: { tex: [], code: `alb = tnt * .85; rgh = .2 + .12 * vn( q * 3. ); mtl = .12; float dst = exp( - max( 0., vWP.y - .1 ) / .3 ); alb = mix( alb, vec3( .2, .165, .12 ), dst * .5 ); rgh += dst * .4; float rs = smoothstep( .8, .83, vn( q * 7. ) * .5 + vn( q * 23. ) * .5 ); alb = mix( alb, vec3( .13, .07, .04 ), rs );` },
  rubber: { tex: [], code: `alb = tnt; rgh = .85;` },
  bag: { tex: [], code: `alb = vec3( .018 ); nw = normalize( nw + ( vec3( vn( vWP.xy * 31. ), vn( vWP.yz * 29. ), vn( vWP.zx * 33. ) ) - .5 ) * 1.5 ); rgh = .24;` },
  steel: { tex: ['m'], code: `vec3 c = texture2D( mC, q * 2. ).rgb; alb = vec3( .62, .6, .56 ) * dot( c, vec3( 1.05 ) ); float ox = smoothstep( .52, .74, vn( vWP.xz * 3.1 + vWP.y * 5. ) * .6 + vn( vWP.zy * 17. ) * .4 ); alb = mix( alb, vec3( .16, .085, .045 ), ox * .55 ); rgh = mix( .34, .9, ox * .8 ); mtl = 1. - ox * .7;` },
  darkSteel: { tex: ['m'], code: `vec3 c = texture2D( mC, q * 2. ).rgb; alb = vec3( .34, .32, .29 ) * dot( c, vec3( 1.05 ) ); float ox = smoothstep( .42, .7, vn( vWP.xz * 4.1 + vWP.y * 5. ) * .6 + vn( vWP.zy * 19. ) * .4 ); alb = mix( alb, vec3( .17, .09, .05 ), ox * .6 ); rgh = mix( .42, .9, ox * .7 ); mtl = 1. - ox * .7;` },
  iron: { tex: ['g'], code: `alb = vec3( .19, .185, .175 ) * tnt * ( .6 + .6 * vn( q * 2.7 ) ); float ox = smoothstep( .55, .7, vn( q * 1.9 ) * .55 + vn( q * 11. ) * .45 ); alb = mix( alb, vec3( .19, .092, .045 ), ox * .75 ); rgh = mix( .5, .92, ox );
    vec2 rv = fract( q / .32 ) - .5; float rd = 1. - smoothstep( .05, .075, length( rv ) ); if ( length( tnt ) < 1.2 ) nw = normalize( nw + ( isTop ? vec3( rv.x, 0., rv.y ) : ( wa.x > wa.z ? vec3( 0., rv.y, rv.x ) : vec3( rv, 0. ) ) ) * rd * 9. );` },
  bronze: { tex: ['g'], code: `${GRIT} alb = mix( vec3( .32, .19, .085 ), vec3( .17, .30, .24 ), smoothstep( .45, .7, vn( q * 2. ) ) ) * mix( 1., g1, .4 ); rgh = .5; mtl = .6;` },
  lens: { tex: [], code: `emi = tnt * uNight * .0; alb = tnt * .8; rgh = .1; mtl = .3;` },
  lamp: { tex: [], code: `alb = tnt; emi = tnt * mix( .5, 5., uNight ); rgh = .3;` },
  carglass: { tex: [], code: `alb = vec3( .012, .014, .015 ); rgh = .05;` },
  far: { tex: [], code: `alb = tnt * .5; vec2 fc = floor( q / vec2( 2.6, 3.4 ) ); if ( ! isTop ) { vec2 c = floor( q / vec2( 2.6, 3.4 ) ); vec2 f = fract( q / vec2( 2.6, 3.4 ) ); float w = step( .22, f.x ) * step( f.x, .78 ) * step( .25, f.y ) * step( f.y, .8 ) * step( 2., q.y ); float aa = clamp( fwidth( q.x ) * 1.2, 0., 1. ); alb *= mix( 1., .42 + .3 * h21( c ), mix( w, .3, aa ) ); emi = vec3( 1., .66, .32 ) * uNight * mix( w, .2, aa ) * step( .8, h21( c + 4. ) ) * ( .2 + .6 * h21( c + 8. ) ); } else alb *= .7; rgh = .8;` },
  water: { tex: [], code: `vec2 w = vWP.xz; vec2 s = vec2( 0. ); float am = 1., fr = .32; for ( int i = 0; i < 5; i ++ ) { float a = float( i ) * 1.9 + .6; vec2 d = vec2( cos( a ), sin( a ) ); s += d * cos( dot( w, d ) * fr + uClock * sqrt( fr ) * 1.5 + vn( w * fr * .3 ) * 4. ) * am * .06; am *= .82; fr *= 1.9; } s += ( vec2( vn( w * 2.3 + uClock * .6 ), vn( w * 2.3 - uClock * .5 + 30. ) ) - .5 ) * .22; float fl = 1. / ( 1. + length( vViewPosition ) * .012 ); nw = normalize( vec3( s.x * fl, 1., s.y * fl ) ); alb = vec3( .035, .05, .045 ); rgh = .09 + .12 * ( 1. - fl );` },
  mesh: { tex: [], two: true, clear: true, code: `vec2 u = mat2( .7071, .7071, -.7071, .7071 ) * q / .055; vec2 d = abs( fract( u ) - .5 ); vec2 fw = fwidth( u ); float a = max( smoothstep( .5 - .05 - fw.x, .5 - .05 + fw.x * .5, d.x ), smoothstep( .5 - .05 - fw.y, .5 - .05 + fw.y * .5, d.y ) ); alp = mix( a, .16, clamp( max( fw.x, fw.y ) * 1.5, 0., 1. ) ); alb = vec3( .5, .49, .46 ); mtl = .7; rgh = .45;` },
  // A room is traced behind every pane, so windows have depth and no two look alike.
  glass: { tex: [], code: `vec2 sz = tnt.rg * 8.; float sh = step( .5, tnt.b ), rn = fract( tnt.b * 2. ), r2 = fract( rn * 91.7 ), r3 = fract( rn * 37.3 );
    vec3 V = normalize( vWP - cameraPosition ); vec3 N0 = normalize( vWN ); vec3 U0 = wa.x > wa.z ? vec3( 0., 0., 1. ) : vec3( 1., 0., 0. );
    vec3 rd = vec3( dot( V, U0 ), V.y, max( .02, - dot( V, N0 ) ) ); vec3 ro = vec3( vQ, 0. );
    vec3 lo3 = mix( vec3( - .5, - .95, 0. ), vec3( - .1, - .55, 0. ), sh ), hi3 = vec3( sz, 0. ) + mix( vec3( .5, .4, 2.8 + r2 * 1.6 ), vec3( .1, .05, 4.2 ), sh );
    vec3 t3 = ( mix( lo3, hi3, step( 0., rd ) ) - ro ) / ( abs( rd ) + 1e-4 ) * sign( rd + 1e-5 ); float t = min( t3.x, min( t3.y, t3.z ) ); vec3 hp = ro + rd * t;
    vec3 wallc = mix( vec3( .55, .48, .38 ), vec3( .38, .45, .46 ), r3 ) * ( .7 + .5 * r2 ); vec3 rc = wallc; float lit = step( mix( .72, .42, uNight ), r3 ); 
    if ( t == t3.y ) rc = rd.y > 0. ? wallc * 1.25 : vec3( .16, .10, .06 ); else if ( t == t3.x ) rc = wallc * .75;
    else { vec2 b = hp.xy; if ( sh > .5 ) { vec2 c = floor( vec2( b.x / .17, b.y / .42 ) ); vec2 f = fract( vec2( b.x / .17, b.y / .42 ) ); float h = h21( c + rn * 60. ); vec3 it = .5 + .5 * cos( 6.28 * ( h + vec3( 0., .3, .6 ) ) ); it = mix( vec3( dot( it, vec3( .333 ) ) ), it, .55 ); rc = mix( wallc * .4, it * .42, step( f.y, .45 + .4 * h ) * step( .08, f.x ) ); rc = mix( rc, vec3( .25, .19, .12 ), step( .93, f.y ) ); }
      else { vec2 p = abs( b - vec2( sz.x * ( .3 + .4 * r2 ), sz.y * .55 ) ); if ( max( p.x / .38, p.y / .28 ) < 1. ) rc = mix( vec3( .3, .2, .1 ), vec3( .5, .42, .3 ) * r3, step( max( p.x / .33, p.y / .23 ), 1. ) ); if ( b.y < - .1 && abs( b.x - sz.x * r3 ) < .7 ) rc = vec3( .13, .08, .05 ); } }
    float dep = exp( - hp.z * .38 ); rc *= mix( .055 + .22 * dep, .75, lit * mix( .55, 1., sh ) ) * mix( vec3( 1. ), vec3( 1.25, .9, .52 ), lit );
    // Curtains and blinds sit just inside the pane.
    float cu = sz.x * ( .12 + .2 * r2 ); float open = min( vQ.x, sz.x - vQ.x ); float cur = ( 1. - sh ) * step( r2, .75 ) * step( open, cu ); float bl = ( 1. - sh ) * step( .55, r2 ) * step( sz.y * ( .25 + .7 * r3 ), vQ.y );
    vec3 cc = mix( vec3( .62, .56, .46 ), .3 + .3 * cos( 6.28 * ( r3 + vec3( 0., .33, .6 ) ) ), step( .5, r3 ) ); cc = mix( vec3( dot( cc, vec3( .333 ) ) ), cc, .42 ); alb = vec3( .01 ); vec3 li = 12. * vLit.rgb * vLit.rgb;
    float fold = .7 + .3 * sin( vQ.x * 70. + sin( vQ.y * 2. ) * 2. ), slat = .75 + .25 * step( .25, fract( vQ.y / .05 ) );
    float cover = max( cur, bl ); alb = mix( alb, cc * ( cur > .5 ? fold : slat ) * .55, cover ); float dl = .5 + dot( li, vec3( .3 ) ) * .5; emi = rc * ( 1. - cover ) * mix( dl, lit > .5 ? 1.15 : .05, uNight ) + cc * cover * ( cur > .5 ? fold : slat ) * lit * uNight * vec3( .55, .34, .15 );
    rgh = .05; nw = normalize( nw + ( vec3( vn( q * .9 ), vn( q * .8 + 7. ), vn( q * .85 + 3. ) ) - .5 ) * .022 );` },
};
const LETTER = { a: 'concrete', g: 'grit', b: 'cast', p: 'plaster', v: 'paver', w: 'wood', m: 'metal' } as const;

/* ---------------------------------- loading ---------------------------------- */
export async function loadCity(id: CityId, base: string, shared: Assets, manager: LoadingManager): Promise<District> {
  const dir = `${base}${id}/`, tl = new TextureLoader(manager), own: Texture[] = [];
  const tex = async (file: string, kind: 'data' | 'mask' | 'srgb') => {
    const t = await tl.loadAsync(dir + file);
    t.colorSpace = kind === 'srgb' ? SRGBColorSpace : NoColorSpace;
    if (kind === 'mask') t.format = RedFormat;
    t.flipY = kind === 'srgb';
    t.anisotropy = 8; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
    own.push(fit(t, file.startsWith('../') ? 512 : 2048));
    return t;
  };
  const bytes = async () => {
    manager.itemStart(dir + 'city.bin');
    const r = await fetch(dir + 'city.bin');
    if (!r.ok || !r.body) throw new Error(`Could not load ${id} (${r.status})`);
    const packed = await r.arrayBuffer(), h = new Uint8Array(packed, 0, 2);
    // Some servers unpack gzip on the way.
    const out = h[0] === 0x1f && h[1] === 0x8b ? await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : packed;
    manager.itemEnd(dir + 'city.bin');
    return out;
  };
  const [bin, light, sun, lamps, signs, leafC, leafA, barkC, barkN, probe, nightProbe, gridText, layoutText] = await Promise.all([
    bytes(), tex('light.webp', 'data'), tex('sun.webp', 'mask'), tex('lamps.webp', 'data'), tex('signs.webp', 'srgb'), tex('../leaf_c.webp', 'srgb'), tex('../leaf_a.webp', 'srgb'), tex('../bark_c.webp', 'srgb'), tex('../bark_n.webp', 'srgb'),
    new HDRLoader(manager).loadAsync(dir + 'probe.hdr'), new HDRLoader(manager).loadAsync(dir + 'night.hdr'), fetch(dir + 'grid.json').then((r) => r.text()), fetch(dir + 'layout.json').then((r) => r.json()),
  ]);
  for (const p of [probe, nightProbe]) { p.mapping = EquirectangularReflectionMapping; own.push(p); }
  leafA.colorSpace = barkN.colorSpace = NoColorSpace; barkC.wrapS = barkC.wrapT = barkN.wrapS = barkN.wrapT = RepeatWrapping;
  const leaf = [leafC, leafA, barkC, barkN];

  const size = new DataView(bin).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(bin, 4, size))) as { meshes: MeshHead[]; ambient: number }, at = 4 + size;
  const group = new Group(), materials = new Map<string, MeshStandardMaterial>();
  const maps = { light, sun, lamps, open: head.ambient };
  for (const m of head.meshes) {
    const g = new BufferGeometry(), n = m.verts;
    g.setIndex(new BufferAttribute(new Uint32Array(bin, at + m.index, m.count), 1));
    g.setAttribute('position', new BufferAttribute(new Float32Array(bin, at + m.p, n * 3), 3));
    const nor = new Int8Array(bin, at + m.n, n * 4), n3 = new Int8Array(n * 4); n3.set(nor);
    g.setAttribute('normal', new BufferAttribute(n3, 4, true));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(bin, at + m.u, n * 2), 2));
    g.setAttribute('tint', new BufferAttribute(new Uint8Array(bin, at + m.c, n * 4), 4, true));
    if (m.mapped) g.setAttribute('lmuv', new BufferAttribute(new Uint16Array(bin, at + m.m, n * 2), 2, true));
    else { g.setAttribute('lit', new BufferAttribute(new Uint8Array(bin, at + m.l, n * 4), 4, true)); g.setAttribute('glow', new BufferAttribute(new Uint8Array(bin, at + m.g, n * 4), 4, true)); }
    const key = `${m.mat}${m.mapped ? '' : '*'}`;
    let mat = materials.get(key);
    if (!mat) {
      const d = C[m.mat] ?? C.stone, textures: Surface['textures'] = {};
      for (const t of d.tex) { if (t === 's') textures.sC = signs; else if (t === 'l') { textures.lC = leaf[0]; textures.lA = leaf[1]; } else if (t === 'k') { textures.kC = leaf[2]; textures.kN = leaf[3]; } else Object.assign(textures, m.mat === 'brick' && t === 'a' ? scan(shared, 'brick', 'a') : scan(shared, LETTER[t as keyof typeof LETTER], t)); }
      mat = baked(maps, { key: `city-${m.mat}`, textures, code: d.code, lit: m.mapped ? 'map' : 'corner', tinted: true, twoSided: d.two, clear: d.clear, vertex: d.vertex });
      materials.set(key, mat);
    }
    const mesh = new Mesh(g, mat);
    mesh.name = m.mat; mesh.receiveShadow = !['glass', 'far', 'water', 'foliage'].includes(m.mat); mesh.matrixAutoUpdate = false; mesh.renderOrder = d2(m.mat);
    group.add(mesh);
  }
  const L = layoutText as { bounds: Layout['bounds']; spawn: Layout['spawn']; zones: Layout['zones']; props: Layout['props']; solids: Solid[]; rails: { id: string; kind: Rail['kind']; friction: number; points: number[][] }[] };
  const rails = L.rails.map((r): Rail => {
    const points = r.points.map((p) => new Vector3(p[0], p[1], p[2])), lengths = [0];
    for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + points[i].distanceTo(points[i - 1]));
    return { id: r.id, kind: r.kind, friction: r.friction, points, lengths, length: lengths[lengths.length - 1] };
  });
  return {
    id, group, grid: new LightGrid(gridText), probe, nightProbe, open: head.ambient, layout: { solids: L.solids, rails, bounds: L.bounds, zones: L.zones, spawn: L.spawn, props: L.props },
    dispose() { for (const m of group.children as Mesh[]) m.geometry.dispose(); for (const m of materials.values()) m.dispose(); for (const t of own) t.dispose(); },
  };
}
/** Big occluders first, see-through last. */
function d2(mat: string): number { return mat === 'mesh' ? 5 : mat === 'foliage' || mat === 'far' ? 2 : mat === 'line' ? 1 : 0; }
