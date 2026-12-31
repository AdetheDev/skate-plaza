import { DoubleSide, MeshBasicMaterial, MeshStandardMaterial, MultiplyBlending, ShaderChunk, ShaderMaterial, Vector3, BackSide, FrontSide, type Texture, type WebGLProgramParametersWithUniforms } from 'three';
import type { Assets, PlazaFiles, Scan } from './assets';
import { DECK_EDGE_Z, DECK_Y, STAIR_X0, STAIR_X1, STEP_RISE } from './world';

/** Shared with tools/bake.py. Everything is in the same relative photometric units. */
export const SUN_DIRECTION = new Vector3(0.74, 0.56, -0.66).normalize();
export const SUN_IRRADIANCE = new Vector3(7.6, 5.95, 3.95);
const SUN_GLSL = `vec3(${SUN_DIRECTION.x.toFixed(5)}, ${SUN_DIRECTION.y.toFixed(5)}, ${SUN_DIRECTION.z.toFixed(5)})`;

/** Air: haze that brightens towards the sun, so distance reads the way it does in a photo. */
ShaderChunk.fog_fragment = `
#ifdef USE_FOG
  float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #ifdef STANDARD
    float fs = max( 0., dot( - normalize( vViewPosition ), normalize( ( viewMatrix * vec4( ${SUN_GLSL}, 0. ) ).xyz ) ) );
    vec3 air = fogColor + fogColor.r * step( .5, fogColor.r ) * vec3( 1.9, 1.2, .55 ) * ( pow( fs, 5. ) * .55 + pow( fs, 40. ) * .8 );
  #else
    vec3 air = fogColor;
  #endif
  gl_FragColor.rgb = mix( gl_FragColor.rgb, air, fogFactor );
#endif`;

export const NOISE = `
  float h21( vec2 p ){ p = fract( p * vec2( 123.34, 345.45 ) ); p += dot( p, p + 34.345 ); return fract( p.x * p.y ); }
  float h2( vec2 p ){ return h21( p.yx + 31.7 ); }
  float vn( vec2 p ){ vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f );
    return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }
  float lineAt( float c, float w ){ float d = abs( fract( c - .5 ) - .5 ); float a = fwidth( c ) * .8 + 1e-5; return 1. - smoothstep( w - a, w + a, d ); }`;

const LIGHTS = ShaderChunk.lights_fragment_begin;
const DIRECT = 'getDirectionalLightInfo( directionalLight, directLight );';
const RE = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';

/** Adds code after the sun's contribution (the last RE_Direct call in the chunk). */
function afterSun(chunk: string, code: string): string {
  const at = chunk.lastIndexOf(RE) + RE.length;
  return chunk.slice(0, at) + code + chunk.slice(at);
}

/* ------------------------------ baked surfaces ------------------------------ */
export interface Surface {
  key: string; textures: Record<string, Texture>; code: string;
  /** Where the light comes from: maps ('map'), corner colours ('corner'), or maps without per-corner tint (the plaza). */
  lit?: 'map' | 'corner'; tinted?: boolean; twoSided?: boolean; clear?: boolean; vertex?: string; uniforms?: Record<string, { value: unknown }>;
}
/** Seconds, shared by leaves, washing and water. */
export const clock = { value: 0 };
/** 0 by day, 1 after dark. `flash` is light from a passing fireball. */
export const night = { value: 0 };
export const flash = { value: new Vector3() };
/** What baked daylight becomes under the moon. */
const DARK = 'uniform float uNight; uniform vec3 uFlash; vec3 dusk( vec3 e, vec3 lamp ){ float l = dot( e, vec3( .3, .55, .15 ) ); e *= 1. + 1.25 * exp( - l * 2.4 ); return mix( e, dot( e, vec3( .3, .55, .15 ) ) * ( vec3( .062, .088, .165 ) + uFlash ) + lamp, uNight ); }';

/**
 * A lit surface whose indirect light and static sun shadows were path traced.
 * `code` works in world space and must set `alb`, `nw` (world normal) and `rgh`.
 */
export function baked(a: { light: Texture; sun: Texture; lamps?: Texture; open?: number }, s: Surface): MeshStandardMaterial {
  const corner = s.lit === 'corner', open = (a.open ?? 1.9).toFixed(3);
  const mat = new MeshStandardMaterial({ roughness: 1, metalness: 0, side: s.twoSided ? DoubleSide : FrontSide, transparent: !!s.clear, depthWrite: !s.clear });
  mat.onBeforeCompile = (sh: WebGLProgramParametersWithUniforms) => {
    if (!corner) { sh.uniforms.uLight = { value: a.light }; sh.uniforms.uSunVis = { value: a.sun }; if (a.lamps) sh.uniforms.uLamps = { value: a.lamps }; }
    sh.uniforms.uNight = night; sh.uniforms.uFlash = flash;
    sh.uniforms.uClock = clock;
    Object.assign(sh.uniforms, s.uniforms);
    for (const [k, v] of Object.entries(s.textures)) sh.uniforms[k] = { value: v };
    const vary = `varying vec3 vWP; varying vec3 vWN; varying vec2 vQ; ${corner ? 'varying vec4 vLit; varying vec3 vGlow;' : 'varying vec2 vLM;'} ${s.tinted ? 'varying vec4 vTint;' : ''} uniform float uClock;`;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${corner ? 'attribute vec4 lit; attribute vec4 glow;' : 'attribute vec2 lmuv;'} ${s.tinted ? 'attribute vec4 tint;' : ''} ${vary}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${s.vertex ?? ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>\n${corner ? 'vLit = lit; vGlow = glow.rgb;' : 'vLM = lmuv;'} ${s.tinted ? 'vTint = vec4( tint.rgb * tint.rgb, tint.a );' : ''} vQ = uv; vWP = ( modelMatrix * vec4( transformed, 1. ) ).xyz; vWN = normalize( mat3( modelMatrix ) * objectNormal );`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        ${vary} ${corner ? '' : `uniform sampler2D uLight, uSunVis${a.lamps ? ', uLamps' : ''};`} ${DARK}
        ${Object.keys(s.textures).map((k) => `uniform sampler2D ${k};`).join(' ')}
        ${NOISE}
        // Normal maps applied straight in world space along the dominant plane.
        vec3 bump( vec3 n, vec2 xy, float k ){ xy = ( xy * 2. - 1. ) * k; vec3 w = abs( n );
          if ( w.y > .55 ) return normalize( n + vec3( xy.x, 0., xy.y ) );
          if ( w.x > w.z ) return normalize( n + vec3( 0., xy.y, xy.x ) );
          return normalize( n + vec3( xy.x, xy.y, 0. ) ); }
        vec3 emi = vec3( 0. ); float mtl = 0.; float thru = 0.;`)
      .replace('#include <map_fragment>', `
        vec3 nw = normalize( vWN ), alb = vec3( .4 ), tnt = ${s.tinted ? 'vTint.rgb' : 'vec3( 1. )'}; float rgh = .9, alp = 1.; vec3 wa = abs( vWN );
        ${s.twoSided ? 'if ( ! gl_FrontFacing ) nw = - nw;' : ''}
        bool isTop = wa.y > .55;
        vec2 q = isTop ? vWP.xz : ( wa.x > wa.z ? vWP.zy : vWP.xy );
        ${s.code}
        diffuseColor.rgb = alb; diffuseColor.a = alp;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp( rgh, .05, 1. );')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mtl;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += emi;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize( ( viewMatrix * vec4( nw, 0. ) ).xyz );')
      .replace('#include <lights_fragment_begin>', (s.twoSided ? afterSun(LIGHTS, `
        reflectedLight.directDiffuse += thru * max( 0., - dot( geometryNormal, directLight.direction ) ) * directLight.color * BRDF_Lambert( material.diffuseColor );`) : LIGHTS).replace(DIRECT, `${DIRECT}\n directLight.color *= ${corner ? 'vLit.a' : 'texture2D( uSunVis, vLM ).r'};`))
      .replace('#include <lights_fragment_maps>', `
        vec3 bk = ${corner ? 'vLit.rgb' : 'texture2D( uLight, vLM ).rgb'}; bk = 12. * bk * bk;
        ${corner || a.lamps ? `vec3 gw = ${corner ? 'vGlow' : 'texture2D( uLamps, vLM ).rgb'}; bk = dusk( bk, 12. * gw * gw );` : ''}
        irradiance += bk;
        // Reflections can only be as bright as the light that reaches this corner.
        radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ) * clamp( dot( bk, vec3( .33 ) ) / mix( ${open}, .5, uNight ), 0., 1. );`);
  };
  mat.customProgramCacheKey = () => `baked-${s.key}-${s.lit ?? 'map'}`;
  return mat;
}

export const scan = (a: { scans: Assets['scans'] }, name: Scan, id: string) => ({ [`${id}C`]: a.scans[name].c, [`${id}N`]: a.scans[name].n });

/** Two offset, rotated copies of a scan blended by noise, so its tile never shows. */
export const FREE_TILE = `
  vec2 qa = q / 3.4, qb = mat2( .8, .6, -.6, .8 ) * q / 4.6 + vec2( .37, .71 );
  float tw = smoothstep( .38, .62, vn( q * .42 + 11. ) );
  vec3 sc = mix( texture2D( aC, qa ).rgb, texture2D( aC, qb ).rgb, tw );
  vec3 sn = mix( texture2D( aN, qa ).rgb, texture2D( aN, qb ).rgb, tw );
  // Close-up layer: fine grit that carries on where the scan runs out of pixels.
  vec3 gn = texture2D( gN, q / .62 ).rgb; vec3 gc = texture2D( gC, q / .62 ).rgb;
  vec3 gn2 = texture2D( gN, q.yx / .19 ).rgb;
  float gl = dot( gc, vec3( .333 ) ) / .058;`;

type Baked = Assets & PlazaFiles;
function concrete(a: Baked, floor: boolean): MeshStandardMaterial {
  return baked(a, {
    key: floor ? 'floor' : 'cast',
    textures: { ...scan(a, 'concrete', 'a'), ...scan(a, 'grit', 'g'), ...(floor ? {} : scan(a, 'cast', 'b')) },
    code: `${FREE_TILE}
      float lum = dot( sc, vec3( .3, .5, .2 ) ) / .272;
      float tone = pow( lum, 1.55 ) * mix( 1., gl, .42 );
      alb = vec3( .405, .352, .285 ) * tone * mix( vec3( 1. ), sc / dot( sc, vec3( .333 ) ), .45 );
      rgh = mix( .74, .96, sn.b ) - ( 1. - smoothstep( .75, 1.1, lum ) ) * .16;
      nw = bump( nw, sn.rg, .62 ); nw = bump( nw, gn.rg, .38 ); nw = bump( nw, gn2.rg, .2 );
      // Air holes and aggregate, sparse and irregular.
      vec2 pc = q * 21.; vec2 pi = floor( pc ); float ph = h21( pi ); vec2 pf = fract( pc ) - .5 - ( vec2( h21( pi + 3.1 ), h21( pi + 7.7 ) ) - .5 ) * .6;
      float pr = ( ph - .84 ) * 1.25; float pit = step( .84, ph ) * ( 1. - smoothstep( pr * .5, pr + .04, length( pf ) ) );
      float near = 1. - smoothstep( 6., 16., length( vViewPosition ) );
      alb *= 1. - pit * .5 * near;
      // Sand in the cement: only visible from standing height, but missed when absent.
      float sand = vn( q * 260. ) * .55 + vn( q.yx * 610. ) * .45; float close = 1. - smoothstep( 1.6, 5.5, length( vViewPosition ) );
      alb *= 1. + ( sand - .5 ) * .34 * close; rgh += ( sand - .5 ) * .12 * close;
      // Weathering at the scale of the whole plaza.
      float big = vn( q * .16 + 3. ) * .6 + vn( q * .47 ) * .4;
      alb *= .86 + big * .27;
      ${floor ? `
      if ( wa.y > .99 ) {
        vec2 slab = vec2( ( vWP.x + 1.05 ) / 3.1, ( vWP.z - .55 ) / 3.1 );
        float id = h21( floor( slab ) + 3. );
        alb *= mix( vec3( .9, .905, .92 ), vec3( 1.06, 1.04, 1.01 ), id );
        vec2 w = vec2( vn( vWP.zx * 7. ), vn( vWP.xz * 7. ) ) * .0011;
        vec2 e = abs( fract( slab + w - .5 ) - .5 ) * 3.1;
        float gap = max( lineAt( slab.x + w.x, .0022 ), lineAt( slab.y + w.y, .0022 ) );
        // Tooled edges catch the low sun on one side and grime on the other.
        float ex = 1. - smoothstep( 0., .022, e.x ), ez = 1. - smoothstep( 0., .022, e.y );
        nw = normalize( nw + vec3( ex * sign( fract( slab.x + w.x - .5 ) - .5 ), 0., ez * sign( fract( slab.y + w.y - .5 ) - .5 ) ) * .35 );
        float dirt = ( exp( - min( e.x, e.y ) / .05 ) * .24 ) * ( .4 + vn( q * 3. ) );
        alb *= 1. - dirt; alb = mix( alb, vec3( .035, .028, .021 ), gap * .88 ); rgh = mix( rgh, 1., gap );
      }
      // Stair treads: nosing worn pale, dust gathered at the back.
      if ( vWP.x > ${STAIR_X0.toFixed(2)} && vWP.x < ${STAIR_X1.toFixed(2)} && vWP.z > ${(DECK_EDGE_Z - 0.03).toFixed(3)} && vWP.z < .02 ) {
        float back = fract( vWP.z / .38 + 1e-3 ) * .38, rise = fract( vWP.y / ${STEP_RISE.toFixed(2)} + 1e-3 ) * ${STEP_RISE.toFixed(2)};
        float chip = vn( vec2( vWP.x * 14., vWP.y * 9. ) ) * .02;
        if ( isTop ) { alb *= 1. - .25 * exp( - back / .05 ); alb *= 1. + .22 * smoothstep( .325 + chip, .372, back ); }
        else { alb *= 1. - .3 * exp( - rise / .03 ); }
      }` : `
      vec3 bc = texture2D( bC, q / 2.1 + .3 ).rgb; vec3 bn = texture2D( bN, q / 2.1 + .3 ).rgb;
      alb *= mix( 1., dot( bc, vec3( .333 ) ) / .49, .7 ); nw = bump( nw, bn.rg, .5 );
      if ( isTop ) rgh -= .1;`}
      if ( ! isTop ) {
        float base = vWP.z < ${DECK_EDGE_Z.toFixed(3)} ? ${DECK_Y.toFixed(2)} : 0.; float hb = max( 0., vWP.y - base );
        // Rain streaks from the top, splash-back at the foot.
        float run = vn( vec2( q.x * 7., q.y * .45 ) ) * vn( vec2( q.x * 19., q.y * .9 ) );
        alb *= 1. - .24 * smoothstep( .3, .7, run ); alb *= 1. - .38 * exp( - hb / .09 ) * ( .5 + vn( q * 6. ) );
      }`,
  });
}

function brick(a: Baked): MeshStandardMaterial {
  return baked(a, {
    key: 'brick', textures: { ...scan(a, 'brick', 'a'), ...scan(a, 'grit', 'g') },
    code: `vec2 u = q / vec2( 1.35, 1.35 ); vec3 c = texture2D( aC, u ).rgb, n = texture2D( aN, u ).rgb;
      float g = dot( texture2D( gC, q / .5 ).rgb, vec3( .333 ) ) / .058;
      vec2 cell = floor( vec2( q.x / .225, q.y / .0965 ) );
      alb = pow( c, vec3( 1.25 ) ) * vec3( .62, .66, .62 ) * ( .68 + .55 * h21( cell ) ) * mix( 1., g, .5 );
      alb = mix( alb, vec3( dot( alb, vec3( .333 ) ) ) * vec3( 1.1, .98, .86 ), .28 );
      alb *= .74 + .42 * vn( q * vec2( .35, .22 ) ); alb *= 1. - .35 * smoothstep( .3, .62, vn( vec2( q.x * 2.6, q.y * .3 ) ) * vn( q * .8 + 9. ) * 1.6 );
      rgh = mix( .82, 1., n.b ); nw = bump( nw, n.rg, 1.1 );`,
  });
}

function pavers(a: Baked): MeshStandardMaterial {
  return baked(a, {
    key: 'paver', textures: { ...scan(a, 'paver', 'a'), ...scan(a, 'grit', 'g') },
    code: `vec2 u = q / 1.55; vec3 c = texture2D( aC, u ).rgb, n = texture2D( aN, u ).rgb; float g = dot( texture2D( gC, q / .55 ).rgb, vec3( .333 ) ) / .058;
      alb = vec3( .30, .185, .135 ) * pow( dot( c, vec3( .333 ) ) / .30, 1.3 ) * mix( 1., g, .5 ) * ( .72 + .5 * vn( q * 1.1 ) );
      rgh = .72 + n.b * .35; nw = bump( nw, n.rg, 1. ); nw = bump( nw, texture2D( gN, q / .4 ).rg, .7 );`,
  });
}

/* ------------------------------ moving things ------------------------------ */
/** Light at one moving thing, read from the baked grid. */
export interface LightHere { uSunHere: { value: number }; uAmbHere: { value: number }; /** Extra warm light from lamps, at night. */ uLampHere: { value: number } }
/** A soft film light beside the camera, only while people talk. */
export const keyLight = { value: 0 };
export const lightHere = (): LightHere => ({ uSunHere: { value: 1 }, uAmbHere: { value: 1 }, uLampHere: { value: 0 } });
export const skaterLight = lightHere();

/** Dims sun and surroundings together as the skater moves into shade. */
export function placed<T extends MeshStandardMaterial>(mat: T, extra?: (sh: WebGLProgramParametersWithUniforms) => void, key = '', light: LightHere = skaterLight): T {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, light, { uFlash: flash, uKey: keyLight });
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uKey; uniform float uSunHere, uAmbHere, uLampHere; uniform vec3 uFlash;')
      .replace('#include <lights_fragment_begin>', LIGHTS.replace(DIRECT, `${DIRECT}\n directLight.color *= uSunHere;`))
      .replace('#include <lights_fragment_maps>', ShaderChunk.lights_fragment_maps.replace('irradiance += getIBLIrradiance( geometryNormal );', 'irradiance += getIBLIrradiance( geometryNormal ) * uAmbHere + ( vec3( 1., .72, .44 ) * uLampHere + uFlash * 2. ) * ( .62 + .38 * dot( geometryNormal, ( viewMatrix * vec4( 0., 1., 0., 0. ) ).xyz ) ) + vec3( 1., .84, .66 ) * uKey * pow( clamp( dot( geometryNormal, vec3( -.57, .42, .7 ) ) * .7 + .3, 0., 1. ), 1.4 ) * smoothstep( 1.1, 1.9, vViewPosition.z ) * smoothstep( 7., 4., vViewPosition.z );').replace('radiance += iblRadiance;', 'radiance += iblRadiance * uAmbHere;'));
    extra?.(sh);
  };
  mat.customProgramCacheKey = () => `placed-${key}`;
  return mat;
}

/** Photographed skin and cloth. The data map holds skin, roughness and fuzz masks. */
export function human(m: { color: Texture; normal: Texture; data: Texture }, key: string, light: LightHere = skaterLight, dye = new Vector3(1, 1, 1)): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ map: m.color, normalMap: m.normal, roughnessMap: m.data, roughness: 1, side: DoubleSide });
  mat.normalScale.set(0.8, 0.8);
  return placed(mat, (sh) => {
    sh.uniforms.uDye = { value: dye };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uDye;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nvec3 masks = texture2D( roughnessMap, vRoughnessMapUv ).rgb;\n diffuseColor.rgb *= mix( uDye, vec3( 1. ), masks.r );\n diffuseColor.rgb = mix( diffuseColor.rgb, mix( vec3( dot( diffuseColor.rgb, vec3( .3, .59, .11 ) ) ), diffuseColor.rgb, .74 ) * 1.05, masks.r );');
    const patched = afterSun(LIGHTS.replace(DIRECT, `${DIRECT}\n directLight.color *= uSunHere; vec3 open = directLight.color;`),
      `
        {
          float nl = dot( geometryNormal, directLight.direction ), nv = max( dot( geometryNormal, geometryViewDir ), 0. );
          // Skin: red travels furthest under the surface, so shadow edges glow warm.
          vec3 w = vec3( .30, .13, .08 );
          vec3 wrap = clamp( ( nl + w ) / ( ( 1. + w ) * ( 1. + w ) ), 0., 1. ) - max( nl, 0. );
          reflectedLight.directDiffuse += masks.r * wrap * mix( directLight.color, open, .45 ) * BRDF_Lambert( material.diffuseColor );
          // Cotton: loose fibres catch light from behind.
          float rim = pow( 1. - nv, 2.6 );
          reflectedLight.directDiffuse += masks.b * rim * open * ( .2 + .8 * clamp( nl + .5, 0., 1. ) ) * ( material.diffuseColor * .3 + .0035 );
          reflectedLight.directSpecular *= 1. - .75 * masks.b;
        }`,
    );
    sh.fragmentShader = sh.fragmentShader.replace(LIGHTS.replace(DIRECT, `${DIRECT}\n directLight.color *= uSunHere;`), patched);
  }, `human-${key}`, light);
}
/** Hair cards: alpha-tested strands that let some light through. */
export function strands(map: Texture, light: LightHere): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ map, roughness: 0.5, side: DoubleSide, alphaTest: 0.32, alphaToCoverage: true });
  return placed(mat, undefined, 'strands', light);
}

/* ------------------------------------------------------------------ */
export interface PlazaMaterials {
  byName: Record<string, MeshStandardMaterial>;
  decal(map: Texture, strength: number): MeshBasicMaterial;
  dispose(): void;
}

export function createPlazaMaterials(a: Baked): PlazaMaterials {
  const metal = (color: number, rough: number, bump: number) => {
    const m = new MeshStandardMaterial({ map: a.scans.metal.c.clone(), normalMap: a.scans.metal.n.clone(), color, metalness: 1, roughness: rough });
    m.map!.repeat.set(2, 2); m.normalMap!.repeat.set(2, 2); m.normalScale.set(bump, bump);
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;').replace('#include <project_vertex>', '#include <project_vertex>\nvWP = ( modelMatrix * vec4( transformed, 1. ) ).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;${NOISE}`)
        .replace('#include <normal_fragment_maps>', 'vec2 mx = texture2D( normalMap, vNormalMapUv ).rg * 2. - 1.; mx *= normalScale; normal = normalize( normal + vec3( mx, 0. ) );')
        .replace('#include <roughnessmap_fragment>', `
          float ox = smoothstep( .52, .74, vn( vWP.xz * 3.1 + vWP.y * 5. ) * .6 + vn( vWP.zy * 17. ) * .4 );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .16, .085, .045 ), ox * .55 );
          float roughnessFactor = mix( roughness, .92, ox * .8 ) + ( vn( vWP.xz * 60. ) - .5 ) * .08;`)
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * ( 1. - ox * .7 );');
    };
    m.customProgramCacheKey = () => 'plaza-metal';
    return m;
  };
  const asphalt = new MeshStandardMaterial({ map: a.scans.grit.c.clone(), roughness: 0.95, color: 0xf2e6d8 });
  asphalt.map!.repeat.set(0.5, 0.5);
  const byName: Record<string, MeshStandardMaterial> = {
    concrete: concrete(a, true), smoothConcrete: concrete(a, false), brick: brick(a), pavers: pavers(a),
    steel: metal(0xf4efe6, 0.34, 0.5), darkSteel: metal(0x8f877c, 0.5, 0.6),
    iron: new MeshStandardMaterial({ color: 0x1b1a18, roughness: 0.55, metalness: 0.35 }),
    glass: new MeshStandardMaterial({ color: 0x30383c, roughness: 0.09, metalness: 0.9 }),
    asphalt, bark: new MeshStandardMaterial({ color: 0x4c4035, roughness: 1 }),
    foliage: new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.62, color: 0x8f9a78 }),
    litter: new MeshStandardMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.8 }),
  };
  // Leaves let sunlight through: lit from behind they glow yellow-green.
  byName.foliage.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', afterSun(LIGHTS, `
      reflectedLight.directDiffuse += max( 0., - dot( geometryNormal, directLight.direction ) ) * directLight.color * BRDF_Lambert( material.diffuseColor ) * vec3( .75, .7, .22 );`));
  };
  byName.foliage.customProgramCacheKey = () => 'foliage';

  const made: MeshBasicMaterial[] = [];
  return {
    byName,
    decal(map, strength) {
      // Multiplied over the lit ground, so cracks and stains sit correctly in sun and shade.
      const m = new MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: MultiplyBlending, premultipliedAlpha: true, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `gl_FragColor = vec4( mix( vec3( 1. ), diffuseColor.rgb * 1.4, diffuseColor.a * ${strength.toFixed(2)} ), 1. );`); };
      m.customProgramCacheKey = () => `decal-${strength}`;
      made.push(m);
      return m;
    },
    dispose() { for (const m of [...Object.values(byName), ...made]) m.dispose(); },
  };
}

/** The dome: a photographed evening by day, moon and stars after dark. */
export function createSky(tex: Texture): ShaderMaterial {
  return new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, uniforms: { uSky: { value: tex }, uHaze: { value: 0 }, uNight: night, uClock: clock, uFlash: flash },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1. ); }',
    fragmentShader: `varying vec3 d; uniform sampler2D uSky; uniform float uHaze, uNight, uClock; uniform vec3 uFlash; ${NOISE}
      float fb( vec2 p ){ return vn( p ) * .5 + vn( p * 2.1 + 3. ) * .27 + vn( p * 4.3 + 8. ) * .15 + vn( p * 9.1 ) * .08; }
      vec3 stars( vec3 v ){
        vec3 c = vec3( 0. );
        // Two layers on a cube map of cells, so there is no pinch overhead.
        for ( int k = 0; k < 2; k ++ ) { float n = k == 0 ? 46. : 105.; vec3 a = abs( v ); vec2 q = a.y > a.x && a.y > a.z ? v.xz / a.y : ( a.x > a.z ? v.yz / a.x + 3. : v.xy / a.z + 6. ); vec2 g = floor( q * n ), f = fract( q * n ) - .5; float h = h21( g + float( k ) * 17. );
          if ( h > .82 ) { vec2 o = ( vec2( h21( g + 1.3 ), h21( g + 5.1 ) ) - .5 ) * .7; float s = pow( ( h - .82 ) / .18, 5. ), r = length( f - o ); float tw = .75 + .25 * sin( uClock * ( 2. + h * 5. ) + h * 90. ); c += mix( vec3( 1., .82, .62 ), vec3( .7, .82, 1. ), h21( g + 9. ) ) * ( .12 + s * 2.6 ) * exp( - r * r * ( k == 0 ? 420. : 260. ) ) * tw; } }
        // The Milky Way: a soft band with dust lanes.
        vec3 ax = normalize( vec3( .42, .5, .76 ) ); float b = dot( v, ax ); vec3 tx = normalize( cross( ax, vec3( .2, .1, .97 ) ) ), ty = cross( ax, tx ); vec2 mp = vec2( atan( dot( v, tx ), dot( v, ty ) ) * 3.4, b * 6. ); float band = exp( - b * b * 16. ), cl = fb( mp * 2.3 );
        return c + band * ( .02 + .075 * smoothstep( .35, .75, cl ) ) * vec3( .72, .78, 1. ) * ( 1. - .75 * smoothstep( .45, .62, fb( mp * 3.1 + 20. ) ) * exp( - b * b * 90. ) ); }
      void main(){ vec3 v = normalize( d ); float s = max( dot( v, ${SUN_GLSL} ), 0. ); vec3 c;
        if ( uNight < .5 ) {
          float th = acos( clamp( v.y, -1., 1. ) ); vec2 uv = vec2( atan( v.z, v.x ) / 6.2831853 + .5, 1. - th / ( 1.5707963 * 528. / 512. ) );
          c = textureLod( uSky, vec2( uv.x, max( uv.y, .055 ) ), 0. ).rgb; c = mix( vec3( .46, .4, .33 ), c, smoothstep( .004, .03, v.y ) );
          // Over a city the horizon is lost in haze.
          vec3 air = vec3( 1., .86, .72 ) + vec3( 1.9, 1.2, .55 ) * ( pow( s, 5. ) * .55 + pow( s, 40. ) * .8 ); c = mix( c, air, uHaze * ( 1. - smoothstep( .03, .24, v.y ) ) );
          // Air glow, and the disc itself (bright enough to bloom).
          c += vec3( 1.9, 1.25, .6 ) * ( pow( s, 24. ) * .35 + pow( s, 300. ) * 1.6 ) + vec3( 60., 44., 26. ) * smoothstep( .99988, .99997, s );
        } else {
          float up = max( v.y, 0. ); c = mix( vec3( .022, .034, .078 ), vec3( .005, .009, .026 ), pow( up, .55 ) );
          c += vec3( .27, .135, .06 ) * exp( - up * 9.5 ) * ( .75 + .35 * vn( vec2( atan( v.z, v.x ) * 3., 2. ) ) );
          c += stars( v ) * smoothstep( .05, .34, v.y );
          // Thin cloud catches the city's glow.
          vec2 cp = v.xz / ( up + .32 ) * 1.6; float cd = smoothstep( .52, .82, fb( cp * .8 + uClock * .004 ) ) * smoothstep( .03, .2, v.y ); c = mix( c, vec3( .075, .055, .055 ) * ( .6 + exp( - up * 5. ) ) + uFlash * .5, cd * .6 );
          // The moon, where the sun was.
          float md = smoothstep( .99972, .99982, s ); vec2 mq = vec2( dot( v, normalize( cross( ${SUN_GLSL}, vec3( 0., 1., 0. ) ) ) ), v.y ) * 90.; c = mix( c, vec3( 3.1, 3.2, 3.3 ) * ( .72 + .4 * fb( mq * 2.6 ) ), md ); c += vec3( .34, .46, .72 ) * ( pow( s, 40. ) * .12 + pow( s, 900. ) * .55 );
        }
        gl_FragColor = vec4( c, 1. ); }`,
  });
}
