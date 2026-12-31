/** Dumps the plaza geometry (built from the physics layout) for Blender to light. */
import { writeFileSync } from 'node:fs';
import { InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, type BufferGeometry } from 'three';
import { buildPlaza } from '../src/game/plaza';
import { buildLayout } from '../src/game/world';

const cache: Record<string, MeshStandardMaterial> = {};
const materials = new Proxy({}, { get: (_, k: string) => (cache[k] ??= Object.assign(new MeshStandardMaterial(), { name: k })) }) as never;
const root = buildPlaza(buildLayout(), materials);
root.updateMatrixWorld(true);
const chunks: Buffer[] = [];
let offset = 0;
const head: { name: string; pos: number; nor: number; uv: number; col: number; count: number }[] = [];
const put = (a: Float32Array) => { const at = offset; const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); chunks.push(b); offset += b.length; return at; };
root.traverse((o) => {
  const m = o as Mesh;
  if (!m.isMesh) return;
  const src = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry) as BufferGeometry;
  const inst = (m as InstancedMesh).isInstancedMesh ? (m as InstancedMesh) : null;
  const n = src.getAttribute('position').count, k = inst ? inst.count : 1;
  const P = new Float32Array(n * k * 3), N = new Float32Array(n * k * 3), U = new Float32Array(n * k * 2), C = new Float32Array(n * k * 3).fill(1);
  const im = new Matrix4();
  for (let i = 0; i < k; i++) {
    im.copy(m.matrixWorld);
    if (inst) { const q = new Matrix4(); inst.getMatrixAt(i, q); im.multiply(q); }
    const g = src.clone().applyMatrix4(im);
    P.set(g.getAttribute('position').array as Float32Array, i * n * 3);
    N.set(g.getAttribute('normal').array as Float32Array, i * n * 3);
    if (g.getAttribute('uv')) U.set(g.getAttribute('uv').array as Float32Array, i * n * 2);
    if (inst?.instanceColor) for (let v = 0; v < n; v++) for (let c = 0; c < 3; c++) C[(i * n + v) * 3 + c] = inst.instanceColor.array[i * 3 + c];
  }
  const name = m.name || (m.material as MeshStandardMaterial).name || 'unnamed';
  head.push({ name, pos: put(P), nor: put(N), uv: put(U), col: put(C), count: n * k });
});
const out = process.argv[2];
writeFileSync(`${out}/plaza.bin`, Buffer.concat(chunks));
writeFileSync(`${out}/plaza.json`, JSON.stringify(head));
for (const h of head) console.log(h.name, h.count / 3);
