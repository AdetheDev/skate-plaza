import { AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, Color, Group, InstancedBufferAttribute, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, NoColorSpace, PlaneGeometry, Quaternion, RepeatWrapping, SphereGeometry, SRGBColorSpace, TextureLoader, Vector3, Euler, type LoadingManager, type Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { fit } from './device';
import type { LightGrid } from './assets';
import { night, placed, type LightHere } from './materials';
import type { Layout } from './types';

export interface Model { body: BufferGeometry; wheels: { geo: BufferGeometry; at: Vector3 }[]; c: Texture; n: Texture; r: Texture }
const PAINTED = new Set(['sedan', 'suv']);
/** Lamp positions: nose, tail, height front and back, half track. */
const LAMPS: Record<string, [number, number, number, number, number]> = { sedan: [2.2, -2.26, 0.67, 0.86, 0.66], suv: [2.06, -2.12, 0.82, 1.0, 0.68], danfo: [2.4, -2.36, 0.82, 0.86, 0.62], van: [2.66, -2.66, 0.72, 1.0, 0.7], keke: [1.3, -1.32, 0.66, 0.7, 0.28] };

/** Free scanned and generated models, loaded once and shared. Sources are in CREDITS.md. */
export class PropLibrary {
  private readonly got = new Map<string, Promise<Model>>();
  private readonly tl: TextureLoader; private readonly gltf: GLTFLoader;
  constructor(private readonly base: string, manager: LoadingManager) { this.tl = new TextureLoader(manager); this.gltf = new GLTFLoader(manager); }
  load(id: string): Promise<Model> {
    let p = this.got.get(id);
    if (!p) { p = this.fetch(id); this.got.set(id, p); p.catch(() => this.got.delete(id)); }
    return p;
  }
  private async fetch(id: string): Promise<Model> {
    const tex = async (k: string) => { const t = await this.tl.loadAsync(`${this.base}props/${id}_${k}.webp`); t.colorSpace = k === 'c' ? SRGBColorSpace : NoColorSpace; t.flipY = false; t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; return fit(t, 512); };
    const [file, c, n, r] = await Promise.all([this.gltf.loadAsync(`${this.base}props/${id}.glb`), tex('c'), tex('n'), tex('r')]);
    let body = new BufferGeometry(); const wheels: Model['wheels'] = [];
    file.scene.updateMatrixWorld(true);
    file.scene.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const name = /wheel/.test(m.name) || /wheel/.test(m.parent?.name ?? '') ? 'wheel' : 'body';
      if (name === 'wheel') wheels.push({ geo: m.geometry, at: m.getWorldPosition(new Vector3()) }); else body = m.geometry.applyMatrix4(m.matrixWorld);
    });
    return { body, wheels, c, n, r };
  }
  dispose(): void { for (const p of this.got.values()) void p.then((m) => { m.body.dispose(); for (const w of m.wheels) w.geo.dispose(); m.c.dispose(); m.n.dispose(); m.r.dispose(); }, () => undefined); this.got.clear(); }
}

/** `light` null means one light value per instance. Paint shows only where the mask (red channel) says so. */
function surface(id: string, m: Model, height: number, light: LightHere | null, paint?: Color): MeshStandardMaterial {
  const painted = PAINTED.has(id), mat = new MeshStandardMaterial({ map: m.c, normalMap: m.n, roughnessMap: m.r, metalnessMap: m.r, roughness: 1, metalness: 1 });
  return placed(mat, (sh) => {
    sh.uniforms.uPaint = { value: paint ?? new Color(1, 1, 1) };
    if (!light) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aLight; attribute vec3 aPaint; varying vec3 vLight; varying vec3 vPaint;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLight = aLight; vPaint = aPaint;');
      sh.fragmentShader = sh.fragmentShader.replace('uniform float uSunHere, uAmbHere, uLampHere;', 'varying vec3 vLight; varying vec3 vPaint;\n#define uSunHere vLight.x\n#define uAmbHere vLight.y\n#define uLampHere ( vLight.z * uNight )\n uniform float uNight;');
      sh.uniforms.uNight = night;
    }
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvUp = position.y / ${height.toFixed(3)};`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUp; uniform vec3 uPaint;')
      .replace('#include <roughnessmap_fragment>', `vec4 rmap = texture2D( roughnessMap, vRoughnessMapUv ); float roughnessFactor = max( .07, rmap.g );
        ${painted ? `float msk = rmap.r; diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * ${light ? 'uPaint' : 'vPaint'} * 1.5, msk ); roughnessFactor = mix( roughnessFactor, .24, msk );
        // Road film along the sills.
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .15, .125, .095 ), .5 * exp( - max( vUp, 0. ) * 9. ) );` : ''}
        diffuseColor.rgb *= mix( .55, 1., smoothstep( - .05, .32, vUp ) );`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = ${painted ? 'mix( texture2D( metalnessMap, vMetalnessMapUv ).b, .1, msk )' : 'texture2D( metalnessMap, vMetalnessMapUv ).b'};`);
  }, `prop-${painted}-${!!light}-${height.toFixed(2)}`, light ?? undefined);
}

let glowTex: Texture | null = null;
function glow(): Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!, g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.18, 'rgba(255,255,255,.5)'); g.addColorStop(0.5, 'rgba(255,255,255,.12)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return (glowTex = new CanvasTexture(c));
}
/** Head and tail lamps, plus their pool of light on the road. Shown after dark. */
export class CarLamps {
  readonly root = new Group();
  private readonly mats: MeshBasicMaterial[] = [];
  constructor(kind: string) {
    const [f, b, hf, hb, t] = LAMPS[kind] ?? LAMPS.sedan, mk = (color: Color, map?: Texture) => { const m = new MeshBasicMaterial(map ? { color, map, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false } : { color, fog: false }); this.mats.push(m); return m; };
    const white = mk(new Color(9, 7.4, 5)), red = mk(new Color(2.6, 0.08, 0.04)), pool = mk(new Color(0.85, 0.62, 0.36), glow()), halo = mk(new Color(1.5, 1.15, 0.75), glow()), bulb = new SphereGeometry(1, 10, 6), flat = new PlaneGeometry(1, 1);
    for (const s of [-1, 1]) {
      const a = new Mesh(bulb, white); a.position.set(f, hf, s * t); a.scale.set(0.03, 0.045, 0.1); const r = new Mesh(bulb, red); r.position.set(b, hb, s * t); r.scale.set(0.025, 0.05, 0.12);
      const h = new Mesh(flat, halo); h.position.set(f + 0.06, hf, s * t); h.rotation.y = Math.PI / 2; h.scale.setScalar(0.85); this.root.add(a, r, h);
      const p = new Mesh(flat, pool); p.rotation.x = -Math.PI / 2; p.position.set(f + 5.2, 0.03, s * t * 1.3); p.scale.set(9.5, 3.4, 1); p.renderOrder = 3; this.root.add(p);
    }
  }
  dispose(): void { for (const m of this.mats) m.dispose(); }
}

export interface MovingCar { group: Group; wheels: Group[]; mats: MeshStandardMaterial[] }
export function movingCar(id: 'sedan' | 'suv', m: Model, paint: string, light: LightHere, cab = false): MovingCar {
  const group = new Group(), wheels: Group[] = [], mat = surface(id, m, 1.45, light, new Color(paint)), body = new Mesh(m.body, mat);
  body.castShadow = body.receiveShadow = true; group.add(body);
  for (const w of m.wheels) { const g = new Group(); g.position.copy(w.at); const k = new Mesh(w.geo, mat); k.receiveShadow = true; g.add(k); group.add(g); wheels.push(g); }
  const mats = [mat];
  if (cab) { const s = placed(new MeshStandardMaterial({ color: 0xf1ead8, roughness: 0.4 }), (sh) => { sh.uniforms.uNight = night; sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight;').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3( 2.2, 1.7, 1. ) * uNight;'); }, 'cabsign', light); mats.push(s); const b = new Mesh(new BoxGeometry(0.2, 0.15, 0.62), s); b.position.set(-0.15, m.body.boundingBox ? m.body.boundingBox.max.y + 0.06 : 1.5, 0); group.add(b); }
  return { group, wheels, mats };
}

/** Everything the layout lists, one draw call per kind (two for cars). */
export async function placeProps(layout: Layout, lib: PropLibrary, grid: LightGrid, open: number): Promise<{ root: Group; dispose(): void }> {
  const root = new Group(), by = new Map<string, NonNullable<Layout['props']>>(), made: { dispose(): void }[] = [];
  for (const p of layout.props ?? []) { const l = by.get(p.id); if (l) l.push(p); else by.set(p.id, [p]); }
  const here = { sun: 1, ambient: 1, lamps: 0 };
  await Promise.all([...by].map(async ([id, list]) => {
    const file = id === 'cab' ? 'sedan' : id, m = await lib.load(file), box = (m.body.computeBoundingBox(), m.body.boundingBox!), mat = surface(file, m, box.max.y, null); made.push(mat);
    const light = new Float32Array(list.length * 3), paint = new Float32Array(list.length * 3), M = list.map((p, i) => {
      // Anything as big as a car shades the grid at its own centre, so read the light either side of it.
      const out = box.max.z > 0.7 && box.max.x > 1.5 ? 1.75 : 0, acc = [0, 0, 0];
      for (const s of out ? [-1, 1] : [0]) { grid.sample(p.x + Math.sin(p.yaw) * out * s, p.z + Math.cos(p.yaw) * out * s, here); acc[0] += here.sun; acc[1] += here.ambient / open; acc[2] += here.lamps; }
      light.set(acc.map((v) => v / (out ? 2 : 1)), i * 3); const c = new Color(p.tint ?? '#ffffff'); paint.set([c.r, c.g, c.b], i * 3);
      const q = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), p.yaw), y = p.y + (p.tilt ? 0.083 : 0); if (p.tilt) q.multiply(new Quaternion().setFromEuler(new Euler(Math.PI / 2, 0, 0)));
      return new Matrix4().compose(new Vector3(p.x, y, p.z), q, new Vector3(1, 1, 1)).multiply(p.tilt ? new Matrix4().makeTranslation(0, -box.max.y / 2, 0) : new Matrix4());
    });
    const place = (geo: BufferGeometry, off?: Vector3) => {
      const g = new BufferGeometry(); g.setIndex(geo.index); for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, geo.getAttribute(k)); g.setAttribute('aLight', new InstancedBufferAttribute(light, 3)); g.setAttribute('aPaint', new InstancedBufferAttribute(paint, 3));
      const im = new InstancedMesh(g, mat, list.length); M.forEach((x, i) => im.setMatrixAt(i, off ? x.clone().multiply(new Matrix4().makeTranslation(off.x, off.y, off.z)) : x)); im.receiveShadow = true; im.frustumCulled = false; root.add(im); made.push(g, im);
    };
    place(m.body); for (const w of m.wheels) place(w.geo, w.at);
    if (id === 'cab') { const s = new MeshStandardMaterial({ color: 0x8a8474, roughness: 0.5 }), im = new InstancedMesh(new BoxGeometry(0.2, 0.15, 0.62), s, list.length); M.forEach((x, i) => im.setMatrixAt(i, x.clone().multiply(new Matrix4().makeTranslation(-0.15, box.max.y + 0.06, 0)))); root.add(im); made.push(s, im); }
  }));
  return { root, dispose() { for (const d of made) d.dispose(); } };
}
