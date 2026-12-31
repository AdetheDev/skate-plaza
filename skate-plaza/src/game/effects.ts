import { AdditiveBlending, BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, PlaneGeometry, Points, ShaderMaterial, Vector3 } from 'three';
import { rand, type Materials } from './textures';
import type { SkatePhysics } from './physics';
import type { ColliderWorld } from './world';
import { newGroundHit } from './world';

const SPARKS = 180, DUST = 90, MARKS = 420, MOTES = 130;

/** Every pool is allocated once here; nothing is created during play. */
export class Effects {
  readonly root = new Group();
  private readonly sp = new Float32Array(SPARKS * 6); private readonly sv = new Float32Array(SPARKS * 3); private readonly sl = new Float32Array(SPARKS);
  private readonly sPos = new BufferAttribute(new Float32Array(SPARKS * 6), 3); private readonly sCol = new BufferAttribute(new Float32Array(SPARKS * 6), 3);
  private si = 0; private sparkDebt = 0;
  private readonly dPos = new BufferAttribute(new Float32Array(DUST * 3), 3); private readonly dDat = new BufferAttribute(new Float32Array(DUST * 2), 2);
  private readonly dv = new Float32Array(DUST * 3); private readonly dl = new Float32Array(DUST); private di = 0;
  private readonly mPos = new BufferAttribute(new Float32Array(MARKS * 12), 3); private readonly mCol = new BufferAttribute(new Float32Array(MARKS * 16), 4);
  private mi = 0; private readonly lastMark = [new Vector3(), new Vector3()]; private marking = false;
  private readonly mote: Points; private readonly moteMat: ShaderMaterial; private readonly dustMat: ShaderMaterial;
  private readonly blobs: Mesh[] = [];
  private readonly hit = newGroundHit(); private readonly a = new Vector3(); private readonly b = new Vector3(); private readonly side = new Vector3(); private readonly m4 = new Matrix4();
  private time = 0;

  constructor(m: Materials, private readonly world: ColliderWorld) {
    const sg = new BufferGeometry();
    this.sPos.setUsage(DynamicDrawUsage); this.sCol.setUsage(DynamicDrawUsage);
    sg.setAttribute('position', this.sPos); sg.setAttribute('color', this.sCol);
    const sparks = new LineSegments(sg, new LineBasicMaterial({ vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: true, fog: false }));

    const sprite = (alpha: string, color: string) => new ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uMap: { value: m.decals.puff }, uScale: { value: 900 }, uTime: { value: 0 } },
      vertexShader: `attribute vec2 dat; varying float vA; uniform float uScale; uniform float uTime;
        void main(){ vA = dat.y; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = dat.x * uScale / max(.2, -p.z); }`,
      fragmentShader: `uniform sampler2D uMap; varying float vA; void main(){ float a = texture2D(uMap, gl_PointCoord).a; gl_FragColor = vec4(${color}, a * vA * ${alpha}); }`,
    });
    const dg = new BufferGeometry();
    this.dPos.setUsage(DynamicDrawUsage); this.dDat.setUsage(DynamicDrawUsage);
    dg.setAttribute('position', this.dPos); dg.setAttribute('dat', this.dDat);
    this.dustMat = sprite('.34', 'vec3(.74,.62,.47)');
    const dust = new Points(dg, this.dustMat);

    // Pollen drifting through the low sun.
    const mg = new BufferGeometry(), mp = new Float32Array(MOTES * 3), md = new Float32Array(MOTES * 2);
    for (let i = 0; i < MOTES; i++) { mp.set([(rand() - 0.5) * 16, rand() * 3.6, (rand() - 0.5) * 16], i * 3); md.set([0.007 + rand() * 0.012, 0.35 + rand() * 0.65], i * 2); }
    mg.setAttribute('position', new BufferAttribute(mp, 3)); mg.setAttribute('dat', new BufferAttribute(md, 2));
    this.moteMat = sprite('.6', 'vec3(1.6,1.2,.72)');
    this.mote = new Points(mg, this.moteMat);

    const kg = new BufferGeometry(), idx: number[] = [];
    for (let i = 0; i < MARKS; i++) idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
    this.mPos.setUsage(DynamicDrawUsage); this.mCol.setUsage(DynamicDrawUsage);
    kg.setAttribute('position', this.mPos); kg.setAttribute('color', this.mCol); kg.setIndex(idx);
    const marks = new Mesh(kg, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: 2, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
    marks.renderOrder = 2;

    // Contact shadows: one wide under the rider, one tight under each truck.
    for (const [w, d] of [[0.95, 0.5], [0.24, 0.3], [0.24, 0.3], [0.8, 0.8]]) {
      const b = new Mesh(new PlaneGeometry(w, d).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: m.decals.blob, transparent: true, depthWrite: false, color: 0x120d08, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      b.renderOrder = 3;
      this.blobs.push(b);
      this.root.add(b);
    }
    for (const o of [sparks, dust, this.mote, marks]) { o.frustumCulled = false; this.root.add(o); }
  }

  setViewport(h: number, fov: number): void {
    const s = h / (2 * Math.tan((fov * Math.PI) / 360));
    this.dustMat.uniforms.uScale.value = s;
    this.moteMat.uniforms.uScale.value = s;
  }

  spark(at: Vector3, vel: Vector3, n: number, power = 1): void {
    for (let k = 0; k < n; k++) {
      const i = (this.si = (this.si + 1) % SPARKS);
      this.sl[i] = 0.22 + rand() * 0.4;
      const s = 0.25 + rand() * 0.65;
      this.sv[i * 3] = vel.x * s + (rand() - 0.5) * 2.6 * power;
      this.sv[i * 3 + 1] = vel.y * s + 0.5 + rand() * 2.4 * power;
      this.sv[i * 3 + 2] = vel.z * s + (rand() - 0.5) * 2.6 * power;
      this.sp[i * 3] = at.x + (rand() - 0.5) * 0.06; this.sp[i * 3 + 1] = at.y; this.sp[i * 3 + 2] = at.z + (rand() - 0.5) * 0.06;
    }
  }

  dust(at: Vector3, n: number, spread: number): void {
    for (let k = 0; k < n; k++) {
      const i = (this.di = (this.di + 1) % DUST), a = rand() * 6.283;
      this.dl[i] = 0.5 + rand() * 0.5;
      this.dv.set([Math.cos(a) * spread * (0.4 + rand()), 0.12 + rand() * 0.45, Math.sin(a) * spread * (0.4 + rand())], i * 3);
      this.dPos.setXYZ(i, at.x + Math.cos(a) * 0.12, at.y + 0.03, at.z + Math.sin(a) * 0.12);
    }
  }

  private mark(k: number, p: Vector3, alpha: number): void {
    const last = this.lastMark[k];
    if (this.marking) {
      const d = this.a.subVectors(p, last);
      if (d.lengthSq() < 0.0012) return;
      this.side.set(-d.z, 0, d.x).setLength(0.011);
      const i = (this.mi = (this.mi + 1) % MARKS) * 4, s = this.side;
      this.mPos.setXYZ(i, last.x - s.x, last.y, last.z - s.z); this.mPos.setXYZ(i + 1, last.x + s.x, last.y, last.z + s.z);
      this.mPos.setXYZ(i + 2, p.x - s.x, p.y, p.z - s.z); this.mPos.setXYZ(i + 3, p.x + s.x, p.y, p.z + s.z);
      for (let q = 0; q < 4; q++) this.mCol.setXYZW(i + q, 0.05, 0.042, 0.035, alpha);
      this.mPos.needsUpdate = this.mCol.needsUpdate = true;
    }
    last.copy(p);
  }

  update(dt: number, p: SkatePhysics, focus: Vector3): void {
    this.time += dt;
    /* continuous emitters */
    if (p.mode === 'grind') {
      this.sparkDebt += dt * (16 + Math.abs(p.railV) * 15);
      const n = Math.floor(this.sparkDebt);
      this.sparkDebt -= n;
      this.a.copy(p.pos); this.a.y += 0.02;
      const metal = p.rail?.kind !== 'ledge' ? 1 : 0.7;
      if (n) this.spark(this.a, this.b.copy(p.vel).multiplyScalar(0.55), n, metal);
    }
    const flat = p.mode === 'ground' && p.ground.normal.y > 0.99;
    const hard = flat && (Math.abs(p.slide) > 0.4 || (Math.abs(p.steer) > 0.93 && p.speed > 5.2));
    if (hard) {
      const yaw = p.slide * 1.25;
      for (let k = 0; k < 2; k++) {
        this.b.copy(p.fwd).applyAxisAngle(p.up, yaw).multiplyScalar(k ? 0.2 : -0.2).add(p.pos);
        this.b.y += 0.004;
        this.mark(k, this.b, Math.abs(p.slide) > 0.4 ? 0.3 : 0.1);
      }
      if (Math.abs(p.slide) > 0.6 && rand() < dt * 30) this.dust(p.pos, 1, 0.4);
    }
    this.marking = hard;

    /* sparks: each streak is drawn from where it is to where it was */
    const P = this.sPos.array as Float32Array, C = this.sCol.array as Float32Array;
    for (let i = 0; i < SPARKS; i++) {
      const k = i * 3, o = i * 6;
      if (this.sl[i] <= 0) { C.fill(0, o, o + 6); continue; }
      this.sl[i] -= dt;
      this.sv[k + 1] -= 9.8 * dt;
      this.sp[k] += this.sv[k] * dt; this.sp[k + 1] += this.sv[k + 1] * dt; this.sp[k + 2] += this.sv[k + 2] * dt;
      const g = this.world.groundAt(this.sp[k], this.sp[k + 2], this.sp[k + 1] + 0.12, this.hit);
      if (g.hit && this.sp[k + 1] < g.y + 0.004) { this.sp[k + 1] = g.y + 0.004; this.sv[k + 1] *= -0.42; this.sv[k] *= 0.7; this.sv[k + 2] *= 0.7; }
      const len = 0.019;
      P[o] = this.sp[k]; P[o + 1] = this.sp[k + 1]; P[o + 2] = this.sp[k + 2];
      P[o + 3] = this.sp[k] - this.sv[k] * len; P[o + 4] = this.sp[k + 1] - this.sv[k + 1] * len; P[o + 5] = this.sp[k + 2] - this.sv[k + 2] * len;
      const h = Math.min(1, this.sl[i] * 3.4);
      C[o] = 7 * h; C[o + 1] = 3.6 * h * h; C[o + 2] = 1.1 * h * h * h; C[o + 3] = 1.6 * h; C[o + 4] = 0.5 * h; C[o + 5] = 0.08 * h;
    }
    this.sPos.needsUpdate = this.sCol.needsUpdate = true;

    for (let i = 0; i < DUST; i++) {
      if (this.dl[i] <= 0) { this.dDat.setXY(i, 0, 0); continue; }
      this.dl[i] -= dt;
      const k = i * 3, drag = Math.exp(-dt * 3);
      this.dv[k] *= drag; this.dv[k + 1] *= drag; this.dv[k + 2] *= drag;
      this.dPos.setXYZ(i, this.dPos.getX(i) + this.dv[k] * dt, this.dPos.getY(i) + this.dv[k + 1] * dt, this.dPos.getZ(i) + this.dv[k + 2] * dt);
      this.dDat.setXY(i, 0.14 + (1 - this.dl[i]) * 0.3, Math.min(1, this.dl[i] * 1.8) * 0.8);
    }
    this.dPos.needsUpdate = this.dDat.needsUpdate = true;

    this.mote.position.set(Math.round(focus.x / 4) * 4 + Math.sin(this.time * 0.13) * 0.7, 0.2, Math.round(focus.z / 4) * 4 + Math.cos(this.time * 0.1) * 0.7);

    /* contact shadows sit on whatever is below, fading with height */
    for (let i = 0; i < 4; i++) {
      const b = this.blobs[i];
      const x = i === 1 ? 0.2 : i === 2 ? -0.2 : 0;
      const at = i === 3 ? this.a.copy(p.boardPos) : this.a.copy(p.pos).addScaledVector(p.fwd, x);
      if (i === 3 && p.mode !== 'bail') { b.visible = false; continue; }
      if ((i === 1 || i === 2) && p.mode === 'bail') { b.visible = false; continue; }
      const g = this.world.groundAt(at.x, at.z, at.y + 0.25, this.hit);
      b.visible = g.hit;
      if (!g.hit) continue;
      const h = Math.max(0, at.y - g.y);
      const n = g.normal, f = this.b.copy(p.fwd).addScaledVector(n, -p.fwd.dot(n)).normalize();
      this.side.crossVectors(f, n);
      this.m4.makeBasis(f, n, this.side);
      b.quaternion.setFromRotationMatrix(this.m4);
      b.position.set(at.x, g.y, at.z).addScaledVector(n, 0.006);
      b.scale.setScalar(1 + h * 0.55);
      (b.material as MeshBasicMaterial).opacity = (i === 0 ? 0.3 : 0.42) / (1 + h * (i === 0 ? 2.2 : 7));
    }
  }

  clear(): void { this.sl.fill(0); this.dl.fill(0); this.marking = false; }
}
